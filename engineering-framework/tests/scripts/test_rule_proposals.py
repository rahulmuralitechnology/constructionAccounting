# SPDX-License-Identifier: Apache-2.0
"""Section 44.6: rules flow back from projects (rules_harvest.py, collect_proposals.py)."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import collect_proposals as cp
import pytest
import rules_harvest as rh

TEMPLATES = Path(__file__).resolve().parents[2] / "templates"
# Built from pieces so secret scanners never see a key-shaped literal in this file.
FAKE_VALUE = "abc" + "def" + "123456"
FAKE_KEY = "api" + "_key = " + FAKE_VALUE
FW_BLOCK = "<!-- BEGIN engineering-framework (generated) -->\nframework text\n<!-- END engineering-framework -->\n"


def project(root: Path) -> Path:
    root.mkdir(parents=True, exist_ok=True)
    (root / ".engineering-framework.json").write_text(
        json.dumps({"prefix": "engineering-framework", "version": "2.9.0"})
    )
    (root / "CLAUDE.md").write_text(
        "# CLAUDE.md — Shop\n\n## Project\n\n- **Purpose:** an online shop\n\n"
        "## Money rules\n\nAlways use the shared money formatter.\n"
        "Deploy key: " + FAKE_KEY + " on 10.0.0.5, ask ops@example.com\n\n"
        "## Conventions\n\n- <fill in a convention>\n\n" + FW_BLOCK
    )
    (root / "AGENTS.md").write_text(
        "Our agent note.\n\n<!-- BEGIN agent-rules (generated) -->\ncopy\n"
        "<!-- BEGIN engineering-framework (generated) -->\ninner\n<!-- END engineering-framework -->\n"
        "after inner\n<!-- END agent-rules -->\n"
    )
    skills = root / ".claude" / "skills"
    (skills / "release-notes").mkdir(parents=True)
    (skills / "release-notes" / "SKILL.md").write_text(
        "---\nname: release-notes\n---\n\nWrite notes.\n"
    )
    (skills / "feature-delivery").mkdir()
    shipped = (TEMPLATES / "skills" / "feature-delivery" / "SKILL.md").read_text()
    (skills / "feature-delivery" / "SKILL.md").write_text(
        shipped + "\n- Also run the smoke test.\n"
    )
    (skills / "security-review").mkdir()
    shutil.copy(
        TEMPLATES / "skills" / "security-review" / "SKILL.md",
        skills / "security-review" / "SKILL.md",
    )
    (root / ".cursor" / "rules").mkdir(parents=True)
    (root / ".cursor" / "rules" / "engineering-framework.mdc").write_text(
        "generated pointer\n"
    )
    (root / ".cursor" / "rules" / "ui.mdc").write_text("Use one Card component.\n")
    (root / "apps" / "web").mkdir(parents=True)
    (root / "apps" / "web" / "CLAUDE.md").write_text("Pages have one h1.\n")
    (root / "node_modules" / "x").mkdir(parents=True)
    (root / "node_modules" / "x" / "CLAUDE.md").write_text("ignore me\n")
    return root


def test_harvest_finds_only_project_owned_rules(tmp_path: Path) -> None:
    items = {(i.kind, i.path) for i in rh.harvest(project(tmp_path / "p"), TEMPLATES)}
    assert items == {
        ("project rules", "CLAUDE.md"),
        ("tool rules", "AGENTS.md"),
        ("new skill", ".claude/skills/release-notes/SKILL.md"),
        ("changed skill", ".claude/skills/feature-delivery/SKILL.md"),
        ("tool rules", ".cursor/rules/ui.mdc"),
        ("folder rules", "apps/web/CLAUDE.md"),
    }


def test_proposal_is_redacted_and_never_repeats(tmp_path: Path) -> None:
    root = project(tmp_path / "p")
    out = tmp_path / "proposal.md"
    items, redactions = rh.run(
        root, out, source="shop", templates=TEMPLATES, mark_sent=True
    )
    text = out.read_text()
    assert items == 6 and redactions == 3
    assert (
        FAKE_VALUE not in text
        and "10.0.0.5" not in text
        and "ops@example.com" not in text
    )
    assert "api_key = <redacted>" in text and "<ip>" in text and "<email>" in text
    assert (
        "framework text" not in text
        and "after inner" not in text
        and "inner" not in text
    )
    assert "Our agent note." in text and "## Money rules" in text
    assert "online shop" not in text and "fill in a convention" not in text
    assert "+- Also run the smoke test." in text
    assert text.startswith("---\nsource: shop\nframework_version: 2.9.0\n")
    assert (
        len(
            json.loads((root / ".engineering-framework.json").read_text())[
                "contributed"
            ]
        )
        == 6
    )
    out.unlink()
    assert rh.run(root, out, templates=TEMPLATES) == (0, 0) and not out.exists()
    (root / "apps" / "web" / "CLAUDE.md").write_text(
        "Pages have one h1 and a back button.\n"
    )
    assert rh.run(root, out, templates=TEMPLATES)[0] == 1


@pytest.mark.parametrize(
    ("raw", "clean"),
    [
        ("token: ghp_" + "a" * 36, "token: <github token>"),
        ("use sk-" + "b" * 20, "use <api key>"),
        ("cd /Users/rahul/src", "cd /home/<user>/src"),
        ("PASSWORD=hunter2hunter2", "PASSWORD=<redacted>"),
    ],
)
def test_redaction_patterns(raw: str, clean: str) -> None:
    assert rh.redact(raw)[0] == clean


def test_sources_need_consent_and_valid_names(tmp_path: Path) -> None:
    path = tmp_path / "sources.yml"
    path.write_text(
        "sources:\n"
        "  - {name: shop, repository: acme/shop, consent: 'owner, 2026-12-27'}\n"
        "  - {name: noconsent, repository: acme/x}\n"
        "  - {name: Bad Name, repository: acme/y, consent: yes}\n"
        "  - {name: shop, repository: acme/z, consent: yes}\n"
        "  - {name: badrepo, repository: 'not a repo', consent: yes}\n"
    )
    good, problems = cp.load_sources(path)
    assert [s["name"] for s in good] == ["shop"]
    assert len(problems) == 4


def test_collect_writes_inbox_and_state(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fw = tmp_path / "fw"
    (fw / "proposals").mkdir(parents=True)
    shutil.copytree(TEMPLATES, fw / "templates")
    (fw / "proposals" / "sources.yml").write_text(
        "sources:\n  - {name: shop, repository: acme/shop, consent: 'owner, 2026-12-27'}\n"
    )
    src = project(tmp_path / "remote")

    def fake_clone(repo: str, branch: str, dest: Path, token: str | None) -> bool:
        assert repo == "acme/shop" and token is None
        shutil.copytree(src, dest)
        return True

    monkeypatch.setattr(cp, "clone", fake_clone)
    written, problems = cp.collect(fw)
    assert (
        problems == []
        and len(written) == 1
        and written[0].startswith("proposals/inbox/shop-")
    )
    assert json.loads((fw / "proposals" / "state" / "shop.json").read_text())[
        "contributed"
    ]
    assert cp.collect(fw) == ([], [])


def test_framework_repo_ships_the_pieces() -> None:
    root = TEMPLATES.parent
    assert "proposals/**" in (root / "templates/claude/settings-deny.json").read_text()
    assert cp.load_sources(root / "proposals" / "sources.yml") == ([], [])
    assert (
        "contribute-upstream"
        in (root / "templates/claude/framework-section.md").read_text()
    )
    assert (root / ".claude/skills/review-proposals/SKILL.md").is_file()


def test_fresh_project_from_template_proposes_nothing() -> None:
    template = (TEMPLATES / "CLAUDE.md").read_text()
    assert rh.own_rules(template, template) == ""
