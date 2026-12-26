/**
 * Profit, return and per-stock contribution of the holdings over a period. Pure: no database, no clock.
 *
 * Profit = end value - begin value - net invested, where net invested is
 *   buys (with fee) + holdings transferred in - sells (after fee and tax) - cash dividends (after fee and tax).
 * It is computed per stock and summed, so the contributions always add up to the total.
 *
 * Return is time-weighted: the period is split at every trade, each part's growth is
 * value just before the trade / value just after the previous one, and the parts are multiplied.
 * At a trade the traded stock counts at its trade price and the other stocks at that day's close.
 * - Adding money only changes the base of the next part, so it cannot raise the return; fees lower it.
 * - Modified Dietz was rejected because it divides by day-weighted capital. Selling everything on
 *   Monday leaves 1/7 of the capital in that average and shows a 1% gain as 7%.
 * - It needs prices on trade days only, so one missing close elsewhere does not matter.
 *
 * A missing close falls back to the latest earlier one, which is reported with its date.
 * More than MAX_MISSED_DAYS missed trading days, or no close at all in a period that had trading
 * days, makes the result "insufficient"; a price is never assumed to be 0 or unchanged.
 */
import { isTaiwanTradingDay } from '@/lib/market/twTradingCalendar';
import { calculateLedger, LedgerError, sortTrades, sumMoney, type LedgerTrade } from './tradeLedger';

export const MAX_MISSED_DAYS = 2;
/** How far before the period callers must load prices; older ones are unusable anyway. */
export const PRICE_LOOKBACK_DAYS = 45;
const TOP_COUNT = 3;

export interface DatedPrice {
    /** YYYY-MM-DD */
    date: string;
    price: number;
}

export interface PeriodStock {
    stockId: string;
    name: string;
    trades: LedgerTrade[];
    /** Closing prices, any order. */
    closes: DatedPrice[];
}

export interface PeriodInput {
    /** First day, inclusive. The begin value uses the last close before it. */
    start: string;
    /** Last day, inclusive. */
    end: string;
    /** Last day whose close should be known. Before `end` while the period is still running. */
    latestDay: string;
    stocks: PeriodStock[];
    /** Market index closes, any order. */
    benchmark: DatedPrice[];
}

export interface StockReview {
    stockId: string;
    name: string;
    beginShares: number;
    endShares: number;
    /** null when nothing was held or the price is missing. */
    beginPrice: DatedPrice | null;
    endPrice: DatedPrice | null;
    /** The amounts are null when `problem` is set. */
    beginValue: number | null;
    endValue: number | null;
    netInvested: number | null;
    /** The stock's contribution to the total profit. */
    profit: number | null;
    realizedProfit: number | null;
    cashDividends: number | null;
    unrealizedChange: number | null;
    /** Why this stock cannot be computed. */
    problem: string | null;
}

export interface ReviewTrade {
    id: number;
    stockId: string;
    name: string;
    tradeDate: string;
    type: string;
    shares: number;
    price: number | null;
    /** Cash paid (negative) or received (positive), after fee and tax. null for trades without cash. */
    cash: number | null;
    realizedProfit: number | null;
}

export type ReviewStatus =
    | 'ok'
    /** A needed price is missing; the totals are null. */
    | 'insufficient'
    /** Nothing held and nothing traded. */
    | 'empty'
    /** The period has no closing prices yet. */
    | 'pending';

export interface PeriodTotals {
    beginValue: number;
    endValue: number;
    bought: number;
    sold: number;
    transferredIn: number;
    netInvested: number;
    profit: number;
    realizedProfit: number;
    cashDividends: number;
    unrealizedChange: number;
}

export interface PeriodReview {
    start: string;
    end: string;
    /** The day the end value refers to. */
    asOf: string;
    status: ReviewStatus;
    headline: string;
    totals: PeriodTotals | null;
    /** Time-weighted, in percent with two decimals. */
    returnPct: number | null;
    benchmark: { returnPct: number; from: DatedPrice; to: DatedPrice } | null;
    /** returnPct - benchmark.returnPct, in percentage points. */
    excessPct: number | null;
    /** Largest contribution first; stocks that cannot be computed last. */
    stocks: StockReview[];
    top: StockReview[];
    bottom: StockReview[];
    trades: ReviewTrade[];
    /** Price fallbacks and limits the reader should know about. */
    notes: string[];
}

