import { NextResponse } from 'next/server';
import { checkPriceAlerts } from '@/lib/services/PriceAlertService';

export const dynamic = 'force-dynamic';

/**
 * GET /api/monitor/run
 * Checks price alerts now. The daily-sync cron job runs the same check after syncing quotes.
 */
export async function GET() {
    try {
        return NextResponse.json(await checkPriceAlerts());
    } catch (error) {
        console.error('Monitor Error:', error);
        return NextResponse.json({ error: 'Monitor Failed' }, { status: 500 });
    }
}
