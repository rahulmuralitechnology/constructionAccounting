#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Requirements traceability gate (framework Section 27.3; v1.5 typed evidence).

Links requirements to evidence and decides, per requirement, whether the evidence it
declares as mandatory has passed (docs/specs/v1.5-technical-specification.md).

Evidence
  Tests, from JUnit XML. A testcase links to requirement IDs in its name ("[FR-001] ...")
  or in a JUnit property "requirements". Its evidence type comes from a JUnit property
  "evidence_type" (pytest marker) or a tag in the test name, "[evidence:integration_test]"
  (node:test, JUnit 5 display names, any runner). Two different types on one test is an error.

  Gate reports, passed as --evidence ID=KIND[@TYPE]:PATH[:PARAM]. The report is PARSED:

   cobertura / lcov / jacoco:PATH[:MIN]   coverage >= MIN % (default 90)    type coverage
   bandit:PATH[:LEVEL]                     no finding >= LEVEL (MEDIUM)      type sast
   pip-audit:PATH                          no vulnerable dependency           type dependency_scan
   npm-audit:PATH[:LEVEL]                  no vulnerability >= LEVEL (high)   type dependency_scan
   sarif:PATH[:LEVEL]                      no result >= LEVEL (error)         type must be given:
                                           sarif@sast, sarif@dependency_scan, sarif@secret_scan
   file:PATH                               existence only                     type document

  @TYPE may name a technical or governance type only. Verification types (unit_test,
  integration_test, ...) come from test results, never from reports.

  A missing or unparseable report FAILS. It never passes.

  ID may be AUTO: the report links to every requirement whose contract (required, any_of
  or supporting) lists the report's evidence type. If none does, the report is unbound:
  it is still parsed, shown in the report, and a failing unbound report fails the gate.
  There is no implicit default such as SEC-001 (spec AC-6). In compatibility mode AUTO
  keeps the v1.4.3 defaults: coverage -> NFR-001, everything else -> SEC-001.

Requirements file
  docs/requirements.yml (schema_version 1, see scripts/requirements_model.py) selects the
  v1.5 rules below. A legacy requirements.md selects compatibility mode: the v1.4.3 rules
  and labels (GATE-VERIFIED, EVIDENCE LINKED) apply unchanged, with a deprecation warning.

Outcomes (v1.5), first match wins
  FAILED       linked verification evidence failed (a test, or a technical check the
               requirement lists as mandatory)
  VERIFIED     every required type and every any_of group has passing evidence
  WAIVED       contract unmet, but a valid waiver covers the missing evidence
  PARTIAL      some evidence passed, but a required type is missing
  NO EVIDENCE  nothing passed

  Flag CONTROL-FAILED: supporting evidence (not in the contract) failed. It never changes
  the outcome. Untyped tests count as unit_test at low/medium risk (warning) and as no
  evidence at high/critical risk (error).

Provenance (--manifest, AC-7)
  Every parsed report and JUnit file must be listed in the evidence manifest written by
  scripts/evidence_manifest.py, with a matching SHA-256 and execution state "ran", and
  written during this run. Otherwise the report FAILS. The manifest must belong to the
  commit being evaluated (--commit, default git HEAD); in CI a dirty tree fails. Local
  runs are labelled LOCAL and must not be bundled or attested.

Gate (--strict)
  Fails on: FAILED; configuration errors; undefined IDs; expired waivers; NO EVIDENCE;
  PARTIAL or CONTROL-FAILED at high/critical risk. At low/medium risk, PARTIAL and
  CONTROL-FAILED warn. With enforcement.strict: false, only FAILED and
  errors fail. Waiver approvals are not yet verified against GitHub reviews, so WAIVED
  fails closed unless --accept-unverified-waivers is given.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys

# Bandit: reads XML produced by the project's own CI tools, not user input.
import xml.etree.ElementTree as ET  # nosec B405
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import approvals as apv
import evidence_manifest as em
import requirements_model as rm

