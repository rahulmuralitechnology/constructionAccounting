#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Split FRAMEWORK.md into one file per section. Standard library only.

The single framework file (about 90 KB, roughly 22k tokens) stays the source of truth. This
script writes `sections/NN-slug.md` for each "# SECTION NN — TITLE" plus `sections/INDEX.md`,
so Claude Code can open only the section a task needs (about 1–3k tokens) instead of the whole
framework. Never edit the files in sections/ by hand: edit the framework file and re-run.

  python3 scripts/split_framework.py           # regenerate sections/
  python3 scripts/split_framework.py --check   # exit 1 if sections/ is out of date (CI)
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

SOURCE = "FRAMEWORK.md"
OUT = "sections"
_HEADING = re.compile(r"^# (?:SECTION (\d+) — (.+)|(.+))$")
GENERATED = (
    f"<!-- Generated from {SOURCE} by scripts/split_framework.py. Do not edit; "
    "edit the framework file and re-run the script. -->\n\n"
)


def slug(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60].rstrip("-")


def split(text: str) -> dict[str, str]:
    """Return {file name: content}, including INDEX.md."""
    parts: list[tuple[str, str, str, list[str]]] = []  # (number, title, file, lines)
    for line in text.splitlines(keepends=True):
        m = _HEADING.match(line.rstrip("\n"))
        if m:
            if m.group(1) is not None:
                num, title = m.group(1), m.group(2).strip()
                name = f"{int(num):02d}-{slug(title)}.md"
            else:
                num, title = "", m.group(3).strip()
                name = "00a-introduction.md" if not parts else f"99-{slug(title)}.md"
            parts.append((num, title, name, [line]))
        elif parts:
            parts[-1][3].append(line)
    files: dict[str, str] = {}
    rows = []
    for num, title, name, lines in parts:
        body = "".join(lines).rstrip("\n") + "\n"
        files[name] = GENERATED + body
        label = num if num else "—"
        rows.append(f"| {label} | {title} | `{name}` | {len(body) // 4:,} |")
    files["INDEX.md"] = (
        GENERATED + "# Framework sections\n\n"
        "Open only the section a task needs. Section numbers match the references in CLAUDE.md, "
        "the skills and the framework itself (Section 9.2 is in the Section 9 file).\n\n"
        "| Section | Title | File | ≈ tokens |\n|---|---|---|---|\n"
        + "\n".join(rows)
        + "\n"
    )
    return files


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    ap.add_argument("--check", action="store_true", help="fail if sections/ is stale")
    args = ap.parse_args(argv)
    root = args.root.resolve()
    files = split((root / SOURCE).read_text(encoding="utf-8"))
    out = root / OUT
    existing = {p.name: p for p in out.glob("*.md")} if out.is_dir() else {}
    stale = sorted(
        n
        for n, c in files.items()
        if n not in existing or existing[n].read_text(encoding="utf-8") != c
    ) + sorted(n for n in existing if n not in files)
    if args.check:
        if stale:
            print(
                f"{OUT}/ is out of date ({', '.join(stale)}). Run scripts/split_framework.py."
            )
            return 1
        print(f"{OUT}/ is current ({len(files)} files).")
        return 0
    out.mkdir(exist_ok=True)
    for name, path in existing.items():
        if name not in files:
            path.unlink()
    for name, content in files.items():
        (out / name).write_text(content, encoding="utf-8")
    print(f"Wrote {len(files)} files to {OUT}/ ({len(stale)} changed).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
