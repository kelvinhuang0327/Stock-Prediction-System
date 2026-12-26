/**
 * @jest-environment node
 *
 * The trade ledger through its API routes, against a real SQLite database built from
 * prisma/migrations. Checks conversion of old holdings, every write path to Watchlist
 * holdings, and that a rejected change leaves the database as it was.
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
jest.mock('@/lib/fundamentals/FundamentalResearchService', () => ({
  buildFundamentalResearchContextForSymbol: jest.fn().mockResolvedValue({ overlay: null }),
}));

import { GET as getWatchlist, PATCH as patchWatchlist, POST as postWatchlist } from '@/app/api/watchlist/route';
import { DELETE as deleteWatchlist } from '@/app/api/watchlist/[id]/route';
import { GET as getTrades, POST as postTrade } from '@/app/api/watchlist/trades/route';
import { DELETE as deleteTrade, PUT as putTrade } from '@/app/api/watchlist/trades/[id]/route';
import { GET as exportTrades } from '@/app/api/watchlist/trades/export/route';
import { GET as backup } from '@/app/api/system/backup/route';
import { POST as restore } from '@/app/api/system/restore/route';
import { apiCache } from '../../cache';
import { LEDGER_NOT_READY, loadTrades } from '../TradeLedgerService';

const root = path.resolve(__dirname, '../../../..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sps-trade-ledger-'));
const URL_BASE = 'http://localhost/api/watchlist/trades';

const send = (body: unknown, url = URL_BASE) =>
  new Request(url, { method: 'POST', body: JSON.stringify(body) });
const params = (id: string | number) => ({ params: Promise.resolve({ id: String(id) }) });
const read = async (response: Response) => ({ status: response.status, body: await response.json() });

const add = async (body: object) => read(await postTrade(send({ stockId: '2330', ...body })));
const buy = (tradeDate: string, shares: number, price: number, fee = 0) => add({ type: 'BUY', tradeDate, shares, price, fee });
const sell = (tradeDate: string, shares: number, price: number, fee = 0, tax = 0) =>
  add({ type: 'SELL', tradeDate, shares, price, fee, tax });
const change = async (id: number, body: object) =>
  read(await putTrade(send(body), params(id)));
const remove = async (id: number) => read(await deleteTrade(new Request(URL_BASE), params(id)));
const list = async (stockId = '2330') => (await read(await getTrades(new Request(`${URL_BASE}?stockId=${stockId}`)))).body.trades;

const holdings = (stockId = '2330') =>
  holder.prisma.watchlist.findUnique({ where: { stockId }, select: { quantity: true, entryPrice: true } });
const page = async () => {
  apiCache.clear();
  return (await read(await getWatchlist())).body;
};
/** Same formula as the watchlist page, with a price of 120. */
const unrealized = (row: { quantity: number | null; entryPrice: number | null } | null) =>
  120 * row!.quantity! - row!.entryPrice! * row!.quantity!;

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
    { id: '2330', name: '台積電' }, { id: '2317', name: '鴻海' }, { id: '2454', name: '聯發科' }, { id: '0050', name: '元大台灣50' },
  ] });
});

beforeEach(async () => {
  apiCache.clear();
  await holder.prisma.stockTrade.deleteMany();
  await holder.prisma.watchlist.deleteMany();
  await holder.prisma.priceAlert.deleteMany();
});

