/**
 * PitFalsePositiveEvaluation.ts — measures how often the PIT signal audit
 * (auditBacktestSignals) flags bar series that are known to be clean, i.e.
 * the false-positive rate that `pitAuditMode: 'enforce'` would turn into
 * hard failures if it became the default.
 *
 * A "false positive" here is a labeled-clean series (chronological bars in
 * a supported date format, as produced by the /api/backtest/validate route,
 * which orders quotes by date ascending) that the audit still flags.
 * Labeled-violating series measure the opposite error: leakage the audit
 * fails to catch (false negatives).
 *
 * Pure and read-only: it runs the existing audit over synthetic PriceBars
 * built from the supplied dates and never mutates its input or any
 * prediction/scoring logic. See docs/POINT_IN_TIME_AUDIT.md.
 */
import {
  auditBacktestSignals,
  type PriceBar,
} from './StrategyBacktestEngine';

export interface LabeledBarSeries {
  name: string;
  /** Bar dates in the order a caller would pass them to the backtest. */
  dates: string[];
  /** Ground truth: true when the series really contains look-ahead data. */
  expectViolation: boolean;
}

export type PitEvaluationOutcome =
  | 'true_positive'
  | 'false_positive'
  | 'true_negative'
  | 'false_negative';

export interface PitSeriesEvaluation {
  name: string;
  bars: number;
  expectViolation: boolean;
  flagged: boolean;
  violationCount: number;
  violationKinds: Record<string, number>;
  outcome: PitEvaluationOutcome;
}

export interface PitFalsePositiveReport {
  seriesCount: number;
  barCount: number;
  cleanSeries: number;
  violatingSeries: number;
  truePositives: number;
  falsePositives: number;
  trueNegatives: number;
  falseNegatives: number;
  /** FP / clean series; null when there are no clean series to judge. */
  falsePositiveRate: number | null;
  /** FN / violating series; null when there are no violating series. */
  falseNegativeRate: number | null;
  /** Violation-kind counts across false-positive series only. */
  falsePositiveKinds: Record<string, number>;
  evaluations: PitSeriesEvaluation[];
}

function barsFromDates(dates: string[]): PriceBar[] {
  return dates.map((date) => ({
    date,
    open: 100,
    high: 102,
    low: 98,
    close: 100,
    volume: 200_000,
  }));
}

export function evaluatePitFalsePositives(
  series: LabeledBarSeries[],
): PitFalsePositiveReport {
  const evaluations: PitSeriesEvaluation[] = series.map((entry) => {
    const report = auditBacktestSignals(barsFromDates(entry.dates));
    const flagged = !report.passed;
    const violationKinds: Record<string, number> = {};
    for (const violation of report.violations) {
      violationKinds[violation.kind] =
        (violationKinds[violation.kind] ?? 0) + 1;
    }
    const outcome: PitEvaluationOutcome = entry.expectViolation
      ? flagged
        ? 'true_positive'
        : 'false_negative'
      : flagged
        ? 'false_positive'
        : 'true_negative';
    return {
      name: entry.name,
      bars: entry.dates.length,
      expectViolation: entry.expectViolation,
      flagged,
      violationCount: report.violations.length,
      violationKinds,
      outcome,
    };
  });

  const count = (outcome: PitEvaluationOutcome) =>
    evaluations.filter((e) => e.outcome === outcome).length;
  const truePositives = count('true_positive');
  const falsePositives = count('false_positive');
  const trueNegatives = count('true_negative');
  const falseNegatives = count('false_negative');
  const cleanSeries = trueNegatives + falsePositives;
  const violatingSeries = truePositives + falseNegatives;

  const falsePositiveKinds: Record<string, number> = {};
  for (const evaluation of evaluations) {
    if (evaluation.outcome !== 'false_positive') continue;
    for (const [kind, n] of Object.entries(evaluation.violationKinds)) {
      falsePositiveKinds[kind] = (falsePositiveKinds[kind] ?? 0) + n;
    }
  }

  return {
    seriesCount: evaluations.length,
    barCount: evaluations.reduce((sum, e) => sum + e.bars, 0),
    cleanSeries,
    violatingSeries,
    truePositives,
    falsePositives,
    trueNegatives,
    falseNegatives,
    falsePositiveRate:
      cleanSeries === 0 ? null : falsePositives / cleanSeries,
    falseNegativeRate:
      violatingSeries === 0 ? null : falseNegatives / violatingSeries,
    falsePositiveKinds,
    evaluations,
  };
}

/** Deterministic weekday dates (Mon-Fri) starting 2025-01-06, ISO format. */
function weekdayDates(count: number, compact = false): string[] {
  const dates: string[] = [];
  const cursor = new Date(Date.UTC(2025, 0, 6));
  while (dates.length < count) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      const iso = cursor.toISOString().slice(0, 10);
      dates.push(compact ? iso.replace(/-/g, '') : iso);
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

/**
 * Built-in labeled corpora: clean series in every date shape a legitimate
 * caller may pass, plus violating series the audit must keep catching.
 * Used by scripts/measure-pit-false-positives.ts and the unit tests.
 */
export function buildSyntheticPitCorpora(): LabeledBarSeries[] {
  const isoYear = weekdayDates(250);
  const futureDated = weekdayDates(60);
  futureDated[10] = '2025-06-02'; // later bars see a future-dated bar

  return [
    // ── Clean: enforce must not block any of these ──
    { name: 'clean:iso-weekdays-250', dates: isoYear, expectViolation: false },
    {
      name: 'clean:compact-yyyymmdd-250',
      dates: weekdayDates(250, true),
      expectViolation: false,
    },
    {
      name: 'clean:mixed-iso-and-compact',
      dates: ['20250102', '2025-01-03', '20250106', '2025-01-07'],
      expectViolation: false,
    },
    {
      name: 'clean:leap-day-and-year-boundary',
      dates: ['2024-02-28', '2024-02-29', '2024-03-01', '2024-12-31', '2025-01-02'],
      expectViolation: false,
    },
    {
      name: 'clean:duplicate-same-day',
      dates: ['2025-01-02', '2025-01-02', '2025-01-03'],
      expectViolation: false,
    },
    {
      name: 'clean:datetime-with-timezone',
      dates: [
        '2025-01-02T13:30:00+08:00',
        '2025-01-03T13:30:00+08:00',
        '2025-01-06T05:30:00Z',
      ],
      expectViolation: false,
    },
    { name: 'clean:single-bar', dates: ['2025-01-02'], expectViolation: false },
    { name: 'clean:empty', dates: [], expectViolation: false },

    // ── Violating: enforce must keep blocking these ──
    { name: 'violating:future-dated-bar', dates: futureDated, expectViolation: true },
    {
      name: 'violating:descending-order',
      dates: [...weekdayDates(30)].reverse(),
      expectViolation: true,
    },
    {
      name: 'violating:invalid-calendar-date',
      dates: ['2025-02-27', '2025-02-31', '2025-03-03'],
      expectViolation: true,
    },
    {
      name: 'violating:naive-datetime-no-timezone',
      dates: ['2025-01-02T13:30:00', '2025-01-03T13:30:00'],
      expectViolation: true,
    },
    {
      name: 'violating:unparseable-date',
      dates: ['2025-01-02', 'not-a-date', '2025-01-06'],
      expectViolation: true,
    },
  ];
}
