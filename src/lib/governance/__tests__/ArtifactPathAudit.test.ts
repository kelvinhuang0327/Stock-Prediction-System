import { auditArtifactPaths } from '../ArtifactPathAudit';

describe('auditArtifactPaths', () => {
  it('passes ordinary source, docs, and curated snapshot paths', () => {
    const report = auditArtifactPaths([
      'src/lib/backtest/PointInTimeAudit.ts',
      'docs/ARTIFACT_GOVERNANCE.md',
      'outputs/2026-12-10-quality-report.json',
      'runtime/agent_orchestrator/project_profile.json',
      '.env.example',
      'data/manual/financial-report/p29b-dropzone/README.md',
      'data/manual/news-event/p29b-dropzone/.gitkeep',
    ]);
    expect(report.passed).toBe(true);
    expect(report.checkedPaths).toBe(7);
    expect(report.violations).toEqual([]);
  });

  it.each([
    ['.env', 'secret_env_file'],
    ['.env.local', 'secret_env_file'],
    ['config/.env.production', 'secret_env_file'],
    ['certs/server.pem', 'secret_key_file'],
    ['prisma/dev.db-wal', 'db_sidecar'],
    ['prisma/dev.db-shm', 'db_sidecar'],
    ['dev.db', 'local_db_copy'],
    ['prisma/dev.db', 'local_db_copy'],
    ['backup/copy.db', 'local_db_copy'],
    ['logs/app.log', 'transient_runtime'],
    ['runtime/worker.pid', 'transient_runtime'],
    ['runtime/agent_orchestrator/scheduler_state.json', 'transient_runtime'],
    ['coverage/lcov.info', 'test_artifact'],
    ['playwright-report/index.html', 'test_artifact'],
    ['test-results/results.json', 'test_artifact'],
    ['node_modules/react/index.js', 'dependency_or_cache'],
    ['scripts/__pycache__/x.pyc', 'dependency_or_cache'],
    ['data/manual/financial-report/real-2330.csv', 'real_manual_input_data'],
    ['backtest_new_output.txt', 'root_generated_dump'],
    ['new_strategy_report.json', 'root_generated_dump'],
    ['new_strategy_table.json', 'root_generated_dump'],
  ])('flags %s as %s', (path, kind) => {
    const report = auditArtifactPaths([path]);
    expect(report.passed).toBe(false);
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0].kind).toBe(kind);
    expect(report.violations[0].path).toBe(path);
  });

  it('does not flag curated reports below the root', () => {
    const report = auditArtifactPaths([
      'docs/reports/health_report.json',
      'outputs/backtest_output.txt',
    ]);
    expect(report.passed).toBe(true);
  });

  it('grandfathers legacy artifacts only via the explicit allowlist', () => {
    const legacy = ['backtest_output.txt', 'dev.db'];
    expect(auditArtifactPaths(legacy).passed).toBe(false);
    const report = auditArtifactPaths(legacy, { legacyAllowlist: legacy });
    expect(report.passed).toBe(true);
    expect(report.checkedPaths).toBe(2);
  });

  it('normalizes ./ prefixes and Windows separators before matching', () => {
    const report = auditArtifactPaths(['./.env', 'logs\\app.log']);
    expect(report.violations.map((v) => v.kind)).toEqual([
      'secret_env_file',
      'transient_runtime',
    ]);
  });

  it('fails closed on absolute or escaping paths', () => {
    const report = auditArtifactPaths(['/etc/passwd', '../outside.txt']);
    expect(report.passed).toBe(false);
    expect(report.violations.map((v) => v.kind)).toEqual([
      'invalid_path',
      'invalid_path',
    ]);
  });

  it('ignores blank entries and deduplicates repeats', () => {
    const report = auditArtifactPaths(['', '  ', '.env', '.env', './.env']);
    expect(report.checkedPaths).toBe(1);
    expect(report.violations).toHaveLength(1);
  });
});
