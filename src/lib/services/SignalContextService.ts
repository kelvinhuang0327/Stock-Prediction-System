import { prisma } from '@/lib/prisma';
import { toTaiwanDateIso } from '@/lib/market/twTradingCalendar';
import { buildSignalContext, HISTORY_DAYS, type DailySignal, type SignalContext } from '@/lib/portfolio/decisionContext';
import { addDays } from '@/lib/portfolio/periodReview';

/** Signal context for every requested stock. null when the snapshots cannot be read, so the watchlist still loads. */
export async function loadSignalContexts(stockIds: string[], now = new Date()): Promise<Map<string, SignalContext> | null> {
    if (stockIds.length === 0) return new Map();
    const today = toTaiwanDateIso(now);
    try {
        const snapshots = await prisma.dailyWatchlistSnapshot.findMany({
            where: { symbol: { in: stockIds }, snapshotDate: { gte: addDays(today, -HISTORY_DAYS), lte: today } },
            select: { symbol: true, snapshotDate: true, recommendationBucket: true, alphaScore: true, riskLevel: true },
        });
        const history = new Map<string, DailySignal[]>(stockIds.map(id => [id, []]));
        for (const { symbol, snapshotDate, recommendationBucket, alphaScore, riskLevel } of snapshots) {
            history.get(symbol)?.push({ date: snapshotDate, bucket: recommendationBucket, alphaScore, riskLevel });
        }
        return new Map([...history].map(([id, days]) => [id, buildSignalContext(days, today)]));
    } catch (error) {
        console.error('Signal context error:', error);
        return null;
    }
}
