import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildSignalContext } from '@/lib/portfolio/decisionContext';
import type { WatchlistRowViewModel } from '@/types/watchlist';
import { WatchlistTable } from '../WatchlistTable';

const signalContext = buildSignalContext([
  ['2026-03-13', 'Neutral', 48, 'moderate'], ['2026-03-16', 'Watch', 58, 'low'], ['2026-03-17', 'Watch', 60, 'low'],
  ['2026-03-18', 'Watch', 61, 'low'], ['2026-03-19', 'Watch', 66, 'low'], ['2026-03-20', 'Strong Candidate', 76, 'low'],
].map(([date, bucket, alphaScore, riskLevel]) => ({ date, bucket, alphaScore, riskLevel }) as never), '2026-03-20');

const row = (overrides: Partial<WatchlistRowViewModel>): WatchlistRowViewModel => ({
  symbol: '2330', name: '台積電', price: 120, change: 0, changePercent: 0, volume: 0, weeklyChange: null, volumeChange: null,
  hasQuoteData: true, lastQuoteDate: '2026-03-20', analysis: null, avgCost: 100, quantity: 1000, hasHoldings: true,
  marketValue: 0, costBasis: 0, profitLoss: 0, profitLossPercent: 0, signalContext, ...overrides,
});
const noop = () => undefined;
const table = (rows: WatchlistRowViewModel[]) => render(
  <WatchlistTable
    rows={rows} totalCount={rows.length} searchQuery="" sortConfig={{ key: '', dir: 'desc' }}
    onSearchChange={noop} onSort={noop} onEditHoldings={noop} onSetAlert={noop} onRemove={noop}
  />,
);

describe('WatchlistTable decision context', () => {
  it('opens per stock: one sentence first, then the figures with their dates', async () => {
    table([row({}), row({ symbol: '2317', name: '鴻海', signalContext: null, hasHoldings: false, avgCost: undefined })]);
    expect(screen.queryByTestId('decision-headline')).not.toBeInTheDocument();
    const button = screen.getByRole('button', { name: '台積電 決策情境' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const card = screen.getByRole('region', { name: '台積電 決策情境' });
    expect(document.getElementById(button.getAttribute('aria-controls')!)).toContainElement(card);
    expect(card.firstElementChild).toHaveTextContent('訊號偏多已連續 5 個交易日，風險下降（中 → 低），現價比成本高 20.00%。');
    const value = (label: string | RegExp) => within(card).getByText(label, { selector: 'dt' }).nextElementSibling;
    expect(value('目前訊號')).toHaveTextContent('偏多（強勢候選）');
    expect(value('持續天數')).toHaveTextContent('5 個交易日，從 2026-03-16 起；2026-03-13 是中性');
    expect(value(/^風險等級/)).toHaveTextContent('中 → 低，下降（2026-03-13 → 2026-03-20）');
    expect(value(/^候選分數/)).toHaveTextContent('48 → 76，差 +28（2026-03-13 → 2026-03-20）');
    expect(value('現價和成本')).toHaveTextContent('現價 120（2026-03-20 收盤），平均成本 100，每股差 +20.00（+20.00%）');
    expect(value('資料日期')).toHaveTextContent('2026-03-20 的每日快照');
    expect(card).toHaveTextContent('不是預測，也不是買賣建議');

    await userEvent.click(button);
    expect(screen.queryByTestId('decision-headline')).not.toBeInTheDocument();
  });

  it('without history and without a holding it says so and shows no cost', async () => {
    table([row({ signalContext: undefined, hasHoldings: false, avgCost: undefined })]);
    await userEvent.click(screen.getByRole('button', { name: '台積電 決策情境' }));
    expect(screen.getByTestId('decision-headline')).toHaveTextContent('訊號歷史資料不足。');
    expect(screen.queryByText('現價和成本')).not.toBeInTheDocument();
    expect(screen.getByText('讀不到每日快照')).toBeInTheDocument();
  });

  it('spans every column, so no column is left beside the card', async () => {
    table([row({})]);
    await userEvent.click(screen.getByRole('button', { name: '台積電 決策情境' }));
    const cell = screen.getByRole('region').closest('td')!;
    expect(cell.colSpan).toBe(screen.getAllByRole('columnheader').length);
  });
});
