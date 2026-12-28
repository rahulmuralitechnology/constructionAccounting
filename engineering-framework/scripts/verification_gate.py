#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Independent verification gate (2.11, framework Section 11.9).

A builder can write a requirement, the code and a test that are all wrong in the same way. For
high-impact requirements the framework therefore asks for a second opinion from a verifier that
did not build the change, and this gate checks that it happened, for the code being merged.

For every requirement the traceability report marks VERIFIED at an enforced risk, at least one
verifier report `verification/<module>/reports/<run>/verification.json` must:

  1. list the requirement, with result "pass" and no open defects;
  2. be bound to this commit: its `commit` is HEAD, or an ancestor of HEAD with no change since
     then in the paths it `covers` (a report for older code is stale);
  3. be independent: `verifier` differs from `builder`, the verifier's own tests exist under
     `verification/<module>/`, and every commit that touched the verifier's files there (all but
     the builder's handoff: requirements.md, changelog.md, notes.md) carries the trailer
     `Verifier-Run: <run>` of a report in it (so the builder did not write or edit them).

Which risks are enforced comes from `independent_verification` in .engineering-framework.json:
`critical` (default: critical enforced, high warned), `high` (high and critical enforced),
`warn` (nothing enforced, everything warned) or `off`. Warnings print but do not fail.

    verification_gate.py --root . --traceability reports/traceability.json [--head SHA]

Exit 1 when an enforced requirement lacks a valid report. Standard library only. When an agent
and the owner share one GitHub login, provenance cannot be proven cryptographically; the gate
detects missing, stale, self-verified and hand-edited verification, which is what goes wrong in
practice. Report schema: `verification/1` (see templates/agents/verifier.md).
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

SCHEMA = "verification/1"
MODES = {
    "off": ((), ()),
    "warn": ((), ("high", "critical")),
    "critical": (("critical",), ("high",)),
    "high": (("high", "critical"), ()),
}
# The builder's handoff files in verification/<module>/; everything else there is the verifier's.
HANDOFF = ("requirements.md", "changelog.md", "notes.md")
TEST_SUFFIXES = (
    ".py",
    ".ts",
    ".js",
    ".mjs",
    ".java",
    ".kt",
    ".go",
    ".rb",
    ".cs",
    ".feature",
)


@dataclass
class Report:
    path: Path
    data: dict[str, Any]

    @property
    def module_dir(self) -> Path:
        # verification/<module>/reports/<run>/verification.json -> verification/<module>
        return self.path.parents[2]


def _git(root: Path, *args: str) -> subprocess.CompletedProcess[str]:
    # Bandit: fixed git argv, no shell.
    return subprocess.run(  # nosec B603 B607
        ["git", *args], cwd=root, check=False, capture_output=True, text=True
    )


def load_reports(root: Path) -> tuple[list[Report], list[str]]:
    reports: list[Report] = []
    problems: list[str] = []
    for path in sorted((root / "verification").glob("*/reports/*/verification.json")):
        rel = path.relative_to(root).as_posix()
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            problems.append(f"{rel}: unreadable ({exc})")
            continue
        if not isinstance(data, dict) or data.get("schema") != SCHEMA:
            problems.append(f"{rel}: not a {SCHEMA} report")
            continue
        reports.append(Report(path, data))
    return reports, problems


def _bound(root: Path, report: Report, head: str) -> str | None:
    commit = str(report.data.get("commit", ""))
    covers = [str(c) for c in report.data.get("covers") or []]
    if len(commit) != 40:
        return "no full commit SHA"
    if not covers:
        return "no 'covers' paths, so staleness cannot be checked"
    if commit == head:
        return None
    if _git(root, "merge-base", "--is-ancestor", commit, head).returncode != 0:
        return f"commit {commit[:12]} is not in this history"
    if _git(root, "diff", "--quiet", commit, head, "--", *covers).returncode != 0:
        return f"stale: {', '.join(covers)} changed since {commit[:12]}"
    return None


