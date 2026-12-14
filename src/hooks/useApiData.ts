"use client";

import { useState, useEffect, useCallback, useRef } from 'react';

interface UseApiDataOptions {
  /** Auto-fetch on mount. Default true */
  immediate?: boolean;
  /** Refetch interval in ms. 0 = no auto-refetch */
  refetchInterval?: number;
}

interface UseApiDataReturn<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(body || `HTTP ${res.status}`);
  }
  return res.json();
}

export function useApiData<T>(
  url: string | null,
  options: UseApiDataOptions = {}
): UseApiDataReturn<T> {
  const { immediate = true, refetchInterval = 0 } = options;
  // The URL the hook fetches by itself; null when it only fetches on refetch().
  const autoUrl = immediate && url ? url : null;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(autoUrl !== null);
  const [error, setError] = useState<string | null>(null);
  const [trackedAutoUrl, setTrackedAutoUrl] = useState(autoUrl);
  const abortRef = useRef<AbortController | null>(null);

  // A new auto-fetched URL starts a request: show it as loading from this
  // render on, instead of setting the state from the effect below.
  if (trackedAutoUrl !== autoUrl) {
    setTrackedAutoUrl(autoUrl);
    if (autoUrl !== null) {
      setLoading(true);
      setError(null);
    }
  }

  const startRequest = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    return controller.signal;
  }, []);

  // Runs one request; data/error/loading settle in its promise callbacks.
  const request = useCallback((signal: AbortSignal) => {
    if (!url) return Promise.resolve();
    return getJson<T>(url, signal)
      .then(
        (json) => { setData(json); },
        (err: unknown) => {
          if (err instanceof Error && err.name === 'AbortError') return;
          setError(err instanceof Error ? err.message : '未知錯誤');
        },
      )
      .finally(() => { setLoading(false); });
  }, [url]);

  const fetchData = useCallback(async () => {
    if (!url) return;
    const signal = startRequest();
    setLoading(true);
    setError(null);
    await request(signal);
  }, [url, startRequest, request]);

  useEffect(() => {
    if (autoUrl !== null) {
      void request(startRequest());
    }
    return () => { abortRef.current?.abort(); };
  }, [autoUrl, startRequest, request]);

  useEffect(() => {
    if (refetchInterval > 0 && url) {
      const timer = setInterval(fetchData, refetchInterval);
      return () => clearInterval(timer);
    }
  }, [refetchInterval, fetchData, url]);

  return { data, loading, error, refetch: fetchData };
}

/** POST variant */
export function useApiPost<TReq, TRes>() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const post = useCallback(async (url: string, body: TReq): Promise<TRes | null> => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(text || `HTTP ${res.status}`);
      }
      return await res.json();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '未知錯誤';
      setError(msg);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  return { post, loading, error };
}
