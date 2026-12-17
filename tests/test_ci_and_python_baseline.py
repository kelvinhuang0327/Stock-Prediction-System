"""Table-driven tests for scripts/ci/ci_and_python_baseline.py (S11+S12)."""

import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location(
    "ci_and_python_baseline", ROOT / "scripts/ci/ci_and_python_baseline.py")
tool = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(tool)


def _run(name, start, end, conclusion="success"):
    return {"name": name, "conclusion": conclusion,
            "started_at": f"2026-12-16T00:{start}Z",
            "completed_at": f"2026-12-16T00:{end}Z"}


SAMPLES = [
    {"pr": 1, "check_runs": [
        _run("test-node", "00:00", "04:00"), _run("lint", "00:00", "01:00"),
        _run("labeler", "00:00", "00:05"), _run("notify-ci", "00:00", "00:00", "skipped")]},
    {"pr": 2, "check_runs": [
        _run("test-node", "05:00", "09:00"), _run("lint", "00:00", "01:00")]},
]


@pytest.mark.parametrize("job,median,queue_median,queue_max", [
    ("test-node", 240, 150, 300),  # queue delay 0s then 300s
    ("lint", 60, 0, 0),
])
def test_job_duration_and_queue_delay(job, median, queue_median, queue_max):
    rows, _ = tool.summarize_check_runs(SAMPLES)
    row = next(r for r in rows if r["job"] == job)
    assert (row["median_seconds"], row["median_queue_delay_seconds"],
            row["max_queue_delay_seconds"]) == (median, queue_median, queue_max)


@pytest.mark.parametrize("pr,wall,spread,critical", [
    (1, 240, 0, "test-node"),
    (2, 540, 300, "test-node"),  # wall is queue-dominated, not job-dominated
])
def test_sample_wall_and_critical_job(pr, wall, spread, critical):
    _, samples = tool.summarize_check_runs(SAMPLES)
    row = next(r for r in samples if r["pr"] == pr)
    assert (row["wall_seconds"], row["start_spread_seconds"],
            row["critical_job"]) == (wall, spread, critical)


def test_auxiliary_and_skipped_jobs_excluded():
    rows, _ = tool.summarize_check_runs(SAMPLES)
    assert {r["job"] for r in rows} == {"test-node", "lint"}


@pytest.mark.parametrize("rel,area", [
    ("archive/legacy-python-modules/x.py", "archive"),
    ("gbgf/leakage_detector.py", "gbgf"),
    ("pylib/execution_policy.py", "pylib"),
    ("scripts/run_stock_validation.py", "scripts"),
    ("src/validators/MonteCarloValidator.py", "src"),
    ("tests/test_monte_carlo.py", "tests"),
    ("orchestrator/x.py", "other"),
])
def test_classify_python_path(rel, area):
    assert tool.classify_python_path(rel) == area


@pytest.fixture()
def fake_repo(tmp_path):
    (tmp_path / "tests").mkdir()
    (tmp_path / "gbgf").mkdir()
    (tmp_path / "archive").mkdir()
    (tmp_path / "tests/test_a.py").write_text(
        "import gbgf.covered\nfrom validators.SuffixValidator import SuffixValidator\n",
        encoding="utf-8")
    # The tool's own test file names fixture paths; it must not self-cover.
    (tmp_path / "tests/test_ci_and_python_baseline.py").write_text(
        "import gbgf.leakage_detector\n", encoding="utf-8")
    (tmp_path / "src/validators").mkdir(parents=True)
    (tmp_path / "src/validators/SuffixValidator.py").write_text("x = 1\n", encoding="utf-8")
    (tmp_path / "gbgf/covered.py").write_text("x = 1\n", encoding="utf-8")
    (tmp_path / "gbgf/leakage_detector.py").write_text("x = 1\n" * 10, encoding="utf-8")
    (tmp_path / "gbgf/plain.py").write_text("x = 1\n" * 10, encoding="utf-8")
    (tmp_path / "archive/old_guard.py").write_text("x = 1\n" * 500, encoding="utf-8")
    return tmp_path


@pytest.mark.parametrize("path,covered", [
    ("gbgf/covered.py", True),
    ("gbgf/leakage_detector.py", False),  # only named by the tool's own test
    ("src/validators/SuffixValidator.py", True),  # imported as validators.*
    ("tests/test_a.py", True),
])
def test_inventory_coverage_detection(fake_repo, path, covered):
    rows = {r["path"]: r for r in tool.inventory_python(fake_repo)}
    assert rows[path]["covered"] is covered


def test_ranking_puts_risk_first_and_excludes_archive(fake_repo):
    ranked = tool.rank_uncovered(tool.inventory_python(fake_repo))
    assert [r["path"] for r in ranked] == ["gbgf/leakage_detector.py", "gbgf/plain.py"]


def test_render_markdown_has_both_sections(fake_repo):
    jobs, samples = tool.summarize_check_runs(SAMPLES)
    text = tool.render_markdown(jobs, samples, tool.inventory_python(fake_repo))
    assert "## S11 CI job baseline" in text
    assert "## S12 Python coverage inventory" in text
    assert "gbgf/leakage_detector.py" in text
