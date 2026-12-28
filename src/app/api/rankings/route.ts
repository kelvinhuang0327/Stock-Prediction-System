import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { apiCache } from '@/lib/cache';
import type { RankingsRowItem, RankingsCoverage, RankingsApiResponse } from '@/types/api-payloads';

/**
 * GET /api/rankings
 * 排行榜 API - 多維度股票排行
 * 
 * 不使用 mock 資料。若 DB 無資料，回傳空陣列 + 資料狀態。
 * 回傳 coverage, sample_size, last_updated 給前端。
 */
const RANKING_TYPES = ['foreign', 'trust', 'dealer', 'volume', 'gainers', 'losers', 'sector'] as const;

export async function GET(request: NextRequest) {
    const searchParams = request.nextUrl.searchParams;
    const type = searchParams.get('type') || 'foreign';
    // Phase 8: 未知 type 回 422 並列出允許值，不再以 200 空資料靜默
    // 掩蓋 typo（fetchFromDB 對未知 type 回 null、coverage 走 quote 分支）。
    // 省略/空值維持既有預設 foreign。
    if (!(RANKING_TYPES as readonly string[]).includes(type)) {
        return NextResponse.json(
            {
                error: `type 必須為 ${RANKING_TYPES.join(' | ')} 之一`,
                field: 'type',
                allowed: RANKING_TYPES,
            },
            { status: 422 },
        );
    }
    const sectorFilter = searchParams.get('sector') || '';
    // Phase 15: 省略/空值維持既有預設 50；明確提供但非正整數回 422，
    // 不再讓 parseInt 靜默截斷（'1.5'→1、'10abc'→10）、變 NaN 或
    // 負值 slice 掩蓋 typo（承接 Phase 14 signals limit）。
    const rawLimit = searchParams.get('limit');
    const limit = !rawLimit ? 50 : /^\d+$/.test(rawLimit) ? Number(rawLimit) : null;
    if (limit === null || limit === 0) {
        return NextResponse.json(
            { error: 'limit 必須為正整數', field: 'limit' },
            { status: 422 },
        );
    }

    const cacheKey = `rankings:${type}:${sectorFilter}:${limit}`;
    const cached = apiCache.get<RankingsApiResponse>(cacheKey);
    if (cached) return NextResponse.json(cached);

    try {
        const dbStocks = await fetchFromDB(type, sectorFilter, limit);
        const coverage = await getDataCoverage(type);
        const lastUpdated = await getLastUpdated(type);

        const response = {
            data: dbStocks || [],
            source: dbStocks && dbStocks.length > 0 ? 'database' : 'empty',
            type,
            coverage,
            sample_size: dbStocks?.length || 0,
            last_updated: lastUpdated,
            updatedAt: new Date().toISOString(),
        };

        apiCache.set(cacheKey, response, 180);
        return NextResponse.json(response);
    } catch (error) {
        console.error('Rankings API error:', error);
        return NextResponse.json({
            data: [],
            source: 'error',
            type,
            coverage: { stocks: 0, total: 0, limitations: ['資料庫查詢失敗'] },
            sample_size: 0,
            last_updated: null,
            updatedAt: new Date().toISOString(),
        });
    }
}

async function getLastUpdated(type: string): Promise<string | null> {
    try {
        if (['foreign', 'trust', 'dealer'].includes(type)) {
            const latest = await chipModel.findFirst({ orderBy: { date: 'desc' }, select: { date: true } });
            return (latest as { date?: string } | null)?.date || null;
        }
        const latest = await prisma.stockQuote.findFirst({ orderBy: { date: 'desc' }, select: { date: true } });
        return latest?.date || null;
    } catch { return null; }
}

async function getDataCoverage(type: string): Promise<RankingsCoverage> {
    const totalStocks = await prisma.stock.count();
    const limitations: string[] = [];

    if (['foreign', 'trust', 'dealer'].includes(type)) {
        const chipStocks: { stockId: string }[] = await chipModel.groupBy({ by: ['stockId'] });
        const chipDates: { date: string }[] = await chipModel.groupBy({ by: ['date'] });
        if (chipStocks.length < totalStocks * 0.5) {
            limitations.push(`資料覆蓋率不足，排行榜僅基於目前可用樣本 (${chipStocks.length}/${totalStocks} 檔)`);
        }
        return { stocks: chipStocks.length, total: totalStocks, dates: chipDates.length, limitations };
    }

    const quoteStocks = await prisma.stockQuote.groupBy({ by: ['stockId'] });
    if (quoteStocks.length < totalStocks * 0.5) {
        limitations.push(`資料覆蓋率不足，排行榜僅基於目前可用樣本 (${quoteStocks.length}/${totalStocks} 檔)`);
    }
    return { stocks: quoteStocks.length, total: totalStocks, limitations };
}

// Minimal typed shape for institutionalChip rows returned from Prisma
interface ChipRow {
    stockId: string;
    date: string;
    foreignBuy: number;
    trustBuy: number;
    dealerBuy: number;
    totalBuy: number;
    stock?: { name: string; industry: string; quotes?: { close: number; change: number; volume: number }[] };
}

