/**
 * Trade ledger maths for watchlist holdings. Pure: no database, no clock, safe in the browser.
 *
 * Moving average cost:
 * - OPENING / BUY add shares x price to the cost; a BUY also adds its fee.
 * - SELL removes cost in proportion to the shares sold;
 *   realized = shares x price - fee - tax - removed cost.
 * - STOCK_DIVIDEND adds shares at zero cost, so the average falls.
 * - CASH_DIVIDEND leaves the cost alone and counts amount - fee - tax as dividend income.
 *
 * Amounts are BigInt in units of 1e-20, converted from the number's own decimal text,
 * so 0.1 + 0.2 is 0.3 and a converted opening position keeps its exact average price.
 */
import { TW_STOCK_COSTS } from '@/lib/backtest/TradingCostModel';

export const TRADE_TYPES = ['OPENING', 'BUY', 'SELL', 'CASH_DIVIDEND', 'STOCK_DIVIDEND'] as const;
export type TradeType = (typeof TRADE_TYPES)[number];

export const TRADE_TYPE_LABEL: Record<TradeType, string> = {
    OPENING: '期初持股',
    BUY: '買進',
    SELL: '賣出',
    CASH_DIVIDEND: '現金股利',
    STOCK_DIVIDEND: '股票股利',
};

export interface TradeFields {
    type: TradeType;
    /** YYYY-MM-DD */
    tradeDate: string;
    shares: number;
    price: number | null;
    amount: number | null;
    fee: number;
    tax: number;
    note: string | null;
}

export interface LedgerTrade extends Omit<TradeFields, 'type' | 'note'> {
    /** Entry order; decides the order of same-day trades. */
    id: number;
    type: string;
    note?: string | null;
}

export interface LedgerStep {
    id: number;
    /** Only for SELL. */
    realizedProfit: number | null;
    sharesAfter: number;
    avgCostAfter: number | null;
}

export interface LedgerResult {
    shares: number;
    /** null when nothing is held. */
    avgCost: number | null;
    costBasis: number;
    realizedProfit: number;
    cashDividends: number;
    stockDividendShares: number;
    /** null when nothing is held or there is no price. */
    unrealizedProfit: number | null;
    steps: LedgerStep[];
}

/** The trades cannot be replayed, e.g. a sell larger than the position on that day. */
export class LedgerError extends Error {}

/** Watchlist.quantity is a 32-bit Int. */
export const MAX_SHARES = 2_147_483_647;
const MAX_MONEY = 1e12;
const EARLIEST_DATE = '1962-01-01';

const ZERO = BigInt(0);
const DIGITS = 20;
const SCALE = BigInt(10) ** BigInt(DIGITS);
const CENT = SCALE / BigInt(100);

function toUnits(value: number): bigint {
    const [mantissa, exponent = '0'] = String(value).toLowerCase().split('e');
    const negative = mantissa.startsWith('-');
    const [whole, fraction = ''] = mantissa.replace('-', '').split('.');
    const shift = DIGITS - fraction.length + Number(exponent);
    const digits = BigInt(whole + fraction);
    const units = shift >= 0 ? digits * BigInt(10) ** BigInt(shift) : digits / BigInt(10) ** BigInt(-shift);
    return negative ? -units : units;
}

function toNumber(units: bigint): number {
    const abs = units < ZERO ? -units : units;
    const text = `${abs / SCALE}.${String(abs % SCALE).padStart(DIGITS, '0')}`;
    return units < ZERO ? -Number(text) : Number(text);
}

/** Round to 0.01, halves away from zero. */
function toMoney(units: bigint): number {
    const abs = units < ZERO ? -units : units;
    const rounded = ((abs + CENT / BigInt(2)) / CENT) * CENT;
    return rounded === ZERO ? 0 : toNumber(units < ZERO ? -rounded : rounded);
}

/** Exact sum of already rounded amounts, for totals across stocks. */
export function sumMoney(values: number[]): number {
    return toMoney(values.reduce((sum, value) => sum + toUnits(value), ZERO));
}

export function sortTrades<T extends { id: number; tradeDate: string }>(trades: T[]): T[] {
    return [...trades].sort((a, b) =>
        a.tradeDate === b.tradeDate ? a.id - b.id : a.tradeDate < b.tradeDate ? -1 : 1);
}

