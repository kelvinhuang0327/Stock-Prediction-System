import {
    calculateLedger,
    defaultFeeAndTax,
    derivedHoldings,
    LedgerError,
    parseTrade,
    sumMoney,
    toTaipeiDate,
    tradesToCsv,
    type LedgerTrade,
    type TradeType,
} from '../tradeLedger';

let nextId = 0;
const trade = (type: TradeType, tradeDate: string, fields: Partial<LedgerTrade> = {}): LedgerTrade => ({
    id: ++nextId, type, tradeDate, shares: 0, price: null, amount: null, fee: 0, tax: 0, note: null, ...fields,
});
const opening = (date: string, shares: number, price: number) => trade('OPENING', date, { shares, price });
const buy = (date: string, shares: number, price: number, fee = 0) => trade('BUY', date, { shares, price, fee });
const sell = (date: string, shares: number, price: number, fee = 0, tax = 0) => trade('SELL', date, { shares, price, fee, tax });
const cash = (date: string, amount: number, fee = 0, tax = 0) => trade('CASH_DIVIDEND', date, { amount, fee, tax });
const stockDividend = (date: string, shares: number) => trade('STOCK_DIVIDEND', date, { shares });

interface Case {
    name: string;
    trades: LedgerTrade[];
    price?: number;
    expected: {
        shares: number; avgCost: number | null; costBasis: number;
        realized: number; unrealized: number | null; dividends?: number;
    };
}

