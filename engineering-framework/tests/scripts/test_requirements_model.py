# SPDX-License-Identifier: Apache-2.0
"""Tests for requirements_model (v1.5 spec: AC-1, AC-2, AC-4 inputs, YAML validation)."""

from __future__ import annotations

import datetime as dt
import json
import textwrap
from pathlib import Path

import pytest
import requirements_model as rm

ROOT = Path(__file__).resolve().parents[2]


def write(tmp_path: Path, body: str, name: str = "requirements.yml") -> Path:
    path = tmp_path / name
    path.write_text(textwrap.dedent(body), encoding="utf-8")
    return path


def errors_of(tmp_path: Path, body: str) -> list[str]:
    with pytest.raises(rm.RequirementsError) as exc:
        rm.load(write(tmp_path, body))
    return exc.value.errors


def test_example_file_is_valid() -> None:
    result = rm.load(ROOT / "docs" / "requirements.example.yml")
    assert not result.legacy
    sec = result.requirements["SEC-001"]
    assert sec.category == "security"
    assert sec.risk == "critical"
    assert sec.contract.required == ("integration_test",)
    assert sec.contract.any_of == (("security_test", "e2e_test"),)
    assert sec.contract.supporting == ("sast", "dependency_scan")


def test_category_default_applies_when_verification_missing(tmp_path: Path) -> None:
    result = rm.load(
        write(
            tmp_path,
            """
            schema_version: 1
            requirements:
              - {id: FR-001, title: Login form, risk: low}
              - {id: BR-001, title: Quote approval, risk: high}
            """,
        )
    )
    fr = result.requirements["FR-001"].contract
    assert fr.from_default and fr.any_of == (("unit_test", "integration_test"),)
    assert result.requirements["BR-001"].contract.any_of == (
        ("acceptance_test", "e2e_test"),
    )


@pytest.mark.parametrize(
    ("body", "expected"),
    [
        (
            """
            schema_version: 1
            requirements:
              - {id: FR-001, title: A, risk: low}
              - {id: FR-001, title: B, risk: low}
            """,
            "duplicate requirement id",
        ),
        (
            """
            schema_version: 1
            requirements:
              - id: FR-001
                title: A
                title: B
                risk: low
            """,
            "duplicate key",
        ),
        (
            """
            schema_version: 1
            requirements:
              - {id: FR-001, title: A}
            """,
            "risk is required",
        ),
        (
            """
            schema_version: 1
            requirements:
              - {id: FR-001, title: A, risk: severe}
            """,
            "risk is required",
        ),
        (
            """
            schema_version: 1
            requirements:
              - {id: SEC-001, title: A, risk: high, category: functional}
            """,
            "does not match prefix",
        ),
        (
            """
            schema_version: 1
            requirements:
              - {id: XYZ-001, title: A, risk: low}
            """,
            "id must look like",
        ),
        (
            """
            schema_version: 1
            requirements:
              - id: SEC-001
                title: A
                risk: high
                verification: {required: [pentest]}
            """,
            "unknown evidence type 'pentest'",
        ),
        (
            """
            schema_version: 1
            requirements:
              - id: SEC-001
                title: A
                risk: high
                verification: {required: [sast], supporting: [sast]}
            """,
            "both mandatory and supporting",
        ),
        (
            """
            schema_version: 1
            requirements:
              - id: SEC-001
                title: A
                risk: high
                verification: {required: [unit_test], any_of: [[unit_test, e2e_test]]}
            """,
            "in required and in an any_of group",
        ),
        (
            """
            schema_version: 1
            requirements:
              - id: SEC-001
                title: A
                risk: high
                verification: {any_of: [[]]}
            """,
            "empty group",
        ),
        (
            """
            schema_version: 1
            requirements:
              - id: FR-001
                title: A
                risk: high
                verification: {required: [document]}
            """,
            "can never verify",
        ),
        (
            """
            schema_version: 1
            requirements:
              - {id: NFR-001, title: Fast, risk: medium}
            """,
            "has no default evidence",
        ),
        (
            """
            schema_version: 1
            requirements:
              - {id: FR-001, title: A, risk: low, owner: me}
            """,
            "unknown key 'owner'",
        ),
        (
            """
            schema_version: 2
            requirements:
              - {id: FR-001, title: A, risk: low}
            """,
            "schema_version must be 1",
        ),
        (
            """
            schema_version: 1
            requirements:
              - id: SEC-001
                title: A
                risk: high
                enforcement:
                  waiver: {justification: pending, owner: rahul, expires: 2027-01-31}
            """,
            "missing 'approved_by'",
        ),
        (
            """
            schema_version: 1
            requirements:
              - id: SEC-001
                title: A
                risk: high
                enforcement:
                  waiver:
                    justification: pending
                    owner: rahul
                    approved_by: not a login
                    expires: 2027-01-31
                    review_by: 2027-01-15
            """,
            "must be a GitHub login",
        ),
        (
            """
            schema_version: 1
            requirements:
              - id: SEC-001
                title: A
                risk: high
                enforcement:
                  waiver:
                    justification: pending
                    owner: rahul
                    approved_by: reviewer1
                    expires: 2027-01-31
                    review_by: 2027-03-01
            """,
            "review_by is after expires",
        ),
    ],
)
def test_invalid_files_are_rejected(tmp_path: Path, body: str, expected: str) -> None:
    errs = errors_of(tmp_path, body)
    assert any(expected in e for e in errs), errs


