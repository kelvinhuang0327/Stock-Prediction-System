/** @jest-environment node */
import {
  getNextTaiwanTradingDay,
  getPreviousTaiwanTradingDay,
  isTaiwanTradingDay as isMarketTradingDay,
} from '../twTradingCalendar';
import { addTwseTradingDays, isTwseTradingDay } from '@/lib/onlineValidation/TwseTradingCalendar';
import { buildTaiwanTradingCalendar } from '@/lib/backtest/TaiwanTradingCalendar';

const noon = (iso: string) => new Date(`${iso}T12:00:00+08:00`);
const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const backtest = buildTaiwanTradingCalendar({ startDate: '2024-01-01', endDate: '2027-12-31' }).tradingDateSet;

const CALENDARS: Array<[string, (iso: string) => boolean]> = [
  ['market', iso => isMarketTradingDay(noon(iso))],
  ['onlineValidation', isTwseTradingDay],
  ['backtest', iso => backtest.has(iso)],
];

/**
 * Weekday closures typed in from TWSE's yearly schedule (checked 2026-12-26), on purpose not
 * read from the module under test: [last trading day before, closed weekdays, first day after].
 */
const CLOSED: Record<string, Array<[string, string[], string]>> = {
  '2024': [
    ['2023-12-29', ['2024-01-01'], '2024-01-02'],
    ['2024-02-05', ['2024-02-06', '2024-02-07', '2024-02-08', '2024-02-09', '2024-02-12', '2024-02-13', '2024-02-14'], '2024-02-15'],
    ['2024-02-27', ['2024-02-28'], '2024-02-29'],
    ['2024-04-03', ['2024-04-04', '2024-04-05'], '2024-04-08'],
    ['2024-04-30', ['2024-05-01'], '2024-05-02'],
    ['2024-06-07', ['2024-06-10'], '2024-06-11'],
    ['2024-09-16', ['2024-09-17'], '2024-09-18'],
    ['2024-10-09', ['2024-10-10'], '2024-10-11'],
  ],
  '2025': [
    ['2024-12-31', ['2025-01-01'], '2025-01-02'],
    ['2025-01-22', ['2025-01-23', '2025-01-24', '2025-01-27', '2025-01-28', '2025-01-29', '2025-01-30', '2025-01-31'], '2025-02-03'],
    ['2025-02-27', ['2025-02-28'], '2025-03-03'],
    ['2025-04-02', ['2025-04-03', '2025-04-04'], '2025-04-07'],
    ['2025-04-30', ['2025-05-01'], '2025-05-02'],
    ['2025-05-29', ['2025-05-30'], '2025-06-02'],
    ['2025-09-26', ['2025-09-29'], '2025-09-30'],
    ['2025-10-03', ['2025-10-06'], '2025-10-07'],
    ['2025-10-09', ['2025-10-10'], '2025-10-13'],
    ['2025-10-23', ['2025-10-24'], '2025-10-27'],
    ['2025-12-24', ['2025-12-25'], '2025-12-26'],
  ],
  '2026': [
    ['2025-12-31', ['2026-01-01'], '2026-01-02'],
    ['2026-02-11', ['2026-02-12', '2026-02-13', '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20'], '2026-02-23'],
    ['2026-02-26', ['2026-02-27'], '2026-03-02'],
    ['2026-04-02', ['2026-04-03', '2026-04-06'], '2026-04-07'],
    ['2026-04-30', ['2026-05-01'], '2026-05-04'],
    ['2026-06-18', ['2026-06-19'], '2026-06-22'],
    ['2026-09-24', ['2026-09-25', '2026-09-28'], '2026-09-29'],
    ['2026-10-08', ['2026-10-09'], '2026-10-12'],
    ['2026-10-23', ['2026-10-26'], '2026-10-27'],
    ['2026-12-24', ['2026-12-25'], '2026-12-28'],
  ],
  '2027': [
    ['2026-12-31', ['2027-01-01'], '2027-01-04'],
    ['2027-02-01', ['2027-02-02', '2027-02-03', '2027-02-04', '2027-02-05', '2027-02-08', '2027-02-09', '2027-02-10'], '2027-02-11'],
    ['2027-02-26', ['2027-03-01'], '2027-03-02'],
    ['2027-04-02', ['2027-04-05', '2027-04-06'], '2027-04-07'],
    ['2027-04-29', ['2027-04-30'], '2027-05-03'],
    ['2027-06-08', ['2027-06-09'], '2027-06-10'],
    ['2027-09-14', ['2027-09-15'], '2027-09-16'],
    ['2027-09-27', ['2027-09-28'], '2027-09-29'],
    ['2027-10-08', ['2027-10-11'], '2027-10-12'],
    ['2027-10-22', ['2027-10-25'], '2027-10-26'],
    ['2027-12-23', ['2027-12-24'], '2027-12-27'],
    // 2028-01-01 is a Saturday, so its make-up day closes the last weekday of 2027.
    ['2027-12-30', ['2027-12-31'], '2028-01-03'],
  ],
};

describe.each(CALENDARS)('%s calendar follows the TWSE schedule', (_name, isTradingDay) => {
  it.each(Object.keys(CLOSED))('%s: every weekday is open except the announced closures', year => {
    const closed = new Set(CLOSED[year].flatMap(([, days]) => days));
    const wrong: string[] = [];
    for (let iso = `${year}-01-01`; iso.startsWith(year); iso = shift(iso, 1)) {
      const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
      const expected = dow !== 0 && dow !== 6 && !closed.has(iso);
      if (isTradingDay(iso) !== expected) wrong.push(`${iso} should be ${expected ? 'open' : 'closed'}`);
    }
    expect(wrong).toEqual([]);
  });

  it('2027-01-01 is not a trading day', () => {
    expect(isTradingDay('2027-01-01')).toBe(false);
  });
});

describe('looking up the trading days around a closure', () => {
  const rows = Object.values(CLOSED).flat();

  it.each(rows)('%s | closed %j | %s', (before, closed, after) => {
    expect(getPreviousTaiwanTradingDay(noon(before))).toBe(before);
    expect(getNextTaiwanTradingDay(noon(before))).toBe(after);
    expect(addTwseTradingDays(before, 1)).toBe(after);
    // From every day of the break, weekends included.
    for (let iso = shift(before, 1); iso < after; iso = shift(iso, 1)) {
      expect(getPreviousTaiwanTradingDay(noon(iso))).toBe(before);
      expect(getNextTaiwanTradingDay(noon(iso))).toBe(after);
    }
    expect(closed.every(d => d > before && d < after)).toBe(true);
  });
});
