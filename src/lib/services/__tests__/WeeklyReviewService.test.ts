/**
 * @jest-environment node
 *
 * GET /api/report/weekly against a real SQLite database built from prisma/migrations.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { PrismaClient } from '@prisma/client';
import { createPrismaClient } from '../../prismaClientFactory.cjs';

const holder: { prisma: PrismaClient } = {} as { prisma: PrismaClient };
jest.mock('@/lib/prisma', () => ({
  get prisma() { return holder.prisma; },
}));
const riskOf = jest.fn();
jest.mock('@/lib/fundamentals/FundamentalResearchService', () => ({
  buildFundamentalResearchContextForSymbol: (stock: { symbol: string }) => riskOf(stock.symbol),
}));

import { GET } from '@/app/api/report/weekly/route';
import { loadWeeklyReview } from '../WeeklyReviewService';

const root = path.resolve(__dirname, '../../../..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sps-weekly-review-'));
const get = (query = '') => GET(new Request(`http://localhost/api/report/weekly${query}`));
const overlay = (riskLevel: string) => ({ overlay: { riskLevel, summary: `summary ${riskLevel}` } });

const quote = (stockId: string, date: string, close: number) =>
  ({ stockId, date, open: close, high: close, low: close, close, volume: 1, tradeValue: 1, change: 0, transactions: 1 });
const index = (name: string, date: string, value: number) => ({ name, date, value, change: 0, changePercent: 0 });
const TWSE_NAME = '發行量加權股價指數';

async function applyMigrations() {
  const migrationsDir = path.join(root, 'prisma/migrations');
  for (const dir of fs.readdirSync(migrationsDir).filter(d => /^\d/.test(d)).sort()) {
    const sql = fs.readFileSync(path.join(migrationsDir, dir, 'migration.sql'), 'utf8')
      .split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
    for (const stmt of sql.split(/;\s*(?:\n|$)/).map(s => s.trim()).filter(Boolean)) {
      await holder.prisma.$executeRawUnsafe(stmt);
    }
  }
}

beforeAll(async () => {
  process.env.DATABASE_URL = `file:${path.join(tmpDir, 'test.db')}`;
  holder.prisma = createPrismaClient();
  await applyMigrations();
  await holder.prisma.stock.createMany({ data: [
    { id: '2330', name: '台灣積體電路製造股份有限公司', shortName: '台積電' }, { id: '2317', name: '鴻海' }, { id: '0050', name: '元大台灣50' },
  ] });
  await holder.prisma.stockQuote.createMany({ data: [
    quote('2330', '2026-03-06', 100), quote('2330', '2026-03-13', 110),
    // Friday without trades is stored as 0 and must not be used.
    quote('2317', '2026-03-06', 50), quote('2317', '2026-03-12', 49), quote('2317', '2026-03-13', 0),
  ] });
});

beforeEach(async () => {
  riskOf.mockReset().mockResolvedValue(overlay('low'));
  await holder.prisma.stockTrade.deleteMany();
  await holder.prisma.watchlist.deleteMany();
  await holder.prisma.priceAlert.deleteMany();
  await holder.prisma.marketIndex.deleteMany();
  await holder.prisma.stockTrade.createMany({ data: [
    { stockId: '2330', type: 'BUY', tradeDate: '2026-01-05', shares: 1000, price: 90 },
    { stockId: '2317', type: 'BUY', tradeDate: '2026-01-05', shares: 1000, price: 40 },
  ] });
});

afterAll(async () => {
  await holder.prisma?.$disconnect();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('GET /api/report/weekly', () => {
  it('counts stocks that are not on the watchlist, and never uses a close of 0', async () => {
    // Watchlist is empty, so both stocks are "removed". 10,000 + 1,000 x (49 - 50) = 9,000.
    const review = await (await get('?date=2026-03-11')).json();
    expect(review).toMatchObject({ start: '2026-03-09', end: '2026-03-15', status: 'ok' });
    expect(review.totals).toMatchObject({ beginValue: 150000, endValue: 159000, profit: 9000 });
    expect(review.stocks.map((s: { name: string; profit: number }) => [s.name, s.profit])).toEqual([['台積電', 10000], ['鴻海', -1000]]);
    expect(review.notes.join()).toMatch(/鴻海（2317）缺 2026-03-13 收盤價，改用 2026-03-12 的 49/);
  });

  it.each([
    ['TAIEX only', [index('TAIEX', '2026-03-06', 20000), index('TAIEX', '2026-03-13', 20200)], 1],
    ['TWSE name only', [index(TWSE_NAME, '2026-03-06', 20000), index(TWSE_NAME, '2026-03-13', 20400)], 2],
    ['one name per date', [index('TAIEX', '2026-03-06', 20000), index(TWSE_NAME, '2026-03-13', 20600)], 3],
    ['both names on one date', [index(TWSE_NAME, '2026-03-06', 1), index('TAIEX', '2026-03-06', 20000), index(TWSE_NAME, '2026-03-13', 20800)], 4],
    ['neither', [index('臺灣50指數', '2026-03-06', 1), index('臺灣50指數', '2026-03-13', 2)], null],
  ])('reads the market index: %s', async (_name, rows, expected) => {
    await holder.prisma.marketIndex.createMany({ data: rows });
    const review = await (await get('?date=2026-03-11')).json();
    expect(review.benchmark?.returnPct ?? null).toBe(expected);
  });

  it('next week: active alerts plus elevated or high risk of what is held now', async () => {
    await holder.prisma.stockTrade.create({ data: { stockId: '2317', type: 'SELL', tradeDate: '2026-03-20', shares: 1000, price: 50 } });
    await holder.prisma.stockTrade.create({ data: { stockId: '0050', type: 'BUY', tradeDate: '2026-03-20', shares: 1000, price: 50 } });
    await holder.prisma.priceAlert.createMany({ data: [
      { symbol: '2317', type: 'above', target: 60, lastCheckNote: '未達條件：收盤 49（2026-03-12）' },
      { symbol: '2330', type: 'change_down', target: 5 },
      { symbol: '2330', type: 'below', target: 80, isActive: false },
    ] });
    riskOf.mockImplementation(async (symbol: string) => {
      if (symbol === '0050') return overlay('unknown');
      return overlay('high');
    });
    const review = await (await get('?date=2026-03-11')).json();
    expect(review.attention).toEqual([
      { stockId: '2330', name: '台積電', held: true, reasons: ['基本面風險高：summary high', '到價提醒 跌幅超過 5%'] },
      { stockId: '2317', name: '鴻海', held: false, reasons: ['到價提醒 價格高於 60（未達條件：收盤 49（2026-03-12））'] },
    ]);
    expect(review.unknownRisk).toEqual(['元大台灣50（0050）']);
  });

  it('a failed risk lookup is reported as unknown and does not break the review', async () => {
    riskOf.mockRejectedValue(new Error('no table'));
    const review = await (await get('?date=2026-03-11')).json();
    expect(review.status).toBe('ok');
    expect(review.unknownRisk).toHaveLength(2);
  });

  it('exports Markdown with the headline, every stock and the trades', async () => {
    await holder.prisma.marketIndex.createMany({ data: [index('TAIEX', '2026-03-06', 20000), index('TAIEX', '2026-03-13', 20200)] });
    await holder.prisma.stockTrade.create({ data: { stockId: '2330', type: 'CASH_DIVIDEND', tradeDate: '2026-03-13', amount: 1000 } });
    const response = await get('?date=2026-03-11&format=md');
    expect(response.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
    expect(response.headers.get('Content-Disposition')).toBe('attachment; filename="weekly-review-2026-03-09.md"');
    const text = await response.text();
    // (110,000 + 49,000 + 1,000) / 150,000 = 6.67%
    expect(text).toContain('# 每週回顧 2026-03-09 ～ 2026-03-15\n\n這週賺 10,000 元（+6.67%），贏大盤 5.67 個百分點。');
    expect(text).toContain('| 鴻海 2317 | 1,000 | 1,000 | 50（2026-03-06） | 49（2026-03-12） | -1,000 |');
    expect(text).toContain('| 2026-03-13 | 台積電 2330 | 現金股利 | — | — | +1,000 | — |');
    expect(text).toContain('| 加權指數（2026-03-06 → 2026-03-13） | +1.00% |');
  });

  it('Markdown says 資料不足 instead of 0 when prices are missing', async () => {
    const text = await (await get('?date=2026-04-15&format=md')).text();
    expect(text).toMatch(/資料不足，無法計算這週的損益/);
    expect(text).toContain('| 台積電 2330 | 1,000 | 1,000 | — | — | 資料不足：');
    expect(text).not.toContain('## 損益');
  });

  it.each(['?date=2026-02-30', '?date=abc', '?date=2999-01-01'])('rejects %s', async query => {
    expect((await get(query)).status).toBe(400);
  });

  it('answers 503 when the trades table does not exist yet', async () => {
    const real = holder.prisma;
    holder.prisma = {
      ...{ watchlist: { count: async () => { throw Object.assign(new Error('missing'), { code: 'P2021' }); } } },
      stockQuote: { findFirst: async () => null },
    } as unknown as PrismaClient;
    try {
      const response = await get();
      expect(response.status).toBe(503);
      expect((await response.json()).error).toMatch(/資料庫尚未升級/);
    } finally {
      holder.prisma = real;
    }
  });
});

describe('default week', () => {
  it.each([
    ['Friday evening, synced', '2026-03-13T20:00:00+08:00', '2026-03-09', '2026-03-13'],
    ['Sunday', '2026-03-15T20:00:00+08:00', '2026-03-09', '2026-03-14'],
    ['Monday morning, not synced: last week', '2026-03-16T09:00:00+08:00', '2026-03-09', '2026-03-15'],
    ['Friday noon, not synced: up to Thursday', '2026-03-20T12:00:00+08:00', '2026-03-16', '2026-03-19'],
  ])('%s', async (_name, now, start, asOf) => {
    const review = await loadWeeklyReview(undefined, new Date(now));
    expect([review.start, review.asOf]).toEqual([start, asOf]);
  });
});
