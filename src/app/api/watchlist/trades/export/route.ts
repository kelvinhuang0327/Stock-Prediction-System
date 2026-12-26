import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { toTaipeiDate, tradesToCsv } from '@/lib/portfolio/tradeLedger';
import { loadTrades } from '@/lib/services/TradeLedgerService';
import { ledgerErrorResponse } from '../ledgerErrorResponse';

export const dynamic = 'force-dynamic';

/** GET /api/watchlist/trades/export[?stockId=2330] — CSV of every trade, removed stocks included. */
export async function GET(request: Request) {
    try {
        const byStock = await loadTrades(new URL(request.url).searchParams.get('stockId') || undefined);
        const stocks = await prisma.stock.findMany({
            where: { id: { in: [...byStock.keys()] } },
            select: { id: true, name: true },
        });
        const names = new Map(stocks.map(s => [s.id, s.name]));
        const csv = tradesToCsv([...byStock].map(([stockId, trades]) => ({ stockId, name: names.get(stockId) ?? '', trades })));
        return new NextResponse(csv, {
            headers: {
                'Content-Type': 'text/csv; charset=utf-8',
                'Content-Disposition': `attachment; filename="trades-${toTaipeiDate(new Date())}.csv"`,
            },
        });
    } catch (error) {
        return ledgerErrorResponse(error, 'Trades export');
    }
}
