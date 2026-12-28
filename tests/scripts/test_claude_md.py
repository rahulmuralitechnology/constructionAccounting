# SPDX-License-Identifier: Apache-2.0
"""2.5: CLAUDE.md is kept current automatically, with the operating mode from the manifest."""

from __future__ import annotations

import json
from pathlib import Path

import claude_md as cm
import pytest

TEMPLATES = Path(__file__).resolve().parents[2] / "templates"


def project(tmp_path: Path, claude: str | None, mode: str | None = None) -> Path:
    data = {"prefix": "engineering-framework", "version": "2.5.0", "commit": "x" * 40}
    if mode:
        data["operating_mode"] = mode
    (tmp_path / ".engineering-framework.json").write_text(json.dumps(data))
    if claude is not None:
        (tmp_path / "CLAUDE.md").write_text(claude)
    return tmp_path


def text(root: Path) -> str:
    return (root / "CLAUDE.md").read_text()


def manifest(root: Path) -> dict:
    return json.loads((root / ".engineering-framework.json").read_text())


def test_new_project_gets_autonomous_mode_and_framework_section(tmp_path: Path) -> None:
    root = project(tmp_path, None)
    cm.sync(root, TEMPLATES)
    t = text(root)
    assert t.count("## Operating mode: autonomous") == 1
    assert t.count("<!-- BEGIN operating-mode") == 1
    assert t.count("<!-- BEGIN engineering-framework") == 1
    assert (
        t.index("## Project")
        < t.index("<!-- BEGIN operating-mode")
        < t.index("## Commands")
    )
    assert manifest(root)["operating_mode"] == "autonomous"


def test_existing_project_text_is_kept_and_sync_is_idempotent(tmp_path: Path) -> None:
    own = "# CLAUDE.md — Shop\n\n## Project\n\n- Our own facts\n\n## Commands\n\nmake test\n"
    root = project(tmp_path, own)
    cm.sync(root, TEMPLATES)
    first = text(root)
    assert "- Our own facts" in first and "make test" in first
    assert (
        first.index("- Our own facts")
        < first.index("## Operating mode")
        < first.index("make test")
    )
    assert cm.sync(root, TEMPLATES) == []
    assert text(root) == first


def test_review_mode_from_manifest(tmp_path: Path) -> None:
    root = project(tmp_path, "# X\n", mode="review")
    cm.sync(root, TEMPLATES)
    t = text(root)
    assert "## Operating mode: review" in t and "## Operating mode: autonomous" not in t


def test_switching_mode_replaces_the_block(tmp_path: Path) -> None:
    root = project(tmp_path, "# X\n")
    cm.sync(root, TEMPLATES)
    cm.main(["--root", str(root), "--mode", "review", "--templates", str(TEMPLATES)])
    t = text(root)
    assert (
        t.count("## Operating mode:") == 1
        and "review" in t.split("## Operating mode:")[1][:10]
    )


def test_legacy_unmarked_section_is_adopted_with_its_mode(tmp_path: Path) -> None:
    legacy = "# X\n\n## Project\n\n- p\n\n## Operating mode: review\n\nold text\n\n## Commands\n\nc\n"
    root = project(tmp_path, legacy)
    cm.sync(root, TEMPLATES)
    t = text(root)
    assert "old text" not in t and t.count("## Operating mode: review") == 1
    assert manifest(root)["operating_mode"] == "review"


def test_framework_block_is_refreshed_not_duplicated(tmp_path: Path) -> None:
    stale = "# X\n\n<!-- BEGIN engineering-framework (old) -->\nold rules\n<!-- END engineering-framework -->\n"
    root = project(tmp_path, stale)
    cm.sync(root, TEMPLATES)
    t = text(root)
    assert "old rules" not in t and t.count("<!-- BEGIN engineering-framework") == 1


def test_custom_prefix_is_used_in_paths(tmp_path: Path) -> None:
    root = project(tmp_path, "# X\n")
    data = manifest(root)
    data["prefix"] = "vendor/framework"
    (root / ".engineering-framework.json").write_text(json.dumps(data))
    cm.sync(root, TEMPLATES)
    t = text(root)
    assert (
        "vendor/framework/prompts/" in t and " engineering-framework/prompts" not in t
    )


def test_unknown_mode_is_refused(tmp_path: Path) -> None:
    root = project(tmp_path, "# X\n", mode="yolo")
    with pytest.raises(SystemExit):
        cm.sync(root, TEMPLATES)


def test_autonomous_section_routes_every_kind_of_request() -> None:
    body = (TEMPLATES / "claude" / "operating-mode-autonomous.md").read_text()
    for skill in (
        "feature-delivery",
        "greenfield-planning",
        "autonomous-delivery",
        "existing-project-audit",
        "security-review",
        "release-readiness",
        "ai-feature-evaluation",
        "independent-verification",
        "contribute-upstream",
    ):
        assert skill in body, skill
    assert "At the start of every session" in body


def test_settings_deny_rules_added_and_kept_idempotent(tmp_path: Path) -> None:
    root = project(tmp_path, None)
    (root / ".claude").mkdir()
    own = {"permissions": {"allow": ["Bash(make:*)"], "deny": ["Read(./secret/**)"]}}
    (root / ".claude" / "settings.json").write_text(json.dumps(own))
    assert cm.sync_settings(root, TEMPLATES)
    data = json.loads((root / ".claude" / "settings.json").read_text())
    deny = data["permissions"]["deny"]
    assert deny[0] == "Read(./secret/**)"
    assert data["permissions"]["allow"] == ["Bash(make:*)"]
    assert "Read(./**/node_modules/**)" in deny
    assert "Read(./engineering-framework/tests/**)" in deny
    assert cm.sync_settings(root, TEMPLATES) == []


def test_settings_use_custom_prefix_and_skip_invalid_json(tmp_path: Path) -> None:
    root = project(tmp_path, None)
    data = manifest(root)
    data["prefix"] = "vendor/fw"
    (root / ".engineering-framework.json").write_text(json.dumps(data))
    cm.sync_settings(root, TEMPLATES)
    deny = json.loads((root / ".claude" / "settings.json").read_text())["permissions"][
        "deny"
    ]
    assert "Read(./vendor/fw/tests/**)" in deny
    (root / ".claude" / "settings.json").write_text("{not json")
    assert "not valid JSON" in cm.sync_settings(root, TEMPLATES)[0]


def test_framework_section_has_token_budget() -> None:
    body = (TEMPLATES / "claude" / "framework-section.md").read_text()
    assert "### Token budget" in body
    assert "## Code map" in (TEMPLATES / "CLAUDE.md").read_text()
