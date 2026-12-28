/**
 * FrozenReplayCalendarV1.ts — the approximate calendar the frozen replay corpora were built with.
 *
 * The p0hardreset, p1baseline, p3active and p19active corpora store outcome dates counted with the
 * v1 list, which misses some TWSE closures and closes some trading days (such as 2026-02-23) by mistake. Counting them with
 * the official schedule would move the outcome date of about 54% of their rows, so the replay path
 * (RealPriceOutcomeResolver) keeps v1 and still reproduces them. Everything else uses
 * TwseTradingCalendar.
 *
 * Do not correct or extend this list. From 2026-06-01 on, after the last frozen outcome date, the
 * official schedule applies.
 */
import { TWSE_CLOSURES } from '../market/twseHolidaySchedule';
import { addTwseTradingDays, isWeekend } from './TwseTradingCalendar';

export const FROZEN_REPLAY_CALENDAR_VERSION = 'twse-static-2024-2026-v1';

const V1_ENDS_BEFORE = '2026-06-01';

const V1_CLOSURES: ReadonlySet<string> = new Set([
    '2024-01-01', '2024-02-08', '2024-02-09', '2024-02-10', '2024-02-11', '2024-02-12',
    '2024-02-13', '2024-02-14', '2024-02-28', '2024-04-04', '2024-04-05', '2024-05-01',
    '2024-06-10', '2024-09-17', '2024-10-10', '2024-12-25',
    '2025-01-01', '2025-01-27', '2025-01-28', '2025-01-29', '2025-01-30', '2025-01-31',
    '2025-02-04', '2025-02-28', '2025-04-03', '2025-04-04', '2025-05-01', '2025-05-30',
    '2025-05-31', '2025-10-06', '2025-10-10',
    '2026-01-01', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', '2026-02-23',
    '2026-02-24', '2026-02-28', '2026-04-03', '2026-04-04', '2026-05-01',
    ...TWSE_CLOSURES.filter(date => date >= V1_ENDS_BEFORE),
]);

/** addTwseTradingDays() as it counted when the frozen corpora were built. */
export function addFrozenReplayTradingDays(startDate: string, tradingDays: number): string {
    return addTwseTradingDays(startDate, tradingDays, date => !isWeekend(date) && !V1_CLOSURES.has(date));
}
