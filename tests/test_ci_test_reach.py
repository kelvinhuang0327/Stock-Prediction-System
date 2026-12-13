"""Every committed Python test must sit where the CI pytest command collects.

CI runs `pytest tests/`; a test_*.py next to its module (pylib/, gbgf/,
scripts/ ...) never runs and CI stays green. Jest already collects every
*.test.* / *.spec.* in the repo except e2e/, which is Playwright's testDir.
"""

import os
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
SKIPPED_DIRECTORIES = {".git", "node_modules", ".next", ".venv", "coverage", "runtime"}

# (test file naming, directory CI collects, CI workflow, command in it)
REACH = [
    ("test_*.py", "tests", ".github/workflows/ci.yml", "pytest tests/ "),
]


def _committed(pattern):
    for directory, subdirectories, _ in os.walk(ROOT):
        subdirectories[:] = [d for d in subdirectories if d not in SKIPPED_DIRECTORIES]
        yield from Path(directory).glob(pattern)


@pytest.mark.parametrize("pattern,collected_root,workflow,command", REACH)
def test_every_test_file_sits_where_ci_collects(pattern, collected_root, workflow, command):
    assert command in (ROOT / workflow).read_text(encoding="utf-8")
    unreached = sorted(
        path.relative_to(ROOT).as_posix()
        for path in _committed(pattern)
        if not path.is_relative_to(ROOT / collected_root)
    )
    assert unreached == []
