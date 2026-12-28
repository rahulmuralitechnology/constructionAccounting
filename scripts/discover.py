#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Read-only discovery of an existing project (v1.6, brownfield Phase 1).

    discover.py [ROOT] --out-json PATH [--out-md PATH]

Inventories ROOT without changing it: languages and size, manifests and dependencies,
frameworks, tests (and requirement IDs / evidence tags in them), CI, infrastructure,
API and database artefacts, documentation, security files, framework adoption, git
history (activity and change hotspots) and debt markers. It also classifies the project
as framework Mode A (new), B (existing) or C (partially built), with the signals used.

Non-destructive by construction: it only reads files and runs read-only git commands.
Output paths inside ROOT are refused unless --allow-output-inside is given, and the
git status of ROOT is compared before and after: any change is an error (exit 3).
Standard library only.
"""

from __future__ import annotations

import argparse
import json
import os
import re

# Bandit: only fixed, read-only git commands.
import subprocess  # nosec B404
import sys

# Bandit: parses the project's own build files (pom.xml), not untrusted input.
import xml.etree.ElementTree as ET  # nosec B405
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

SCHEMA = "discovery/1"
SKIP_DIRS = {
    ".git", "node_modules", ".venv", "venv", "env", "__pycache__", "target", "build",
    "dist", ".gradle", ".idea", ".vscode", ".mypy_cache", ".pytest_cache", ".ruff_cache",
    "coverage", "reports", ".next", ".nuxt", "vendor", "bin", "obj",
}  # fmt: skip
LANGUAGES = {
    ".py": "Python", ".js": "JavaScript", ".mjs": "JavaScript", ".cjs": "JavaScript",
    ".jsx": "JavaScript", ".ts": "TypeScript", ".tsx": "TypeScript", ".java": "Java",
    ".kt": "Kotlin", ".go": "Go", ".rs": "Rust", ".rb": "Ruby", ".php": "PHP",
    ".cs": "C#", ".c": "C", ".h": "C", ".cpp": "C++", ".hpp": "C++", ".swift": "Swift",
    ".scala": "Scala", ".sql": "SQL", ".sh": "Shell", ".html": "HTML", ".css": "CSS",
    ".scss": "CSS", ".vue": "Vue", ".svelte": "Svelte", ".dart": "Dart",
}  # fmt: skip
MANIFESTS = {
    "package.json", "requirements.txt", "requirements-dev.txt", "pyproject.toml",
    "setup.py", "Pipfile", "pom.xml", "build.gradle", "build.gradle.kts", "go.mod",
    "Cargo.toml", "Gemfile", "composer.json",
}  # fmt: skip
LOCKFILES = {
    "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "poetry.lock", "Pipfile.lock",
    "uv.lock", "Cargo.lock", "Gemfile.lock", "composer.lock", "go.sum",
}  # fmt: skip
FRAMEWORK_HINTS = {
    "react": "React", "next": "Next.js", "vue": "Vue", "@angular/core": "Angular",
    "svelte": "Svelte", "express": "Express", "fastify": "Fastify", "@nestjs/core": "NestJS",
    "fastapi": "FastAPI", "django": "Django", "flask": "Flask", "sqlalchemy": "SQLAlchemy",
    "spring-boot-starter-web": "Spring Boot", "spring-boot-starter": "Spring Boot",
    "quarkus-core": "Quarkus", "prisma": "Prisma", "@prisma/client": "Prisma",
    "typeorm": "TypeORM", "sequelize": "Sequelize", "alembic": "Alembic",
    "flyway-core": "Flyway", "liquibase-core": "Liquibase", "pytest": "pytest",
    "jest": "Jest", "vitest": "Vitest", "mocha": "Mocha", "playwright": "Playwright",
    "@playwright/test": "Playwright", "cypress": "Cypress", "junit-jupiter": "JUnit 5",
    "openai": "OpenAI SDK", "anthropic": "Anthropic SDK", "@anthropic-ai/sdk": "Anthropic SDK",
    "langchain": "LangChain",
}  # fmt: skip
TEST_PATTERNS = [
    re.compile(p)
    for p in (
        r"(^|/)test_[^/]+\.py$", r"(^|/)[^/]+_test\.py$", r"\.(test|spec)\.[cm]?[jt]sx?$",
        r"(^|/)src/test/.+\.(java|kt)$", r"(^|/)[^/]+_test\.go$", r"(^|/)spec/.+_spec\.rb$",
        r"(^|/)tests?/.+\.(py|js|ts|rb|php|cs)$",
    )
]  # fmt: skip
REQ_ID = re.compile(r"\b(?:BR|FR|NFR|SEC|AI|DEF)-\d{3,}\b")


def _req_id(root: Path) -> re.Pattern[str]:
    """Built-in ID prefixes plus the project's id_prefixes (2.3), if it declares any."""
    try:
        import requirements_model

        return requirements_model.project_id_regex(root)
    except Exception:  # noqa: BLE001 - discovery never fails on this
        return REQ_ID