ID_PATTERN = re.compile(r"\b(?:BR|FR|NFR|SEC|AI|DEF)-\d{3,}\b")
EVIDENCE_TAG = re.compile(r"\[evidence:([a-z0-9_]+)\]")

# v1.5 outcomes
VERIFIED = "VERIFIED"
WAIVED = "WAIVED"
PARTIAL = "PARTIAL"
FAILED = "FAILED"
NO_EVIDENCE = "NO EVIDENCE"
OUTCOMES = (FAILED, VERIFIED, WAIVED, PARTIAL, NO_EVIDENCE)
CONTROL_FAILED = "CONTROL-FAILED"

# Legacy (requirements.md) outcomes, unchanged from v1.4.3
GATE_VERIFIED = "GATE-VERIFIED"
EVIDENCE_LINKED = "EVIDENCE LINKED"
LEGACY_OUTCOMES = (GATE_VERIFIED, EVIDENCE_LINKED, FAILED, NO_EVIDENCE)

# Default evidence type per report kind. sarif has none: SARIF is used by SAST,
# dependency and secret scanners alike, so the type must be declared.
KIND_TYPES = {
    "cobertura": "coverage",
    "lcov": "coverage",
    "jacoco": "coverage",
    "bandit": "sast",
    "pip-audit": "dependency_scan",
    "npm-audit": "dependency_scan",
    "file": "document",
}
HIGH_RISK = ("high", "critical")
AUTO = "AUTO"
LEGACY_AUTO = {"coverage": "NFR-001"}  # any other type -> SEC-001 (v1.4.3 defaults)

BANDIT_LEVELS = {"LOW": 1, "MEDIUM": 2, "HIGH": 3}
NPM_LEVELS = {"info": 0, "low": 1, "moderate": 2, "high": 3, "critical": 4}
SARIF_LEVELS = {"none": 0, "note": 1, "warning": 2, "error": 3}


class EvidenceError(Exception):
    """Raised when a gate report is missing, malformed or uses an unknown kind."""


# --------------------------------------------------------------------------- parsers
def _xml_root(path: Path) -> ET.Element:
    try:
        # Bandit: trusted CI artifact, not user input.
        return ET.parse(path).getroot()  # nosec B314
    except (OSError, ET.ParseError) as exc:
        raise EvidenceError(f"cannot read XML: {exc}") from exc


def _json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise EvidenceError(f"cannot read JSON: {exc}") from exc


def _min(param: str, default: float) -> float:
    try:
        return float(param) if param else default
    except ValueError as exc:
        raise EvidenceError(f"threshold must be a number, got {param!r}") from exc


def check_cobertura(path: Path, param: str) -> tuple[bool, str]:
    threshold = _min(param, 90.0)
    rate = _xml_root(path).get("line-rate")
    if rate is None:
        raise EvidenceError("no line-rate attribute on <coverage>")
    pct = float(rate) * 100
    return pct >= threshold, f"line coverage {pct:.1f}% (minimum {threshold:g}%)"


def check_lcov(path: Path, param: str) -> tuple[bool, str]:
    threshold = _min(param, 90.0)
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        raise EvidenceError(f"cannot read LCOV: {exc}") from exc
    found = sum(int(x[3:]) for x in lines if x.startswith("LF:"))
    hit = sum(int(x[3:]) for x in lines if x.startswith("LH:"))
    if found == 0:
        raise EvidenceError("LCOV report contains no instrumented lines")
    pct = hit / found * 100
    return pct >= threshold, f"line coverage {pct:.1f}% (minimum {threshold:g}%)"


def check_jacoco(path: Path, param: str) -> tuple[bool, str]:
    threshold = _min(param, 90.0)
    root = _xml_root(path)
    for counter in root.findall("counter"):  # report-level counters only
        if counter.get("type") == "LINE":
            missed, covered = (
                int(counter.get("missed", "0")),
                int(counter.get("covered", "0")),
            )
            if missed + covered == 0:
                raise EvidenceError("JaCoCo LINE counter is empty")
            pct = covered / (missed + covered) * 100
            return (
                pct >= threshold,
                f"line coverage {pct:.1f}% (minimum {threshold:g}%)",
            )
    raise EvidenceError("no report-level LINE counter in JaCoCo XML")


