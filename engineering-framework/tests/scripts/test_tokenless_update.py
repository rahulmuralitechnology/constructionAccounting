# SPDX-License-Identifier: Apache-2.0
"""2.7: updates change .github/workflows only when the reusable workflows changed."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import framework_check
import framework_update as fu
from framework_common import workflow_commit

OLD_CI = """name: ci

on:
  push:
    branches: [main]
"""
OLD_UPDATE = """jobs:
  update:
    permissions:
      contents: write
      pull-requests: write
      issues: write
    uses: o/r/.github/workflows/reusable-framework-update.yml@x
"""


def git(cwd: Path, *args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=cwd, check=True, capture_output=True, text=True
    ).stdout.strip()


def test_upgrade_callers_is_idempotent(tmp_path: Path) -> None:
    wf = tmp_path / ".github" / "workflows"
    wf.mkdir(parents=True)
    (wf / "ci.yml").write_text(OLD_CI)
    (wf / "framework-update.yml").write_text(OLD_UPDATE)
    assert fu.upgrade_callers(tmp_path) == [
        ".github/workflows/ci.yml",
        ".github/workflows/framework-update.yml",
    ]
    ci = (wf / "ci.yml").read_text()
    assert ci.startswith("name: ci\n\non:\n  workflow_dispatch:\n  push:\n")
    upd = (wf / "framework-update.yml").read_text()
    assert "      issues: write\n      actions: write" in upd
    assert fu.upgrade_callers(tmp_path) == []


def test_workflows_changed_detects_reusable_changes(tmp_path: Path) -> None:
    git(tmp_path, "init", "-q", "-b", "main")
    git(tmp_path, "config", "user.email", "t@t")
    git(tmp_path, "config", "user.name", "t")
    (tmp_path / ".github" / "workflows").mkdir(parents=True)
    (tmp_path / ".github" / "workflows" / "reusable-x.yml").write_text("a\n")
    (tmp_path / "VERSION").write_text("1.0.0\n")
    git(tmp_path, "add", "-A")
    git(tmp_path, "commit", "-qm", "one")
    one = git(tmp_path, "rev-parse", "HEAD")
    (tmp_path / "VERSION").write_text("1.1.0\n")
    git(tmp_path, "commit", "-qam", "two")
    two = git(tmp_path, "rev-parse", "HEAD")
    (tmp_path / ".github" / "workflows" / "reusable-x.yml").write_text("b\n")
    git(tmp_path, "commit", "-qam", "three")
    three = git(tmp_path, "rev-parse", "HEAD")
    assert fu.workflows_changed(tmp_path, one, two) is False
    assert fu.workflows_changed(tmp_path, two, three) is True
    assert fu.workflows_changed(tmp_path, "0" * 40, three) is True


def test_workflow_commit_defaults_to_commit() -> None:
    assert workflow_commit({"commit": "a" * 40}) == "a" * 40
    assert (
        workflow_commit({"commit": "a" * 40, "workflow_commit": "b" * 40}) == "b" * 40
    )


def test_check_rejects_malformed_workflow_commit(tmp_path: Path) -> None:
    manifest = {
        "repository": "https://example.invalid/fw.git",
        "workflow_repository": "o/r",
        "track": "production",
        "prefix": "engineering-framework",
        "version": "2.7.0",
        "commit": "a" * 40,
        "workflow_commit": "main",
    }
    (tmp_path / ".engineering-framework.json").write_text(json.dumps(manifest))
    problems = framework_check.check(tmp_path)
    assert any("workflow_commit" in p for p in problems)


def test_repository_rename_moves_manifest_and_workflows(tmp_path: Path) -> None:
    wf = tmp_path / ".github" / "workflows"
    wf.mkdir(parents=True)
    old = "rahulmuralitechnology/MASTER_SOFTWARE_ENGINEERING_FRAMEWORK"
    (wf / "ci.yml").write_text(
        f"jobs:\n  g:\n    uses: {old}/.github/workflows/reusable-python.yml@{'a' * 40}\n"
    )
    manifest = {
        "repository": f"https://github.com/{old}.git",
        "workflow_repository": old,
    }
    changed = fu.migrate_repository_name(tmp_path, manifest)
    new = "rahulmuralitechnology/engineering-framework"
    assert manifest == {
        "repository": f"https://github.com/{new}.git",
        "workflow_repository": new,
    }
    assert changed == [".engineering-framework.json", ".github/workflows/ci.yml"]
    assert (
        f"uses: {new}/.github/workflows/reusable-python.yml@"
        in (wf / "ci.yml").read_text()
    )
    assert fu.migrate_repository_name(tmp_path, manifest) == []


def test_missing_caller_workflows_are_installed_pinned(tmp_path: Path) -> None:
    root = Path(__file__).resolve().parents[2]
    tpl = tmp_path / "engineering-framework" / "templates" / "github" / "workflows"
    tpl.mkdir(parents=True)
    src = root / "templates" / "github" / "workflows" / "merge-authority.yml"
    (tpl / "merge-authority.yml").write_text(src.read_text())
    added = fu.install_missing_callers(
        tmp_path, {"prefix": "engineering-framework"}, "c" * 40
    )
    assert added == [".github/workflows/merge-authority.yml"]
    text = (tmp_path / added[0]).read_text()
    assert f"@{'c' * 40}" in text and "<FRAMEWORK_COMMIT_SHA>" not in text
    assert (
        fu.install_missing_callers(
            tmp_path, {"prefix": "engineering-framework"}, "d" * 40
        )
        == []
    )
