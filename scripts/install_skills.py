#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Install the framework's Claude Code skills into a project (framework Section 44.2). Stdlib only.

Copies every skill folder from <source> (default: the framework's templates/skills) into
<project>/.claude/skills/<name>/. Idempotent and safe to re-run:

  installed   the skill was missing and has been copied
  unchanged   the project's copy is identical to the framework's
  updated     with --previous: the project's copy was identical to the PREVIOUS framework
              version's skill (never edited in the project), so it is replaced by the new one
  customized  the project's copy differs from the framework's (and from --previous): it is
              KEPT and a warning is printed. Customized skills are never overwritten.

Used by scripts/connect.sh (and so scripts/adopt.sh) at setup, and by scripts/framework_update.py
after each framework update, so new and improved skills reach existing projects.
Exit code 0 unless the source is missing or a skill folder has no SKILL.md.
"""

from __future__ import annotations

import argparse
import filecmp
import shutil
import sys
from pathlib import Path

SKILLS_DIR = Path(".claude") / "skills"
OUTCOMES = ("installed", "unchanged", "updated", "customized")


def _same_tree(a: Path, b: Path) -> bool:
    cmp = filecmp.dircmp(a, b)
    if cmp.left_only or cmp.right_only or cmp.funny_files:
        return False
    _, mismatch, errors = filecmp.cmpfiles(a, b, cmp.common_files, shallow=False)
    if mismatch or errors:
        return False
    return all(_same_tree(a / d, b / d) for d in cmp.common_dirs)


def install(
    source: Path, project: Path, previous: Path | None = None
) -> dict[str, list[str]]:
    """Install skills; return skill names keyed by outcome (see the module docstring)."""
    if not source.is_dir():
        raise SystemExit(f"Skill source not found: {source}")
    result: dict[str, list[str]] = {o: [] for o in OUTCOMES}
    dest_root = project / SKILLS_DIR
    for skill in sorted(p for p in source.iterdir() if p.is_dir()):
        if not (skill / "SKILL.md").is_file():
            raise SystemExit(f"{skill} has no SKILL.md")
        dest = dest_root / skill.name
        old = previous / skill.name if previous is not None else None
        if not dest.exists():
            dest_root.mkdir(parents=True, exist_ok=True)
            shutil.copytree(skill, dest)
            result["installed"].append(skill.name)
        elif dest.is_dir() and _same_tree(skill, dest):
            result["unchanged"].append(skill.name)
        elif (
            old is not None and old.is_dir() and dest.is_dir() and _same_tree(old, dest)
        ):
            shutil.rmtree(dest)
            shutil.copytree(skill, dest)
            result["updated"].append(skill.name)
        else:
            result["customized"].append(skill.name)
    return result


def main(argv: list[str] | None = None) -> int:
    framework_root = Path(__file__).resolve().parent.parent
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    ap.add_argument("--project", type=Path, default=Path("."))
    ap.add_argument(
        "--source", type=Path, default=framework_root / "templates" / "skills"
    )
    ap.add_argument(
        "--previous",
        type=Path,
        help="the previous framework version's templates/skills (used by framework_update.py)",
    )
    args = ap.parse_args(argv)
    result = install(args.source, args.project, args.previous)
    for name in result["installed"]:
        print(f"installed   .claude/skills/{name}")
    for name in result["updated"]:
        print(
            f"updated     .claude/skills/{name} (was unmodified; now the new framework version)"
        )
    for name in result["unchanged"]:
        print(f"unchanged   .claude/skills/{name}")
    for name in result["customized"]:
        print(
            f"WARNING customized .claude/skills/{name} differs from the framework version; "
            f"kept as is (compare with the framework's templates/skills/{name})"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
