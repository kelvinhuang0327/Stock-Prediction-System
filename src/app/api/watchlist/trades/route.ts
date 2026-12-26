import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { apiCache } from '@/lib/cache';
import { parseTrade, toTaipeiDate } from '@/lib/portfolio/tradeLedger';
import { createTrade, loadTrades } from '@/lib/services/TradeLedgerService';
import { ledgerErrorResponse } from './ledgerErrorResponse';

/** GET /api/watchlist/trades?stockId=2330 — the stock's trades in ledger order. */
export async function GET(request: Request) {
    const stockId = new URL(request.url).searchParams.get('stockId');
    if (!stockId) return NextResponse.json({ error: '請提供股票代號' }, { status: 400 });
    try {
        return NextResponse.json({ stockId, trades: (await loadTrades(stockId)).get(stockId) ?? [] });
    } catch (error) {
        return ledgerErrorResponse(error, 'Trades GET');
    }
}

/**
 * POST /api/watchlist/trades
 * Body: { stockId, type, tradeDate, shares?, price?, amount?, fee?, tax?, note? }
 */
export async function POST(request: Request) {
    const body = await request.json().catch(() => null);
    const stockId = body?.stockId;
    if (typeof stockId !== 'string' || !stockId) return NextResponse.json({ error: '請提供股票代號' }, { status: 400 });
    const parsed = parseTrade(body, toTaipeiDate(new Date()));
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

    try {
        if (!await prisma.stock.findUnique({ where: { id: stockId }, select: { id: true } })) {
            return NextResponse.json({ error: `${stockId}: 股票不存在於資料庫` }, { status: 404 });
        }
        const trade = await createTrade(stockId, parsed.trade);
        apiCache.invalidate('watchlist:');
        return NextResponse.json(trade, { status: 201 });
    } catch (error) {
        return ledgerErrorResponse(error, 'Trades POST');
    }
}