def check_bandit(path: Path, param: str) -> tuple[bool, str]:
    level = (param or "MEDIUM").upper()
    if level not in BANDIT_LEVELS:
        raise EvidenceError(f"unknown Bandit level {param!r}")
    data = _json(path)
    if not isinstance(data, dict) or "results" not in data:
        raise EvidenceError("not a Bandit JSON report (no 'results')")
    if data.get("errors"):
        raise EvidenceError(f"Bandit reported {len(data['errors'])} scan error(s)")
    blocking = [
        r
        for r in data["results"]
        if BANDIT_LEVELS.get(str(r.get("issue_severity", "")).upper(), 3)
        >= BANDIT_LEVELS[level]
    ]
    return not blocking, f"{len(blocking)} finding(s) at or above {level}"


def check_pip_audit(path: Path, param: str) -> tuple[bool, str]:
    data = _json(path)
    deps = data.get("dependencies") if isinstance(data, dict) else None
    if not isinstance(deps, list):
        raise EvidenceError("not a pip-audit JSON report (no 'dependencies')")
    vulnerable = [d.get("name", "?") for d in deps if d.get("vulns")]
    return (
        not vulnerable,
        f"{len(deps)} dependencies, {len(vulnerable)} with known vulnerabilities",
    )


def check_npm_audit(path: Path, param: str) -> tuple[bool, str]:
    level = (param or "high").lower()
    if level not in NPM_LEVELS:
        raise EvidenceError(f"unknown npm audit level {param!r}")
    data = _json(path)
    counts = (
        data.get("metadata", {}).get("vulnerabilities")
        if isinstance(data, dict)
        else None
    )
    if not isinstance(counts, dict):
        raise EvidenceError(
            "not an npm audit JSON report (no metadata.vulnerabilities)"
        )
    blocking = sum(
        int(n) for k, n in counts.items() if NPM_LEVELS.get(k, -1) >= NPM_LEVELS[level]
    )
    return blocking == 0, f"{blocking} vulnerability(ies) at or above {level}"


def check_sarif(path: Path, param: str) -> tuple[bool, str]:
    level = (param or "error").lower()
    if level not in SARIF_LEVELS:
        raise EvidenceError(f"unknown SARIF level {param!r}")
    data = _json(path)
    runs = data.get("runs") if isinstance(data, dict) else None
    if not isinstance(runs, list):
        raise EvidenceError("not a SARIF report (no 'runs')")
    blocking = 0
    for run in runs:
        rule_levels = {
            r.get("id"): r.get("defaultConfiguration", {}).get("level", "warning")
            for r in run.get("tool", {}).get("driver", {}).get("rules", []) or []
        }
        for result in run.get("results", []) or []:
            res_level = result.get("level") or rule_levels.get(
                result.get("ruleId"), "warning"
            )
            if SARIF_LEVELS.get(res_level, 2) >= SARIF_LEVELS[level]:
                blocking += 1
    return blocking == 0, f"{blocking} result(s) at or above {level}"


CHECKERS = {
    "cobertura": check_cobertura,
    "lcov": check_lcov,
    "jacoco": check_jacoco,
    "bandit": check_bandit,
    "pip-audit": check_pip_audit,
    "npm-audit": check_npm_audit,
    "sarif": check_sarif,
}


# ------------------------------------------------------------------------- evidence
@dataclass
class GateResult:
    kind: str
    path: str
    passed: bool | None  # None = existence-only evidence
    detail: str
    evidence_type: str | None = None


@dataclass
class TestResult:
    name: str
    outcome: str  # passed | failed | error | skipped
    evidence_type: str | None = None  # None = not declared


