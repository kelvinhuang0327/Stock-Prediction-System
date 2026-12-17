import { readFileSync } from 'fs';
import {
  assessTimestampProvenance,
  classifyBackfill,
  DATA_SOURCE_TIMESTAMP_PROFILES,
  parseProvenanceTimestamp,
  summarizeTimestampProfiles,
  type TimestampProvenanceInput,
} from '../TimestampProvenance';

const HOUR = 3_600_000;

describe('assessTimestampProvenance（表格驅動）', () => {
  const cases: Array<{
    name: string;
    input: TimestampProvenanceInput;
    grade: string;
    publicationLagMs: number | null;
    captureDelayMs: number | null;
    anomalies: string[];
  }> = [
    {
      name: '新聞型：published + ingested 齊全，effective 取較晚的 ingested',
      input: {
        observedAt: '2026-05-08T13:30:00+08:00',
        publishedAt: '2026-05-08T16:00:00+08:00',
        ingestedAt: '2026-05-08T16:05:00+08:00',
      },
      grade: 'explicit_published',
      publicationLagMs: 2.5 * HOUR,
      captureDelayMs: 5 * 60_000,
      anomalies: [],
    },
    {
      name: 'T86 型：published 為規則推定',
      input: {
        observedAt: '2026-05-08',
        publishedAt: '2026-05-08T17:30:00+08:00',
        publishedAtInferred: true,
        ingestedAt: '2026-05-08T18:00:00+08:00',
      },
      grade: 'inferred_published',
      publicationLagMs: 9.5 * HOUR,
      captureDelayMs: 30 * 60_000,
      anomalies: [],
    },
    {
      name: '只有 createdAt：ingestion_only，lag/delay 不可量測',
      input: { observedAt: '2026-05-08', ingestedAt: '2026-05-09T01:00:00Z' },
      grade: 'ingestion_only',
      publicationLagMs: null,
      captureDelayMs: null,
      anomalies: [],
    },
    {
      name: '全缺：missing，effective 為 null（fail closed）',
      input: {},
      grade: 'missing',
      publicationLagMs: null,
      captureDelayMs: null,
      anomalies: [],
    },
    {
      name: 'ingested 早於 published：異常，captureDelay 為負照實回報',
      input: {
        publishedAt: '2026-05-08T16:00:00+08:00',
        ingestedAt: '2026-05-08T15:00:00+08:00',
      },
      grade: 'explicit_published',
      publicationLagMs: null,
      captureDelayMs: -HOUR,
      anomalies: ['ingested_before_published'],
    },
    {
      name: 'published 早於 observed：異常',
      input: {
        observedAt: '2026-05-08T16:00:00+08:00',
        publishedAt: '2026-05-08T13:30:00+08:00',
      },
      grade: 'explicit_published',
      publicationLagMs: -2.5 * HOUR,
      captureDelayMs: null,
      anomalies: ['published_before_observed'],
    },
    {
      name: '無時區 datetime：ambiguous，不猜時區、降級 ingestion_only',
      input: { publishedAt: '2026-05-08T16:00:00', ingestedAt: '2026-05-08T09:00:00Z' },
      grade: 'ingestion_only',
      publicationLagMs: null,
      captureDelayMs: null,
      anomalies: ['ambiguous_timestamp'],
    },
    {
      name: '溢位日期 2026-02-31：invalid',
      input: { publishedAt: '2026-02-31' },
      grade: 'missing',
      publicationLagMs: null,
      captureDelayMs: null,
      anomalies: ['invalid_timestamp'],
    },
  ];

  it.each(cases)('$name', ({ input, grade, publicationLagMs, captureDelayMs, anomalies }) => {
    const result = assessTimestampProvenance(input);
    expect(result.grade).toBe(grade);
    expect(result.publicationLagMs).toBe(publicationLagMs);
    expect(result.captureDelayMs).toBe(captureDelayMs);
    expect(result.anomalies).toEqual(anomalies);
  });

  it('effectiveAvailableAt = max(published, ingested)，不是 published 本身', () => {
    const result = assessTimestampProvenance({
      publishedAt: '2026-05-08T16:00:00+08:00',
      ingestedAt: '2026-05-11T09:00:00+08:00',
    });
    expect(result.effectiveAvailableAtMs).toBe(Date.parse('2026-05-11T09:00:00+08:00'));
  });
});

describe('parseProvenanceTimestamp', () => {
  it.each([
    ['20260508', Date.UTC(2026, 4, 8)],
    ['2026-05-08', Date.UTC(2026, 4, 8)],
    [1_700_000_000_000, 1_700_000_000_000],
  ])('接受 %s', (value, ms) => {
    expect(parseProvenanceTimestamp(value as string)).toEqual({ ms });
  });

  it.each([null, undefined, ''])('缺值 %s 回 null', (value) => {
    expect(parseProvenanceTimestamp(value as null)).toBeNull();
  });
});

describe('classifyBackfill（回填不捏造精確時間）', () => {
  it.each([
    [{ hasExplicitPublishedAt: true, hasInferenceRule: true, hasIngestedAt: true }, 'keep_explicit'],
    [{ hasExplicitPublishedAt: false, hasInferenceRule: true, hasIngestedAt: true }, 'infer_by_rule_marked'],
    [
      { hasExplicitPublishedAt: false, hasInferenceRule: false, hasIngestedAt: true },
      'ingestion_only_fail_closed_for_publication',
    ],
    [{ hasExplicitPublishedAt: false, hasInferenceRule: false, hasIngestedAt: false }, 'unknown_fail_closed'],
  ])('%o -> %s', (input, action) => {
    expect(classifyBackfill(input)).toBe(action);
  });
});

describe('DATA_SOURCE_TIMESTAMP_PROFILES anti-staleness（對照 prisma/schema.prisma）', () => {
  const schema = readFileSync('prisma/schema.prisma', 'utf8');

  function modelBlock(model: string): string {
    const match = new RegExp(`^model ${model} \\{([\\s\\S]*?)^\\}`, 'm').exec(schema);
    if (!match) throw new Error(`model ${model} not in schema`);
    return match[1];
  }

  it('登記的每個欄位都真的存在於 schema', () => {
    for (const profile of DATA_SOURCE_TIMESTAMP_PROFILES) {
      const block = modelBlock(profile.model);
      for (const field of [profile.observedField, profile.publishedField, profile.ingestedField]) {
        if (field !== null) {
          expect(block).toMatch(new RegExp(`^\\s+${field}\\s`, 'm'));
        }
      }
    }
  });

  it('grade 與 publishedField 一致：無 published 欄位不得宣稱 explicit/inferred', () => {
    for (const profile of DATA_SOURCE_TIMESTAMP_PROFILES) {
      if (profile.publishedField === null) {
        expect(['ingestion_only', 'missing']).toContain(profile.grade);
      } else {
        expect(['explicit_published', 'inferred_published']).toContain(profile.grade);
      }
    }
  });

  it('summary 分母 = 登記模型數', () => {
    const summary = summarizeTimestampProfiles();
    expect(summary.total).toBe(DATA_SOURCE_TIMESTAMP_PROFILES.length);
    expect(
      summary.explicit_published +
        summary.inferred_published +
        summary.ingestion_only +
        summary.missing,
    ).toBe(summary.total);
  });
});
