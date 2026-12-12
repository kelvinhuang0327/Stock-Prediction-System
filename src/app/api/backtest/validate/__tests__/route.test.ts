/** @jest-environment node */
/**
 * Phase 6: /api/backtest/validate 錯誤分類與日期界限（route 層）
 * - 無效 JSON / 非物件 body / 缺 stockId → 400
 * - months / asOfDate 輸入錯誤 → 422（先前 throw 落入 500）
 * - 歷史 asOfDate 的查詢窗以 asOfDate 為錨
 * Prisma 以 mock 取代，不碰真實 DB。
 */
jest.mock('@/lib/prisma', () => ({
  prisma: { stockQuote: { findMany: jest.fn() } },
}));

import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { POST } from '../route';

const mockFindMany = prisma.stockQuote.findMany as jest.Mock;

function req(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/backtest/validate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('POST /api/backtest/validate — 錯誤分類', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFindMany.mockResolvedValue([]);
  });

  it('無效 JSON → 400（非 500）', async () => {
    const res = await POST(req('{not json'));
    expect(res.status).toBe(400);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it('非物件 body → 400', async () => {
    const res = await POST(req([1, 2, 3]));
    expect(res.status).toBe(400);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it('缺 stockId → 400；非字串 stockId → 400', async () => {
    expect((await POST(req({}))).status).toBe(400);
    expect((await POST(req({ stockId: 2330 }))).status).toBe(400);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it('months 非數字 → 422（非 500），不查 DB', async () => {
    const res = await POST(req({ stockId: '2330', months: 'abc' }));
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.field).toBe('months');
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it('asOfDate 格式錯誤 → 422（非 500），不查 DB', async () => {
    const res = await POST(req({ stockId: '2330', asOfDate: '2026/06/15' }));
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.field).toBe('asOfDate');
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it('asOfDate 日曆不存在 → 422，不查 DB', async () => {
    const res = await POST(req({ stockId: '2330', asOfDate: '2026-02-30' }));
    expect(res.status).toBe(422);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it('未知 strategy → 422 列允許值，不查 DB、不 fallback', async () => {
    const res = await POST(req({ stockId: '2330', strategy: 'ma-corss' }));
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.field).toBe('strategy');
    expect(json.allowed).toEqual(['asset_doubling', 'ma_cross', 'rsi']);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it('未知 costs → 422 列允許值，不查 DB、不 fallback discounted', async () => {
    const res = await POST(req({ stockId: '2330', costs: 'free' }));
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.field).toBe('costs');
    expect(json.allowed).toEqual(['full', 'discounted', 'none']);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it('非字串 strategy/costs → 422，不查 DB', async () => {
    expect(
      (await POST(req({ stockId: '2330', strategy: null }))).status,
    ).toBe(422);
    expect((await POST(req({ stockId: '2330', costs: 0 }))).status).toBe(422);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it('已知 strategy/costs 與省略欄位維持既有流程（資料不足 404）', async () => {
    expect(
      (
        await POST(
          req({ stockId: '2330', strategy: 'rsi', costs: 'full' }),
        )
      ).status,
    ).toBe(404);
    expect((await POST(req({ stockId: '2330' }))).status).toBe(404);
    expect(mockFindMany).toHaveBeenCalledTimes(2);
  });

  it('歷史 asOfDate：查詢窗 [asOf-12m, asOf]，資料不足回 404', async () => {
    const res = await POST(
      req({ stockId: '2330', months: 12, asOfDate: '2024-06-15' }),
    );
    expect(res.status).toBe(404);
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          stockId: '2330',
          date: { gte: '20230615', lte: '20240615' },
        },
      }),
    );
  });
});