def evaluate(spec: str) -> tuple[str, GateResult]:
    """Parse 'ID=KIND[@TYPE]:PATH[:PARAM]' and evaluate the gate."""
    req_id, sep, rest = spec.partition("=")
    kind_part, sep2, tail = rest.partition(":")
    if not sep or not sep2 or not req_id or not tail:
        raise SystemExit(
            f"Bad --evidence {spec!r}; expected ID=KIND[@TYPE]:PATH[:PARAM]"
        )
    kind, _, declared = kind_part.partition("@")
    if kind != "file" and kind not in CHECKERS:
        raise SystemExit(f"Unknown evidence kind {kind!r} in {spec!r}")
    if declared and declared not in rm.EVIDENCE_TYPES:
        raise SystemExit(f"Unknown evidence type {declared!r} in {spec!r}")
    if declared in rm.VERIFICATION_TYPES:
        # AC-5: only test results carry verification types. A scanner or coverage
        # report must never be relabelled as a test.
        raise SystemExit(
            f"Report evidence cannot have verification type {declared!r} in {spec!r}; "
            "verification types come from test results (JUnit evidence_type)"
        )
    etype = declared or KIND_TYPES.get(kind)
    path_str, _, param = tail.partition(":")
    path = Path(path_str)
    if kind == "file":
        if not path.is_file():
            return req_id, GateResult(kind, path_str, False, "file not found", etype)
        return req_id, GateResult(kind, path_str, None, "exists (not parsed)", etype)
    if not path.is_file():
        return req_id, GateResult(kind, path_str, False, "report not found", etype)
    try:
        passed, detail = CHECKERS[kind](path, param)
    except EvidenceError as exc:
        return req_id, GateResult(
            kind, path_str, False, f"invalid report: {exc}", etype
        )
    return req_id, GateResult(kind, path_str, passed, detail, etype)


def outcome_of(case: ET.Element) -> str:
    if case.find("failure") is not None:
        return "failed"
    if case.find("error") is not None:
        return "error"
    if case.find("skipped") is not None:
        return "skipped"
    return "passed"


def resolve_auto(
    result: GateResult, requirements: dict[str, rm.Requirement], legacy: bool
) -> list[str]:
    """Requirements an AUTO report links to. No implicit defaults outside legacy mode."""
    etype = result.evidence_type
    if legacy:
        return [LEGACY_AUTO.get(etype or "", "SEC-001")]
    if etype is None:
        raise SystemExit(
            f"AUTO evidence {result.kind}:{result.path} needs a declared type ({result.kind}@TYPE)"
        )
    return sorted(
        rid
        for rid, req in requirements.items()
        if etype in req.contract.required
        or etype in req.contract.supporting
        or any(etype in group for group in req.contract.any_of)
    )


# ------------------------------------------------------------------- assessment rows
@dataclass
class Row:
    req_id: str
    text: str
    spec: rm.Requirement
    tests: list[TestResult] = field(default_factory=list)
    gates: list[GateResult] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    outcome: str = NO_EVIDENCE
    flags: list[str] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)
    effect: str = "ok"  # ok | warn | fail


def link_tests(
    rows: dict[str, Row], junit_paths: list[Path], pattern: re.Pattern[str] = ID_PATTERN
) -> list[str]:
    unknown: list[str] = []
    for jp in junit_paths:
        try:
            root = _xml_root(jp)
        except EvidenceError as exc:
            raise SystemExit(f"JUnit report {jp}: {exc}") from exc
        for case in root.iter("testcase"):
            name = f"{case.get('classname', '')}::{case.get('name', '')}".strip(":")
            ids = set(pattern.findall(case.get("name", "")))
            etype: str | None = None
            for prop in case.iter("property"):
                if prop.get("name") == "requirements":
                    ids.update(pattern.findall(prop.get("value", "")))
                elif prop.get("name") == "evidence_type":
                    etype = (prop.get("value") or "").strip() or None
            tagged = set(EVIDENCE_TAG.findall(case.get("name", "")))
            if etype:
                tagged.add(etype)
            etype = "|".join(sorted(tagged)) if tagged else None  # "a|b" = conflicting
            for req_id in sorted(ids):
                if req_id in rows:
                    rows[req_id].tests.append(TestResult(name, outcome_of(case), etype))
                else:
                    unknown.append(f"{req_id} (referenced by test {name})")
    return unknown


