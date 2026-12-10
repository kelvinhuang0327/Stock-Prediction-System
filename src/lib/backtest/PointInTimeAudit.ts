/**
 * PointInTimeAudit.ts — per-feature point-in-time (PIT) / data-leakage audit.
 *
 * Complements the existing date-level AsOfDataGate (query layer, YYYY-MM-DD)
 * and the structural LeakageGatePlaceholder (forbidden-field scan): neither
 * checks that each individual feature used by a prediction was actually
 * knowable at prediction time. This module does exactly that check and
 * nothing else — it does not change any prediction, scoring, or backtest
 * semantics, and it never mutates its input.
 *
 * Rule (fail closed): for every prediction record, every feature must carry
 * a timestamp proving it was available no later than the prediction time:
 *
 *     feature.availableAt <= prediction.predictionTime
 *
 * A feature with a missing, unparseable, or timezone-ambiguous timestamp is
 * a violation, because PIT correctness cannot be proven for it.
 *
 * Accepted timestamp forms:
 *   - ISO 8601 datetime WITH timezone offset or "Z"
 *     (e.g. "2026-05-11T09:00:00+08:00"). Naive datetimes are rejected as
 *     ambiguous: without an offset the instant cannot be determined.
 *   - Date only, "YYYY-MM-DD" or "YYYYMMDD". Compared at day granularity:
 *     a feature dated the same day as the prediction passes, a later day
 *     fails. Intraday ordering within one day cannot be proven from
 *     date-only values — prefer full timestamps when available.
 *   - Epoch milliseconds (number).
 *
 * Feature timestamp field precedence: `availableAt` (when the value became
 * knowable — the PIT-correct field) wins over `publishedAt`, then
 * `observedAt`, then the generic `timestamp`. If `availableAt` is present
 * it is authoritative even when an earlier `observedAt` also exists:
 * data observed on day T but only published on T+2 was not usable on T.
 *
 * Not investment advice. Not a trading system.
 */

export type TimestampInput = string | number;

export interface FeatureObservation {
  name: string;
  /** When the feature value became knowable. Preferred PIT field. */
  availableAt?: TimestampInput;
  /** When the source published the value (fallback). */
  publishedAt?: TimestampInput;
  /** When the underlying event was observed (weaker fallback). */
  observedAt?: TimestampInput;
  /** Generic timestamp (last-resort fallback). */
  timestamp?: TimestampInput;
}

export interface PredictionRecord {
  id?: string;
  symbol?: string;
  predictionTime: TimestampInput;
  features: FeatureObservation[];
}

export type PitViolationKind =
  | 'future_feature'
  | 'missing_feature_timestamp'
  | 'invalid_feature_timestamp'
  | 'ambiguous_feature_timestamp'
  | 'invalid_prediction_time'
  | 'ambiguous_prediction_time';

export interface PitViolation {
  kind: PitViolationKind;
  recordIndex: number;
  recordId: string | null;
  symbol: string | null;
  featureName: string | null;
  predictionTime: string;
  featureTimestamp: string | null;
  /** Milliseconds the feature postdates the prediction (future_feature only). */
  excessMs: number | null;
  message: string;
}

export interface PitAuditReport {
  passed: boolean;
  checkedRecords: number;
  checkedFeatures: number;
  violations: PitViolation[];
  warnings: string[];
}

export class PointInTimeViolationError extends Error {
  readonly report: PitAuditReport;

  constructor(report: PitAuditReport) {
    const first = report.violations[0];
    super(
      `Point-in-time audit failed: ${report.violations.length} violation(s) ` +
        `across ${report.checkedRecords} record(s).` +
        (first ? ` First: ${first.message}` : ''),
    );
    this.name = 'PointInTimeViolationError';
    this.report = report;
  }
}

type ParsedTimestamp =
  | { ok: true; epochMs: number; dayOnly: boolean }
  | { ok: false; ambiguous: boolean };

const DATE_ONLY_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_ONLY_COMPACT = /^(\d{4})(\d{2})(\d{2})$/;
// ISO datetime; capture the timezone designator if present.
const ISO_DATETIME =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i;

/** Parses a timestamp input; date-only values map to UTC midnight of that day. */
export function parsePitTimestamp(input: TimestampInput): ParsedTimestamp {
  if (typeof input === 'number') {
    return Number.isFinite(input)
      ? { ok: true, epochMs: input, dayOnly: false }
      : { ok: false, ambiguous: false };
  }
  if (typeof input !== 'string') return { ok: false, ambiguous: false };
  const value = input.trim();

  const dateMatch = DATE_ONLY_ISO.exec(value) ?? DATE_ONLY_COMPACT.exec(value);
  if (dateMatch) {
    const [, y, m, d] = dateMatch;
    const epochMs = Date.UTC(Number(y), Number(m) - 1, Number(d));
    // Reject overflow dates such as 2026-02-31 silently rolling into March.
    const roundTrip = new Date(epochMs);
    if (
      roundTrip.getUTCFullYear() !== Number(y) ||
      roundTrip.getUTCMonth() !== Number(m) - 1 ||
      roundTrip.getUTCDate() !== Number(d)
    ) {
      return { ok: false, ambiguous: false };
    }
    return { ok: true, epochMs, dayOnly: true };
  }

  const datetimeMatch = ISO_DATETIME.exec(value);
  if (datetimeMatch) {
    if (!datetimeMatch[3]) {
      // No timezone designator: the instant is unknowable. Fail closed.
      return { ok: false, ambiguous: true };
    }
    const epochMs = Date.parse(value.replace(' ', 'T'));
    return Number.isNaN(epochMs)
      ? { ok: false, ambiguous: false }
      : { ok: true, epochMs, dayOnly: false };
  }

  return { ok: false, ambiguous: false };
}

