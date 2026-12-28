# SPDX-License-Identifier: Apache-2.0
"""Delivery practices: templates exist and the rules reach CLAUDE.md, the skills and the framework."""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FRAMEWORK = (ROOT / "FRAMEWORK.md").read_text(encoding="utf-8")


def read(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


def test_templates_exist_and_cite_their_sections() -> None:
    for name, section in (
        ("ROADMAP.md", "29.6"),
        ("documentation-map.md", "18.1"),
        ("production-environment.md", "21.1"),
    ):
        assert f"Section {section}" in read(f"templates/docs/{name}"), name
        assert f"templates/docs/{name}" in FRAMEWORK, name


def test_framework_has_new_subsections() -> None:
    for heading in (
        "## 10.1 One design system",
        "## 10.2 Accessible by construction",
        "## 10.3 Plain-language terminology",
        "## 18.1 Documentation map",
        "## 18.2 Document what you discover",
        "## 18.3 No secrets in documentation",
        "## 21.1 Production environment card",
        "## 29.6 Feature status in the roadmap",
        "## 44.4 Several AI coding tools",
        "## 44.5 Rules scoped to where they apply",
        "## 8.1 Generated code, errors and simplicity",
        "## 9.3 Database roles and migration discipline",
        "## 10.4 Interaction patterns that are never optional",
        "## 11.9 Independent verification agent",
        "## 12.7 Audit and access by construction",
        "## 17.1 Build journal and daily checkpoint",
        "## 18.4 One home per fact",
        "## 9.4 API contract and conventions",
        "## 18.5 README as the front door",
    ):
        assert heading in FRAMEWORK, heading


def test_roadmap_status_values_match_framework() -> None:
    status = "`Completed — YYYY-MM-DD — <test> passed (<targets>)`"
    assert status in FRAMEWORK
    assert status in read("templates/docs/ROADMAP.md")


def test_claude_md_and_skills_carry_the_rules() -> None:
    section = read("templates/claude/framework-section.md")
    assert "### Delivery rules" in section
    for path in (
        "docs/ROADMAP.md",
        "docs/documentation-map.md",
        "production-environment.md",
    ):
        assert path in section, path
    feature = read("templates/skills/feature-delivery/SKILL.md")
    assert "In progress" in feature and "documentation-map.md" in feature
    assert "production-environment.md" in read(
        "templates/skills/release-readiness/SKILL.md"
    )


def test_verifier_agent_and_skill() -> None:
    agent = read("templates/agents/verifier.md")
    assert agent.startswith("---\nname: verifier\n")
    assert "Never edits application code" in agent
    skill = read("templates/skills/independent-verification/SKILL.md")
    assert "templates/agents/verifier.md" in skill
    assert "independent-verification" in read("templates/claude/framework-section.md")