EVIDENCE_TAG = re.compile(r"\[evidence:[a-z_]+\]|mark\.evidence\(")
DEBT = re.compile(r"\b(TODO|FIXME|HACK|XXX)\b")
LICENSE_HINTS = {
    "Apache License": "Apache-2.0", "MIT License": "MIT", "Permission is hereby granted": "MIT",
    "GNU GENERAL PUBLIC LICENSE": "GPL", "GNU LESSER GENERAL PUBLIC": "LGPL",
    "Mozilla Public License": "MPL-2.0", "BSD": "BSD",
}  # fmt: skip
SECURITY_FILES = {
    n.lower(): n
    for n in (
        "SECURITY.md",
        "CODEOWNERS",
        ".gitleaks.toml",
        "dependabot.yml",
        "renovate.json",
        ".pre-commit-config.yaml",
    )
}
CI_FILES = {
    ".gitlab-ci.yml",
    "Jenkinsfile",
    "azure-pipelines.yml",
    "bitbucket-pipelines.yml",
}
TEXT_LIMIT = 2_000_000  # bytes; larger files are counted but not read
LARGE_FILE = 1_000_000


class DiscoveryError(Exception):
    pass


def git(root: Path, *args: str) -> str | None:
    try:
        # Bandit: fixed read-only git argv, no shell.
        out = subprocess.run(  # nosec B603 B607
            ["git", "-C", str(root), *args], check=True, capture_output=True, text=True
        )
    except (OSError, subprocess.CalledProcessError):
        return None
    return out.stdout


def git_status(root: Path) -> str | None:
    return git(root, "status", "--porcelain", "--untracked-files=all")


def list_files(root: Path) -> list[Path]:
    """Tracked plus untracked-but-not-ignored files when git is available, else a walk."""
    listed = git(root, "ls-files", "--cached", "--others", "--exclude-standard", "-z")
    if listed is not None:
        rels = [p for p in listed.split("\0") if p]
        return sorted(root / p for p in rels if (root / p).is_file())
    found: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        found.extend(Path(dirpath) / f for f in filenames)
    return sorted(found)


def read_text(path: Path) -> str | None:
    try:
        if path.stat().st_size > TEXT_LIMIT:
            return None
        data = path.read_bytes()
    except OSError:
        return None
    if b"\0" in data[:4096]:
        return None  # binary
    return data.decode("utf-8", errors="replace")


# ---------------------------------------------------------------------- manifests
def deps_package_json(text: str) -> dict[str, Any]:
    data = json.loads(text)
    return {
        "dependencies": sorted(data.get("dependencies", {})),
        "dev_dependencies": sorted(data.get("devDependencies", {})),
        "scripts": sorted(data.get("scripts", {})),
        # A published library deliberately ships without a lockfile.
        "publishable_library": not data.get("private", False)
        and any(k in data for k in ("main", "exports", "files", "module")),
    }


def deps_requirements(text: str) -> dict[str, Any]:
    names = []
    for line in text.splitlines():
        line = line.split("#", 1)[0].strip()
        if line and not line.startswith(("-", "git+", "http")):
            names.append(re.split(r"[<>=!~\[; ]", line, maxsplit=1)[0].lower())
    return {"dependencies": sorted(set(names))}


