/**
 * PriceAlertService
 *
 * Checks active price alerts against real stored quotes and sends the ones that are met.
 * Shared by /api/monitor/run and the daily-sync cron job.
 *
 * Rules:
 * - An alert closes only after at least one channel confirmed the send.
 * - Quotes are read straight from StockQuote. stockService.getStock() falls back to
 *   built-in sample prices, so it must not be used here.
 * - A missing, unusable or outdated quote never triggers; the reason is stored on the alert.
 * - An alert is claimed before sending, so overlapping checks cannot send it twice.
 */

import { prisma } from '@/lib/prisma';
import { getPreviousTaiwanTradingDay, toTaiwanDateIso } from '@/lib/market/twTradingCalendar';
import {
  deliverMessage,
  describeDeliveryFailure,
  type DeliveryEngineOptions,
} from '@/lib/notify/NotificationDeliveryEngine';

/** Keeps every line well inside LINE's per-message text limit. */
const ALERTS_PER_MESSAGE = 20;
/** A claim older than this belongs to a check that died; the alert may be sent again. */
const CLAIM_TTL_MS = 15 * 60 * 1000;

export type PriceAlertOutcome =
  | 'not_met'
  | 'delivered'
  | 'delivery_failed'
  | 'no_quote'
  | 'stale_quote'
  | 'quote_unavailable'
  | 'unsupported_type'
  | 'already_sending';

export interface PriceAlertCheckDetail {
  id: number;
  symbol: string;
  outcome: PriceAlertOutcome;
  note: string;
}

export interface PriceAlertCheckResult {
  checked: number;
  /** Alerts whose condition was met in this check. */
  triggered: number;
  /** Alerts sent through at least one channel and closed. */
  delivered: number;
  /** Alerts that were met but reached no channel; they stay active. */
  undelivered: number;
  /** Alerts that could not be judged (no quote, outdated quote, read failure, unknown type). */
  skipped: number;
  details: PriceAlertCheckDetail[];
}

export interface PriceAlertCheckOptions extends Pick<
  DeliveryEngineOptions,
  'providers' | 'maxRetries' | 'retryDelayMs'
> {
  now?: Date;
}

interface Quote {
  name: string;
  date: string;
  close: number;
  /** null when the previous close cannot be derived */
  changePercent: number | null;
}

type QuoteLookup =
  | { ok: true; quote: Quote }
  | { ok: false; outcome: 'no_quote' | 'stale_quote' | 'quote_unavailable'; note: string };

type Evaluation =
  | { met: true; line: string }
  | { met: false; outcome: PriceAlertOutcome; note: string };

type AlertRow = Awaited<ReturnType<typeof prisma.priceAlert.findMany>>[number];

/**
 * The oldest quote date still accepted: the trading day before the latest one. TWSE's daily
 * feed can publish after the 15:00 cron run, so demanding today's close could keep an alert
 * silent forever. The message always states the quote date.
 */
export function oldestUsableQuoteDate(now: Date): string {
  const latest = getPreviousTaiwanTradingDay(now);
  const dayBeforeLatest = new Date(new Date(`${latest}T12:00:00+08:00`).getTime() - 24 * 60 * 60 * 1000);
  return getPreviousTaiwanTradingDay(dayBeforeLatest);
}

async function loadQuote(symbol: string, now: Date): Promise<QuoteLookup> {
  let row;
  try {
    row = await prisma.stockQuote.findFirst({
      where: { stockId: symbol },
      orderBy: { date: 'desc' },
      select: { date: true, close: true, change: true, stock: { select: { name: true } } },
    });
  } catch (error) {
    console.error(`[PriceAlert] Reading the quote of ${symbol} failed:`, error);
    return { ok: false, outcome: 'quote_unavailable', note: '報價讀取失敗，未使用內建假資料判斷' };
  }

  if (!row) return { ok: false, outcome: 'no_quote', note: '資料庫沒有這檔股票的報價' };
  // TWSE prints "--" for a day without trades, which is stored as 0.
  if (!(row.close > 0)) return { ok: false, outcome: 'no_quote', note: `${row.date} 沒有成交價` };

  const oldest = oldestUsableQuoteDate(now);
  const isIsoDate = /^\d{4}-\d{2}-\d{2}$/.test(row.date);
  if (!isIsoDate || row.date < oldest || row.date > toTaiwanDateIso(now)) {
    return { ok: false, outcome: 'stale_quote', note: `報價日期 ${row.date} 不可用，至少要 ${oldest}` };
  }

  const previousClose = row.close - row.change;
  const changePercent = previousClose > 0
    ? Math.round((row.change / previousClose) * 1_000_000) / 10_000
    : null;
  return { ok: true, quote: { name: row.stock.name, date: row.date, close: row.close, changePercent } };
}

