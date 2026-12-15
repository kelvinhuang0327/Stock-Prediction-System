import { act, fireEvent, render, screen } from '@testing-library/react';
import AnalysisPage from '../page';

jest.mock('@/components/analysis/HybridPrediction', () => ({ HybridPrediction: () => null }));
jest.mock('@/components/analysis/SectorRotationMap', () => ({ SectorRotationMap: () => null }));
jest.mock('@/components/analysis/SentimentAnalysis', () => ({ SentimentAnalysis: () => null }));
jest.mock('@/components/analysis/TechnicalIndicatorPanel', () => ({
  TechnicalIndicatorPanel: ({ symbol }: { symbol: string }) => <div>Chart {symbol}</div>,
}));
jest.mock('@/lib/technicalIndicators', () => ({ calculateAllIndicators: (rows: unknown[]) => rows }));

const row = { date: '2026-03-03', open: 1, high: 2, low: 1, close: 2, volume: 10 };

describe('AnalysisPage', () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; });

  it('shows loading on mount and renders the chart for the default symbol', async () => {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ data: [row] }) })) as jest.Mock;
    render(<AnalysisPage />);

    expect(screen.getByText('Loading Market Data...')).toBeInTheDocument();
    expect(await screen.findByText('Chart 2330')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledWith('/api/stocks/2330/history?months=6');
  });

  it.each<[string, string, boolean]>([
    ['a new symbol shows loading at once and fetches it', '2317', true],
    ['the current symbol keeps the settled state and does not refetch', '2330', false],
  ])('search: %s', async (_name, typed, reloads) => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ data: [] }) })) as jest.Mock;
    render(<AnalysisPage />);
    expect(await screen.findByText('No market data available for 2330')).toBeInTheDocument();

    (global.fetch as jest.Mock).mockImplementation(() => new Promise(() => undefined));
    fireEvent.change(screen.getByPlaceholderText('Stock Code'), { target: { value: typed } });
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Analyze' })); });

    expect(screen.queryByText('Loading Market Data...') !== null).toBe(reloads);
    expect(global.fetch).toHaveBeenCalledTimes(reloads ? 2 : 1);
    if (reloads) expect(global.fetch).toHaveBeenLastCalledWith(`/api/stocks/${typed}/history?months=6`);
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
