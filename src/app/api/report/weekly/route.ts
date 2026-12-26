import { NextResponse } from 'next/server';
import { ledgerErrorResponse } from '@/app/api/watchlist/trades/ledgerErrorResponse';
import { weeklyReviewToMarkdown } from '@/lib/portfolio/weeklyReviewMarkdown';
import { weekOf } from '@/lib/portfolio/periodReview';
import { isCalendarDate, toTaipeiDate } from '@/lib/portfolio/tradeLedger';
import { loadWeeklyReview } from '@/lib/services/WeeklyReviewService';

export const dynamic = 'force-dynamic';

/** GET /api/report/weekly[?date=2026-01-02][&format=md] — the week (Mon-Sun) that contains the date. */
export async function GET(request: Request) {
    const params = new URL(request.url).searchParams;
    const date = params.get('date') || undefined;
    if (date !== undefined) {
        if (!isCalendarDate(date)) return NextResponse.json({ error: '日期必須是有效的 YYYY-MM-DD' }, { status: 400 });
        if (weekOf(date).start > toTaipeiDate(new Date())) return NextResponse.json({ error: '不能選未來的週次' }, { status: 400 });
    }
    try {
        const review = await loadWeeklyReview(date);
        if (params.get('format') !== 'md') return NextResponse.json(review);
        return new NextResponse(weeklyReviewToMarkdown(review), {
            headers: {
                'Content-Type': 'text/markdown; charset=utf-8',
                'Content-Disposition': `attachment; filename="weekly-review-${review.start}.md"`,
            },
        });
    } catch (error) {
        return ledgerErrorResponse(error, 'Weekly review');
    }
}
