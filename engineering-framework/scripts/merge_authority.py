#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Merge authority (2.11, framework Section 29.7): who may merge a change, and what it needs.

Passing CI shows a change works; it does not give anyone authority to impose a consequential
change. This script classifies a change by what it touches and whether it can be undone:

  auto                CI passing is enough (documentation, tests, ordinary code).
  approval            a person other than the pull request's author must approve it on GitHub:
                      authentication, sessions, cryptography, secrets, permissions and roles,
                      payments and billing, personal data, CI workflows, the agent and merge
                      policies, and the project's operating mode.
  approval+rollback   as approval, and the pull request description records where the backup is
                      and how to roll back ("Backup:" and "Rollback:" lines): database
                      migrations and schema files, and destructive SQL (DROP, TRUNCATE, DELETE
                      without WHERE).

Documentation-only changes stay `auto` even in sensitive areas (a policy text is not the
logic). The vendored framework folder is skipped: those changes were reviewed in the framework
repository. A project can add or exempt paths in docs/merge-policy.yml.

  merge_authority.py classify [--base REF] [--head REF]          # local, before merging
  merge_authority.py check --pull-request N [--repo owner/name]  # CI; needs GITHUB_TOKEN

`check` exits 1 until the change has what its level needs. The CI job re-runs on every review,
so the check turns green when a person approves. The agent never merges while it is red or
pending (CLAUDE.md), and never uses an administrator override. When the agent pushes with the
owner's login, the owner is the pull request's author on GitHub and cannot approve it; a sole
owner approves by merging it themselves. Standard library only (PyYAML optional for the policy).
"""

from __future__ import annotations

import argparse
import fnmatch
import json
import os
import re
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
import approvals
from impact import DOC_FILE, SCHEMA, TEST_FILE, sensitive

LEVELS = ("auto", "approval", "approval+rollback")
GOVERNANCE = (
    ".github/workflows/*",
    ".github/CODEOWNERS",
    "CODEOWNERS",
    "docs/merge-policy.yml",
    "docs/agent-policy.yml",
    "docs/approvals.yml",
    ".claude/settings.json",
)
# A SQL statement shape, not a mention: "DROP TABLE x", "TRUNCATE [TABLE] x", "DELETE FROM x"
# ending the statement (no WHERE). Prose such as "DROP, TRUNCATE, DELETE" does not match.
DESTRUCTIVE_SQL = re.compile(
    r"^\+(?!\s*(#|//|--|\*|/\*))(?!\+\+).*\b(drop\s+(table|column|schema|database)\s+(if\s+exists\s+)?[\w.\"`]+|"
    r"truncate\s+(table\s+)?[\w.\"`]+\s*(;|$|[\"'])|"
    r"delete\s+from\s+[\w.\"`]+\s*(;|$|[\"']))",
    re.IGNORECASE | re.MULTILINE,
)
_FILLED = re.compile(
    r"^\s*[-*]?\s*\**(backup|rollback)\**\s*:\s*(.+)$", re.IGNORECASE | re.MULTILINE
)
_PLACEHOLDER = re.compile(r"^(<[^>]*>|tbd|todo|n/?a|none|-+|\.+)$", re.IGNORECASE)


@dataclass
class Verdict:
    level: str = "auto"
    reasons: list[str] = field(default_factory=list)

    def raise_to(self, level: str, reason: str) -> None:
        if LEVELS.index(level) > LEVELS.index(self.level):
            self.level = level
        self.reasons.append(f"{level}: {reason}")


def load_policy(root: Path) -> dict[str, Any]:
    path = root / "docs" / "merge-policy.yml"
    if not path.is_file():
        return {}
    try:
        import yaml
    except (
        ImportError
    ):  # pragma: no cover - PyYAML ships with the framework requirements
        return {}
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    return data if isinstance(data, dict) else {}


def _match(path: str, patterns: list[str] | tuple[str, ...]) -> bool:
    return any(
        fnmatch.fnmatch(path, p) or path.startswith(p.rstrip("*"))
        for p in patterns
        if p
    )


def classify(
    changes: list[tuple[str, str]],
    diff: dict[str, str],
    prefix: str = "engineering-framework",
    policy: dict[str, Any] | None = None,
) -> Verdict:
    """changes: (status, path) pairs; diff: path -> unified diff text (added lines start with +)."""
    policy = policy or {}
    exempt = [f"{prefix}/*", *policy.get("exempt", [])]
    extra_approval = list(policy.get("approval", []))
    extra_rollback = list(policy.get("approval_and_rollback", []))
    v = Verdict()
    for _status, path in changes:
        if _match(path, exempt):
            continue
        text = diff.get(path, "")
        if _match(path, extra_rollback):
            v.raise_to(
                "approval+rollback", f"{path} is listed in docs/merge-policy.yml"
            )
        elif _match(path, extra_approval):
            v.raise_to("approval", f"{path} is listed in docs/merge-policy.yml")
        if _match(path, GOVERNANCE):
            v.raise_to("approval", f"{path} changes CI or the agent and merge rules")
            continue
        if path == ".engineering-framework.json" and re.search(
            r"^[+-].*operating_mode", text, re.MULTILINE
        ):
            v.raise_to("approval", "the project's operating mode changes")
            continue
        if DOC_FILE.search(path):
            continue  # documentation never carries the logic, even in a sensitive area
        if SCHEMA.search(path):
            v.raise_to(
                "approval+rollback", f"{path} changes the database schema or data"
            )
        if DESTRUCTIVE_SQL.search(text) and not TEST_FILE.search(path):
            v.raise_to("approval+rollback", f"{path} adds destructive SQL")
        if sensitive(path):
            v.raise_to(
                "approval",
                f"{path} is security, permission, payment or personal-data code",
            )
    if not v.reasons:
        v.reasons.append("auto: no high-impact or irreversible area is touched")
    return v


def rollback_recorded(body: str) -> list[str]:
    """Missing items among Backup and Rollback in a pull request description."""
    found = {
        m.group(1).lower()
        for m in _FILLED.finditer(body or "")
        if not _PLACEHOLDER.match(m.group(2).strip())
    }
    return [f"'{k.title()}:' line" for k in ("backup", "rollback") if k not in found]


def decide(
    verdict: Verdict,
    author: str,
    reviews: list[dict[str, Any]],
    body: str,
    required: int = 1,
) -> list[str]:
    """Problems that block the merge; empty means it may merge."""
    if verdict.level == "auto":
        return []
    states = approvals.latest_states(reviews)
    approvers = sorted(u for u, s in states.items() if s == "APPROVED" and u != author)
    blocked = [u for u, s in states.items() if s == "CHANGES_REQUESTED"]
    problems = []
    if blocked:
        problems.append(f"changes requested by {', '.join(sorted(blocked))}")
    if len(approvers) < required:
        problems.append(
            f"needs {required} approving review(s) from someone other than the author "
            f"({author}); has {len(approvers)}"
        )
    if verdict.level == "approval+rollback":
        missing = rollback_recorded(body)
        if missing:
            problems.append("the description must record " + " and ".join(missing))
    return problems


def _git(root: Path, *args: str) -> str:
    # Bandit: fixed git argv, no shell.
    done = subprocess.run(  # nosec B603 B607
        ["git", *args], cwd=root, check=True, capture_output=True, text=True
    )
    return done.stdout


def local_changes(
    root: Path, base: str, head: str
) -> tuple[list[tuple[str, str]], dict[str, str]]:
    names = _git(root, "diff", "--name-status", "--no-renames", f"{base}...{head}")
    changes = [
        tuple(line.split("\t", 1)) for line in names.splitlines() if "\t" in line
    ]
    diff = {p: _git(root, "diff", f"{base}...{head}", "--", p) for _s, p in changes}
    return [(s, p) for s, p in changes], diff


def report(verdict: Verdict, problems: list[str] | None = None) -> str:
    lines = [f"Merge authority: {verdict.level}"] + [
        f"  - {r}" for r in verdict.reasons
    ]
    if problems is not None:
        lines += [f"  BLOCKED: {p}" for p in problems] or [
            "  OK: this change may merge."
        ]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("classify")
    c.add_argument("--root", type=Path, default=Path.cwd())
    c.add_argument("--base", default="origin/HEAD")
    c.add_argument("--head", default="HEAD")
    k = sub.add_parser("check")
    k.add_argument("--root", type=Path, default=Path.cwd())
    k.add_argument("--pull-request", type=int, required=True)
    k.add_argument("--repo")
    k.add_argument("--approvers-required", type=int, default=1)
    args = ap.parse_args(argv)
    root = args.root.resolve()
    manifest = root / ".engineering-framework.json"
    prefix = "engineering-framework"
    if manifest.is_file():
        prefix = str(
            json.loads(manifest.read_text(encoding="utf-8")).get("prefix", prefix)
        )
    policy = load_policy(root)
    if args.cmd == "classify":
        changes, diff = local_changes(root, args.base, args.head)
        print(report(classify(changes, diff, prefix, policy)))
        return 0
    try:
        fetch, repo = approvals.fetch_from_env(args.repo)
        pr = fetch(f"/repos/{repo}/pulls/{args.pull_request}")
        files = fetch(f"/repos/{repo}/pulls/{args.pull_request}/files?per_page=100")
        reviews = fetch(f"/repos/{repo}/pulls/{args.pull_request}/reviews?per_page=100")
    except approvals.ApprovalError as exc:
        print(f"BLOCKED: cannot check merge authority ({exc}); failing closed.")
        return 1
    changes = [(f.get("status", "modified"), f["filename"]) for f in files]
    diff = {f["filename"]: f.get("patch", "") for f in files}
    verdict = classify(changes, diff, prefix, policy)
    required = max(args.approvers_required, int(policy.get("approvers", 1)))
    problems = decide(
        verdict, pr["user"]["login"], reviews, pr.get("body") or "", required
    )
    out = report(verdict, problems)
    print(out)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as fh:
            fh.write("```\n" + out + "\n```\n")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