def deps_pyproject(text: str) -> dict[str, Any]:
    import tomllib  # stdlib (3.11+); TOMLDecodeError is a ValueError

    data = tomllib.loads(text)
    project = data.get("project", {})
    deps = [
        re.split(r"[<>=!~\[; ]", d, maxsplit=1)[0].lower()
        for d in project.get("dependencies", [])
    ]
    optional = project.get("optional-dependencies", {})
    dev = sorted(
        {
            re.split(r"[<>=!~\[; ]", d, maxsplit=1)[0].lower()
            for v in optional.values()
            for d in v
        }
    )
    poetry = data.get("tool", {}).get("poetry", {}).get("dependencies", {})
    deps += [k.lower() for k in poetry if k.lower() != "python"]
    return {
        "dependencies": sorted(set(deps)),
        "dev_dependencies": dev,
        "tools": sorted(data.get("tool", {})),
    }


def deps_pom(text: str) -> dict[str, Any]:
    # Bandit: the project's own build file.
    root = ET.fromstring(text)  # nosec B314
    ns = {"m": root.tag.split("}")[0].strip("{")} if root.tag.startswith("{") else {}
    prefix = "m:" if ns else ""
    deps = []
    for dep in root.iterfind(f".//{prefix}dependencies/{prefix}dependency", ns):
        artifact = dep.find(f"{prefix}artifactId", ns)
        if artifact is not None and artifact.text:
            deps.append(artifact.text.strip())
    plugins = [
        a.text.strip()
        for a in root.iterfind(
            f".//{prefix}plugins/{prefix}plugin/{prefix}artifactId", ns
        )
        if a.text
    ]
    return {"dependencies": sorted(set(deps)), "plugins": sorted(set(plugins))}


def deps_go_mod(text: str) -> dict[str, Any]:
    reqs = re.findall(
        r"^\s*(?:require\s+)?([a-z0-9.\-]+\.[a-z]+/\S+)\s+v", text, re.MULTILINE
    )
    return {"dependencies": sorted(set(reqs))}


PARSERS = {
    "package.json": deps_package_json,
    "requirements.txt": deps_requirements,
    "requirements-dev.txt": deps_requirements,
    "pyproject.toml": deps_pyproject,
    "pom.xml": deps_pom,
    "go.mod": deps_go_mod,
}


# ---------------------------------------------------------------------- discovery
def classify_mode(
    code_files: int, code_lines: int, commits: int, tests: int
) -> dict[str, Any]:
    """Framework Section 0: A new, B existing, C partially built."""
    signals = {
        "code_files": code_files,
        "code_lines": code_lines,
        "commits": commits,
        "test_files": tests,
    }
    if code_files <= 5 and code_lines < 300:
        mode, why = "A", "little or no application code"
    elif tests == 0 or commits < 20 or code_lines < 2000:
        mode, why = "C", "partially built: few tests, short history or small codebase"
    else:
        mode, why = "B", "established codebase with tests and history"
    return {
        "mode": mode,
        "reason": why,
        "signals": signals,
        "confidence": "heuristic; confirm with the user",
    }


