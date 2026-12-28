/**
 * @jest-environment node
 *
 * Every alert type × every delivery/quote situation, against a real SQLite database built from
 * prisma/migrations, so the assertions read the stored alert and NotificationDeliveryLog rows.
 * No test reaches the network: the only fetch is a mock.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { PrismaClient } from '@prisma/client';
import { createPrismaClient } from '../../prismaClientFactory.cjs';
import { POPULAR_STOCKS } from '../../mockData';
import type { DeliveryProvider } from '../../notify/NotificationDeliveryEngine';

const holder: { prisma: PrismaClient } = {} as { prisma: PrismaClient };
jest.mock('@/lib/prisma', () => ({
  get prisma() { return holder.prisma; },
}));

import { checkPriceAlerts, oldestUsableQuoteDate } from '../PriceAlertService';
import { stockService } from '../../stockService';

const root = path.resolve(__dirname, '../../../..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sps-price-alert-'));

// Thursday 2026-12-24, 15:00 in Taipei: the daily-sync cron time.
const NOW = new Date('2026-12-24T07:00:00Z');
const TODAY = '2026-12-24';
const STALE_DATE = '2026-12-22';

const TYPES = ['above', 'below', 'change_up', 'change_down'] as const;
type AlertType = typeof TYPES[number];

const SYMBOL = '2330';
/** Quote and target per type; each quote meets its target. */
const MET: Record<AlertType, { close: number; change: number; target: number; line: string }> = {
  above: { close: 1000, change: 10, target: 1000, line: '已突破 1000' },
  below: { close: 900, change: -10, target: 900, line: '已跌破 900' },
  change_up: { close: 110, change: 10, target: 10, line: '單日漲幅 +10.00%，已達 10%' },
  change_down: { close: 90, change: -10, target: 10, line: '單日跌幅 -10.00%，已達 -10%' },
};
/** One step on the wrong side of each target. */
const NOT_MET: Record<AlertType, { close: number; change: number }> = {
  above: { close: 999.5, change: 10 },
  below: { close: 900.5, change: -10 },
  change_up: { close: 109.9, change: 9.9 },
  change_down: { close: 90.1, change: -9.9 },
};

const fetchMock = jest.fn();
const realFetch = global.fetch;

function provider(channel: string, success: boolean): DeliveryProvider & { send: jest.Mock } {
  return {
    channel,
    payloadType: 'plainText',
    target: `${channel}-target`,
    send: jest.fn().mockResolvedValue(success ? { success: true, statusCode: 200 } : { success: false, error: 'HTTP 500' }),
  };
}

function unconfigured(channel: string): DeliveryProvider & { send: jest.Mock } {
  return { channel, payloadType: 'plainText', target: null, send: jest.fn() };
}

const run = (providers: DeliveryProvider[], now = NOW) =>
  checkPriceAlerts({ now, providers, maxRetries: 0, retryDelayMs: 0 });

async function addStock(id = SYMBOL, name = '測試股') {
  await holder.prisma.stock.create({ data: { id, name } });
}

async function addQuote(date: string, close: number, change: number, stockId = SYMBOL) {
  await holder.prisma.stockQuote.create({
    data: { stockId, date, open: close, high: close, low: close, close, volume: 1, tradeValue: 1, change, transactions: 1 },
  });
}

const addAlert = (type: string, target: number, symbol = SYMBOL) =>
  holder.prisma.priceAlert.create({ data: { symbol, type, target } });
const readAlert = (id: number) => holder.prisma.priceAlert.findUniqueOrThrow({ where: { id } });
const readLogs = () => holder.prisma.notificationDeliveryLog.findMany({ orderBy: { id: 'asc' } });

beforeAll(async () => {
  process.env.DATABASE_URL = `file:${path.join(tmpDir, 'test.db')}`;
  holder.prisma = createPrismaClient();
  const migrationsDir = path.join(root, 'prisma/migrations');
  for (const dir of fs.readdirSync(migrationsDir).filter(d => /^\d/.test(d)).sort()) {
    const sql = fs.readFileSync(path.join(migrationsDir, dir, 'migration.sql'), 'utf8')
      .split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
    for (const stmt of sql.split(/;\s*(?:\n|$)/).map(s => s.trim()).filter(Boolean)) {
      await holder.prisma.$executeRawUnsafe(stmt);
    }
  }
});

beforeEach(async () => {
  jest.restoreAllMocks();
  fetchMock.mockReset();
  global.fetch = fetchMock;
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await holder.prisma.priceAlert.deleteMany();
  await holder.prisma.notificationDeliveryLog.deleteMany();
  await holder.prisma.stockQuote.deleteMany();
  await holder.prisma.stock.deleteMany();
});

afterEach(() => {
  expect(fetchMock).not.toHaveBeenCalled();
});

