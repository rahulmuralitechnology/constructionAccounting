# SPDX-License-Identifier: Apache-2.0
"""v1.5 typed-evidence rules in scripts/traceability.py.

Each test names the acceptance criterion (AC) of docs/specs/v1.5-technical-specification.md
that it proves.
"""

from __future__ import annotations

import json
import textwrap
from pathlib import Path
from typing import Any

import pytest
import traceability as t

TODAY = "2027-01-10"

SARIF_CLEAN = (
    '{"version": "2.1.0", "runs": [{"tool": {"driver": {"name": "x"}}, "results": []}]}'
)
SARIF_FINDING = (
    '{"version": "2.1.0", "runs": [{"tool": {"driver": {"name": "x"}},'
    ' "results": [{"ruleId": "r1", "level": "error"}]}]}'
)
PIP_CLEAN = '{"dependencies": [{"name": "a", "vulns": []}]}'
PIP_VULN = '{"dependencies": [{"name": "a", "vulns": [{"id": "CVE-1"}]}]}'


def write(p: Path, text: str) -> Path:
    p.write_text(textwrap.dedent(text), encoding="utf-8")
    return p


def case(req: str, etype: str | None = None, status: str = "pass", n: int = 0) -> str:
    props = f'<property name="requirements" value="{req}"/>'
    if etype is not None:
        props += f'<property name="evidence_type" value="{etype}"/>'
    body = {
        "pass": "",
        "fail": "<failure/>",
        "error": "<error/>",
        "skip": "<skipped/>",
    }[status]
    return (
        f'<testcase classname="t" name="test_{req}_{etype}_{status}_{n}">'
        f"<properties>{props}</properties>{body}</testcase>"
    )


def run(
    tmp: Path, reqs: str, cases: list[str], evidence: list[str] = (), *extra: str
) -> tuple[int, dict[str, Any]]:
    req_file = write(tmp / "requirements.yml", reqs)
    junit = write(
        tmp / "junit.xml",
        f"<testsuites><testsuite>{''.join(cases)}</testsuite></testsuites>",
    )
    args = [
        "--requirements", str(req_file),
        "--junit", str(junit),
        "--out-md", str(tmp / "out.md"),
        "--out-json", str(tmp / "out.json"),
        "--strict",
        "--today", TODAY,
    ]  # fmt: skip
    for e in evidence:
        args += ["--evidence", e]
    code = t.main(args + list(extra))
    return code, json.loads((tmp / "out.json").read_text())


def req(data: dict[str, Any], rid: str) -> dict[str, Any]:
    return next(r for r in data["requirements"] if r["id"] == rid)


AUTH = """
schema_version: 1
requirements:
  - id: SEC-001
    title: Authentication
    risk: critical
    verification:
      required: [integration_test]
      any_of: [[security_test, e2e_test]]
      supporting: [sast, dependency_scan]
"""


def scanners(tmp: Path, sast: str = SARIF_CLEAN, deps: str = PIP_CLEAN) -> list[str]:
    return [
        f"SEC-001=sarif@sast:{write(tmp / 's.sarif', sast)}",
        f"SEC-001=pip-audit:{write(tmp / 'p.json', deps)}",
    ]


# --- AC-5: scanners cannot verify authentication ----------------------------------------
def test_ac5_scanner_only_authentication_is_partial_and_fails(tmp_path: Path) -> None:
    code, data = run(tmp_path, AUTH, [], scanners(tmp_path))
    sec = req(data, "SEC-001")
    assert sec["outcome"] == t.PARTIAL
    assert sec["gate"] == "fail"
    assert sec["missing"] == ["integration_test", "security_test or e2e_test"]
    assert code == 1


def test_ac5_report_cannot_be_relabelled_as_a_test(tmp_path: Path) -> None:
    sarif = write(tmp_path / "s.sarif", SARIF_CLEAN)
    with pytest.raises(SystemExit, match="cannot have verification type"):
        run(tmp_path, AUTH, [], [f"SEC-001=sarif@integration_test:{sarif}"])