def discover(root: Path) -> dict[str, Any]:
    root = root.resolve()
    if not root.is_dir():
        raise DiscoveryError(f"{root} is not a directory")
    files = list_files(root)
    rel = {f: f.relative_to(root).as_posix() for f in files}

    languages: dict[str, dict[str, int]] = {}
    tests: list[str] = []
    req_ids: Counter[str] = Counter()
    evidence_tagged = 0
    debt: Counter[str] = Counter()
    debt_files: Counter[str] = Counter()
    large: list[dict[str, Any]] = []
    manifests: dict[str, Any] = {}
    lockfiles: list[str] = []
    ci: list[str] = []
    infra: dict[str, list[str]] = {
        "docker": [], "compose": [], "kubernetes": [], "terraform": [], "helm": [],
    }  # fmt: skip
    api_specs: list[str] = []
    migrations: set[str] = set()
    docs: dict[str, Any] = {
        "readme": None,
        "adr": [],
        "doc_files": 0,
        "changelog": None,
    }
    security: dict[str, Any] = {}
    license_info: dict[str, Any] = {}

    for f in files:
        r = rel[f]
        name = f.name
        size = f.stat().st_size
        if size > LARGE_FILE:
            large.append({"path": r, "bytes": size})
        lang = LANGUAGES.get(f.suffix.lower())
        text = read_text(f)
        if lang:
            entry = languages.setdefault(lang, {"files": 0, "lines": 0})
            entry["files"] += 1
            if text is not None:
                entry["lines"] += text.count("\n")
        if any(p.search(r) for p in TEST_PATTERNS):
            tests.append(r)
            if text:
                req_ids.update(_req_id(root).findall(text))
                if EVIDENCE_TAG.search(text):
                    evidence_tagged += 1
        if lang and text:
            found = DEBT.findall(text)
            if found:
                debt.update(found)
                debt_files[r] = len(found)
        if name in MANIFESTS:
            info: dict[str, Any] = {"path": r}
            if name in PARSERS and text is not None:
                try:
                    info.update(PARSERS[name](text))
                except (ValueError, ET.ParseError) as exc:
                    info["error"] = f"could not parse: {exc}"
            manifests.setdefault(name, []).append(info)
        if name in LOCKFILES:
            lockfiles.append(r)
        if r.startswith((".github/workflows/", ".circleci/")) or name in CI_FILES:
            ci.append(r)
        if (
            name == "Dockerfile"
            or name.endswith(".Dockerfile")
            or name.startswith("Dockerfile.")
        ):
            infra["docker"].append(r)
        if name in {
            "docker-compose.yml",
            "docker-compose.yaml",
            "compose.yml",
            "compose.yaml",
        }:
            infra["compose"].append(r)
        if f.suffix == ".tf":
            infra["terraform"].append(r)
        if name == "Chart.yaml":
            infra["helm"].append(r)
        if (
            f.suffix in {".yml", ".yaml"}
            and text
            and re.search(r"^apiVersion:", text, re.MULTILINE)
            and re.search(r"^kind:", text, re.MULTILINE)
        ):
            infra["kubernetes"].append(r)
        if re.search(r"(openapi|swagger)[^/]*\.(ya?ml|json)$", name, re.IGNORECASE) or (
            f.suffix in {".yml", ".yaml", ".json"}
            and text
            and re.match(r"\s*[\"']?openapi[\"']?\s*:", text)
        ):
            api_specs.append(r)
        mig = re.search(
            r"(^|/)(migrations|alembic/versions|db/migration|prisma/migrations)(/|$)", r
        )
        if mig:
            migrations.add(r[: mig.end(2)])
        low = name.lower()
        if low.startswith("readme") and "/" not in r:
            docs["readme"] = r
        if low.startswith(("changelog", "history", "changes")) and "/" not in r:
            docs["changelog"] = r
        if (
            re.search(r"(^|/)(adr|adrs|decisions)/|(^|/)adr-\d+", r, re.IGNORECASE)
            and f.suffix == ".md"
        ):
            docs["adr"].append(r)
        if r.startswith("docs/") and f.suffix in {".md", ".rst", ".adoc"}:
            docs["doc_files"] += 1
        canonical = SECURITY_FILES.get(low)
        if canonical:
            security[canonical] = r
        if low in {"license", "license.md", "license.txt", "copying"} and "/" not in r:
            license_info["file"] = r
            if text:
                license_info["detected"] = next(
                    (v for k, v in LICENSE_HINTS.items() if k in text), "unknown"
                )

    deps_all = set()
    for entries in manifests.values():
        for e in entries:
            deps_all.update(e.get("dependencies", []))
            deps_all.update(e.get("dev_dependencies", []))
    frameworks = sorted({v for k, v in FRAMEWORK_HINTS.items() if k in deps_all})

    history: dict[str, Any] = {"git": False}
    log = git(root, "log", "--format=%H%x09%aI%x09%ae")
    if log is not None:
        lines = [line.split("\t") for line in log.splitlines() if line]
        history = {
            "git": True,
            "commits": len(lines),
            "contributors": len({line[2] for line in lines if len(line) > 2}),
            "first_commit": lines[-1][1] if lines else None,
            "last_commit": lines[0][1] if lines else None,
            "head": lines[0][0] if lines else None,
            "branch": (git(root, "rev-parse", "--abbrev-ref", "HEAD") or "").strip()
            or None,
        }
        churn = git(root, "log", "--since=12 months ago", "--name-only", "--format=")
        if churn:
            counts = Counter(
                p for p in churn.splitlines() if p and (root / p).is_file()
            )
            history["hotspots_12m"] = [
                {"path": p, "changes": n} for p, n in counts.most_common(10)
            ]

    code_langs = {
        k: v for k, v in languages.items() if k not in {"HTML", "CSS", "SQL", "Shell"}
    }
    code_files = sum(v["files"] for v in code_langs.values())
    code_lines = sum(v["lines"] for v in code_langs.values())

    framework_files = {
        "manifest": (root / ".engineering-framework.json").is_file(),
        "claude_md": (root / "CLAUDE.md").is_file(),
        "requirements_yml": (root / "docs" / "requirements.yml").is_file(),
        "requirements_md": (root / "docs" / "requirements.md").is_file(),
        "claude_skills": sorted(
            p.name for p in (root / ".claude" / "skills").glob("*") if p.is_dir()
        )
        if (root / ".claude" / "skills").is_dir()
        else [],
    }

    return {
        "schema": SCHEMA,
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "root": root.name,
        "mode": classify_mode(
            code_files, code_lines, history.get("commits", 0), len(tests)
        ),
        "size": {
            "files": len(files),
            "code_files": code_files,
            "code_lines": code_lines,
        },
        "languages": dict(sorted(languages.items(), key=lambda kv: -kv[1]["lines"])),
        "manifests": manifests,
        "lockfiles": sorted(lockfiles),
        "frameworks": frameworks,
        "tests": {
            "files": len(tests),
            "sample": tests[:20],
            "requirement_ids": sorted(req_ids),
            "files_with_evidence_tags": evidence_tagged,
        },
        "ci": sorted(ci),
        "infrastructure": {k: sorted(v) for k, v in infra.items()},
        "api_specs": sorted(api_specs),
        "migrations": sorted(migrations),
        "docs": docs,
        "security_files": security,
        "license": license_info,
        "framework_adoption": framework_files,
        "history": history,
        "debt_markers": {
            "counts": dict(debt),
            "top_files": [
                {"path": p, "markers": n} for p, n in debt_files.most_common(10)
            ],
        },
        "large_files": sorted(large, key=lambda x: -x["bytes"])[:20],
    }