// Expected values are worked out by hand in the comments.
const CASES: Case[] = [
    {
        name: '單筆買進：手續費計入成本',
        trades: [buy('2026-01-05', 1000, 100, 142)],
        price: 110,
        // 100,000 + 142 = 100,142；110,000 - 100,142 = 9,858
        expected: { shares: 1000, avgCost: 100.142, costBasis: 100142, realized: 0, unrealized: 9858 },
    },
    {
        name: '分批買進：移動平均',
        trades: [buy('2026-01-05', 1000, 100, 142), buy('2026-02-05', 1000, 110, 156)],
        price: 100,
        // 100,142 + 110,156 = 210,298；/ 2,000 = 105.149；200,000 - 210,298 = -10,298
        expected: { shares: 2000, avgCost: 105.149, costBasis: 210298, realized: 0, unrealized: -10298 },
    },
    {
        name: '部分賣出：扣手續費和稅，均價不變',
        trades: [buy('2026-01-05', 1000, 100, 142), buy('2026-02-05', 1000, 110, 156), sell('2026-03-05', 500, 120, 85, 180)],
        price: 120,
        // 60,000 - 85 - 180 = 59,735；成本 500 x 105.149 = 52,574.5；差 7,160.5
        // 剩 1,500 股成本 157,723.5；180,000 - 157,723.5 = 22,276.5
        expected: { shares: 1500, avgCost: 105.149, costBasis: 157723.5, realized: 7160.5, unrealized: 22276.5 },
    },
    {
        name: '全部賣出：沒有均價和未實現損益',
        trades: [buy('2026-01-05', 1000, 100, 142), sell('2026-02-05', 1000, 90, 128, 270)],
        price: 95,
        // 90,000 - 128 - 270 - 100,142 = -10,540
        expected: { shares: 0, avgCost: null, costBasis: 0, realized: -10540, unrealized: null },
    },
    {
        name: '全部賣出後再買：成本重新開始，已實現損益保留',
        trades: [buy('2026-01-05', 1000, 100, 142), sell('2026-02-05', 1000, 90, 128, 270), buy('2026-03-05', 500, 80, 57)],
        price: 82,
        // 40,000 + 57 = 40,057；/ 500 = 80.114；41,000 - 40,057 = 943
        expected: { shares: 500, avgCost: 80.114, costBasis: 40057, realized: -10540, unrealized: 943 },
    },
    {
        name: '現金股利：計入股利，不改成本',
        trades: [buy('2026-01-05', 1000, 100, 142), cash('2026-07-15', 3000, 10, 63)],
        price: 100,
        // 3,000 - 10 - 63 = 2,927
        expected: { shares: 1000, avgCost: 100.142, costBasis: 100142, realized: 0, unrealized: -142, dividends: 2927 },
    },
    {
        name: '賣光後才收到現金股利',
        trades: [buy('2026-01-05', 100, 10), sell('2026-06-20', 100, 11), cash('2026-07-15', 50)],
        expected: { shares: 0, avgCost: null, costBasis: 0, realized: 100, unrealized: null, dividends: 50 },
    },
    {
        name: '股票股利：股數增加，總成本不變',
        trades: [buy('2026-01-05', 1000, 105), stockDividend('2026-08-20', 50)],
        price: 102,
        // 105,000 / 1,050 = 100；1,050 x 102 - 105,000 = 2,100
        expected: { shares: 1050, avgCost: 100, costBasis: 105000, realized: 0, unrealized: 2100 },
    },
    {
        name: '零股：小數金額不失真',
        trades: [buy('2026-01-05', 7, 12.35, 1), sell('2026-01-06', 3, 13.1, 1)],
        price: 12.35,
        // 86.45 + 1 = 87.45；/ 7 = 12.492857142857142857…
        // 39.3 - 1 - 87.45 x 3/7 (37.478571…) = 0.821428… → 0.82
        // 剩 4 股成本 49.971428… → 49.97；49.4 - 49.971428… = -0.571428… → -0.57
        expected: { shares: 4, avgCost: 12.492857142857142, costBasis: 49.97, realized: 0.82, unrealized: -0.57 },
    },
    {
        name: '同一天多筆：照輸入順序計算',
        trades: [buy('2026-01-05', 100, 10), sell('2026-01-06', 100, 12), buy('2026-01-06', 100, 11), sell('2026-01-06', 50, 13)],
        price: 13,
        // 1,200 - 1,000 = 200；650 - 550 = 100；剩 50 股 @11；650 - 550 = 100
        expected: { shares: 50, avgCost: 11, costBasis: 550, realized: 300, unrealized: 100 },
    },
    {
        name: '補登較早的交易：依日期重算之後的賣出',
        trades: [buy('2026-03-01', 100, 20), sell('2026-04-01', 100, 30), buy('2026-02-01', 100, 10)],
        price: 15,
        // 均價 (1,000 + 2,000) / 200 = 15；3,000 - 1,500 = 1,500
        expected: { shares: 100, avgCost: 15, costBasis: 1500, realized: 1500, unrealized: 0 },
    },
    {
        name: '期初持股後加碼',
        trades: [opening('2026-01-05', 2000, 950), buy('2026-02-05', 1000, 980, 1396)],
        price: 1000,
        // 1,900,000 + 980,000 + 1,396 = 2,881,396；/ 3,000 = 960.4653333333333
        expected: { shares: 3000, avgCost: 960.4653333333333, costBasis: 2881396, realized: 0, unrealized: 118604 },
    },
    {
        name: '手續費為 0',
        trades: [buy('2026-01-05', 100, 50), sell('2026-01-06', 40, 55)],
        price: 50,
        // 2,200 - 2,000 = 200
        expected: { shares: 60, avgCost: 50, costBasis: 3000, realized: 200, unrealized: 0 },
    },
    {
        name: '浮點誤差：0.1 + 0.2 = 0.3',
        trades: [buy('2026-01-05', 1, 0.1), buy('2026-01-06', 1, 0.2)],
        price: 0.15,
        expected: { shares: 2, avgCost: 0.15, costBasis: 0.3, realized: 0, unrealized: 0 },
    },
    {
        name: '除不盡的均價分三次賣完，成本剛好扣完',
        trades: [buy('2026-01-05', 3, 33, 1), sell('2026-01-06', 1, 40), sell('2026-01-07', 1, 40), sell('2026-01-08', 1, 40)],
        // 120 - 100 = 20
        expected: { shares: 0, avgCost: null, costBasis: 0, realized: 20, unrealized: null },
    },
    {
        name: '沒有報價：不算未實現損益',
        trades: [buy('2026-01-05', 100, 50)],
        price: 0,
        expected: { shares: 100, avgCost: 50, costBasis: 5000, realized: 0, unrealized: null },
    },
    { name: '沒有交易', trades: [], price: 10, expected: { shares: 0, avgCost: null, costBasis: 0, realized: 0, unrealized: null } },
];