const FEATURE_TIMESTAMP_FIELDS = [
  'availableAt',
  'publishedAt',
  'observedAt',
  'timestamp',
] as const;

function featureTimestamp(feature: FeatureObservation): TimestampInput | undefined {
  for (const field of FEATURE_TIMESTAMP_FIELDS) {
    const value = feature[field];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

/**
 * Audits prediction records for point-in-time correctness.
 * Pure and read-only: returns a report instead of throwing.
 */
export function auditPointInTime(records: PredictionRecord[]): PitAuditReport {
  const violations: PitViolation[] = [];
  const warnings: string[] = [];
  let checkedFeatures = 0;

  records.forEach((record, recordIndex) => {
    const base = {
      recordIndex,
      recordId: record.id ?? null,
      symbol: record.symbol ?? null,
      predictionTime: String(record.predictionTime),
    };
    const prediction = parsePitTimestamp(record.predictionTime);
    if (!prediction.ok) {
      violations.push({
        ...base,
        kind: prediction.ambiguous
          ? 'ambiguous_prediction_time'
          : 'invalid_prediction_time',
        featureName: null,
        featureTimestamp: null,
        excessMs: null,
        message:
          `record ${recordIndex}: predictionTime "${base.predictionTime}" is ` +
          (prediction.ambiguous
            ? 'a datetime without a timezone offset; its instant is ambiguous.'
            : 'not a parseable timestamp.'),
      });
      return;
    }

    if (!Array.isArray(record.features) || record.features.length === 0) {
      warnings.push(
        `record ${recordIndex}: no features listed; nothing to audit, ` +
          'so PIT correctness is unproven rather than verified.',
      );
      return;
    }

    for (const feature of record.features) {
      checkedFeatures += 1;
      const raw = featureTimestamp(feature);
      if (raw === undefined) {
        violations.push({
          ...base,
          kind: 'missing_feature_timestamp',
          featureName: feature.name,
          featureTimestamp: null,
          excessMs: null,
          message:
            `record ${recordIndex}: feature "${feature.name}" has no ` +
            'availableAt/publishedAt/observedAt/timestamp; PIT cannot be proven.',
        });
        continue;
      }
      const parsed = parsePitTimestamp(raw);
      if (!parsed.ok) {
        violations.push({
          ...base,
          kind: parsed.ambiguous
            ? 'ambiguous_feature_timestamp'
            : 'invalid_feature_timestamp',
          featureName: feature.name,
          featureTimestamp: String(raw),
          excessMs: null,
          message:
            `record ${recordIndex}: feature "${feature.name}" timestamp ` +
            `"${String(raw)}" is ` +
            (parsed.ambiguous
              ? 'a datetime without a timezone offset; its instant is ambiguous.'
              : 'not a parseable timestamp.'),
        });
        continue;
      }
      // Date-only values are compared at day granularity: a same-day feature
      // passes even if the prediction instant is earlier that day, because
      // intraday ordering cannot be proven either way from a bare date.
      const featureMs = parsed.epochMs;
      const predictionMs = prediction.dayOnly
        ? prediction.epochMs + 24 * 60 * 60 * 1000 - 1
        : prediction.epochMs;
      if (featureMs > predictionMs) {
        violations.push({
          ...base,
          kind: 'future_feature',
          featureName: feature.name,
          featureTimestamp: String(raw),
          excessMs: featureMs - predictionMs,
          message:
            `record ${recordIndex}: feature "${feature.name}" timestamp ` +
            `"${String(raw)}" is after predictionTime "${base.predictionTime}" ` +
            '(look-ahead / data leakage).',
        });
      }
    }
  });

  return {
    passed: violations.length === 0,
    checkedRecords: records.length,
    checkedFeatures,
    violations,
    warnings,
  };
}

/** Throwing variant for use as a backtest/pipeline gate. */
export function assertPointInTime(records: PredictionRecord[]): PitAuditReport {
  const report = auditPointInTime(records);
  if (!report.passed) throw new PointInTimeViolationError(report);
  return report;
}

/**
 * Normalizes CLI/file input into prediction records. Accepts a bare array,
 * or an object with a `records` or `predictions` array.
 */
export function parsePitAuditInput(input: unknown): PredictionRecord[] {
  const list = Array.isArray(input)
    ? input
    : input !== null && typeof input === 'object'
      ? ((input as { records?: unknown }).records ??
        (input as { predictions?: unknown }).predictions)
      : undefined;
  if (!Array.isArray(list)) {
    throw new Error(
      'PIT audit input must be a JSON array of prediction records, or an ' +
        'object with a "records" / "predictions" array.',
    );
  }
  return list as PredictionRecord[];
}
