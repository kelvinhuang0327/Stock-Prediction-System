"""Generated-artifact directories hold no committed files except an allowlist.

These trees are written by scripts, test runs and builds, and .gitignore
covers them; a file committed there with `git add -f` silently becomes an
input that a fresh clone or the next generator run can lose. Test inputs go
to tests/fixtures/, committed research data to research/.
"""

import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

# (generated directory, {committed path: why it must stay there})
GENERATED_DIRS = [
    ("outputs", {}),
    ("logs", {}),
    ("coverage", {}),
    (".next", {}),
    ("playwright-report", {}),
    ("test-results", {}),
    ("runtime", {
        "runtime/agent_orchestrator/backlog.md": "hand-written orchestrator backlog input",
        "runtime/agent_orchestrator/backlog_research.json": "hand-written orchestrator research backlog input",
        "runtime/agent_orchestrator/project_profile.json": "hand-written orchestrator project profile input",
    }),
]


def _tracked(directory):
    listing = subprocess.run(
        ["git", "ls-files", "-z", "--", directory],
        cwd=ROOT, capture_output=True, text=True, check=True,
    ).stdout
    return sorted(path for path in listing.split("\0") if path)


@pytest.mark.parametrize("directory,allowed", GENERATED_DIRS, ids=[d for d, _ in GENERATED_DIRS])
def test_generated_dir_tracks_only_allowlist(directory, allowed):
    assert _tracked(directory) == sorted(allowed)