/** Percent change against the previous close, rounded to 2 decimals; null when it cannot be computed. */
function changePercentOf(close: number, change: number | null): number | null {
    if (change === null) return null;
    const previousClose = close - change;
    return close > 0 && previousClose > 0 ? Math.round((change / previousClose) * 10000) / 100 : null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const chipModel = (prisma as any).institutionalChip;

async function fetchFromDB(type: string, sectorFilter: string, limit: number): Promise<RankingsRowItem[] | null> {
    const sectorWhere = sectorFilter
        ? { stock: { industry: { contains: sectorFilter } } }
        : {};

    if (['foreign', 'trust', 'dealer'].includes(type)) {
        const chips: ChipRow[] = await chipModel.findMany({
            where: {
                ...sectorWhere,
            },
            orderBy: { date: 'desc' },
            take: 200,
            include: {
                stock: {
                    include: {
                        quotes: { orderBy: { date: 'desc' }, take: 1 },
                    },
                },
            },
        });

        // Group by stockId, take latest per stock
        const latestByStock = new Map<string, ChipRow>();
        for (const chip of chips) {
            if (!latestByStock.has(chip.stockId)) {
                latestByStock.set(chip.stockId, chip);
            }
        }

        const sortKey = type === 'foreign' ? 'foreignBuy' : type === 'trust' ? 'trustBuy' : 'dealerBuy';
        const sorted = Array.from(latestByStock.values())
            .sort((a, b) => (b[sortKey as keyof ChipRow] as number) - (a[sortKey as keyof ChipRow] as number))
            .slice(0, limit);

        return sorted.map((chip): RankingsRowItem => ({
            symbol: chip.stockId,
            name: chip.stock?.name || chip.stockId,
            industry: chip.stock?.industry || '',
            price: chip.stock?.quotes?.[0]?.close ?? null,
            change: chip.stock?.quotes?.[0]?.change ?? null,
            volume: chip.stock?.quotes?.[0]?.volume ?? null,
            foreignBuy: chip.foreignBuy,
            trustBuy: chip.trustBuy,
            dealerBuy: chip.dealerBuy,
            totalBuy: chip.totalBuy,
            date: chip.date,
        }));
    }

    if (type === 'volume' || type === 'gainers' || type === 'losers') {
        // Rank one whole trading day; a cut-off list of recent rows would drop part of the market.
        const latestDate = await getLastUpdated(type);
        const quotes = await prisma.stockQuote.findMany({
            where: latestDate ? { date: latestDate } : {},
            orderBy: [{ date: 'desc' }],
            include: { stock: true },
        });

        const latestByStock = new Map<string, typeof quotes[0]>();
        for (const q of quotes) {
            if (!latestByStock.has(q.stockId)) {
                latestByStock.set(q.stockId, q);
            }
        }

        const sorted = Array.from(latestByStock.values())
            .map(q => ({ ...q, changePercent: changePercentOf(q.close, q.change) }))
            .sort((a, b) => {
                if (type === 'volume') return (b.volume ?? 0) - (a.volume ?? 0);
                // Stocks without a usable change go last in both directions.
                if (a.changePercent === null || b.changePercent === null) return Number(a.changePercent === null) - Number(b.changePercent === null);
                return type === 'losers' ? a.changePercent - b.changePercent : b.changePercent - a.changePercent;
            })
            .slice(0, limit);

        return sorted.map((q): RankingsRowItem => ({
            symbol: q.stockId,
            name: q.stock?.name || q.stockId,
            industry: q.stock?.industry || '',
            price: q.close,
            change: q.change,
            changePercent: q.changePercent,
            volume: q.volume,
            foreignBuy: null,
            trustBuy: null,
            dealerBuy: null,
            totalBuy: null,
            date: q.date,
        }));
    }

    if (type === 'sector') {
        // Get market index data for sector ranking
        const indices = await prisma.marketIndex.findMany({
            orderBy: { date: 'desc' },
            take: 200,
        });
        if (indices.length === 0) return null;

        // Group by name, take latest
        const latestByName = new Map<string, typeof indices[0]>();
        for (const idx of indices) {
            if (!latestByName.has(idx.name)) {
                latestByName.set(idx.name, idx);
            }
        }

        return Array.from(latestByName.values())
            .filter(idx => idx.name !== 'TAIEX' && idx.name !== '發行量加權股價指數')
            .map((idx): RankingsRowItem => ({
                symbol: idx.name,
                name: idx.name,
                industry: idx.name,
                price: idx.value,
                change: idx.change,
                changePercent: idx.changePercent ?? (idx.value > 0 ? Math.round((idx.change / idx.value) * 10000) / 100 : null),
                volume: null,
                foreignBuy: null,
                trustBuy: null,
                dealerBuy: null,
                totalBuy: null,
                stockCount: null,
            }))
            .slice(0, limit);
    }

    return null;
}
