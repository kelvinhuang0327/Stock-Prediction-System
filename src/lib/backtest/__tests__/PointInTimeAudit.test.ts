import {
  assertPointInTime,
  auditPointInTime,
  parsePitAuditInput,
  parsePitTimestamp,
  PointInTimeViolationError,
  type PredictionRecord,
} from '../PointInTimeAudit';

const PREDICTION_TIME = '2026-05-11T09:00:00+08:00';

function record(features: PredictionRecord['features']): PredictionRecord {
  return { id: 'r1', symbol: '2330', predictionTime: PREDICTION_TIME, features };
}

describe('auditPointInTime', () => {
  it('passes when every feature was available before the prediction', () => {
    const report = auditPointInTime([
      record([
        { name: 'close', availableAt: '2026-05-08T13:30:00+08:00' },
        { name: 'news', publishedAt: '2026-05-11T08:59:59+08:00' },
      ]),
    ]);
    expect(report.passed).toBe(true);
    expect(report.checkedRecords).toBe(1);
    expect(report.checkedFeatures).toBe(2);
    expect(report.violations).toEqual([]);
  });

  it('passes a feature available exactly at prediction time (<=)', () => {
    const report = auditPointInTime([
      record([{ name: 'open', availableAt: PREDICTION_TIME }]),
    ]);
    expect(report.passed).toBe(true);
  });

  it('flags a feature timestamped after the prediction as leakage', () => {
    const report = auditPointInTime([
      record([{ name: 'close', availableAt: '2026-05-11T13:30:00+08:00' }]),
    ]);
    expect(report.passed).toBe(false);
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0].kind).toBe('future_feature');
    expect(report.violations[0].featureName).toBe('close');
    expect(report.violations[0].excessMs).toBe(4.5 * 60 * 60 * 1000);
  });

  it('compares instants across timezones, not wall-clock strings', () => {
    // 01:30Z == 09:30+08:00, i.e. after the 09:00+08:00 prediction.
    const report = auditPointInTime([
      record([{ name: 'fx', availableAt: '2026-05-11T01:30:00Z' }]),
    ]);
    expect(report.violations[0]?.kind).toBe('future_feature');
  });

  it('treats availableAt as authoritative over an earlier observedAt', () => {
    // Observed Friday, only published after the prediction: not usable.
    const report = auditPointInTime([
      record([
        {
          name: 'monthlyRevenue',
          observedAt: '2026-05-08',
          availableAt: '2026-05-12T10:00:00+08:00',
        },
      ]),
    ]);
    expect(report.violations[0]?.kind).toBe('future_feature');
  });

  it('fails closed when a feature has no timestamp', () => {
    const report = auditPointInTime([record([{ name: 'rsi' }])]);
    expect(report.passed).toBe(false);
    expect(report.violations[0].kind).toBe('missing_feature_timestamp');
  });

  it('fails closed on a timezone-naive feature datetime', () => {
    const report = auditPointInTime([
      record([{ name: 'close', availableAt: '2026-05-11T08:00:00' }]),
    ]);
    expect(report.violations[0].kind).toBe('ambiguous_feature_timestamp');
  });

  it('fails closed on an unparseable feature timestamp', () => {
    const report = auditPointInTime([
      record([{ name: 'close', availableAt: 'next week' }]),
    ]);
    expect(report.violations[0].kind).toBe('invalid_feature_timestamp');
  });

  it('flags an invalid prediction time instead of auditing against it', () => {
    const report = auditPointInTime([
      { predictionTime: '2026-05-11 09:00', features: [{ name: 'x', availableAt: '2026-05-10' }] },
    ]);
    expect(report.passed).toBe(false);
    expect(report.violations[0].kind).toBe('ambiguous_prediction_time');
    expect(report.checkedFeatures).toBe(0);
  });

  it('compares date-only values at day granularity', () => {
    const sameDay = auditPointInTime([
      { predictionTime: '2026-05-11', features: [{ name: 'close', availableAt: '20260511' }] },
    ]);
    expect(sameDay.passed).toBe(true);

    const nextDay = auditPointInTime([
      { predictionTime: '2026-05-11', features: [{ name: 'close', availableAt: '2026-05-12' }] },
    ]);
    expect(nextDay.violations[0]?.kind).toBe('future_feature');
  });

  it('accepts epoch-millisecond timestamps', () => {
    const predictionMs = Date.parse(PREDICTION_TIME);
    const report = auditPointInTime([
      {
        predictionTime: predictionMs,
        features: [{ name: 'tick', timestamp: predictionMs - 1000 }],
      },
    ]);
    expect(report.passed).toBe(true);
  });

  it('warns (but passes) when a record lists no features', () => {
    const report = auditPointInTime([record([])]);
    expect(report.passed).toBe(true);
    expect(report.warnings).toHaveLength(1);
  });

  it('does not mutate its input', () => {
    const input = [record([{ name: 'close', availableAt: '2026-05-12' }])];
    const snapshot = JSON.stringify(input);
    auditPointInTime(input);
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});

describe('assertPointInTime', () => {
  it('returns the report when clean and throws with the report when not', () => {
    expect(assertPointInTime([record([{ name: 'a', availableAt: '2026-05-10' }])]).passed).toBe(true);
    try {
      assertPointInTime([record([{ name: 'a', availableAt: '2026-05-12' }])]);
      throw new Error('expected assertPointInTime to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(PointInTimeViolationError);
      expect((error as PointInTimeViolationError).report.violations).toHaveLength(1);
    }
  });
});

describe('parsePitTimestamp', () => {
  it('rejects overflow dates instead of rolling them over', () => {
    expect(parsePitTimestamp('2026-02-31')).toEqual({ ok: false, ambiguous: false });
  });

  it('marks naive datetimes ambiguous and offset datetimes valid', () => {
    expect(parsePitTimestamp('2026-05-11T09:00:00')).toEqual({ ok: false, ambiguous: true });
    expect(parsePitTimestamp('2026-05-11T09:00:00+08:00').ok).toBe(true);
  });
});

describe('parsePitAuditInput', () => {
  const one = [{ predictionTime: '2026-05-11', features: [] }];

  it('accepts a bare array and records/predictions wrappers', () => {
    expect(parsePitAuditInput(one)).toEqual(one);
    expect(parsePitAuditInput({ records: one })).toEqual(one);
    expect(parsePitAuditInput({ predictions: one })).toEqual(one);
  });

  it('rejects other shapes', () => {
    expect(() => parsePitAuditInput({ rows: one })).toThrow(/records/);
    expect(() => parsePitAuditInput('nope')).toThrow(/records/);
  });
});