function evaluate(alert: AlertRow, lookup: QuoteLookup): Evaluation {
  if (!lookup.ok) return { met: false, outcome: lookup.outcome, note: lookup.note };

  const { name, date, close, changePercent } = lookup.quote;
  const stock = `${name} (${alert.symbol})`;

  if (alert.type === 'above' || alert.type === 'below') {
    const above = alert.type === 'above';
    if (above ? close >= alert.target : close <= alert.target) {
      return {
        met: true,
        line: `${above ? '🚀' : '📉'} ${stock} 收盤 ${close}，已${above ? '突破' : '跌破'} ${alert.target}（${date}）`,
      };
    }
    return { met: false, outcome: 'not_met', note: `未達條件：收盤 ${close}（${date}）` };
  }

  if (alert.type === 'change_up' || alert.type === 'change_down') {
    if (changePercent === null) {
      return { met: false, outcome: 'no_quote', note: `${date} 沒有可計算漲跌幅的前一日收盤價` };
    }
    const up = alert.type === 'change_up';
    const shown = `${changePercent > 0 ? '+' : ''}${changePercent.toFixed(2)}%`;
    const threshold = up ? alert.target : -Math.abs(alert.target);
    if (up ? changePercent >= threshold : changePercent <= threshold) {
      return {
        met: true,
        line: `${up ? '🔥' : '❄️'} ${stock} 單日${up ? '漲' : '跌'}幅 ${shown}，已達 ${threshold}%（${date}）`,
      };
    }
    return { met: false, outcome: 'not_met', note: `未達條件：漲跌幅 ${shown}（${date}）` };
  }

  return { met: false, outcome: 'unsupported_type', note: `不支援的提醒類型：${alert.type}` };
}

/** Takes the exclusive right to send this alert; false when another check has it or closed it. */
async function claim(alert: AlertRow, now: Date): Promise<boolean> {
  const { count } = await prisma.priceAlert.updateMany({
    where: {
      id: alert.id,
      isActive: true,
      OR: [{ sendClaimedAt: null }, { sendClaimedAt: { lt: new Date(now.getTime() - CLAIM_TTL_MS) } }],
    },
    data: { sendClaimedAt: now },
  });
  return count === 1;
}

/**
 * Records a finished send. One retry, then only a log line: the message is already out, and
 * throwing would make the caller run the check again. The claim stays and blocks a resend.
 */
async function recordSend(ids: number[], data: Parameters<typeof prisma.priceAlert.updateMany>[0]['data']) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await prisma.priceAlert.updateMany({ where: { id: { in: ids } }, data });
      return;
    } catch (error) {
      console.error(`[PriceAlert] Saving the send result failed (attempt ${attempt}/2):`, error);
    }
  }
}

export async function checkPriceAlerts(options: PriceAlertCheckOptions = {}): Promise<PriceAlertCheckResult> {
  const now = options.now ?? new Date();
  const alerts = await prisma.priceAlert.findMany({ where: { isActive: true }, orderBy: { id: 'asc' } });
  const details: PriceAlertCheckDetail[] = [];
  const toSend: Array<{ alert: AlertRow; line: string }> = [];
  const quotes = new Map<string, QuoteLookup>();

  for (const alert of alerts) {
    let lookup = quotes.get(alert.symbol);
    if (!lookup) {
      lookup = await loadQuote(alert.symbol, now);
      quotes.set(alert.symbol, lookup);
    }

    const evaluation = evaluate(alert, lookup);
    if (evaluation.met) {
      if (await claim(alert, now)) {
        toSend.push({ alert, line: evaluation.line });
      } else {
        details.push({ id: alert.id, symbol: alert.symbol, outcome: 'already_sending', note: '另一次檢查正在送出' });
      }
      continue;
    }

    await prisma.priceAlert.updateMany({
      where: { id: alert.id },
      data: { lastCheckedAt: now, lastCheckNote: evaluation.note },
    });
    details.push({ id: alert.id, symbol: alert.symbol, outcome: evaluation.outcome, note: evaluation.note });
  }

  for (let i = 0; i < toSend.length; i += ALERTS_PER_MESSAGE) {
    const batch = toSend.slice(i, i + ALERTS_PER_MESSAGE);
    const failure = await send(batch, now, options);
    const ids = batch.map(({ alert }) => alert.id);

    await recordSend(ids, failure === null
      ? {
          isActive: false,
          triggered: true,
          lastCheckedAt: now,
          lastCheckNote: '條件達成，已送出',
          lastDeliveryError: null,
          sendClaimedAt: null,
        }
      : {
          lastCheckedAt: now,
          lastCheckNote: '條件達成，但通知沒有送出，下次檢查會再試',
          lastDeliveryError: failure,
          sendClaimedAt: null,
        });

    for (const { alert, line } of batch) {
      details.push({
        id: alert.id,
        symbol: alert.symbol,
        outcome: failure === null ? 'delivered' : 'delivery_failed',
        note: failure === null ? line : `${line}；${failure}`,
      });
    }
  }

  const count = (...outcomes: PriceAlertOutcome[]) => details.filter(d => outcomes.includes(d.outcome)).length;
  const delivered = count('delivered');
  const undelivered = count('delivery_failed');
  return {
    checked: alerts.length,
    triggered: delivered + undelivered,
    delivered,
    undelivered,
    skipped: count('no_quote', 'stale_quote', 'quote_unavailable', 'unsupported_type'),
    details,
  };
}

/** Sends one batch; returns null on success or the reason nothing was delivered. */
async function send(
  batch: Array<{ alert: AlertRow; line: string }>,
  now: Date,
  options: PriceAlertCheckOptions,
): Promise<string | null> {
  try {
    const result = await deliverMessage(
      {
        kind: 'price_alert',
        title: `到價提醒（${batch.length} 則）`,
        body: batch.map(({ line }) => `- ${line}`).join('\n'),
        reportDate: toTaiwanDateIso(now),
        severity: 'caution',
        alertCount: batch.length,
        metadata: { alertIds: batch.map(({ alert }) => alert.id) },
      },
      {
        providers: options.providers,
        // The cron job has five minutes for every sync job, so give up sooner than the daily digest.
        maxRetries: options.maxRetries ?? 1,
        retryDelayMs: options.retryDelayMs ?? 1_000,
      },
    );
    return describeDeliveryFailure(result);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
