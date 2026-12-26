/**
 * Decision context of one watchlist stock: how long the current signal has lasted, how risk and score
 * moved over 5 trading days, and how far the price is from the user's cost.
 * Pure: no database, no clock. It only describes recorded data and never fills in a missing day.
 *
 * Source: DailyWatchlistSnapshot, the only per-stock history the daily sync writes. StrategySignal holds
 * positive screening hits only and no scheduled job fills it; RecommendationHistory is about jobs, not stocks.
 *
 * Days are trading days. Snapshots taken on a closed day repeat old data and are ignored, so a holiday
 * neither ends nor lengthens a streak. A trading day without a usable snapshot ends the count,
 * which is then reported as "at least".
 */
import { addDays, isTradingDay, tradingDaysBetween } from './periodReview';

export const COMPARE_DAYS = 5;
/** How far back callers should load snapshots; the retention job keeps 60 days. */
export const HISTORY_DAYS = 90;

export type SignalDirection = '偏多' | '中性' | '偏空';
export type RiskChange = '上升' | '下降' | '不變';

export interface DailySignal {
    /** YYYY-MM-DD */
    date: string;
    bucket: string | null;
    alphaScore: number | null;
    riskLevel: string | null;
}

/** A value now and 5 trading days earlier. null when that day was not recorded. */
interface Comparison<T, C> {
    current: T;
    previous: T | null;
    change: C | null;
}

export interface SignalContext {
    /** Latest trading day with a snapshot; null when there is none. */
    asOf: string | null;
    /** Trading days after asOf and before today that have no snapshot. */
    missedDays: number;
    signal: {
        direction: SignalDirection;
        bucket: string;
        /** Trading days in a row, asOf included. */
        days: number;
        since: string;
        /** The trading day before `since`. direction is null when it was not recorded, so days is a minimum. */
        before: { date: string; direction: SignalDirection | null };
    } | null;
    /** The trading day that risk and score are compared with. */
    compareDate: string | null;
    risk: (Comparison<string, RiskChange> & {
        /** Same level at both ends, but another one in between. */
        movedBetween: boolean;
    }) | null;
    score: Comparison<number, number> | null;
}

export interface CostGap {
    price: number;
    avgCost: number;
    /** Per share. */
    diff: number;
    /** null when the cost is 0. */
    percent: number | null;
}

const DIRECTION: Record<string, SignalDirection> = {
    'Strong Candidate': '偏多',
    'Watch': '偏多',
    'Neutral': '中性',
    'Avoid': '偏空',
};
const RISK_LEVELS = ['low', 'moderate', 'elevated', 'high'];
const RISK_LABEL: Record<string, string> = { low: '低', moderate: '中', elevated: '偏高', high: '高' };

function previousTradingDay(date: string): string {
    let day = addDays(date, -1);
    while (!isTradingDay(day)) day = addDays(day, -1);
    return day;
}

/** @param today Taiwan date; later snapshots are ignored. */
export function buildSignalContext(history: DailySignal[], today: string): SignalContext {
    const days = new Map(history.filter(day => day.date <= today && isTradingDay(day.date)).map(day => [day.date, day]));
    const asOf = [...days.keys()].sort().at(-1) ?? null;
    if (!asOf) return { asOf, missedDays: 0, signal: null, compareDate: null, risk: null, score: null };

    // "Insufficient Data" has no entry in DIRECTION: its score and risk come from too few prices to mean anything.
    const directionOn = (date: string) => DIRECTION[days.get(date)?.bucket ?? ''] ?? null;
    const riskOn = (date: string) => {
        const level = directionOn(date) && days.get(date)!.riskLevel;
        return level && RISK_LEVELS.includes(level) ? level : null;
    };
    const scoreOn = (date: string) => directionOn(date) && days.get(date)!.alphaScore;

    const direction = directionOn(asOf);
    let signal: SignalContext['signal'] = null;
    if (direction) {
        let count = 1;
        let since = asOf;
        let before = previousTradingDay(asOf);
        while (directionOn(before) === direction) {
            count++;
            since = before;
            before = previousTradingDay(before);
        }
        signal = { direction, bucket: days.get(asOf)!.bucket!, days: count, since, before: { date: before, direction: directionOn(before) } };
    }

    const window = [asOf];
    while (window.length <= COMPARE_DAYS) window.push(previousTradingDay(window.at(-1)!));
    const compareDate = window.at(-1)!;

    const currentRisk = riskOn(asOf);
    const previousRisk = riskOn(compareDate);
    const rise = previousRisk && currentRisk ? RISK_LEVELS.indexOf(currentRisk) - RISK_LEVELS.indexOf(previousRisk) : null;
    const currentScore = scoreOn(asOf);
    const previousScore = scoreOn(compareDate);

    return {
        asOf,
        missedDays: tradingDaysBetween(asOf, addDays(today, -1)).length,
        signal,
        compareDate,
        risk: currentRisk ? {
            current: RISK_LABEL[currentRisk],
            previous: previousRisk && RISK_LABEL[previousRisk],
            change: rise == null ? null : rise > 0 ? '上升' : rise < 0 ? '下降' : '不變',
            movedBetween: rise === 0 && window.some(day => ![null, currentRisk].includes(riskOn(day))),
        } : null,
        score: currentScore == null ? null : {
            current: currentScore,
            previous: previousScore,
            change: previousScore == null ? null : Math.round((currentScore - previousScore) * 10) / 10,
        },
    };
}

