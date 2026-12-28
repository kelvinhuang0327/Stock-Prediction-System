/** @jest-environment node */
import { getTwseCalendarWarning, isTwseYearCovered, TWSE_CLOSURES } from '../twseHolidaySchedule';

describe('twseHolidaySchedule', () => {
  it.each([[2023, false], [2024, true], [2025, true], [2026, true], [2027, true], [2028, false]])(
    '%i covered: %s', (year, covered) => {
      expect(isTwseYearCovered(year)).toBe(covered);
    });

  it.each([
    ['2026-12-31', null],
    ['2027-01-01', null],
    ['2027-11-30', null],
    ['2027-12-01', '2028 年'],
    ['2028-01-01', '2028 年'],
    ['2028-12-31', '2028、2029 年'],
  ])('%s: %s', (date, years) => {
    const warning = getTwseCalendarWarning(date);
    if (years === null) expect(warning).toBeNull();
    else expect(warning).toMatch(new RegExp(`^${years}的證交所休市日還沒收錄`));
  });

  it('lists real dates once, in order', () => {
    const real = TWSE_CLOSURES.every(d => new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d);
    expect(real).toBe(true);
    expect([...new Set(TWSE_CLOSURES)].sort()).toEqual(TWSE_CLOSURES);
  });
});