def test_full_contract_verifies(tmp_path: Path) -> None:
    cases = [case("SEC-001", "integration_test"), case("SEC-001", "security_test")]
    code, data = run(tmp_path, AUTH, cases, scanners(tmp_path))
    assert req(data, "SEC-001")["outcome"] == t.VERIFIED
    assert code == 0


# --- AC-3 / AC-4: PARTIAL and risk enforcement ------------------------------------------
@pytest.mark.parametrize(
    ("risk", "gate", "code"),
    [
        ("low", "warn", 0),
        ("medium", "warn", 0),
        ("high", "fail", 1),
        ("critical", "fail", 1),
    ],
)
def test_ac4_partial_by_risk(tmp_path: Path, risk: str, gate: str, code: int) -> None:
    reqs = f"""
    schema_version: 1
    requirements:
      - id: FR-001
        title: Report export
        risk: {risk}
        verification: {{required: [unit_test, e2e_test]}}
    """
    rc, data = run(tmp_path, reqs, [case("FR-001", "unit_test")])
    fr = req(data, "FR-001")
    assert fr["outcome"] == t.PARTIAL
    assert fr["missing"] == ["e2e_test"]
    assert (fr["gate"], rc) == (gate, code)


def test_ac3_partial_is_never_reported_as_verified(tmp_path: Path) -> None:
    _, data = run(tmp_path, AUTH, [case("SEC-001", "integration_test")])
    assert req(data, "SEC-001")["outcome"] == t.PARTIAL
    assert data["summary"][t.VERIFIED] == 0


# --- FAILED versus CONTROL-FAILED -------------------------------------------------------
def test_failed_verification_test_fails(tmp_path: Path) -> None:
    cases = [
        case("SEC-001", "integration_test"),
        case("SEC-001", "integration_test", "fail", 1),
        case("SEC-001", "security_test"),
    ]
    code, data = run(tmp_path, AUTH, cases)
    assert req(data, "SEC-001")["outcome"] == t.FAILED
    assert code == 1


def test_unlisted_verification_test_that_fails_still_fails(tmp_path: Path) -> None:
    cases = [
        case("SEC-001", "integration_test"),
        case("SEC-001", "security_test"),
        case("SEC-001", "unit_test", "fail"),
    ]
    _, data = run(tmp_path, AUTH, cases)
    assert req(data, "SEC-001")["outcome"] == t.FAILED


@pytest.mark.parametrize(("risk", "gate"), [("medium", "warn"), ("critical", "fail")])
def test_supporting_failure_flags_without_changing_outcome(
    tmp_path: Path, risk: str, gate: str
) -> None:
    reqs = AUTH.replace("risk: critical", f"risk: {risk}")
    cases = [case("SEC-001", "integration_test"), case("SEC-001", "e2e_test")]
    _, data = run(tmp_path, reqs, cases, scanners(tmp_path, sast=SARIF_FINDING))
    sec = req(data, "SEC-001")
    assert sec["outcome"] == t.VERIFIED
    assert sec["flags"] == [t.CONTROL_FAILED]
    assert sec["gate"] == gate


def test_mandatory_scanner_failure_is_failed_not_control_failed(tmp_path: Path) -> None:
    reqs = """
    schema_version: 1
    requirements:
      - id: SEC-004
        title: No known vulnerable dependencies
        risk: high
        verification: {required: [dependency_scan]}
    """
    _, data = run(
        tmp_path,
        reqs,
        [],
        [f"SEC-004=pip-audit:{write(tmp_path / 'p.json', PIP_VULN)}"],
    )
    assert req(data, "SEC-004")["outcome"] == t.FAILED
    _, data = run(
        tmp_path,
        reqs,
        [],
        [f"SEC-004=pip-audit:{write(tmp_path / 'p.json', PIP_CLEAN)}"],
    )
    assert req(data, "SEC-004")["outcome"] == t.VERIFIED