def assess_legacy(row: Row) -> None:
    """v1.4.3 rules, unchanged: any passing link verifies."""
    if any(t.outcome in ("failed", "error") for t in row.tests) or any(
        g.passed is False for g in row.gates
    ):
        row.outcome = FAILED
    elif any(t.outcome == "passed" for t in row.tests) or any(
        g.passed for g in row.gates
    ):
        row.outcome = GATE_VERIFIED
    elif any(g.passed is None for g in row.gates):
        row.outcome = EVIDENCE_LINKED
    else:
        row.outcome = NO_EVIDENCE


def assess(
    row: Row,
    today: dt.date,
    accept_unverified_waivers: bool,
    policy: dict[str, Any] | None = None,
    waiver_check: Callable[[rm.Waiver], list[str]] | None = None,
) -> None:
    """v1.5 rules (spec: Evidence classification, Assurance rules); v1.7 profile policy."""
    spec = row.spec
    risk = spec.risk or "medium"
    policy = policy or rm.DEFAULT_POLICY
    high = risk in HIGH_RISK
    partial_blocks = risk in policy["partial_blocking_risks"]
    control_blocks = risk in policy["control_failed_blocking_risks"]
    contract = spec.contract
    mandatory = set(contract.required).union(*contract.any_of)

    # (type, status, source); status "pass" | "fail" | None (skipped / existence only)
    items: list[tuple[str, str | None, str]] = []
    for t in row.tests:
        etype = t.evidence_type
        if etype is None:
            if high:
                row.errors.append(
                    f"test {t.name} declares no evidence_type; untyped tests count as "
                    f"no evidence at {risk} risk"
                )
                continue
            etype = "unit_test"
            row.warnings.append(
                f"test {t.name} declares no evidence_type; counted as unit_test"
            )
        elif "|" in etype:
            row.errors.append(
                f"test {t.name} declares conflicting evidence types {etype!r}"
            )
            continue
        elif etype not in rm.EVIDENCE_TYPES:
            row.errors.append(f"test {t.name}: unknown evidence_type {etype!r}")
            continue
        status = {"passed": "pass", "failed": "fail", "error": "fail"}.get(t.outcome)
        items.append((etype, status, f"test {t.name}"))
    for g in row.gates:
        if g.evidence_type is None:
            row.errors.append(
                f"{g.kind} report {g.path} has no evidence type; declare it as {g.kind}@TYPE"
            )
            continue
        status = "pass" if g.passed else "fail" if g.passed is False else None
        items.append((g.evidence_type, status, f"{g.kind} {g.path}"))

    def verifying(etype: str) -> bool:
        return etype in mandatory or etype in rm.VERIFICATION_TYPES

    verification_failed = [
        src for et, st, src in items if st == "fail" and verifying(et)
    ]
    supporting_failed = [
        src for et, st, src in items if st == "fail" and not verifying(et)
    ]
    satisfied = {et for et, st, _ in items if st == "pass" and verifying(et)}

    row.missing = [t for t in contract.required if t not in satisfied] + [
        " or ".join(group) for group in contract.any_of if not set(group) & satisfied
    ]
    if supporting_failed:
        row.flags.append(CONTROL_FAILED)

    waiver_ok = False
    if spec.waiver is not None:
        if spec.waiver.expired(today):
            row.errors.append(f"waiver expired on {spec.waiver.expires.isoformat()}")
        elif waiver_check is not None and row.missing and not verification_failed:
            problems = waiver_check(spec.waiver)
            if problems:
                row.errors += [f"waiver not verified: {p}" for p in problems]
            else:
                waiver_ok = True
                row.warnings.append(
                    f"waiver verified: approved by {spec.waiver.approved_by} in PR #{spec.waiver.pull_request}"
                )
        elif accept_unverified_waivers:
            waiver_ok = True
            row.warnings.append(
                f"waiver approval by {spec.waiver.approved_by} accepted without verification"
            )
        elif row.missing and not verification_failed:
            row.errors.append(
                f"waiver approval by {spec.waiver.approved_by} cannot be verified yet "
                "here; run the gate in CI with --verify-approvals (GitHub review check), or "
                "pass --accept-unverified-waivers for a local run"
            )

    if verification_failed:
        row.outcome = FAILED
    elif not row.missing:
        row.outcome = VERIFIED
    elif waiver_ok:
        row.outcome = WAIVED
    elif any(st == "pass" for _, st, _ in items):
        row.outcome = PARTIAL
    else:
        row.outcome = NO_EVIDENCE

    effect = "ok"
    if row.outcome == FAILED or row.errors:
        effect = "fail"
    elif row.outcome == NO_EVIDENCE:
        effect = "fail" if spec.strict else "warn"
    elif row.outcome == PARTIAL:
        effect = "fail" if spec.strict and partial_blocks else "warn"
    if effect != "fail" and CONTROL_FAILED in row.flags:
        effect = "fail" if spec.strict and control_blocks else "warn"
    row.effect = effect


