#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Delivery plan: validate, order and render (v1.8, greenfield planning).

    plan.py validate --plan docs/plan.yml --requirements docs/requirements.yml
    plan.py order    --plan docs/plan.yml                 tasks in dependency order (waves)
    plan.py render   --plan docs/plan.yml [--out PATH]    Markdown for review

A plan (schema_version 1) turns approved requirements into tasks:

    schema_version: 1
    project: Employee management
    status: draft            # draft | approved  (approved only by merging the plan's PR)
    tasks:
      - id: T-001
        title: Tenant-aware data model and migrations
        kind: feature        # feature | enabler | test | docs | infra
        requirements: [FR-001, NFR-002]
        depends_on: []
        change_class: C3     # framework Section 28.1
        acceptance: [Migrations apply and roll back on a production-like copy]

Validation rejects: duplicate or malformed IDs; unknown keys; dependencies on unknown tasks;
dependency cycles; requirement IDs not in requirements.yml; requirements no task covers;
feature or test tasks without requirements; tasks without acceptance criteria; change
classes outside C1-C4 (C5 is an emergency hotfix, never planned); a C4 task that does not
require approval. Standard library plus the pinned PyYAML used by requirements_model.
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path
from typing import Any

import requirements_model as rm

TASK_ID = re.compile(r"^T-\d{3,}$")
KINDS = ("feature", "enabler", "test", "docs", "infra")
PLANNABLE_CLASSES = ("C1", "C2", "C3", "C4")
TOP_KEYS = {"schema_version", "project", "status", "tasks"}
TASK_KEYS = {"id", "title", "kind", "requirements", "depends_on", "change_class", "acceptance", "approval_required", "notes"}  # fmt: skip
NEEDS_REQUIREMENTS = ("feature", "test")


class PlanError(Exception):
    def __init__(self, errors: list[str]) -> None:
        super().__init__("\n".join(errors))
        self.errors = errors


def load_plan(path: Path) -> dict[str, Any]:
    data = rm._load_yaml(path)
    if not isinstance(data, dict):
        raise PlanError([f"{path}: top level must be a mapping"])
    return data


def waves(tasks: list[dict[str, Any]]) -> list[list[str]]:
    """Kahn's algorithm in layers; raises PlanError on a cycle."""
    deps = {t["id"]: set(t.get("depends_on", [])) for t in tasks}
    done: set[str] = set()
    layers: list[list[str]] = []
    while len(done) < len(deps):
        ready = sorted(tid for tid, d in deps.items() if tid not in done and d <= done)
        if not ready:
            stuck = sorted(set(deps) - done)
            raise PlanError([f"dependency cycle among: {', '.join(stuck)}"])
        layers.append(ready)
        done.update(ready)
    return layers


