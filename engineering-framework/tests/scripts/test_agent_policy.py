# SPDX-License-Identifier: Apache-2.0
"""Section 44.7: one agent policy, applied to Claude Code settings, CLAUDE.md and CI."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import agent_policy as ap
import pytest
import rules_harvest as rh
import yaml

ROOT = Path(__file__).resolve().parents[2]
TEMPLATES = ROOT / "templates"
DEFAULT = (TEMPLATES / "governance" / "agent-policy.yml").read_text()


def project(tmp_path: Path) -> Path:
    (tmp_path / ".engineering-framework.json").write_text(
        json.dumps({"prefix": "engineering-framework"})
    )
    (tmp_path / "CLAUDE.md").write_text("# CLAUDE.md — Demo\n\nRules.\n")
    (tmp_path / ".claude").mkdir()
    (tmp_path / ".claude" / "settings.json").write_text(
        json.dumps(
            {"permissions": {"allow": ["Bash(make:*)"], "deny": ["Read(./private/**)"]}}
        )
    )
    return tmp_path


def settings(root: Path) -> dict[str, list[str]]:
    data: dict[str, list[str]] = json.loads(
        (root / ".claude" / "settings.json").read_text()
    )["permissions"]
    return data


def test_sync_installs_default_and_applies_it(tmp_path: Path) -> None:
    root = project(tmp_path)
    changes = ap.sync(root, TEMPLATES)
    assert (root / "docs" / "agent-policy.yml").read_text() == DEFAULT
    assert any("installed" in c for c in changes)
    perms = settings(root)
    assert perms["allow"] == ["Bash(make:*)"]
    assert (
        perms["deny"][0] == "Read(./private/**)"
    )  # the project's own rule is kept, first
    for rule in (
        "Bash(git push --force:*)",
        "Bash(gh pr merge --admin:*)",
        "Read(./.env)",
        "Edit(./.env)",
    ):
        assert rule in perms["deny"]
    assert "Bash(npm publish:*)" in perms["ask"]
    claude = (root / "CLAUDE.md").read_text()
    assert claude.startswith("# CLAUDE.md — Demo\n\nRules.\n\n" + ap.BEGIN)
    assert "## Agent permissions" in claude and "- `terraform apply`" in claude
    assert ap.sync(root, TEMPLATES) == []  # idempotent


def test_dropped_rules_are_removed_and_own_rules_kept(tmp_path: Path) -> None:
    root = project(tmp_path)
    ap.sync(root, TEMPLATES)
    policy = (
        (root / "docs" / "agent-policy.yml")
        .read_text()
        .replace("    - terraform apply\n", "")
    )
    (root / "docs" / "agent-policy.yml").write_text(policy)
    ap.sync(root, TEMPLATES)
    perms = settings(root)
    assert "Bash(terraform apply:*)" not in perms["deny"]
    assert "Read(./private/**)" in perms["deny"]
    assert "- `terraform apply`" not in (root / "CLAUDE.md").read_text()


def test_invalid_policies_are_rejected(tmp_path: Path) -> None:
    root = project(tmp_path)
    (root / "docs").mkdir()
    (root / "docs" / "agent-policy.yml").write_text("schema: something-else\n")
    with pytest.raises(ap.PolicyError):
        ap.load(root)
    (root / "docs" / "agent-policy.yml").write_text(
        "schema: agent-policy/1\ncommands:\n  deny:\n    - npm publish\n  ask:\n    - npm publish\n"
    )
    with pytest.raises(ap.PolicyError, match="both deny and ask"):
        ap.load(root)
    assert ap.main(["check", "--root", str(root), "--base", "HEAD"]) == 1


def test_fallback_reader_matches_pyyaml() -> None:
    assert ap._read_simple(DEFAULT) == yaml.safe_load(DEFAULT)
    quoted = 'schema: agent-policy/1\nfiles:\n  deny_read:\n    - "**/*.pem"  # keys\n    - .env\n'
    assert ap._read_simple(quoted) == yaml.safe_load(quoted)
    with pytest.raises(ap.PolicyError):
        ap._read_simple("schema: agent-policy/1\n- stray\n")


def test_check_fails_on_never_change_files(tmp_path: Path) -> None:
    root = project(tmp_path)
    ap.sync(root, TEMPLATES)

    def git(*args: str) -> None:
        subprocess.run(["git", *args], cwd=root, check=True, capture_output=True)

    git("init", "-q")
    git("config", "user.email", "t@t")
    git("config", "user.name", "t")
    git("add", "-A")
    git("commit", "-qm", "base")
    base = subprocess.run(
        ["git", "rev-parse", "HEAD"],
        cwd=root,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    (root / "src.py").write_text("x = 1\n")
    git("add", "-A")
    git("commit", "-qm", "ordinary")
    assert ap.main(["check", "--root", str(root), "--base", base]) == 0
    (root / "config").mkdir()
    (root / "config" / ".env.production").write_text("X=1\n")
    git("add", "-A")
    git("commit", "-qm", "touch env")
    assert ap.main(["check", "--root", str(root), "--base", base]) == 1
    assert ap.violations(ap.load(root), ["config/.env.production", "README.md"]) == [
        "config/.env.production matches never-change rule '.env.*' in docs/agent-policy.yml"
    ]


def test_generated_block_is_not_harvested_as_project_rules(tmp_path: Path) -> None:
    root = project(tmp_path)
    ap.sync(root, TEMPLATES)
    assert "Agent permissions" not in rh._outside_blocks(
        (root / "CLAUDE.md").read_text()
    )


def test_wired_everywhere() -> None:
    assert "agent_policy.sync" in (ROOT / "scripts" / "claude_md.py").read_text()
    jobs = yaml.safe_load(
        (ROOT / ".github/workflows/reusable-merge-authority.yml").read_text()
    )["jobs"]
    assert "agent-policy" in jobs
    assert (
        "agent-policy.yml"
        in (ROOT / "templates/claude/framework-section.md").read_text()
    )
