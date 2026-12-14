import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BacktestDashboard } from '../BacktestDashboard';

const caseRow = {
  stockId: '3008', stockName: '大立光', doublingStartDate: '2025-01-02', doublingEndDate: '2025-06-30',
  doublingDays: 180, maxGain: 120, preRevenueYoY: 35, preChipConcentration: 12, preForeignHolding: 40,
};

const originalFetch = global.fetch;
let fetchMock: jest.Mock;

function respondWith(bodies: Record<string, unknown>) {
  fetchMock.mockImplementation(async (url: string) => ({ ok: true, json: async () => bodies[url] }));
}

beforeEach(() => {
  fetchMock = jest.fn();
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: fetchMock });
});

afterEach(() => {
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: originalFetch });
});

describe('BacktestDashboard tab loading', () => {
  it('loads nothing until a data tab is opened', () => {
    render(<BacktestDashboard />);
    fireEvent.click(screen.getByText('標準回測'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    { tab: 'AI 沙盒發現', url: '/api/strategy/sandbox', body: { top_discoveries: [] }, shown: 'AI 自動挖掘結果' },
    { tab: '成功案例庫', url: '/api/strategy/cases', body: [caseRow], shown: '大立光' },
  ])('loads $url once when $tab is first opened', async ({ tab, url, body, shown }) => {
    respondWith({ [url]: body });
    render(<BacktestDashboard />);

    fireEvent.click(screen.getByText(tab));
    fireEvent.click(screen.getByText(tab));
    expect(await screen.findByText(shown)).toBeInTheDocument();
    fireEvent.click(screen.getByText('標準回測'));
    fireEvent.click(screen.getByText(tab));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(url);
  });

  it('asks again for cases when the last visit found none', async () => {
    respondWith({ '/api/strategy/cases': [] });
    render(<BacktestDashboard />);

    fireEvent.click(screen.getByText('成功案例庫'));
    expect(await screen.findByText('尚無歷史翻倍案例')).toBeInTheDocument();
    fireEvent.click(screen.getByText('標準回測'));
    fireEvent.click(screen.getByText('成功案例庫'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});