def test_missing_document_is_a_supporting_failure(tmp_path: Path) -> None:
    reqs = """
    schema_version: 1
    requirements:
      - {id: FR-001, title: Login, risk: medium}
    """
    _, data = run(
        tmp_path,
        reqs,
        [case("FR-001", "unit_test")],
        [f"FR-001=file:{tmp_path / 'missing.md'}"],
    )
    fr = req(data, "FR-001")
    assert (fr["outcome"], fr["flags"], fr["gate"]) == (
        t.VERIFIED,
        [t.CONTROL_FAILED],
        "warn",
    )


# --- AC-1: evidence typing ---------------------------------------------------------------
def test_untyped_test_counts_as_unit_test_at_low_risk(tmp_path: Path) -> None:
    reqs = """
    schema_version: 1
    requirements:
      - {id: FR-001, title: Login, risk: low}
    """
    code, data = run(tmp_path, reqs, [case("FR-001")])
    fr = req(data, "FR-001")
    assert fr["outcome"] == t.VERIFIED
    assert any("counted as unit_test" in w for w in fr["warnings"])
    assert code == 0


def test_untyped_test_is_no_evidence_at_high_risk(tmp_path: Path) -> None:
    reqs = """
    schema_version: 1
    requirements:
      - {id: FR-001, title: Payment capture, risk: high}
    """
    code, data = run(tmp_path, reqs, [case("FR-001")])
    fr = req(data, "FR-001")
    assert fr["outcome"] == t.NO_EVIDENCE
    assert any("untyped tests count as no evidence" in e for e in fr["errors"])
    assert code == 1


def test_unknown_test_evidence_type_is_an_error(tmp_path: Path) -> None:
    reqs = """
    schema_version: 1
    requirements:
      - {id: FR-001, title: Login, risk: low}
    """
    code, data = run(tmp_path, reqs, [case("FR-001", "smoke_test")])
    assert any("unknown evidence_type" in e for e in req(data, "FR-001")["errors"])
    assert code == 1


def test_sarif_requires_a_declared_type(tmp_path: Path) -> None:
    code, data = run(
        tmp_path,
        AUTH,
        [],
        [f"SEC-001=sarif:{write(tmp_path / 's.sarif', SARIF_CLEAN)}"],
    )
    assert any("declare it as sarif@TYPE" in e for e in req(data, "SEC-001")["errors"])
    assert code == 1


def test_unknown_declared_report_type_exits(tmp_path: Path) -> None:
    with pytest.raises(SystemExit, match="Unknown evidence type"):
        run(tmp_path, AUTH, [], [f"SEC-001=sarif@pentest:{tmp_path / 'x'}"])


def test_skipped_typed_test_does_not_satisfy(tmp_path: Path) -> None:
    cases = [
        case("SEC-001", "integration_test", "skip"),
        case("SEC-001", "security_test"),
    ]
    _, data = run(tmp_path, AUTH, cases)
    assert req(data, "SEC-001")["missing"] == ["integration_test"]


# --- NO EVIDENCE and strictness -----------------------------------------------------------
def test_no_evidence_fails_strict_at_any_risk(tmp_path: Path) -> None:
    reqs = """
    schema_version: 1
    requirements:
      - {id: FR-001, title: Login, risk: low}
    """
    code, data = run(tmp_path, reqs, [])
    assert (req(data, "FR-001")["outcome"], code) == (t.NO_EVIDENCE, 1)


def test_non_strict_requirement_only_warns(tmp_path: Path) -> None:
    reqs = """
    schema_version: 1
    requirements:
      - id: FR-001
        title: Login
        risk: high
        enforcement: {strict: false}
    """
    code, data = run(tmp_path, reqs, [])
    assert (req(data, "FR-001")["gate"], code) == ("warn", 0)


# --- waivers ------------------------------------------------------------------------------
def waived(expires: str = "2027-01-31", review: str = "2027-01-15") -> str:
    return AUTH + textwrap.indent(
        textwrap.dedent(f"""\
        enforcement:
          waiver:
            justification: Integration tests land in sprint 4
            owner: rahul
            approved_by: reviewer-1
            expires: {expires}
            review_by: {review}
        """),
        "    ",
    )


