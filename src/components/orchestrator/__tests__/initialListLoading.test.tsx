import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ReactElement } from 'react';

import { CtoReviewPanel } from '../CtoReviewPanel';
import { OrchestratorControlPanel } from '../OrchestratorControlPanel';

jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }));

// Lists show their empty message only after the first load has answered, never while it runs.
const cases: Array<{ name: string; ui: () => ReactElement; pending: (url: string) => boolean; empty: string }> = [
  {
    name: 'CTO review runs',
    ui: () => <CtoReviewPanel schedulerEnabled={false} signalState={null} latestRun={null} />,
    pending: (url) => url.startsWith('/api/orchestrator/cto/runs?'),
    empty: '無執行記錄',
  },
  {
    name: 'orchestrator tasks',
    ui: () => <OrchestratorControlPanel schedulerEnabled={false} plannerProvider="codex" workerProvider="codex" />,
    pending: (url) => url.startsWith('/api/orchestrator/tasks?'),
    empty: '無資料',
  },
  {
    name: 'orchestrator runs',
    ui: () => <OrchestratorControlPanel schedulerEnabled={false} plannerProvider="codex" workerProvider="codex" />,
    pending: (url) => url === '/api/orchestrator/runs?limit=50',
    empty: '無執行記錄',
  },
];

describe('orchestrator lists on first load', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(cases)('$name: no empty message until the first load answers', async ({ ui, pending, empty }) => {
    let answer!: () => void;
    const held = new Promise<void>((resolve) => { answer = resolve; });
    const fetchMock = jest.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (!pending(url)) return { ok: true, status: 200, json: async () => ({ ok: false }) } as unknown as Response;
      await held;
      return { ok: true, status: 200, json: async () => ({ ok: true, rows: [], runs: [], total: 0 }) } as unknown as Response;
    });
    Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: fetchMock });
    const emptyCountWhenOthersLoaded = () => screen.queryAllByText(empty).length;

    render(ui());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const before = emptyCountWhenOthersLoaded();

    await act(async () => { answer(); await held; });

    expect(await screen.findAllByText(empty)).toHaveLength(before + 1);
  });
});
