# Artifact Governance & Research/Product Boundary

This policy governs generated files (backtest outputs, reports, databases,
test artifacts) and the boundary between research code and the product.
It does **not** authorize deleting or untracking any existing file; legacy
artifacts already in git stay until a separate, reviewed cleanup decides
otherwise.

## Product vs. research

| Area | Role | Rule |
|------|------|------|
| `src/` (Next.js app, `src/lib/`) | Product | Changes need tests; signal/backtest logic changes need explicit review. |
| `scripts/` | Automation / ops | May write to the database or send notifications; check side effects before running. |
| Root-level `*.py`, `research/`, `gbgf/`, `archive/` | Research / experiments | Outputs are exploratory. They must not be presented as product signals or investment advice, and product code must not silently depend on them. |
| `outputs/` | Curated reports | Tracked reports are intentional snapshots (see below). |
| `docs/reports/` | Curated health/quality reports | Same snapshot rules as `outputs/`. |

All analysis remains research reference only and does not constitute
investment advice (see the disclaimer in `README.md`).

## Where generated files go

- **Ad-hoc / regenerable output** (local backtest dumps, scratch JSON,
  `*_output*.txt`): keep it out of git. Prefer a local, ignored location;
  do not add new generated dumps to the repository root.
- **Curated snapshots** that are deliberately tracked (e.g. under
  `outputs/` or `docs/reports/`) must be reviewable: small enough to diff,
  named with their topic/date or task id, and accompanied by enough context
  (generating command/script, input data date range, and commit) in the
  report itself or the commit message to reproduce them.
- **Test artifacts** (`playwright-report/`, `test-results/`, `coverage/`)
  are CI/local by-products and are git-ignored; upload them as CI artifacts
  instead of committing them.
- **Databases**: no `*.db` file is tracked. `prisma/dev.db` is each
  machine's own data. Tests and CI build a database from
  `prisma/schema.prisma` plus the small seed in `prisma/fixtures/test_seed.sql`
  with `scripts/ci/build-test-db.sh <path>`.
- **runtime/**: machine-local orchestrator state, not tracked, except the
  hand-authored inputs `project_profile.json`, `backlog.md` and
  `backlog_research.json` under `runtime/agent_orchestrator/`.
- **Secrets / real input data**: never commit `.env*` (except a future
  `.env.example` with placeholder values only), tokens, or real financial
  input data. Existing `MUST_NOT_COMMIT` rules in `.gitignore` and the
  dirty-file guard in `test-gate.yml` enforce part of this.

## Legacy root artifacts

The repository root still contains historical generated files (for example
`backtest_*_output*.txt`, assorted `*_report.json` / `*_table.json`). They are kept for provenance. New work should not add more
files of this kind to the root, and should not assume these files are
current; check their dates and regenerating scripts before citing them.

## Executable path check

`src/lib/governance/ArtifactPathAudit.ts` encodes the path rules above
(secrets, DB sidecars/copies, transient/test artifacts, real manual input
data, new root-level generated dumps) as a pure, read-only audit. Run it
against a change under review before committing:

```sh
git diff --name-only origin/main...HEAD | npm run audit:artifacts -- -
```

Exit code 1 lists the violating paths. It checks paths only, never file
contents, and legacy tracked artifacts are grandfathered only when a
caller passes them via `legacyAllowlist` — a diff audit needs no allowlist
because it only sees new/changed paths.

## Review checklist for artifact changes

1. Is this file regenerable? If yes, it should not be committed.
2. If it is a curated snapshot, can a reviewer tell how and from what data
   it was produced?
3. Does it contain secrets, personal data, or real financial input data?
4. Does it change the tracked database snapshot or its SHA guard?
5. Does a research output cross into product claims without validation
   (e.g. Signal Effectiveness evidence, per the v2 roadmap)?