/** Replay trades in date order (same day: entry order). Throws LedgerError when they do not add up. */
export function calculateLedger(trades: LedgerTrade[], currentPrice?: number | null): LedgerResult {
    let shares = 0;
    let cost = ZERO;
    let realized = ZERO;
    let cashDividends = ZERO;
    let stockDividendShares = 0;
    const steps: LedgerStep[] = [];
    const average = () => (shares > 0 ? toNumber(cost / BigInt(shares)) : null);

    for (const trade of sortTrades(trades)) {
        const gross = BigInt(trade.shares) * toUnits(trade.price ?? 0);
        const costs = toUnits(trade.fee) + toUnits(trade.tax);
        let stepRealized: number | null = null;

        switch (trade.type) {
            case 'OPENING':
            case 'BUY':
                shares += trade.shares;
                cost += gross + costs;
                break;
            case 'SELL': {
                if (trade.shares > shares) {
                    throw new LedgerError(
                        `${trade.tradeDate} 賣出 ${trade.shares.toLocaleString('en-US')} 股，超過當時持有的 ${shares.toLocaleString('en-US')} 股`);
                }
                const removed = trade.shares === shares ? cost : (cost * BigInt(trade.shares)) / BigInt(shares);
                const profit = gross - costs - removed;
                shares -= trade.shares;
                cost -= removed;
                realized += profit;
                stepRealized = toMoney(profit);
                break;
            }
            case 'STOCK_DIVIDEND':
                shares += trade.shares;
                stockDividendShares += trade.shares;
                break;
            case 'CASH_DIVIDEND':
                cashDividends += toUnits(trade.amount ?? 0) - costs;
                break;
            default:
                throw new LedgerError(`不支援的交易類型：${trade.type}`);
        }

        if (shares > MAX_SHARES) throw new LedgerError(`${trade.tradeDate} 的持股超過系統上限`);
        steps.push({ id: trade.id, realizedProfit: stepRealized, sharesAfter: shares, avgCostAfter: average() });
    }

    return {
        shares,
        avgCost: average(),
        costBasis: toMoney(cost),
        realizedProfit: toMoney(realized),
        cashDividends: toMoney(cashDividends),
        stockDividendShares,
        unrealizedProfit: shares > 0 && currentPrice != null && currentPrice > 0
            ? toMoney(BigInt(shares) * toUnits(currentPrice) - cost)
            : null,
        steps,
    };
}

/** What Watchlist.entryPrice / quantity must hold for these trades. */
export function derivedHoldings(result: Pick<LedgerResult, 'shares' | 'avgCost'>) {
    return result.shares > 0
        ? { entryPrice: result.avgCost, quantity: result.shares }
        : { entryPrice: null, quantity: null };
}

// ─── Default fee and tax ────────────────────────────────────────

const floorDollar = (units: bigint) => Number(units / SCALE);

/**
 * Bond ETFs whose sales are exempt from the securities transaction tax, by trade date (both ends included).
 * Leveraged (L) and inverse (R) bond ETFs are not exempt and match no rule here.
 *
 * Periods, checked 2026-12-26:
 * - Bill sent to the Legislative Yuan, Executive Yuan, 2026-10-01: https://www.ey.gov.tw/File/DB3891DF2359C41F?A=C
 * - Passed on 2026-12-22 with the same dates: https://www.cna.com.tw/news/afe/202612220034.aspx
 * - Text in force until the amendment is promulgated (exempt to 2026-12-31):
 *   https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=G0340078
 * Codes: TWSE, sixth character B = bond, C = foreign currency units of a bond ETF, D = active bond:
 * https://www.twse.com.tw/downloads/zh/ETF/ETFcode.pdf (2025-05-05)
 * The article exempts the units of listed bond ETFs and sets no condition on the trading currency, so C follows B.
 */
const BOND_ETF_TAX_EXEMPTIONS = [
    { name: '被動式債券 ETF（C 為外幣計價）', code: /^00\w*[BC]$/i, from: '2017-01-01', to: '2036-12-31', source: '證券交易稅條例第 2 條之 1' },
    { name: '主動式債券 ETF', code: /^00\w*D$/i, from: '2027-01-01', to: '2036-12-31', source: '證券交易稅條例第 2 條之 1' },
];

/** ETF (00), ETN (02) and TDR (91) pay 0.1%, other stocks 0.3%. */
function sellTaxRate(stockId: string, tradeDate: string): number {
    const exempt = BOND_ETF_TAX_EXEMPTIONS.some(({ code, from, to }) =>
        code.test(stockId) && tradeDate >= from && tradeDate <= to);
    if (exempt) return 0;
    return /^(00|02|91)/.test(stockId) ? 0.001 : TW_STOCK_COSTS.sellTax;
}

/**
 * Suggested fee and tax before any broker discount, rounded down to the dollar.
 * Minimum fee: 20 for 1,000 shares or more, 1 for odd lots. The user can overwrite both.
 */
export function defaultFeeAndTax(
    input: { type: TradeType; stockId: string; tradeDate: string; shares: number; price: number | null },
): { fee: number; tax: number } {
    const { type, stockId, tradeDate, shares, price } = input;
    if ((type !== 'BUY' && type !== 'SELL') || !Number.isInteger(shares) || shares <= 0 || !price || price <= 0) {
        return { fee: 0, tax: 0 };
    }
    const gross = BigInt(shares) * toUnits(price);
    const portion = (rate: number) => floorDollar((gross * toUnits(rate)) / SCALE);
    return {
        fee: Math.max(portion(type === 'BUY' ? TW_STOCK_COSTS.buyCommission : TW_STOCK_COSTS.sellCommission), shares >= 1000 ? 20 : 1),
        tax: type === 'SELL' ? portion(sellTaxRate(stockId, tradeDate)) : 0,
    };
}

