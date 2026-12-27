import { act, render, renderHook } from '@testing-library/react';
import { MarketOverview } from '@/components/dashboard/MarketOverview';
import { SectorPerformance } from '@/components/dashboard/SectorPerformance';
import { usePolling } from '../usePolling';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('usePolling', () => {
  it('skips ticks while a slow run is still going, then resumes', async () => {
    let finish = () => {};
    const task = jest.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    renderHook(() => usePolling(task, 5000));
    act(() => { jest.advanceTimersByTime(20000); });
    expect(task).toHaveBeenCalledTimes(1);

    await act(async () => { finish(); });
    act(() => { jest.advanceTimersByTime(5000); });
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('aborts the signal and stops on unmount', () => {
    const signals: AbortSignal[] = [];
    const task = jest.fn(async (signal: AbortSignal) => { signals.push(signal); });
    const { unmount } = renderHook(() => usePolling(task, 5000));
    unmount();
    jest.advanceTimersByTime(20000);
    expect(signals.map(signal => signal.aborted)).toEqual([true]);
  });
});

describe.each([
  ['MarketOverview', MarketOverview],
  ['SectorPerformance', SectorPerformance],
])('%s while the quote source hangs', (_name, Component) => {
  it('does not pile up requests, and drops them all when the user leaves the page', async () => {
    const open = new Set<string>();
    global.fetch = jest.fn((url: string, init?: RequestInit) => {
      if (!url.endsWith('/realtime')) return Promise.resolve({ ok: false });
      open.add(url);
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => { open.delete(url); reject(new Error('aborted')); });
      });
    }) as unknown as typeof fetch;

    const { unmount } = render(<Component />);
    await act(async () => { await jest.advanceTimersByTimeAsync(0); });
    const firstRound = (global.fetch as jest.Mock).mock.calls.length;
    expect(open.size).toBeGreaterThan(0);

    await act(async () => { await jest.advanceTimersByTimeAsync(20000); });
    expect(global.fetch).toHaveBeenCalledTimes(firstRound);

    await act(async () => { unmount(); });
    expect(open.size).toBe(0);
  });
});
