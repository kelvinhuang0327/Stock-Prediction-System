#!/usr/bin/env ts-node
/**
 * audit-artifact-paths.ts — artifact governance path check CLI.
 *
 * Usage:
 *   git diff --name-only origin/main...HEAD | npm run audit:artifacts -- -
 *   npm run audit:artifacts -- <path> [<path> ...]
 *
 * Audits repository-relative paths against docs/ARTIFACT_GOVERNANCE.md
 * (secrets, DB sidecars/copies, test artifacts, real manual input data,
 * new root-level generated dumps). Prints the report as JSON.
 * Exit codes: 0 = clean, 1 = violations found, 2 = usage error.
 * Read-only: never reads file contents or writes anything.
 */
import { readFileSync } from 'fs';
import { auditArtifactPaths } from '../src/lib/governance/ArtifactPathAudit';

function main(argv: string[]): number {
  const args = argv.slice(2);
  if (args.length === 0) {
    console.error(
      'usage: npm run audit:artifacts -- -   # paths on stdin, one per line\n' +
        '       npm run audit:artifacts -- <path> [<path> ...]',
    );
    return 2;
  }

  const paths =
    args.length === 1 && args[0] === '-'
      ? readFileSync(0, 'utf8').split(/\r?\n/)
      : args;

  const report = auditArtifactPaths(paths);
  console.log(JSON.stringify(report, null, 2));
  return report.passed ? 0 : 1;
}

process.exit(main(process.argv));