def test_all_errors_are_reported_together(tmp_path: Path) -> None:
    errs = errors_of(
        tmp_path,
        """
        schema_version: 1
        requirements:
          - {id: FR-001, title: A}
          - {id: FR-002, title: B, risk: nope}
        """,
    )
    assert len(errs) == 2


def test_valid_waiver_is_parsed(tmp_path: Path) -> None:
    result = rm.load(
        write(
            tmp_path,
            """
            schema_version: 1
            requirements:
              - id: SEC-001
                title: Authentication
                risk: high
                enforcement:
                  waiver:
                    justification: Integration tests land in sprint 4
                    owner: rahul
                    approved_by: reviewer-1
                    expires: 2027-01-31
                    review_by: 2027-01-15
            """,
        )
    )
    waiver = result.requirements["SEC-001"].waiver
    assert waiver is not None
    assert not waiver.expired(dt.date(2027, 1, 31))
    assert waiver.expired(dt.date(2027, 2, 1))


def test_legacy_markdown_is_accepted_with_warning(tmp_path: Path) -> None:
    md = write(
        tmp_path,
        """
        | ID | Requirement | Verification |
        |---|---|---|
        | FR-001 | Subtotal | Automated test |
        | SEC-001 | No vulnerable dependencies | CI security gate |
        """,
        name="requirements.md",
    )
    result = rm.load(md)
    assert result.legacy
    assert result.requirements["SEC-001"].risk is None
    assert result.requirements["SEC-001"].category == "security"
    assert any("deprecated" in w for w in result.warnings)


def test_sample_projects_markdown_still_loads() -> None:
    for stack in ("python-service", "node-service", "java-service"):
        path = ROOT / "examples" / stack / "docs" / "requirements.md"
        if path.is_file():
            assert rm.load(path).legacy


def test_json_schema_matches_model_constants() -> None:
    schema = json.loads(
        (ROOT / "schemas" / "requirements.schema.json").read_text(encoding="utf-8")
    )
    item = schema["properties"]["requirements"]["items"]
    assert set(item["properties"]) == rm.REQ_KEYS
    assert item["properties"]["risk"]["enum"] == list(rm.RISKS)
    types = item["properties"]["verification"]["properties"]["required"]["items"][
        "enum"
    ]
    assert set(types) == rm.EVIDENCE_TYPES


def test_cli_exit_codes(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    assert rm.main([str(ROOT / "docs" / "requirements.example.yml")]) == 0
    bad = write(tmp_path, "schema_version: 1\nrequirements: []\n")
    assert rm.main([str(bad)]) == 1
    assert "non-empty list" in capsys.readouterr().err


@pytest.mark.parametrize(
    "verification",
    [
        "",  # omitted
        "verification: {}",
        "verification: {required: [], any_of: []}",
        "verification: {supporting: [sast, dependency_scan]}",
    ],
)
def test_default_contract_is_never_weakened(tmp_path: Path, verification: str) -> None:
    body = "schema_version: 1\nrequirements:\n  - id: SEC-001\n    title: Auth\n    risk: high\n"
    if verification:
        body += f"    {verification}\n"
    contract = rm.load(write(tmp_path, body)).requirements["SEC-001"].contract
    assert contract.from_default
    assert contract.required == ()
    assert contract.any_of == (("integration_test", "security_test"),)
    # scanners stay supporting; they never join the mandatory contract
    assert not set(contract.supporting) & {"integration_test", "security_test"}


def test_unhashable_yaml_key_is_a_validation_error(tmp_path: Path) -> None:
    errs = errors_of(
        tmp_path,
        """
        schema_version: 1
        requirements:
          - {? [a, b] : 1, id: FR-001, title: A, risk: low}
        """,
    )
    assert any("mapping keys must be plain values" in e for e in errs), errs


def test_duplicate_entry_is_still_validated(tmp_path: Path) -> None:
    errs = errors_of(
        tmp_path,
        """
        schema_version: 1
        requirements:
          - {id: FR-001, title: A, risk: low}
          - {id: FR-001, title: B}
        """,
    )
    assert any("duplicate requirement id" in e for e in errs)
    assert any("risk is required" in e for e in errs)


@pytest.mark.parametrize("field", ["title", "profile"])
def test_blank_strings_are_rejected(tmp_path: Path, field: str) -> None:
    extra = "    profile: '  '\n" if field == "profile" else ""
    title = "'  '" if field == "title" else "A"
    body = (
        "schema_version: 1\nrequirements:\n"
        f"  - id: FR-001\n    title: {title}\n    risk: low\n{extra}"
    )
    errs = errors_of(tmp_path, body)
    assert any(field in e for e in errs), errs


def test_blank_waiver_owner_is_rejected(tmp_path: Path) -> None:
    errs = errors_of(
        tmp_path,
        """
        schema_version: 1
        requirements:
          - id: SEC-001
            title: A
            risk: high
            enforcement:
              waiver:
                justification: pending
                owner: "   "
                approved_by: reviewer1
                expires: 2027-01-31
                review_by: 2027-01-15
        """,
    )
    assert any("owner: must be non-empty text" in e for e in errs), errs


def test_legacy_markdown_duplicate_warns_last_row_wins(tmp_path: Path) -> None:
    md = write(
        tmp_path,
        "| FR-001 | First |\n| FR-001 | Second |\n",
        name="requirements.md",
    )
    result = rm.load(md)
    assert result.requirements["FR-001"].title == "Second"
    assert any("listed twice" in w for w in result.warnings)
