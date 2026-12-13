# Archive Inventory

This file tracks candidates for archival, not automatic moves. Nothing listed here should be moved until live references are checked.

## Rules

1. Archive before delete.
2. Preserve original filenames inside archive folders.
3. Do not archive anything still referenced by runtime code, package scripts, or deploy surfaces.

## Proposed Archive Layout

- `archive/legacy-python-v0/`
- `archive/legacy-python-agents/`
- `archive/legacy-python-modules/`
- `archive/day-phase-scripts-2026q1/`
- `archive/legacy-backtest-outputs/`
- `archive/legacy-results/`
- `archive/one-off-scripts/`
- `archive/run-logs-2026q1/`
- `archive/reports/`

## Bucket Summary

### Keep

- `src/lib/**`
- `src/app/**`
- `src/components/**`
- `src/types/**`
- `prisma/schema.prisma`
- `prisma/migrations/**`
- `scripts/run-autonomous-*.ts`
- `scripts/local-autonomous-scheduler.ts`
- `docs/autonomous-quickstart.md`
- `docs/autonomous-scheduler.md`
- `docs/DATA_SYNC_GUIDE.md`
- `docs/KELLY_RISK_INTEGRATION.md`

### Refactor Later

- `README.md`
- `USER_GUIDE.md`
- long architecture header comments in engine files

### Archive Candidates

- Legacy Python prototypes (formerly at the repo root, now in `pylib/`) such as `pylib/ai_advisor.py`, `pylib/asset_doubling.py`, `pylib/asset_doubling_hunter.py`, `pylib/rolling_backtest_engine.py`, `pylib/strategy_research_framework.py`, and related validation scripts
- Root-level one-off JavaScript utilities such as `check_coverage.js`, `check_sync.js`, `find_gems.js`, and `find_potential.js`
- Day/phase scaffolding under `scripts/day*-*.ts` and `scripts/day*-*.js`
- Python modules under `src/analyzers/`, `src/sandbox/`, and `src/validators/`
- Large root-level text outputs and JSON result snapshots
- Historical reports under `docs/reports/`
- Run-state JSON snapshots under `logs/`

### Remove Candidates

- `scripts/_test_index.py` if confirmed unused
- Empty or orphaned scaffolding directories once verified

---

## P0-COMBINED Detailed Inventory (2026-05-11)

### Legacy Python Files, moved from the repo root to `pylib/` (15)

| File | Status |
|---|---|
| `pylib/ai_advisor.py` | Archive candidate |
| `pylib/asset_doubling.py` | Archive candidate |
| `pylib/asset_doubling_hunter.py` | Archive candidate |
| `pylib/auto_optimizer.py` | Archive candidate |
| `pylib/doubling_final_report.py` | Archive candidate |
| `pylib/execution_policy.py` | Live — spawned by `llmExecutionPolicy.ts` |
| `pylib/major_players.py` | Archive candidate |
| `pylib/rolling_backtest_engine.py` | Archive candidate |
| `pylib/strategy_research_framework.py` | Archive candidate |
| `pylib/super_surge_detector.py` | Archive candidate |
| `pylib/validate_kelly.py` | Archive candidate |
| `pylib/validate_kelly_backtest.py` | Archive candidate |
| `pylib/validate_risk_defense.py` | Archive candidate |
| `pylib/validate_walk_forward.py` | Archive candidate |
| `pylib/verify_hunter.py` | Archive candidate |

### scripts/day[4-8]-phase* Files (15)

| File | Status |
|---|---|
| `scripts/day4-phase0-snapshot.js` | Archive candidate |
| `scripts/day5-phase0-snapshot.js` | Archive candidate |
| `scripts/day5-phase1-contamination-cleanup.js` | Archive candidate |
| `scripts/day6-phase0-1-audit-remediate.js` | Archive candidate |
| `scripts/day6-phase0d-lock-diagnosis.ts` | Archive candidate |
| `scripts/day6-phase2-regime-analysis.js` | Archive candidate |
| `scripts/day6-phase4-setup-exploration.ts` | Archive candidate |
| `scripts/day7-phase0-state-reconstruction.ts` | Archive candidate |
| `scripts/day7-phase1-regime-analysis.ts` | Archive candidate |
| `scripts/day7-phase3-learning-recovery.ts` | Archive candidate |
| `scripts/day7-phase4-setup-diagnosis.ts` | Archive candidate |
| `scripts/day8-phase0-baseline.ts` | Archive candidate |
| `scripts/day8-phase1-diagnosis.ts` | Archive candidate |
| `scripts/day8-phase3-5cycles.ts` | Archive candidate |
| `scripts/day8-phase3-verify.ts` | Archive candidate |

### src/{analyzers,sandbox,validators}/*.py

| File | Status |
|---|---|
| `src/analyzers/HistoricalDoublingScanner.py` | Archive candidate |
| `src/analyzers/ClusteringAnalyzer.py` | Archive candidate |
| `src/sandbox/StrategySandbox.py` | Archive candidate |
| `src/lib/indicators/ChipConcentrationIndex.py` | Archive candidate |
| `src/validators/MonteCarloValidator.py` | Archive candidate |
| `src/validators/SurvivorshipFilter.py` | Archive candidate |
| `src/validators/LookAheadBiasDetector.py` | Archive candidate |

### scripts/ai_agents/*.py

| File | Status |
|---|---|
| `scripts/ai_agents/discover_doubling.py` | Archive candidate |
| `scripts/ai_agents/final_jury_report.py` | Archive candidate |
| `scripts/ai_agents/jury_backtest.py` | Archive candidate |
| `scripts/ai_agents/jury_experts.py` | Archive candidate |
| `scripts/ai_agents/jury_experts.py` | Archive candidate |
| `scripts/ai_agents/single_stock_jury.py` | Archive candidate |
| `scripts/ai_agents/sync_institutional.py` | Archive candidate |
| `scripts/ai_agents/taiwan_stock_agent.py` | Archive candidate |

> Note: Files listed here are candidates only. No files are moved or deleted by this inventory.
> Check live references before archiving any file.

## Verified Blockers

The following surfaces are not archive-safe yet:

- `scripts/ai_agents/single_stock_jury.py` is executed by `src/app/api/strategy/jury/route.ts`
- `scripts/ai_agents/sync_institutional.py` is referenced by `src/lib/data/DataSourceContract.ts`
- `scripts/ai_agents/jury_backtest.py`, `src/sandbox/StrategySandbox.py` and `pylib/auto_optimizer.py` / `pylib/validate_kelly_backtest.py` still import `pylib/rolling_backtest_engine.py`
- `pylib/execution_policy.py` is spawned as `python3 -m pylib.execution_policy` by `src/lib/agent-orchestrator/llmExecutionPolicy.ts`

Because of those live references, `scripts/ai_agents/*` is currently a migration target, not an archive target.