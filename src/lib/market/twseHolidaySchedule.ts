/**
 * TWSE closures by year: the single source for every Taiwan trading calendar in this repo
 * (market/twTradingCalendar, onlineValidation/TwseTradingCalendar, backtest/TaiwanTradingCalendar).
 *
 * Source: 臺灣證券交易所「市場開休市日期」, all four years read on 2026-12-26:
 *   https://www.twse.com.tw/holidaySchedule/holidaySchedule?date=20270101&response=html
 *   (change the year in `date`; 2028 was still an empty table on that day)
 *
 * The dates are copied as TWSE lists them, including 「市場無交易，僅辦理結算交割作業」 days and
 * holidays that fall on a weekend. TWSE's rows for the first and last trading day are not closures
 * and are left out. Unscheduled closures such as typhoon days are not part of this list.
 *
 * TWSE publishes the next year around the end of October. Add the year here; until then
 * getTwseCalendarWarning() reports the gap and every weekday of that year counts as a trading day.
 */
const CLOSURES_BY_YEAR: Readonly<Record<number, readonly string[]>> = {
  // 民國 113 年
  2024: [
    '2024-01-01', // 開國紀念日
    '2024-02-06', '2024-02-07', // 市場無交易，僅辦理結算交割作業
    '2024-02-08', '2024-02-09', // 除夕前一日、除夕
    '2024-02-10', '2024-02-11', '2024-02-12', '2024-02-13', '2024-02-14', // 春節
    '2024-02-28', // 和平紀念日
    '2024-04-04', '2024-04-05', // 兒童節、民族掃墓節
    '2024-05-01', // 勞動節
    '2024-06-10', // 端午節
    '2024-09-17', // 中秋節
    '2024-10-10', // 國慶日
  ],
  // 民國 114 年
  2025: [
    '2025-01-01', // 開國紀念日
    '2025-01-23', '2025-01-24', // 市場無交易，僅辦理結算交割作業
    '2025-01-27', '2025-01-28', // 除夕前一日、除夕
    '2025-01-29', '2025-01-30', '2025-01-31', // 春節
    '2025-02-28', // 和平紀念日
    '2025-04-03', '2025-04-04', // 兒童節及民族掃墓節
    '2025-05-01', // 勞動節
    '2025-05-30', '2025-05-31', // 端午節（補假、當日）
    '2025-09-28', '2025-09-29', // 教師節（當日、補假）
    '2025-10-06', // 中秋節
    '2025-10-10', // 國慶日
    '2025-10-24', '2025-10-25', // 臺灣光復紀念日（補假、當日）
    '2025-12-25', // 行憲紀念日
  ],
  // 民國 115 年
  2026: [
    '2026-01-01', // 開國紀念日
    '2026-02-12', '2026-02-13', // 市場無交易，僅辦理結算交割作業
    '2026-02-15', '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', // 除夕及春節
    '2026-02-27', '2026-02-28', // 和平紀念日（補假、當日）
    '2026-04-03', '2026-04-04', '2026-04-05', '2026-04-06', // 兒童節及民族掃墓節（含補假）
    '2026-05-01', // 勞動節
    '2026-06-19', // 端午節
    '2026-09-25', // 中秋節
    '2026-09-28', // 教師節
    '2026-10-09', '2026-10-10', // 國慶日（補假、當日）
    '2026-10-25', '2026-10-26', // 臺灣光復紀念日（當日、補假）
    '2026-12-25', // 行憲紀念日
  ],
  // 民國 116 年
  2027: [
    '2027-01-01', // 開國紀念日
    '2027-02-02', '2027-02-03', // 市場無交易，僅辦理結算交割作業
    '2027-02-04', '2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08', // 除夕及春節
    '2027-02-09', '2027-02-10', // 春節補假
    '2027-02-28', '2027-03-01', // 和平紀念日（當日、補假）
    '2027-04-04', '2027-04-05', '2027-04-06', // 兒童節及民族掃墓節（含補假）
    '2027-04-30', '2027-05-01', // 勞動節（補假、當日）
    '2027-06-09', // 端午節
    '2027-09-15', // 中秋節
    '2027-09-28', // 教師節
    '2027-10-10', '2027-10-11', // 國慶日（當日、補假）
    '2027-10-25', // 臺灣光復紀念日
    '2027-12-24', '2027-12-25', // 行憲紀念日（補假、當日）
    '2027-12-31', // 117 年開國紀念日補假
  ],
};

/** Every listed closure, oldest first. */
export const TWSE_CLOSURES: readonly string[] = Object.values(CLOSURES_BY_YEAR).flat();

/** False when TWSE's closures of that year have not been added here yet. */
export function isTwseYearCovered(year: number): boolean {
  return year in CLOSURES_BY_YEAR;
}

/**
 * One line naming the year whose closures are missing, or null. From December on it also looks at
 * next year, because "next trading day" lookups already reach into January by then.
 *
 * @param dateIso Taiwan-local date, YYYY-MM-DD.
 */
export function getTwseCalendarWarning(dateIso: string): string | null {
  const year = Number(dateIso.slice(0, 4));
  const needed = dateIso.slice(5, 7) === '12' ? [year, year + 1] : [year];
  const missing = needed.filter(y => !isTwseYearCovered(y));
  if (missing.length === 0) return null;
  return `${missing.join('、')} 年的證交所休市日還沒收錄，該年平日會一律當成交易日，請更新 twseHolidaySchedule.ts`;
}
