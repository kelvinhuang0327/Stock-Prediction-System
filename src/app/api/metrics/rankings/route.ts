
import { NextResponse } from 'next/server';
import { strategyScreeningService } from '@/lib/services/StrategyScreeningService';

// 與 StrategyScreeningService.getMetricRankings 的 switch 分支一致（大小寫不敏感）。
const RANKING_METRICS = ['rsi', 'revenue', 'rs', 'chip', 'technical'] as const;

export async function GET(request: Request) {
    const { searchParams } = new URL(request.url);
    const metric = searchParams.get('metric') || 'rsi';
    // Phase 9: 未知 metric 回 422 並列出允許值，不再靜默落入
    // getMetricRankings 的 default（technical 排序）掩蓋 typo。
    // 省略/空值維持既有預設 rsi；大小寫不敏感維持既有行為。
    if (!(RANKING_METRICS as readonly string[]).includes(metric.toLowerCase())) {
        return NextResponse.json(
            {
                error: `metric 必須為 ${RANKING_METRICS.join(' | ')} 之一`,
                field: 'metric',
                allowed: RANKING_METRICS,
            },
            { status: 422 },
        );
    }
    const limit = parseInt(searchParams.get('limit') || '3');
    const asOfDate = searchParams.get('date') || undefined;

    try {
        const rankings = await strategyScreeningService.getMetricRankings(metric, limit, asOfDate);
        return NextResponse.json(rankings);
    } catch (error) {
        console.error('Error fetching rankings:', error);
        return NextResponse.json({ error: 'Failed to fetch rankings' }, { status: 500 });
    }
}
