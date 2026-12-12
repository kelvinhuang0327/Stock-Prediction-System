/**
 * /api/system/cleanup — Data retention cleanup endpoint
 *
 * Query params:
 *   dryRun=true|false          — default: true (safe by default)
 *   retentionDays=N            — applies to all tables (overridable per-table below)
 *   marketDays=N               — DailyMarketSnapshot retention (default: 90)
 *   candidateDays=N            — DailyCandidateSnapshot retention (default: 60)
 *   watchlistDays=N            — DailyWatchlistSnapshot retention (default: 60)
 *   portfolioImpactDays=N      — PortfolioImpactSnapshot retention (default: 180)
 *   logDays=N                  — NotificationDeliveryLog retention (default: 90)
 *
 * Safety:
 *   - Default is dryRun=true — must explicitly pass dryRun=false to delete
 *   - Minimum retention is always 30 days (enforced in service layer)
 *   - Today's data is never deleted
 *
 * Returns: CleanupSummary
 */

import { NextRequest, NextResponse } from 'next/server';
import { readIntParam } from '@/lib/http/queryParams';
import { DataRetentionService, DEFAULT_RETENTION_POLICY, MIN_RETENTION_DAYS } from '@/lib/data/DataRetentionService';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  // Default to dryRun=true for safety — require explicit opt-in to real deletes
  const dryRun = searchParams.get('dryRun') !== 'false';

  // 明確提供但不是正整數的天數回 422，不再讓 parseInt 變成 NaN 傳進清理服務。
  const dayParams = {
    retentionDays: readIntParam(searchParams, 'retentionDays'),
    marketDays: readIntParam(searchParams, 'marketDays'),
    candidateDays: readIntParam(searchParams, 'candidateDays'),
    watchlistDays: readIntParam(searchParams, 'watchlistDays'),
    portfolioImpactDays: readIntParam(searchParams, 'portfolioImpactDays'),
    logDays: readIntParam(searchParams, 'logDays'),
  };
  for (const param of Object.values(dayParams)) {
    if (!param.ok) return param.response;
  }
  const days = (key: keyof typeof dayParams): number | undefined => {
    const param = dayParams[key];
    return param.ok ? param.value : undefined;
  };

  // Global override (applied to all tables if per-table not specified)
  const retentionDays = days('retentionDays');
  const globalDays = retentionDays !== undefined
    ? Math.max(retentionDays, MIN_RETENTION_DAYS)
    : undefined;

  const policy = {
    dailyMarketSnapshot: days('marketDays') ?? globalDays ?? DEFAULT_RETENTION_POLICY.dailyMarketSnapshot,
    dailyCandidateSnapshot: days('candidateDays') ?? globalDays ?? DEFAULT_RETENTION_POLICY.dailyCandidateSnapshot,
    dailyWatchlistSnapshot: days('watchlistDays') ?? globalDays ?? DEFAULT_RETENTION_POLICY.dailyWatchlistSnapshot,
    portfolioImpactSnapshot: days('portfolioImpactDays') ?? globalDays ?? DEFAULT_RETENTION_POLICY.portfolioImpactSnapshot,
    notificationDeliveryLog: days('logDays') ?? globalDays ?? DEFAULT_RETENTION_POLICY.notificationDeliveryLog,
  };

  try {
    const svc = new DataRetentionService({ dryRun, policy });
    const summary = await svc.runAll();

    return NextResponse.json({
      ok: true,
      ...summary,
    });
  } catch (error) {
    console.error('[Cleanup API] Error:', error);
    return NextResponse.json(
      { ok: false, error: '清理程序執行失敗', detail: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