/** null when nothing is held or there is no price. */
export function buildCostGap({ held, price, avgCost }: { held: boolean; price: number | null; avgCost?: number | null }): CostGap | null {
    if (!held || avgCost == null || !price || price <= 0) return null;
    const diff = Math.round((price - avgCost) * 100) / 100;
    return { price, avgCost, diff, percent: avgCost > 0 ? ((price - avgCost) / avgCost) * 100 : null };
}

const signed = (value: number, digits: number) => `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;

function signalPhrase(signal: SignalContext['signal']): string {
    if (!signal) return '訊號資料不足';
    const { direction, days, since, before } = signal;
    if (days === 1) {
        return before.direction
            ? `${since} 剛由${before.direction}轉為${direction}`
            : `訊號${direction}，持續天數資料不足`;
    }
    return `訊號${direction}${before.direction ? '已' : '至少'}連續 ${days} 個交易日`;
}

function riskPhrase(risk: SignalContext['risk']): string {
    if (!risk?.change) return '風險變化資料不足';
    return risk.change === '不變'
        ? `風險維持${risk.current}`
        : `風險${risk.change}（${risk.previous} → ${risk.current}）`;
}

function costPhrase(gap: CostGap): string {
    if (gap.percent == null) return `現價 ${gap.price}，持股成本為 0`;
    if (gap.diff === 0) return '現價等於成本';
    return `現價比成本${gap.diff > 0 ? '高' : '低'} ${Math.abs(gap.percent).toFixed(2)}%`;
}

/** The one-sentence conclusion. Starts with a warning when the data behind it stopped. */
export function describeHeadline(context: SignalContext | null, gap: CostGap | null, priceDate: string | null): string {
    const parts = context?.asOf
        ? [signalPhrase(context.signal), riskPhrase(context.risk)]
        : ['訊號歷史資料不足'];
    if (gap) parts.push(costPhrase(gap));
    const stale: string[] = [];
    if (context?.asOf) {
        if (context.missedDays > 0) stale.push(`快照只到 ${context.asOf}`);
        // The sync may run before the day's closes are published, so one day behind is normal.
        // Further behind, the snapshots repeat a signal computed from the same old prices.
        if (priceDate && tradingDaysBetween(priceDate, context.asOf).length > 1) stale.push(`收盤價只到 ${priceDate}`);
    }
    return `${stale.length ? `${stale.join('，')}：` : ''}${parts.join('，')}。`;
}

/** What the headline is based on, with dates. */
export function describeBasis(
    context: SignalContext | null,
    gap: CostGap | null,
    { bucketLabel, priceDate }: { bucketLabel: Record<string, string>; priceDate: string | null },
): { label: string; value: string }[] {
    const rows: { label: string; value: string }[] = [];
    if (context?.asOf) {
        const { signal, risk, score, compareDate, asOf } = context;
        const missing = `資料不足（${compareDate} 沒有可用的快照）`;
        const span = `（${compareDate} → ${asOf}）`;
        rows.push(
            { label: '目前訊號', value: signal ? `${signal.direction}（${bucketLabel[signal.bucket] ?? signal.bucket}）` : '資料不足' },
            {
                label: '持續天數',
                value: !signal ? '資料不足'
                    : signal.before.direction ? `${signal.days} 個交易日，從 ${signal.since} 起；${signal.before.date} 是${signal.before.direction}`
                        : `至少 ${signal.days} 個交易日，從 ${signal.since} 起；${signal.before.date} 沒有可用的快照，更早的資料不足`,
            },
            {
                label: `風險等級，和 ${COMPARE_DAYS} 個交易日前比`,
                value: !risk ? '資料不足'
                    : !risk.change ? `目前${risk.current}，變化${missing}`
                        : `${risk.previous} → ${risk.current}，${risk.change}${risk.movedBetween ? '，期間曾變動' : ''}${span}`,
            },
            {
                label: `候選分數，和 ${COMPARE_DAYS} 個交易日前比`,
                value: !score ? '資料不足'
                    : score.change == null ? `目前 ${score.current}，變化${missing}`
                        : `${score.previous} → ${score.current}，差 ${signed(score.change, 0)}${span}`,
            },
        );
    }
    if (gap) {
        const difference = gap.percent == null ? '成本為 0，不計算百分比' : `${signed(gap.percent, 2)}%`;
        rows.push({
            label: '現價和成本',
            value: `現價 ${gap.price}${priceDate ? `（${priceDate} 收盤）` : ''}，平均成本 ${Number(gap.avgCost.toFixed(2))}，每股差 ${signed(gap.diff, 2)}（${difference}）`,
        });
    }
    rows.push({
        label: '資料日期',
        value: !context ? '讀不到每日快照'
            : !context.asOf ? '還沒有每日快照；每日同步執行後開始累積'
                : `${context.asOf} 的每日快照${context.missedDays > 0 ? `，之後 ${context.missedDays} 個交易日沒有快照` : ''}`,
    });
    return rows;
}
