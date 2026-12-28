#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Collect rule proposals from projects that opted in (framework repository only).

Reads proposals/sources.yml, clones each listed repository (shallow, read-only), runs
scripts/rules_harvest.py on it against this repository's templates, and writes new proposals to
proposals/inbox/<name>-<date>.md. Digests already collected are kept in
proposals/state/<name>.json, so each run proposes only what changed. A source is collected only
when it records the owner's consent. Private repositories need FRAMEWORK_COLLECT_TOKEN (read
access to Contents); public ones need nothing. Run by .github/workflows/collect-proposals.yml.
Framework Section 44.6.
"""

from __future__ import annotations

import argparse
import base64
import os
import re
import subprocess
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
import rules_harvest

ROOT = Path(__file__).resolve().parents[1]
_NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,62}$")
_REPO = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")


def load_sources(path: Path) -> tuple[list[dict[str, str]], list[str]]:
    """Valid sources and the problems found in the file."""
    data = yaml.safe_load(path.read_text(encoding="utf-8")) if path.is_file() else None
    entries = (data or {}).get("sources") or []
    good, problems = [], []
    seen: set[str] = set()
    for n, entry in enumerate(entries, 1):
        if not isinstance(entry, dict):
            problems.append(f"source {n}: not a mapping")
            continue
        name = str(entry.get("name", ""))
        repo = str(entry.get("repository", ""))
        consent = str(entry.get("consent", "")).strip()
        if not _NAME.match(name) or name in seen:
            problems.append(f"source {n}: name must be unique lowercase-with-dashes")
        elif not _REPO.match(repo):
            problems.append(f"{name}: repository must be owner/repo")
        elif not consent:
            problems.append(f"{name}: no consent recorded; not collected")
        else:
            seen.add(name)
            good.append(
                {
                    "name": name,
                    "repository": repo,
                    "branch": str(entry.get("branch", "")),
                }
            )
    return good, problems


def clone(repo: str, branch: str, dest: Path, token: str | None) -> bool:
    cmd = ["git"]
    if token:
        auth = base64.b64encode(f"x-access-token:{token}".encode()).decode()
        cmd += [
            "-c",
            f"http.https://github.com/.extraheader=AUTHORIZATION: basic {auth}",
        ]
    cmd += ["clone", "--quiet", "--depth", "1"]
    if branch:
        cmd += ["--branch", branch]
    cmd += [f"https://github.com/{repo}.git", str(dest)]
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0"}
    # Bandit: fixed git argv built from validated owner/repo, no shell.
    done = subprocess.run(cmd, check=False, capture_output=True, env=env)  # nosec B603
    return done.returncode == 0


def collect(root: Path = ROOT, token: str | None = None) -> tuple[list[str], list[str]]:
    """Return (proposal files written, problems)."""
    sources, problems = load_sources(root / "proposals" / "sources.yml")
    written = []
    today = datetime.now(UTC).date().isoformat()
    for src in sources:
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "repo"
            if not clone(src["repository"], src["branch"], dest, token):
                problems.append(f"{src['name']}: could not clone {src['repository']}")
                continue
            out = root / "proposals" / "inbox" / f"{src['name']}-{today}.md"
            items, _ = rules_harvest.run(
                dest,
                out,
                source=src["name"],
                templates=root / "templates",
                state=root / "proposals" / "state" / f"{src['name']}.json",
                mark_sent=True,
            )
            if items:
                written.append(out.relative_to(root).as_posix())
    return written, problems


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", type=Path, default=ROOT)
    args = ap.parse_args(argv)
    written, problems = collect(
        args.root.resolve(), os.environ.get("FRAMEWORK_COLLECT_TOKEN") or None
    )
    for p in problems:
        print(f"warning: {p}")
    for w in written:
        print(f"new proposal: {w}")
    if "GITHUB_OUTPUT" in os.environ:
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as fh:
            fh.write(f"proposals={len(written)}\n")
    if not written:
        print("No new proposals.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