def test_waiver_fails_closed_until_approval_is_verifiable(tmp_path: Path) -> None:
    code, data = run(tmp_path, waived(), [], scanners(tmp_path))
    sec = req(data, "SEC-001")
    assert sec["outcome"] == t.PARTIAL
    assert any("cannot be verified yet" in e for e in sec["errors"])
    assert code == 1


def test_accepted_waiver_is_waived_never_verified(tmp_path: Path) -> None:
    code, data = run(
        tmp_path, waived(), [], scanners(tmp_path), "--accept-unverified-waivers"
    )
    assert req(data, "SEC-001")["outcome"] == t.WAIVED
    assert data["summary"][t.VERIFIED] == 0
    assert code == 0


def test_expired_waiver_fails(tmp_path: Path) -> None:
    code, data = run(
        tmp_path,
        waived("2027-01-05", "2027-01-01"),
        [],
        [],
        "--accept-unverified-waivers",
    )
    sec = req(data, "SEC-001")
    assert sec["outcome"] == t.NO_EVIDENCE
    assert any("waiver expired" in e for e in sec["errors"])
    assert code == 1


def test_waiver_never_overrides_failed_evidence(tmp_path: Path) -> None:
    cases = [case("SEC-001", "integration_test", "fail")]
    code, data = run(tmp_path, waived(), cases, [], "--accept-unverified-waivers")
    assert req(data, "SEC-001")["outcome"] == t.FAILED
    assert code == 1


# --- configuration and compatibility ------------------------------------------------------
def test_invalid_requirements_file_fails(tmp_path: Path) -> None:
    write(tmp_path / "requirements.yml", "schema_version: 1\nrequirements: []\n")
    junit = write(tmp_path / "junit.xml", "<testsuites/>")
    code = t.main(
        ["--requirements", str(tmp_path / "requirements.yml"), "--junit", str(junit),
         "--out-md", str(tmp_path / "o.md"), "--strict"]
    )  # fmt: skip
    assert code == 1


def test_legacy_markdown_keeps_v143_labels(tmp_path: Path) -> None:
    md = write(
        tmp_path / "req.md", "| ID | Requirement |\n|---|---|\n| FR-001 | one |\n"
    )
    junit = write(
        tmp_path / "junit.xml",
        '<testsuites><testsuite><testcase name="[FR-001] a"/></testsuite></testsuites>',
    )
    code = t.main(
        ["--requirements", str(md), "--junit", str(junit), "--out-md", str(tmp_path / "o.md"),
         "--out-json", str(tmp_path / "o.json"), "--strict"]
    )  # fmt: skip
    data = json.loads((tmp_path / "o.json").read_text())
    assert data["mode"] == "legacy"
    assert req(data, "FR-001")["outcome"] == t.GATE_VERIFIED
    assert "deprecated" in (tmp_path / "o.md").read_text()
    assert code == 0


def test_report_explains_outcome(tmp_path: Path) -> None:
    run(tmp_path, AUTH, [], scanners(tmp_path))
    md = (tmp_path / "out.md").read_text()
    assert (
        "| SEC-001 | Authentication | critical | PARTIAL | FAIL | integration_test, security_test or e2e_test |"
        in md
    )


# --- AC-6: explicit bindings ---------------------------------------------------------------
def test_ac6_auto_binds_only_to_requirements_that_list_the_type(tmp_path: Path) -> None:
    reqs = AUTH + textwrap.indent(
        textwrap.dedent("""\
        - id: SEC-004
          title: No known vulnerable dependencies
          risk: high
          verification: {required: [dependency_scan]}
        """),
        "  ",
    )
    pip = write(tmp_path / "p.json", PIP_CLEAN)
    cases = [case("SEC-001", "integration_test"), case("SEC-001", "security_test")]
    _, data = run(tmp_path, reqs, cases, [f"AUTO=pip-audit:{pip}"])
    assert [g["path"] for g in req(data, "SEC-004")["gates"]] == [str(pip)]
    assert [g["path"] for g in req(data, "SEC-001")["gates"]] == [
        str(pip)
    ]  # supporting
    assert req(data, "SEC-004")["outcome"] == t.VERIFIED