# ------------------------------------------------------------------------- reporting
def _test_summary(row: Row) -> str:
    by_type: dict[str, Counter[str]] = {}
    for t in row.tests:
        by_type.setdefault(t.evidence_type or "untyped", Counter())[t.outcome] += 1
    parts = [
        f"{etype} {c['passed']}/{c['failed'] + c['error']}/{c['skipped']}"
        for etype, c in sorted(by_type.items())
    ]
    return "<br>".join(parts) or "–"


def _gate_summary(row: Row) -> str:
    return (
        "<br>".join(
            f"{'PASS' if g.passed else 'FAIL' if g.passed is False else 'LINKED'} "
            f"{g.evidence_type or g.kind}: {g.detail} (`{g.path}`)"
            for g in row.gates
        )
        or "–"
    )


def render(
    rows: list[Row],
    unknown: list[str],
    legacy: bool,
    notes: list[str],
    unbound: list[GateResult] | None = None,
) -> tuple[str, dict[str, int]]:
    outcomes = LEGACY_OUTCOMES if legacy else OUTCOMES
    counts = {o: sum(r.outcome == o for r in rows) for o in outcomes}
    lines = ["# Requirements Traceability Matrix", ""]
    if legacy:
        lines += [
            "Compatibility mode (requirements.md, v1.4.3 rules). GATE-VERIFIED means the",
            "linked automated checks passed in this run; it is evidence, not proof of",
            "correctness. Convert to requirements.yml for typed, requirement-specific checks.",
        ]
    else:
        lines += [
            "VERIFIED means every evidence type the requirement declares as mandatory passed",
            "in this run. Supporting evidence never verifies; its failure sets CONTROL-FAILED.",
        ]
    lines += [
        "",
        " · ".join(f"**{o}:** {counts[o]}" for o in outcomes)
        + f" · **Total:** {len(rows)}",
        "",
    ]
    if legacy:
        lines += [
            "| ID | Requirement | Outcome | Tests (passed/failed/skipped) | Gates |",
            "|---|---|---|---|---|",
        ]
        for r in rows:
            p = sum(t.outcome == "passed" for t in r.tests)
            f = sum(t.outcome in ("failed", "error") for t in r.tests)
            s = sum(t.outcome == "skipped" for t in r.tests)
            lines.append(
                f"| {r.req_id} | {r.text} | {r.outcome} | {p}/{f}/{s} | {_gate_summary(r)} |"
            )
    else:
        lines += [
            "| ID | Requirement | Risk | Outcome | Gate | Missing | Tests by type (pass/fail/skip) | Reports |",
            "|---|---|---|---|---|---|---|---|",
        ]
        for r in rows:
            outcome = r.outcome + (f" ({', '.join(r.flags)})" if r.flags else "")
            lines.append(
                f"| {r.req_id} | {r.text} | {r.spec.risk} | {outcome} | {r.effect.upper()} "
                f"| {', '.join(r.missing) or '–'} | {_test_summary(r)} | {_gate_summary(r)} |"
            )
    problems = [f"{r.req_id}: {e}" for r in rows for e in r.errors]
    warns = notes + [f"{r.req_id}: {w}" for r in rows for w in r.warnings]
    if problems:
        lines += ["", "## Errors", ""] + [f"- {p}" for p in problems]
    if unknown:
        lines += ["", "## IDs referenced but not defined in requirements", ""]
        lines += [f"- {u}" for u in unknown]
    if unbound:
        lines += [
            "",
            "## Reports not linked to any requirement",
            "",
            "No requirement lists these evidence types. They still fail the gate if they fail.",
            "",
        ]
        lines += [
            f"- {'PASS' if g.passed else 'FAIL'} {g.evidence_type}: {g.detail} (`{g.path}`)"
            for g in unbound
        ]
    if warns:
        lines += ["", "## Warnings", ""] + [f"- {w}" for w in warns]
    return "\n".join(lines) + "\n", counts