describe('calculateLedger', () => {
    it.each(CASES)('$name', ({ trades, price, expected }) => {
        const result = calculateLedger(trades, price);
        expect({
            shares: result.shares,
            avgCost: result.avgCost,
            costBasis: result.costBasis,
            realized: result.realizedProfit,
            unrealized: result.unrealizedProfit,
            dividends: result.cashDividends,
        }).toEqual({ dividends: 0, ...expected });
        // Input order must not matter, only date and entry order.
        expect(calculateLedger([...trades].reverse(), price)).toEqual(result);
    });

    describe('修改和刪除中間的交易', () => {
        const first = buy('2026-01-05', 100, 10);
        const middle = buy('2026-02-05', 100, 20);
        const last = sell('2026-03-05', 100, 30);
        it.each([
            // 均價 15，3,000 - 1,500 = 1,500
            ['原本', [first, middle, last], { shares: 100, avgCost: 15, realizedProfit: 1500 }],
            // 中間改成 @40：均價 25，3,000 - 2,500 = 500
            ['修改單價', [first, { ...middle, price: 40 }, last], { shares: 100, avgCost: 25, realizedProfit: 500 }],
            // 中間改到賣出之後：賣出時均價 10，3,000 - 1,000 = 2,000；剩 100 股 @20
            ['修改日期', [first, { ...middle, tradeDate: '2026-04-05' }, last], { shares: 100, avgCost: 20, realizedProfit: 2000 }],
            // 刪掉中間：均價 10，賣光
            ['刪除', [first, last], { shares: 0, avgCost: null, realizedProfit: 2000 }],
        ])('%s', (_name, trades, expected) => {
            expect(calculateLedger(trades)).toMatchObject(expected);
        });
    });

    it.each([
        ['超過持股', [buy('2026-01-05', 100, 10), sell('2026-01-06', 101, 12)], '2026-01-06 賣出 101 股，超過當時持有的 100 股'],
        ['買進日期在賣出之後', [sell('2026-01-06', 10, 12), buy('2026-01-07', 100, 10)], '2026-01-06 賣出 10 股，超過當時持有的 0 股'],
        ['持股超過系統上限', [buy('2026-01-05', 2_147_483_647, 1), stockDividend('2026-01-06', 1)], '2026-01-06 的持股超過系統上限'],
        ['不認得的類型', [{ ...buy('2026-01-05', 1, 1), type: 'GIFT' }], '不支援的交易類型：GIFT'],
    ])('拒絕：%s', (_name, trades, message) => {
        expect(() => calculateLedger(trades)).toThrow(new LedgerError(message));
    });

    it('每筆交易附當時的已實現損益、股數和均價', () => {
        const trades = [buy('2026-01-05', 100, 10), sell('2026-01-06', 40, 12), sell('2026-01-07', 60, 9)];
        expect(calculateLedger(trades).steps).toEqual([
            { id: trades[0].id, realizedProfit: null, sharesAfter: 100, avgCostAfter: 10 },
            { id: trades[1].id, realizedProfit: 80, sharesAfter: 60, avgCostAfter: 10 },
            { id: trades[2].id, realizedProfit: -60, sharesAfter: 0, avgCostAfter: null },
        ]);
    });

    it.each([950, 533.3333333333334, 0.30000000000000004, 105.149, 12.492857142857143, 1e-7, 123456.789, 1 / 3])(
        '期初持股還原出完全相同的均價 %p',
        (price) => {
            for (const shares of [1, 3, 7, 999, 5000, 2_147_483_647]) {
                expect(derivedHoldings(calculateLedger([opening('2026-01-05', shares, price)])))
                    .toEqual({ entryPrice: price, quantity: shares });
            }
        },
    );

    it('賣光後持股欄位是空值', () => {
        expect(derivedHoldings(calculateLedger([buy('2026-01-05', 1, 1), sell('2026-01-05', 1, 1)])))
            .toEqual({ entryPrice: null, quantity: null });
    });

    it('跨股票加總不累積浮點誤差', () => {
        expect(sumMoney([0.1, 0.2, -0.3])).toBe(0);
        expect(sumMoney([7160.5, -10540, 0.82])).toBe(-3378.68);
    });
});

