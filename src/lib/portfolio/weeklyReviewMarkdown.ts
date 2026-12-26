import type { WeeklyReview } from '@/types/weekly-review';
import { formatAmount, formatPct, formatSigned, type StockReview } from './periodReview';
import { TRADE_TYPE_LABEL, type TradeType } from './tradeLedger';

const cell = (value: string | number) => String(value).replace(/\|/g, '\\|').replace(/\s+/g, ' ');
const row = (cells: (string | number)[]) => `| ${cells.map(cell).join(' | ')} |`;
const table = (header: string[], rows: (string | number)[][]) =>
    [row(header), row(header.map(() => '---')), ...rows.map(row)].join('\n');
const amount = (value: number | null) => (value === null ? '資料不足' : formatSigned(value));
const priceOn = (stock: StockReview, key: 'beginPrice' | 'endPrice') => {
    const quote = stock[key];
    return quote ? `${formatAmount(quote.price)}（${quote.date}）` : '—';
};

export function tradeTypeLabel(type: string): string {
    return TRADE_TYPE_LABEL[type as TradeType] ?? type;
}

export function weeklyReviewToMarkdown(review: WeeklyReview): string {
    const { totals, benchmark } = review;
    const parts = [`# 每週回顧 ${review.start} ～ ${review.end}`, review.headline];

    if (totals) {
        parts.push('## 損益', table(['項目', '金額（元）'], [
            [`期初市值`, formatAmount(totals.beginValue)],
            [`期末市值（${review.asOf}）`, formatAmount(totals.endValue)],
            ['淨投入', formatSigned(totals.netInvested)],
            ['期間損益', formatSigned(totals.profit)],
            ['其中已實現', formatSigned(totals.realizedProfit)],
            ['其中現金股利', formatSigned(totals.cashDividends)],
            ['其中未實現變化', formatSigned(totals.unrealizedChange)],
        ]));
    }
    if (review.status === 'ok' || benchmark) {
        parts.push('## 和大盤比較', table(['項目', '報酬率'], [
            ['我的持股（時間加權）', review.returnPct === null ? '—' : formatPct(review.returnPct)],
            [benchmark ? `加權指數（${benchmark.from.date} → ${benchmark.to.date}）` : '加權指數', benchmark ? formatPct(benchmark.returnPct) : '資料不足'],
        ]));
    }
    if (review.stocks.length > 0) {
        parts.push('## 每檔貢獻', table(['股票', '期初股數', '期末股數', '期初價', '期末價', '貢獻（元）'], review.stocks.map(s => [
            `${s.name} ${s.stockId}`, formatAmount(s.beginShares), formatAmount(s.endShares),
            priceOn(s, 'beginPrice'), priceOn(s, 'endPrice'), s.problem ? `資料不足：${s.problem}` : amount(s.profit),
        ])));
    }
    if (review.trades.length > 0) {
        parts.push('## 交易和股利', table(['日期', '股票', '類型', '股數', '單價', '收付（元）', '已實現（元）'], review.trades.map(t => [
            t.tradeDate, `${t.name} ${t.stockId}`, tradeTypeLabel(t.type), t.shares ? formatAmount(t.shares) : '—',
            t.price === null ? '—' : formatAmount(t.price), t.cash === null ? '—' : formatSigned(t.cash),
            t.realizedProfit === null ? '—' : formatSigned(t.realizedProfit),
        ])));
    }
    if (review.attention.length > 0) {
        parts.push('## 下週注意', '依目前的到價提醒和基本面風險欄位，不是預測，也不是買賣建議。',
            review.attention.map(a => `- ${a.name} ${a.stockId}：${a.reasons.join('；')}`).join('\n'));
    }
    if (review.notes.length > 0) parts.push('## 資料說明', review.notes.map(n => `- ${n}`).join('\n'));
    return `${parts.join('\n\n')}\n`;
}
