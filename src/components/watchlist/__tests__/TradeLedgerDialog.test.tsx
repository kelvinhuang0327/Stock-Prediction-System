import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TradeLedgerDialog } from '../TradeLedgerDialog';
import type { LedgerTrade } from '@/lib/portfolio/tradeLedger';
import type { PortfolioItem } from '@/types/watchlist';

const STOCK: PortfolioItem = { symbol: '1326', name: '台化', price: 100, change: 0, changePercent: 0, volume: 0 };

interface Call { method: string; url: string; body?: Record<string, unknown> }

/** In-memory stand-in for the trades API. */
function installApi(initial: LedgerTrade[] = []) {
  const api = { trades: [...initial], calls: [] as Call[], fail: null as { status: number; error: string } | null };
  let id = 100;
  global.fetch = jest.fn(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    api.calls.push({ method, url, body });
    const respond = (value: unknown, status = 200) => ({ ok: status < 400, status, json: async () => value }) as Response;
    if (api.fail && method !== 'GET') return respond({ error: api.fail.error }, api.fail.status);
    const target = Number(url.split('/').at(-1));
    if (method === 'POST') api.trades.push({ ...body, id: ++id });
    if (method === 'PUT') api.trades = api.trades.map(t => (t.id === target ? { ...body, id: target } : t));
    if (method === 'DELETE') api.trades = api.trades.filter(t => t.id !== target);
    return respond({ trades: [...api.trades].sort((a, b) => a.tradeDate.localeCompare(b.tradeDate) || a.id - b.id) });
  }) as unknown as typeof fetch;
  return api;
}

const BUY: LedgerTrade = { id: 1, type: 'BUY', tradeDate: '2026-01-05', shares: 1000, price: 100, amount: null, fee: 142, tax: 0, note: '首批' };
const figure = (label: string) => screen.getAllByText(label).find(el => el.tagName === 'DT')!.nextElementSibling!.textContent;

async function open(stock = STOCK) {
  const onChanged = jest.fn();
  const user = userEvent.setup();
  render(<TradeLedgerDialog stock={stock} price={120} onClose={jest.fn()} onChanged={onChanged} />);
  await waitFor(() => expect(screen.queryByText('載入中...')).not.toBeInTheDocument());
  const fill = async (label: string, value: string) => {
    const input = screen.getByLabelText(label);
    await user.clear(input);
    if (value) await user.type(input, value);
  };
  return { user, fill, onChanged };
}

