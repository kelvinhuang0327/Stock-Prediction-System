/**
 * /api/cron/daily-sync - Vercel Cron Job 每日自動同步
 * 
 * 由 Vercel Cron 或外部排程器觸發
 * 執行每日資料同步：基本資料、報價、指標、指數、營收
 * 
 * 安全機制：驗證 CRON_SECRET header；SafetyGuard 要求 taskId
 * （x-task-id header 或 ?taskId=；Vercel Cron 不帶 taskId，由排程 header 產生）
 */

import { NextRequest, NextResponse } from 'next/server';
import { runAllSyncs, type SyncJob } from '@/lib/data/SyncScheduler';
import { evaluateSafetyMode } from '@/lib/scheduler/SafetyGuard';
import { syncService } from '@/lib/services/syncService';
import { createDailySnapshot } from '@/lib/report/DailySnapshotEngine';
import { generateDailyAlerts } from '@/lib/notify/DailyAlertEngine';
import { deliverAlerts } from '@/lib/notify/NotificationDeliveryEngine';
import { checkPriceAlerts } from '@/lib/services/PriceAlertService';
import { toTaiwanDateIso } from '@/lib/market/twTradingCalendar';
import { getTwseCalendarWarning } from '@/lib/market/twseHolidaySchedule';
import { DataRetentionService } from '@/lib/data/DataRetentionService';
import { syncAndStoreEvents } from '@/lib/events/EventIngestionService';
import { createPortfolioImpactSnapshot } from '@/lib/portfolio/PortfolioImpactSnapshotEngine';

export const maxDuration = 300; // Allow up to 5 minutes
export const dynamic = 'force-dynamic';

/** Leaves one warning in the log and in SyncLog while a needed year of TWSE closures is missing. */
function calendarWarningJobs(now: Date): SyncJob[] {
  const warning = getTwseCalendarWarning(toTaiwanDateIso(now));
  if (!warning) return [];
  return [{
    endpoint: 'trading_calendar',
    priority: 0,
    description: '休市日收錄檢查',
    execute: async () => {
      console.warn(`[CRON] ${warning}`);
      return { records: 0, metadata: { warning } };
    },
  }];
}

