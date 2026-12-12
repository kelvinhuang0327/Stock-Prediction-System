/** @jest-environment node */

export {};

const mockGetMetricRankings = jest.fn();

jest.mock('@/lib/services/StrategyScreeningService', () => ({
  strategyScreeningService: {
    getMetricRankings: (...args: unknown[]) => mockGetMetricRankings(...args),
  },
}));

import { GET } from '../route';

function request(query = '') {
  return new Request(`http://localhost/api/metrics/rankings${query}`);
}

describe('GET /api/metrics/rankings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetMetricRankings.mockResolvedValue([{ stockId: '2330', name: '台積電', value: 1, label: 'x' }]);
  });

  it('returns 422 with allowed values for unknown metric without calling the service', async () => {
    const res = await GET(request('?metric=sentiment'));
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toMatchObject({
      field: 'metric',
      allowed: ['rsi', 'revenue', 'rs', 'chip', 'technical'],
    });
    expect(mockGetMetricRankings).not.toHaveBeenCalled();
  });

  it('defaults to rsi when metric is omitted or empty', async () => {
    const omitted = await GET(request());
    expect(omitted.status).toBe(200);
    expect(mockGetMetricRankings).toHaveBeenLastCalledWith('rsi', 3, undefined);

    const empty = await GET(request('?metric='));
    expect(empty.status).toBe(200);
    expect(mockGetMetricRankings).toHaveBeenLastCalledWith('rsi', 3, undefined);
  });

  it.each(['rsi', 'revenue', 'rs', 'chip', 'technical'])(
    'passes known metric %s through unchanged',
    async (metric) => {
      const res = await GET(request(`?metric=${metric}&limit=5&date=2026-12-11`));
      expect(res.status).toBe(200);
      expect(mockGetMetricRankings).toHaveBeenLastCalledWith(metric, 5, '2026-12-11');
    },
  );

  it.each(['abc', '0', '-5', '1.5', '10abc'])(
    'returns 422 for invalid limit=%s without calling the service',
    async (limit) => {
      const res = await GET(request(`?limit=${limit}`));
      expect(res.status).toBe(422);
      await expect(res.json()).resolves.toMatchObject({ field: 'limit' });
      expect(mockGetMetricRankings).not.toHaveBeenCalled();
    },
  );

  it('keeps the default limit for an empty limit value', async () => {
    const res = await GET(request('?limit='));
    expect(res.status).toBe(200);
    expect(mockGetMetricRankings).toHaveBeenLastCalledWith('rsi', 3, undefined);
  });

  it('keeps case-insensitive matching for known metrics', async () => {
    const res = await GET(request('?metric=RSI'));
    expect(res.status).toBe(200);
    expect(mockGetMetricRankings).toHaveBeenLastCalledWith('RSI', 3, undefined);
  });
});