describe('defaultFeeAndTax', () => {
    it.each<[string, TradeType, string, string, number, number | null, { fee: number; tax: number }]>([
        // 100,000 x 0.1425% = 142.5 → 142
        ['整股買進', 'BUY', '2330', '2026-01-05', 1000, 100, { fee: 142, tax: 0 }],
        // 60,000 x 0.1425% = 85.5 → 85；x 0.3% = 180
        ['賣出一般股票', 'SELL', '2330', '2026-01-05', 500, 120, { fee: 85, tax: 180 }],
        // 40,000 x 0.1425% = 57；x 0.1% = 40
        ['賣出 ETF', 'SELL', '0050', '2026-01-05', 1000, 40, { fee: 57, tax: 40 }],
        ['賣出債券 ETF（停徵期間）', 'SELL', '00679B', '2026-12-31', 1000, 40, { fee: 57, tax: 0 }],
        ['賣出債券 ETF（延長停徵後）', 'SELL', '00679B', '2027-01-04', 1000, 40, { fee: 57, tax: 0 }],
        ['整股最低 20 元', 'BUY', '2330', '2026-01-05', 1000, 10, { fee: 20, tax: 0 }],
        ['零股最低 1 元', 'BUY', '2330', '2026-01-05', 5, 100, { fee: 1, tax: 0 }],
        ['期初持股不帶費用', 'OPENING', '2330', '2026-01-05', 1000, 100, { fee: 0, tax: 0 }],
        ['還沒填單價', 'BUY', '2330', '2026-01-05', 1000, null, { fee: 0, tax: 0 }],
        ['還沒填股數', 'SELL', '2330', '2026-01-05', NaN, 100, { fee: 0, tax: 0 }],
    ])('%s', (_name, type, stockId, tradeDate, shares, price, expected) => {
        expect(defaultFeeAndTax({ type, stockId, tradeDate, shares, price })).toEqual(expected);
    });

    // 證券交易稅條例第 2 條、第 2 條之 1。賣出 1,000 股 @40 = 40,000：0.1% = 40、0.3% = 120
    it.each<[string, string, string, number]>([
        ['被動式債券 ETF：開始停徵前', '00679B', '2016-12-31', 40],
        ['被動式債券 ETF：開始停徵', '00679B', '2017-01-01', 0],
        ['被動式債券 ETF：原本的期限', '00679B', '2026-12-31', 0],
        ['被動式債券 ETF：延長後第一天', '00679B', '2027-01-01', 0],
        ['被動式債券 ETF：延長後最後一天', '00679B', '2036-12-31', 0],
        ['被動式債券 ETF：停徵期滿', '00679B', '2037-01-01', 40],
        ['外幣計價債券 ETF：開始停徵前', '00687C', '2016-12-31', 40],
        ['外幣計價債券 ETF：停徵期間', '00687C', '2026-12-31', 0],
        ['外幣計價債券 ETF：延長後第一天', '00687C', '2027-01-01', 0],
        ['外幣計價債券 ETF：延長後最後一天', '00687C', '2036-12-31', 0],
        ['外幣計價債券 ETF：停徵期滿', '00687C', '2037-01-01', 40],
        ['主動式債券 ETF：納入前', '00980D', '2026-12-31', 40],
        ['主動式債券 ETF：納入第一天', '00980D', '2027-01-01', 0],
        ['主動式債券 ETF：最後一天', '00980D', '2036-12-31', 0],
        ['主動式債券 ETF：停徵期滿', '00980D', '2037-01-01', 40],
        // 代號相近但不適用停徵，2027 年前後稅率不變
        ...['2026-12-31', '2027-01-01'].flatMap((date): [string, string, string, number][] => [
            ['股票型 ETF', '0050', date, 40],
            ['主動式股票 ETF', '00980A', date, 40],
            ['槓桿型債券 ETF', '00680L', date, 40],
            ['反向型債券 ETF', '00681R', date, 40],
            ['外幣計價股票 ETF', '00636K', date, 40],
            ['外幣計價槓桿型 ETF', '00633M', date, 40],
            ['外幣計價反向型 ETF', '00634S', date, 40],
            ['ETN', '020000', date, 40],
            ['債券 ETN', '02001B', date, 40],
            ['TDR', '9105', date, 40],
            ['一般股票', '2330', date, 120],
        ]),
    ])('賣出稅 %s %s %s → %d', (_name, stockId, tradeDate, tax) => {
        expect(defaultFeeAndTax({ type: 'SELL', stockId, tradeDate, shares: 1000, price: 40 }).tax).toBe(tax);
    });

    it('依交易日期判斷，不看今天的日期', () => {
        const sellTax = (tradeDate: string) =>
            defaultFeeAndTax({ type: 'SELL', stockId: '00980D', tradeDate, shares: 1000, price: 40 }).tax;
        jest.useFakeTimers();
        try {
            for (const today of ['2026-06-01', '2030-06-01', '2040-06-01']) {
                jest.setSystemTime(new Date(`${today}T04:00:00Z`));
                expect([sellTax('2026-12-31'), sellTax('2027-01-01'), sellTax('2037-01-01')]).toEqual([40, 0, 40]);
            }
        } finally {
            jest.useRealTimers();
        }
    });

    it('已存的稅額照原樣計算，不會換成新的預設值', () => {
        const saved = (tax: number) => calculateLedger([
            buy('2026-01-05', 1000, 38, 54), sell('2026-12-31', 500, 40, 28, 0), sell('2027-01-04', 500, 40, 28, tax),
        ]);
        // 成本 38,054，每半 19,027；20,000 - 28 - 19,027 = 945；第二筆再扣已存的稅
        expect(saved(20).steps.map(step => step.realizedProfit)).toEqual([null, 945, 925]);
        expect(saved(20).realizedProfit).toBe(1870);
        expect(saved(0).realizedProfit).toBe(1890);
    });
});

