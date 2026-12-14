import { act, renderHook, waitFor } from '@testing-library/react';
import { useApiData, useApiPost } from '../useApiData';

type FetchResult = { ok: boolean; status?: number; body?: unknown; text?: string };

function respond({ ok, status = ok ? 200 : 500, body = null, text = '' }: FetchResult): Response {
  return { ok, status, json: async () => body, text: async () => text } as unknown as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const originalFetch = global.fetch;
let fetchMock: jest.Mock;

beforeEach(() => {
  fetchMock = jest.fn();
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: fetchMock });
});

afterEach(() => {
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: originalFetch });
  jest.useRealTimers();
});

describe('useApiData', () => {
  it.each([
    { name: 'auto-fetches a URL', url: '/api/a', immediate: true, loadingAtFirstRender: true, calls: 1 },
    { name: 'waits for refetch when immediate is false', url: '/api/a', immediate: false, loadingAtFirstRender: false, calls: 0 },
    { name: 'stays idle without a URL', url: null, immediate: true, loadingAtFirstRender: false, calls: 0 },
  ])('$name', async ({ url, immediate, loadingAtFirstRender, calls }) => {
    fetchMock.mockResolvedValue(respond({ ok: true, body: { value: 1 } }));
    const seen: boolean[] = [];

    const { result } = renderHook(() => {
      const state = useApiData<{ value: number }>(url, { immediate });
      seen.push(state.loading);
      return state;
    });

    // Every committed render, including the first, already shows the request.
    expect(seen[0]).toBe(loadingAtFirstRender);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetchMock).toHaveBeenCalledTimes(calls);
    expect(result.current.data).toEqual(calls ? { value: 1 } : null);
    expect(result.current.error).toBeNull();
  });

  it.each([
    { name: 'uses the response body as the error', response: { ok: false, status: 503, text: 'down for maintenance' }, error: 'down for maintenance' },
    { name: 'falls back to the HTTP status', response: { ok: false, status: 503, text: '' }, error: 'HTTP 503' },
  ])('$name', async ({ response, error }) => {
    fetchMock.mockResolvedValue(respond(response));

    const { result } = renderHook(() => useApiData('/api/a'));

    await waitFor(() => expect(result.current.error).toBe(error));
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toBeNull();
  });

  it('reports a non-Error rejection with the generic message', async () => {
    fetchMock.mockRejectedValue('boom');

    const { result } = renderHook(() => useApiData('/api/a'));

    await waitFor(() => expect(result.current.error).toBe('未知錯誤'));
  });

  it('refetches on demand, clearing the previous error while loading', async () => {
    fetchMock.mockResolvedValueOnce(respond({ ok: false, status: 500 }));
    const { result } = renderHook(() => useApiData<{ value: number }>('/api/a'));
    await waitFor(() => expect(result.current.error).toBe('HTTP 500'));

    const next = deferred<Response>();
    fetchMock.mockReturnValueOnce(next.promise);
    let refetching!: Promise<void>;
    act(() => { refetching = result.current.refetch(); });
    expect(result.current.loading).toBe(true);
    expect(result.current.error).toBeNull();

    await act(async () => {
      next.resolve(respond({ ok: true, body: { value: 2 } }));
      await refetching;
    });
    expect(result.current).toMatchObject({ loading: false, error: null, data: { value: 2 } });
  });

  it('aborts the old request and shows loading again when the URL changes', async () => {
    const first = deferred<Response>();
    fetchMock.mockReturnValueOnce(first.promise);
    const { result, rerender } = renderHook(({ url }) => useApiData<{ value: number }>(url), {
      initialProps: { url: '/api/a' },
    });
    const firstSignal = fetchMock.mock.calls[0][1].signal as AbortSignal;

    fetchMock.mockResolvedValueOnce(respond({ ok: true, body: { value: 2 } }));
    rerender({ url: '/api/b' });

    expect(firstSignal.aborted).toBe(true);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/b', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    await waitFor(() => expect(result.current.data).toEqual({ value: 2 }));
    expect(result.current.error).toBeNull();
  });

  it('ignores an aborted request on unmount', async () => {
    fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }));
    const { unmount } = renderHook(() => useApiData('/api/a'));
    const signal = fetchMock.mock.calls[0][1].signal as AbortSignal;

    unmount();

    expect(signal.aborted).toBe(true);
  });

  it('polls on the refetch interval', async () => {
    jest.useFakeTimers();
    fetchMock.mockResolvedValue(respond({ ok: true, body: { value: 1 } }));
    renderHook(() => useApiData('/api/a', { refetchInterval: 1000 }));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => { jest.advanceTimersByTime(2000); });

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('useApiPost', () => {
  it.each([
    { name: 'returns the response JSON', response: { ok: true, body: { saved: true } }, value: { saved: true }, error: null },
    { name: 'returns null and the body text on failure', response: { ok: false, status: 400, text: 'bad input' }, value: null, error: 'bad input' },
    { name: 'returns null and the status when the body is empty', response: { ok: false, status: 400, text: '' }, value: null, error: 'HTTP 400' },
  ])('$name', async ({ response, value, error }) => {
    fetchMock.mockResolvedValue(respond(response));
    const { result } = renderHook(() => useApiPost<{ a: number }, { saved: boolean }>());

    let returned: { saved: boolean } | null = null;
    await act(async () => { returned = await result.current.post('/api/save', { a: 1 }); });

    expect(returned).toEqual(value);
    expect(result.current).toMatchObject({ loading: false, error });
    expect(fetchMock).toHaveBeenCalledWith('/api/save', expect.objectContaining({ method: 'POST', body: '{"a":1}' }));
  });
});
