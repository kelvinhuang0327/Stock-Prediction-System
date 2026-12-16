/**
 * PitCoverageReport.ts — coverage reporting for the point-in-time audit.
 *
 * PointInTimeAudit answers "did this prediction use future data?". This
 * module answers the prior question: "how much of what we ran was actually
 * audited, and which backtest entry points are not audited at all?".
 *
 * Two parts, both pure and read-only:
 *   1. summarizePitCoverage(): aggregates PitAuditReports (e.g. one per
 *      backtest run / symbol) into record- and feature-level coverage.
 *      A record with no features listed is *unproven*, not covered: the
 *      audit had nothing to check, so it must not inflate coverage.
 *   2. PIT_ENTRY_POINT_COVERAGE: the reviewed inventory of backtest /
 *      walk-forward entry points and whether the PIT audit guards them.
 *      The companion test re-checks this registry against the tracked
 *      tree, so wiring PIT into a new entry point (or removing it) fails
 *      the test until this registry and docs/PIT_COVERAGE_REPORT.md are
 *      updated. That is deliberate: coverage claims must not go stale.
 *
 * Coverage here proves only that timestamps were checked for consistency;
 * it does not prove the timestamps themselves are truthful (see
 * docs/POINT_IN_TIME_AUDIT.md, "限制").
 */

import type { PitAuditReport, PitViolationKind } from './PointInTimeAudit';

export interface PitCoverageSummary {
  /** Number of audit reports aggregated (e.g. backtest runs). */
  reports: number;
  /** Reports with zero violations. */
  passedReports: number;
  checkedRecords: number;
  checkedFeatures: number;
  /**
   * Records that carried at least one feature and were therefore actually
   * auditable. Derived as checkedRecords minus records the audit could
   * not check (no features, or an unparseable predictionTime).
   */
  auditableRecords: number;
  /** Records with no features listed: PIT unproven, counted as uncovered. */
  unprovenRecords: number;
  /** auditableRecords / checkedRecords, or null when no records ran. */
  recordCoverageRate: number | null;
  totalViolations: number;
  violationsByKind: Partial<Record<PitViolationKind, number>>;
  warnings: number;
}

const NO_FEATURES_WARNING = 'no features listed';

/**
 * Aggregates audit reports into one coverage summary. Pure: inputs are
 * never mutated. An empty input yields null coverage rather than a
 * misleading 100%.
 */
export function summarizePitCoverage(
  reports: readonly PitAuditReport[],
): PitCoverageSummary {
  const violationsByKind: Partial<Record<PitViolationKind, number>> = {};
  let passedReports = 0;
  let checkedRecords = 0;
  let checkedFeatures = 0;
  let unprovenRecords = 0;
  let unauditableRecords = 0;
  let totalViolations = 0;
  let warnings = 0;

  for (const report of reports) {
    if (report.passed) passedReports += 1;
    checkedRecords += report.checkedRecords;
    checkedFeatures += report.checkedFeatures;
    totalViolations += report.violations.length;
    warnings += report.warnings.length;
    unprovenRecords += report.warnings.filter((w) =>
      w.includes(NO_FEATURES_WARNING),
    ).length;
    // A record whose predictionTime cannot be parsed is rejected before
    // any feature is checked; it is not auditable either.
    const badPredictionTimes = new Set(
      report.violations
        .filter(
          (v) =>
            v.kind === 'invalid_prediction_time' ||
            v.kind === 'ambiguous_prediction_time',
        )
        .map((v) => v.recordIndex),
    );
    unauditableRecords += badPredictionTimes.size;
    for (const violation of report.violations) {
      violationsByKind[violation.kind] =
        (violationsByKind[violation.kind] ?? 0) + 1;
    }
  }

  const auditableRecords = Math.max(
    0,
    checkedRecords - unprovenRecords - unauditableRecords,
  );

  return {
    reports: reports.length,
    passedReports,
    checkedRecords,
    checkedFeatures,
    auditableRecords,
    unprovenRecords,
    recordCoverageRate:
      checkedRecords === 0 ? null : auditableRecords / checkedRecords,
    totalViolations,
    violationsByKind,
    warnings,
  };
}

