/** @jest-environment node */

export {};

const mockCacheGet = jest.fn();
const mockCacheSet = jest.fn();
const mockBuildSignalHistory = jest.fn();
const mockEvaluate = jest.fn();

jest.mock('@/lib/cache', () => ({
  apiCache: {
    get: (...args: unknown[]) => mockCacheGet(...args),
    set: (...args: unknown[]) => mockCacheSet(...args),
  },
}));

jest.mock('@/lib/signals/SignalHistoryBuilder', () => ({
  buildSignalHistory: (...args: unknown[]) => mockBuildSignalHistory(...args),
}));

jest.mock('@/lib/signals/SignalEffectivenessEngine', () => ({
  evaluateSignalEffectiveness: (...args: unknown[]) => mockEvaluate(...args),
}));

import { NextRequest } from 'next/server';
import { GET } from '../route';

function request(query: string) {
  return new NextRequest(`http://localhost/api/signals/effectiveness${query}`);
}

describe('GET /api/signals/effectiveness window validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCacheGet.mockReturnValue(undefined);
    mockBuildSignalHistory.mockResolvedValue({
      signalType: 'topic_surging',
      observations: [],
      limitations: [],
    });
    mockEvaluate.mockImplementation(async (_history: unknown, window: number) => ({
      signalType: 'topic_surging',
      window,
      sampleSize: 0,
      hitRate: 0,
      avgReturn: 0,
      excessReturn: 0,
      volatility: 0,
      regimeBreakdown: {},
      persistence: { avgDuration: 0, continuationRate: 0 },
      stabilityScore: 0,
      classification: 'NOISE',
      limitations: [],
    }));
  });

  it.each(['7', '0', 'abc', '5.0'])(
    'returns 422 with allowed values for invalid window=%s without touching cache or history',
    async (window) => {
      const res = await GET(request(`?signalType=topic_surging&window=${window}`));
      expect(res.status).toBe(422);
      await expect(res.json()).resolves.toMatchObject({
        field: 'window',
        allowed: [3, 5, 10],
      });
      expect(mockCacheGet).not.toHaveBeenCalled();
      expect(mockBuildSignalHistory).not.toHaveBeenCalled();
      expect(mockEvaluate).not.toHaveBeenCalled();
    },
  );

  it('defaults to window 5 when omitted or empty', async () => {
    const omitted = await GET(request('?signalType=topic_surging'));
    expect(omitted.status).toBe(200);
    await expect(omitted.json()).resolves.toMatchObject({ window: 5 });

    const empty = await GET(request('?signalType=topic_surging&window='));
    expect(empty.status).toBe(200);
    await expect(empty.json()).resolves.toMatchObject({ window: 5 });
    expect(mockEvaluate).toHaveBeenLastCalledWith(expect.anything(), 5);
  });

  it.each([3, 5, 10])('passes known window %s through unchanged', async (window) => {
    const res = await GET(request(`?signalType=topic_surging&window=${window}`));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ window });
    expect(mockEvaluate).toHaveBeenLastCalledWith(expect.anything(), window);
  });
});
