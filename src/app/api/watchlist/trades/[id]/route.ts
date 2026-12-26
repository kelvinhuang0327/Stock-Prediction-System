import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { apiCache } from '@/lib/cache';
import { parseTrade, toTaipeiDate } from '@/lib/portfolio/tradeLedger';
import { deleteTrade, updateTrade } from '@/lib/services/TradeLedgerService';
import { ledgerErrorResponse } from '../ledgerErrorResponse';

type Context = { params: Promise<{ id: string }> };

async function findTrade(context: Context) {
    const id = Number((await context.params).id);
    return Number.isSafeInteger(id) && id > 0 ? prisma.stockTrade.findUnique({ where: { id } }) : null;
}

const notFound = () => NextResponse.json({ error: '找不到這筆交易' }, { status: 404 });

/** PUT /api/watchlist/trades/:id — replaces every field of the trade; the stock stays the same. */
export async function PUT(request: Request, context: Context) {
    const parsed = parseTrade(await request.json().catch(() => null), toTaipeiDate(new Date()));
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    try {
        const existing = await findTrade(context);
        if (!existing) return notFound();
        const trade = await updateTrade(existing, parsed.trade);
        apiCache.invalidate('watchlist:');
        return NextResponse.json(trade);
    } catch (error) {
        return ledgerErrorResponse(error, 'Trade PUT');
    }
}

export async function DELETE(_request: Request, context: Context) {
    try {
        const existing = await findTrade(context);
        if (!existing) return notFound();
        await deleteTrade(existing);
        apiCache.invalidate('watchlist:');
        return NextResponse.json({ success: true });
    } catch (error) {
        return ledgerErrorResponse(error, 'Trade DELETE');
    }
}