def make_waiver_check(
    requirements: Path, policy: dict[str, Any]
) -> Callable[[rm.Waiver], list[str]]:
    """Checks a waiver against its pull request's reviews (approvals.verify)."""
    repo_path = (
        em.git("ls-files", "--full-name", str(requirements)) or ""
    ).strip() or str(requirements)
    try:
        fetch, repo = apv.fetch_from_env()
    except apv.ApprovalError as exc:
        reason = str(exc)
        return lambda _w: [reason]

    def check(w: rm.Waiver) -> list[str]:
        if w.pull_request is None:
            return [
                "the waiver names no pull_request, so its approval cannot be checked"
            ]
        return apv.verify(
            fetch,
            repo,
            w.pull_request,
            w.approved_by,
            repo_path,
            policy.get("approvers_required", 1),
        )

    return check


# ------------------------------------------------------------------------------ main
def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    ap.add_argument("--requirements", required=True, type=Path)
    ap.add_argument("--junit", required=True, type=Path, nargs="+")
    ap.add_argument(
        "--evidence",
        action="append",
        default=[],
        metavar="ID=KIND[@TYPE]:PATH[:PARAM]",
    )
    ap.add_argument("--out-md", type=Path, required=True)
    ap.add_argument("--out-json", type=Path)
    ap.add_argument("--strict", action="store_true")
    ap.add_argument(
        "--require-gate",
        action="store_true",
        help="compatibility mode only: also fail on EVIDENCE LINKED",
    )
    ap.add_argument(
        "--accept-unverified-waivers",
        action="store_true",
        help="accept waivers before GitHub review verification exists (not for CI)",
    )
    ap.add_argument(
        "--manifest",
        type=Path,
        help="evidence manifest (scripts/evidence_manifest.py); the gate scripts always pass it",
    )
    ap.add_argument("--commit", help="commit being evaluated (default: git HEAD)")
    ap.add_argument(
        "--verify-approvals",
        action="store_true",
        help="verify waivers against GitHub pull-request reviews (needs GITHUB_TOKEN, GITHUB_REPOSITORY)",
    )
    ap.add_argument(
        "--today",
        type=dt.date.fromisoformat,
        default=dt.datetime.now(tz=dt.UTC).date(),
        help="date used for waiver expiry (YYYY-MM-DD; default: today in UTC)",
    )
    args = ap.parse_args(argv)

    try:
        reqset = rm.load(args.requirements)
    except rm.RequirementsError as exc:
        for err in exc.errors:
            print(f"ERROR: {err}", file=sys.stderr)
        print("Traceability gate FAILED: invalid requirements file.", file=sys.stderr)
        return 1
    for warning in reqset.warnings:
        print(f"WARNING: {warning}", file=sys.stderr)

    provenance: em.Provenance | None = None
    provenance_errors: list[str] = []
    if args.manifest is not None:
        try:
            provenance = em.verify(args.manifest, args.commit)
        except em.ProvenanceError as exc:
            provenance_errors.append(str(exc))
        else:
            provenance_errors += provenance.errors
            for jp in args.junit:
                reason = provenance.check_report(jp)
                if reason:
                    provenance_errors.append(f"JUnit report {jp}: {reason}")

    rows = {rid: Row(rid, req.title, req) for rid, req in reqset.requirements.items()}
    unknown = link_tests(
        rows, args.junit, ID_PATTERN if reqset.legacy else reqset.id_regex()
    )
    unbound: list[GateResult] = []
    for spec in args.evidence:
        req_id, result = evaluate(spec)
        if (
            args.manifest is not None
            and result.kind != "file"
            and result.passed is not False
        ):
            reason = (
                provenance.check_report(Path(result.path))
                if provenance is not None
                else "evidence manifest unavailable"
            )
            if reason:
                result.passed = False
                result.detail = f"provenance: {reason}"
        targets = (
            resolve_auto(result, reqset.requirements, reqset.legacy)
            if req_id == AUTO
            else [req_id]
        )
        if not targets:
            unbound.append(result)
        for target in targets:
            if target in rows:
                rows[target].gates.append(result)
            else:
                unknown.append(f"{target} (referenced by evidence {result.path})")

    waiver_check: Callable[[rm.Waiver], list[str]] | None = None
    if args.verify_approvals and not reqset.legacy:
        waiver_check = make_waiver_check(args.requirements, reqset.policy)
    ordered = sorted(rows.values(), key=lambda r: r.req_id)
    for row in ordered:
        if reqset.legacy:
            assess_legacy(row)
        else:
            assess(
                row,
                args.today,
                args.accept_unverified_waivers,
                reqset.policy,
                waiver_check,
            )

    notes = list(reqset.warnings) + (provenance.warnings if provenance else [])
    md, counts = render(ordered, unknown, reqset.legacy, notes, unbound)
    if provenance_errors:
        md += "\n## Provenance errors\n\n" + "".join(
            f"- {e}\n" for e in provenance_errors
        )
    if provenance is not None:
        md = md.replace(
            "# Requirements Traceability Matrix\n",
            f"# Requirements Traceability Matrix\n\nRun: **{provenance.mode.upper()}** at commit "
            f"`{provenance.data.get('commit')}`\n",
            1,
        )
    args.out_md.parent.mkdir(parents=True, exist_ok=True)
    args.out_md.write_text(md, encoding="utf-8")
    if args.out_json:
        payload: dict[str, Any] = {
            "mode": "legacy" if reqset.legacy else "v1",
            "profile": reqset.profile,
            "summary": counts,
            "requirements": [
                {
                    "id": r.req_id,
                    "risk": r.spec.risk,
                    "outcome": r.outcome,
                    "flags": r.flags,
                    "gate": r.effect,
                    "missing": r.missing,
                    "errors": r.errors,
                    "warnings": r.warnings,
                    "tests": [t.__dict__ for t in r.tests],
                    "gates": [g.__dict__ for g in r.gates],
                }
                for r in ordered
            ],
            "unknown_references": unknown,
            "unbound_reports": [g.__dict__ for g in unbound],
            "approval_verification": bool(args.verify_approvals),
            "provenance": {
                "mode": provenance.mode if provenance else None,
                "commit": provenance.data.get("commit") if provenance else None,
                "errors": provenance_errors,
            },
            "warnings": reqset.warnings,
        }
        args.out_json.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(md)

    if reqset.legacy:
        problems = (
            counts[FAILED] + counts[NO_EVIDENCE] + len(unknown) + len(provenance_errors)
        )
        if args.require_gate:
            problems += counts[EVIDENCE_LINKED]
    else:
        problems = (
            sum(r.effect == "fail" for r in ordered)
            + len(unknown)
            + sum(g.passed is False for g in unbound)
            + len(provenance_errors)
        )
    if args.strict and problems:
        print("Traceability gate FAILED.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
