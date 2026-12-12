import { NextResponse } from 'next/server';

export type IntParamResult<T> =
    | { ok: true; value: T }
    | { ok: false; response: NextResponse };

export interface IntParamOptions {
    /** 參數省略或為空字串時使用的值。 */
    defaultValue?: number;
    /** 允許的最小值，預設 1（正整數）。 */
    min?: number;
    /** 超過時截到這個值，沿用各 route 既有的上限行為。 */
    max?: number;
}

function describeMin(min: number): string {
    if (min <= 0) return '非負整數';
    if (min === 1) return '正整數';
    return `大於等於 ${min} 的整數`;
}

/**
 * 讀取整數 query 參數，所有 API route 共用。
 *
 * - 省略或空字串：回傳 defaultValue。
 * - 明確提供但不是純數字、或小於 min：回 422 `{ error, field }`，
 *   不再讓 parseInt 靜默截斷（'1.5'→1、'10abc'→10）、變成 NaN 或負值。
 * - 大於 max：截到 max。
 */
export function readIntParam(
    params: URLSearchParams,
    name: string,
    options: IntParamOptions & { defaultValue: number },
): IntParamResult<number>;
export function readIntParam(
    params: URLSearchParams,
    name: string,
    options?: IntParamOptions,
): IntParamResult<number | undefined>;
export function readIntParam(
    params: URLSearchParams,
    name: string,
    options: IntParamOptions = {},
): IntParamResult<number | undefined> {
    const { defaultValue, min = 1, max } = options;
    const raw = params.get(name);
    if (raw === null || raw === '') return { ok: true, value: defaultValue };

    const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
    if (!Number.isSafeInteger(value) || value < min) {
        return {
            ok: false,
            response: NextResponse.json(
                { error: `${name} 必須為${describeMin(min)}`, field: name },
                { status: 422 },
            ),
        };
    }
    return { ok: true, value: max !== undefined ? Math.min(value, max) : value };
}
