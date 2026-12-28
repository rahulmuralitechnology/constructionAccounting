"""Unit tests for scripts/install_skills.py (framework Section 44.2)."""

from __future__ import annotations

from pathlib import Path

import install_skills as ins
import pytest

FRAMEWORK_SKILLS = Path(__file__).resolve().parents[2] / "templates" / "skills"
EXPECTED = {
    "ai-feature-evaluation",
    "independent-verification",
    "contribute-upstream",
    "existing-project-audit",
    "greenfield-planning",
    "autonomous-delivery",
    "feature-delivery",
    "release-readiness",
    "security-review",
}


def make_skill(root: Path, name: str, text: str) -> None:
    (root / name).mkdir(parents=True, exist_ok=True)
    (root / name / "SKILL.md").write_text(text)


def test_framework_ships_expected_skills_with_frontmatter() -> None:
    names = {p.name for p in FRAMEWORK_SKILLS.iterdir() if p.is_dir()}
    assert names == EXPECTED
    for name in names:
        text = (FRAMEWORK_SKILLS / name / "SKILL.md").read_text()
        assert (
            text.startswith("---\n")
            and f"name: {name}\n" in text
            and "description:" in text
        )


def test_installs_all_then_is_idempotent(tmp_path: Path) -> None:
    first = ins.install(FRAMEWORK_SKILLS, tmp_path)
    assert set(first["installed"]) == EXPECTED
    second = ins.install(FRAMEWORK_SKILLS, tmp_path)
    assert set(second["unchanged"]) == EXPECTED
    assert (
        not second["installed"] and not second["customized"] and not second["updated"]
    )


def test_customized_skill_is_kept(tmp_path: Path) -> None:
    src = tmp_path / "src"
    make_skill(src, "s", "framework v1")
    proj = tmp_path / "proj"
    make_skill(proj / ".claude" / "skills", "s", "our own edits")
    result = ins.install(src, proj)
    assert result["customized"] == ["s"]
    assert (proj / ".claude/skills/s/SKILL.md").read_text() == "our own edits"


def test_unmodified_skill_is_updated_with_previous(tmp_path: Path) -> None:
    old, new, proj = tmp_path / "old", tmp_path / "new", tmp_path / "proj"
    make_skill(old, "s", "v1")
    make_skill(new, "s", "v2")
    make_skill(proj / ".claude" / "skills", "s", "v1")  # never edited in the project
    result = ins.install(new, proj, previous=old)
    assert result["updated"] == ["s"]
    assert (proj / ".claude/skills/s/SKILL.md").read_text() == "v2"


def test_customized_skill_is_kept_even_with_previous(tmp_path: Path) -> None:
    old, new, proj = tmp_path / "old", tmp_path / "new", tmp_path / "proj"
    make_skill(old, "s", "v1")
    make_skill(new, "s", "v2")
    make_skill(proj / ".claude" / "skills", "s", "v1 plus our edits")
    result = ins.install(new, proj, previous=old)
    assert result["customized"] == ["s"]
    assert (proj / ".claude/skills/s/SKILL.md").read_text() == "v1 plus our edits"


def test_extra_files_count_as_customization(tmp_path: Path) -> None:
    src, proj = tmp_path / "src", tmp_path / "proj"
    make_skill(src, "s", "same")
    make_skill(proj / ".claude" / "skills", "s", "same")
    (proj / ".claude/skills/s/notes.md").write_text("project notes")
    assert ins.install(src, proj)["customized"] == ["s"]


def test_rejects_skill_without_skill_md(tmp_path: Path) -> None:
    (tmp_path / "src" / "broken").mkdir(parents=True)
    with pytest.raises(SystemExit):
        ins.install(tmp_path / "src", tmp_path / "proj")
