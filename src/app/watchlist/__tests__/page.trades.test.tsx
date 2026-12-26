import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WatchlistPage from '../page';

const removeStock = jest.fn();
const refreshHoldings = jest.fn();
const state = { useDbSource: true, row: {} as Record<string, unknown> };

jest.mock('@/hooks/useWatchlistData', () => ({
  useWatchlistData: () => ({
    watchlist: [{ symbol: '2330', name: '台積電', price: 90 }],
    rows: [{ symbol: '2330', name: '台積電', price: 120, ...state.row }],
    portfolioSummary: { trades: { tradeCount: 3, realizedProfit: 0, cashDividends: 0 } },
    ledgerError: '交易記錄讀取失敗',
    useDbSource: state.useDbSource,
    removeStock,
    refreshHoldings,
  }),
}));
jest.mock('@/hooks/useWatchlistAlerts', () => ({ useWatchlistAlerts: () => ({ alerts: [] }) }));
jest.mock('@/hooks/useApiData', () => ({ useApiData: () => ({ data: null }) }));
jest.mock('@/components/watchlist/WatchlistSummaryCards', () => ({ WatchlistSummaryCards: () => null }));
jest.mock('@/components/watchlist/WatchlistAlertsPanel', () => ({ WatchlistAlertsPanel: () => null }));
jest.mock('@/components/relevance/RelevantInsightsPanel', () => ({ RelevantInsightsPanel: () => null }));
jest.mock('@/components/watchlist/WatchlistTable', () => ({
  WatchlistTable: (props: { onRemove: (s: string) => void; onEditHoldings: (s: string) => void }) => (
    <>
      <button onClick={() => props.onRemove('2330')}>remove</button>
      <button onClick={() => props.onEditHoldings('2330')}>edit</button>
    </>
  ),
}));
jest.mock('@/components/watchlist/TradeLedgerDialog', () => ({
  TradeLedgerDialog: (props: { stock: { symbol: string }; price: number }) => <div>ledger {props.stock.symbol} @{props.price}</div>,
}));

describe('/watchlist trades', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    state.useDbSource = true;
    state.row = {};
  });
  afterEach(() => jest.restoreAllMocks());

  it('removing a stock with trades first says that the trades are kept', async () => {
    state.row = { tradeCount: 3, hasHoldings: true, quantity: 1500 };
    const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<WatchlistPage />);
    await userEvent.click(screen.getByText('remove'));
    expect(confirm.mock.calls[0][0]).toMatch(/1,500 股.*3 筆交易記錄會保留/);
    expect(removeStock).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText('remove'));
    expect(removeStock).toHaveBeenCalledWith('2330');
  });

  it('removes a stock without trades right away', async () => {
    const confirm = jest.spyOn(window, 'confirm');
    render(<WatchlistPage />);
    await userEvent.click(screen.getByText('remove'));
    expect(confirm).not.toHaveBeenCalled();
    expect(removeStock).toHaveBeenCalledWith('2330');
  });

  it('opens the trade list with the table price, and links the CSV export', async () => {
    render(<WatchlistPage />);
    await act(async () => screen.getByText('edit').click());
    expect(screen.getByText('ledger 2330 @120')).toBeInTheDocument();
    expect(screen.queryByText('編輯持倉')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '匯出交易 CSV' })).toHaveAttribute('href', '/api/watchlist/trades/export');
    expect(screen.getByRole('alert')).toHaveTextContent('交易記錄讀取失敗');
  });

  it('keeps the average cost form when there is no database', async () => {
    state.useDbSource = false;
    render(<WatchlistPage />);
    await act(async () => screen.getByText('edit').click());
    expect(screen.getByText('編輯持倉')).toBeInTheDocument();
    expect(screen.queryByText(/^ledger/)).not.toBeInTheDocument();
  });
});