describe('parseTrade', () => {
    const TODAY = '2026-12-26';
    const valid = { type: 'BUY', tradeDate: TODAY, shares: 100, price: 10.5, fee: 20, note: '  加碼 ' };

    it('接受今天的交易並整理欄位', () => {
        expect(parseTrade(valid, TODAY)).toEqual({
            trade: { type: 'BUY', tradeDate: TODAY, shares: 100, price: 10.5, amount: null, fee: 20, tax: 0, note: '加碼' },
        });
        expect(parseTrade({ type: 'CASH_DIVIDEND', tradeDate: '2026-07-15', amount: 300 }, TODAY)).toEqual({
            trade: { type: 'CASH_DIVIDEND', tradeDate: '2026-07-15', shares: 0, price: null, amount: 300, fee: 0, tax: 0, note: null },
        });
    });

    it.each<[string, unknown, string]>([
        ['不是物件', 'BUY', '交易內容格式錯誤'],
        ['空值', null, '交易內容格式錯誤'],
        ['類型錯誤', { ...valid, type: 'SHORT' }, '交易類型不正確'],
        ['負的股數', { ...valid, shares: -1 }, '股數不可為負數'],
        ['股數 0', { ...valid, shares: 0 }, '股數必須是大於 0 的整數'],
        ['小數股數', { ...valid, shares: 1.5 }, '股數必須是大於 0 的整數'],
        ['文字股數', { ...valid, shares: '100' }, '股數必須是數字'],
        ['股數超過上限', { ...valid, shares: 2_147_483_648 }, '股數過大'],
        ['負的單價', { ...valid, price: -0.01 }, '單價不可為負數'],
        ['NaN 單價', { ...valid, price: NaN }, '單價必須是數字'],
        ['無限大單價', { ...valid, price: Infinity }, '單價必須是數字'],
        ['沒有單價', { ...valid, price: undefined }, '請輸入單價'],
        ['單價 0', { ...valid, price: 0 }, '單價必須大於 0'],
        ['負的手續費', { ...valid, fee: -1 }, '手續費不可為負數'],
        ['文字交易稅', { ...valid, type: 'SELL', tax: 'abc' }, '交易稅必須是數字'],
        ['買進帶交易稅', { ...valid, tax: 3 }, '買進不需要交易稅'],
        ['股票股利帶單價', { ...valid, type: 'STOCK_DIVIDEND', fee: 0 }, '股票股利不需要單價'],
        ['現金股利沒有金額', { type: 'CASH_DIVIDEND', tradeDate: TODAY }, '金額必須大於 0'],
        ['股利不夠付費用', { type: 'CASH_DIVIDEND', tradeDate: TODAY, amount: 10, fee: 9, tax: 2 }, '手續費和稅不可超過股利金額'],
        ['未來日期', { ...valid, tradeDate: '2026-12-27' }, '日期不可晚於今天'],
        ['不存在的日期', { ...valid, tradeDate: '2026-02-30' }, '日期必須是有效的 YYYY-MM-DD'],
        ['年份打錯', { ...valid, tradeDate: '0026-02-03' }, '日期必須是有效的 YYYY-MM-DD'],
        ['日期格式', { ...valid, tradeDate: '2026/01/05' }, '日期必須是有效的 YYYY-MM-DD'],
        ['備註不是文字', { ...valid, note: 5 }, '備註必須是文字'],
        ['備註太長', { ...valid, note: 'x'.repeat(501) }, '備註最多 500 字'],
    ])('拒絕：%s', (_name, input, error) => {
        expect(parseTrade(input, TODAY)).toEqual({ error });
    });

    it('「今天」用台北日期', () => {
        expect(toTaipeiDate(new Date('2026-12-25T16:30:00Z'))).toBe('2026-12-26');
        expect(toTaipeiDate(new Date('2026-12-25T15:59:00Z'))).toBe('2026-12-25');
    });
});

