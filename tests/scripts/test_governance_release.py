# SPDX-License-Identifier: Apache-2.0
"""2.0: verified approvals, release readiness, and the end-to-end tool chain."""

from __future__ import annotations

import copy
import json
import subprocess
import textwrap
from pathlib import Path
from typing import Any

import approvals as apv
import autopilot as apl
import plan as pl
import pytest
import release
import traceability as t

EXAMPLE = (
    Path(__file__).resolve().parents[2]
    / "docs"
    / "examples"
    / "greenfield-employee-management"
)


def fake_github(prs: dict[int, dict[str, Any]]) -> apv.Fetch:
    """prs[n] = {author, merged, reviews: [(login, state)], files: [...]}"""

    def fetch(path: str) -> Any:
        parts = path.split("?")[0].strip("/").split("/")
        n = int(parts[4])
        pr = prs.get(n)
        if pr is None:
            raise apv.ApprovalError(f"HTTP 404 for {path}")
        if len(parts) == 5:
            return {"user": {"login": pr["author"]}, "merged": pr.get("merged", True)}
        if parts[5] == "reviews":
            return [
                {"user": {"login": u}, "state": s} for u, s in pr.get("reviews", [])
            ]
        return [{"filename": f} for f in pr.get("files", [])]

    return fetch


PRS = {
    7: {
        "author": "dev",
        "reviews": [("lead", "APPROVED")],
        "files": ["docs/requirements.yml"],
    },
    8: {
        "author": "dev",
        "reviews": [("dev", "APPROVED")],
        "files": ["docs/requirements.yml"],
    },
    9: {
        "author": "dev",
        "reviews": [("lead", "APPROVED"), ("lead", "CHANGES_REQUESTED")],
        "files": ["docs/requirements.yml"],
    },
    10: {
        "author": "dev",
        "merged": False,
        "reviews": [("lead", "APPROVED")],
        "files": ["docs/requirements.yml"],
    },
    11: {"author": "dev", "reviews": [("lead", "APPROVED")], "files": ["README.md"]},
    12: {
        "author": "dev",
        "reviews": [("lead", "APPROVED"), ("qa", "COMMENTED"), ("sec", "APPROVED")],
        "files": ["docs/requirements.yml"],
    },
}


@pytest.mark.parametrize(
    ("pr", "by", "required", "expected"),
    [
        (7, "lead", 1, None),
        (8, "dev", 1, "is the author"),
        (9, "lead", 1, "no current APPROVED review by lead"),
        (10, "lead", 1, "is not merged"),
        (11, "lead", 1, "did not change docs/requirements.yml"),
        (7, "lead", 2, "1 approver(s) other than the author; 2 required"),
        (12, "lead", 2, None),
        (99, "lead", 1, "HTTP 404"),
    ],
)
def test_approval_verification(
    pr: int, by: str, required: int, expected: str | None
) -> None:
    problems = apv.verify(
        fake_github(PRS), "o/r", pr, by, "docs/requirements.yml", required
    )
    if expected is None:
        assert problems == []
    else:
        assert any(expected in p for p in problems), problems


WAIVED = """
schema_version: 1
requirements:
  - id: SEC-001
    title: Authentication
    risk: critical
    verification:
      required: [integration_test]
    enforcement:
      waiver:
        justification: Integration suite lands next sprint
        owner: dev
        approved_by: lead
        expires: 2027-01-31
        review_by: 2027-01-15
        pull_request: {pr}
"""


def run_gate(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, pr: int, *extra: str
) -> tuple[int, dict[str, Any]]:
    req = tmp_path / "requirements.yml"
    req.write_text(textwrap.dedent(WAIVED.format(pr=pr)))
    junit = tmp_path / "junit.xml"
    junit.write_text("<testsuites/>")
    monkeypatch.setattr(
        apv, "fetch_from_env", lambda repo=None: (fake_github(PRS), "o/r")
    )
    monkeypatch.setattr(t.em, "git", lambda *a: "docs/requirements.yml\n")
    code = t.main(["--requirements", str(req), "--junit", str(junit), "--out-md", str(tmp_path / "o.md"),
                   "--out-json", str(tmp_path / "o.json"), "--strict", "--today", "2027-01-10", *extra])  # fmt: skip
    return code, json.loads((tmp_path / "o.json").read_text())["requirements"][0]


