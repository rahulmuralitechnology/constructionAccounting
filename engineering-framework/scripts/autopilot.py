#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Autonomous delivery controls (v1.9): task state, attempt limits and change guard.

    autopilot.py status --plan docs/plan.yml --traceability reports/traceability.json
                        [--log docs/autopilot-log.jsonl] [--max-attempts 3]
    autopilot.py record --task T-004 --result failed|verified --reason TEXT
                        [--log docs/autopilot-log.jsonl]
    autopilot.py guard  [--base REF] [--head REF] [--allow-reviewed]

status   Derives each task's state from the approved plan and the latest traceability report.
         done              every requirement of the task is VERIFIED in the report
         ready             dependencies done; the agent may work on it
         awaiting-approval ready, but approval_required: a person approves before work starts
         human-only        production deployment, destructive data operations, legal sign-off:
                           never done by the agent
         escalated         the agent failed it --max-attempts times: a person takes over
         blocked           a dependency is not done
         A plan that is not `status: approved` makes every task blocked.

record   Appends an attempt to the log, so repeated failures escalate instead of looping.

guard    Fails (exit 1) when a change weakens verification, the classic ways an agent can
         make a build pass without making the software right:
           * deletes a test file, or removes requirement IDs or evidence tags from tests;
           * deletes or skips assertions (adds skip/xfail/only/disabled markers);
           * lowers a requirement's risk, removes required evidence, or adds a waiver;
           * edits the framework, its gates or the CI workflows.
         --allow-reviewed turns failures into warnings; use it only when a person reviews
         the change (for example in CI on a pull request with a required human review).

