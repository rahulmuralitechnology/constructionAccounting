"""Guards the CLAUDE.md template against drift from the setup prompt (CLAUDE_CODE_SETUP_PROMPT.md).

Step 6 of the setup prompt tells Claude Code how to fill every placeholder. If a placeholder is
added to or removed from the template, this test fails until the prompt is updated as well.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLACEHOLDER = re.compile(r"<[A-Za-z][^>]*>")

EXPECTED_TEMPLATE = {
    "<PROJECT NAME>",
    "<one or two sentences>",
    "<A – New | B – Existing | C – Partially built>",
    "<date>",
    "<short>",
    "<languages, frameworks, database, hosting>",
    "<list 3–6>",
    "<short SHA>",
    "<command>",
    "<convention>",
    "<Conventional Commits with requirement ID, e.g. `feat(FR-012): ...`>",
    "<link or summary>",
    "<code map>",
}


def placeholders(path: Path) -> set[str]:
    return set(PLACEHOLDER.findall(path.read_text(encoding="utf-8")))


def test_template_placeholders_are_the_ones_the_prompt_fills() -> None:
    assert placeholders(ROOT / "templates" / "CLAUDE.md") == EXPECTED_TEMPLATE


def test_framework_section_only_has_stack_placeholder() -> None:
    found = placeholders(ROOT / "templates" / "claude" / "framework-section.md")
    assert found == {"<stack>"}


def test_prompt_covers_each_template_area() -> None:
    prompt = (ROOT / "CLAUDE_CODE_SETUP_PROMPT.md").read_text(encoding="utf-8")
    step6 = prompt[prompt.index("6. Fill in CLAUDE.md") : prompt.index("7. Report")]
    for phrase in (
        "Project:",
        "Commands:",
        "Code map:",
        "Conventions:",
        "Where things live:",
        "Facts last verified:",
        "<stack>",
        "TODO(confirm)",
        "ALREADY HAD its own CLAUDE.md",
        "grep -nE",
    ):
        assert phrase in step6, phrase
