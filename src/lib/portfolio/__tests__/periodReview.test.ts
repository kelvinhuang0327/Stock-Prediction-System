/**
 * @jest-environment node
 *
 * Every expected number below is worked out by hand in the comment next to it.
 */
import type { LedgerTrade } from '../tradeLedger';
import { reviewPeriod, weekOf, type DatedPrice, type PeriodInput, type PeriodReview, type PeriodStock } from '../periodReview';

const prices = (values: Record<string, number>): DatedPrice[] =>
  Object.entries(values).map(([date, price]) => ({ date, price }));

let nextId = 1;
const trade = (type: string, tradeDate: string, fields: Partial<LedgerTrade> = {}): LedgerTrade =>
  ({ id: nextId++, type, tradeDate, shares: 0, price: null, amount: null, fee: 0, tax: 0, ...fields });
const buy = (date: string, shares: number, price: number, fee = 0) => trade('BUY', date, { shares, price, fee });
const sell = (date: string, shares: number, price: number, fee = 0, tax = 0) => trade('SELL', date, { shares, price, fee, tax });

// Monday 2026-03-09 to Sunday 2026-03-15, no holidays. Friday before: 03-06.
const WEEK = { start: '2026-03-09', end: '2026-03-15', latestDay: '2026-03-20' };
const A_CLOSES = { '2026-03-06': 100, '2026-03-09': 102, '2026-03-10': 101, '2026-03-11': 104, '2026-03-12': 105, '2026-03-13': 110 };
const INDEX = prices({ '2026-03-06': 20000, '2026-03-13': 20200 }); // +1%
const without = (values: Record<string, number>, ...days: string[]) =>
  Object.fromEntries(Object.entries(values).filter(([day]) => !days.includes(day)));

const stock = (trades: LedgerTrade[], closes: Record<string, number> = A_CLOSES, stockId = 'A'): PeriodStock =>
  ({ stockId, name: `股票${stockId}`, trades, closes: prices(closes) });
const held = () => buy('2026-01-05', 1000, 90);

const input = (stocks: PeriodStock[], extra: Partial<PeriodInput> = {}): PeriodInput =>
  ({ ...WEEK, benchmark: INDEX, stocks, ...extra });

/** The two identities that must hold for every result. */
function expectBalanced({ totals, stocks }: PeriodReview) {
  if (!totals) throw new Error('no totals');
  const cents = (value: number) => Math.round(value * 100);
  const sum = (key: 'profit' | 'beginValue' | 'endValue' | 'netInvested') => stocks.reduce((acc, s) => acc + cents(s[key]!), 0);
  expect(cents(totals.profit)).toBe(cents(totals.endValue) - cents(totals.beginValue) - cents(totals.netInvested));
  expect(cents(totals.profit)).toBe(sum('profit'));
  expect(cents(totals.netInvested)).toBe(cents(totals.bought) + cents(totals.transferredIn) - cents(totals.sold) - cents(totals.cashDividends));
  expect(cents(totals.profit)).toBe(cents(totals.realizedProfit) + cents(totals.cashDividends) + cents(totals.unrealizedChange));
}

interface Case {
  name: string;
  input: () => PeriodInput;
  begin: number; end: number; net: number; profit: number;
  realized: number; dividends: number; unrealized: number;
  returnPct: number | null; excess: number | null;
  headline: string | RegExp;
  notes?: RegExp[];
}

