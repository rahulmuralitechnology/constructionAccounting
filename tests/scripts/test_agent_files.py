# SPDX-License-Identifier: Apache-2.0
"""scripts/agent_files.py: every AI tool's rule files are generated from CLAUDE.md."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import agent_files as af
import framework_check
import pytest

SHA = "a" * 40


@pytest.fixture(autouse=True)
def _no_agent_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """Results must not depend on the AI tool the tests happen to run under."""
    for agent in af.AGENTS.values():
        for var in agent.env:
            monkeypatch.delenv(var, raising=False)


def project(tmp_path: Path, **manifest: object) -> Path:
    data = {
        "repository": "https://example.invalid/fw.git",
        "workflow_repository": "o/r",
        "track": "production",
        "prefix": "engineering-framework",
        "version": "2.8.0",
        "commit": SHA,
        **manifest,
    }
    (tmp_path / ".engineering-framework.json").write_text(json.dumps(data))
    (tmp_path / "CLAUDE.md").write_text("# CLAUDE.md — Demo\n\nRule one.\n")
    (tmp_path / ".claude").mkdir()
    (tmp_path / ".claude" / "settings.json").write_text(
        json.dumps(
            {
                "permissions": {
                    "deny": ["Read(./**/node_modules/**)", "Read(./**/*.log)"]
                }
            }
        )
    )
    return tmp_path


def manifest(root: Path) -> dict[str, object]:
    data: dict[str, object] = json.loads(
        (root / ".engineering-framework.json").read_text()
    )
    return data


def test_agents_md_always_written_as_a_copy(tmp_path: Path) -> None:
    root = project(tmp_path)
    af.sync(root)
    text = (root / "AGENTS.md").read_text()
    assert af.BEGIN in text and af.END in text
    assert "# Agent rules — Demo" in text and "Rule one." in text
    assert manifest(root)["agents"] == ["claude"]


def test_detects_tools_from_their_folders(tmp_path: Path) -> None:
    root = project(tmp_path)
    (root / ".cursor").mkdir()
    (root / ".gemini").mkdir()
    af.sync(root)
    assert manifest(root)["agents"] == ["claude", "gemini", "cursor"]
    assert "Rule one." in (root / "GEMINI.md").read_text()
    mdc = (root / ".cursor/rules/engineering-framework.mdc").read_text()
    assert mdc.startswith("---\ndescription:") and "alwaysApply: true" in mdc
    assert "Follow `AGENTS.md`" in mdc
    assert (root / ".cursorignore").read_text().splitlines()[1:3] == [
        "**/node_modules/",
        "**/*.log",
    ]
    assert (root / ".geminiignore").is_file()


def test_environment_and_flag_add_tools(tmp_path: Path) -> None:
    root = project(tmp_path)
    assert "gemini" in af.detect(root, {"GEMINI_CLI": "1"})
    af.sync(root, ["windsurf", "copilot", "cline"])
    assert (
        (root / ".windsurf/rules/engineering-framework.md")
        .read_text()
        .startswith("---\ntrigger: always_on\n---")
    )
    assert "Rule one." in (root / ".github/copilot-instructions.md").read_text()
    assert "Rule one." in (root / ".clinerules/engineering-framework.md").read_text()
    with pytest.raises(SystemExit):
        af.sync(root, ["no-such-tool"])


def test_keeps_project_text_and_is_idempotent(tmp_path: Path) -> None:
    root = project(tmp_path)
    (root / "AGENTS.md").write_text("# Our own notes\n\nKeep me.\n")
    af.sync(root)
    first = (root / "AGENTS.md").read_text()
    assert first.startswith("# Our own notes\n\nKeep me.\n\n" + af.BEGIN)
    assert af.sync(root) == []
    assert (root / "AGENTS.md").read_text() == first


def test_check_and_framework_gate_catch_drift(tmp_path: Path) -> None:
    root = project(tmp_path)
    af.sync(root)
    assert af.sync(root, check=True) == []
    (root / "CLAUDE.md").write_text("# CLAUDE.md — Demo\n\nRule two.\n")
    stale = af.sync(root, check=True)
    assert stale == ["AGENTS.md is out of date with CLAUDE.md"]
    assert any("AGENTS.md is out of date" in p for p in framework_check.check(root))
    assert af.main(["--root", str(root), "--check"]) == 1
    assert af.main(["--root", str(root)]) == 0
    assert af.sync(root, check=True) == []


def test_written_files_are_staged(tmp_path: Path) -> None:
    root = project(tmp_path)
    subprocess.run(["git", "init", "-q"], cwd=root, check=True)
    (root / ".cursor").mkdir()
    af.sync(root)
    staged = subprocess.run(
        ["git", "diff", "--cached", "--name-only"],
        cwd=root,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.split()
    assert {"AGENTS.md", ".cursorignore", ".engineering-framework.json"} <= set(staged)
