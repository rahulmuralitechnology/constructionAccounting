# SPDX-License-Identifier: Apache-2.0
"""Migration from v1.4.x requirements.md (v1.5 spec AC-9).

Fixtures are the real v1.4.3 tables of the samples and starters (commit 808e77f).
"""

from __future__ import annotations

from pathlib import Path

import migrate_requirements as mig
import pytest
import requirements_model as rm

LEGACY = Path(__file__).parent / "fixtures" / "legacy-1.4.3"


@pytest.mark.parametrize("md", sorted(LEGACY.glob("*.md")), ids=lambda p: p.stem)
def test_real_v143_tables_migrate_to_valid_files(tmp_path: Path, md: Path) -> None:
    out = tmp_path / "requirements.yml"
    code = mig.main(["--input", str(md), "--output", str(out)])
    assert code == 2  # SEC rows always ask for confirmation
    result = rm.load(out)
    legacy = rm.load(md)
    assert set(result.requirements) == set(legacy.requirements)  # nothing lost
    assert "# REVIEW" in out.read_text()


def test_combined_scanner_requirement_keeps_its_meaning(tmp_path: Path) -> None:
    out = tmp_path / "r.yml"
    mig.main(
        ["--input", str(LEGACY / "examples-python-service.md"), "--output", str(out)]
    )
    sec = rm.load(out).requirements["SEC-001"]
    assert set(sec.contract.required) == {"dependency_scan", "sast"}
    assert rm.load(out).requirements["NFR-001"].contract.required == ("coverage",)


def test_functional_security_requirement_is_not_verified_by_scanners(
    tmp_path: Path,
) -> None:
    md = tmp_path / "r.md"
    md.write_text(
        "| SEC-001 | Users must log in with MFA before viewing payroll. | CI security gate |\n"
    )
    out = tmp_path / "r.yml"
    assert mig.main(["--input", str(md), "--output", str(out)]) == 2
    sec = rm.load(out).requirements["SEC-001"]
    assert sec.contract.from_default
    assert sec.contract.any_of == (("integration_test", "security_test"),)
    assert "PARTIAL until those tests exist" in out.read_text()


def test_unknown_nfr_is_left_for_a_person_and_fails_validation(tmp_path: Path) -> None:
    md = tmp_path / "r.md"
    md.write_text("| NFR-002 | p95 latency under 200 ms. | Load test |\n")
    out = tmp_path / "r.yml"
    assert mig.main(["--input", str(md), "--output", str(out)]) == 2
    with pytest.raises(rm.RequirementsError, match="has no default evidence"):
        rm.load(out)


def test_existing_output_is_not_overwritten(tmp_path: Path) -> None:
    out = tmp_path / "r.yml"
    out.write_text("keep")
    with pytest.raises(SystemExit, match="exists"):
        mig.main(
            ["--input", str(LEGACY / "examples-node-service.md"), "--output", str(out)]
        )
    assert out.read_text() == "keep"


def test_functional_only_table_needs_no_decision(tmp_path: Path) -> None:
    md = tmp_path / "r.md"
    md.write_text("| FR-001 | Greet a user. | Automated test |\n")
    assert mig.main(["--input", str(md), "--output", str(tmp_path / "r.yml")]) == 0
