/**
 * ValidateRouteWindow.ts — /api/backtest/validate 日期界限與輸入分類
 *
 * Phase 6: 修復 validate route 的日期界限與 500/422 錯誤分類。
 *
 * 先前行為（缺陷）：
 * 1. startDate 以「現在」起算而非 asOfDate：傳入歷史 asOfDate 時，
 *    查詢窗 [now-months, asOfDate] 被截斷甚至反轉，誤報資料不足 (404)。
 * 2. 無效 asOfDate 使 resolveAsOfDate throw，落入 catch-all 回 500，
 *    而非客戶端輸入錯誤的 422。
 * 3. months 為 NaN / 非數字時 Math.max/min 傳播 NaN，
 *    Invalid Date 的 toISOString() throw RangeError，同樣誤回 500。
 * 4. 格式正確但日曆不存在的日期（如 2026-02-30）通過 regex 後
 *    直接進 DB 字串比較，結果不可預期。
 *
 * 本模組為純函式：不碰 DB、不改策略/回測語意，僅解析查詢窗與分類輸入錯誤。
 * months 超出 3-24 的有限數字維持既有 clamp 行為（不改 API 契約）。
 */

import {
  resolveAsOfDate,
  InvalidAsOfDateError,
} from '@/lib/data/AsOfDataGate';

export const VALIDATE_MONTHS_MIN = 3;
export const VALIDATE_MONTHS_MAX = 24;
export const VALIDATE_MONTHS_DEFAULT = 12;

export type ValidateWindowResult =
  | {
      ok: true;
      /** YYYY-MM-DD */
      asOfDate: string;
      /** YYYYMMDD（DB 字串比較格式） */
      asOfDb: string;
      /** YYYYMMDD，asOfDate 往前 months 個月（月末 clamp） */
      startDateDb: string;
      /** clamp 後實際使用的月數 */
      months: number;
    }
  | {
      ok: false;
      field: 'months' | 'asOfDate';
      message: string;
    };

/** 檢查 YYYY-MM-DD 是否為真實存在的日曆日期（regex 只驗格式）。 */
function isRealCalendarDate(iso: string): boolean {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * asOfDate 往前推 months 個月，回傳 YYYYMMDD。
 * 月末 clamp：2026-05-31 往前 3 個月 → 2026-02-28（而非 JS setMonth 的 03-03 溢位）。
 */
function subtractMonthsDb(asOfDate: string, months: number): string {
  const [y, m, d] = asOfDate.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 - months, 1));
  const ty = target.getUTCFullYear();
  const tm = target.getUTCMonth();
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${ty}${pad(tm + 1)}${pad(day)}`;
}

/**
 * 解析 validate route 的查詢窗。
 * 輸入錯誤回 { ok: false } 供 route 回 422，不 throw。
 */
export function resolveValidateWindow(
  monthsRaw: unknown,
  asOfDateRaw: unknown,
): ValidateWindowResult {
  // months：undefined 用預設；有限數字 clamp 3-24（既有契約）；
  // 其餘（NaN/Infinity/字串/null/布林/物件）為輸入錯誤。
  let months = VALIDATE_MONTHS_DEFAULT;
  if (monthsRaw !== undefined) {
    if (typeof monthsRaw !== 'number' || !Number.isFinite(monthsRaw)) {
      return {
        ok: false,
        field: 'months',
        message: `months 必須為 ${VALIDATE_MONTHS_MIN}-${VALIDATE_MONTHS_MAX} 的數字`,
      };
    }
    months = Math.trunc(
      Math.max(VALIDATE_MONTHS_MIN, Math.min(VALIDATE_MONTHS_MAX, monthsRaw)),
    );
  }

  // asOfDate：undefined/null/'' 沿用 resolveAsOfDate 預設（今日）；
  // 非字串或格式錯誤為輸入錯誤；格式正確但日曆不存在亦然。
  if (
    asOfDateRaw !== undefined &&
    asOfDateRaw !== null &&
    typeof asOfDateRaw !== 'string'
  ) {
    return {
      ok: false,
      field: 'asOfDate',
      message: 'asOfDate 必須為 YYYY-MM-DD 格式字串',
    };
  }
  let asOfDate: string;
  try {
    asOfDate = resolveAsOfDate(asOfDateRaw as string | null | undefined);
  } catch (error) {
    if (error instanceof InvalidAsOfDateError) {
      return {
        ok: false,
        field: 'asOfDate',
        message: 'asOfDate 必須為 YYYY-MM-DD 格式',
      };
    }
    throw error;
  }
  if (!isRealCalendarDate(asOfDate)) {
    return {
      ok: false,
      field: 'asOfDate',
      message: `asOfDate 不是有效的日曆日期: ${asOfDate}`,
    };
  }

  return {
    ok: true,
    asOfDate,
    asOfDb: asOfDate.replace(/-/g, ''),
    startDateDb: subtractMonthsDb(asOfDate, months),
    months,
  };
}
