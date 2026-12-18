#!/usr/bin/env python3
"""S11+S12 measurement tools (stdlib only, read-only).

S11: turn GitHub check-run payloads (``pull_request_read get_check_runs``)
into a per-job duration / queue-delay baseline. The connector does not
expose a workflow run's ``created_at``, so queue delay is the lower-bound
proxy ``started_at - earliest gating job start in the same PR sample``.

S12: inventory Python modules vs. what ``tests/test_*.py`` actually
reference (imports or script basenames), and rank uncovered live modules
for follow-up tests. ``archive/`` is dead code and never ranked.

Usage:
    python3 scripts/ci/ci_and_python_baseline.py \
        --check-runs-json samples.json --root .
``samples.json`` is a list of ``{"pr": 125, "check_runs": [...]}``.
"""

from __future__ import annotations

import argparse
import ast
import json
import statistics
from collections import defaultdict
from datetime import datetime
from pathlib import Path

AUXILIARY_JOBS = {"labeler", "notify-pr", "notify-ci", "notify-issue"}
SKIPPED_DIRS = {".git", "node_modules", ".next", ".venv", "coverage", "runtime"}
RISK_KEYWORDS = {
    "leakage": 50, "point_in_time": 50, "production_write": 50,
    "rollback": 45, "guard": 40, "gate": 35, "multiple_testing": 35,
    "permutation": 30, "oos_": 30, "validation": 25, "audit": 25,
    "quality": 20, "backfill": 15, "sync": 15,
}


