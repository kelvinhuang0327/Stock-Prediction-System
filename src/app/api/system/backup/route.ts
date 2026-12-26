import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isLedgerTableMissing } from '@/lib/services/TradeLedgerService';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const [watchlist, alerts, trades] = await Promise.all([
            prisma.watchlist.findMany(),
            prisma.priceAlert.findMany(),
            // Before the database upgrade there is no trade table; the rest must still be exportable.
            prisma.stockTrade.findMany().catch(error => {
                if (isLedgerTableMissing(error)) return undefined;
                throw error;
            }),
        ]);

        const backup = {
            version: '1.1',
            timestamp: new Date().toISOString(),
            data: {
                watchlist,
                alerts,
                trades
            }
        };

        return new NextResponse(JSON.stringify(backup, null, 2), {
            headers: {
                'Content-Type': 'application/json',
                'Content-Disposition': `attachment; filename="sps-backup-${new Date().toISOString().slice(0, 10)}.json"`
            }
        });
    } catch (error) {
        console.error('Backup Failed:', error);
        return NextResponse.json({ error: 'Backup Failed' }, { status: 500 });
    }
}
