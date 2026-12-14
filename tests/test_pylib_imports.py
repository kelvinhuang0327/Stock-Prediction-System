"""
Guards for the `pylib` package (Python modules formerly at the repo root).

- Every absolute import in pylib and in the files that import from it must
  resolve from the repo root, the way `python -m pylib.<mod>` runs them.
  Archived modules live under archive/ and are not importable, so a live file
  that still imports one fails here.
- The live entry point spawned by TS (llmExecutionPolicy.ts) runs as a module.
"""

import ast
import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

def absolute_imports(path: Path):
    tree = ast.parse(path.read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            yield from (alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            yield node.module


def _pylib_importers():
    """(file, extra sys.path dir it is run with): pylib modules run via -m from
    the root; any other committed file that imports pylib also imports its own
    siblings. archive/ is not live code."""
    committed = subprocess.run(
        ["git", "ls-files", "*.py"], cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout.split()
    rows = []
    for rel in sorted(committed):
        path = ROOT / rel
        if rel.startswith("archive/") or not path.exists():
            continue
        if rel.startswith("pylib/"):
            rows.append((rel, None))
        elif any(m.split(".")[0] == "pylib" for m in absolute_imports(path)):
            rows.append((rel, path.parent.relative_to(ROOT).as_posix()))
    return rows


IMPORTERS = _pylib_importers()


@pytest.mark.parametrize("rel_path,extra_dir", IMPORTERS, ids=[r for r, _ in IMPORTERS])
def test_imports_resolve_from_repo_root(rel_path, extra_dir, monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT))
    if extra_dir:
        monkeypatch.syspath_prepend(str(ROOT / extra_dir))
    unresolved = [
        name
        for name in absolute_imports(ROOT / rel_path)
        if importlib.util.find_spec(name) is None
    ]
    assert unresolved == [], f"{rel_path}: unresolved imports {unresolved}"


def test_no_python_modules_at_repo_root():
    assert sorted(p.name for p in ROOT.glob("*.py")) == []


def test_execution_policy_runs_as_module(tmp_path):
    out = subprocess.run(
        [sys.executable, "-m", "pylib.execution_policy", "get-state", "--project-root", str(tmp_path)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    )
    state = json.loads(out.stdout)
    assert state["mode"] == "safe-run"
    assert Path(state["state_path"]).is_relative_to(tmp_path.resolve())
