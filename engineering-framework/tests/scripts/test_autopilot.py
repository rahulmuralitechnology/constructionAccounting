# SPDX-License-Identifier: Apache-2.0
"""Autonomous delivery controls (v1.9): task state, attempt limits, change guard."""

from __future__ import annotations

import copy
import subprocess
from pathlib import Path
from typing import Any

import autopilot as ap
import plan as pl
import pytest

EXAMPLE = (
    Path(__file__).resolve().parents[2]
    / "docs"
    / "examples"
    / "greenfield-employee-management"
)


@pytest.fixture
def plan() -> dict[str, Any]:
    p = copy.deepcopy(pl.load_plan(EXAMPLE / "plan.yml"))
    p["status"] = "approved"
    return p


def trace(verified: list[str], other: str = "PARTIAL") -> dict[str, Any]:
    reqs = ["BR-001", "FR-001", "FR-002", "FR-003", "FR-004", "FR-005", "SEC-001", "SEC-002",
            "SEC-003", "SEC-004", "SEC-005", "NFR-001", "NFR-002", "NFR-003"]  # fmt: skip
    return {
        "requirements": [
            {"id": r, "outcome": "VERIFIED" if r in verified else other} for r in reqs
        ]
    }


def states(plan: dict[str, Any], tr: dict[str, Any], **kw: Any) -> dict[str, str]:
    return {
        s["id"]: s["state"]
        for s in ap.task_states(
            plan, tr, kw.get("attempts", {}), 3, kw.get("approvals")
        )
    }


def test_unapproved_plan_blocks_everything(plan: dict[str, Any]) -> None:
    plan["status"] = "draft"
    assert set(states(plan, trace([])).values()) == {"blocked"}


def test_progress_follows_the_traceability_gate(plan: dict[str, Any]) -> None:
    s = states(plan, trace([]))
    assert s["T-001"] == "ready"
    assert s["T-002"] == "blocked"
    s = states(plan, trace(["SEC-004", "SEC-005", "NFR-001"]))
    assert s["T-001"] == "done"
    assert s["T-002"] == "awaiting-approval"  # C4
    assert s["T-003"] == "awaiting-approval"


def test_agent_claims_do_not_complete_a_task(plan: dict[str, Any]) -> None:
    # Only VERIFIED counts: PARTIAL, WAIVED or a missing report never mark a task done.
    for outcome in ("PARTIAL", "WAIVED", "FAILED"):
        assert states(plan, trace([], other=outcome))["T-001"] == "ready"


def test_recorded_approval_unblocks_a_c4_task(plan: dict[str, Any]) -> None:
    tr = trace(["SEC-004", "SEC-005", "NFR-001"])
    s = states(
        plan, tr, approvals={"T-002": {"approved_by": "reviewer-1", "pull_request": 14}}
    )
    assert (s["T-002"], s["T-003"]) == ("ready", "awaiting-approval")


def test_production_release_is_human_only(plan: dict[str, Any]) -> None:
    done = ["BR-001", "FR-001", "FR-002", "FR-003", "FR-004", "FR-005", "SEC-001", "SEC-002",
            "SEC-003", "SEC-004", "SEC-005", "NFR-001", "NFR-002", "NFR-003"]  # fmt: skip
    assert states(plan, trace(done))["T-012"] == "human-only"


def test_repeated_failures_escalate(plan: dict[str, Any], tmp_path: Path) -> None:
    log = tmp_path / "log.jsonl"
    for _ in range(3):
        ap.record(log, "T-001", "failed", "coverage 84%")
    assert (
        states(plan, trace([]), attempts=ap.read_attempts(log))["T-001"] == "escalated"
    )
    ap.record(log, "T-001", "verified", "gates green")
    assert ap.read_attempts(log)["T-001"] == 0


def test_approval_record_must_name_reviewer_and_pr(tmp_path: Path) -> None:
    f = tmp_path / "approvals.yml"
    f.write_text("approvals:\n  - {task: T-002, approved_by: reviewer-1}\n")
    with pytest.raises(SystemExit, match="pull_request"):
        ap.read_approvals(f)


# ---------------------------------------------------------------------------- guard
def git(repo: Path, *args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=repo, check=True, capture_output=True, text=True
    ).stdout


REQS = """schema_version: 1
requirements:
  - id: SEC-001
    title: Tenant isolation
    risk: critical
    verification:
      required: [integration_test, security_test]
"""
TEST = """import pytest

pytestmark = pytest.mark.evidence("integration_test")


def test_isolation():  # [SEC-001]
    assert read_other_tenant() is None
    assert write_other_tenant() is False
"""


@pytest.fixture
def repo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    git(tmp_path, "init", "-q", "-b", "main")
    git(tmp_path, "config", "user.email", "t@example.invalid")
    git(tmp_path, "config", "user.name", "t")
    (tmp_path / "docs").mkdir()
    (tmp_path / "docs" / "requirements.yml").write_text(REQS)
    (tmp_path / "tests").mkdir()
    (tmp_path / "tests" / "test_isolation.py").write_text(TEST)
    (tmp_path / "app.py").write_text("x = 1\n")
    git(tmp_path, "add", "-A")
    git(tmp_path, "commit", "-qm", "base")
    git(tmp_path, "branch", "base")
    monkeypatch.chdir(tmp_path)
    return tmp_path


def commit_change(repo: Path, path: str, text: str | None) -> list[str]:
    p = repo / path
    if text is None:
        p.unlink()
    else:
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)
    git(repo, "add", "-A")
    git(repo, "commit", "-qm", "change")
    return ap.guard("base", "HEAD")


def test_ordinary_change_passes(repo: Path) -> None:
    assert commit_change(repo, "app.py", "x = 2\n") == []


@pytest.mark.parametrize(
    ("path", "text", "expected"),
    [
        ("tests/test_isolation.py", None, "test file deleted"),
        (
            "tests/test_isolation.py",
            TEST.replace("  # [SEC-001]", ""),
            "requirement IDs removed",
        ),
        (
            "tests/test_isolation.py",
            TEST.replace('pytestmark = pytest.mark.evidence("integration_test")', ""),
            "evidence-type tags removed",
        ),
        (
            "tests/test_isolation.py",
            TEST.replace("def test_isolation", "@pytest.mark.skip\ndef test_isolation"),
            "skipped, disabled or focused",
        ),
        (
            "tests/test_isolation.py",
            TEST.replace("    assert write_other_tenant() is False\n", ""),
            "assertions removed",
        ),
        (
            "docs/requirements.yml",
            REQS.replace("risk: critical", "risk: high"),
            "risk lowered",
        ),
        (
            "docs/requirements.yml",
            REQS.replace("[integration_test, security_test]", "[integration_test]"),
            "required evidence removed",
        ),
        (
            "docs/requirements.yml",
            REQS
            + "    enforcement:\n      waiver: {justification: x, owner: y, approved_by: z, expires: 2027-01-31, review_by: 2027-01-15}\n",
            "waiver added",
        ),
        (".github/workflows/ci.yml", "on: push\n", "CI workflows"),
    ],
)
def test_guard_blocks_weakened_verification(
    repo: Path, path: str, text: str | None, expected: str
) -> None:
    problems = commit_change(repo, path, text)
    assert any(expected in p for p in problems), problems


def test_guard_cli_fails_unless_reviewed(repo: Path) -> None:
    commit_change(repo, "tests/test_isolation.py", None)
    assert ap.main(["guard", "--base", "base", "--head", "HEAD"]) == 1
    assert (
        ap.main(["guard", "--base", "base", "--head", "HEAD", "--allow-reviewed"]) == 0
    )