const cases: Case[] = [
  {
    // 1,000 x 100 = 100,000 -> 1,000 x 110 = 110,000. 10% - 1% = 9 points.
    name: '整週沒交易',
    input: () => input([stock([held()])]),
    begin: 100000, end: 110000, net: 0, profit: 10000, realized: 0, dividends: 0, unrealized: 10000,
    returnPct: 10, excess: 9,
    headline: '這週賺 10,000 元（+10.00%），贏大盤 9.00 個百分點。',
  },
  {
    // Net 104,000 + 148 = 104,148. Profit 220,000 - 100,000 - 104,148 = 15,852.
    // Return 104,000/100,000 x 220,000/(104,000 + 104,148) = 1.04 x 1.0569402 = 1.0992179.
    name: '週中加碼',
    input: () => input([stock([held(), buy('2026-03-11', 1000, 104, 148)])]),
    begin: 100000, end: 220000, net: 104148, profit: 15852, realized: 0, dividends: 0, unrealized: 15852,
    returnPct: 9.92, excess: 8.92,
    headline: '這週賺 15,852 元（+9.92%），贏大盤 8.92 個百分點。',
  },
  {
    // Cash 104,000 - 148 - 312 = 103,540; profit 103,540 - 100,000 = 3,540.
    // Realized 103,540 - 90,000 = 13,540; the 10,000 unrealized at the start is gone.
    name: '週中全部賣出',
    input: () => input([stock([held(), sell('2026-03-11', 1000, 104, 148, 312)])]),
    begin: 100000, end: 0, net: -103540, profit: 3540, realized: 13540, dividends: 0, unrealized: -10000,
    returnPct: 3.54, excess: 2.54,
    headline: '這週賺 3,540 元（+3.54%），贏大盤 2.54 個百分點（這週不是全程持股）。',
    notes: [/有一段時間沒有持股/],
  },
  {
    // Sold on Monday at 101 after a close of 100: 1%. Modified Dietz would divide by about 1/7 of the capital.
    name: '週一全部賣出，報酬率不會被放大',
    input: () => input([stock([held(), sell('2026-03-09', 1000, 101)])]),
    begin: 100000, end: 0, net: -101000, profit: 1000, realized: 11000, dividends: 0, unrealized: -10000,
    returnPct: 1, excess: 0,
    headline: '這週賺 1,000 元（+1.00%），和大盤一樣（這週不是全程持股）。',
  },
  {
    // 110,000 - 104,148 = 5,852; 5,852 / 104,148 = 5.619%.
    name: '期初沒有持股',
    input: () => input([stock([buy('2026-03-11', 1000, 104, 148)])]),
    begin: 0, end: 110000, net: 104148, profit: 5852, realized: 0, dividends: 0, unrealized: 5852,
    returnPct: 5.62, excess: 4.62,
    headline: '這週賺 5,852 元（+5.62%），贏大盤 4.62 個百分點（這週不是全程持股）。',
  },
  {
    // Dividend 3,000 - 10 = 2,990; profit 10,000 + 2,990 = 12,990.
    // Return (104,000 + 2,990)/100,000 x 110,000/104,000 = 1.0699 x 1.0576923 = 1.1316250.
    name: '有現金股利',
    input: () => input([stock([held(), trade('CASH_DIVIDEND', '2026-03-11', { amount: 3000, fee: 10 })])]),
    begin: 100000, end: 110000, net: -2990, profit: 12990, realized: 0, dividends: 2990, unrealized: 10000,
    returnPct: 13.16, excess: 12.16,
    headline: '這週賺 12,990 元（+13.16%），贏大盤 12.16 個百分點。',
  },
  {
    // 100 new shares; the price drops from 100 to 91 that day. End 1,100 x 93 = 102,300.
    name: '有股票股利',
    input: () => input([stock([held(), trade('STOCK_DIVIDEND', '2026-03-11', { shares: 100 })],
      { '2026-03-06': 100, '2026-03-09': 100, '2026-03-10': 100, '2026-03-11': 91, '2026-03-12': 92, '2026-03-13': 93 })]),
    begin: 100000, end: 102300, net: 0, profit: 2300, realized: 0, dividends: 0, unrealized: 2300,
    returnPct: 2.3, excess: 1.3,
    headline: '這週賺 2,300 元（+2.30%），贏大盤 1.30 個百分點。',
  },
  {
    // Friday's close is missing: 1,000 x 105 (Thursday) = 105,000.
    name: '缺一天收盤價',
    input: () => input([stock([held()], without(A_CLOSES, '2026-03-13'))]),
    begin: 100000, end: 105000, net: 0, profit: 5000, realized: 0, dividends: 0, unrealized: 5000,
    returnPct: 5, excess: 4,
    headline: '這週賺 5,000 元（+5.00%），贏大盤 4.00 個百分點。',
    notes: [/股票A（A）缺 2026-03-13 收盤價，改用 2026-03-12 的 105/],
  },
  {
    name: '大盤缺資料',
    input: () => input([stock([held()])], { benchmark: [] }),
    begin: 100000, end: 110000, net: 0, profit: 10000, realized: 0, dividends: 0, unrealized: 10000,
    returnPct: 10, excess: null,
    headline: '這週賺 10,000 元（+10.00%），大盤資料不足，無法比較。',
    notes: [/大盤指數資料不足/],
  },
  {
    // 20,100 / 20,000 = 0.5%, only up to Thursday.
    name: '大盤缺最後一天',
    input: () => input([stock([held()])], { benchmark: prices({ '2026-03-06': 20000, '2026-03-12': 20100 }) }),
    begin: 100000, end: 110000, net: 0, profit: 10000, realized: 0, dividends: 0, unrealized: 10000,
    returnPct: 10, excess: 9.5,
    headline: '這週賺 10,000 元（+10.00%），贏大盤 9.50 個百分點（大盤資料只到 3/12）。',
    notes: [/大盤指數缺 2026-03-13，改用 2026-03-12 的 20,100/],
  },
  {
    // 2025-12-29 to 2026-01-04. Begin 1,000 x 35.1. Sell 500 @ 36 - 25 - 54 = 17,921. End 500 x 34.75 = 17,375.
    // Profit 17,375 - 35,100 + 17,921 = 196. Realized 17,921 - 500 x 30 = 2,921.
    // Unrealized: 500 x 4.75 - 1,000 x 5.1 = -2,725.
    // Return 35,921/35,100 x 17,375/18,000 = 0.9878560: half was sold before the price fell, so the signs differ.
    // Index 29,349.81 / 28,556.02 = 2.78%.
    name: '跨年的一週',
    input: () => input([stock([buy('2025-06-02', 1000, 30), sell('2025-12-30', 500, 36, 25, 54)],
      { '2025-12-26': 35.1, '2025-12-29': 36.1, '2025-12-30': 35.05, '2025-12-31': 34.55, '2026-01-02': 34.75 })],
    { ...weekOf('2026-01-01'), benchmark: prices({ '2025-12-26': 28556.02, '2026-01-02': 29349.81 }) }),
    begin: 35100, end: 17375, net: -17921, profit: 196, realized: 2921, dividends: 0, unrealized: -2725,
    returnPct: -1.21, excess: -3.99,
    headline: '這週賺 196 元（-1.21%），輸大盤 3.99 個百分點（加碼或賣出讓金額和報酬率方向不同）。',
    notes: [/報酬率看的是每一塊錢的表現/],
  },
  {
    // Shares already owned are recorded on Wednesday: 1,000 x 104 goes in, not 1,000 x 50.
    // 110,000 - 104,000 = 6,000; 6,000 / 104,000 = 5.769%.
    name: '期初持股在週中轉入，原有獲利不算這週',
    input: () => input([stock([trade('OPENING', '2026-03-11', { shares: 1000, price: 50 })])]),
    begin: 0, end: 110000, net: 104000, profit: 6000, realized: 0, dividends: 0, unrealized: 6000,
    returnPct: 5.77, excess: 4.77,
    headline: /^這週賺 6,000 元（\+5\.77%）/,
    notes: [/期初持股在 2026-03-11 轉入/],
  },
  {
    // A: +10,000. B: 2,000 x 50 -> 2,000 x 48 = -4,000, sells 1,000 @ 49 on Tuesday: +1,000 -> -3,000.
    // B: begin 100,000, end 48,000, cash 49,000, profit -3,000; realized 49,000 - 40,000 = 9,000.
    // Tuesday: A 101,000 + B 2,000 x 49 = 199,000 / 200,000; then 158,000 / (101,000 + 49,000).
    // 0.995 x 1.0533333 = 1.0480667.
    name: '兩檔股票，其中一檔賣一半',
    input: () => input([stock([held()]), stock([buy('2026-01-05', 2000, 40), sell('2026-03-10', 1000, 49)],
      { '2026-03-06': 50, '2026-03-10': 49.5, '2026-03-13': 48 }, 'B')]),
    begin: 200000, end: 158000, net: -49000, profit: 7000, realized: 9000, dividends: 0, unrealized: -2000,
    returnPct: 4.81, excess: 3.81,
    headline: '這週賺 7,000 元（+4.81%），贏大盤 3.81 個百分點。',
  },
  {
    // The last share was sold weeks ago; only the dividend arrives.
    name: '沒有持股，只有股利入帳',
    input: () => input([stock([held(), sell('2026-02-02', 1000, 95), trade('CASH_DIVIDEND', '2026-03-11', { amount: 500 })])]),
    begin: 0, end: 0, net: -500, profit: 500, realized: 0, dividends: 500, unrealized: 0,
    returnPct: null, excess: null,
    headline: '這週賺 500 元，沒有可用的報酬率。',
    notes: [/只有股利入帳/],
  },
  {
    // The whole week is Lunar New Year; the close of the last trading day still holds on both ends.
    name: '整週休市',
    input: () => input([stock([held()], { '2026-02-13': 100 })],
      { ...weekOf('2026-02-18'), benchmark: prices({ '2026-02-13': 20000 }) }),
    begin: 100000, end: 100000, net: 0, profit: 0, realized: 0, dividends: 0, unrealized: 0,
    returnPct: 0, excess: 0,
    headline: '這週損益持平（0.00%），和大盤一樣。',
    notes: [/這週沒有交易日/],
  },
];

