# CI baseline (S11) and Python coverage inventory (S12)

Measured 2026-12-16 on `main` @ `e046c59`. Reproduce / refresh with
`scripts/ci/ci_and_python_baseline.py` (stdlib only, read-only); its logic is
covered by `tests/test_ci_and_python_baseline.py`. PR #123 was not touched.

## S11 — CI job durations and queue share

Samples: head-commit check runs of PRs #120, #121, #122, #124, #125 via the
GitHub connector (`pull_request_read get_check_runs`), all successful.
Auxiliary `labeler`/`notify-*` jobs excluded. The connector exposes no
workflow-run `created_at`, so queue delay is a **lower-bound proxy**:
`started_at − earliest gating-job start in the same PR`. Real queue time can
only be larger.

| job | n | median s | max s | median queue-delay s | max queue-delay s |
|---|---:|---:|---:|---:|---:|
| test-node | 5 | 277 | 311 | 62 | 417 |
| test-python | 5 | 102 | 118 | 5 | 417 |
| onlineValidation (4846/4846) | 5 | 97 | 122 | 1 | 283 |
| e2e | 5 | 86 | 109 | 85 | 406 |
| lint | 5 | 59 | 67 | 6 | 451 |
| research + simulation (275/275) | 5 | 59 | 71 | 6 | 344 |
| build | 5 | 43 | 47 | 21 | 433 |
| Dirty-File Bleed-Through Guard | 5 | 5 | 7 | 0 | 437 |

| PR | wall s (first start → last finish) | start spread s | queue share of wall | critical (last) job |
|---|---:|---:|---:|---|
| #120 | 229 | 85 | 37% | test-node |
| #121 | 651 | 451 | 69% | test-node |
| #122 | 728 | 417 | 57% | test-node |
| #124 | 230 | 1 | 0% | test-node |
| #125 | 278 | 5 | 2% | test-node |

Findings (evidence: confirmed from check-run timestamps):

- **test-node is the critical path in 5/5 samples** and the largest savable
  job: median 277 s, ~2.7× the next job (test-python, 102 s). Median wall is
  278 s, i.e. wall ≈ test-node whenever runners are available (#124/#125).
- **Queueing, not job time, causes the long tail**: #121/#122 walls of
  651/728 s are 69%/57% start-spread. No workflow change fixes runner queue;
  reducing job count or total runner-minutes is the only lever on our side.
- Duplicated work feeding the critical path: test-node runs the full Jest
  suite `--runInBand` with coverage, while test-gate separately runs the
  onlineValidation (median 97 s) and research+simulation (59 s) subsets in
  parallel. How much of test-node those subsets are is **not yet verified**
  (needs per-suite Jest timing; connector has no CI logs).

Next savings, ranked (workflow edits are out of scope here and need their own
approval; none applied):

1. **test-node**: drop `--runInBand` and/or PR-time coverage (keep coverage on
   `main` pushes), or exclude the two test-gate suites from test-node.
   Upper bound if subsets are fully duplicated: ~97+59 s of parallel work
   removed from the critical path — verify with Jest timing first.
2. **test-python** (102 s): it installs Node deps (`npm ci`) and builds a DB
   before `pytest tests/`; confirm which Python tests actually need either,
   and skip the rest.
3. **e2e** (86 s): Playwright browser install on every run; cache browsers
   keyed by the Playwright version.

## S12 — Python research-side test coverage inventory

109 Python files with this change applied (107 on `main` @ `e046c59`, plus
this tool and its test; verified 2026-12-16 by running the tool below):

| area | files | referenced by tests |
|---|---:|---:|
| archive/ | 16 | 0 (legacy, not importable, excluded from ranking) |
| gbgf/ | 24 | 10 |
| scripts/ | 43 | 7 (incl. `scripts/ai_agents/` 6 files, `scripts/ci/` 2) |
| src/ | 6 | 3 (`analyzers/` 2, `validators/` 3, `lib/indicators/` 1) |
| pylib/ | 2 | 1 (`execution_policy.py`, via `tests/test_pylib_imports.py`) |
| tests/ | 18 | 18 (collected by CI `pytest tests/`) |

Live non-test Python is 75 files (109 − 16 archive − 18 tests); 54 live
non-`__init__` modules are not referenced by any test. The exact
referenced/unreferenced list is generated, not hand-maintained: run

```bash
python3 scripts/ci/ci_and_python_baseline.py --root .
```

It maps each module against imports and script basenames referenced from
`tests/test_*.py` (excluding this tool's own test, whose fixture paths must
not self-cover) and ranks uncovered live modules by risk keywords
(leakage / point-in-time / guards / gates first) plus size. Direct coverage
is concentrated on the three `src/validators/`, stock features, the GBGF POC
path (incl. `gbgf/gates/gate_runner.py` and
`gbgf/domain/point_in_time_guard.py`, already referenced), and the stock
validation scripts; most `gbgf/` gate/guard modules, `src/analyzers/`, and
the data-mutating `scripts/` (backfill/sync) have no dedicated test file.

Follow-up test order (補測排序, by the tool's ranking):

1. `gbgf/production_write_guard.py`, `gbgf/rollback_guard.py`,
   `gbgf/leakage_detector.py` — safety guards and leakage claims; a silent
   failure writes or leaks future data.
2. `gbgf/multiple_testing.py`, `gbgf/permutation_test.py` —
   statistical-validity claims rest on these.
3. `gbgf/knowledge_gate.py`, `gbgf/ev_gate.py`, `gbgf/validation_tier.py`
   — gate decisions.
4. `gbgf/oos_backtester.py`, `gbgf/retirement_engine.py`,
   `gbgf/hypothesis_registry.py`.
5. `src/analyzers/*`, `src/lib/indicators/ChipConcentrationIndex.py`.
6. `scripts/parse_audit.py`, `scripts/price_data_quality.py` and audit
   scripts (pure-ish, easy wins).
7. Backfill/sync scripts last — they need DB/network mocks; test their pure
   transforms first. `archive/` stays untested by design.