afterAll(async () => {
  await holder.prisma?.$disconnect();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('既有持股轉成期初持股', () => {
  const LAST_EDIT = new Date('2026-05-10T20:00:00Z'); // 2026-05-11 in Taipei
  const OLD_ROWS = [
    { stockId: '2330', entryPrice: 533.3333333333334, quantity: 3000, updatedAt: LAST_EDIT },
    { stockId: '2317', entryPrice: 180.05, quantity: 7, updatedAt: LAST_EDIT },
    // Incomplete rows were never counted as holdings and stay as they are.
    { stockId: '2454', entryPrice: 1100, quantity: null, updatedAt: LAST_EDIT },
    { stockId: '0050', entryPrice: null, quantity: 500, updatedAt: LAST_EDIT },
  ];
  const rowsNow = () => holder.prisma.watchlist.findMany({ orderBy: { stockId: 'asc' } });

  beforeEach(() => holder.prisma.watchlist.createMany({ data: OLD_ROWS }));

  it('轉換前後的股數、均價和未實現損益相同，跑兩次（和同時跑）結果不變', async () => {
    const before = await rowsNow();

    await Promise.all([page(), loadTrades(), loadTrades('2330')]);
    const trades = await holder.prisma.stockTrade.findMany({ orderBy: { stockId: 'asc' } });
    expect(trades).toMatchObject([
      { stockId: '2317', type: 'OPENING', tradeDate: '2026-05-11', shares: 7, price: 180.05, fee: 0, tax: 0 },
      { stockId: '2330', type: 'OPENING', tradeDate: '2026-05-11', shares: 3000, price: 533.3333333333334, fee: 0, tax: 0 },
    ]);
    expect(await rowsNow()).toEqual(before);

    const again = await page();
    expect(await holder.prisma.stockTrade.findMany({ orderBy: { stockId: 'asc' } })).toEqual(trades);
    expect(await rowsNow()).toEqual(before);
    expect(again.ledger).toEqual({ tradeCount: 2, realizedProfit: 0, cashDividends: 0, error: null });

    // Force the holdings to be recalculated from the ledger: still the same numbers.
    const old = before.find(row => row.stockId === '2330')!;
    const { body: extra } = await buy('2026-06-01', 1000, 600, 855);
    expect((await remove(extra.id)).status).toBe(200);
    const recalculated = await holdings();
    expect(recalculated).toEqual({ quantity: old.quantity, entryPrice: old.entryPrice });
    expect(unrealized(recalculated)).toBe(unrealized(old));
  });

  it('第一個動作就是新增交易時，先轉期初持股再計算', async () => {
    await buy('2026-06-01', 3, 200, 0);
    expect((await list()).map((t: { type: string }) => t.type)).toEqual(['OPENING', 'BUY']);
    await add({ stockId: '2317', type: 'SELL', tradeDate: '2026-06-01', shares: 7, price: 200 });
    // 1,400 - 1,260.35 = 139.65
    expect((await page()).data.find((r: { stockId: string }) => r.stockId === '2317'))
      .toMatchObject({ quantity: null, entryPrice: null, ledger: { tradeCount: 2, realizedProfit: 139.65 } });
  });

  it('刪掉期初持股後不會再轉一次', async () => {
    const [openingTrade] = await list('2317');
    await remove(openingTrade.id);
    expect(await holdings('2317')).toEqual({ quantity: null, entryPrice: null });
    await page();
    expect(await list('2317')).toEqual([]);
  });
});

describe('交易決定自選股的均價和股數', () => {
  beforeEach(() => holder.prisma.watchlist.create({ data: { stockId: '2330' } }));

  it('新增、修改、刪除後同步，讀取端直接拿到新數字', async () => {
    expect((await buy('2026-01-05', 1000, 100, 142)).status).toBe(201);
    const { body: second } = await buy('2026-02-05', 1000, 110, 156);
    expect(await holdings()).toEqual({ quantity: 2000, entryPrice: 105.149 });

    const { body: sale } = await sell('2026-03-05', 500, 120, 85, 180);
    expect(await holdings()).toEqual({ quantity: 1500, entryPrice: 105.149 });
    expect((await page()).ledger).toMatchObject({ tradeCount: 3, realizedProfit: 7160.5 });

    // @130：(100,142 + 130,156) / 2,000 = 115.149；59,735 - 57,574.5 = 2,160.5
    expect((await change(second.id, { type: 'BUY', tradeDate: '2026-02-05', shares: 1000, price: 130, fee: 156 })).status).toBe(200);
    expect(await holdings()).toEqual({ quantity: 1500, entryPrice: 115.149 });
    expect((await page()).ledger.realizedProfit).toBe(2160.5);

    await remove(sale.id);
    expect(await holdings()).toEqual({ quantity: 2000, entryPrice: 115.149 });
  });

  it('改類型時清掉不適用的欄位', async () => {
    const { body } = await buy('2026-01-05', 1000, 100, 142);
    const { body: updated } = await change(body.id, { type: 'CASH_DIVIDEND', tradeDate: '2026-01-05', amount: 3000, fee: 10 });
    expect(updated).toMatchObject({ type: 'CASH_DIVIDEND', shares: 0, price: null, amount: 3000, fee: 10, tax: 0 });
    expect((await page()).ledger).toMatchObject({ cashDividends: 2990 });
  });

  it('同一天的交易照輸入順序列出和計算', async () => {
    await buy('2026-01-05', 100, 10);
    await sell('2026-01-05', 100, 12);
    await buy('2026-01-05', 50, 11);
    expect((await list()).map((t: { type: string }) => t.type)).toEqual(['BUY', 'SELL', 'BUY']);
    expect(await holdings()).toEqual({ quantity: 50, entryPrice: 11 });
  });

  describe('加總不起來的改動會被拒絕，資料庫維持原狀', () => {
    let first: number;
    let sale: number;
    beforeEach(async () => {
      first = (await buy('2026-01-05', 100, 10)).body.id;
      sale = (await sell('2026-03-05', 80, 12)).body.id;
    });

    it.each<[string, () => Promise<{ status: number; body: { error?: string } }>, string]>([
      ['賣出超過持股', () => sell('2026-04-05', 21, 12), '2026-04-05 賣出 21 股，超過當時持有的 20 股'],
      ['補登較早的賣出，使後面的賣出不夠', () => sell('2026-02-05', 30, 12), '2026-03-05 賣出 80 股，超過當時持有的 70 股'],
      ['改少較早的買進', () => change(first, { type: 'BUY', tradeDate: '2026-01-05', shares: 79, price: 10 }), '2026-03-05 賣出 80 股，超過當時持有的 79 股'],
      ['買進日期改到賣出之後', () => change(first, { type: 'BUY', tradeDate: '2026-03-06', shares: 100, price: 10 }), '2026-03-05 賣出 80 股，超過當時持有的 0 股'],
      ['改多賣出', () => change(sale, { type: 'SELL', tradeDate: '2026-03-05', shares: 101, price: 12 }), '2026-03-05 賣出 101 股，超過當時持有的 100 股'],
      ['刪除買進', () => remove(first), '2026-03-05 賣出 80 股，超過當時持有的 0 股'],
    ])('%s', async (_name, act, error) => {
      const before = { trades: await list(), row: await holdings() };
      expect(await act()).toEqual({ status: 409, body: { error } });
      expect({ trades: await list(), row: await holdings() }).toEqual(before);
    });
  });
});

describe('API 拒絕無效輸入', () => {
  const valid = { stockId: '2330', type: 'BUY', tradeDate: '2026-01-05', shares: 100, price: 10 };
  it.each<[string, object, number, string]>([
    ['負的股數', { shares: -100 }, 400, '股數不可為負數'],
    ['負的單價', { price: -10 }, 400, '單價不可為負數'],
    ['負的手續費', { fee: -1 }, 400, '手續費不可為負數'],
    ['文字股數', { shares: '100' }, 400, '股數必須是數字'],
    ['文字單價', { price: 'abc' }, 400, '單價必須是數字'],
    ['未來日期', { tradeDate: '2999-01-01' }, 400, '日期不可晚於今天'],
    ['不存在的日期', { tradeDate: '2026-02-30' }, 400, '日期必須是有效的 YYYY-MM-DD'],
    ['不存在的股票', { stockId: '9999' }, 404, '9999: 股票不存在於資料庫'],
    ['沒有股票代號', { stockId: '' }, 400, '請提供股票代號'],
    ['代號不是文字', { stockId: 2330 }, 400, '請提供股票代號'],
  ])('%s', async (_name, patch, status, error) => {
    expect(await read(await postTrade(send({ ...valid, ...patch })))).toEqual({ status, body: { error } });
    expect(await holder.prisma.stockTrade.count()).toBe(0);
  });

  it('壞掉的 JSON 和不存在的交易', async () => {
    const broken = () => new Request(URL_BASE, { method: 'POST', body: '{' });
    expect((await postTrade(broken())).status).toBe(400);
    expect((await putTrade(broken(), params(1))).status).toBe(400);
    expect((await getTrades(new Request(URL_BASE))).status).toBe(400);
    for (const id of ['999', 'abc', '-1', '1.5']) {
      expect((await deleteTrade(new Request(URL_BASE), params(id))).status).toBe(404);
      expect((await putTrade(send(valid), params(id))).status).toBe(404);
    }
  });

  it.each([
    ['負的均價', { entryPrice: -1, quantity: 10 }],
    ['文字均價', { entryPrice: '10', quantity: 10 }],
    ['小數股數', { entryPrice: 10, quantity: 1.5 }],
  ])('自選股 API 的持股欄位：%s', async (_name, fields) => {
    expect((await postWatchlist(send({ stockId: '2330', ...fields }))).status).toBe(400);
    expect((await patchWatchlist(send({ stockId: '2330', ...fields }))).status).toBe(400);
    expect((await read(await postWatchlist(send({ items: [{ stockId: '2330', ...fields }] })))).body).toMatchObject({ migrated: 0, skipped: 1 });
    expect(await holder.prisma.watchlist.count()).toBe(0);
  });
});

describe('其他寫入持股的路徑', () => {
  it('加入自選股時帶的持股直接成為期初持股；有交易後不能再直接改', async () => {
    await postWatchlist(send({ stockId: '2330', entryPrice: 950, quantity: 2000 }));
    await postWatchlist(send({ items: [{ stockId: '2317', entryPrice: 180, quantity: 5000 }] }));
    expect(await holder.prisma.stockTrade.findMany({ orderBy: { id: 'asc' } })).toMatchObject([
      { stockId: '2330', type: 'OPENING', shares: 2000, price: 950 },
      { stockId: '2317', type: 'OPENING', shares: 5000, price: 180 },
    ]);

    expect((await patchWatchlist(send({ stockId: '2330', entryPrice: 1, quantity: 1 }))).status).toBe(409);
    const again = await read(await postWatchlist(send({ stockId: '2330', entryPrice: 1, quantity: 1 })));
    expect(again.body).toMatchObject({ entryPrice: 950, quantity: 2000 });
    const bulk = await read(await postWatchlist(send({ items: [{ stockId: '2317', entryPrice: 1, quantity: 1 }] })));
    expect(bulk.body.errors).toEqual(['2317: 這檔股票已有交易記錄，持股由交易計算，請改用交易清單修改']);
    expect(await holdings('2330')).toEqual({ quantity: 2000, entryPrice: 950 });
    expect(await holdings('2317')).toEqual({ quantity: 5000, entryPrice: 180 });
    expect(await holder.prisma.stockTrade.count()).toBe(2);
    expect((await patchWatchlist(send({ stockId: '2330', note: '長期' }))).status).toBe(200);
  });

  it('沒有交易時，直接改均價和股數會成為期初持股', async () => {
    await postWatchlist(send({ stockId: '2330' }));
    expect((await patchWatchlist(send({ stockId: '2330', entryPrice: 20, quantity: 5 }))).status).toBe(200);
    expect(await list()).toMatchObject([{ type: 'OPENING', shares: 5, price: 20 }]);
  });

  it('從自選股移除時保留交易和已實現損益，重新加入後持股恢復', async () => {
    await postWatchlist(send({ stockId: '2330' }));
    await postWatchlist(send({ stockId: '2317' }));
    await buy('2026-01-05', 100, 10);
    await sell('2026-02-05', 40, 15);

    expect((await deleteWatchlist(new Request(URL_BASE), params('2330'))).status).toBe(200);
    expect(await holder.prisma.stockTrade.count()).toBe(2);
    expect((await page()).ledger).toMatchObject({ tradeCount: 2, realizedProfit: 200 });

    expect((await read(await postWatchlist(send({ stockId: '2330' })))).body).toMatchObject({ quantity: 60, entryPrice: 10 });
    expect(await holdings()).toEqual({ quantity: 60, entryPrice: 10 });
  });

  it('匯出 CSV 包含已移除的股票', async () => {
    await postWatchlist(send({ stockId: '2317', entryPrice: 180, quantity: 5 }));
    await buy('2026-01-05', 100, 10, 1);
    const response = await exportTrades(new Request(`${URL_BASE}/export`));
    expect(response.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('Content-Disposition')).toMatch(/^attachment; filename="trades-\d{4}-\d{2}-\d{2}\.csv"$/);
    const lines = (await response.text()).trimEnd().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[2]).toBe('2026-01-05,2330,台積電,買進,100,10,,1,0,,,100,10.01');
    const one = await (await exportTrades(new Request(`${URL_BASE}/export?stockId=2317`))).text();
    expect(one).toContain('鴻海');
    expect(one).not.toContain('台積電');
  });
});

describe('備份與還原', () => {
  const restoreBody = async (body: unknown) =>
    read(await restore(send(body) as unknown as Parameters<typeof restore>[0]));

  it('備份含交易；還原後交易、同日順序和持股都相同', async () => {
    await postWatchlist(send({ stockId: '2330', note: '長期' }));
    await buy('2026-01-05', 100, 10);
    await sell('2026-01-05', 100, 12);
    await buy('2026-01-05', 50, 11);
    await add({ stockId: '2317', type: 'CASH_DIVIDEND', tradeDate: '2026-07-15', amount: 300, fee: 10 });
    const saved = await (await backup()).json();
    const before = { row: await holdings(), page: (await page()).ledger, types: (await list()).map((t: { type: string }) => t.type) };

    await buy('2026-02-05', 999, 99);
    const result = await restoreBody(saved);
    expect(result).toMatchObject({ status: 200, body: { trades: { restored: 4, skipped: 0, kept: 0 } } });
    expect({ row: await holdings(), page: (await page()).ledger, types: (await list()).map((t: { type: string }) => t.type) }).toEqual(before);
  });

  it('舊備份沒有交易：保留目前的交易，其他持股轉成期初持股', async () => {
    await postWatchlist(send({ stockId: '2330' }));
    await buy('2026-01-05', 100, 10);
    const { status, body } = await restoreBody({ data: { alerts: [], watchlist: [
      { stockId: '2330', entryPrice: 1, quantity: 1 }, { stockId: '2317', entryPrice: 180, quantity: 5 },
    ] } });
    expect(status).toBe(200);
    expect(body.message).toContain('保留了目前的 1 筆交易');
    expect(await holdings('2330')).toEqual({ quantity: 100, entryPrice: 10 });
    expect(await list('2317')).toMatchObject([{ type: 'OPENING', shares: 5, price: 180 }]);
  });

  it.each([
    ['欄位有誤', [{ stockId: '2330', type: 'BUY', tradeDate: '2026-01-05', shares: -1, price: 1 }], '備份中 2330 的交易有誤：股數不可為負數'],
    ['加總不起來', [{ stockId: '2330', type: 'SELL', tradeDate: '2026-01-05', shares: 1, price: 1 }], '2026-01-05 賣出 1 股，超過當時持有的 0 股'],
  ])('備份的交易%s：整個還原取消', async (_name, trades, error) => {
    await postWatchlist(send({ stockId: '2330' }));
    await buy('2026-01-05', 100, 10);
    expect(await restoreBody({ data: { alerts: [], watchlist: [], trades } })).toEqual({ status: 400, body: { error } });
    expect(await holdings('2330')).toEqual({ quantity: 100, entryPrice: 10 });
  });

  it('股票不在資料庫的交易會回報筆數', async () => {
    const { body } = await restoreBody({ data: { alerts: [], watchlist: [], trades: [
      { stockId: '9999', type: 'BUY', tradeDate: '2026-01-05', shares: 1, price: 1 },
    ] } });
    expect(body).toMatchObject({ trades: { restored: 0, skipped: 1 } });
    expect(body.message).toContain('1 筆交易的股票不在資料庫');
  });
});

// Last: it drops the table.
describe('程式已更新、資料庫還沒升級', () => {
  it('自選股照常顯示原本的持股並提示升級；備份仍可用', async () => {
    await holder.prisma.watchlist.create({ data: { stockId: '2330', entryPrice: 950, quantity: 2000 } });
    await holder.prisma.$executeRawUnsafe('DROP TABLE "StockTrade"');

    const body = await page();
    expect(body.data).toMatchObject([{ stockId: '2330', entryPrice: 950, quantity: 2000, ledger: null }]);
    expect(body.ledger).toEqual({ tradeCount: 0, realizedProfit: 0, cashDividends: 0, error: LEDGER_NOT_READY });
    expect(await buy('2026-01-05', 100, 10)).toEqual({ status: 503, body: { error: LEDGER_NOT_READY } });
    const saved = await (await backup()).json();
    expect(saved.data.watchlist).toHaveLength(1);
    expect(saved.data).not.toHaveProperty('trades');
  });
});