def _independent(root: Path, report: Report, runs: set[str]) -> str | None:
    verifier = str(report.data.get("verifier", "")).strip()
    builder = str(report.data.get("builder", "")).strip()
    if not verifier or not builder:
        return "'verifier' and 'builder' must both be recorded"
    if verifier == builder:
        return f"self-verified: verifier and builder are both {verifier!r}"
    folder = report.module_dir
    tests = [
        p
        for p in folder.rglob("*")
        if p.is_file()
        and p.suffix in TEST_SUFFIXES
        and "reports" not in p.relative_to(folder).parts
    ]
    if not tests:
        return f"no verifier tests under {folder.relative_to(root).as_posix()}/"
    rel = folder.relative_to(root).as_posix()
    exclude = [f":(exclude){rel}/{name}" for name in HANDOFF]
    log = _git(root, "log", "--format=%H%x1f%B%x1e", "--", rel, *exclude)
    if log.returncode != 0:
        return None  # not a git checkout: nothing more can be checked
    for entry in filter(None, (e.strip() for e in log.stdout.split("\x1e"))):
        sha, _, body = entry.partition("\x1f")
        marked = {
            line.split(":", 1)[1].strip()
            for line in body.splitlines()
            if line.lower().startswith("verifier-run:")
        }
        if not marked & runs:
            return f"commit {sha[:12]} changed {rel}/ without a 'Verifier-Run:' trailer"
    return None


def check(
    root: Path, trace: dict[str, Any], head: str, mode: str
) -> tuple[list[str], list[str]]:
    """Return (errors, warnings)."""
    enforced, warned = MODES[mode]
    reports, problems = load_reports(root)
    runs_by_module: dict[Path, set[str]] = {}
    for r in reports:
        runs_by_module.setdefault(r.module_dir, set()).add(
            str(r.data.get("run", r.path.parent.name))
        )
    errors: list[str] = []
    warnings: list[str] = []
    for req in trace.get("requirements", []):
        risk = str(req.get("risk") or "medium")
        if req.get("outcome") != "VERIFIED" or risk not in enforced + warned:
            continue
        rid = str(req.get("id"))
        reasons = []
        ok = False
        for r in reports:
            if rid not in (r.data.get("requirements") or []):
                continue
            rel = r.path.relative_to(root).as_posix()
            if (
                r.data.get("result") != "pass"
                or int(r.data.get("open_defects", 1)) != 0
            ):
                reasons.append(f"{rel}: result is not a clean pass")
                continue
            why = _bound(root, r, head) or _independent(
                root, r, runs_by_module[r.module_dir]
            )
            if why:
                reasons.append(f"{rel}: {why}")
                continue
            ok = True
            break
        if ok:
            continue
        detail = "; ".join(reasons) or "no verifier report lists it"
        msg = f"{rid} ({risk}) has no valid independent verification: {detail}"
        (errors if risk in enforced else warnings).append(msg)
    return problems + errors, warnings


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", type=Path, default=Path.cwd())
    ap.add_argument(
        "--traceability", type=Path, default=Path("reports/traceability.json")
    )
    ap.add_argument("--head", help="commit being verified (default: HEAD)")
    args = ap.parse_args(argv)
    root = args.root.resolve()
    manifest = root / ".engineering-framework.json"
    data = (
        json.loads(manifest.read_text(encoding="utf-8")) if manifest.is_file() else {}
    )
    mode = str(data.get("independent_verification", "critical"))
    if mode not in MODES:
        print(
            f"independent_verification must be one of {', '.join(MODES)}; got {mode!r}"
        )
        return 1
    trace_path = (
        args.traceability
        if args.traceability.is_absolute()
        else root / args.traceability
    )
    trace = json.loads(trace_path.read_text(encoding="utf-8"))
    head = args.head or _git(root, "rev-parse", "HEAD").stdout.strip()
    errors, warnings = check(root, trace, head, mode)
    for w in warnings:
        print(f"::warning title=independent verification::{w}")
    for e in errors:
        print(f"ERROR: {e}")
    if errors:
        print(
            "Run the independent-verification skill for these requirements (Section 11.9)."
        )
        return 1
    print(f"Independent verification OK (mode {mode}; {len(warnings)} warning(s)).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
