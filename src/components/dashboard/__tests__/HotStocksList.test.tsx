import { render, screen, within } from '@testing-library/react';
import { HotStocksList } from '../HotStocksList';

const row = (symbol: string, changePercent: number | null, extra = {}) => ({
  symbol, name: `股票${symbol}`, industry: '', price: 100, change: changePercent, changePercent, volume: 2_500_000, ...extra,
});

function mockRankings(gainers: unknown[], losers: unknown[]) {
  global.fetch = jest.fn(async (url: string) => {
    if (url.startsWith('/api/rankings?type=gainers')) return { ok: true, json: async () => ({ data: gainers }) };
    if (url.startsWith('/api/rankings?type=losers')) return { ok: true, json: async () => ({ data: losers }) };
    return { ok: false, json: async () => ({}) };
  }) as unknown as typeof fetch;
}

const table = (title: string) => within(screen.getByText(title).closest('div')!.parentElement!);

describe('HotStocksList', () => {
  it('shows real percentages and links for both lists', async () => {
    mockRankings([row('1101', 9.87)], [row('2603', -6.5)]);
    render(<HotStocksList />);

    expect(await table('強勢股排行').findByText('9.87%')).toBeInTheDocument();
    expect(await table('弱勢股排行').findByText('6.50%')).toBeInTheDocument();
    expect(table('強勢股排行').getByRole('link')).toHaveAttribute('href', '/stock/1101');
    expect(table('強勢股排行').getByText('2,500')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/NaN|undefined/);
  });

  it('skips rows without a price or change and keeps five', async () => {
    const complete = Array.from({ length: 6 }, (_, index) => row(`200${index}`, 5 - index / 2));
    mockRankings([row('9999', null), row('9998', 3, { price: null }), ...complete], []);
    render(<HotStocksList />);

    await table('強勢股排行').findByText('5.00%');
    expect(table('強勢股排行').getAllByRole('link')).toHaveLength(5);
    expect(screen.queryByText('股票9999')).not.toBeInTheDocument();
    expect(screen.queryByText('股票9998')).not.toBeInTheDocument();
  });
});
