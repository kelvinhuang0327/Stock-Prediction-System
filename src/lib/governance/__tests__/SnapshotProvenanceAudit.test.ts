import {
  classifyArtifactPath,
  classifySnapshotProvenance,
  summarizeSnapshotProvenance,
} from '../SnapshotProvenanceAudit';

describe('classifySnapshotProvenance（表格驅動）', () => {
  const cases: Array<{
    name: string;
    content: unknown;
    level: string;
    commit: string | null;
  }> = [
    {
      name: 'full：commit + generatedAt + generator 齊全',
      content: {
        producingCommit: 'e046c59',
        generatedAt: '2026-12-16T21:00:00+08:00',
        generator: 'scripts/audit-snapshot-provenance.ts',
      },
      level: 'full',
      commit: 'e046c59',
    },
    {
      name: 'partial：只有 generatedAt（多數既有產物形狀）',
      content: { generatedAt: '2026-05-08T16:00:00+08:00', results: [] },
      level: 'partial',
      commit: null,
    },
    {
      name: 'none：無任何溯源欄位',
      content: { sharpe: 1.2, trades: 42 },
      level: 'none',
      commit: null,
    },
    {
      name: 'sha256 內容雜湊不是 producing commit，不得誤計',
      content: { sha256: 'a'.repeat(64), generated_at: '2026-05-08T00:00:00Z' },
      level: 'partial',
      commit: null,
    },
    {
      name: 'commit 值非 hex sha（例：訊息文字）不計',
      content: { commit: 'committed', generatedAt: '2026-05-08T00:00:00Z' },
      level: 'partial',
      commit: null,
    },
    {
      name: '巢狀 metadata 內的 commit 可被找到',
      content: { metadata: { gitCommit: '0123456789abcdef' }, data: [1, 2, 3] },
      level: 'partial',
      commit: '0123456789abcdef',
    },
    {
      name: '非物件內容（陣列/字串/null）為 none，不 throw',
      content: [1, 2, 3],
      level: 'none',
      commit: null,
    },
  ];

  it.each(cases)('$name', ({ content, level, commit }) => {
    const result = classifySnapshotProvenance(content);
    expect(result.level).toBe(level);
    expect(result.embeddedCommit).toBe(commit);
  });

  it.each([null, 'text', 42])('純量 %s 為 none', (content) => {
    expect(classifySnapshotProvenance(content).level).toBe('none');
  });
});

describe('summarizeSnapshotProvenance', () => {
  it('比例分母明示；空集合回 null 不假裝 100%', () => {
    expect(summarizeSnapshotProvenance([]).producingCommitRate).toBeNull();
    const summary = summarizeSnapshotProvenance([
      classifySnapshotProvenance({ producingCommit: 'e046c59' }),
      classifySnapshotProvenance({ generatedAt: '2026-05-08T00:00:00Z' }),
      classifySnapshotProvenance({}),
      classifySnapshotProvenance({}),
    ]);
    expect(summary).toMatchObject({
      total: 4,
      withEmbeddedCommit: 1,
      withGeneratedAt: 1,
      none: 2,
      producingCommitRate: 0.25,
    });
  });
});

describe('classifyArtifactPath（分母定義）', () => {
  it.each([
    ['comparison_matrix_vs_existing.json', 'curated'],
    ['docs/reports/price_data_quality.json', 'curated'],
    ['research/retraining/p193_latest_predictions.json', 'curated'],
    ['outputs/report.json', 'curated'],
    ['tests/fixtures/online_validation/p12_corpus_metrics_store.json', 'fixture'],
    ['docs/agent-orchestrator/project_profile.schema.json', 'other'],
    ['runtime/agent_orchestrator/project_profile.json', 'other'],
    ['package.json', null],
    ['package-lock.json', null],
    ['tsconfig.json', null],
    ['vercel.json', null],
    ['src/lib/data/TimestampProvenance.ts', null],
  ])('%s -> %s', (path, expected) => {
    expect(classifyArtifactPath(path)).toBe(expected);
  });
});