def test_ac6_no_implicit_sec_001(tmp_path: Path) -> None:
    reqs = """
    schema_version: 1
    requirements:
      - {id: SEC-001, title: Authentication, risk: critical}
    """
    sarif = write(tmp_path / "s.sarif", SARIF_CLEAN)
    _, data = run(tmp_path, reqs, [], [f"AUTO=sarif@sast:{sarif}"])
    assert req(data, "SEC-001")["gates"] == []
    assert [g["path"] for g in data["unbound_reports"]] == [str(sarif)]


def test_ac6_failing_unbound_report_still_fails_the_gate(tmp_path: Path) -> None:
    reqs = """
    schema_version: 1
    requirements:
      - {id: FR-001, title: Login, risk: low}
    """
    sarif = write(tmp_path / "s.sarif", SARIF_FINDING)
    code, _ = run(
        tmp_path, reqs, [case("FR-001", "unit_test")], [f"AUTO=sarif@sast:{sarif}"]
    )
    assert code == 1
    assert "Reports not linked to any requirement" in (tmp_path / "out.md").read_text()


def test_ac6_auto_sarif_needs_a_type(tmp_path: Path) -> None:
    sarif = write(tmp_path / "s.sarif", SARIF_CLEAN)
    with pytest.raises(SystemExit, match="needs a declared type"):
        run(tmp_path, AUTH, [], [f"AUTO=sarif:{sarif}"])


def test_legacy_auto_keeps_v143_defaults(tmp_path: Path) -> None:
    md = write(tmp_path / "req.md", "| SEC-001 | deps |\n| NFR-001 | cov |\n")
    junit = write(tmp_path / "junit.xml", "<testsuites/>")
    pip = write(tmp_path / "p.json", PIP_CLEAN)
    cov = write(tmp_path / "c.xml", '<coverage line-rate="0.95"/>')
    t.main(
        ["--requirements", str(md), "--junit", str(junit), "--out-md", str(tmp_path / "o.md"),
         "--out-json", str(tmp_path / "o.json"), "--evidence", f"AUTO=pip-audit:{pip}",
         "--evidence", f"AUTO=cobertura:{cov}"]
    )  # fmt: skip
    data = json.loads((tmp_path / "o.json").read_text())
    assert req(data, "SEC-001")["outcome"] == t.GATE_VERIFIED
    assert req(data, "NFR-001")["outcome"] == t.GATE_VERIFIED


# --- evidence type from the test name (node:test, JUnit 5) ---------------------------------
def named(name: str, status: str = "") -> str:
    return f'<testcase classname="t" name="{name}">{status}</testcase>'


def test_evidence_tag_in_test_name(tmp_path: Path) -> None:
    cases = [
        named("[SEC-001] [evidence:integration_test] logs in"),
        named("[SEC-001] [evidence:security_test] rejects a forged token"),
    ]
    _, data = run(tmp_path, AUTH, cases)
    assert req(data, "SEC-001")["outcome"] == t.VERIFIED


def test_every_evidence_type_can_be_a_name_tag() -> None:
    # e2e_test contains a digit; the pattern once accepted letters only and dropped the tag.
    for etype in t.rm.VERIFICATION_TYPES:
        assert t.EVIDENCE_TAG.findall(f"[FR-001] [evidence:{etype}] x") == [etype]


def test_conflicting_evidence_types_are_an_error(tmp_path: Path) -> None:
    cases = [
        named("[SEC-001] [evidence:integration_test] [evidence:security_test] both")
    ]
    code, data = run(tmp_path, AUTH, cases)
    assert any(
        "conflicting evidence types" in e for e in req(data, "SEC-001")["errors"]
    )
    assert code == 1