The agent's own word never completes a task: only the traceability gate does.
Standard library plus the pinned PyYAML used by requirements_model.
"""

from __future__ import annotations

import argparse
import json
import re

# Bandit: only fixed, read-only git commands.
import subprocess  # nosec B404
import sys
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import approvals as apv
import plan as pl
import requirements_model as rm

HUMAN_ONLY = re.compile(
    r"\b(production deploy\w*|deploy\w* to production|release to production|drop (table|database)|"
    r"delete (production|customer) data|legal|compliance sign-?off|formal acceptance)\b",
    re.IGNORECASE,
)
TEST_FILE = re.compile(
    r"(^|/)test_[^/]+\.py$|(^|/)[^/]+_test\.py$|\.(test|spec)\.[cm]?[jt]sx?$|(^|/)src/test/.+\.(java|kt)$|"
    r"(^|/)[^/]+_test\.go$"
)
REQ_ID = re.compile(r"\b(?:BR|FR|NFR|SEC|AI|DEF)-\d{3,}\b")
EVIDENCE_TAG = re.compile(r"\[evidence:[a-z_]+\]|mark\.evidence\(")
SKIP_MARKERS = re.compile(
    r"@pytest\.mark\.(skip|xfail)|pytest\.skip\(|\b(it|test|describe)\.(skip|only)\(|"
    r"\{\s*skip:\s*true|@Disabled\b|@Ignore\b|\bt\.Skip\("
)
PROTECTED = re.compile(
    r"^(engineering-framework/|\.github/workflows/|scripts/gates/|\.engineering-framework\.json$)"
)
REQUIREMENTS_FILE = "docs/requirements.yml"
VERIFIED = "VERIFIED"


# --------------------------------------------------------------------------- status
def read_approvals(path: Path | None) -> dict[str, dict[str, Any]]:
    """Approvals to start C4 / approval_required tasks: task -> {approved_by, pull_request}."""
    if path is None or not path.is_file():
        return {}
    data = rm._load_yaml(path) or {}
    out: dict[str, dict[str, Any]] = {}
    for a in data.get("approvals", []) or []:
        if not isinstance(a, dict) or not pl.TASK_ID.fullmatch(str(a.get("task", ""))):
            raise SystemExit(f"{path}: each approval needs task: T-NNN")
        login, pr = a.get("approved_by"), a.get("pull_request")
        if not (
            isinstance(login, str) and rm.GITHUB_LOGIN_RE.fullmatch(login)
        ) or not isinstance(pr, int):
            raise SystemExit(
                f"{path}: approval for {a['task']} needs approved_by (GitHub login) and pull_request (number)"
            )
        if a.get("method", "review") not in ("review", "owner"):
            raise SystemExit(
                f"{path}: approval for {a['task']}: method must be review or owner"
            )
        out[a["task"]] = a
    return out


def task_states(
    plan: dict[str, Any],
    trace: dict[str, Any],
    attempts: dict[str, int],
    max_attempts: int,
    approvals: dict[str, dict[str, Any]] | None = None,
    approval_check: Callable[[dict[str, Any]], list[str]] | None = None,
) -> list[dict[str, Any]]:
    approvals = approvals or {}
    outcomes = {r["id"]: r["outcome"] for r in trace.get("requirements", [])}
    tasks = plan["tasks"]
    done: set[str] = set()
    for t in tasks:
        reqs = t.get("requirements", [])
        if reqs and all(outcomes.get(r) == VERIFIED for r in reqs):
            done.add(t["id"])
    states = []
    for t in tasks:
        tid = t["id"]
        reqs = t.get("requirements", [])
        unmet = [r for r in reqs if outcomes.get(r) != VERIFIED]
        text = f"{t['title']} {' '.join(t.get('acceptance', []))}"
        if plan.get("status") != "approved":
            state, why = "blocked", "plan is not approved"
        elif tid in done:
            state, why = "done", "all requirements VERIFIED"
        elif HUMAN_ONLY.search(text):
            state, why = "human-only", "production, destructive or sign-off work"
        elif any(d not in done for d in t.get("depends_on", [])):
            state, why = (
                "blocked",
                "waiting for " + ", ".join(d for d in t["depends_on"] if d not in done),
            )
        elif attempts.get(tid, 0) >= max_attempts:
            state, why = "escalated", f"{attempts[tid]} failed attempts"
        elif t.get("approval_required") and tid not in approvals:
            state, why = (
                "awaiting-approval",
                f"{t['change_class']} task: a person approves before work starts",
            )
        elif t.get("approval_required"):
            a = approvals[tid]
            problems = approval_check(a) if approval_check else []
            if problems:
                state, why = (
                    "awaiting-approval",
                    "approval not verified: " + "; ".join(problems),
                )
            else:
                how = (
                    "verified on GitHub"
                    if approval_check
                    else "record only, not verified"
                )
                state, why = (
                    "ready",
                    f"approved by {a['approved_by']} in PR #{a['pull_request']} ({how})",
                )
        else:
            state, why = "ready", "dependencies done"
        if not reqs and state in ("ready", "awaiting-approval"):
            why += "; no requirements, so a person confirms completion"
        states.append({"id": tid, "title": t["title"], "state": state, "reason": why,
                       "unverified": unmet, "attempts": attempts.get(tid, 0)})  # fmt: skip
    return states


def read_attempts(log: Path) -> dict[str, int]:
    """Failed attempts per task since its last verified result."""
    counts: dict[str, int] = {}
    if not log.is_file():
        return counts
    for line in log.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        entry = json.loads(line)
        if entry["result"] == "verified":
            counts[entry["task"]] = 0
        else:
            counts[entry["task"]] = counts.get(entry["task"], 0) + 1
    return counts


def record(log: Path, task: str, result: str, reason: str) -> None:
    if not pl.TASK_ID.fullmatch(task):
        raise SystemExit(f"task must look like T-001, got {task!r}")
    log.parent.mkdir(parents=True, exist_ok=True)
    entry = {
        "at": datetime.now(UTC).isoformat(timespec="seconds"),
        "task": task,
        "result": result,
        "reason": reason,
    }
    with log.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(entry) + "\n")


def make_approval_check(
    approvals_file: Path, approvers_required: int = 1, owner_allowed: bool = False
) -> Callable[[dict[str, Any]], list[str]]:
    repo_path = (
        git("ls-files", "--full-name", str(approvals_file)) or ""
    ).strip() or str(approvals_file)
    try:
        fetch, repo = apv.fetch_from_env()
    except apv.ApprovalError as exc:
        reason = str(exc)
        return lambda _a: [reason]

    def check(a: dict[str, Any]) -> list[str]:
        owner = a.get("method") == "owner"
        if owner and not owner_allowed:
            return [
                "the profile does not allow owner approval (owner_task_approval: false)"
            ]
        return apv.verify(
            fetch,
            repo,
            a["pull_request"],
            a["approved_by"],
            repo_path,
            approvers_required,
            owner=owner,
        )

    return check


# ---------------------------------------------------------------------------- guard
def git(*args: str) -> str | None:
    try:
        # Bandit: fixed read-only git argv, no shell.
        out = subprocess.run(["git", *args], check=True, capture_output=True, text=True)  # nosec B603 B607
    except (OSError, subprocess.CalledProcessError):
        return None
    return out.stdout


def show(ref: str, path: str) -> str | None:
    return git("show", f"{ref}:{path}")


def requirement_contracts(text: str | None) -> dict[str, dict[str, Any]]:
    if not text:
        return {}
    import yaml

    try:
        data = yaml.safe_load(text) or {}
    except yaml.YAMLError:
        return {}
    out = {}
    for r in data.get("requirements", []) or []:
        if isinstance(r, dict) and "id" in r:
            out[r["id"]] = r
    return out


def guard(base: str, head: str) -> list[str]:
    problems: list[str] = []
    diff = git("diff", "--name-status", "-M", f"{base}...{head}")
    if diff is None:
        raise SystemExit(f"cannot diff {base}...{head}")
    for line in diff.splitlines():
        parts = line.split("\t")
        status, old_path, path = parts[0][0], parts[1], parts[-1]
        if PROTECTED.search(path) or PROTECTED.search(old_path):
            problems.append(f"{path}: changes the framework, its gates or CI workflows")
        if TEST_FILE.search(old_path):
            if status == "D":
                problems.append(f"{old_path}: test file deleted")
                continue
            before, after = show(base, old_path) or "", show(head, path) or ""
            rx = rm.project_id_regex(Path.cwd())
            lost_ids = set(rx.findall(before)) - set(rx.findall(after))
            if lost_ids:
                problems.append(
                    f"{path}: requirement IDs removed from tests: {', '.join(sorted(lost_ids))}"
                )
            if len(EVIDENCE_TAG.findall(after)) < len(EVIDENCE_TAG.findall(before)):
                problems.append(f"{path}: evidence-type tags removed")
            if len(SKIP_MARKERS.findall(after)) > len(SKIP_MARKERS.findall(before)):
                problems.append(f"{path}: tests skipped, disabled or focused")
            if before.count("assert") + before.count("expect(") > after.count(
                "assert"
            ) + after.count("expect("):
                problems.append(f"{path}: assertions removed")
    before_reqs = requirement_contracts(show(base, REQUIREMENTS_FILE))
    after_reqs = requirement_contracts(show(head, REQUIREMENTS_FILE))
    for rid, old in before_reqs.items():
        new = after_reqs.get(rid)
        if new is None:
            problems.append(f"{rid}: requirement removed")
            continue
        if (
            old.get("risk") in rm.RISKS
            and new.get("risk") in rm.RISKS
            and rm.RISKS.index(new["risk"]) < rm.RISKS.index(old["risk"])
        ):
            problems.append(f"{rid}: risk lowered from {old['risk']} to {new['risk']}")
        old_v, new_v = old.get("verification") or {}, new.get("verification") or {}
        removed = set(old_v.get("required", []) or []) - set(
            new_v.get("required", []) or []
        )
        if removed:
            problems.append(
                f"{rid}: required evidence removed: {', '.join(sorted(removed))}"
            )
        if len(old_v.get("any_of", []) or []) > len(new_v.get("any_of", []) or []):
            problems.append(f"{rid}: an any_of evidence group removed")
        if (new.get("enforcement") or {}).get("waiver") and not (
            old.get("enforcement") or {}
        ).get("waiver"):
            problems.append(f"{rid}: waiver added")
        if (old.get("enforcement") or {}).get("strict", True) and not (
            new.get("enforcement") or {}
        ).get("strict", True):
            problems.append(f"{rid}: strict enforcement turned off")
    return problems


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    sub = ap.add_subparsers(dest="command", required=True)
    st = sub.add_parser("status")
    st.add_argument("--plan", type=Path, default=Path("docs/plan.yml"))
    st.add_argument(
        "--traceability", type=Path, default=Path("reports/traceability.json")
    )
    st.add_argument("--log", type=Path, default=Path("docs/autopilot-log.jsonl"))
    st.add_argument("--max-attempts", type=int, default=3)
    st.add_argument("--approvals", type=Path, default=Path("docs/approvals.yml"))
    st.add_argument("--requirements", type=Path, default=Path("docs/requirements.yml"))
    st.add_argument(
        "--verify-approvals",
        action="store_true",
        help="check each approval against its GitHub pull-request reviews",
    )
    st.add_argument("--json", action="store_true")
    rec = sub.add_parser("record")
    rec.add_argument("--task", required=True)
    rec.add_argument("--result", required=True, choices=("failed", "verified"))
    rec.add_argument("--reason", required=True)
    rec.add_argument("--log", type=Path, default=Path("docs/autopilot-log.jsonl"))
    gd = sub.add_parser("guard")
    gd.add_argument("--base", default="origin/production")
    gd.add_argument("--head", default="HEAD")
    gd.add_argument("--allow-reviewed", action="store_true")
    args = ap.parse_args(argv)

    if args.command == "record":
        record(args.log, args.task, args.result, args.reason)
        return 0
    if args.command == "guard":
        problems = guard(args.base, args.head)
        for p in problems:
            print(
                f"{'WARNING' if args.allow_reviewed else 'ERROR'}: {p}", file=sys.stderr
            )
        if problems and not args.allow_reviewed:
            print(
                "Autopilot guard FAILED: this change weakens verification; a person must review it.",
                file=sys.stderr,
            )
            return 1
        print(
            f"Autopilot guard: {len(problems)} finding(s){' (human review declared)' if problems else ''}."
        )
        return 0
    plan = pl.load_plan(args.plan)
    errors = pl.validate(plan, None)
    if errors:
        for e in errors:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1
    try:
        trace = json.loads(args.traceability.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        trace = {"requirements": []}
        print(
            f"WARNING: no traceability report at {args.traceability}; nothing counts as done.",
            file=sys.stderr,
        )
    check: Callable[[dict[str, Any]], list[str]] | None = None
    if args.verify_approvals:
        # The profile decides how many people other than the author must approve.
        required, owner_allowed = 1, False
        if args.requirements.is_file():
            policy = rm.load(args.requirements).policy
            required = policy.get("approvers_required", 1)
            owner_allowed = bool(policy.get("owner_task_approval", False))
        check = make_approval_check(args.approvals, required, owner_allowed)
    states = task_states(
        plan,
        trace,
        read_attempts(args.log),
        args.max_attempts,
        read_approvals(args.approvals),
        check,
    )
    if args.json:
        print(json.dumps(states, indent=2))
    else:
        for s in states:
            print(f"{s['id']}  {s['state']:<17} {s['title']}  ({s['reason']})")
        nxt = next((s for s in states if s["state"] == "ready"), None)
        print(
            f"\nNext: {nxt['id'] + ' ' + nxt['title'] if nxt else 'nothing the agent may start; see states above'}"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
