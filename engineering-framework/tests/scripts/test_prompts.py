# SPDX-License-Identifier: Apache-2.0
"""The prompt library: every process has exactly one copy-paste prompt, all indexed."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
PROMPTS = ROOT / "prompts"
FILES = sorted(p for p in PROMPTS.glob("*.md") if p.name != "README.md")


def test_index_lists_every_prompt_and_nothing_missing() -> None:
    index = (PROMPTS / "README.md").read_text()
    linked = set(re.findall(r"\]\(([^)]+\.md)\)", index))
    assert {p.name for p in FILES} <= linked
    for link in linked:
        assert (PROMPTS / link).resolve().is_file(), link


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.stem)
def test_each_prompt_is_one_copy_paste_block(path: Path) -> None:
    text = path.read_text()
    assert text.startswith("# ")
    assert "**When:**" in text
    assert text.count("```text") == 1, "exactly one copy-paste block"
    block = text.split("```text", 1)[1].split("```", 1)[0]
    assert len(block.strip()) > 100


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.stem)
def test_prompts_never_merge_tag_deploy_or_take_secrets(path: Path) -> None:
    block = path.read_text().split("```text", 1)[1].split("```", 1)[0].lower()
    for forbidden in (
        "gh pr merge",
        "git tag",
        "--force",
        "paste the token here",
        "git push --tags",
    ):
        assert forbidden not in block, forbidden


def test_scripts_named_in_prompts_exist() -> None:
    for path in FILES:
        for script in re.findall(
            r"engineering-framework/scripts/([\w/.-]+\.(?:py|sh))", path.read_text()
        ):
            if "<" in script:
                continue
            assert (ROOT / "scripts" / script).is_file(), f"{path.name}: {script}"


def test_user_docs_have_no_manual_setup_steps() -> None:
    """Setup commands may appear only in the reference section of the integration guide."""
    readme = (ROOT / "README.md").read_text()
    usage = readme[readme.index("## Quick start") : readme.index("## How it works")]
    guide = (ROOT / "EXISTING_PROJECT_INTEGRATION.md").read_text()
    steps = guide[: guide.index("## Reference: what the prompts run")]
    gh = (ROOT / "templates/github/README.md").read_text()
    for name, text in (
        ("README", usage),
        ("integration guide", steps),
        ("templates README", gh),
    ):
        assert "```bash" not in text, f"{name} has a manual command block"


def test_start_here_prompt_routes_to_existing_procedures() -> None:
    text = (ROOT / "START_HERE_PROMPT.md").read_text()
    assert text.count("```text") == 1
    block = text.split("```text", 1)[1].split("```", 1)[0]
    routed = set(re.findall(r"prompts/([\w-]+\.md)", block))
    assert routed == {p.name for p in FILES} - {
        "disconnect.md",
        "record-approval.md",
        "verify-evidence.md",
        "enable-automatic-updates.md",
        "handle-update-pr.md",
    }
    assert "CLAUDE_CODE_SETUP_PROMPT.md" in block
    # Autonomous mode merges its own pull requests, but only once every required check passed,
    # and never forces, waives, weakens or handles secrets.
    assert "every required check" in block and "gh pr merge --merge" in block
    for forbidden in ("git push --force", "--admin", "paste the token"):
        assert forbidden not in block
    for rule in ("add waivers", "Weaken tests", "Force-push", "deployment commands"):
        assert rule in block


def test_autonomous_mode_is_persisted_in_claude_md() -> None:
    """2.4: the mode lives in CLAUDE.md so plain requests in later sessions use it."""
    section = (ROOT / "templates/claude/operating-mode-autonomous.md").read_text()
    assert section.startswith("## Operating mode: autonomous\n")
    start = (ROOT / "START_HERE_PROMPT.md").read_text()
    assert "scripts/claude_md.py" in start
    assert "scripts/claude_md.py" in (ROOT / "scripts/connect.sh").read_text()
    assert "sync_claude_md" in (ROOT / "scripts/framework_update.py").read_text()
    for limit in (
        "never self-approved",
        "weaken",
        "force-push",
        "deployment commands",
        "enterprise-regulated",
    ):
        assert limit in section, limit
