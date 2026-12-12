import { execSync } from 'child_process';
import { auditArtifactPaths } from '../ArtifactPathAudit';

/**
 * Runs docs/ARTIFACT_GOVERNANCE.md against every tracked file, so a new
 * generated dump, cache or local DB copy fails CI instead of relying on review.
 * The only exceptions are the legacy paths below, which wait on an owner
 * decision (live local state; untracking them changes what a pull does).
 */
const LEGACY_PREFIXES = [
  'runtime/',
  'dev.db',
  'prisma/dev.p24_premigration_backup_2026-05-12_0716.db',
  'data/manual/monthly-revenue/',
] as const;

function trackedFiles(): string[] {
  return execSync('git ls-files -z', { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean);
}

describe('tracked tree artifact audit', () => {
  it('has no tracked artifact outside the legacy exceptions', () => {
    const files = trackedFiles();
    expect(files.length).toBeGreaterThan(1000);
    const legacy = files.filter((f) => LEGACY_PREFIXES.some((p) => f === p || f.startsWith(p)));
    const report = auditArtifactPaths(files, { legacyAllowlist: legacy });
    expect(report.violations.map((v) => `${v.kind} ${v.path}`)).toEqual([]);
  });
});
