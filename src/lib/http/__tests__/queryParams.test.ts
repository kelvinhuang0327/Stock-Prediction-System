/** @jest-environment node */

import { readIntParam } from '../queryParams';

const params = (query: string) => new URLSearchParams(query);

describe('readIntParam', () => {
    it.each([
        ['省略時用預設值', '', { defaultValue: 20 }, 20],
        ['空字串時用預設值', 'limit=', { defaultValue: 20 }, 20],
        ['沒有預設值時回 undefined', '', {}, undefined],
        ['一般正整數', 'limit=7', { defaultValue: 20 }, 7],
        ['超過上限時截到上限', 'limit=500', { defaultValue: 20, max: 100 }, 100],
        ['min 為 0 時接受 0', 'limit=0', { defaultValue: 20, min: 0 }, 0],
        ['等於 min', 'limit=30', { min: 30 }, 30],
    ])('%s', (_label, query, options, expected) => {
        const result = readIntParam(params(query), 'limit', options);
        expect(result).toEqual({ ok: true, value: expected });
    });

    it.each([
        ['小數', 'limit=1.5', {}, '正整數'],
        ['數字後接文字', 'limit=10abc', {}, '正整數'],
        ['純文字', 'limit=abc', {}, '正整數'],
        ['負數', 'limit=-4', {}, '正整數'],
        ['帶空白', 'limit=%2010', {}, '正整數'],
        ['預設 min 1 時的 0', 'limit=0', {}, '正整數'],
        ['min 為 0 時的負數', 'limit=-1', { min: 0 }, '非負整數'],
        ['小於自訂 min', 'limit=29', { min: 30 }, '大於等於 30 的整數'],
        ['超過安全整數範圍', 'limit=99999999999999999999', {}, '正整數'],
    ])('%s 回 422', async (_label, query, options, rule) => {
        const result = readIntParam(params(query), 'limit', options);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.response.status).toBe(422);
        await expect(result.response.json()).resolves.toEqual({
            error: `limit 必須為${rule}`,
            field: 'limit',
        });
    });
});