export type PitCoverageStatus =
  /** PIT audit runs and fails closed by default. */
  | 'enforce'
  /** PIT audit runs but only reports; or a weaker date-level gate only. */
  | 'report-only'
  /** No PIT feature-timestamp audit on this path. */
  | 'uncovered';

export interface PitEntryPoint {
  /** Repository-relative path of the entry point. */
  path: string;
  /** What a caller reaches through this path. */
  description: string;
  status: PitCoverageStatus;
  /** Evidence / caveat, kept in sync with docs/PIT_COVERAGE_REPORT.md. */
  note: string;
}

/**
 * Reviewed 2026-12-16 against main 7e2d4df. Denominator for the headline
 * coverage figure in docs/PIT_COVERAGE_REPORT.md: these 7 entry points.
 */
export const PIT_ENTRY_POINT_COVERAGE: readonly PitEntryPoint[] = [
  {
    path: 'src/lib/backtest/StrategyBacktestEngine.ts',
    description: 'runBacktest + buyAndHoldBenchmark (core engine)',
    status: 'enforce',
    note: "pitAuditMode defaults to 'enforce'; 'report' is an explicit opt-out. Bar-date granularity only.",
  },
  {
    path: 'src/app/api/backtest/validate/route.ts',
    description: 'POST /api/backtest/validate',
    status: 'enforce',
    note: 'Delegates to StrategyBacktestEngine and surfaces metadata.pitAudit in the response.',
  },
  {
    path: 'src/app/api/stocks/backtest/route.ts',
    description: 'Per-stock backtest API (own runBacktest implementation)',
    status: 'report-only',
    note: 'Uses AsOfDataGate resolveAsOfDate (query-layer date cutoff) but no per-feature PIT audit.',
  },
  {
    path: 'src/lib/services/DoublingBacktestService.ts',
    description: 'Doubling backtest service behind /api/strategy/backtest',
    status: 'uncovered',
    note: 'No PointInTimeAudit or AsOfDataGate reference.',
  },
  {
    path: 'src/lib/signals/WalkForwardValidator.ts',
    description: 'Walk-forward signal validation behind /api/signals/walkforward',
    status: 'uncovered',
    note: 'No PointInTimeAudit or AsOfDataGate reference.',
  },
  {
    path: 'src/lib/backtest/WalkForwardEngine.ts',
    description: 'Portfolio walk-forward skeleton (T-05B)',
    status: 'uncovered',
    note: 'Skeleton/safety-contract output; no PIT audit of candidate snapshots.',
  },
  {
    path: 'src/lib/backtest/BacktestRunner.ts',
    description: 'Standalone backtest runner (npm run backtest)',
    status: 'report-only',
    note: 'fetchPointInTimeData names an as-of fetch, but results are not passed through PointInTimeAudit.',
  },
];

export interface PitEntryPointCoverage {
  total: number;
  enforce: number;
  reportOnly: number;
  uncovered: number;
  /** enforce / total — the only status that fails closed. */
  enforceRate: number;
}

export function summarizePitEntryPointCoverage(
  entryPoints: readonly PitEntryPoint[] = PIT_ENTRY_POINT_COVERAGE,
): PitEntryPointCoverage {
  const enforce = entryPoints.filter((e) => e.status === 'enforce').length;
  const reportOnly = entryPoints.filter(
    (e) => e.status === 'report-only',
  ).length;
  const uncovered = entryPoints.filter((e) => e.status === 'uncovered').length;
  return {
    total: entryPoints.length,
    enforce,
    reportOnly,
    uncovered,
    enforceRate: entryPoints.length === 0 ? 0 : enforce / entryPoints.length,
  };
}
