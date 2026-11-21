"""The games' pure logic (static/js/games/logic) has node tests in tests/js; run them here."""

import shutil
import subprocess
from pathlib import Path

import pytest

RUNNER = Path(__file__).parent / "js" / "run.mjs"


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_game_logic():
    r = subprocess.run(["node", str(RUNNER)], capture_output=True, text=True, timeout=300)
    assert r.returncode == 0, r.stdout + r.stderr
