#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Existing-project baseline: assessment, findings and improvement plan (v1.6, Phase 2-3).

    baseline.py --discovery discovery.json [--traceability reports/traceability.json]
                --out-dir DIR

Reads the facts from scripts/discover.py (and, if given, a traceability report from a gate
run) and writes, to DIR:

  baseline.md     area ratings, findings register, prioritised improvement plan
  findings.json   the same findings, machine-readable

Each finding has the fields the existing-project-audit skill requires: ID, area,
condition, expected condition, risk, priority (P0-P4), recommendation, effort, evidence.
Ratings: Compliant (evidenced), Partial, Not implemented, Not applicable, Unable to verify.
The baseline is a DRAFT until a person approves it by merging the pull request that adds
it. It never claims more than the evidence shows: anything the facts cannot establish is
"Unable to verify". Standard library only.
"""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

COMPLIANT = "Compliant"
PARTIAL = "Partial"
MISSING = "Not implemented"
NA = "Not applicable"
UNVERIFIED = "Unable to verify"
API_FRAMEWORKS = {
    "Express",
    "Fastify",
    "NestJS",
    "FastAPI",
    "Django",
    "Flask",
    "Spring Boot",
    "Quarkus",
}
AI_SDKS = {"OpenAI SDK", "Anthropic SDK", "LangChain"}


@dataclass
class Finding:
    id: str
    area: str
    condition: str
    expected: str
    risk: str
    priority: str
    recommendation: str
    effort: str
    evidence: str


@dataclass
class Rating:
    area: str
    rating: str
    evidence: str


def assess(
    d: dict[str, Any], trace: dict[str, Any] | None
) -> tuple[list[Rating], list[Finding]]:
    ratings: list[Rating] = []
    findings: list[Finding] = []

    def finding(fid: str, area: str, *rest: str) -> None:
        findings.append(Finding(fid, area, *rest))

    code_lines = d["size"]["code_lines"]
    tests = d["tests"]
    fa = d["framework_adoption"]
    frameworks = set(d["frameworks"])
    has_code = d["size"]["code_files"] > 0

    # Tests
    if not has_code:
        ratings.append(Rating("Tests", NA, "no application code"))
    elif tests["files"] == 0:
        ratings.append(Rating("Tests", MISSING, "no test files found"))
        finding("BL-TEST-001", "Tests", "No automated tests.", "Unit and integration tests for every requirement.",
                "Regressions ship undetected; nothing can be VERIFIED.", "P1",
                "Add tests for the most-changed and most critical modules first (see hotspots).", "M",
                f"{d['size']['code_files']} code files, 0 test files")  # fmt: skip
    else:
        ratings.append(Rating("Tests", UNVERIFIED if trace is None else PARTIAL,
                              f"{tests['files']} test files; pass rate needs a gate run"))  # fmt: skip

    # Requirements and traceability
    if fa["requirements_yml"]:
        rating, ev = PARTIAL, "docs/requirements.yml present"
        if trace is not None:
            summary = trace.get("summary", {})
            bad = sum(summary.get(k, 0) for k in ("FAILED", "PARTIAL", "NO EVIDENCE"))
            rating = COMPLIANT if bad == 0 else PARTIAL
            ev = ", ".join(f"{k} {v}" for k, v in summary.items())
            if summary.get("FAILED"):
                finding("BL-TRACE-001", "Requirements and traceability",
                        f"{summary['FAILED']} requirement(s) FAILED in the baseline gate run.",
                        "Every requirement VERIFIED.", "Known-broken behaviour.", "P1",
                        "Record as existing failures (do not blame new changes); fix or raise defects.", "M", ev)  # fmt: skip
            if summary.get("PARTIAL") or summary.get("NO EVIDENCE"):
                finding("BL-TRACE-002", "Requirements and traceability",
                        f"{summary.get('PARTIAL', 0)} PARTIAL and {summary.get('NO EVIDENCE', 0)} NO EVIDENCE requirement(s).",
                        "Every requirement has its declared evidence.", "Requirements claimed but not proven.", "P2",
                        "Add the missing evidence types listed in the traceability report, highest risk first.", "M", ev)  # fmt: skip
        ratings.append(Rating("Requirements and traceability", rating, ev))
    elif fa["requirements_md"]:
        ratings.append(
            Rating(
                "Requirements and traceability", PARTIAL, "legacy docs/requirements.md"
            )
        )
        finding("BL-REQ-002", "Requirements and traceability", "Requirements are a v1.4 Markdown table.",
                "docs/requirements.yml with risk and evidence contracts.", "Scanners may be counted as verifying functional requirements.",
                "P2", "Run scripts/migrate_requirements.py and review every flagged decision.", "S", "docs/requirements.md")  # fmt: skip
    else:
        rating = PARTIAL if tests["requirement_ids"] else MISSING
        ratings.append(Rating("Requirements and traceability", rating,
                              f"no requirements file; {len(tests['requirement_ids'])} IDs referenced in tests"))  # fmt: skip
        finding("BL-REQ-001", "Requirements and traceability", "No requirements file.",
                "docs/requirements.yml listing each requirement with risk and required evidence.",
                "Nothing defines what 'done' means; tests cannot be traced to requirements.", "P2",
                "Draft requirements from existing behaviour (README, routes, tests); have the owner confirm them.", "M",
                "no docs/requirements.yml or docs/requirements.md")  # fmt: skip
    if tests["files"] and not tests["requirement_ids"]:
        finding("BL-REQ-003", "Requirements and traceability", "Tests reference no requirement IDs.",
                "Each test tagged with the requirement it verifies.", "Test results cannot verify requirements.",
                "P2", "Tag existing tests as requirements are confirmed.", "S", f"{tests['files']} test files, 0 IDs")  # fmt: skip
    if (
        fa["requirements_yml"]
        and tests["files"]
        and tests["files_with_evidence_tags"] == 0
    ):
        finding("BL-REQ-004", "Requirements and traceability", "Tests declare no evidence types.",
                "Tests declare unit_test, integration_test, ...", "High-risk requirements count untyped tests as no evidence.",
                "P3", "Add @pytest.mark.evidence(...) or [evidence:TYPE] tags.", "S", "0 test files with evidence tags")  # fmt: skip

    # CI
    if d["ci"]:
        ratings.append(Rating("CI gates", UNVERIFIED if not fa["manifest"] else PARTIAL,
                              f"{len(d['ci'])} CI file(s); gate coverage not established"))  # fmt: skip
    else:
        ratings.append(Rating("CI gates", MISSING, "no CI configuration found"))
        finding("BL-CI-001", "CI gates", "No CI pipeline.", "Format, lint, types, tests, coverage, SAST, dependency scan, SBOM and traceability gates on every change.",
                "Quality depends on individual discipline; no evidence is produced.", "P1",
                "Start with the framework's stack workflow (templates/github/workflows) in report-only mode.", "M", "no CI files")  # fmt: skip

    # Security and supply chain
    sec = d["security_files"]
    missing_sec = [n for n in ("SECURITY.md",) if n not in sec]
    automation = any(n in sec for n in ("dependabot.yml", "renovate.json"))
    ratings.append(Rating("Security and supply chain", PARTIAL if sec else MISSING,
                          f"security files: {', '.join(sec) or 'none'}; scan results need a gate run"))  # fmt: skip
    if not automation and d["manifests"]:
        finding("BL-SEC-001", "Security and supply chain", "No automated dependency updates.",
                "Dependabot or Renovate configured.", "Known vulnerabilities stay unpatched.", "P3",
                "Add .github/dependabot.yml for each ecosystem.", "S", "no dependabot.yml or renovate.json")  # fmt: skip
    if missing_sec:
        finding("BL-SEC-002", "Security and supply chain", "No security policy in the repository.", "SECURITY.md with a reporting route.",
                "Vulnerability reports have nowhere to go.", "P3", "Add SECURITY.md, or confirm that an organisation-level policy applies.", "S", "SECURITY.md missing")  # fmt: skip
    apps = [
        e
        for e in d["manifests"].get("package.json", [])
        if not e.get("publishable_library")
    ]
    if apps and not any(
        x.endswith(("package-lock.json", "yarn.lock", "pnpm-lock.yaml"))
        for x in d["lockfiles"]
    ):
        finding("BL-SEC-003", "Security and supply chain", "Node dependencies are not locked.",
                "A committed lockfile.", "Builds are not reproducible; dependency audits are unreliable.", "P2",
                "Commit package-lock.json (npm install) and use npm ci in CI.", "S", f"{', '.join(e['path'] for e in apps)} without a lockfile")  # fmt: skip
    if any(x for x in d["infrastructure"]["docker"]):
        ratings.append(
            Rating(
                "Containers",
                UNVERIFIED,
                "Dockerfiles present; image scanning and non-root user not checked",
            )
        )

    # Documentation and architecture
    docs = d["docs"]
    ratings.append(Rating("Documentation", COMPLIANT if docs["readme"] and docs["doc_files"] else PARTIAL if docs["readme"] else MISSING,
                          f"README {'present' if docs['readme'] else 'missing'}, {docs['doc_files']} docs files"))  # fmt: skip
    if not docs["readme"]:
        finding("BL-DOC-001", "Documentation", "No README.", "README with purpose, setup, run and test commands.",
                "Onboarding and operation depend on tribal knowledge.", "P2", "Write a README from the discovered commands.", "S", "no README")  # fmt: skip
    if code_lines > 2000 and not docs["adr"]:
        finding("BL-ARCH-001", "Architecture", "No architecture decision records.", "ADRs for significant decisions.",
                "Rationale for the current design is lost; changes may undo deliberate choices.", "P3",
                "Record the main existing decisions (stack, data store, auth) as ADRs, marked 'recorded retrospectively'.", "S", f"{code_lines} lines of code, 0 ADRs")  # fmt: skip
    if frameworks & API_FRAMEWORKS and not d["api_specs"]:
        finding("BL-API-001", "Architecture", "HTTP API without a specification.", "An OpenAPI (or equivalent) contract checked in CI.",
                "Breaking API changes go unnoticed (framework Section 9.1).", "P3",
                "Generate or write an OpenAPI document and add a contract check.", "M", f"frameworks: {', '.join(sorted(frameworks & API_FRAMEWORKS))}")  # fmt: skip
    if d["migrations"]:
        ratings.append(
            Rating(
                "Data",
                UNVERIFIED,
                f"migrations in {', '.join(d['migrations'])}; rehearsal records not found",
            )
        )
        finding("BL-DATA-001", "Data", "Database migrations without evidence of rehearsal.", "Rehearsal record with timing, data checks and rollback (Section 9.2).",
                "A failed production migration with no tested rollback.", "P2",
                "Rehearse the next migration on a production-like copy and record it.", "M", ", ".join(d["migrations"]))  # fmt: skip

    # AI
    if frameworks & AI_SDKS:
        ai_reqs = [r for r in tests["requirement_ids"] if r.startswith("AI-")]
        ratings.append(
            Rating(
                "AI/LLM",
                PARTIAL if ai_reqs else MISSING,
                f"AI SDKs: {', '.join(sorted(frameworks & AI_SDKS))}",
            )
        )
        if not ai_reqs:
            finding("BL-AI-001", "AI/LLM", "AI features without AI requirements or evaluations.",
                    "AI-xxx requirements verified by evaluation evidence with thresholds.", "Model behaviour regressions are invisible.",
                    "P2", "Define AI requirements and an evaluation set; gate on its thresholds.", "M", "no AI- IDs in tests")  # fmt: skip
    else:
        ratings.append(Rating("AI/LLM", NA, "no AI SDK found"))

    # Licence and framework adoption
    if not d["license"]:
        finding("BL-LIC-001", "Governance", "No licence file.", "An explicit licence (or a proprietary notice).",
                "Reuse rights are undefined.", "P3", "Add LICENSE.", "S", "no LICENSE")  # fmt: skip
    if not fa["manifest"]:
        ratings.append(Rating("Framework adoption", MISSING, "not connected"))
        finding("BL-FW-001", "Framework adoption", "Framework not connected.", "Framework vendored and pinned (connect.sh); gates in CI.",
                "Rules are advisory; nothing is enforced.", "P2", "Run scripts/connect.sh, then add gates one at a time (EXISTING_PROJECT_INTEGRATION.md).", "S", "no .engineering-framework.json")  # fmt: skip
    else:
        ratings.append(
            Rating(
                "Framework adoption",
                PARTIAL if not fa["claude_md"] else COMPLIANT,
                "connected",
            )
        )

    # Hygiene
    total_debt = sum(d["debt_markers"]["counts"].values())
    if total_debt > 50:
        finding("BL-DEBT-001", "Maintainability", f"{total_debt} TODO/FIXME/HACK markers.", "Tracked debt items with owners.",
                "Unowned known problems.", "P4", "Move the markers in the top files into the technical debt register.", "S",
                ", ".join(x["path"] for x in d["debt_markers"]["top_files"][:3]))  # fmt: skip
    if d["large_files"]:
        finding("BL-REPO-001", "Maintainability", f"{len(d['large_files'])} file(s) over 1 MB in the repository.", "Binary assets in releases or LFS.",
                "Slow clones; possible committed artefacts or data.", "P4", "Review each file; move build outputs and data out of git.", "S",
                ", ".join(x["path"] for x in d["large_files"][:3]))  # fmt: skip
    findings.sort(key=lambda f: (f.priority, f.id))
    return ratings, findings


def render(
    d: dict[str, Any], ratings: list[Rating], findings: list[Finding], trace_used: bool
) -> str:
    m = d["mode"]
    lines = [
        f"# Existing-project baseline: {d['root']}",
        "",
        (
            "**Status: DRAFT.** Approve by merging the pull request that adds this file; the "
            "reviewer must not be its author. No application code changes until it is approved "
            "(framework Section 0, Modes B and C)."
        ),
        "",
        f"Mode **{m['mode']}** ({m['reason']}). Facts from `scripts/discover.py` ({d['generated_at']})"
        + (
            "; test and scan results from the baseline gate run."
            if trace_used
            else "; no gate run yet, so test and scan results are 'Unable to verify'."
        ),
        "",
        "## Assessment",
        "",
        "| Area | Rating | Evidence |",
        "|---|---|---|",
    ]
    lines += [f"| {r.area} | {r.rating} | {r.evidence} |" for r in ratings]
    lines += [
        "",
        "## Findings register",
        "",
        "| ID | Priority | Area | Condition | Expected | Risk | Recommendation | Effort | Evidence |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    lines += [
        f"| {f.id} | {f.priority} | {f.area} | {f.condition} | {f.expected} | {f.risk} | {f.recommendation} | {f.effort} | {f.evidence} |"
        for f in findings
    ] or ["| – | – | – | No findings | – | – | – | – | – |"]
    lines += [
        "",
        "## Improvement plan",
        "",
        "Incremental, highest priority first. Existing behaviour is preserved; each step is its own reviewed change.",
        "",
    ]
    for i, f in enumerate(findings, 1):
        lines.append(f"{i}. **{f.priority} {f.id}**: {f.recommendation}")
    hot = d["history"].get("hotspots_12m")
    if hot:
        lines += [
            "",
            "## Where to look first",
            "",
            "Most-changed files in the last 12 months (regression risk is highest here):",
            "",
        ]
        lines += [f"- `{h['path']}` ({h['changes']} changes)" for h in hot[:5]]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    ap.add_argument("--discovery", type=Path, required=True)
    ap.add_argument(
        "--traceability", type=Path, help="traceability.json from a gate run (optional)"
    )
    ap.add_argument("--out-dir", type=Path, required=True)
    args = ap.parse_args(argv)
    try:
        d = json.loads(args.discovery.read_text(encoding="utf-8"))
        trace = (
            json.loads(args.traceability.read_text(encoding="utf-8"))
            if args.traceability
            else None
        )
    except (OSError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    if d.get("schema") != "discovery/1":
        print("ERROR: not a discovery/1 file", file=sys.stderr)
        return 1
    ratings, findings = assess(d, trace)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    (args.out_dir / "baseline.md").write_text(
        render(d, ratings, findings, trace is not None), encoding="utf-8"
    )
    (args.out_dir / "findings.json").write_text(
        json.dumps({"schema": "baseline/1", "status": "draft", "ratings": [asdict(r) for r in ratings],
                    "findings": [asdict(f) for f in findings]}, indent=2) + "\n", encoding="utf-8")  # fmt: skip
    counts: dict[str, int] = {}
    for f in findings:
        counts[f.priority] = counts.get(f.priority, 0) + 1
    print(
        f"Baseline (DRAFT): {len(findings)} findings ({', '.join(f'{k}: {v}' for k, v in sorted(counts.items())) or 'none'})."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