afterAll(async () => {
  global.fetch = realFetch;
  await holder.prisma?.$disconnect();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe.each(TYPES)('%s alert', (type) => {
  const met = MET[type];

  it('delivered: closes the alert and logs the success, even when another channel fails', async () => {
    await addStock();
    await addQuote(TODAY, met.close, met.change);
    const { id } = await addAlert(type, met.target);
    const webhook = provider('webhook', false);
    const line = provider('line_text', true);

    const result = await run([webhook, line, unconfigured('email')]);

    expect(result).toMatchObject({ checked: 1, triggered: 1, delivered: 1, undelivered: 0, skipped: 0 });
    expect(await readAlert(id)).toMatchObject({
      isActive: false, triggered: true, lastCheckedAt: NOW, lastDeliveryError: null, sendClaimedAt: null,
    });
    expect((await readLogs()).map(l => [l.channel, l.status, l.alertCount, l.reportDate])).toEqual([
      ['webhook', 'failed', 1, TODAY], ['line_text', 'success', 1, TODAY], ['email', 'skipped', 1, TODAY],
    ]);
    expect(line.send).toHaveBeenCalledTimes(1);
    expect(line.send.mock.calls[0][0]).toContain(met.line);
    expect(line.send.mock.calls[0][0]).toContain(TODAY);
  });

  it('all channels failed: keeps the alert active with the reason and logs the failure', async () => {
    await addStock();
    await addQuote(TODAY, met.close, met.change);
    const { id } = await addAlert(type, met.target);

    const result = await run([provider('webhook', false), provider('line_text', false)]);

    expect(result).toMatchObject({ triggered: 1, delivered: 0, undelivered: 1 });
    expect(await readAlert(id)).toMatchObject({
      isActive: true, triggered: false, lastCheckedAt: NOW, sendClaimedAt: null,
      lastDeliveryError: 'webhook: HTTP 500；line_text: HTTP 500',
    });
    expect((await readLogs()).map(l => [l.status, l.errorMessage])).toEqual([
      ['failed', 'HTTP 500'], ['failed', 'HTTP 500'],
    ]);
  });

  it('no channel configured: keeps the alert active and logs the skipped channels', async () => {
    await addStock();
    await addQuote(TODAY, met.close, met.change);
    const { id } = await addAlert(type, met.target);

    const result = await run([unconfigured('webhook'), unconfigured('line_text')]);

    expect(result).toMatchObject({ triggered: 1, delivered: 0, undelivered: 1 });
    expect(await readAlert(id)).toMatchObject({
      isActive: true, triggered: false, lastDeliveryError: '尚未設定任何通知管道',
    });
    expect((await readLogs()).map(l => l.status)).toEqual(['skipped', 'skipped']);
  });

  /** Runs with a working channel, so only the quote check can be what stops the send. */
  async function expectNotTriggered(id: number, outcome: string, note: string) {
    const line = provider('line_text', true);
    const result = await run([line]);
    expect(result).toMatchObject({ checked: 1, triggered: 0, delivered: 0 });
    expect(result.details).toEqual([expect.objectContaining({ id, outcome })]);
    expect(await readAlert(id)).toMatchObject({
      isActive: true, triggered: false, lastCheckedAt: NOW, sendClaimedAt: null,
      lastCheckNote: expect.stringContaining(note),
    });
    expect(line.send).not.toHaveBeenCalled();
    expect(await readLogs()).toEqual([]);
  }

  it('no quote: does not trigger and records why', async () => {
    await addStock();
    const { id } = await addAlert(type, met.target);
    await expectNotTriggered(id, 'no_quote', '沒有這檔股票的報價');
  });

  it('day without trades (stored as 0): does not trigger and records why', async () => {
    await addStock();
    await addQuote(TODAY, 0, 0);
    const { id } = await addAlert(type, met.target);
    await expectNotTriggered(id, 'no_quote', '沒有成交價');
  });

  it('stale quote: does not trigger and records the quote date', async () => {
    await addStock();
    await addQuote(STALE_DATE, met.close, met.change);
    const { id } = await addAlert(type, met.target);
    await expectNotTriggered(id, 'stale_quote', STALE_DATE);
  });

  it('sample data: a failing database read never falls back to the built-in prices', async () => {
    const sample = POPULAR_STOCKS.find(s => (type === 'change_down' ? s.changePercent < -0.1 : s.changePercent > 0.1))!;
    const target = {
      above: sample.price - 1,
      below: sample.price + 1,
      change_up: sample.changePercent - 0.1,
      change_down: Math.abs(sample.changePercent) - 0.1,
    }[type];
    const { id } = await addAlert(type, target, sample.symbol);

    // The sample price would meet this alert, and it is what stockService returns here.
    jest.spyOn(holder.prisma.stock, 'findUnique').mockRejectedValue(new Error('db down') as never);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect((await stockService.getStock(sample.symbol))?.price).toBe(sample.price);

    jest.spyOn(holder.prisma.stockQuote, 'findFirst').mockRejectedValue(new Error('db down') as never);
    await expectNotTriggered(id, 'quote_unavailable', '報價讀取失敗');
  });

  it('condition not met: stays active with the current value and sends nothing', async () => {
    await addStock();
    await addQuote(TODAY, NOT_MET[type].close, NOT_MET[type].change);
    const { id } = await addAlert(type, met.target);
    await expectNotTriggered(id, 'not_met', '未達條件');
  });

  it('is sent once across repeated checks', async () => {
    await addStock();
    await addQuote(TODAY, met.close, met.change);
    await addAlert(type, met.target);
    const line = provider('line_text', true);

    await run([line]);
    await run([line]);

    expect(line.send).toHaveBeenCalledTimes(1);
  });
});

describe('sending', () => {
  beforeEach(async () => {
    await addStock();
    await addQuote(TODAY, 1000, 10);
  });

  it('sends a failed alert again on the next check, then closes it and clears the error', async () => {
    const { id } = await addAlert('above', 900);
    await run([provider('line_text', false)]);
    expect((await readAlert(id)).lastDeliveryError).toBe('line_text: HTTP 500');

    await run([provider('line_text', true)]);
    expect(await readAlert(id)).toMatchObject({ isActive: false, triggered: true, lastDeliveryError: null });
  });

  it('two overlapping checks send an alert once', async () => {
    const { id } = await addAlert('above', 900);
    let finishSend!: () => void;
    const slow = provider('line_text', true);
    slow.send.mockImplementation(() => new Promise(resolve => { finishSend = () => resolve({ success: true }); }));
    const second = provider('line_text', true);

    const first = run([slow]);
    while (slow.send.mock.calls.length === 0) await new Promise(resolve => setTimeout(resolve, 5));
    expect((await run([second])).details).toEqual([expect.objectContaining({ id, outcome: 'already_sending' })]);
    finishSend();
    await first;

    expect(second.send).not.toHaveBeenCalled();
    expect(await readAlert(id)).toMatchObject({ isActive: false, triggered: true });
  });

  it.each([
    ['fresh', 60_000, 0],
    ['abandoned', 16 * 60_000, 1],
  ])('a %s claim from another check: %i ms old, %i send', async (_name, ageMs, sends) => {
    const { id } = await addAlert('above', 900);
    await holder.prisma.priceAlert.update({ where: { id }, data: { sendClaimedAt: new Date(NOW.getTime() - ageMs) } });
    const line = provider('line_text', true);
    await run([line]);
    expect(line.send).toHaveBeenCalledTimes(sends);
  });

  it('does not send again when saving the result fails after a successful send', async () => {
    const { id } = await addAlert('above', 900);
    const line = provider('line_text', true);
    const updateMany = holder.prisma.priceAlert.updateMany.bind(holder.prisma.priceAlert);
    const spy = jest.spyOn(holder.prisma.priceAlert, 'updateMany').mockImplementation(((args: { data: { isActive?: boolean } }) =>
      args.data.isActive === false ? Promise.reject(new Error('locked')) : updateMany(args as never)) as never);

    await run([line]);
    await run([line]);
    spy.mockRestore();

    expect(line.send).toHaveBeenCalledTimes(1);
    expect(await readAlert(id)).toMatchObject({ isActive: true, sendClaimedAt: NOW });
  });

  it('puts many alerts into as few messages as fit, each listed in full', async () => {
    for (let i = 0; i < 21; i++) await addAlert('above', 900 + i);
    const line = provider('line_text', true);

    expect(await run([line])).toMatchObject({ checked: 21, delivered: 21 });

    expect(line.send).toHaveBeenCalledTimes(2);
    const text = line.send.mock.calls.map(c => c[0] as string).join('\n');
    for (let i = 0; i < 21; i++) expect(text).toContain(`已突破 ${900 + i}（`);
    expect((await readLogs()).map(l => l.alertCount)).toEqual([20, 1]);
  });

  it('keeps an alert of an unknown type active and says so', async () => {
    const { id } = await addAlert('PCT_UP', 1);
    expect(await run([provider('line_text', true)])).toMatchObject({ triggered: 0, skipped: 1 });
    expect((await readAlert(id)).lastCheckNote).toContain('PCT_UP');
  });

  it('returns zeros when there are no active alerts', async () => {
    expect(await run([provider('line_text', true)])).toEqual({
      checked: 0, triggered: 0, delivered: 0, undelivered: 0, skipped: 0, details: [],
    });
  });
});

describe('oldestUsableQuoteDate', () => {
  it.each([
    ['Thursday after close', '2026-12-24T07:00:00Z', '2026-12-23'],
    ['Monday after close', '2026-12-21T07:00:00Z', '2026-12-18'],
    ['Sunday', '2026-12-20T04:00:00Z', '2026-12-17'],
    ['Monday 07:00 in Taipei, still Sunday in UTC', '2026-12-20T23:00:00Z', '2026-12-18'],
    ['New Year holiday', '2027-01-01T07:00:00Z', '2026-12-30'],
    ['first trading day of 2027', '2027-01-04T07:00:00Z', '2026-12-31'],
    ['settlement-only day before Lunar New Year', '2027-02-02T07:00:00Z', '2027-01-29'],
    ['last day of the Lunar New Year break', '2027-02-10T07:00:00Z', '2027-01-29'],
    ['first trading day after Lunar New Year', '2027-02-11T07:00:00Z', '2027-02-01'],
  ])('%s', (_name, now, expected) => {
    expect(oldestUsableQuoteDate(new Date(now))).toBe(expected);
  });
});