# ---------------------------------------------------------------------- rendering
def render_md(d: dict[str, Any]) -> str:
    m = d["mode"]
    h = d["history"]
    lines = [
        f"# Project discovery: {d['root']}",
        "",
        (
            f"Read-only inventory generated {d['generated_at']} by `scripts/discover.py`. "
            "Facts only; the assessment is in the baseline."
        ),
        "",
        f"**Framework mode: {m['mode']}** ({m['reason']}; {m['confidence']}).",
        "",
        "## Size and languages",
        "",
        f"{d['size']['files']} files, {d['size']['code_files']} code files, {d['size']['code_lines']} lines of code.",
        "",
        "| Language | Files | Lines |",
        "|---|---|---|",
    ]
    lines += [
        f"| {k} | {v['files']} | {v['lines']} |" for k, v in d["languages"].items()
    ] or ["| – | – | – |"]
    lines += ["", "## Stack", ""]
    lines.append(
        f"- Frameworks and libraries: {', '.join(d['frameworks']) or 'none recognised'}"
    )
    for entries in d["manifests"].values():
        for e in entries:
            n = len(e.get("dependencies", [])) + len(e.get("dev_dependencies", []))
            lines.append(
                f"- `{e['path']}`: {n} dependencies"
                + (f" ({e['error']})" if "error" in e else "")
            )
    lines.append(
        f"- Lockfiles: {', '.join(f'`{x}`' for x in d['lockfiles']) or 'none'}"
    )
    t = d["tests"]
    lines += [
        "",
        "## Tests",
        "",
        f"- Test files: {t['files']}",
        f"- Requirement IDs referenced in tests: {len(t['requirement_ids'])}"
        + (
            f" ({', '.join(t['requirement_ids'][:15])}{' …' if len(t['requirement_ids']) > 15 else ''})"
            if t["requirement_ids"]
            else ""
        ),
        f"- Test files declaring evidence types: {t['files_with_evidence_tags']}",
        "",
        "## Delivery and operations",
        "",
        f"- CI: {', '.join(f'`{x}`' for x in d['ci']) or 'none found'}",
    ]
    for k, v in d["infrastructure"].items():
        if v:
            lines.append(f"- {k.capitalize()}: {len(v)} file(s)")
    lines.append(
        f"- API specifications: {', '.join(f'`{x}`' for x in d['api_specs']) or 'none found'}"
    )
    lines.append(
        f"- Database migrations: {', '.join(f'`{x}`' for x in d['migrations']) or 'none found'}"
    )
    lines += [
        "",
        "## Documentation, security and licence",
        "",
        f"- README: {d['docs']['readme'] or 'missing'}; CHANGELOG: {d['docs']['changelog'] or 'missing'}",
        f"- Files under docs/: {d['docs']['doc_files']}; ADRs: {len(d['docs']['adr'])}",
        f"- Security files: {', '.join(d['security_files']) or 'none'}",
        f"- Licence: {d['license'].get('detected', 'none found') if d['license'] else 'none found'}",
        "",
        "## Framework adoption",
        "",
    ]
    fa = d["framework_adoption"]
    lines.append(
        f"- Connected: {'yes' if fa['manifest'] else 'no'}; CLAUDE.md: {'yes' if fa['claude_md'] else 'no'}; "
        f"requirements: {'requirements.yml' if fa['requirements_yml'] else 'requirements.md (legacy)' if fa['requirements_md'] else 'none'}; "
        f"skills: {', '.join(fa['claude_skills']) or 'none'}"
    )
    lines += ["", "## History", ""]
    if h.get("git"):
        lines.append(
            f"- {h['commits']} commits by {h['contributors']} contributors, {h['first_commit']} to {h['last_commit']}"
        )
        if h.get("hotspots_12m"):
            lines += [
                "",
                "Most-changed files, last 12 months:",
                "",
                "| File | Changes |",
                "|---|---|",
            ]
            lines += [f"| `{x['path']}` | {x['changes']} |" for x in h["hotspots_12m"]]
    else:
        lines.append("- Not a git repository.")
    dm = d["debt_markers"]
    lines += ["", "## Debt markers", ""]
    lines.append(
        f"- {', '.join(f'{k}: {v}' for k, v in dm['counts'].items()) or 'none'}"
    )
    if d["large_files"]:
        lines.append(f"- Files over 1 MB: {len(d['large_files'])}")
    return "\n".join(lines) + "\n"