describe('TradeLedgerDialog', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('新增買進和賣出：帶出預設費用，顯示均價、已實現和未實現損益', async () => {
    const api = installApi([BUY]);
    const { user, fill, onChanged } = await open();
    expect(figure('平均成本')).toBe('100.142');

    await fill('日期', '2026-02-05');
    await fill('股數', '1000');
    await fill('單價', '110');
    expect(screen.getByLabelText('手續費')).toHaveValue(156);
    expect(screen.queryByLabelText('交易稅')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '新增' }));
    await waitFor(() => expect(figure('平均成本')).toBe('105.149'));

    await user.selectOptions(screen.getByLabelText('類型'), 'SELL');
    await fill('日期', '2026-03-05');
    await fill('股數', '500');
    await fill('單價', '120');
    expect(screen.getByLabelText('手續費')).toHaveValue(85);
    expect(screen.getByLabelText('交易稅')).toHaveValue(180);
    await user.click(screen.getByRole('button', { name: '新增' }));
    await waitFor(() => expect(figure('持有股數')).toBe('1,500'));

    expect(figure('平均成本')).toBe('105.149');
    expect(figure('已實現損益')).toBe('+7,160.5');
    expect(figure('未實現損益')).toBe('+22,276.5'); // 180,000 - 157,723.5
    expect(api.calls.filter(c => c.method === 'POST').map(c => c.body)).toEqual([
      { stockId: '1326', type: 'BUY', tradeDate: '2026-02-05', shares: 1000, price: 110, amount: null, fee: 156, tax: 0, note: null },
      { stockId: '1326', type: 'SELL', tradeDate: '2026-03-05', shares: 500, price: 120, amount: null, fee: 85, tax: 180, note: null },
    ]);
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  it('自己填的手續費不會被蓋掉，可以重新帶出；修改沿用原本的費用', async () => {
    const api = installApi([BUY]);
    const { user, fill } = await open();
    await user.click(screen.getByRole('button', { name: '修改 2026-01-05 買進' }));
    expect(screen.getByLabelText('手續費')).toHaveValue(142);
    expect(screen.getByLabelText('備註')).toHaveValue('首批');

    await fill('手續費', '40');
    await fill('股數', '2000');
    expect(screen.getByLabelText('手續費')).toHaveValue(40);
    await user.click(screen.getByRole('button', { name: '重新帶出' }));
    expect(screen.getByLabelText('手續費')).toHaveValue(285); // 200,000 x 0.1425%

    await fill('手續費', '');
    await user.click(screen.getByRole('button', { name: '儲存修改' }));
    await waitFor(() => expect(figure('持有股數')).toBe('2,000'));
    expect(api.calls.find(c => c.method === 'PUT')).toMatchObject({ url: '/api/watchlist/trades/1', body: { shares: 2000, fee: 0 } });
    expect(screen.getByRole('button', { name: '新增' })).toBeInTheDocument();
  });

  it('債券 ETF 賣出稅依交易日期帶出；修改已存的交易沿用原本的稅額', async () => {
    // 只換掉今天的日期，計時器維持真的
    jest.useFakeTimers({
      now: new Date('2027-02-01T04:00:00Z'),
      doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'queueMicrotask', 'nextTick'],
    });
    try {
      const api = installApi([BUY, { ...BUY, id: 2, type: 'SELL', tradeDate: '2027-01-04', shares: 500, price: 40, fee: 28, tax: 20, note: null }]);
      const { user, fill } = await open({ ...STOCK, symbol: '00980D', name: '主動式債券' });
      await user.selectOptions(screen.getByLabelText('類型'), 'SELL');
      await fill('股數', '500');
      await fill('單價', '40');
      await fill('日期', '2026-12-31');
      expect(screen.getByLabelText('交易稅')).toHaveValue(20);
      await fill('日期', '2027-01-04');
      expect(screen.getByLabelText('交易稅')).toHaveValue(0);

      await user.click(screen.getByRole('button', { name: '修改 2027-01-04 賣出' }));
      expect(screen.getByLabelText('交易稅')).toHaveValue(20);
      await fill('備註', '改備註');
      await user.click(screen.getByRole('button', { name: '儲存修改' }));
      await waitFor(() => expect(api.trades[1].note).toBe('改備註'));
      expect(api.trades[1].tax).toBe(20);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    ['CASH_DIVIDEND', ['股利金額', '手續費', '稅／補充保費'], ['股數', '單價']],
    ['STOCK_DIVIDEND', ['股數'], ['單價', '手續費', '交易稅']],
    ['OPENING', ['股數', '均價'], ['手續費', '交易稅']],
  ])('%s 只顯示用得到的欄位', async (type, shown, hidden) => {
    installApi();
    const { user } = await open();
    await user.selectOptions(screen.getByLabelText('類型'), type);
    for (const label of shown) expect(screen.getByLabelText(label)).toBeInTheDocument();
    for (const label of hidden) expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
  });

  it('刪除前先確認，取消就不送出', async () => {
    const api = installApi([BUY]);
    const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const { user, onChanged } = await open();
    const button = screen.getByRole('button', { name: '刪除 2026-01-05 買進' });
    await user.click(button);
    expect(api.trades).toHaveLength(1);
    await user.click(button);
    await waitFor(() => expect(screen.getByText(/還沒有交易/)).toBeInTheDocument());
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('輸入錯誤不送出；伺服器拒絕時顯示原因並保留輸入', async () => {
    const api = installApi([BUY]);
    const { user, fill, onChanged } = await open();
    await user.click(screen.getByRole('button', { name: '新增' }));
    expect(screen.getByRole('alert')).toHaveTextContent('股數必須是大於 0 的整數');
    expect(api.calls.filter(c => c.method === 'POST')).toHaveLength(0);

    api.fail = { status: 409, error: '2026-03-05 賣出 9,999 股，超過當時持有的 1,000 股' };
    await user.selectOptions(screen.getByLabelText('類型'), 'SELL');
    await fill('股數', '9999');
    await fill('單價', '120');
    await user.click(screen.getByRole('button', { name: '新增' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('超過當時持有的 1,000 股'));
    expect(screen.getByLabelText('股數')).toHaveValue(9999);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('原本只填一半的持股無法轉入時，列出原本的數字', async () => {
    installApi();
    await open({ ...STOCK, quantity: 500 });
    expect(screen.getByText(/均價 未填、股數 500/)).toBeInTheDocument();
  });

  it('讀不到交易時顯示原因，不讓人新增', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({ error: '資料庫尚未升級' }) });
    await open();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('資料庫尚未升級'));
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: '新增' })).toBeDisabled();
  });
});
