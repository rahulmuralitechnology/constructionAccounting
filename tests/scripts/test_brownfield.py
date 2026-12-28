# SPDX-License-Identifier: Apache-2.0
"""Brownfield tools (v1.6): discover.py, baseline.py, impact.py."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

import baseline
import discover
import impact
import pytest


def git(repo: Path, *args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=repo, check=True, capture_output=True, text=True
    ).stdout.strip()


def write(root: Path, files: dict[str, str]) -> None:
    for rel, text in files.items():
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")


def commit(repo: Path, msg: str = "c") -> None:
    git(repo, "add", "-A")
    git(repo, "commit", "-qm", msg)


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    r = tmp_path / "app"
    r.mkdir()
    git(r, "init", "-q", "-b", "main")
    git(r, "config", "user.email", "t@example.invalid")
    git(r, "config", "user.name", "t")
    write(
        r,
        {
            "README.md": "# App\n",
            "pyproject.toml": '[project]\nname = "app"\ndependencies = ["fastapi>=0.1", "sqlalchemy"]\n',
            "src/app/__init__.py": "",
            "src/app/auth.py": "def login(u):\n    return u  # TODO harden\n",
            "src/app/billing.py": "from app.auth import login\n\ndef charge(u):\n    return login(u)\n",
            "src/app/util.py": "def slug(s):\n    return s.lower()\n",
            "tests/test_billing.py": "from app.billing import charge\n\n\ndef test_charge():  # [FR-002]\n    assert charge('a')\n",
            "tests/test_util.py": "from app.util import slug\n\n\ndef test_slug():  # [FR-001]\n    assert slug('A') == 'a'\n",
            "migrations/001_init.sql": "create table t (id int);\n",
        },
    )
    commit(r, "init")
    return r


# ------------------------------------------------------------------------ discover
def run_discover(root: Path, out: Path) -> dict[str, Any]:
    assert (
        discover.main(
            [
                str(root),
                "--out-json",
                str(out / "d.json"),
                "--out-md",
                str(out / "d.md"),
            ]
        )
        == 0
    )
    return json.loads((out / "d.json").read_text())


def test_discovery_inventories_without_changing_anything(
    repo: Path, tmp_path: Path
) -> None:
    before = git(repo, "status", "--porcelain", "--untracked-files=all")
    d = run_discover(repo, tmp_path / "out")
    assert git(repo, "status", "--porcelain", "--untracked-files=all") == before
    assert d["languages"]["Python"]["files"] == 6
    assert set(d["frameworks"]) == {"FastAPI", "SQLAlchemy"}
    assert d["tests"]["files"] == 2
    assert d["tests"]["requirement_ids"] == ["FR-001", "FR-002"]
    assert d["migrations"] == ["migrations"]
    assert d["debt_markers"]["counts"] == {"TODO": 1}
    assert d["history"]["commits"] == 1
    assert d["mode"]["mode"] == "C"  # small, short history
    assert "contributors" in d["history"] and "@" not in json.dumps(d["history"])


def test_discovery_refuses_to_write_inside_the_project(repo: Path) -> None:
    assert discover.main([str(repo), "--out-json", str(repo / "discovery.json")]) == 2
    assert not (repo / "discovery.json").exists()


def test_discovery_works_without_git(tmp_path: Path) -> None:
    write(
        tmp_path / "plain",
        {
            "main.go": "package main\n",
            "go.mod": "module x\nrequire github.com/a/b v1.0.0\n",
        },
    )
    d = run_discover(tmp_path / "plain", tmp_path / "out")
    assert d["history"] == {"git": False}
    assert d["manifests"]["go.mod"][0]["dependencies"] == ["github.com/a/b"]


def test_publishable_npm_library_is_recognised(tmp_path: Path) -> None:
    write(
        tmp_path / "lib",
        {
            "package.json": json.dumps({"name": "x", "files": ["index.js"]}),
            "index.js": "",
        },
    )
    d = run_discover(tmp_path / "lib", tmp_path / "out")
    assert d["manifests"]["package.json"][0]["publishable_library"] is True


# ------------------------------------------------------------------------ baseline
def run_baseline(
    tmp_path: Path, d_path: Path, trace: dict[str, Any] | None = None
) -> dict[str, Any]:
    args = ["--discovery", str(d_path), "--out-dir", str(tmp_path / "bl")]
    if trace is not None:
        (tmp_path / "t.json").write_text(json.dumps(trace))
        args += ["--traceability", str(tmp_path / "t.json")]
    assert baseline.main(args) == 0
    return json.loads((tmp_path / "bl" / "findings.json").read_text())


def ids(result: dict[str, Any]) -> set[str]:
    return {f["id"] for f in result["findings"]}


def test_baseline_findings_from_facts(repo: Path, tmp_path: Path) -> None:
    run_discover(repo, tmp_path / "out")
    result = run_baseline(tmp_path, tmp_path / "out" / "d.json")
    assert result["status"] == "draft"
    assert {"BL-CI-001", "BL-REQ-001", "BL-DATA-001", "BL-FW-001", "BL-API-001"} <= ids(
        result
    )
    assert "BL-TEST-001" not in ids(result)
    ratings = {r["area"]: r["rating"] for r in result["ratings"]}
    assert ratings["Tests"] == baseline.UNVERIFIED  # no gate run: never claim more
    assert ratings["CI gates"] == baseline.MISSING
    md = (tmp_path / "bl" / "baseline.md").read_text()
    assert "**Status: DRAFT.**" in md
    priorities = [f["priority"] for f in result["findings"]]
    assert priorities == sorted(priorities)


def test_baseline_uses_gate_results_when_given(repo: Path, tmp_path: Path) -> None:
    write(repo, {"docs/requirements.yml": "schema_version: 1\n"})
    commit(repo)
    run_discover(repo, tmp_path / "out")
    trace = {"summary": {"FAILED": 1, "VERIFIED": 3, "PARTIAL": 2, "NO EVIDENCE": 0}}
    result = run_baseline(tmp_path, tmp_path / "out" / "d.json", trace)
    assert {"BL-TRACE-001", "BL-TRACE-002"} <= ids(result)
    assert "BL-REQ-001" not in ids(result)


def test_baseline_legacy_requirements_point_to_migration(
    repo: Path, tmp_path: Path
) -> None:
    write(repo, {"docs/requirements.md": "| FR-001 | x |\n"})
    commit(repo)
    run_discover(repo, tmp_path / "out")
    assert "BL-REQ-002" in ids(run_baseline(tmp_path, tmp_path / "out" / "d.json"))


def test_baseline_rejects_unknown_input(tmp_path: Path) -> None:
    (tmp_path / "x.json").write_text("{}")
    assert (
        baseline.main(
            ["--discovery", str(tmp_path / "x.json"), "--out-dir", str(tmp_path / "o")]
        )
        == 1
    )


# -------------------------------------------------------------------------- impact
def change(repo: Path, files: dict[str, str]) -> str:
    base = git(repo, "rev-parse", "HEAD")
    write(repo, files)
    commit(repo, "change")
    return base


def test_impact_follows_imports_to_tests_and_requirements(repo: Path) -> None:
    base = change(
        repo, {"src/app/util.py": "def slug(s):\n    return s.strip().lower()\n"}
    )
    r = impact.analyse(repo, base, "HEAD", emergency=False)
    assert r["affected_tests"] == ["tests/test_util.py"]
    assert [q["id"] for q in r["requirements"]] == ["FR-001"]
    assert r["change_class"] == "C2"


def test_impact_transitive_dependents(repo: Path) -> None:
    base = change(repo, {"src/app/auth.py": "def login(u):\n    return u or None\n"})
    r = impact.analyse(repo, base, "HEAD", emergency=False)
    assert "src/app/billing.py" in r["dependents"]
    assert "tests/test_billing.py" in r["affected_tests"]
    assert r["change_class"] == "C4"  # auth path
    assert any("auth" in x["reason"] for x in r["reasons"])


def test_impact_requirement_risk_raises_class(repo: Path) -> None:
    write(repo, {"docs/requirements.yml": (
        "schema_version: 1\nrequirements:\n  - {id: FR-001, title: Slugs, risk: high}\n"
        "  - {id: FR-002, title: Charge, risk: low}\n")})  # fmt: skip
    commit(repo)
    base = change(repo, {"src/app/util.py": "def slug(s):\n    return s.casefold()\n"})
    r = impact.analyse(repo, base, "HEAD", emergency=False)
    assert r["requirements"] == [{"id": "FR-001", "risk": "high"}]
    assert r["change_class"] == "C3"


@pytest.mark.parametrize(
    ("files", "expected"),
    [
        ({"docs/auth-guide.md": "how to log in\n"}, "C1"),
        ({"migrations/002_add.sql": "alter table t add c int;\n"}, "C3"),
        ({".github/workflows/ci.yml": "on: push\n"}, "C4"),
        (
            {
                "pyproject.toml": '[project]\nname = "app"\ndependencies = ["fastapi>=1"]\n'
            },
            "C3",
        ),
    ],
)
def test_impact_classes(repo: Path, files: dict[str, str], expected: str) -> None:
    base = change(repo, files)
    assert (
        impact.analyse(repo, base, "HEAD", emergency=False)["change_class"] == expected
    )


def test_impact_emergency_is_c5_with_c5_checks(repo: Path) -> None:
    base = change(repo, {"README.md": "# App\nhotfix note\n"})
    r = impact.analyse(repo, base, "HEAD", emergency=True)
    assert r["change_class"] == "C5"
    review = next(c for c in r["required_checks"] if c["check"] == "Human code review")
    assert review["required"] == "retrospective allowed"


def test_impact_untested_source_change_is_flagged(repo: Path) -> None:
    base = change(repo, {"src/app/report.py": "def report():\n    return 1\n"})
    r = impact.analyse(repo, base, "HEAD", emergency=False)
    assert r["change_class"] == "C3"
    assert any("no affected tests" in x["reason"] for x in r["reasons"])


def test_impact_js_relative_imports(tmp_path: Path) -> None:
    r = tmp_path / "js"
    r.mkdir()
    git(r, "init", "-q")
    git(r, "config", "user.email", "t@example.invalid")
    git(r, "config", "user.name", "t")
    write(r, {
        "src/slug.js": "export const slug = (s) => s;\n",
        "src/index.js": "import { slug } from './slug.js';\nexport { slug };\n",
        "test/slug.test.js": "import { slug } from '../src/index.js';\ntest('[FR-001] slug', () => {});\n",
    })  # fmt: skip
    commit(r)
    base = change(r, {"src/slug.js": "export const slug = (s) => s.trim();\n"})
    out = impact.analyse(r, base, "HEAD", emergency=False)
    assert out["dependents"] == ["src/index.js", "test/slug.test.js"]
    assert out["affected_tests"] == ["test/slug.test.js"]


def test_impact_java_imports_and_same_package(tmp_path: Path) -> None:
    r = tmp_path / "java"
    r.mkdir()
    git(r, "init", "-q")
    git(r, "config", "user.email", "t@example.invalid")
    git(r, "config", "user.name", "t")
    write(r, {
        "src/main/java/com/x/Greeter.java": "package com.x;\npublic class Greeter {}\n",
        "src/main/java/com/x/Api.java": "package com.x;\nclass Api { Greeter g; }\n",
        "src/test/java/com/y/ApiTest.java": "package com.y;\nimport com.x.Greeter;\nclass ApiTest {}\n",
    })  # fmt: skip
    commit(r)
    base = change(
        r,
        {
            "src/main/java/com/x/Greeter.java": "package com.x;\npublic class Greeter { }\n"
        },
    )
    out = impact.analyse(r, base, "HEAD", emergency=False)
    assert "src/main/java/com/x/Api.java" in out["dependents"]
    assert out["affected_tests"] == ["src/test/java/com/y/ApiTest.java"]