export function buildDailySyncJobs(now: Date = new Date()): SyncJob[] {
  return [
    ...calendarWarningJobs(now),
    {
      endpoint: 'stock_master',
      priority: 1,
      description: '股票基本資料',
      execute: async () => {
        const result = await syncService.syncBasicInfo();
        return { records: typeof result === 'number' ? result : 0 };
      },
    },
    {
      endpoint: 'stock_quote',
      priority: 2,
      description: '每日報價',
      execute: async () => {
        const result = await syncService.syncDailyQuotes();
        return { records: typeof result === 'number' ? result : 0 };
      },
    },
    {
      // Right after the quotes, so later jobs cannot use up the time limit first.
      endpoint: 'price_alerts',
      priority: 2.5,
      description: '到價提醒檢查與發送',
      execute: async () => {
        const result = await checkPriceAlerts();
        return {
          records: result.checked,
          metadata: {
            triggered: result.triggered,
            delivered: result.delivered,
            undelivered: result.undelivered,
            skipped: result.skipped,
          },
        };
      },
    },
    {
      endpoint: 'stock_metrics',
      priority: 3,
      description: '估值指標',
      execute: async () => {
        const result = await syncService.syncMetrics();
        return { records: typeof result === 'number' ? result : 0 };
      },
    },
    {
      endpoint: 'market_index',
      priority: 4,
      description: '大盤指數',
      execute: async () => {
        const result = await syncService.syncMarketIndices();
        return { records: typeof result === 'number' ? result : 0 };
      },
    },
    {
      endpoint: 'institutional_chip',
      priority: 5,
      description: '三大法人買賣超 (InstitutionalChip)',
      execute: async () => {
        const result = await syncService.syncInstitutionalChip();
        return { records: result.count, metadata: { date: result.date } };
      },
    },
    {
      endpoint: 'monthly_revenue',
      priority: 5,
      description: '月營收',
      execute: async () => {
        const result = await syncService.syncRealRevenue();
        return { records: typeof result === 'number' ? result : 0 };
      },
    },
    {
      endpoint: 'event_sync',
      priority: 6,
      description: '事件資料同步 (RSS → NewsEvent)',
      execute: async () => {
        const result = await syncAndStoreEvents({
          includeRss: true,
          includeMock: false,
          dryRun: false,
          limit: 50,
        });
        return {
          records: result.persist.inserted,
          metadata: {
            fetched: result.bundle.rawCount,
            dedupedInMemory: result.bundle.dedupedCount,
            persistedDuplicates: result.persist.skippedDuplicate,
            persistFailed: result.persist.failed,
            trust: result.bundle.trustLevelSummary,
            limitations: result.bundle.limitations,
          },
        };
      },
    },
    {
      endpoint: 'daily_snapshot',
      priority: 7,
      description: '每日快照 (市場、候選、自選)',
      execute: async () => {
        const result = await createDailySnapshot({ forceRefresh: false });
        const records = (result.marketCreated ? 1 : 0) + result.candidatesCreated + result.watchlistCreated;
        return { records, metadata: { success: result.success, limitations: result.limitations } };
      },
    },
    {
      endpoint: 'portfolio_snapshot_watchlist',
      priority: 8,
      description: '組合影響快照 (watchlist)',
      execute: async () => {
        const result = await createPortfolioImpactSnapshot({ scope: 'watchlist', forceRefresh: false });
        return {
          records: 1,
          metadata: {
            scope: 'watchlist',
            created: result.created,
            updated: result.updated,
            snapshotDate: result.snapshot.snapshotDate,
            limitations: result.snapshot.limitations,
          },
        };
      },
    },
    {
      endpoint: 'portfolio_snapshot_candidates',
      priority: 8,
      description: '組合影響快照 (candidates)',
      execute: async () => {
        const result = await createPortfolioImpactSnapshot({ scope: 'candidates', forceRefresh: false });
        return {
          records: 1,
          metadata: {
            scope: 'candidates',
            created: result.created,
            updated: result.updated,
            snapshotDate: result.snapshot.snapshotDate,
            limitations: result.snapshot.limitations,
          },
        };
      },
    },
    {
      endpoint: 'daily_alerts',
      priority: 9,
      description: '每日提醒發送 (webhook / email / LINE)',
      execute: async () => {
        // Rules:
        // - Always generate alerts (even if 0)
        // - Only actually deliver if at least 1 alert exists (sendWhenEmpty=false)
        //   OR if NOTIFY_SEND_EMPTY=true env is set
        const sendWhenEmpty = process.env.NOTIFY_SEND_EMPTY === 'true';
        const alertsResult = await generateDailyAlerts({ includeWatchlist: true, includeDataWarnings: true });
        const deliveryResult = await deliverAlerts(alertsResult, { sendWhenEmpty, minAlerts: 0 });

        const success = deliveryResult.channels.filter(c => c.status === 'success').length;
        const skipped = deliveryResult.channels.filter(c => c.status === 'skipped').length;
        const failed  = deliveryResult.channels.filter(c => c.status === 'failed').length;

        return {
          records: alertsResult.alerts.length,
          metadata: {
            alertCount: alertsResult.alerts.length,
            overallSeverity: alertsResult.overallSeverity,
            comparisonAvailable: alertsResult.comparisonAvailable,
            deliverySuccess: success,
            deliverySkipped: skipped,
            deliveryFailed: failed,
            skippedReason: deliveryResult.skippedReason,
          },
        };
      },
    },
    {
      endpoint: 'daily_cleanup',
      priority: 10,
      description: '資料保留清理 (snapshots / delivery logs)',
      execute: async () => {
        // Run with dryRun=false to perform actual cleanup.
        // Uses default policy: market=90d, candidates=60d, watchlist=60d, logs=90d.
        // Minimum retention is always 30d (enforced in DataRetentionService).
        const svc = new DataRetentionService({ dryRun: false });
        const summary = await svc.runAll();

        console.log(
          `[CRON] cleanup: scanned=${summary.totalScanned} deleted=${summary.totalDeleted}` +
          (summary.warnings.length > 0 ? ` warnings=${summary.warnings.join('; ')}` : '')
        );

        return {
          records: summary.totalDeleted,
          metadata: {
            dryRun: summary.dryRun,
            scanned: summary.totalScanned,
            deleted: summary.totalDeleted,
            skipped: summary.totalSkipped,
            tableResults: summary.results.map(r => ({
              table: r.table,
              cutoff: r.cutoffDate,
              scanned: r.scanned,
              deleted: r.deleted,
              error: r.error,
            })),
            warnings: summary.warnings,
          },
        };
      },
    },
  ];
}

