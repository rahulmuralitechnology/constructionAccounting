# SPDX-License-Identifier: Apache-2.0
"""Standards registry and engineering profiles (v1.7)."""

from __future__ import annotations

import json
import shutil
import textwrap
from pathlib import Path

import pytest
import requirements_model as rm
import traceability as t

import standards

ROOT = Path(__file__).resolve().parents[2]


def test_real_registry_register_and_profiles_agree() -> None:
    assert standards.validate() == []


@pytest.fixture
def copy(tmp_path: Path) -> Path:
    shutil.copy(ROOT / "standards" / "registry.yml", tmp_path / "registry.yml")
    shutil.copytree(ROOT / "profiles", tmp_path / "profiles")
    return tmp_path


def errors_after(
    copy: Path, old: str, new: str, file: str = "registry.yml"
) -> list[str]:
    path = copy / file
    text = path.read_text()
    assert old in text
    path.write_text(text.replace(old, new, 1))
    return standards.validate(
        copy / "registry.yml", ROOT / "STANDARDS_REGISTER.md", copy / "profiles"
    )


@pytest.mark.parametrize(
    ("old", "new", "expected"),
    [
        ('edition: "1.7"', 'edition: "1.8"', "not found in the register row"),
        ("register_name: SLSA\n", "register_name: SLSA Framework\n", "no row named"),
        (
            "implemented_by: scripts/requirements_model.py",
            "implemented_by: scripts/nope.py",
            "does not exist",
        ),
        (
            "evidence_type: sast, automated: true}",
            "evidence_type: pentest, automated: true}",
            "unknown evidence_type",
        ),
        (
            "status: reference-only\n    scope: Web accessibility",
            "status: implemented\n    scope: Web accessibility",
            "'implemented' needs automated controls only",
        ),
        (
            "    controls: []\n  - id: iso-12207",
            "    controls:\n      - {id: X, description: y, implemented_by: README.md, automated: false}\n  - id: iso-12207",
            "'reference-only' may not claim controls",
        ),
    ],
)
def test_registry_claims_are_checked(
    copy: Path, old: str, new: str, expected: str
) -> None:
    errs = errors_after(copy, old, new)
    assert any(expected in e for e in errs), errs


def test_profile_cannot_relax_high_and_critical(copy: Path) -> None:
    errs = errors_after(
        copy,
        "partial_blocking_risks: [high, critical]",
        "partial_blocking_risks: [critical]",
        "profiles/standard.yml",
    )
    assert any("must be risks and include high and critical" in e for e in errs)


def test_profile_names_only_registry_standards(copy: Path) -> None:
    errs = errors_after(
        copy,
        "standards: [iso-29148,",
        "standards: [iso-9999, iso-29148,",
        "profiles/standard.yml",
    )
    assert any("unknown standard 'iso-9999'" in e for e in errs)


def write_reqs(tmp_path: Path, body: str) -> Path:
    p = tmp_path / "requirements.yml"
    p.write_text(textwrap.dedent(body))
    return p


def test_unknown_profile_is_rejected(tmp_path: Path) -> None:
    p = write_reqs(
        tmp_path,
        """
        schema_version: 1
        profile: banking
        requirements:
          - {id: FR-001, title: A, risk: low}
        """,
    )
    with pytest.raises(rm.RequirementsError, match="unknown profile 'banking'"):
        rm.load(p)


def test_profile_minimum_risk_is_enforced(tmp_path: Path) -> None:
    p = write_reqs(
        tmp_path,
        """
        schema_version: 1
        profile: production-saas
        requirements:
          - {id: SEC-001, title: Auth, risk: medium}
        """,
    )
    with pytest.raises(
        rm.RequirementsError, match="below the production-saas profile minimum"
    ):
        rm.load(p)


@pytest.mark.parametrize(
    ("profile", "gate", "code"),
    [("standard", "warn", 0), ("enterprise-regulated", "fail", 1)],
)
def test_profile_decides_whether_medium_partial_blocks(
    tmp_path: Path, profile: str, gate: str, code: int
) -> None:
    p = write_reqs(
        tmp_path,
        f"""
        schema_version: 1
        profile: {profile}
        requirements:
          - id: FR-001
            title: Export
            risk: medium
            verification: {{required: [unit_test, e2e_test]}}
        """,
    )
    junit = tmp_path / "junit.xml"
    junit.write_text(
        '<testsuites><testsuite><testcase name="[FR-001] [evidence:unit_test] a"/></testsuite></testsuites>'
    )
    rc = t.main(["--requirements", str(p), "--junit", str(junit), "--out-md", str(tmp_path / "o.md"),
                 "--out-json", str(tmp_path / "o.json"), "--strict"])  # fmt: skip
    data = json.loads((tmp_path / "o.json").read_text())
    assert data["profile"] == profile
    assert (
        data["requirements"][0]["outcome"],
        data["requirements"][0]["gate"],
        rc,
    ) == (t.PARTIAL, gate, code)


def test_coverage_report_never_claims_conformance() -> None:
    md = standards.coverage("ai-llm")
    assert "It is not conformance or certification" in md
    assert "| ISO/IEC 42001 | 2023 | reference-only |" in md


def test_schema_lists_every_profile() -> None:
    schema = json.loads((ROOT / "schemas" / "requirements.schema.json").read_text())
    assert set(schema["properties"]["profile"]["enum"]) == {
        p.stem for p in (ROOT / "profiles").glob("*.yml")
    }
