#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Change-impact analysis (v1.6, brownfield Phase 4).

    impact.py [--root DIR] [--base REF] [--head REF] [--emergency]
              [--out-json PATH] [--out-md PATH]

For the change set BASE...HEAD (default: the merge base with origin/production, or HEAD~1)
it reports, read-only:

  * changed files and the modules they belong to;
  * files that depend on them (reverse import graph for Python, JavaScript/TypeScript and
    Java, up to three levels);
  * affected tests: test files in that set, and tests that import a changed file;
  * requirements those tests verify (IDs in test names), with their risk from
    docs/requirements.yml when present;
  * a suggested change class C1-C5 (framework Section 28.1) with the reasons, and the
    checks that class requires (Section 28.2).

The class is a suggestion for the author and reviewer, never a downgrade: when signals
conflict the higher class wins, and a person can always raise it. Standard library only.
"""

from __future__ import annotations

import argparse
import ast
import json
import re

# Bandit: only fixed, read-only git commands.
import subprocess  # nosec B404
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

REQ_ID = re.compile(r"\b(?:BR|FR|NFR|SEC|AI|DEF)-\d{3,}\b")


def _req_id(root: Path) -> re.Pattern[str]:
    """Built-in ID prefixes plus the project's id_prefixes (2.3), if it declares any."""
    try:
        import requirements_model

        return requirements_model.project_id_regex(root)
    except Exception:  # noqa: BLE001 - discovery never fails on this
        return REQ_ID


TEST_FILE = re.compile(
    r"(^|/)test_[^/]+\.py$|(^|/)[^/]+_test\.py$|\.(test|spec)\.[cm]?[jt]sx?$|"
    r"(^|/)src/test/.+\.(java|kt)$|(^|/)[^/]+_test\.go$|(^|/)tests?/"
)
DOC_FILE = re.compile(
    r"\.(md|rst|adoc|txt)$|(^|/)docs/|(^|/)LICENSE|(^|/)NOTICE$", re.IGNORECASE
)
SENSITIVE_TOKENS = re.compile(
    r"^(auth\w*|login|logout|passw\w*|credentials?|tokens?|jwt|oauth\w*|oidc|saml|sessions?|"
    r"\w*crypt\w*|ciphers?|secrets?|keys|keystore|permissions?|rbac|acls?|roles?|payments?|"
    r"billing|invoices?|cards?|pii|gdpr)$"
)


def sensitive(path: str) -> bool:
    """True if a path token (split on / . _ - and camelCase) names a sensitive area."""
    tokens = re.split(r"[/._\-]+|(?<=[a-z])(?=[A-Z])", path)
    return any(SENSITIVE_TOKENS.match(t.lower()) for t in tokens if t)


INFRA = re.compile(
    r"(^|/)(Dockerfile[^/]*|docker-compose[^/]*|compose\.ya?ml)$|\.tf$|(^|/)(k8s|kubernetes|helm|"
    r"deploy|infra)/|(^|/)\.github/workflows/|(^|/)Jenkinsfile$|\.gitlab-ci\.yml$"
)
SCHEMA = re.compile(
    r"(^|/)(migrations|alembic|db/migration|prisma)/|schema\.(sql|prisma|graphql)$|\.sql$"
)
API = re.compile(
    r"(openapi|swagger)[^/]*\.(ya?ml|json)$|\.proto$|\.graphql$", re.IGNORECASE
)
MANIFEST = re.compile(
    r"(^|/)(package\.json|requirements[^/]*\.txt|pyproject\.toml|pom\.xml|build\.gradle(\.kts)?|"
    r"go\.mod|Cargo\.toml|Gemfile|composer\.json)$"
)
SOURCE_EXT = {".py", ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".java"}
RISK_ORDER = {"low": 0, "medium": 1, "high": 2, "critical": 3}