def inside(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
    except ValueError:
        return False
    return True


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    ap.add_argument("root", nargs="?", type=Path, default=Path("."))
    ap.add_argument("--out-json", type=Path, required=True)
    ap.add_argument("--out-md", type=Path)
    ap.add_argument(
        "--allow-output-inside",
        action="store_true",
        help="allow writing the outputs inside ROOT (only after the baseline is approved)",
    )
    args = ap.parse_args(argv)
    root = args.root
    for out in filter(None, (args.out_json, args.out_md)):
        if inside(out, root) and not args.allow_output_inside:
            print(
                f"ERROR: {out} is inside {root}; discovery is read-only by default.",
                file=sys.stderr,
            )
            return 2
    before = git_status(root)
    try:
        data = discover(root)
    except DiscoveryError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    after = git_status(root)
    if before != after:
        print(
            "ERROR: the project changed during discovery; results discarded.",
            file=sys.stderr,
        )
        return 3
    args.out_json.parent.mkdir(parents=True, exist_ok=True)
    args.out_json.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    if args.out_md:
        args.out_md.parent.mkdir(parents=True, exist_ok=True)
        args.out_md.write_text(render_md(data), encoding="utf-8")
    print(f"Discovery of {data['root']}: mode {data['mode']['mode']}, {data['size']['code_lines']} lines of code, "
          f"{data['tests']['files']} test files.")  # fmt: skip
    return 0


if __name__ == "__main__":
    sys.exit(main())
