"use client";

import { useEffect } from 'react';

/**
 * Runs `task` now and every `intervalMs`, and skips a tick while the last run is still going.
 * Pass `signal` to every fetch: it aborts on unmount, so slow requests don't keep holding the
 * browser's few connections and block the page the user is opening.
 * `task` must be stable (module scope or useCallback).
 */
export function usePolling(task: (signal: AbortSignal) => Promise<void>, intervalMs: number) {
  useEffect(() => {
    const controller = new AbortController();
    let running = false;
    const run = async () => {
      if (running) return;
      running = true;
      try {
        await task(controller.signal);
      } finally {
        running = false;
      }
    };
    void run();
    const timer = setInterval(run, intervalMs);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [task, intervalMs]);
}
