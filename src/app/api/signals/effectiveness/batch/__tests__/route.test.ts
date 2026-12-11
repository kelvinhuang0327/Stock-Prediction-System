/** @jest-environment node */

export {};

const mockCacheGet = jest.fn();
const mockCacheSet = jest.fn();
const mockBuildBatch = jest.fn();
const mockBuildDegraded = jest.fn();

jest.mock('@/lib/cache', () => ({
  apiCache: {
    get: (...args: unknown[]) => mockCacheGet(...args),
    set: (...args: unknown[]) => mockCacheSet(...args),
  },
}));

jest.mock('@/lib/signals/SignalEffectivenessBatchService', () => ({
  buildSignalEffectivenessBatch: (...args: unknown[]) => mockBuildBatch(...args),
  buildDegradedSignalEffectivenessBatch: (...args: unknown[]) => mockBuildDegraded(...args),
}));

import { NextRequest } from 'next/server';
import { GET } from '../route';

function request(query: string) {
  return new NextRequest(`http://localhost/api/signals/effectiveness/batch${query}`);
}

describe('GET /api/signals/effectiveness/batch window validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCacheGet.mockReturnValue(undefined);
    mockBuildBatch.mockImplementation(
      async ({ window }: { window: number }) => ({ window, results: [] }),
    );
  });

  it.each(['7', '0', 'abc', '5.0'])(
    'returns 422 with allowed values for invalid window=%s without building batch',
    async (window) => {
      const res = await GET(request(`?window=${window}`));
      expect(res.status).toBe(422);
      await expect(res.json()).resolves.toMatchObject({
        field: 'window',
        allowed: [3, 5, 10],
      });
      expect(mockCacheGet).not.toHaveBeenCalled();
      expect(mockBuildBatch).not.toHaveBeenCalled();
    },
  );

  it('defaults to window 5 when omitted or empty', async () => {
    const omitted = await GET(request(''));
    expect(omitted.status).toBe(200);
    await expect(omitted.json()).resolves.toMatchObject({ window: 5 });

    const empty = await GET(request('?window='));
    expect(empty.status).toBe(200);
    await expect(empty.json()).resolves.toMatchObject({ window: 5 });
    expect(mockBuildBatch).toHaveBeenLastCalledWith({ symbol: '', window: 5, days: 180 });
  });

  it.each([3, 5, 10])('passes known window %s through unchanged', async (window) => {
    const res = await GET(request(`?window=${window}`));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ window });
    expect(mockBuildBatch).toHaveBeenLastCalledWith({ symbol: '', window, days: 180 });
  });
});
