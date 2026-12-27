import type { PeriodReview } from '@/lib/portfolio/periodReview';

export interface AttentionItem {
    stockId: string;
    name: string;
    /** Held today. */
    held: boolean;
    reasons: string[];
}

export interface WeeklyReview extends PeriodReview {
    /** Current price alerts and fundamental risk levels, not those of the reviewed week. */
    attention: AttentionItem[];
    /** Held stocks whose fundamental risk is unknown (ETFs, or too little data). */
    unknownRisk: string[];
}
