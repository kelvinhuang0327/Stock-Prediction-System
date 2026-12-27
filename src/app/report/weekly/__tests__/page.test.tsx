import { render, screen, waitFor, within } from '@testing-library/react';
import { fireEvent } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { Header } from '@/components/layout/Header';
import { reviewPeriod, weekOf } from '@/lib/portfolio/periodReview';
import type { LedgerTrade } from '@/lib/portfolio/tradeLedger';
import type { WeeklyReview } from '@/types/weekly-review';
import WeeklyReviewPage from '../page';

const base = { price: null, amount: null, fee: 0, tax: 0, shares: 0 };
const buy: LedgerTrade = { ...base, id: 1, type: 'BUY', tradeDate: '2026-01-05', shares: 1000, price: 90 };
const dividend: LedgerTrade = { ...base, id: 2, type: 'CASH_DIVIDEND', tradeDate: '2026-03-11', amount: 500 };

function reviewOf(date: string, endPrice: number | null): WeeklyReview {
  return {
    ...reviewPeriod({
      ...weekOf(date), latestDay: '2026-03-20',
      stocks: [
        { stockId: '2330', name: '台積電', trades: [buy, dividend], closes: [
          { date: '2026-03-06', price: 100 }, { date: '2026-03-11', price: 100 }, ...(endPrice ? [{ date: '2026-03-13', price: endPrice }] : []),
        ] },
        { stockId: '2317', name: '鴻海', trades: [{ ...buy, id: 3 }], closes: [
          { date: '2026-03-06', price: 100 }, { date: '2026-03-11', price: 100 }, { date: '2026-03-13', price: 98 },
        ] },
      ],
      benchmark: [{ date: '2026-03-06', price: 20000 }, { date: '2026-03-13', price: 20200 }],
    }),
    attention: [{ stockId: '2454', name: '聯發科', held: false, reasons: ['到價提醒 價格高於 1500'] }],
    unknownRisk: ['元大台灣50（0050）'],
  };
}

let respond: (url: string) => { ok: boolean; body: unknown };
const urls = () => (global.fetch as jest.Mock).mock.calls.map(call => call[0]);

beforeEach(() => {
  respond = () => ({ ok: true, body: reviewOf('2026-03-11', 110) });
  global.fetch = jest.fn(async (url: string) => {
    const { ok, body } = respond(url);
    return { ok, status: ok ? 200 : 503, json: async () => body, text: async () => JSON.stringify(body) };
  }) as unknown as typeof fetch;
});

describe('/report/weekly', () => {
  it('shows the headline, figures, contributions, trades and next week', async () => {
    render(<WeeklyReviewPage />);
    // 10,000 + 500 - 2,000 = 8,500; (200,000 + 500)/200,000 x 208,000/200,000 = 1.0426
    expect(await screen.findByTestId('weekly-headline')).toHaveTextContent('這週賺 8,500 元（+4.26%），贏大盤 3.26 個百分點。');
    const figure = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling;
    expect(figure('期間損益')).toHaveTextContent('+8,500');
    expect(figure('現金股利')).toHaveTextContent('+500');
    expect(figure('加權指數')).toHaveTextContent('+1.00%');
    const section = (title: string) => within(screen.getByRole('heading', { name: title }).parentElement!);
    expect(section('貢獻最多').getByText('+10,500')).toBeInTheDocument();
    expect(section('貢獻最多').getByText(/110（2026-03-13）/)).toBeInTheDocument();
    expect(section('拖累最多').getByText('-2,000')).toBeInTheDocument();
    expect(section('這週的交易和股利').getByText(/2026-03-11 現金股利/)).toBeInTheDocument();
    expect(section('下週注意').getByText('到價提醒 價格高於 1500')).toBeInTheDocument();
    expect(section('下週注意').getByText('（未持有）')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '匯出 Markdown' })).toHaveAttribute('href', '/api/report/weekly?date=2026-03-09&format=md');
  });

  it('shows 資料不足 and which stock, never 0', async () => {
    respond = () => ({ ok: true, body: reviewOf('2026-03-16', null) });
    render(<WeeklyReviewPage />);
    expect(await screen.findByTestId('weekly-headline')).toHaveTextContent(/^資料不足/);
    expect(screen.getByText('期間損益', { selector: 'dt' }).nextElementSibling).toHaveTextContent('資料不足');
    expect(screen.getByText(/台積電（2330）：最近一筆收盤價是 2026-03-11/)).toBeInTheDocument();
  });

  it('moves by week and to the week of a chosen date', async () => {
    render(<WeeklyReviewPage />);
    await screen.findByTestId('weekly-headline');
    expect(urls()).toEqual(['/api/report/weekly']);
    await userEvent.click(screen.getByRole('button', { name: '上一週' }));
    expect(screen.getByText('2026-03-02 ～ 2026-03-08')).toBeInTheDocument();
    await waitFor(() => expect(urls().at(-1)).toBe('/api/report/weekly?date=2026-03-02'));
    await userEvent.click(screen.getByRole('button', { name: '下一週' }));
    await waitFor(() => expect(urls().at(-1)).toBe('/api/report/weekly?date=2026-03-09'));
    fireEvent.change(screen.getByLabelText('跳到日期'), { target: { value: '2026-01-01' } });
    expect(screen.getByText('2025-12-29 ～ 2026-01-04')).toBeInTheDocument();
    await waitFor(() => expect(urls().at(-1)).toBe('/api/report/weekly?date=2026-01-01'));
  });

  it('shows the server message on an error, and can retry', async () => {
    respond = () => ({ ok: false, body: { error: '資料庫尚未升級' } });
    render(<WeeklyReviewPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('資料庫尚未升級');
    respond = () => ({ ok: true, body: reviewOf('2026-03-11', 110) });
    await userEvent.click(screen.getByRole('button', { name: '重試' }));
    expect(await screen.findByTestId('weekly-headline')).toBeInTheDocument();
  });

  it('is in the navigation', () => {
    render(<Header />);
    expect(screen.getByRole('link', { name: '每週回顧' })).toHaveAttribute('href', '/report/weekly');
  });
});