describe('reviewPeriod', () => {
  it.each(cases)('$name', c => {
    const review = reviewPeriod(c.input());
    expect(review.status).toBe('ok');
    expectBalanced(review);
    expect(review.totals).toMatchObject({
      beginValue: c.begin, endValue: c.end, netInvested: c.net, profit: c.profit,
      realizedProfit: c.realized, cashDividends: c.dividends, unrealizedChange: c.unrealized,
    });
    expect(review.returnPct).toBe(c.returnPct);
    expect(review.excessPct).toBe(c.excess);
    if (typeof c.headline === 'string') expect(review.headline).toBe(c.headline);
    else expect(review.headline).toMatch(c.headline);
    for (const note of c.notes ?? []) expect(review.notes.join('\n')).toMatch(note);
    expect(new Set(review.notes).size).toBe(review.notes.length);
  });

  const insufficient: { name: string; stocks: () => PeriodStock[]; problem: RegExp }[] = [
    { name: '整週缺價', stocks: () => [stock([held()], { '2026-03-06': 100 })], problem: /最近一筆收盤價是 2026-03-06，到 3\/15 缺 5 個交易日/ },
    { name: '缺太多天', stocks: () => [stock([held()], { '2026-03-06': 100, '2026-03-09': 102, '2026-03-10': 101 })], problem: /2026-03-10，到 3\/15 缺 3 個交易日/ },
    { name: '期初價太舊', stocks: () => [stock([held()], { '2026-03-02': 100, '2026-03-13': 110 })], problem: /2026-03-02，到 3\/8 缺 4 個交易日/ },
    { name: '完全沒有收盤價', stocks: () => [stock([held()], {})], problem: /沒有收盤價/ },
    { name: '收盤價是 0', stocks: () => [stock([held()], { '2026-03-06': 100, '2026-03-13': 0 })], problem: /最近一筆收盤價是 2026-03-06/ },
    { name: '交易對不起來', stocks: () => [stock([sell('2026-03-10', 1000, 100)])], problem: /交易記錄有誤：2026-03-10 賣出 1,000 股/ },
  ];
  it.each(insufficient)('$name：顯示資料不足，不補 0', ({ stocks, problem }) => {
    const good = stock([held()], A_CLOSES, 'B');
    const review = reviewPeriod(input([...stocks(), good]));
    expect(review.status).toBe('insufficient');
    expect(review.headline).toMatch(/^資料不足，無法計算這週的損益：股票A（A）/);
    expect(review.totals).toBeNull();
    expect(review.returnPct).toBeNull();
    expect(review.excessPct).toBeNull();
    expect(review.stocks.map(s => [s.stockId, s.profit])).toEqual([['B', 10000], ['A', null]]);
    expect(review.stocks[1].problem).toMatch(problem);
    expect(review.bottom).toEqual([]);
  });

  it('這週才過兩個交易日就都缺價，也是資料不足', () => {
    const review = reviewPeriod(input([stock([held()], { '2026-03-06': 100 })], { latestDay: '2026-03-10' }));
    expect(review.status).toBe('insufficient');
    expect(review.stocks[0].problem).toMatch(/缺 2 個交易日/);
  });

  it('交易日缺其他股票的收盤價太多天時，損益照算，但不給報酬率', () => {
    const b = stock([buy('2026-01-05', 1000, 40)], { '2026-03-06': 50, '2026-03-13': 51 }, 'B');
    const review = reviewPeriod(input([stock([held(), buy('2026-03-12', 1000, 105)]), b]));
    expect(review.totals!.profit).toBe(16000); // A 220,000 - 100,000 - 105,000 = 15,000; B 1,000
    expect(review.returnPct).toBeNull();
    expect(review.headline).toBe('這週賺 16,000 元，沒有可用的報酬率。');
    expect(review.notes.join()).toMatch(/無法計算報酬率：股票B（B）最近一筆收盤價是 2026-03-06/);
  });

  // ── Adding money must not raise the return ──
  const paths: [string, Record<string, number>][] = [
    ['一路漲', A_CLOSES],
    ['一路跌', { '2026-03-06': 100, '2026-03-09': 98, '2026-03-10': 97, '2026-03-11': 93, '2026-03-12': 92, '2026-03-13': 90 }],
    ['先跌後漲', { '2026-03-06': 100, '2026-03-09': 90, '2026-03-10': 80, '2026-03-11': 85, '2026-03-12': 95, '2026-03-13': 108 }],
  ];
  it.each(paths)('加碼不會讓報酬率變高：%s', (_name, closes) => {
    const alone = reviewPeriod(input([stock([held()], closes)])).returnPct!;
    const days = Object.keys(closes).slice(1);
    for (const day of days) {
      for (const price of [closes[day] * 0.95, closes[day], closes[day] * 1.05]) {
        for (const shares of [100, 1000, 50000]) {
          const free = reviewPeriod(input([stock([held(), buy(day, shares, price)], closes)]));
          expect(free.returnPct).toBe(alone);
          const paid = reviewPeriod(input([stock([held(), buy(day, shares, price, Math.ceil(shares * price * 0.002))], closes)]));
          expect(paid.returnPct).toBeLessThan(alone);
          expectBalanced(paid);
          expect(reviewPeriod(input([stock([held(), sell(day, 400, price)], closes)])).returnPct).toBe(alone);
        }
      }
    }
  });

  it('同一天全部賣出再買另一檔是換股，不算中斷持股', () => {
    // A: 104,000 / 100,000. B: 52 / 50 after buying 2,080 x 50 = 104,000. 1.04 x 1.04 = 1.0816.
    const switched = reviewPeriod(input([
      stock([held(), sell('2026-03-11', 1000, 104)]),
      stock([buy('2026-03-11', 2080, 50)], { '2026-03-11': 51, '2026-03-13': 52 }, 'B'),
    ]));
    expect(switched.headline).toBe('這週賺 8,160 元（+8.16%），贏大盤 7.16 個百分點。');
    expectBalanced(switched);
  });

  it('已賺錢的一週再加碼：金額變多，報酬率不變', () => {
    const more = reviewPeriod(input([stock([held(), buy('2026-03-11', 9000, 104)])]));
    expect(more.totals!.profit).toBe(64000); // 10,000 + 9,000 x 6
    expect(more.returnPct).toBe(10);
  });

  // ── Period edges ──
  it('進行中的一週只算到有收盤價的那天，之後的交易另外說明', () => {
    const review = reviewPeriod(input([stock([held(), buy('2026-03-12', 1000, 104)])], { latestDay: '2026-03-11', benchmark: [] }));
    expect(review.asOf).toBe('2026-03-11');
    expect(review.totals!.profit).toBe(4000); // 104,000 - 100,000
    expect(review.headline).toMatch(/^這週到 3\/11 為止賺 4,000 元（\+4\.00%）/);
    expect(review.trades).toEqual([]);
    expect(review.notes.join()).toMatch(/2026-03-11 之後的 1 筆交易/);
  });

  it.each([
    ['週一還沒收盤', '2026-03-10', '2026-03-08'],
    ['週一休市，週二還沒收盤', '2025-02-04', '2025-02-03'],
  ])('還沒有收盤資料：%s', (_name, day, latestDay) => {
    const review = reviewPeriod(input([stock([held()])], { ...weekOf(day), latestDay }));
    expect(review).toMatchObject({ status: 'pending', headline: '這週還沒有收盤資料。', totals: null, returnPct: null });
  });

  it('沒有持股也沒有交易', () => {
    const later = trade('OPENING', '2026-03-20', { shares: 1000, price: 50 });
    const review = reviewPeriod(input([stock([later])]));
    expect(review).toMatchObject({ status: 'empty', headline: '這週沒有持股，也沒有交易。', totals: null, stocks: [] });
    expect(review.notes.join()).toMatch(/股票A（A）的期初持股在這週之後才登錄/);
  });

  it('貢獻最多和拖累最多各取三檔，不重複', () => {
    const profits: Record<string, number> = { A: 5, B: -1, C: 3, D: 0, E: -4, F: 2, G: 1, H: -2, I: -3 };
    const review = reviewPeriod(input(Object.entries(profits).map(([id, change]) =>
      stock([held()], { '2026-03-06': 100, '2026-03-13': 100 + change }, id))));
    expect(review.top.map(s => [s.stockId, s.profit])).toEqual([['A', 5000], ['C', 3000], ['F', 2000]]);
    expect(review.bottom.map(s => [s.stockId, s.profit])).toEqual([['E', -4000], ['I', -3000], ['H', -2000]]);
    expectBalanced(review);
    expect(review.totals!.profit).toBe(1000);
  });

  it('列出這週的交易和股利，附收付金額和已實現損益', () => {
    const review = reviewPeriod(input([stock([held(), sell('2026-03-11', 500, 104, 74, 156),
      trade('CASH_DIVIDEND', '2026-03-10', { amount: 3000, fee: 10 })])]));
    expect(review.trades.map(t => [t.tradeDate, t.type, t.cash, t.realizedProfit])).toEqual([
      ['2026-03-10', 'CASH_DIVIDEND', 2990, null],
      ['2026-03-11', 'SELL', 51770, 6770], // 52,000 - 74 - 156; minus 45,000 cost
    ]);
  });
});

describe('weekOf', () => {
  it.each([
    ['2026-03-09', '2026-03-09', '2026-03-15'], // Monday
    ['2026-03-15', '2026-03-09', '2026-03-15'], // Sunday
    ['2026-01-01', '2025-12-29', '2026-01-04'], // across the year
    ['2024-02-29', '2024-02-26', '2024-03-03'], // leap day
  ])('%s', (day, start, end) => {
    expect(weekOf(day)).toEqual({ start, end });
  });
});