def test_verified_waiver_passes_the_gate(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    code, sec = run_gate(tmp_path, monkeypatch, 7, "--verify-approvals")
    assert (code, sec["outcome"]) == (0, t.WAIVED)
    assert any("waiver verified" in w for w in sec["warnings"])


def test_self_approved_waiver_fails_the_gate(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    code, sec = run_gate(tmp_path, monkeypatch, 8, "--verify-approvals")
    assert code == 1
    assert sec["outcome"] == t.NO_EVIDENCE
    assert any("waiver not verified" in e for e in sec["errors"])


def test_without_verification_waivers_still_fail_closed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    code, sec = run_gate(tmp_path, monkeypatch, 7)
    assert code == 1
    assert any("--verify-approvals" in e for e in sec["errors"])


def test_missing_token_is_an_error_not_a_pass(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    req = tmp_path / "requirements.yml"
    req.write_text(textwrap.dedent(WAIVED.format(pr=7)))
    (tmp_path / "j.xml").write_text("<testsuites/>")
    monkeypatch.delenv("GITHUB_TOKEN", raising=False)
    code = t.main(["--requirements", str(req), "--junit", str(tmp_path / "j.xml"), "--out-md", str(tmp_path / "o.md"),
                   "--out-json", str(tmp_path / "o.json"), "--strict", "--today", "2027-01-10", "--verify-approvals"])  # fmt: skip
    sec = json.loads((tmp_path / "o.json").read_text())["requirements"][0]
    assert code == 1
    assert any("GITHUB_TOKEN" in e for e in sec["errors"])


def test_waiver_pull_request_must_be_a_number(tmp_path: Path) -> None:
    req = tmp_path / "requirements.yml"
    req.write_text(textwrap.dedent(WAIVED.format(pr='"seven"')))
    import requirements_model as rm

    with pytest.raises(rm.RequirementsError, match="must be a pull request number"):
        rm.load(req)


def test_autopilot_uses_verified_approvals() -> None:
    plan = copy.deepcopy(pl.load_plan(EXAMPLE / "plan.yml"))
    plan["status"] = "approved"
    tr = {
        "requirements": [
            {"id": r, "outcome": "VERIFIED"} for r in ("SEC-004", "SEC-005", "NFR-001")
        ]
    }
    fetch = fake_github({14: {"author": "agent", "reviews": [("lead", "APPROVED")], "files": ["docs/approvals.yml"]},
                         15: {"author": "agent", "reviews": [("agent", "APPROVED")], "files": ["docs/approvals.yml"]}})  # fmt: skip
    check = lambda a: apv.verify(
        fetch, "o/r", a["pull_request"], a["approved_by"], "docs/approvals.yml"
    )
    approvals = {
        "T-002": {"approved_by": "lead", "pull_request": 14},
        "T-003": {"approved_by": "agent", "pull_request": 15},
    }
    states = {s["id"]: s for s in apl.task_states(plan, tr, {}, 3, approvals, check)}
    assert states["T-002"]["state"] == "ready"
    assert "verified on GitHub" in states["T-002"]["reason"]
    assert states["T-003"]["state"] == "awaiting-approval"
    assert "is the author" in states["T-003"]["reason"]


# -------------------------------------------------------------------------- release
ALL_REQS = ["BR-001", "FR-001", "FR-002", "FR-003", "FR-004", "FR-005", "SEC-001", "SEC-002",
            "SEC-003", "SEC-004", "SEC-005", "NFR-001", "NFR-002", "NFR-003"]  # fmt: skip


def report(
    outcomes: dict[str, str] | None = None, mode: str = "ci", commit: str = "abc"
) -> dict[str, Any]:
    outcomes = outcomes or {}
    return {
        "mode": "v1",
        "provenance": {"mode": mode, "commit": commit, "errors": []},
        "requirements": [
            {
                "id": r,
                "outcome": outcomes.get(r, "VERIFIED"),
                "gate": "ok",
                "warnings": [],
            }
            for r in ALL_REQS
        ],
        "unknown_references": [],
        "unbound_reports": [],
    }


@pytest.fixture
def approved_plan() -> dict[str, Any]:
    p = copy.deepcopy(pl.load_plan(EXAMPLE / "plan.yml"))
    p["status"] = "approved"
    return p


def test_release_ready_when_everything_is_verified(
    approved_plan: dict[str, Any],
) -> None:
    problems, facts = release.check(
        "1.0.0", report(), None, approved_plan, "## [1.0.0] – 2027-01-01\n", "abc"
    )
    assert problems == []
    assert any("human-only: T-012" in f for f in facts)


@pytest.mark.parametrize(
    ("kwargs", "expected"),
    [
        ({"outcomes": {"SEC-001": "PARTIAL"}}, "SEC-001 is PARTIAL"),
        ({"outcomes": {"FR-004": "FAILED"}}, "FR-004 is FAILED"),
        ({"outcomes": {"SEC-002": "WAIVED"}}, "not verified against GitHub reviews"),
        ({"mode": "local"}, "from a local run, not CI"),
        ({"commit": "old"}, "the release commit is abc"),
    ],
)
def test_release_blocked(
    approved_plan: dict[str, Any], kwargs: dict[str, Any], expected: str
) -> None:
    problems, _ = release.check(
        "1.0.0", report(**kwargs), None, approved_plan, "## [1.0.0]\n", "abc"
    )
    assert any(expected in p for p in problems), problems


def test_release_needs_changelog_entry_and_finished_tasks(
    approved_plan: dict[str, Any],
) -> None:
    problems, _ = release.check(
        "1.1.0",
        report({"FR-005": "NO EVIDENCE"}),
        None,
        approved_plan,
        "## [1.0.0]\n",
        "abc",
    )
    assert any("no entry for 1.1.0" in p for p in problems)
    assert any("task T-008 is ready" in p for p in problems)


# ------------------------------------------------------------------- end to end chain
def test_end_to_end_chain_from_plan_to_release_record(
    tmp_path: Path, approved_plan: dict[str, Any]
) -> None:
    """Worked example: plan → autopilot progress → release decision, using the real tools."""
    req = EXAMPLE / "requirements.yml"
    assert (
        pl.main(
            [
                "validate",
                "--plan",
                str(EXAMPLE / "plan.yml"),
                "--requirements",
                str(req),
            ]
        )
        == 0
    )
    # Midway: only the CI enabler is verified; the agent may not start C4 work unapproved.
    mid = report(
        {r: "PARTIAL" for r in ALL_REQS if r not in ("SEC-004", "SEC-005", "NFR-001")}
    )
    states = {s["id"]: s["state"] for s in apl.task_states(approved_plan, mid, {}, 3)}
    assert states["T-001"] == "done" and states["T-002"] == "awaiting-approval"
    problems, _ = release.check(
        "1.0.0", mid, None, approved_plan, "## [1.0.0]\n", "abc"
    )
    assert problems  # not releasable midway
    # End: all verified; release record says READY and leaves tagging and deployment to people.
    problems, facts = release.check(
        "1.0.0", report(), None, approved_plan, "## [1.0.0]\n", "abc"
    )
    md = release.render("1.0.0", problems, facts)
    assert (
        "**READY**" in md and "A person tags (signed) and deploys to production." in md
    )


def test_release_cli_on_real_head(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    monkeypatch.chdir(tmp_path)
    (tmp_path / "t.json").write_text(json.dumps(report(commit="not-head")))
    (tmp_path / "CHANGELOG.md").write_text("## [1.0.0]\n")
    assert (
        release.main(
            ["check", "--version", "1.0.0", "--traceability", "t.json", "--out", "r.md"]
        )
        == 1
    )
    assert "NOT READY" in (tmp_path / "r.md").read_text()
