/**
 * @jest-environment node
 *
 * daily-sync with the real SyncScheduler and SafetyGuard: price alerts are checked once, after
 * the quotes, and a broken check leaves the other jobs alone.
 */
import { NextRequest } from 'next/server';

const order: string[] = [];
const step = (name: string, value: unknown = 1) => jest.fn(async () => { order.push(name); return value; });

const mockCheck = jest.fn();
const mockLogCreate = jest.fn();
const mockSync = {
  syncBasicInfo: step('stock_master'),
  syncDailyQuotes: step('stock_quote'),
  syncMetrics: step('stock_metrics'),
  syncMarketIndices: step('market_index'),
  syncInstitutionalChip: step('institutional_chip', { count: 1, date: '2026-12-24' }),
  syncRealRevenue: step('monthly_revenue'),
};

jest.mock('@/lib/prisma', () => ({ prisma: { syncLog: { create: (args: unknown) => mockLogCreate(args) } } }));
jest.mock('@/lib/services/syncService', () => ({ get syncService() { return mockSync; } }));
jest.mock('@/lib/services/PriceAlertService', () => ({ checkPriceAlerts: () => mockCheck() }));
jest.mock('@/lib/report/DailySnapshotEngine', () => ({
  createDailySnapshot: async () => ({ marketCreated: true, candidatesCreated: 0, watchlistCreated: 0, success: true, limitations: [] }),
}));
jest.mock('@/lib/notify/DailyAlertEngine', () => ({ generateDailyAlerts: async () => ({ alerts: [] }) }));
jest.mock('@/lib/notify/NotificationDeliveryEngine', () => ({ deliverAlerts: async () => ({ channels: [] }) }));
jest.mock('@/lib/data/DataRetentionService', () => ({
  DataRetentionService: class {
    runAll = async () => ({
      totalScanned: 0, totalDeleted: 0, totalSkipped: 0, dryRun: false, results: [], warnings: [],
    });
  },
}));
jest.mock('@/lib/events/EventIngestionService', () => ({
  syncAndStoreEvents: async () => ({
    persist: { inserted: 0, skippedDuplicate: 0, failed: 0 },
    bundle: { rawCount: 0, dedupedCount: 0, trustLevelSummary: {}, limitations: [] },
  }),
}));
jest.mock('@/lib/portfolio/PortfolioImpactSnapshotEngine', () => ({
  createPortfolioImpactSnapshot: async () => ({ created: 1, updated: 0, snapshot: { snapshotDate: 'x', limitations: [] } }),
}));

import { GET } from '../route';

type Body = {
  ok: boolean;
  summary: { total: number; success: number; failed: number };
  results: Array<{ endpoint: string; status: string; records: number; error?: string }>;
};

const request = (headers: Record<string, string>) =>
  new NextRequest('http://localhost/api/cron/daily-sync', { headers });
/** What Vercel sends with every scheduled request; it cannot add an x-task-id. */
const VERCEL_CRON = { 'x-vercel-cron-schedule': '0 7 * * 1-5' };

describe('daily-sync price alert job', () => {
  const realEnv = process.env;

  beforeEach(() => {
    order.length = 0;
    process.env = { ...realEnv };
    for (const key of ['CRON_SECRET', 'SAFE_RUN', 'LLM_HARD_OFF']) delete process.env[key];
    mockLogCreate.mockReset().mockResolvedValue({});
    mockCheck.mockReset().mockImplementation(async () => {
      order.push('price_alerts');
      return { checked: 3, triggered: 2, delivered: 1, undelivered: 1, skipped: 0, details: [] };
    });
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    process.env = realEnv;
  });

  it('checks alerts exactly once, right after the quotes', async () => {
    const body = await (await GET(request({ 'x-task-id': 'manual' }))).json() as Body;

    expect(mockCheck).toHaveBeenCalledTimes(1);
    expect(order.slice(0, 4)).toEqual(['stock_master', 'stock_quote', 'price_alerts', 'stock_metrics']);
    expect(body.summary.failed).toBe(0);
    expect(body.results.find(r => r.endpoint === 'price_alerts')).toMatchObject({ status: 'success', records: 3 });
    const log = mockLogCreate.mock.calls.map(c => c[0].data).find(d => d.endpoint === 'price_alerts');
    expect(JSON.parse(log.metadata)).toEqual({ triggered: 2, delivered: 1, undelivered: 1, skipped: 0 });
  });

  it('a failing check is reported as one failed job and the rest of the sync completes', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    mockCheck.mockRejectedValue(new Error('alerts broken'));

    const pending = GET(request({ 'x-task-id': 'manual' }));
    await jest.advanceTimersByTimeAsync(10_000); // SyncScheduler waits 2 s and 4 s between attempts
    const response = await pending;
    const body = await response.json() as Body;

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.results.filter(r => r.status === 'failed')).toEqual([
      expect.objectContaining({ endpoint: 'price_alerts', error: 'alerts broken' }),
    ]);
    expect(body.summary.success).toBe(body.summary.total - 1);
    expect(order).toEqual(expect.arrayContaining(['stock_metrics', 'monthly_revenue']));
  });

  it.each([
    ['2027-11-30T07:00:00Z', null],
    ['2027-11-30T16:00:00Z', '2028 年'], // already December 1 in Taipei
    ['2028-01-03T07:00:00Z', '2028 年'],
    ['2028-12-01T07:00:00Z', '2028、2029 年'],
  ])('%s: a year without TWSE closures leaves one warning (%s) and the sync still succeeds', async (now, years) => {
    jest.useFakeTimers({ now: new Date(now), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const response = await GET(request({ 'x-task-id': 'manual' }));
    const body = await response.json() as Body;

    const logs = mockLogCreate.mock.calls.map(c => c[0].data).filter(d => d.endpoint === 'trading_calendar');
    expect(warn).toHaveBeenCalledTimes(years ? 1 : 0);
    expect(logs).toHaveLength(years ? 1 : 0);
    if (years) {
      expect(warn.mock.calls[0][0]).toContain(`${years}的證交所休市日還沒收錄`);
      expect(logs[0].status).toBe('success');
      expect(JSON.parse(logs[0].metadata).warning).toContain(`${years}的證交所休市日還沒收錄`);
    }
    expect(response.status).toBe(200);
    expect(body.summary.failed).toBe(0);
    expect(mockCheck).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Vercel Cron request', VERCEL_CRON, 200, 1],
    ['request without any task identity', {}, 403, 0],
  ])('%s: responds %s', async (_name, headers, status, checks) => {
    const response = await GET(request(headers as Record<string, string>));
    expect(response.status).toBe(status);
    expect(mockCheck).toHaveBeenCalledTimes(checks);
  });

  it('still requires CRON_SECRET from a request that claims to be Vercel Cron', async () => {
    process.env.CRON_SECRET = 'expected';
    expect((await GET(request(VERCEL_CRON))).status).toBe(401);
    expect((await GET(request({ ...VERCEL_CRON, authorization: 'Bearer expected' }))).status).toBe(200);
    expect(mockCheck).toHaveBeenCalledTimes(1);
  });
});
