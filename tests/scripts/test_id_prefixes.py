# SPDX-License-Identifier: Apache-2.0
"""2.3: project-defined requirement ID prefixes (AUTH-01, LV-01)."""

from __future__ import annotations

import sys
import textwrap
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

import migrate_requirements as mig
import requirements_model as rm

DOC = """\
schema_version: 1
id_prefixes:
  AUTH: security
  LV: functional
requirements:
  - id: AUTH-01
    title: Staff sign in with SSO
    risk: high
  - id: LV-01
    title: Apply for leave
    risk: medium
  - id: FR-001
    title: Built-in prefix still works
    risk: low
"""


def write(tmp_path: Path, text: str) -> Path:
    p = tmp_path / "docs" / "requirements.yml"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(textwrap.dedent(text))
    return p


def test_declared_prefixes_load_with_their_category(tmp_path: Path) -> None:
    rs = rm.load(write(tmp_path, DOC))
    assert rs.requirements["AUTH-01"].category == "security"
    assert rs.requirements["LV-01"].category == "functional"
    assert rs.requirements["FR-001"].category == "functional"
    rx = rs.id_regex()
    assert set(rx.findall("AUTH-01,LV-01 FR-001 SHA-256 ISO-27001")) == {
        "AUTH-01",
        "LV-01",
        "FR-001",
    }


def test_undeclared_prefix_is_rejected(tmp_path: Path) -> None:
    with pytest.raises(rm.RequirementsError, match="id_prefixes"):
        rm.load(write(tmp_path, DOC.replace("  LV: functional\n", "")))


@pytest.mark.parametrize(
    "bad",
    ["  SEC: functional\n", "  auth: security\n", "  HR: nonsense\n"],
)
def test_invalid_prefix_declarations(tmp_path: Path, bad: str) -> None:
    text = DOC.replace("  LV: functional\n", "  LV: functional\n" + bad)
    with pytest.raises(rm.RequirementsError):
        rm.load(write(tmp_path, text))


def test_category_must_match_declared_prefix(tmp_path: Path) -> None:
    text = DOC.replace(
        "title: Apply for leave\n", "title: Apply for leave\n    category: security\n"
    )
    with pytest.raises(rm.RequirementsError, match="does not match prefix"):
        rm.load(write(tmp_path, text))


def test_project_regex_reads_declared_prefixes(tmp_path: Path) -> None:
    write(tmp_path, DOC)
    rm.project_id_regex.cache_clear()
    assert rm.project_id_regex(tmp_path).findall("LV-02 SHA-256") == ["LV-02"]
    assert rm.project_id_regex(tmp_path / "nothing").findall("LV-02 FR-001") == [
        "FR-001"
    ]


def test_migration_keeps_project_ids(tmp_path: Path) -> None:
    src = tmp_path / "REQUIREMENTS.md"
    src.write_text(
        "| ID | Requirement | Verification |\n|---|---|---|\n"
        "| AUTH-01 | Staff sign in with SSO | tests |\n"
        "| LV-01 | Apply for leave | tests |\n"
        "| FR-001 | Export report | tests |\n"
    )
    out = tmp_path / "docs" / "requirements.yml"
    entries = mig.migrate(src, out)
    assert [e.rid for e in entries] == ["AUTH-01", "LV-01", "FR-001"]
    text = out.read_text()
    assert "AUTH: security" in text and "LV: functional" in text
    rs = rm.load(out)
    assert rs.requirements["AUTH-01"].risk == "high"