# Framework Section 28.2, rows that apply to each class (values are the table's cells).
CHECKS: list[tuple[str, dict[str, str]]] = [
    ("Format / lint / type check", {"C1": "yes", "C2": "yes", "C3": "yes", "C4": "yes", "C5": "yes"}),
    ("Unit tests (affected)", {"C2": "yes", "C3": "yes", "C4": "yes", "C5": "yes"}),
    ("Full unit suite", {"C3": "yes", "C4": "yes", "C5": "yes"}),
    ("Integration / contract tests", {"C2": "if touched", "C3": "yes", "C4": "yes", "C5": "affected"}),
    ("E2E headless (critical journeys)", {"C2": "if UI", "C3": "yes", "C4": "yes", "C5": "affected"}),
    ("SAST + secrets scan", {"C1": "secrets", "C2": "yes", "C3": "yes", "C4": "yes", "C5": "yes"}),
    ("SCA / dependency scan", {"C2": "if deps", "C3": "yes", "C4": "yes", "C5": "yes"}),
    ("Threat model update", {"C3": "if new surface", "C4": "yes", "C5": "after"}),
    ("Performance check", {"C3": "if hot path", "C4": "yes"}),
    ("Migration + rollback rehearsal", {"C3": "if schema", "C4": "yes", "C5": "if schema"}),
    ("Human code review", {"C1": "optional", "C2": "yes", "C3": "yes", "C4": "2 reviewers or security reviewer", "C5": "retrospective allowed"}),
    ("Plan approval before coding", {"C3": "yes", "C4": "yes", "C5": "after"}),
]  # fmt: skip


def git(root: Path, *args: str) -> str | None:
    try:
        # Bandit: fixed read-only git argv, no shell.
        out = subprocess.run(  # nosec B603 B607
            ["git", "-C", str(root), *args], check=True, capture_output=True, text=True
        )
    except (OSError, subprocess.CalledProcessError):
        return None
    return out.stdout


def default_base(root: Path) -> str:
    for ref in ("origin/production", "origin/main", "origin/master"):
        mb = git(root, "merge-base", ref, "HEAD")
        if mb:
            return mb.strip()
    return "HEAD~1"


def changed_files(root: Path, base: str, head: str) -> list[tuple[str, str]]:
    out = git(root, "diff", "--name-status", "-M", f"{base}...{head}")
    if out is None:
        raise SystemExit(f"cannot diff {base}...{head}")
    changes = []
    for line in out.splitlines():
        parts = line.split("\t")
        if len(parts) >= 2:
            changes.append((parts[0][0], parts[-1]))
    return changes


