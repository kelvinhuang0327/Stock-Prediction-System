/**
 * Lightweight Taiwan (TWSE) trading calendar.
 *
 * Weekends plus the closures in twseHolidaySchedule.ts. Years that are not listed there only
 * skip weekends; getTwseCalendarWarning() tells when that happens.
 *
 * All date logic uses Taiwan local time (UTC+8).
 */
import { TWSE_CLOSURES } from './twseHolidaySchedule';

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Returns the ISO date string "YYYY-MM-DD" for a Date in Taiwan time (UTC+8). */
export function toTaiwanDateIso(date: Date): string {
  const tw = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  return tw.toISOString().slice(0, 10);
}

/** Returns the day-of-week (0=Sun … 6=Sat) for a Taiwan-local date ISO string. */
function twDayOfWeek(twDateIso: string): number {
  return new Date(`${twDateIso}T12:00:00+08:00`).getDay();
}

function isWeekend(twDateIso: string): boolean {
  const dow = twDayOfWeek(twDateIso);
  return dow === 0 || dow === 6;
}

const TWSE_CLOSURE_SET: ReadonlySet<string> = new Set(TWSE_CLOSURES);

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Returns true if the given Date is a TWSE trading day
 * (weekday that is not a listed TWSE closure).
 */
export function isTaiwanTradingDay(date: Date): boolean {
  const iso = toTaiwanDateIso(date);
  if (isWeekend(iso)) return false;
  if (TWSE_CLOSURE_SET.has(iso)) return false;
  return true;
}

/**
 * Returns the most recent Taiwan trading day on or before the given date (ISO string).
 * If the given date is itself a trading day, returns that date.
 * Looks back up to 14 calendar days.
 */
export function getPreviousTaiwanTradingDay(date: Date): string {
  for (let lag = 0; lag <= 14; lag++) {
    const candidate = new Date(date.getTime() - lag * 24 * 60 * 60 * 1000);
    if (isTaiwanTradingDay(candidate)) {
      return toTaiwanDateIso(candidate);
    }
  }
  throw new Error('Could not find previous Taiwan trading day within 14 days');
}

/**
 * Returns the next Taiwan trading day strictly after the given date (ISO string).
 * Looks ahead up to 14 calendar days.
 */
export function getNextTaiwanTradingDay(date: Date): string {
  for (let step = 1; step <= 14; step++) {
    const candidate = new Date(date.getTime() + step * 24 * 60 * 60 * 1000);
    if (isTaiwanTradingDay(candidate)) {
      return toTaiwanDateIso(candidate);
    }
  }
  throw new Error('Could not find next Taiwan trading day within 14 days');
}

// ---------------------------------------------------------------------------
// Quote freshness classification
// ---------------------------------------------------------------------------

export type MarketCalendarStatus =
  | 'MARKET_CLOSED_HOLIDAY'
  | 'MARKET_CLOSED_WEEKEND'
  | 'MARKET_OPEN';

export type QuoteFreshnessLabel =
  /** Quote is current for today (trading day, quote matches today). */
  | 'QUOTE_CURRENT'
  /** Market is closed today; quote is current as of the last trading day;
   *  next update expected on the next trading day. */
  | 'QUOTE_EXPECTED_NEXT_TRADING_DAY'
  /** Market was open but quote has not yet advanced to the expected date. */
  | 'QUOTE_SYNC_DELAYED'
  /** Quote is older than 48 h on a trading day — downstream stale guard active. */
  | 'QUOTE_STALE_BLOCKED';

export interface QuoteFreshness {
  latestQuoteDate: string;
  /** ISO date of the most recent Taiwan trading day at or before `now`. */
  expectedQuoteDate: string;
  marketCalendarStatus: MarketCalendarStatus;
  freshnessClassification: QuoteFreshnessLabel;
  /** ISO date of the next Taiwan trading day after `now`. */
  nextExpectedTradingDate: string;
  /** True when the quote is BEHIND the expected trading day AND its age exceeds 48 h.
   *  Always false when the market is closed (holiday/weekend) and the quote is current
   *  as of the most-recent trading day — even if calendar time exceeds 48 h. */
  isStale: boolean;
}

/**
 * Classifies the freshness of a stock quote against the Taiwan market calendar.
 *
 * @param latestQuoteDate ISO date of the latest persisted quote (e.g. "2026-04-30").
 * @param now             Reference timestamp (defaults to `new Date()`).
 */
export function classifyQuoteFreshness(
  latestQuoteDate: string,
  now: Date = new Date(),
): QuoteFreshness {
  const todayIso = toTaiwanDateIso(now);
  const isTodayTrading = isTaiwanTradingDay(now);
  const isTodayWeekend = isWeekend(todayIso);

  // Most recent trading day on or before today
  const expectedQuoteDate = getPreviousTaiwanTradingDay(now);
  const nextExpectedTradingDate = getNextTaiwanTradingDay(now);

  // Market status for today
  let marketCalendarStatus: MarketCalendarStatus;
  if (!isTodayTrading) {
    marketCalendarStatus = isTodayWeekend
      ? 'MARKET_CLOSED_WEEKEND'
      : 'MARKET_CLOSED_HOLIDAY';
  } else {
    marketCalendarStatus = 'MARKET_OPEN';
  }

  // Is the quote current relative to the last expected trading day?
  const isUpToDate = latestQuoteDate >= expectedQuoteDate;

  // Stale guard: compare against Taiwan EOD (16:00 +08:00) of latestQuoteDate.
  // A quote is only considered stale when it is BEHIND the expected trading day AND
  // has aged more than 48 h. If the market is closed (holiday/weekend) and the quote
  // matches the most-recent trading day, it is NOT stale — even if calendar time
  // exceeds 48 h — because no new data was expected.
  const latestQuoteEod = new Date(`${latestQuoteDate}T16:00:00+08:00`).getTime();
  const ageMs = now.getTime() - latestQuoteEod;
  const isStale = !isUpToDate && ageMs > 48 * 60 * 60 * 1000;

  let freshnessClassification: QuoteFreshnessLabel;
  if (isUpToDate) {
    freshnessClassification = !isTodayTrading
      ? 'QUOTE_EXPECTED_NEXT_TRADING_DAY'
      : 'QUOTE_CURRENT';
  } else if (isStale) {
    freshnessClassification = 'QUOTE_STALE_BLOCKED';
  } else {
    freshnessClassification = 'QUOTE_SYNC_DELAYED';
  }

  return {
    latestQuoteDate,
    expectedQuoteDate,
    marketCalendarStatus,
    freshnessClassification,
    nextExpectedTradingDate,
    isStale,
  };
}
