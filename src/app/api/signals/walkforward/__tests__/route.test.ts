/** @jest-environment node */

export {};

const mockBuildAll = jest.fn();
const mockValidate = jest.fn();

jest.mock('@/lib/signals/SignalHistoryBuilder', () => ({
  buildAllSignalHistories: (...args: unknown[]) => mockBuildAll(...args),
}));

jest.mock('@/lib/signals/WalkForwardValidator', () => ({
  runWalkForwardValidation: (...args: unknown[]) => mockValidate(...args),
}));

import { NextRequest } from 'next/server';
import { GET } from '../route';

function request(query: string) {
  return new NextRequest(`http://localhost/api/signals/walkforward${query}`);
}

describe('GET /api/signals/walkforward window validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBuildAll.mockResolvedValue([
      { signalType: 'topic_surging', observations: [], limitations: [] },
      { signalType: 'unrelated_type', observations: [], limitations: [] },
    ]);
    mockValidate.mockImplementation(async (_history: unknown, window: number) => ({
      signalType: 'topic_surging',
      window,
      limitations: [],
    }));
  });

  it.each(['7', '0', 'abc', '5.0'])(
    'returns 422 with allowed values for invalid window=%s without building histories',
    async (window) => {
      const res = await GET(request(`?window=${window}`));
      expect(res.status).toBe(422);
      await expect(res.json()).resolves.toMatchObject({
        field: 'window',
        allowed: [3, 5, 10],
      });
      expect(mockBuildAll).not.toHaveBeenCalled();
      expect(mockValidate).not.toHaveBeenCalled();
    },
  );

  it('defaults to window 5 when omitted or empty', async () => {
    const omitted = await GET(request(''));
    expect(omitted.status).toBe(200);
    await expect(omitted.json()).resolves.toMatchObject({ window: 5 });

    const empty = await GET(request('?window='));
    expect(empty.status).toBe(200);
    await expect(empty.json()).resolves.toMatchObject({ window: 5 });
    expect(mockValidate).toHaveBeenLastCalledWith(expect.anything(), 5);
  });

  it.each(['abc', '0', '-5', '1.5', '10abc'])(
    'returns 422 for invalid days=%s without building histories',
    async (days) => {
      const res = await GET(request(`?days=${days}`));
      expect(res.status).toBe(422);
      await expect(res.json()).resolves.toMatchObject({ field: 'days' });
      expect(mockBuildAll).not.toHaveBeenCalled();
      expect(mockValidate).not.toHaveBeenCalled();
    },
  );

  it('keeps the default days for omitted or empty value, passes explicit days through', async () => {
    const omitted = await GET(request(''));
    expect(omitted.status).toBe(200);
    expect(mockBuildAll).toHaveBeenLastCalledWith(180);

    const empty = await GET(request('?days='));
    expect(empty.status).toBe(200);
    expect(mockBuildAll).toHaveBeenLastCalledWith(180);

    const explicit = await GET(request('?days=90'));
    expect(explicit.status).toBe(200);
    expect(mockBuildAll).toHaveBeenLastCalledWith(90);
  });

  it.each([3, 5, 10])('passes known window %s through unchanged', async (window) => {
    const res = await GET(request(`?window=${window}`));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ window });
    expect(mockValidate).toHaveBeenLastCalledWith(expect.anything(), window);
  });
});
