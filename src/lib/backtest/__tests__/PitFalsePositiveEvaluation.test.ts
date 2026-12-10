import {
  buildSyntheticPitCorpora,
  evaluatePitFalsePositives,
} from '../PitFalsePositiveEvaluation';

describe('PitFalsePositiveEvaluation', () => {
  it('synthetic corpora: no false positives, no false negatives', () => {
    const report = evaluatePitFalsePositives(buildSyntheticPitCorpora());

    expect(report.cleanSeries).toBe(8);
    expect(report.violatingSeries).toBe(5);
    expect(report.falsePositives).toBe(0);
    expect(report.falsePositiveRate).toBe(0);
    expect(report.falsePositiveKinds).toEqual({});
    expect(report.falseNegatives).toBe(0);
    expect(report.falseNegativeRate).toBe(0);
    expect(report.truePositives).toBe(5);
    expect(report.trueNegatives).toBe(8);
  });

  it('classifies each outcome and counts violation kinds', () => {
    const report = evaluatePitFalsePositives([
      {
        name: 'clean-sorted',
        dates: ['2025-01-02', '2025-01-03'],
        expectViolation: false,
      },
      {
        // Labeled clean but actually unsorted: counted as false positive
        // against the label, with its violation kinds recorded.
        name: 'mislabeled-unsorted',
        dates: ['2025-01-03', '2025-01-02'],
        expectViolation: false,
      },
      {
        name: 'violating-unsorted',
        dates: ['2025-01-03', '2025-01-02'],
        expectViolation: true,
      },
    ]);

    expect(report.seriesCount).toBe(3);
    expect(report.barCount).toBe(6);
    expect(report.trueNegatives).toBe(1);
    expect(report.falsePositives).toBe(1);
    expect(report.falsePositiveRate).toBe(0.5);
    expect(report.falsePositiveKinds).toEqual({ future_feature: 2 });
    expect(report.truePositives).toBe(1);
    expect(report.falseNegativeRate).toBe(0);
    expect(report.evaluations.map((e) => e.outcome)).toEqual([
      'true_negative',
      'false_positive',
      'true_positive',
    ]);
  });

  it('rates are null when a class has no series', () => {
    const cleanOnly = evaluatePitFalsePositives([
      { name: 'a', dates: ['2025-01-02'], expectViolation: false },
    ]);
    expect(cleanOnly.falsePositiveRate).toBe(0);
    expect(cleanOnly.falseNegativeRate).toBeNull();

    const empty = evaluatePitFalsePositives([]);
    expect(empty.falsePositiveRate).toBeNull();
    expect(empty.falseNegativeRate).toBeNull();
  });
});
