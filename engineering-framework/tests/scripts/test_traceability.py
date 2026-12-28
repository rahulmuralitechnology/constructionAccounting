"""Unit tests for scripts/traceability.py (framework Section 27.3)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
import traceability as t

REQS = "| ID | Requirement |\n|---|---|\n| FR-001 | one |\n| FR-002 | two |\n"


def write(p: Path, text: str) -> Path:
    p.write_text(text, encoding="utf-8")
    return p


def junit(tmp: Path, cases: str) -> Path:
    return write(
        tmp / "junit.xml", f"<testsuites><testsuite>{cases}</testsuite></testsuites>"
    )


def run(tmp: Path, cases: str, *extra: str) -> tuple[int, dict]:
    reqs = write(tmp / "req.md", REQS)
    out = tmp / "out.json"
    code = t.main(
        [
            "--requirements",
            str(reqs),
            "--junit",
            str(junit(tmp, cases)),
            "--out-md",
            str(tmp / "out.md"),
            "--out-json",
            str(out),
            "--strict",
            *extra,
        ]
    )
    return code, json.loads(out.read_text())


def outcomes(data: dict) -> dict[str, str]:
    return {r["id"]: r["outcome"] for r in data["requirements"]}


PASS_BOTH = '<testcase name="[FR-001] a"/><testcase name="[FR-002] b"/>'


def test_all_tests_pass_is_gate_verified(tmp_path: Path) -> None:
    code, data = run(tmp_path, PASS_BOTH)
    assert code == 0
    assert outcomes(data) == {"FR-001": t.GATE_VERIFIED, "FR-002": t.GATE_VERIFIED}


def test_failed_test_fails_requirement_and_gate(tmp_path: Path) -> None:
    cases = (
        '<testcase name="[FR-001] a"><failure/></testcase><testcase name="[FR-002] b"/>'
    )
    code, data = run(tmp_path, cases)
    assert code == 1
    assert outcomes(data)["FR-001"] == t.FAILED


def test_error_test_counts_as_failure(tmp_path: Path) -> None:
    cases = (
        '<testcase name="[FR-001] a"><error/></testcase><testcase name="[FR-002] b"/>'
    )
    code, data = run(tmp_path, cases)
    assert code == 1
    assert outcomes(data)["FR-001"] == t.FAILED


def test_passing_test_cannot_mask_failing_test(tmp_path: Path) -> None:
    cases = (
        '<testcase name="[FR-001] ok"/><testcase name="[FR-001] bad"><failure/></testcase>'
        '<testcase name="[FR-002] b"/>'
    )
    code, data = run(tmp_path, cases)
    assert code == 1
    assert outcomes(data)["FR-001"] == t.FAILED


def test_skipped_only_is_no_evidence(tmp_path: Path) -> None:
    cases = (
        '<testcase name="[FR-001] a"><skipped/></testcase><testcase name="[FR-002] b"/>'
    )
    code, data = run(tmp_path, cases)
    assert code == 1
    assert outcomes(data)["FR-001"] == t.NO_EVIDENCE


def test_property_linking(tmp_path: Path) -> None:
    cases = (
        '<testcase name="test_x"><properties><property name="requirements" '
        'value="FR-001,FR-002"/></properties></testcase>'
    )
    code, data = run(tmp_path, cases)
    assert code == 0
    assert set(outcomes(data).values()) == {t.GATE_VERIFIED}


def test_unknown_reference_fails_strict(tmp_path: Path) -> None:
    code, data = run(tmp_path, PASS_BOTH + '<testcase name="[FR-999] ghost"/>')
    assert code == 1
    assert data["unknown_references"]


def test_file_evidence_is_only_linked(tmp_path: Path) -> None:
    f = write(tmp_path / "note.txt", "x")
    code, data = run(
        tmp_path, '<testcase name="[FR-001] a"/>', "--evidence", f"FR-002=file:{f}"
    )
    assert code == 0
    assert outcomes(data)["FR-002"] == t.EVIDENCE_LINKED


def test_require_gate_rejects_file_only(tmp_path: Path) -> None:
    f = write(tmp_path / "note.txt", "x")
    code, _ = run(
        tmp_path,
        '<testcase name="[FR-001] a"/>',
        "--evidence",
        f"FR-002=file:{f}",
        "--require-gate",
    )
    assert code == 1


# ----------------------------------------------------------------------- gate parsers
@pytest.mark.parametrize(
    ("rate", "param", "ok"),
    [("0.95", "", True), ("0.80", "", False), ("0.80", "75", True)],
)
def test_cobertura(tmp_path: Path, rate: str, param: str, ok: bool) -> None:
    p = write(tmp_path / "c.xml", f'<coverage line-rate="{rate}" branch-rate="1"/>')
    assert t.check_cobertura(p, param)[0] is ok


def test_lcov(tmp_path: Path) -> None:
    p = write(
        tmp_path / "l.info",
        "SF:a.js\nLF:10\nLH:9\nend_of_record\nSF:b.js\nLF:10\nLH:10\n",
    )
    assert t.check_lcov(p, "")[0] is True  # 95%
    assert t.check_lcov(p, "96")[0] is False


def test_jacoco(tmp_path: Path) -> None:
    p = write(
        tmp_path / "j.xml",
        '<report name="x"><package name="p"><counter type="LINE" '
        'missed="50" covered="50"/></package><counter type="LINE" missed="1" covered="99"/>'
        "</report>",
    )
    ok, detail = t.check_jacoco(p, "")
    assert ok is True and "99.0%" in detail  # uses report-level counter, not package


def test_bandit(tmp_path: Path) -> None:
    p = write(
        tmp_path / "b.json",
        json.dumps(
            {
                "errors": [],
                "results": [{"issue_severity": "LOW"}, {"issue_severity": "MEDIUM"}],
            }
        ),
    )
    assert t.check_bandit(p, "")[0] is False
    assert t.check_bandit(p, "HIGH")[0] is True
    err = write(tmp_path / "e.json", json.dumps({"errors": [{"x": 1}], "results": []}))
    with pytest.raises(t.EvidenceError):
        t.check_bandit(err, "")


def test_pip_audit(tmp_path: Path) -> None:
    good = write(
        tmp_path / "g.json", json.dumps({"dependencies": [{"name": "a", "vulns": []}]})
    )
    bad = write(
        tmp_path / "b.json",
        json.dumps({"dependencies": [{"name": "a", "vulns": [{}]}]}),
    )
    assert t.check_pip_audit(good, "")[0] is True
    assert t.check_pip_audit(bad, "")[0] is False


def test_npm_audit(tmp_path: Path) -> None:
    p = write(
        tmp_path / "n.json",
        json.dumps(
            {
                "metadata": {
                    "vulnerabilities": {
                        "low": 3,
                        "moderate": 1,
                        "high": 0,
                        "critical": 0,
                    }
                }
            }
        ),
    )
    assert t.check_npm_audit(p, "")[0] is True
    assert t.check_npm_audit(p, "moderate")[0] is False


def test_sarif_uses_rule_default_level(tmp_path: Path) -> None:
    sarif = {
        "runs": [
            {
                "tool": {
                    "driver": {
                        "rules": [
                            {"id": "R1", "defaultConfiguration": {"level": "error"}}
                        ]
                    }
                },
                "results": [{"ruleId": "R1"}, {"ruleId": "R2", "level": "note"}],
            }
        ]
    }
    p = write(tmp_path / "s.sarif", json.dumps(sarif))
    assert t.check_sarif(p, "")[0] is False
    clean = write(tmp_path / "c.sarif", json.dumps({"runs": [{"results": []}]}))
    assert t.check_sarif(clean, "")[0] is True


@pytest.mark.parametrize("content", ["", "not json", "{}", '{"runs": 1}'])
def test_malformed_report_fails_gate(tmp_path: Path, content: str) -> None:
    p = write(tmp_path / "x.sarif", content)
    _, result = t.evaluate(f"FR-001=sarif:{p}")
    assert result.passed is False


def test_missing_report_fails_gate(tmp_path: Path) -> None:
    _, result = t.evaluate(f"FR-001=cobertura:{tmp_path / 'nope.xml'}")
    assert result.passed is False


def test_failed_gate_fails_requirement_even_with_passing_test(tmp_path: Path) -> None:
    low = write(tmp_path / "c.xml", '<coverage line-rate="0.5"/>')
    code, data = run(tmp_path, PASS_BOTH, "--evidence", f"FR-001=cobertura:{low}")
    assert code == 1
    assert outcomes(data)["FR-001"] == t.FAILED


def test_bad_spec_and_kind_exit(tmp_path: Path) -> None:
    with pytest.raises(SystemExit):
        t.evaluate("FR-001")
    with pytest.raises(SystemExit):
        t.evaluate(f"FR-001=madeup:{tmp_path}")