// ─── Input validation ───────────────────────────────────────────

const taipeiDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** Calendar date in Taipei as YYYY-MM-DD. */
export function toTaipeiDate(date: Date): string {
    return taipeiDate.format(date);
}

export function isCalendarDate(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Validate an untrusted trade. Returns the clean fields, or the message to show. */
export function parseTrade(input: unknown, today: string): { trade: TradeFields } | { error: string } {
    if (!input || typeof input !== 'object') return { error: '交易內容格式錯誤' };
    const raw = input as Record<string, unknown>;

    const type = raw.type as TradeType;
    if (!TRADE_TYPES.includes(type)) return { error: '交易類型不正確' };

    const tradeDate = raw.tradeDate;
    if (typeof tradeDate !== 'string' || !isCalendarDate(tradeDate) || tradeDate < EARLIEST_DATE) {
        return { error: '日期必須是有效的 YYYY-MM-DD' };
    }
    if (tradeDate > today) return { error: '日期不可晚於今天' };

    const isCash = type === 'CASH_DIVIDEND';
    const hasPrice = type === 'OPENING' || type === 'BUY' || type === 'SELL';
    const allowed = {
        shares: !isCash,
        price: hasPrice,
        amount: isCash,
        fee: type === 'BUY' || type === 'SELL' || isCash,
        tax: type === 'SELL' || isCash,
    };
    const label = { shares: '股數', price: '單價', amount: '金額', fee: '手續費', tax: '交易稅' };

    const numbers = { shares: 0, price: 0, amount: 0, fee: 0, tax: 0 };
    for (const key of Object.keys(numbers) as (keyof typeof numbers)[]) {
        const value = raw[key] ?? 0;
        if (typeof value !== 'number' || !Number.isFinite(value)) return { error: `${label[key]}必須是數字` };
        if (value < 0) return { error: `${label[key]}不可為負數` };
        if (value > (key === 'shares' ? MAX_SHARES : MAX_MONEY)) return { error: `${label[key]}過大` };
        if (!allowed[key] && value !== 0) return { error: `${TRADE_TYPE_LABEL[type]}不需要${label[key]}` };
        numbers[key] = value;
    }

    if (!isCash && (!Number.isInteger(numbers.shares) || numbers.shares === 0)) return { error: '股數必須是大於 0 的整數' };
    if (hasPrice && raw.price == null) return { error: '請輸入單價' };
    if ((type === 'BUY' || type === 'SELL') && numbers.price === 0) return { error: '單價必須大於 0' };
    if (isCash && numbers.amount === 0) return { error: '金額必須大於 0' };
    if (isCash && toUnits(numbers.fee) + toUnits(numbers.tax) > toUnits(numbers.amount)) {
        return { error: '手續費和稅不可超過股利金額' };
    }

    if (raw.note != null && typeof raw.note !== 'string') return { error: '備註必須是文字' };
    const note = raw.note?.trim() || null;
    if (note && note.length > 500) return { error: '備註最多 500 字' };

    return {
        trade: {
            type,
            tradeDate,
            shares: numbers.shares,
            price: hasPrice ? numbers.price : null,
            amount: isCash ? numbers.amount : null,
            fee: numbers.fee,
            tax: numbers.tax,
            note,
        },
    };
}

// ─── CSV ────────────────────────────────────────────────────────

const CSV_HEADER = ['日期', '代號', '股名', '類型', '股數', '單價', '金額', '手續費', '交易稅', '備註', '已實現損益', '交易後股數', '交易後均價'];

function csvCell(value: string | number | null): string {
    if (value == null) return '';
    if (typeof value === 'number') return String(value);
    // A leading = + - @ would run as a formula in Excel.
    const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** One row per trade, each stock in ledger order. Starts with a BOM so Excel reads it as UTF-8. */
export function tradesToCsv(stocks: { stockId: string; name: string; trades: LedgerTrade[] }[]): string {
    const lines = [CSV_HEADER.join(',')];
    for (const { stockId, name, trades } of stocks) {
        let steps: LedgerStep[] = [];
        try {
            steps = calculateLedger(trades).steps;
        } catch (error) {
            // Still export the recorded trades when they no longer add up.
            if (!(error instanceof LedgerError)) throw error;
        }
        sortTrades(trades).forEach((trade, index) => {
            const step = steps[index];
            lines.push([
                trade.tradeDate, stockId, name, TRADE_TYPE_LABEL[trade.type as TradeType] ?? trade.type,
                trade.type === 'CASH_DIVIDEND' ? null : trade.shares, trade.price, trade.amount, trade.fee, trade.tax, trade.note ?? null,
                step?.realizedProfit ?? null, step?.sharesAfter ?? null, step?.avgCostAfter ?? null,
            ].map(csvCell).join(','));
        });
    }
    return `\uFEFF${lines.join('\r\n')}\r\n`;
}