describe('tradesToCsv', () => {
    it('逐筆列出交易和計算結果，並處理逗號、引號和公式開頭的備註', () => {
        const csv = tradesToCsv([{
            stockId: '2330',
            name: '台積電',
            trades: [
                sell('2026-03-05', 50, 12, 1, 2),
                { ...buy('2026-01-05', 100, 10), note: '首次,"試單"' },
                { ...cash('2026-07-15', 30), note: '=1+1' },
            ],
        }]);
        expect(csv.startsWith('\uFEFF')).toBe(true);
        expect(csv.slice(1).trimEnd().split('\r\n')).toEqual([
            '日期,代號,股名,類型,股數,單價,金額,手續費,交易稅,備註,已實現損益,交易後股數,交易後均價',
            '2026-01-05,2330,台積電,買進,100,10,,0,0,"首次,""試單""",,100,10',
            // 600 - 3 - 500 = 97
            '2026-03-05,2330,台積電,賣出,50,12,,1,2,,97,50,10',
            "2026-07-15,2330,台積電,現金股利,,,30,0,0,'=1+1,,50,10",
        ]);
    });

    it('加總有誤時仍匯出原始交易', () => {
        const csv = tradesToCsv([{ stockId: '2330', name: '台積電', trades: [sell('2026-03-05', 50, 12)] }]);
        expect(csv).toContain('2026-03-05,2330,台積電,賣出,50,12,,0,0,,,,\r\n');
    });
});
