import { buildCostGap, describeBasis, describeHeadline } from '@/lib/portfolio/decisionContext';
import type { WatchlistRowViewModel } from '@/types/watchlist';

export function DecisionContextCard({ row, bucketLabel }: { row: WatchlistRowViewModel; bucketLabel: Record<string, string> }) {
    const context = row.signalContext ?? null;
    const priceDate = row.lastQuoteDate ?? null;
    const gap = buildCostGap({ held: row.hasHoldings, price: row.price, avgCost: row.avgCost });

    return (
        <section aria-label={`${row.name} 決策情境`} className="p-4 space-y-3 whitespace-normal break-words">
            <p data-testid="decision-headline" className="text-base font-bold">{describeHeadline(context, gap, priceDate)}</p>
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                {describeBasis(context, gap, { bucketLabel, priceDate }).map(({ label, value }) => (
                    <div key={label} className="min-w-0">
                        <dt className="text-xs text-muted-foreground">{label}</dt>
                        <dd className="text-sm">{value}</dd>
                    </div>
                ))}
            </dl>
            <p className="text-[11px] text-muted-foreground">
                整理每日快照的既有記錄，不是預測，也不是買賣建議。這裡的風險等級由候選分數換算，不是股價波動。
            </p>
        </section>
    );
}
