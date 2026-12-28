#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Standards registry and engineering profiles (v1.7).

    standards.py validate                 check registry, register and profiles agree
    standards.py coverage --profile NAME  what the profile's standards are backed by

Validation rules (exit 1 on any violation):
  * every registry entry has a row in STANDARDS_REGISTER.md whose edition text contains the
    registry edition, so the registry can never cite an edition nobody verified;
  * every control's implemented_by path exists in the framework, and every evidence_type is a
    known type (scripts/requirements_model.py);
  * "implemented" needs at least one automated control and no manual ones; "partial" needs at
    least one automated control; "reference-only" may not claim any control;
  * every profile names only registry standards and only known risks and categories.
Standard library plus the pinned PyYAML used by requirements_model.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

import requirements_model as rm

ROOT = Path(__file__).resolve().parent.parent
REGISTRY = ROOT / "standards" / "registry.yml"
REGISTER = ROOT / "STANDARDS_REGISTER.md"
PROFILES = ROOT / "profiles"
STATUSES = ("implemented", "partial", "reference-only")


def load_yaml(path: Path) -> Any:
    import yaml

    return yaml.safe_load(path.read_text(encoding="utf-8"))


def register_rows(path: Path = REGISTER) -> dict[str, str]:
    rows: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) >= 3 and line.startswith("|") and not set(cells[0]) <= {"-", " "}:
            rows.setdefault(cells[0], " ".join(cells[1:4]))
    return rows


def load_profile(name: str, profiles_dir: Path = PROFILES) -> dict[str, Any]:
    path = profiles_dir / f"{name}.yml"
    if not path.is_file():
        known = ", ".join(sorted(p.stem for p in profiles_dir.glob("*.yml")))
        raise rm.RequirementsError([f"unknown profile {name!r} (known: {known})"])
    data: dict[str, Any] = load_yaml(path)
    return data


def validate(
    registry: Path = REGISTRY, register: Path = REGISTER, profiles_dir: Path = PROFILES
) -> list[str]:
    errors: list[str] = []
    data = load_yaml(registry)
    rows = register_rows(register)
    ids: set[str] = set()
    for entry in data.get("standards", []):
        sid = entry.get("id", "?")
        if sid in ids:
            errors.append(f"{sid}: duplicate id")
        ids.add(sid)
        name, edition, status = (
            entry.get("register_name"),
            str(entry.get("edition", "")),
            entry.get("status"),
        )
        row = rows.get(name or "")
        if row is None:
            errors.append(f"{sid}: no row named {name!r} in {register.name}")
        elif edition not in row:
            errors.append(
                f"{sid}: edition {edition!r} not found in the register row ({row[:80]})"
            )
        if status not in STATUSES:
            errors.append(f"{sid}: status must be one of {', '.join(STATUSES)}")
        controls = entry.get("controls", [])
        automated = [c for c in controls if c.get("automated")]
        manual = [c for c in controls if not c.get("automated")]
        if status == "implemented" and (not automated or manual):
            errors.append(f"{sid}: 'implemented' needs automated controls only")
        if status == "partial" and not automated:
            errors.append(f"{sid}: 'partial' needs at least one automated control")
        if status == "reference-only" and controls:
            errors.append(f"{sid}: 'reference-only' may not claim controls")
        for c in controls:
            ref = c.get("implemented_by", "")
            if not ref or not (ROOT / ref).exists():
                errors.append(
                    f"{sid} {c.get('id')}: implemented_by {ref!r} does not exist"
                )
            et = c.get("evidence_type")
            if et is not None and et not in rm.EVIDENCE_TYPES:
                errors.append(f"{sid} {c.get('id')}: unknown evidence_type {et!r}")
    categories = set(rm.PREFIX_CATEGORY.values())
    for path in sorted(profiles_dir.glob("*.yml")):
        p = load_yaml(path)
        where = f"profile {path.stem}"
        if p.get("name") != path.stem:
            errors.append(f"{where}: name must be {path.stem!r}")
        for sid in p.get("standards", []):
            if sid not in ids:
                errors.append(f"{where}: unknown standard {sid!r}")
        policy = p.get("policy", {})
        for key in ("partial_blocking_risks", "control_failed_blocking_risks"):
            risks = policy.get(key, [])
            if not set(risks) <= set(rm.RISKS) or not {"high", "critical"} <= set(
                risks
            ):
                errors.append(
                    f"{where}: {key} must be risks and include high and critical"
                )
        n = policy.get("approvers_required", 1)
        if not isinstance(n, int) or not 1 <= n <= 3:
            errors.append(f"{where}: approvers_required must be 1, 2 or 3")
        for cat, risk in policy.get("min_risk", {}).items():
            if cat not in categories or risk not in rm.RISKS:
                errors.append(
                    f"{where}: min_risk {cat}: {risk} is not a category and risk"
                )
    return errors


def coverage(profile: str) -> str:
    p = load_profile(profile)
    registry = {e["id"]: e for e in load_yaml(REGISTRY)["standards"]}
    lines = [
        f"# Standards coverage: profile `{profile}`",
        "",
        p.get("description", ""),
        "",
        (
            "Implemented means enforced by automated controls in this framework. It is not "
            "conformance or certification, which need assessment outside the framework."
        ),
        "",
        "| Standard | Edition | Status | Automated controls | Manual controls | Notes |",
        "|---|---|---|---|---|---|",
    ]
    for sid in p["standards"]:
        e = registry[sid]
        auto = [c["id"] for c in e.get("controls", []) if c.get("automated")]
        manual = [c["id"] for c in e.get("controls", []) if not c.get("automated")]
        lines.append(
            f"| {e['register_name']} | {e['edition']} | {e['status']} | {', '.join(auto) or '–'} "
            f"| {', '.join(manual) or '–'} | {e.get('note', '')} |"
        )
    pol = p["policy"]
    lines += [
        "",
        "## Enforced policy",
        "",
        f"- PARTIAL fails the gate at risk: {', '.join(pol['partial_blocking_risks'])}",
        f"- CONTROL-FAILED fails the gate at risk: {', '.join(pol['control_failed_blocking_risks'])}",
        "- Minimum risk by category: "
        + (
            ", ".join(f"{k} ≥ {v}" for k, v in pol.get("min_risk", {}).items())
            or "none"
        ),
    ]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    sub = ap.add_subparsers(dest="command", required=True)
    sub.add_parser("validate")
    cov = sub.add_parser("coverage")
    cov.add_argument("--profile", required=True)
    args = ap.parse_args(argv)
    try:
        if args.command == "validate":
            errors = validate()
            for e in errors:
                print(f"ERROR: {e}", file=sys.stderr)
            if not errors:
                print("Standards registry, register and profiles agree.")
            return 1 if errors else 0
        print(coverage(args.profile))
    except rm.RequirementsError as exc:
        for e in exc.errors:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
