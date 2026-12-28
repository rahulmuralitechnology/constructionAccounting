# SPDX-License-Identifier: Apache-2.0
"""sections/ must match FRAMEWORK.md (scripts/split_framework.py)."""

from __future__ import annotations

from pathlib import Path

import split_framework as sf

ROOT = Path(__file__).resolve().parents[2]


def test_sections_are_current() -> None:
    assert sf.main(["--root", str(ROOT), "--check"]) == 0, (
        "run scripts/split_framework.py"
    )


def test_split_keeps_every_line_and_numbers_files() -> None:
    text = (ROOT / sf.SOURCE).read_text(encoding="utf-8")
    files = sf.split(text)
    body = "".join(
        c[len(sf.GENERATED) :] for n, c in sorted(files.items()) if n != "INDEX.md"
    )

    def lines(t: str) -> list[str]:
        return sorted(line for line in t.splitlines() if line.strip())

    assert lines(body) == lines(text)
    assert any(n.startswith("28-") for n in files)
    assert any(n.startswith("29-") for n in files)
    assert "`28-" in files["INDEX.md"]


def test_check_detects_stale(tmp_path: Path) -> None:
    (tmp_path / sf.SOURCE).write_text("# SECTION 1 — ONE\n\ntext\n", encoding="utf-8")
    assert sf.main(["--root", str(tmp_path), "--check"]) == 1
    assert sf.main(["--root", str(tmp_path)]) == 0
    assert (tmp_path / "sections" / "01-one.md").is_file()
    assert sf.main(["--root", str(tmp_path), "--check"]) == 0


def test_framework_header_matches_version_and_changelog() -> None:
    """The framework file states the released version; it must never drift from VERSION."""
    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    head = (ROOT / sf.SOURCE).read_text(encoding="utf-8")[:2000]
    assert f"**VERSION:** {version}" in head, "update the VERSION line in FRAMEWORK.md"
    changelog = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    marker = f"## [{version}] – "
    assert marker in changelog, f"CHANGELOG.md has no entry for {version}"
    date = changelog.split(marker, 1)[1][:10]
    assert f"**RELEASE DATE:** {date}" in head, (
        "update the RELEASE DATE line in FRAMEWORK.md"
    )
    assert "Claude Code –" not in head.split("\n", 2)[1], (
        "the subtitle must not name one tool"
    )
