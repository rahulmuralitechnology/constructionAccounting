#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Evidence manifest: bind every gate report to the commit and run that produced it.

v1.5 spec, "Evidence provenance and integrity" and "Provenance edge cases" (AC-7).

  evidence_manifest.py init   [--manifest PATH]
      Start a manifest for this run: commit (git HEAD), dirty working tree, CI or local
      mode, pull-request head SHA, start time. In CI a dirty tree (tracked changes) fails.

  evidence_manifest.py record --gate NAME --report PATH --tool NAME [--tool-version V]
                              [--state ran|skipped|error] [--exit-code N] [--manifest PATH]
      Record one report: SHA-256, size, tool, execution state.

traceability.py --manifest PATH then accepts a report only if it is listed, its hash
matches, its state is "ran", it was written after the run started, and the manifest's
commit is the commit being evaluated. Standard library only.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os

# Bandit: only fixed git commands.
import subprocess  # nosec B404
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

DEFAULT_MANIFEST = Path("reports/evidence-manifest.json")
SCHEMA = "evidence-manifest/1"
STATES = ("ran", "skipped", "error")
MTIME_TOLERANCE_S = 2.0  # filesystem timestamp granularity


class ProvenanceError(Exception):
    """Evidence provenance cannot be established."""


def git(*args: str, cwd: Path | None = None) -> str | None:
    try:
        # Bandit: fixed git argv, no shell, no user-controlled input.
        result = subprocess.run(  # nosec B603 B607
            ["git", *args], check=True, capture_output=True, text=True, cwd=cwd
        )
    except (OSError, subprocess.CalledProcessError):
        return None
    return result.stdout.strip()


def head_commit(cwd: Path | None = None) -> str | None:
    return git("rev-parse", "HEAD", cwd=cwd)


def tracked_changes(cwd: Path | None = None) -> list[str]:
    out = git("status", "--porcelain", "--untracked-files=no", cwd=cwd)
    return [line for line in (out or "").splitlines() if line.strip()]


def in_ci() -> bool:
    return os.environ.get("GITHUB_ACTIONS") == "true" or os.environ.get("CI") == "true"


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def pr_head_sha() -> str | None:
    if os.environ.get("GITHUB_EVENT_NAME") not in (
        "pull_request",
        "pull_request_target",
    ):
        return None
    path = os.environ.get("GITHUB_EVENT_PATH")
    if not path:
        return None
    try:
        event = json.loads(Path(path).read_text(encoding="utf-8"))
        sha = event["pull_request"]["head"]["sha"]
    except (OSError, ValueError, KeyError, TypeError):
        return None
    return sha if isinstance(sha, str) else None


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def load(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except OSError as exc:
        raise ProvenanceError(f"evidence manifest {path} not found") from exc
    except ValueError as exc:
        raise ProvenanceError(f"evidence manifest {path} is not valid JSON") from exc
    if not isinstance(data, dict) or data.get("schema") != SCHEMA:
        raise ProvenanceError(f"evidence manifest {path} has an unknown schema")
    return data


def save(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def init(path: Path) -> dict[str, Any]:
    ci = in_ci()
    commit = os.environ.get("GITHUB_SHA") if ci else None
    commit = head_commit() or commit
    dirty = tracked_changes()
    if ci and not commit:
        raise ProvenanceError("cannot determine the commit (git rev-parse HEAD failed)")
    if ci and dirty:
        raise ProvenanceError(
            "working tree has tracked changes in CI; evidence must come from a clean "
            f"checkout: {', '.join(dirty[:5])}"
        )
    data: dict[str, Any] = {
        "schema": SCHEMA,
        "mode": "ci" if ci else "local",
        "commit": commit,
        "pr_head_sha": pr_head_sha(),
        "dirty": bool(dirty),
        "started_at": now(),
        "started_at_epoch": datetime.now(UTC).timestamp(),
        "reports": [],
    }
    save(path, data)
    return data


def record(
    path: Path,
    gate: str,
    report: Path,
    tool: str,
    tool_version: str,
    state: str,
    exit_code: int | None,
) -> dict[str, Any]:
    if state not in STATES:
        raise ProvenanceError(f"state must be one of {', '.join(STATES)}")
    data = load(path)
    entry: dict[str, Any] = {
        "gate": gate,
        "path": report.as_posix(),
        "tool": tool,
        "tool_version": tool_version or "unknown",
        "state": state,
        "exit_code": exit_code,
        "recorded_at": now(),
    }
    if report.is_file():
        entry["sha256"] = sha256(report)
        entry["bytes"] = report.stat().st_size
    elif state == "ran":
        raise ProvenanceError(f"{report} does not exist; cannot record it as ran")
    data["reports"] = [r for r in data["reports"] if r["path"] != entry["path"]] + [
        entry
    ]
    save(path, data)
    return entry


# --------------------------------------------------------------------- verification
@dataclass
class Provenance:
    """A loaded manifest, checked against the commit being evaluated."""

    data: dict[str, Any]
    errors: list[str]
    warnings: list[str]

    @property
    def mode(self) -> str:
        return str(self.data.get("mode", "unknown"))

    def check_report(self, report: Path) -> str | None:
        """Return why `report` is not acceptable evidence, or None if it is."""
        key = report.as_posix()
        entry = next(
            (r for r in self.data.get("reports", []) if r.get("path") == key), None
        )
        if entry is None:
            return "not listed in the evidence manifest"
        if entry.get("state") != "ran":
            return f"tool execution state is {entry.get('state')!r}, not 'ran'"
        if not report.is_file():
            return "listed in the manifest but missing"
        if sha256(report) != entry.get("sha256"):
            return "content differs from the manifest hash (substituted or modified)"
        started = float(self.data.get("started_at_epoch", 0))
        if report.stat().st_mtime + MTIME_TOLERANCE_S < started:
            return "written before this run started"
        return None


def verify(path: Path, expected_commit: str | None) -> Provenance:
    """Load `path` and check it belongs to `expected_commit` (default: git HEAD)."""
    data = load(path)
    errors: list[str] = []
    warnings: list[str] = []
    commit = expected_commit or head_commit()
    if data.get("mode") == "ci":
        if not commit or data.get("commit") != commit:
            errors.append(
                f"evidence manifest is for commit {data.get('commit')}, "
                f"but the commit being evaluated is {commit}"
            )
        if data.get("dirty") or tracked_changes():
            errors.append(
                "tracked files changed during the run; evidence is not commit-bound"
            )
    else:
        warnings.append(
            "LOCAL run: evidence is not commit-bound and must not be bundled or attested"
        )
        if commit and data.get("commit") and data.get("commit") != commit:
            errors.append(
                f"evidence manifest is for commit {data.get('commit')}, but HEAD is {commit}"
            )
    return Provenance(data, errors, warnings)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    sub = ap.add_subparsers(dest="command", required=True)
    p_init = sub.add_parser("init")
    p_init.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    p_rec = sub.add_parser("record")
    p_rec.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    p_rec.add_argument("--gate", required=True)
    p_rec.add_argument("--report", required=True, type=Path)
    p_rec.add_argument("--tool", required=True)
    p_rec.add_argument("--tool-version", default="")
    p_rec.add_argument("--state", default="ran", choices=STATES)
    p_rec.add_argument("--exit-code", type=int)
    args = ap.parse_args(argv)
    try:
        if args.command == "init":
            data = init(args.manifest)
            print(f"evidence manifest: {data['mode']} run at {data['commit']}")
        else:
            record(
                args.manifest,
                args.gate,
                args.report,
                args.tool,
                args.tool_version,
                args.state,
                args.exit_code,
            )
    except ProvenanceError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
