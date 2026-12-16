import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import { auditPointInTime } from '../PointInTimeAudit';
import {
  PIT_ENTRY_POINT_COVERAGE,
  summarizePitCoverage,
  summarizePitEntryPointCoverage,
} from '../PitCoverageReport';

const T = '2026-05-11T09:00:00+08:00';
const BEFORE = '2026-05-08T13:30:00+08:00';
const AFTER = '2026-05-12T13:30:00+08:00';

describe('summarizePitCoverage', () => {
  it('reports null coverage when nothing ran, not 100%', () => {
    const summary = summarizePitCoverage([]);
    expect(summary.recordCoverageRate).toBeNull();
    expect(summary.checkedRecords).toBe(0);
  });

  it('counts records without features as unproven, not covered', () => {
    const report = auditPointInTime([
      { predictionTime: T, features: [{ name: 'close', availableAt: BEFORE }] },
      { predictionTime: T, features: [] },
    ]);
    const summary = summarizePitCoverage([report]);
    expect(summary.checkedRecords).toBe(2);
    expect(summary.auditableRecords).toBe(1);
    expect(summary.unprovenRecords).toBe(1);
    expect(summary.recordCoverageRate).toBe(0.5);
  });

  it('excludes records with an unparseable predictionTime from auditable', () => {
    const report = auditPointInTime([
      { predictionTime: 'not-a-time', features: [{ name: 'close', availableAt: BEFORE }] },
      { predictionTime: T, features: [{ name: 'close', availableAt: BEFORE }] },
    ]);
    const summary = summarizePitCoverage([report]);
    expect(summary.auditableRecords).toBe(1);
    expect(summary.violationsByKind.invalid_prediction_time).toBe(1);
  });

  it('aggregates violations by kind across reports', () => {
    const a = auditPointInTime([
      { predictionTime: T, features: [{ name: 'rev', availableAt: AFTER }] },
    ]);
    const b = auditPointInTime([
      { predictionTime: T, features: [{ name: 'rev' }] },
      { predictionTime: T, features: [{ name: 'close', availableAt: BEFORE }] },
    ]);
    const summary = summarizePitCoverage([a, b]);
    expect(summary.reports).toBe(2);
    expect(summary.passedReports).toBe(0);
    expect(summary.checkedFeatures).toBe(3);
    expect(summary.totalViolations).toBe(2);
    expect(summary.violationsByKind).toEqual({
      future_feature: 1,
      missing_feature_timestamp: 1,
    });
  });
});

describe('PIT entry-point registry', () => {
  it('summarizes enforce coverage with an explicit denominator', () => {
    const coverage = summarizePitEntryPointCoverage();
    expect(coverage.total).toBe(PIT_ENTRY_POINT_COVERAGE.length);
    expect(coverage.enforce + coverage.reportOnly + coverage.uncovered).toBe(
      coverage.total,
    );
    expect(coverage.enforceRate).toBeCloseTo(coverage.enforce / coverage.total);
  });

  /**
   * Anti-staleness check: every registered entry point must still exist,
   * 'enforce' paths must still reference the PIT audit, and non-enforce
   * paths must still lack it. Wiring PIT into a new entry point fails
   * here until the registry and docs/PIT_COVERAGE_REPORT.md are updated.
   */
  it('matches the tracked tree', () => {
    const tracked = new Set(
      execSync('git ls-files -z', {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      })
        .split('\0')
        .filter(Boolean),
    );
    for (const entry of PIT_ENTRY_POINT_COVERAGE) {
      expect(tracked.has(entry.path)).toBe(true);
      const content = readFileSync(entry.path, 'utf8');
      const referencesPit =
        content.includes('PointInTimeAudit') || content.includes('pitAudit');
      if (entry.status === 'enforce') {
        expect({ path: entry.path, referencesPit }).toEqual({
          path: entry.path,
          referencesPit: true,
        });
      } else {
        expect({ path: entry.path, referencesPit }).toEqual({
          path: entry.path,
          referencesPit: false,
        });
      }
    }
  });
});