// ─── Dates ──────────────────────────────────────────────────────

export function addDays(date: string, days: number): string {
    return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Monday to Sunday of the week that contains the date. */
export function weekOf(date: string): { start: string; end: string } {
    const sinceMonday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
    const start = addDays(date, -sinceMonday);
    return { start, end: addDays(start, 6) };
}

export const isTradingDay = (date: string) => isTaiwanTradingDay(new Date(`${date}T12:00:00+08:00`));

/** Trading days after `from`, up to and including `to`. */
export function tradingDaysBetween(from: string, to: string): string[] {
    const days: string[] = [];
    for (let day = addDays(from, 1); day <= to; day = addDays(day, 1)) if (isTradingDay(day)) days.push(day);
    return days;
}

const shortDate = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;

// ─── Prices ─────────────────────────────────────────────────────

type PriceLookup =
    | { ok: true; quote: DatedPrice; /** Trading day whose close is missing, when an older one is used. */ missing: string | null }
    | { ok: false; reason: string };

/** Close on `day`, or the latest earlier one if it is recent enough. */
function closeOn(sorted: DatedPrice[], day: string, notBefore?: string): PriceLookup {
    const earliest = addDays(day, -PRICE_LOOKBACK_DAYS);
    const quote = sorted.findLast(q => q.date <= day);
    if (!quote || quote.date < earliest) return { ok: false, reason: `${shortDate(day)} 前 ${PRICE_LOOKBACK_DAYS} 天沒有收盤價` };

    const missed = tradingDaysBetween(quote.date, day);
    const noneInPeriod = notBefore !== undefined && quote.date < notBefore && missed.some(d => d >= notBefore);
    if (missed.length > MAX_MISSED_DAYS || noneInPeriod) {
        return { ok: false, reason: `最近一筆收盤價是 ${quote.date}，到 ${shortDate(day)} 缺 ${missed.length} 個交易日` };
    }
    return { ok: true, quote, missing: missed.at(-1) ?? null };
}

const usable = (prices: DatedPrice[]) =>
    prices.filter(q => q.price > 0).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

// ─── Review ─────────────────────────────────────────────────────

const round2 = (value: number) => Math.round((value + Math.sign(value) * 1e-9) * 100) / 100 || 0;
const label = (stock: { stockId: string; name: string }) => (stock.name ? `${stock.name}（${stock.stockId}）` : stock.stockId);
const fallbackNote = (stock: { stockId: string; name: string }, missing: string, used: DatedPrice) =>
    `${label(stock)}缺 ${missing} 收盤價，改用 ${used.date} 的 ${formatAmount(used.price)}。`;

/** Cash that a trade adds to (+) or takes from (-) the investor. */
function cashOf(trade: LedgerTrade): number | null {
    const costs = [-trade.fee, -trade.tax];
    switch (trade.type) {
        case 'BUY': return sumMoney([-trade.shares * trade.price!, ...costs]);
        case 'SELL': return sumMoney([trade.shares * trade.price!, ...costs]);
        case 'CASH_DIVIDEND': return sumMoney([trade.amount ?? 0, ...costs]);
        default: return null;
    }
}

interface Work {
    review: StockReview;
    closes: DatedPrice[];
    trades: LedgerTrade[];
    /** Market value of each OPENING trade on its own day, by trade id. */
    transfers: Map<number, number>;
    /** Realized profit of each SELL, by trade id. */
    realized: Map<number, number | null>;
}

function reviewStock(stock: PeriodStock, start: string, asOf: string, notes: string[]): Work | null {
    const trades = stock.trades.filter(t => t.tradeDate >= start && t.tradeDate <= asOf);
    const work: Work = {
        closes: usable(stock.closes),
        trades,
        transfers: new Map(),
        realized: new Map(),
        review: {
            stockId: stock.stockId, name: stock.name, beginShares: 0, endShares: 0, beginPrice: null, endPrice: null,
            beginValue: null, endValue: null, netInvested: null, profit: null,
            realizedProfit: null, cashDividends: null, unrealizedChange: null, problem: null,
        },
    };
    const { review, closes, transfers } = work;

    let before, after;
    try {
        before = calculateLedger(stock.trades.filter(t => t.tradeDate < start));
        after = calculateLedger(stock.trades.filter(t => t.tradeDate <= asOf));
    } catch (error) {
        if (!(error instanceof LedgerError)) throw error;
        review.problem = `交易記錄有誤：${error.message}`;
        return work;
    }
    if (before.shares === 0 && trades.length === 0) return null;
    review.beginShares = before.shares;
    review.endShares = after.shares;
    for (const step of after.steps) work.realized.set(step.id, step.realizedProfit);

    const price = (day: string, notBefore?: string): DatedPrice | null => {
        const found = closeOn(closes, day, notBefore);
        if (!found.ok) {
            review.problem ??= found.reason;
            return null;
        }
        if (found.missing) notes.push(fallbackNote(stock, found.missing, found.quote));
        return found.quote;
    };
    if (before.shares > 0) review.beginPrice = price(addDays(start, -1));
    if (after.shares > 0) review.endPrice = price(asOf, start);

    for (const trade of trades.filter(t => t.type === 'OPENING')) {
        // Shares that were already owned: they enter at market value, or the gains made
        // before they were recorded would count as this period's profit.
        const quote = price(trade.tradeDate);
        if (quote) transfers.set(trade.id, sumMoney([trade.shares * quote.price]));
        notes.push(`${label(stock)}的期初持股在 ${trade.tradeDate} 轉入，以當天市值計入投入，轉入前的漲跌不算。`);
    }
    if (review.problem) return work;

    const beginValue = sumMoney([before.shares * (review.beginPrice?.price ?? 0)]);
    const endValue = sumMoney([after.shares * (review.endPrice?.price ?? 0)]);
    const netInvested = sumMoney([...transfers.values(), ...trades.map(t => -(cashOf(t) ?? 0))]);
    const profit = sumMoney([endValue, -beginValue, -netInvested]);
    const realizedProfit = sumMoney([after.realizedProfit, -before.realizedProfit]);
    const cashDividends = sumMoney([after.cashDividends, -before.cashDividends]);
    Object.assign(review, {
        beginValue, endValue, netInvested, profit, realizedProfit, cashDividends,
        // Equals the change of (value - cost), with transferred shares entering at market value.
        unrealizedChange: sumMoney([profit, -realizedProfit, -cashDividends]),
    });
    return work;
}

interface TimeWeighted {
    returnPct: number | null;
    /** Some part of the period had nothing invested. */
    idle: boolean;
    problem: string | null;
}

/** Only for stocks without a problem. */
function timeWeightedReturn(works: Work[], endValue: number, notes: string[]): TimeWeighted {
    const shares = new Map(works.map(w => [w, w.review.beginShares]));
    const events = sortTrades(works.flatMap(work => work.trades.map(trade => ({ id: trade.id, tradeDate: trade.tradeDate, work, trade }))));

    let growth = 1;
    let base = works.reduce((sum, w) => sum + (w.review.beginValue ?? 0), 0);
    let invested = base > 0;
    let idle = base <= 0;
    let problem: string | null = null;

    for (const [i, { work, trade }] of events.entries()) {
        const valueNow = () => works.reduce((sum, w) => {
            const held = shares.get(w)!;
            if (held === 0) return sum;
            if (w === work && trade.price !== null && trade.type !== 'OPENING') return sum + held * trade.price;
            const close = closeOn(w.closes, trade.tradeDate);
            if (!close.ok) {
                problem ??= `${label(w.review)}${close.reason}`;
                return sum;
            }
            if (close.missing) notes.push(fallbackNote(w.review, close.missing, close.quote));
            return sum + held * close.quote.price;
        }, 0);
        const link = (value: number) => {
            if (base > 0) growth *= value / base;
        };
        const cash = cashOf(trade) ?? 0;

        if (trade.type === 'SELL') {
            shares.set(work, shares.get(work)! - trade.shares);
            const left = valueNow();
            link(left + cash);
            base = left;
        } else if (trade.type === 'CASH_DIVIDEND') {
            const value = valueNow();
            link(value + cash);
            base = value;
        } else if (trade.type === 'STOCK_DIVIDEND') {
            shares.set(work, shares.get(work)! + trade.shares);
        } else {
            const value = valueNow();
            link(value);
            base = value + (trade.type === 'OPENING' ? work.transfers.get(trade.id)! : -cash);
            shares.set(work, shares.get(work)! + trade.shares);
        }
        if (base > 0) invested = true;
        // Selling everything and buying again on the same day is a switch, not a gap.
        else if (events[i + 1]?.tradeDate !== trade.tradeDate) idle = true;
    }
    if (base > 0) growth *= endValue / base;
    if (problem || !invested) return { returnPct: null, idle, problem };
    return { returnPct: round2((growth - 1) * 100), idle, problem };
}

export function formatAmount(value: number): string {
    return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function formatSigned(value: number): string {
    return `${value > 0 ? '+' : ''}${formatAmount(value)}`;
}

export function formatPct(value: number): string {
    return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
}

function headlineOf(review: Omit<PeriodReview, 'headline'>, caveats: string[]): string {
    const running = review.status !== 'pending' && review.asOf < review.end && tradingDaysBetween(review.asOf, review.end).length > 0;
    const week = running ? `這週到 ${shortDate(review.asOf)} 為止` : '這週';
    if (review.status === 'pending') return '這週還沒有收盤資料。';
    if (review.status === 'empty') return `${week}沒有持股，也沒有交易。`;
    if (!review.totals) {
        const missing = review.stocks.filter(s => s.problem).map(label);
        return `資料不足，無法計算${week}的損益：${missing.slice(0, TOP_COUNT).join('、')}${missing.length > TOP_COUNT ? ` 等 ${missing.length} 檔` : ''}缺少需要的資料。`;
    }

    const { profit } = review.totals;
    const result = profit === 0 ? '損益持平' : `${profit > 0 ? '賺' : '賠'} ${formatAmount(Math.abs(profit))} 元`;
    if (review.returnPct === null) return `${week}${result}，沒有可用的報酬率。`;
    const own = `${week}${result}（${formatPct(review.returnPct)}）`;
    const versus = review.excessPct === null ? '大盤資料不足，無法比較'
        : review.excessPct === 0 ? '和大盤一樣'
        : `${review.excessPct > 0 ? '贏' : '輸'}大盤 ${Math.abs(review.excessPct).toFixed(2)} 個百分點`;
    return `${own}，${versus}${caveats.length > 0 ? `（${caveats.join('，')}）` : ''}。`;
}

export function reviewPeriod(input: PeriodInput): PeriodReview {
    const { start, end } = input;
    const asOf = input.latestDay < end ? input.latestDay : end;
    const notes: string[] = [];
    const base = {
        start, end, asOf, totals: null, returnPct: null, benchmark: null, excessPct: null,
        stocks: [], top: [], bottom: [], trades: [], notes,
    };
    const finish = (review: Omit<PeriodReview, 'headline'>, caveats: string[] = []): PeriodReview =>
        ({ ...review, notes: [...new Set(notes)], headline: headlineOf(review, caveats) });

    const later = input.stocks.flatMap(s => s.trades).filter(t => t.tradeDate > asOf && t.tradeDate <= end).length;
    if (later > 0) notes.push(`${asOf} 之後的 ${later} 筆交易，等當天收盤價進來後才會計入。`);
    const tradingDays = tradingDaysBetween(addDays(start, -1), end);
    if (asOf < start || (tradingDays.length > 0 && tradingDays[0] > asOf)) return finish({ ...base, status: 'pending' });
    if (tradingDays.length === 0) notes.push('這週沒有交易日。');

    const openedLater = input.stocks.filter(s => s.trades.some(t => t.type === 'OPENING' && t.tradeDate > end));
    if (openedLater.length > 0) notes.push(`${openedLater.map(label).join('、')}的期初持股在這週之後才登錄，這週沒有計入。`);

    const works = input.stocks.map(s => reviewStock(s, start, asOf, notes)).filter(w => w !== null);
    const stocks = works.map(w => w.review)
        .sort((a, b) => (b.profit ?? -Infinity) - (a.profit ?? -Infinity) || a.stockId.localeCompare(b.stockId));

    // ── Market ──
    const index = usable(input.benchmark);
    const from = closeOn(index, addDays(start, -1));
    const to = closeOn(index, asOf, start);
    const benchmark = from.ok && to.ok
        ? { returnPct: round2((to.quote.price / from.quote.price - 1) * 100), from: from.quote, to: to.quote }
        : null;
    if (!from.ok || !to.ok) notes.push(`大盤指數資料不足：${!from.ok ? from.reason : !to.ok ? to.reason : ''}。`);
    else for (const { missing, quote } of [from, to]) if (missing) notes.push(`大盤指數缺 ${missing}，改用 ${quote.date} 的 ${formatAmount(quote.price)}。`);

    const trades: ReviewTrade[] = sortTrades(works.flatMap(work => work.trades.map(t => ({
        id: t.id, stockId: work.review.stockId, name: work.review.name, tradeDate: t.tradeDate, type: t.type,
        shares: t.shares, price: t.price, cash: cashOf(t), realizedProfit: work.realized.get(t.id) ?? null,
    }))));

    const ranked = {
        ...base, benchmark, stocks, trades,
        top: stocks.filter(s => (s.profit ?? 0) > 0).slice(0, TOP_COUNT),
        bottom: stocks.filter(s => (s.profit ?? 0) < 0).slice(-TOP_COUNT).reverse(),
    };
    if (works.length === 0) return finish({ ...ranked, status: 'empty' });
    if (stocks.some(s => s.problem)) return finish({ ...ranked, status: 'insufficient' });

    // ── Totals ──
    const total = (key: 'beginValue' | 'endValue' | 'netInvested' | 'profit' | 'realizedProfit' | 'cashDividends' | 'unrealizedChange') =>
        sumMoney(stocks.map(s => s[key]!));
    const cashTotal = (type: string) => sumMoney(trades.filter(t => t.type === type).map(t => Math.abs(t.cash!)));
    const totals: PeriodTotals = {
        beginValue: total('beginValue'),
        endValue: total('endValue'),
        bought: cashTotal('BUY'),
        sold: sumMoney(trades.filter(t => t.type === 'SELL').map(t => t.cash!)),
        transferredIn: sumMoney(works.flatMap(w => [...w.transfers.values()])),
        netInvested: total('netInvested'),
        profit: total('profit'),
        realizedProfit: total('realizedProfit'),
        cashDividends: total('cashDividends'),
        unrealizedChange: total('unrealizedChange'),
    };

    const own = timeWeightedReturn(works, totals.endValue, notes);
    if (own.problem) notes.push(`無法計算報酬率：${own.problem}。`);
    const caveats: string[] = [];
    if (own.idle) {
        caveats.push('這週不是全程持股');
        if (own.returnPct !== null) notes.push('這週有一段時間沒有持股，報酬率只反映有持股的部分，和整週大盤比較僅供參考。');
    }
    if (own.returnPct !== null && own.returnPct * totals.profit < 0) {
        caveats.push('加碼或賣出讓金額和報酬率方向不同');
        notes.push('金額和報酬率方向不同：報酬率看的是每一塊錢的表現，金額還受到當時投入多少影響。');
    }
    if (to.ok && to.missing) caveats.push(`大盤資料只到 ${shortDate(to.quote.date)}`);
    if (own.returnPct === null && !own.problem) notes.push('這週沒有投入資金，只有股利入帳，所以沒有報酬率。');

    return finish({
        ...ranked, status: 'ok', totals, returnPct: own.returnPct,
        excessPct: own.returnPct !== null && benchmark ? round2(own.returnPct - benchmark.returnPct) : null,
    }, caveats);
}
