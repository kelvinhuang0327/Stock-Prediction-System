import { prisma } from '@/lib/prisma';
import { buildFundamentalResearchContextForSymbol } from '@/lib/fundamentals/FundamentalResearchService';
import { priceAlertLabel } from '@/lib/notify/priceAlertLabel';
import { addDays, PRICE_LOOKBACK_DAYS, reviewPeriod, weekOf, type DatedPrice } from '@/lib/portfolio/periodReview';
import { calculateLedger, LedgerError, toTaipeiDate, type LedgerTrade } from '@/lib/portfolio/tradeLedger';
import type { AttentionItem, WeeklyReview } from '@/types/weekly-review';
import { loadTrades } from './TradeLedgerService';

/**
 * The same index under the two names in MarketIndex: history scripts write TAIEX, the daily sync
 * writes the TWSE name. Either one may stop early, so both are read. The first name wins on a shared date.
 */
export const MARKET_INDEX_NAMES = ['TAIEX', '發行量加權股價指數'];

const RISK_LABEL: Record<string, string> = { elevated: '較高', high: '高' };

/** Last day whose close should be stored: today once any quote of today is in, otherwise yesterday. */
async function latestClosedDay(today: string): Promise<string> {
    const synced = await prisma.stockQuote.findFirst({ where: { date: today }, select: { id: true } });
    return synced ? today : addDays(today, -1);
}

async function loadBenchmark(from: string, to: string): Promise<DatedPrice[]> {
    const rows = await prisma.marketIndex.findMany({
        where: { name: { in: MARKET_INDEX_NAMES }, date: { gte: from, lte: to }, value: { gt: 0 } },
        select: { name: true, date: true, value: true },
    });
    const byDate = new Map<string, number>();
    for (const name of [...MARKET_INDEX_NAMES].reverse()) {
        for (const row of rows) if (row.name === name) byDate.set(row.date, row.value);
    }
    return [...byDate].map(([date, price]) => ({ date, price }));
}

function sharesNow(trades: LedgerTrade[]): number {
    try {
        return calculateLedger(trades).shares;
    } catch (error) {
        if (!(error instanceof LedgerError)) throw error;
        return 0; // The review already reports these trades as broken.
    }
}

/** What the existing price alerts and fundamental risk levels say today. Nothing is predicted here. */
async function loadAttention(held: Set<string>): Promise<Pick<WeeklyReview, 'attention' | 'unknownRisk'>> {
    const alerts = await prisma.priceAlert.findMany({ where: { isActive: true }, orderBy: { id: 'asc' } });
    const stocks = await prisma.stock.findMany({
        where: { id: { in: [...held, ...alerts.map(a => a.symbol)] } },
        select: { id: true, name: true, shortName: true, industry: true },
        orderBy: { id: 'asc' },
    });
    const names = new Map(stocks.map(s => [s.id, s.shortName || s.name]));
    const items = new Map<string, AttentionItem>();
    const add = (stockId: string, reason: string) => {
        const item = items.get(stockId) ?? { stockId, name: names.get(stockId) ?? '', held: held.has(stockId), reasons: [] };
        item.reasons.push(reason);
        items.set(stockId, item);
    };

    const unknownRisk: string[] = [];
    const risks = await Promise.all(stocks.filter(s => held.has(s.id)).map(async stock => {
        const context = await buildFundamentalResearchContextForSymbol({
            symbol: stock.id, name: stock.name, industry: stock.industry ?? '',
        }).catch(() => null);
        return { id: stock.id, overlay: context?.overlay ?? null };
    }));
    for (const { id, overlay } of risks) {
        if (!overlay || overlay.riskLevel === 'unknown') unknownRisk.push(`${names.get(id)}（${id}）`);
        else if (RISK_LABEL[overlay.riskLevel]) add(id, `基本面風險${RISK_LABEL[overlay.riskLevel]}：${overlay.summary}`);
    }
    for (const alert of alerts) {
        const checked = alert.lastCheckNote ? `（${alert.lastCheckNote}）` : '';
        add(alert.symbol, `到價提醒 ${priceAlertLabel(alert.type, alert.target)}${checked}`);
    }
    return { attention: [...items.values()].sort((a, b) => Number(b.held) - Number(a.held)), unknownRisk };
}

/** Review of the week that contains `day`; by default the week of the latest trading day with prices. */
export async function loadWeeklyReview(day?: string, now = new Date()): Promise<WeeklyReview> {
    const latestDay = await latestClosedDay(toTaipeiDate(now));
    const { start, end } = weekOf(day ?? latestDay);
    const priceFrom = addDays(start, -PRICE_LOOKBACK_DAYS - 1);

    const byStock = await loadTrades();
    const stockIds = [...byStock.keys()];
    const [stocks, quotes, benchmark] = await Promise.all([
        prisma.stock.findMany({ where: { id: { in: stockIds } }, select: { id: true, name: true, shortName: true } }),
        prisma.stockQuote.findMany({
            where: { stockId: { in: stockIds }, date: { gte: priceFrom, lte: end }, close: { gt: 0 } },
            select: { stockId: true, date: true, close: true },
        }),
        loadBenchmark(priceFrom, end),
    ]);
    const names = new Map(stocks.map(s => [s.id, s.shortName || s.name]));
    const closes = new Map<string, DatedPrice[]>(stockIds.map(id => [id, []]));
    for (const quote of quotes) closes.get(quote.stockId)!.push({ date: quote.date, price: quote.close });

    const review = reviewPeriod({
        start, end, latestDay, benchmark,
        stocks: stockIds.map(stockId => ({
            stockId, name: names.get(stockId) ?? '', trades: byStock.get(stockId)!, closes: closes.get(stockId)!,
        })),
    });
    // Like the alerts, "held" is about today, also when an older week is shown.
    const held = new Set(stockIds.filter(id => sharesNow(byStock.get(id)!) > 0));
    return { ...review, ...await loadAttention(held) };
}