# --------------------------------------------------------------------- import graph
def python_imports(path: Path, root: Path, modules: dict[str, str]) -> set[str]:
    try:
        tree = ast.parse(path.read_text(encoding="utf-8", errors="replace"))
    except (SyntaxError, ValueError, OSError):
        return set()
    names: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names.update(a.name for a in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            names.add(node.module)
            names.update(f"{node.module}.{a.name}" for a in node.names)
    found = set()
    for name in names:
        while name:
            if name in modules:
                found.add(modules[name])
                break
            name = name.rpartition(".")[0]
    return found


def python_module_index(files: list[str]) -> dict[str, str]:
    """Dotted module name -> file, for files under common source roots."""
    index: dict[str, str] = {}
    for f in files:
        if not f.endswith(".py"):
            continue
        parts = f[:-3].split("/")
        if parts[-1] == "__init__":
            parts = parts[:-1]
        for start in range(len(parts)):
            index.setdefault(".".join(parts[start:]), f)
    return index


JS_IMPORT = re.compile(
    r"""(?:import\s[^'"]*?from\s*|import\s*\(\s*|require\s*\(\s*|import\s+)['"](\.[^'"]+)['"]"""
)


def js_imports(path: Path, rel: str, files: set[str]) -> set[str]:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return set()
    found = set()
    base = Path(rel).parent
    for spec in JS_IMPORT.findall(text):
        target = (base / spec).as_posix()
        parts: list[str] = []
        for seg in target.split("/"):
            if seg == "..":
                if parts:
                    parts.pop()
            elif seg not in ("", "."):
                parts.append(seg)
        target = "/".join(parts)
        for cand in (
            target,
            *(target + e for e in (".js", ".ts", ".mjs", ".jsx", ".tsx")),
            target + "/index.js",
            target + "/index.ts",
        ):
            if cand in files:
                found.add(cand)
                break
    return found


JAVA_PACKAGE = re.compile(r"^\s*package\s+([\w.]+)\s*;", re.MULTILINE)
JAVA_IMPORT = re.compile(r"^\s*import\s+(?:static\s+)?([\w.]+)\s*;", re.MULTILINE)


def java_graph(root: Path, files: list[str]) -> dict[str, set[str]]:
    classes: dict[str, str] = {}
    packages: dict[str, str] = {}
    texts: dict[str, str] = {}
    for f in files:
        if f.endswith(".java"):
            text = (root / f).read_text(encoding="utf-8", errors="replace")
            texts[f] = text
            m = JAVA_PACKAGE.search(text)
            pkg = m.group(1) if m else ""
            packages[f] = pkg
            classes[f"{pkg}.{Path(f).stem}".lstrip(".")] = f
    deps: dict[str, set[str]] = {}
    for f, text in texts.items():
        found = {classes[i] for i in JAVA_IMPORT.findall(text) if i in classes}
        # same-package references by simple class name
        for fqcn, target in classes.items():
            pkg, _, simple = fqcn.rpartition(".")
            if (
                target != f
                and pkg == packages[f]
                and re.search(rf"\b{re.escape(simple)}\b", text)
            ):
                found.add(target)
        deps[f] = found
    return deps


def dependency_graph(root: Path, files: list[str]) -> dict[str, set[str]]:
    """file -> files it imports (project files only)."""
    fileset = set(files)
    pyindex = python_module_index(files)
    graph: dict[str, set[str]] = defaultdict(set)
    for f in files:
        suffix = Path(f).suffix
        if suffix == ".py":
            graph[f] |= python_imports(root / f, root, pyindex) - {f}
        elif suffix in {".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx"}:
            graph[f] |= js_imports(root / f, f, fileset) - {f}
    for f, deps in java_graph(root, files).items():
        graph[f] |= deps
    return graph


def dependents(
    graph: dict[str, set[str]], start: set[str], depth: int = 3
) -> dict[str, int]:
    reverse: dict[str, set[str]] = defaultdict(set)
    for f, deps in graph.items():
        for d in deps:
            reverse[d].add(f)
    seen = {f: 0 for f in start}
    frontier = set(start)
    for level in range(1, depth + 1):
        nxt = set()
        for f in frontier:
            for user in reverse.get(f, ()):
                if user not in seen:
                    seen[user] = level
                    nxt.add(user)
        frontier = nxt
    return seen


# ------------------------------------------------------------------------ analysis
def requirement_risks(root: Path) -> dict[str, str]:
    path = root / "docs" / "requirements.yml"
    if not path.is_file():
        return {}
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import requirements_model as rm

        reqs = rm.load(path).requirements
    except Exception:  # noqa: BLE001 - impact analysis must not fail on a bad requirements file
        return {}
    return {rid: r.risk or "medium" for rid, r in reqs.items()}


def module_of(path: str) -> str:
    parts = path.split("/")
    if len(parts) == 1:
        return "(root)"
    if parts[0] in {"src", "lib", "app", "packages", "services"} and len(parts) > 2:
        return "/".join(parts[:2])
    return parts[0]


def analyse(root: Path, base: str, head: str, emergency: bool) -> dict[str, Any]:
    changes = changed_files(root, base, head)
    listed = git(root, "ls-files") or ""
    files = [f for f in listed.splitlines() if Path(f).suffix in SOURCE_EXT]
    changed = [p for _, p in changes]
    changed_src = {p for p in changed if p in set(files)}
    graph = dependency_graph(root, files)
    affected = dependents(graph, changed_src)
    tests = sorted(f for f in affected if TEST_FILE.search(f))
    tests += sorted(
        p
        for p in changed
        if TEST_FILE.search(p) and p not in tests and (root / p).is_file()
    )

    req_ids: set[str] = set()
    for t in tests:
        try:
            req_ids.update(
                _req_id(root).findall(
                    (root / t).read_text(encoding="utf-8", errors="replace")
                )
            )
        except OSError:
            continue
    risks = requirement_risks(root)
    req_rows: list[dict[str, Any]] = [
        {"id": r, "risk": risks.get(r)} for r in sorted(req_ids)
    ]

    reasons: list[tuple[str, str]] = []
    if emergency:
        reasons.append(("C5", "declared an emergency production hotfix (--emergency)"))
    if changes and all(DOC_FILE.search(p) for p in changed):
        reasons.append(("C1", "documentation-only change"))
    for p in changed:
        if DOC_FILE.search(p):
            continue  # documentation never raises the class by its name alone
        if sensitive(p):
            reasons.append(("C4", f"security- or money-sensitive path: {p}"))
        if INFRA.search(p):
            reasons.append(("C4", f"infrastructure or pipeline: {p}"))
        if SCHEMA.search(p):
            reasons.append(("C3", f"schema or migration: {p}"))
        if API.search(p):
            reasons.append(("C3", f"API contract: {p}"))
        if MANIFEST.search(p):
            reasons.append(
                ("C3", f"dependency manifest (check for major upgrades): {p}")
            )
    for row in req_rows:
        if row["id"].startswith("SEC-") or row["risk"] == "critical":
            reasons.append(("C4", f"affects {row['id']} ({row['risk'] or 'security'})"))
        elif row["risk"] == "high":
            reasons.append(("C3", f"affects high-risk {row['id']}"))
    modules = sorted({module_of(p) for p in changed if not DOC_FILE.search(p)})
    if len(modules) > 3:
        reasons.append(("C3", f"changes span {len(modules)} modules"))
    if changed_src and not tests:
        reasons.append(
            ("C3", "source changed but no affected tests found: add or identify tests")
        )
    if not reasons and changes:
        reasons.append(("C2", "standard change"))
    order = ["C1", "C2", "C3", "C4", "C5"]
    cls = max((c for c, _ in reasons), key=order.index, default="C1")
    checks = [
        {"check": name, "required": cells[cls]}
        for name, cells in CHECKS
        if cls in cells
    ]
    return {
        "schema": "impact/1",
        "base": base,
        "head": head,
        "changed_files": [{"status": s, "path": p} for s, p in changes],
        "modules": modules,
        "dependents": sorted(
            (f for f, lvl in affected.items() if lvl > 0),
            key=lambda f: (affected[f], f),
        ),
        "affected_tests": tests,
        "requirements": req_rows,
        "change_class": cls,
        "reasons": [{"class": c, "reason": r} for c, r in reasons],
        "required_checks": checks,
    }


def render(r: dict[str, Any]) -> str:
    lines = [
        f"# Change impact: `{r['base'][:12]}...{r['head']}`",
        "",
        (
            f"**Suggested class: {r['change_class']}** (framework Section 28.1). A suggestion, "
            "never a downgrade: the author or reviewer can raise it."
        ),
        "",
        "Reasons:",
        "",
    ]
    lines += [f"- {x['class']}: {x['reason']}" for x in r["reasons"]] or [
        "- no changes"
    ]
    lines += ["", f"## Changed files ({len(r['changed_files'])})", ""]
    lines += [f"- `{c['path']}` ({c['status']})" for c in r["changed_files"][:50]]
    lines += ["", "## Affected", ""]
    lines.append(f"- Modules: {', '.join(r['modules']) or '–'}")
    lines.append(
        f"- Dependent files: {len(r['dependents'])}"
        + (
            f" ({', '.join(f'`{d}`' for d in r['dependents'][:10])})"
            if r["dependents"]
            else ""
        )
    )
    lines.append(
        f"- Tests to run: {len(r['affected_tests'])}"
        + (
            f" ({', '.join(f'`{t}`' for t in r['affected_tests'][:15])})"
            if r["affected_tests"]
            else ""
        )
    )
    lines.append(
        "- Requirements: "
        + (
            ", ".join(
                f"{q['id']}" + (f" ({q['risk']})" if q["risk"] else "")
                for q in r["requirements"]
            )
            or "–"
        )
    )
    lines += [
        "",
        f"## Required checks for {r['change_class']} (Section 28.2)",
        "",
        "| Check | Required |",
        "|---|---|",
    ]
    lines += [f"| {c['check']} | {c['required']} |" for c in r["required_checks"]]
    lines += [
        "",
        "Selected tests are a risk-based subset (Section 28.3); never report them as a full run.",
    ]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    ap.add_argument("--root", type=Path, default=Path("."))
    ap.add_argument("--base")
    ap.add_argument("--head", default="HEAD")
    ap.add_argument(
        "--emergency", action="store_true", help="production incident hotfix (C5)"
    )
    ap.add_argument("--out-json", type=Path)
    ap.add_argument("--out-md", type=Path)
    args = ap.parse_args(argv)
    base = args.base or default_base(args.root)
    report = analyse(args.root, base, args.head, args.emergency)
    md = render(report)
    if args.out_json:
        args.out_json.parent.mkdir(parents=True, exist_ok=True)
        args.out_json.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    if args.out_md:
        args.out_md.parent.mkdir(parents=True, exist_ok=True)
        args.out_md.write_text(md, encoding="utf-8")
    else:
        print(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