def _parse_time(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")) if value else None


def summarize_check_runs(samples):
    """samples: iterable of {"pr": int, "check_runs": [check-run dicts]}.

    Returns (job_rows, sample_rows). Only successful gating jobs count;
    auxiliary notify/labeler jobs and skipped runs are excluded.
    """
    durations, queue_delays = defaultdict(list), defaultdict(list)
    sample_rows = []
    for sample in samples:
        jobs = []
        for run in sample.get("check_runs", []):
            if run.get("conclusion") != "success" or run.get("name") in AUXILIARY_JOBS:
                continue
            started, completed = _parse_time(run.get("started_at")), _parse_time(run.get("completed_at"))
            if started and completed and completed >= started:
                jobs.append((run["name"], started, completed))
        if not jobs:
            continue
        earliest = min(start for _, start, _ in jobs)
        latest = max(end for _, _, end in jobs)
        wall = (latest - earliest).total_seconds()
        spread = (max(start for _, start, _ in jobs) - earliest).total_seconds()
        critical = max(jobs, key=lambda job: job[2])
        for name, started, completed in jobs:
            durations[name].append((completed - started).total_seconds())
            queue_delays[name].append((started - earliest).total_seconds())
        sample_rows.append({
            "pr": sample.get("pr"), "wall_seconds": wall,
            "start_spread_seconds": spread,
            "queue_share": spread / wall if wall else 0.0,
            "critical_job": critical[0],
        })
    job_rows = [{
        "job": name, "samples": len(values),
        "median_seconds": statistics.median(values),
        "max_seconds": max(values),
        "median_queue_delay_seconds": statistics.median(queue_delays[name]),
        "max_queue_delay_seconds": max(queue_delays[name]),
    } for name, values in durations.items()]
    job_rows.sort(key=lambda row: -row["median_seconds"])
    return job_rows, sample_rows


def classify_python_path(rel_path):
    parts = Path(rel_path).parts
    if not parts:
        return "other"
    head = parts[0]
    return head if head in {"archive", "gbgf", "pylib", "scripts", "src", "tests"} else "other"


SELF_TEST = "test_ci_and_python_baseline.py"


def _test_references(root):
    """Module dotted names and basenames referenced by tests/test_*.py.

    This tool's own test file is excluded: it names fixture paths such as
    ``gbgf/leakage_detector.py``, which must not count as coverage.
    """
    modules, texts = set(), []
    for test in sorted((root / "tests").glob("test_*.py")):
        if test.name == SELF_TEST:
            continue
        text = test.read_text(encoding="utf-8", errors="ignore")
        texts.append(text)
        try:
            tree = ast.parse(text)
        except SyntaxError:
            continue
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                modules.update(alias.name for alias in node.names)
            elif isinstance(node, ast.ImportFrom) and node.module:
                modules.add(node.module)
                modules.update(f"{node.module}.{alias.name}" for alias in node.names)
    return modules, "\n".join(texts)


def _module_name(rel_path):
    parts = list(Path(rel_path).with_suffix("").parts)
    if parts and parts[-1] == "__init__":
        parts.pop()
    return ".".join(parts)


def inventory_python(root):
    root = Path(root)
    modules, test_text = _test_references(root)
    rows = []
    for path in sorted(root.rglob("*.py")):
        rel = path.relative_to(root).as_posix()
        if any(part in SKIPPED_DIRS for part in Path(rel).parts):
            continue
        area = classify_python_path(rel)
        module = _module_name(rel)
        # Suffix match: tests import e.g. validators.LookAheadBiasDetector
        # for src/validators/LookAheadBiasDetector.py (src/ on sys.path).
        tail = ".".join(module.split(".")[-2:])
        covered = (
            area == "tests"
            or rel == "scripts/ci/ci_and_python_baseline.py"  # loaded by its own test
            or module in modules
            or any(m.startswith(module + ".") for m in modules if module)
            or any(m == tail or m.startswith(tail + ".") for m in modules if "." in tail)
            or (Path(rel).name != "__init__.py" and Path(rel).name in test_text)
            or module.replace(".", "/") in test_text
        )
        lines = len(path.read_text(encoding="utf-8", errors="ignore").splitlines())
        rows.append({"path": rel, "area": area, "module": module,
                     "lines": lines, "covered": covered})
    return rows


def rank_uncovered(rows, limit=20):
    ranked = []
    for row in rows:
        if row["covered"] or row["area"] in {"archive", "tests"} or row["path"].endswith("__init__.py"):
            continue
        score = row["lines"] / 100.0 + sum(
            weight for keyword, weight in RISK_KEYWORDS.items() if keyword in row["path"])
        ranked.append({**row, "score": round(score, 1)})
    return sorted(ranked, key=lambda row: -row["score"])[:limit]


def render_markdown(job_rows, sample_rows, inventory):
    out = ["## S11 CI job baseline", "",
           "| job | n | median s | max s | median queue-delay s | max queue-delay s |",
           "|---|---:|---:|---:|---:|---:|"]
    out += [f"| {r['job']} | {r['samples']} | {r['median_seconds']:.0f} | {r['max_seconds']:.0f} "
            f"| {r['median_queue_delay_seconds']:.0f} | {r['max_queue_delay_seconds']:.0f} |"
            for r in job_rows]
    out += ["", "| PR | wall s | start spread s | queue share | critical job |",
            "|---|---:|---:|---:|---|"]
    out += [f"| #{r['pr']} | {r['wall_seconds']:.0f} | {r['start_spread_seconds']:.0f} "
            f"| {r['queue_share']:.0%} | {r['critical_job']} |" for r in sample_rows]
    by_area = defaultdict(lambda: [0, 0])
    for row in inventory:
        by_area[row["area"]][0] += 1
        by_area[row["area"]][1] += bool(row["covered"])
    out += ["", "## S12 Python coverage inventory", "",
            "| area | files | referenced by tests |", "|---|---:|---:|"]
    out += [f"| {area} | {total} | {covered} |"
            for area, (total, covered) in sorted(by_area.items())]
    out += ["", "### Uncovered live modules, ranked for follow-up tests", "",
            "| rank | path | lines | score |", "|---:|---|---:|---:|"]
    out += [f"| {i} | {r['path']} | {r['lines']} | {r['score']} |"
            for i, r in enumerate(rank_uncovered(inventory), 1)]
    return "\n".join(out) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check-runs-json", help="list of {pr, check_runs} samples")
    parser.add_argument("--root", default=".")
    args = parser.parse_args()
    samples = json.loads(Path(args.check_runs_json).read_text(encoding="utf-8")) \
        if args.check_runs_json else []
    job_rows, sample_rows = summarize_check_runs(samples)
    print(render_markdown(job_rows, sample_rows, inventory_python(args.root)), end="")


if __name__ == "__main__":
    main()