# --- AC-8: language parity --------------------------------------------------------------
# The same logical results, as each stack's test runner writes them, must give the same
# outcome for every requirement.
PYTEST_JUNIT = """<testsuites><testsuite name="pytest">
<testcase classname="tests.test_auth" name="test_login">
  <properties><property name="requirements" value="SEC-001"/>
  <property name="evidence_type" value="integration_test"/></properties></testcase>
<testcase classname="tests.test_auth" name="test_forged_token">
  <properties><property name="requirements" value="SEC-001"/>
  <property name="evidence_type" value="security_test"/></properties></testcase>
<testcase classname="tests.test_report" name="test_export">
  <properties><property name="requirements" value="FR-001"/>
  <property name="evidence_type" value="unit_test"/></properties>
  <failure message="boom"/></testcase>
</testsuite></testsuites>"""
NODE_JUNIT = """<testsuites><testsuite name="test/auth.test.js">
<testcase name="[SEC-001] [evidence:integration_test] logs in" classname="test" time="0.01"/>
<testcase name="[SEC-001] [evidence:security_test] rejects a forged token" classname="test"/>
<testcase name="[FR-001] [evidence:unit_test] exports a report" classname="test">
  <failure message="boom" type="testCodeFailure"/></testcase>
</testsuite></testsuites>"""
SUREFIRE_JUNIT = """<testsuites><testsuite name="com.example.AuthTest" tests="3" failures="1">
<testcase name="[SEC-001] [evidence:integration_test] logs in" classname="com.example.AuthTest"/>
<testcase name="[SEC-001] [evidence:security_test] rejects a forged token" classname="com.example.AuthTest"/>
<testcase name="[FR-001] [evidence:unit_test] exports a report" classname="com.example.ReportTest">
  <failure message="boom" type="org.opentest4j.AssertionFailedError"/></testcase>
</testsuite></testsuites>"""
PARITY_REQS = (
    AUTH
    + """  - {id: FR-001, title: Export, risk: medium}
  - {id: FR-002, title: Import, risk: low}
"""
)


@pytest.mark.parametrize(
    "junit_xml",
    [PYTEST_JUNIT, NODE_JUNIT, SUREFIRE_JUNIT],
    ids=["pytest", "node", "surefire"],
)
def test_ac8_same_results_same_outcomes_on_every_stack(
    tmp_path: Path, junit_xml: str
) -> None:
    req_file = write(tmp_path / "requirements.yml", PARITY_REQS)
    junit = tmp_path / "junit.xml"
    junit.write_text(junit_xml, encoding="utf-8")
    code = t.main(
        ["--requirements", str(req_file), "--junit", str(junit), "--out-md", str(tmp_path / "o.md"),
         "--out-json", str(tmp_path / "o.json"), "--strict", "--today", TODAY]
    )  # fmt: skip
    data = json.loads((tmp_path / "o.json").read_text())
    summary = {
        r["id"]: (r["outcome"], r["gate"], r["missing"]) for r in data["requirements"]
    }
    assert summary == {
        "SEC-001": (t.VERIFIED, "ok", []),
        "FR-001": (t.FAILED, "fail", ["unit_test or integration_test"]),
        "FR-002": (t.NO_EVIDENCE, "fail", ["unit_test or integration_test"]),
    }
    assert code == 1


def test_non_strict_requirement_only_warns_on_control_failure(tmp_path: Path) -> None:
    reqs = AUTH.replace(
        "risk: critical", "risk: critical\n    enforcement: {strict: false}"
    )
    cases = [case("SEC-001", "integration_test"), case("SEC-001", "e2e_test")]
    code, data = run(tmp_path, reqs, cases, scanners(tmp_path, sast=SARIF_FINDING))
    sec = req(data, "SEC-001")
    assert (sec["outcome"], sec["flags"], sec["gate"]) == (
        t.VERIFIED,
        [t.CONTROL_FAILED],
        "warn",
    )
    assert code == 0