/**
 * SafetyGuard blocks a state-changing run without a trackable taskId. Vercel Cron cannot send
 * one, but it marks every scheduled request with x-vercel-cron-schedule, so name the run after it.
 */
function resolveTaskId(req: NextRequest): string | undefined {
  const explicit = req.headers.get('x-task-id') ?? req.nextUrl.searchParams.get('taskId');
  if (explicit) return explicit;
  return req.headers.get('x-vercel-cron-schedule')
    ? `vercel-cron-daily-sync-${new Date().toISOString().slice(0, 10)}`
    : undefined;
}

export async function GET(req: NextRequest) {
  try {
    // Verify cron secret (optional security layer)
    const authHeader = req.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;

    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // T-04 Safety Guard: evaluate before executing any sync jobs
    const taskId = resolveTaskId(req);
    const safeRun = process.env.SAFE_RUN === 'true' || req.nextUrl.searchParams.get('safeRun') === 'true';

    const safety = evaluateSafetyMode({
      taskId,
      safeRun,
      dryRun: false,
      mayMutateState: true,      // daily-sync writes DB records
      mayCallExternalAi: false,  // daily-sync does not call LLM directly
    });

    if (safety.mode === 'BLOCKED') {
      return NextResponse.json(
        {
          ok: false,
          error: 'Request blocked by SafetyGuard.',
          safety: {
            mode: safety.mode,
            llmHardOff: safety.llmHardOff,
            taskIdAlert: { level: safety.taskIdAlert.level, requiresAction: safety.taskIdAlert.requiresAction },
          },
          reasons: safety.reasons,
          timestamp: new Date().toISOString(),
        },
        { status: 403 },
      );
    }

    console.log('[CRON] Daily sync triggered at', new Date().toISOString());

    const jobs = buildDailySyncJobs();
    const results = await runAllSyncs(jobs);

    const success = results.filter(r => r.status === 'success').length;
    const failed = results.filter(r => r.status === 'failed').length;
    const totalRecords = results.reduce((sum, r) => sum + (r.records || 0), 0);

    console.log(`[CRON] Daily sync complete: ${success}/${results.length} success, ${totalRecords} records`);

    return NextResponse.json({
      ok: true,
      summary: { total: results.length, success, failed, totalRecords },
      safety: {
        mode: safety.mode,
        llmHardOff: safety.llmHardOff,
        taskIdAlert: { level: safety.taskIdAlert.level, requiresAction: safety.taskIdAlert.requiresAction },
      },
      results: results.map(r => ({
        endpoint: r.endpoint,
        status: r.status,
        records: r.records,
        duration: r.duration,
        error: r.error,
      })),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('[CRON] Daily sync failed:', error);
    return NextResponse.json(
      { ok: false, error: 'Daily sync failed', timestamp: new Date().toISOString() },
      { status: 500 }
    );
  }
}
