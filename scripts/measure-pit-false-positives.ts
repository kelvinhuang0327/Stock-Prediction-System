#!/usr/bin/env ts-node
/**
 * measure-pit-false-positives.ts — measures the PIT audit false-positive
 * rate that `pitAuditMode: 'enforce'` would turn into hard failures.
 *
 * Usage:
 *   npm run audit:pit-false-positives                  # synthetic corpora
 *   npm run audit:pit-false-positives -- series.json   # labeled / clean series
 *   npm run audit:pit-false-positives -- series.json --verbose
 *
 * Input JSON is either an array of labeled series
 *   [{ "name": "2330", "dates": ["2025-01-02", ...], "expectViolation": false }]
 * or an object mapping series names to date arrays, treated as clean
 * (e.g. per-stock quote dates exported from the database in the ascending
 * order the /api/backtest/validate route queries them):
 *   { "2330": ["2025-01-02", ...], "2317": [...] }
 *
 * Prints the measurement as JSON. Exit codes: 0 = false-positive rate at or
 * below --max-false-positive-rate (default 0), 1 = above it,
 * 2 = usage / unreadable input. Read-only.
 * See docs/POINT_IN_TIME_AUDIT.md.
 */
import { readFileSync } from 'fs';
import {
  buildSyntheticPitCorpora,
  evaluatePitFalsePositives,
  type LabeledBarSeries,
} from '../src/lib/backtest/PitFalsePositiveEvaluation';

function parseSeriesInput(input: unknown): LabeledBarSeries[] {
  if (Array.isArray(input)) {
    return input.map((entry, index) => {
      const e = entry as Partial<LabeledBarSeries>;
      if (!Array.isArray(e.dates)) {
        throw new Error(`series[${index}] has no "dates" array`);
      }
      return {
        name: typeof e.name === 'string' ? e.name : `series-${index}`,
        dates: e.dates.map(String),
        expectViolation: e.expectViolation === true,
      };
    });
  }
  if (input !== null && typeof input === 'object') {
    return Object.entries(input as Record<string, unknown>).map(
      ([name, dates]) => {
        if (!Array.isArray(dates)) {
          throw new Error(`series "${name}" is not a date array`);
        }
        return { name, dates: dates.map(String), expectViolation: false };
      },
    );
  }
  throw new Error('input must be a labeled-series array or a name->dates object');
}

function main(argv: string[]): number {
  const args = argv.slice(2);
  const verbose = args.includes('--verbose');
  const thresholdArg = args.find((a) => a.startsWith('--max-false-positive-rate='));
  const maxRate = thresholdArg
    ? Number(thresholdArg.split('=')[1])
    : 0;
  if (!Number.isFinite(maxRate) || maxRate < 0 || maxRate > 1) {
    console.error('usage: --max-false-positive-rate=<0..1>');
    return 2;
  }
  const path = args.find((a) => !a.startsWith('--'));

  let series: LabeledBarSeries[];
  if (!path) {
    series = buildSyntheticPitCorpora();
  } else {
    try {
      series = parseSeriesInput(JSON.parse(readFileSync(path, 'utf8')));
    } catch (error) {
      console.error(`invalid input: ${(error as Error).message}`);
      return 2;
    }
  }

  const report = evaluatePitFalsePositives(series);
  const { evaluations, ...summary } = report;
  console.log(
    JSON.stringify(
      verbose ? report : { ...summary, falsePositiveSeries: evaluations
        .filter((e) => e.outcome === 'false_positive')
        .map((e) => e.name) },
      null,
      2,
    ),
  );
  return (report.falsePositiveRate ?? 0) <= maxRate ? 0 : 1;
}

process.exit(main(process.argv));
