/**
 * ArtifactPathAudit.ts — executable check for docs/ARTIFACT_GOVERNANCE.md.
 *
 * The governance doc states which generated files must not be committed
 * (secrets, DB sidecars, test artifacts, real manual input data, new
 * root-level generated dumps), but until now nothing enforced it for a
 * proposed set of paths — review relied on memory. This module audits a
 * list of repository-relative paths (e.g. `git diff --name-only` output
 * for a change under review) against those rules and reports violations.
 *
 * Scope limits, by design:
 *   - Path-only: file contents are never read, so this cannot detect a
 *     secret inside an innocuously named file.
 *   - New paths only: legacy artifacts already tracked (root
 *     `backtest_*_output*.txt`, root `dev.db`, ...) are grandfathered by
 *     the policy. Callers auditing an existing tree pass those paths via
 *     `legacyAllowlist`; auditing a diff needs no allowlist.
 *   - Pure and read-only: no filesystem, git, prediction, or scoring
 *     behavior is touched.
 */

export type ArtifactViolationKind =
  | 'invalid_path'
  | 'secret_env_file'
  | 'secret_key_file'
  | 'db_sidecar'
  | 'local_db_copy'
  | 'transient_runtime'
  | 'test_artifact'
  | 'dependency_or_cache'
  | 'real_manual_input_data'
  | 'root_generated_dump';

export interface ArtifactViolation {
  kind: ArtifactViolationKind;
  /** Path exactly as supplied by the caller. */
  path: string;
  message: string;
}

export interface ArtifactAuditReport {
  passed: boolean;
  checkedPaths: number;
  violations: ArtifactViolation[];
}

export interface ArtifactAuditOptions {
  /**
   * Exact repository-relative paths grandfathered by the governance doc
   * (legacy artifacts already tracked). Matched after normalization.
   */
  legacyAllowlist?: readonly string[];
}

/**
 * Hand-authored orchestrator inputs that live under runtime/ and stay tracked.
 * Everything else under runtime/ is machine-local state.
 */
const RUNTIME_TRACKED_INPUTS = [
  'runtime/agent_orchestrator/project_profile.json',
  'runtime/agent_orchestrator/backlog.md',
  'runtime/agent_orchestrator/backlog_research.json',
] as const;

/** Tracked governance scaffold exempt from the data/manual/ block. */
const MANUAL_DATA_EXEMPT_PREFIXES = [
  'data/manual/financial-report/p29b-dropzone/',
  'data/manual/news-event/p29b-dropzone/',
] as const;

const TRANSIENT_TOP_LEVEL = ['logs/', 'runtime/'] as const;
const TEST_ARTIFACT_TOP_LEVEL = [
  'coverage/',
  'playwright-report/',
  'test-results/',
  '.next/',
  'out/',
] as const;

/** Root-level regenerable dumps the policy says not to add more of. */
const ROOT_GENERATED_DUMP = /^[^/]*(_output[^/]*\.txt|_report\.json|_table\.json)$/;

/** Normalizes separators and a leading ./ ; returns null if not repo-relative. */
function normalizePath(raw: string): string | null {
  const path = raw.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (
    path === '' ||
    path.startsWith('/') ||
    /^[a-zA-Z]:\//.test(path) ||
    path.split('/').includes('..')
  ) {
    return null;
  }
  return path;
}

function violationFor(path: string): ArtifactViolation | null {
  const segments = path.split('/');
  const basename = segments[segments.length - 1];

  if (basename.startsWith('.env') && basename !== '.env.example') {
    return {
      kind: 'secret_env_file',
      path,
      message: `"${path}": .env files must not be committed (only .env.example with placeholders).`,
    };
  }
  if (basename.endsWith('.pem') || basename.endsWith('.key')) {
    return {
      kind: 'secret_key_file',
      path,
      message: `"${path}": key/certificate files must not be committed.`,
    };
  }
  if (path.endsWith('.db-wal') || path.endsWith('.db-shm')) {
    return {
      kind: 'db_sidecar',
      path,
      message: `"${path}": SQLite WAL/SHM sidecars must not be committed.`,
    };
  }
  if (path.endsWith('.db')) {
    return {
      kind: 'local_db_copy',
      path,
      message:
        `"${path}": databases are local-only and must not be committed ` +
        `(tests build one with scripts/ci/build-test-db.sh).`,
    };
  }
  if (
    TRANSIENT_TOP_LEVEL.some((prefix) => path.startsWith(prefix)) &&
    !(RUNTIME_TRACKED_INPUTS as readonly string[]).includes(path)
  ) {
    return {
      kind: 'transient_runtime',
      path,
      message: `"${path}": logs/runtime transient files must not be committed.`,
    };
  }
  if (TEST_ARTIFACT_TOP_LEVEL.some((prefix) => path.startsWith(prefix))) {
    return {
      kind: 'test_artifact',
      path,
      message: `"${path}": test/build artifacts are CI by-products, not commits.`,
    };
  }
  if (segments.includes('node_modules') || segments.includes('__pycache__')) {
    return {
      kind: 'dependency_or_cache',
      path,
      message: `"${path}": dependency/cache directories must not be committed.`,
    };
  }
  if (
    path.startsWith('data/manual/') &&
    !MANUAL_DATA_EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix))
  ) {
    return {
      kind: 'real_manual_input_data',
      path,
      message:
        `"${path}": real financial input data under data/manual/ must not ` +
        'be committed (p29b-dropzone scaffold excepted).',
    };
  }
  if (!path.includes('/') && ROOT_GENERATED_DUMP.test(path)) {
    return {
      kind: 'root_generated_dump',
      path,
      message:
        `"${path}": new generated dumps must not be added to the repository ` +
        'root; keep regenerable output out of git or curate it under outputs/.',
    };
  }
  return null;
}

/**
 * Audits repository-relative paths against the artifact governance rules.
 * Blank entries are ignored; duplicates are checked once.
 */
export function auditArtifactPaths(
  paths: readonly string[],
  options: ArtifactAuditOptions = {},
): ArtifactAuditReport {
  const allowlist = new Set(
    (options.legacyAllowlist ?? [])
      .map(normalizePath)
      .filter((path): path is string => path !== null),
  );
  const violations: ArtifactViolation[] = [];
  const seen = new Set<string>();
  let checkedPaths = 0;

  for (const raw of paths) {
    if (raw.trim() === '') continue;
    const path = normalizePath(raw);
    if (path === null) {
      if (!seen.has(raw)) {
        seen.add(raw);
        checkedPaths += 1;
        violations.push({
          kind: 'invalid_path',
          path: raw,
          message: `"${raw}": not a repository-relative path; audit cannot prove it is in scope.`,
        });
      }
      continue;
    }
    if (seen.has(path)) continue;
    seen.add(path);
    checkedPaths += 1;
    if (allowlist.has(path)) continue;
    const violation = violationFor(path);
    if (violation) violations.push(violation);
  }

  return { passed: violations.length === 0, checkedPaths, violations };
}