def validate(
    plan: dict[str, Any], requirements: dict[str, rm.Requirement] | None
) -> list[str]:
    errors: list[str] = []
    for key in sorted(set(plan) - TOP_KEYS):
        errors.append(f"unknown top-level key {key!r}")
    if plan.get("schema_version") != 1:
        errors.append("schema_version must be 1")
    if plan.get("status") not in ("draft", "approved"):
        errors.append("status must be draft or approved")
    tasks = plan.get("tasks")
    if not isinstance(tasks, list) or not tasks:
        return errors + ["tasks must be a non-empty list"]
    ids: set[str] = set()
    for t in tasks:
        tid = t.get("id") if isinstance(t, dict) else None
        where = tid or "task"
        if not isinstance(t, dict):
            errors.append("each task must be a mapping")
            continue
        for key in sorted(set(t) - TASK_KEYS):
            errors.append(f"{where}: unknown key {key!r}")
        if not isinstance(tid, str) or not TASK_ID.fullmatch(tid):
            errors.append(f"{where}: id must look like T-001")
        elif tid in ids:
            errors.append(f"{tid}: duplicate task id")
        else:
            ids.add(tid)
        if not str(t.get("title", "")).strip():
            errors.append(f"{where}: title is required")
        if t.get("kind") not in KINDS:
            errors.append(f"{where}: kind must be one of {', '.join(KINDS)}")
        cls = t.get("change_class")
        if cls not in PLANNABLE_CLASSES:
            errors.append(
                f"{where}: change_class must be one of {', '.join(PLANNABLE_CLASSES)} (C5 is never planned)"
            )
        if cls == "C4" and t.get("approval_required") is not True:
            errors.append(
                f"{where}: C4 tasks must set approval_required: true (framework Section 28.2)"
            )
        acceptance = t.get("acceptance")
        if (
            not isinstance(acceptance, list)
            or not acceptance
            or not all(str(a).strip() for a in acceptance)
        ):
            errors.append(f"{where}: acceptance criteria are required")
        reqs = t.get("requirements", [])
        if not isinstance(reqs, list):
            errors.append(f"{where}: requirements must be a list")
            reqs = []
        if t.get("kind") in NEEDS_REQUIREMENTS and not reqs:
            errors.append(
                f"{where}: {t.get('kind')} tasks must name the requirements they deliver"
            )
        if requirements is not None:
            for r in reqs:
                if r not in requirements:
                    errors.append(
                        f"{where}: requirement {r} is not in requirements.yml"
                    )
    for t in tasks:
        if isinstance(t, dict):
            for d in t.get("depends_on", []) or []:
                if d not in ids:
                    errors.append(f"{t.get('id')}: depends on unknown task {d}")
                if d == t.get("id"):
                    errors.append(f"{d}: depends on itself")
    if not errors:
        try:
            waves(tasks)
        except PlanError as exc:
            errors += exc.errors
    if requirements is not None:
        covered = {
            r
            for t in tasks
            if isinstance(t, dict)
            for r in t.get("requirements", []) or []
        }
        for rid in sorted(set(requirements) - covered):
            errors.append(f"{rid}: no task delivers this requirement")
    return errors


def render(plan: dict[str, Any], requirements: dict[str, rm.Requirement] | None) -> str:
    tasks = {t["id"]: t for t in plan["tasks"]}
    lines = [
        f"# Delivery plan: {plan.get('project', 'project')}",
        "",
        f"**Status: {str(plan.get('status', 'draft')).upper()}.** "
        + (
            "Approved by merging its pull request."
            if plan.get("status") == "approved"
            else "Approve by merging the pull request that adds it; no implementation before."
        ),
        "",
        "| Wave | Task | Kind | Class | Requirements | Depends on | Approval |",
        "|---|---|---|---|---|---|---|",
    ]
    for n, layer in enumerate(waves(plan["tasks"]), 1):
        for tid in layer:
            t = tasks[tid]
            reqs = ", ".join(
                f"{r} ({requirements[r].risk})"
                if requirements and r in requirements
                else r
                for r in t.get("requirements", [])
            )
            lines.append(
                f"| {n} | {tid} {t['title']} | {t['kind']} | {t['change_class']} | {reqs or '–'} "
                f"| {', '.join(t.get('depends_on', [])) or '–'} | {'required' if t.get('approval_required') else '–'} |"
            )
    lines += ["", "## Acceptance criteria", ""]
    for tid, t in tasks.items():
        lines.append(f"- **{tid}**: " + "; ".join(t["acceptance"]))
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    ap.add_argument("command", choices=("validate", "order", "render"))
    ap.add_argument("--plan", type=Path, default=Path("docs/plan.yml"))
    ap.add_argument("--requirements", type=Path)
    ap.add_argument("--out", type=Path)
    args = ap.parse_args(argv)
    try:
        plan = load_plan(args.plan)
        reqs = rm.load(args.requirements).requirements if args.requirements else None
    except (PlanError, rm.RequirementsError) as exc:
        for e in exc.errors:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1
    errors = validate(plan, reqs)
    if errors:
        for e in errors:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1
    if args.command == "validate":
        print(
            f"OK: {len(plan['tasks'])} tasks"
            + (f" covering {len(reqs)} requirements" if reqs else "")
        )
    elif args.command == "order":
        for n, layer in enumerate(waves(plan["tasks"]), 1):
            print(f"wave {n}: {' '.join(layer)}")
    else:
        md = render(plan, reqs)
        if args.out:
            args.out.write_text(md, encoding="utf-8")
        else:
            print(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
