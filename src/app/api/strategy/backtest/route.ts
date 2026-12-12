import { getErrorMessage } from '@/lib/error-utils';
import { NextResponse } from 'next/server';
import { readIntParam } from '@/lib/http/queryParams';
import { doublingBacktestService } from '@/lib/services/DoublingBacktestService';

export async function GET(request: Request) {
    const { searchParams } = new URL(request.url);
    const daysParam = readIntParam(searchParams, 'days', { defaultValue: 30 });
    if (!daysParam.ok) return daysParam.response;
    const horizonParam = readIntParam(searchParams, 'horizon', { defaultValue: 10 });
    if (!horizonParam.ok) return horizonParam.response;
    const days = daysParam.value;
    const horizon = horizonParam.value;

    try {
        const results = await doublingBacktestService.runBacktest(days, horizon);
        return NextResponse.json(results);
    } catch (error: unknown) {
        console.error('Backtest API error:', error);
        return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
    }
}
