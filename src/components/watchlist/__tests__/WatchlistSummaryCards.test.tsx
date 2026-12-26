import { render, screen } from '@testing-library/react';
import { WatchlistSummaryCards } from '../WatchlistSummaryCards';
import type { PortfolioSummary } from '@/types/watchlist';

jest.mock('@/hooks/useApiData', () => ({ useApiData: () => ({ data: null }) }));

const EMPTY: PortfolioSummary = { totalValue: 0, totalCost: 0, totalPL: 0, totalPLPercent: 0, stockCount: 1, attackCount: 0 };
const card = (label: string) => screen.getByText(label).nextElementSibling?.textContent;

describe('WatchlistSummaryCards', () => {
  it('shows realized profit and dividends beside unrealized profit', () => {
    render(<WatchlistSummaryCards summary={{
      ...EMPTY, totalValue: 180000, totalCost: 157723.5, totalPL: 22276.5, totalPLPercent: 14.12,
      trades: { tradeCount: 4, realizedProfit: 7160.5, cashDividends: 2990 },
    }} />);
    expect(card('未實現損益')).toBe('+22,276.5');
    expect(card('已實現損益')).toBe('+7,160.5');
    expect(card('累計現金股利')).toBe('$2,990');
  });

  it('still shows a realized loss after everything is sold', () => {
    render(<WatchlistSummaryCards summary={{ ...EMPTY, trades: { tradeCount: 2, realizedProfit: -10540, cashDividends: 0 } }} />);
    expect(card('已實現損益')).toBe('-10,540');
  });

  it('hides the portfolio row without holdings or trades, and trade totals without a database', () => {
    const { rerender } = render(<WatchlistSummaryCards summary={{ ...EMPTY, trades: { tradeCount: 0, realizedProfit: 0, cashDividends: 0 } }} />);
    expect(screen.queryByText('已實現損益')).not.toBeInTheDocument();
    rerender(<WatchlistSummaryCards summary={{ ...EMPTY, totalValue: 100, totalCost: 90 }} />);
    expect(screen.getByText('未實現損益')).toBeInTheDocument();
    expect(screen.queryByText('已實現損益')).not.toBeInTheDocument();
  });
});
