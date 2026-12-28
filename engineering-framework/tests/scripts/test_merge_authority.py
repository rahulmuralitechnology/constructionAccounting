# SPDX-License-Identifier: Apache-2.0
"""Section 29.7: merge authority classifies by impact and reversibility, and blocks until met."""

from __future__ import annotations

from pathlib import Path

import merge_authority as ma
import pytest

ROOT = Path(__file__).resolve().parents[2]
APPROVE = {"user": {"login": "reviewer"}, "state": "APPROVED"}
SELF = {"user": {"login": "owner"}, "state": "APPROVED"}


def level(
    paths: list[str], diff: dict[str, str] | None = None, **policy: list[str]
) -> str:
    return ma.classify(
        [("modified", p) for p in paths], diff or {}, policy=policy
    ).level


@pytest.mark.parametrize(
    ("paths", "expected"),
    [
        (["src/orders/service.py", "README.md"], "auto"),
        (["docs/security/auth-policy.md"], "auto"),
        (["src/auth/login.py"], "approval"),
        (["app/payments/refund.ts"], "approval"),
        (["src/users/roles.py"], "approval"),
        ([".github/workflows/ci.yml"], "approval"),
        (["docs/agent-policy.yml"], "approval"),
        (["migrations/0042_drop_legacy.py"], "approval+rollback"),
        (["db/schema.sql"], "approval+rollback"),
        (["engineering-framework/scripts/gates/python.sh"], "auto"),
    ],
)
def test_levels_by_capability_and_reversibility(
    paths: list[str], expected: str
) -> None:
    assert level(paths) == expected


def test_destructive_sql_and_operating_mode() -> None:
    assert level(
        ["src/jobs/cleanup.py"],
        {"src/jobs/cleanup.py": "+cur.execute('DELETE FROM users;')"},
    ) == ("approval+rollback")
    assert (
        level(
            ["src/jobs/cleanup.py"],
            {"src/jobs/cleanup.py": "+DELETE FROM users WHERE id = 1"},
        )
        == "auto"
    )
    manifest = '-  "operating_mode": "review",\n+  "operating_mode": "autonomous",'
    assert (
        level(
            [".engineering-framework.json"], {".engineering-framework.json": manifest}
        )
        == "approval"
    )
    assert (
        level(
            [".engineering-framework.json"],
            {".engineering-framework.json": '+  "version": "2.11.0"'},
        )
        == "auto"
    )


def test_policy_adds_and_exempts_paths() -> None:
    assert level(["infra/terraform/main.tf"], approval=["infra/*"]) == "approval"
    assert level(["src/auth/login.py"], exempt=["src/auth/*"]) == "auto"
    assert (
        level(["data/seed.csv"], approval_and_rollback=["data/*"])
        == "approval+rollback"
    )


def test_decide_needs_a_non_author_approval() -> None:
    v = ma.classify([("modified", "src/auth/login.py")], {})
    assert ma.decide(v, "owner", [], "") != []
    assert (
        ma.decide(v, "owner", [SELF], "") != []
    )  # the author cannot approve their own change
    assert ma.decide(v, "owner", [APPROVE], "") == []
    changes = {"user": {"login": "reviewer"}, "state": "CHANGES_REQUESTED"}
    assert ma.decide(v, "owner", [APPROVE, changes], "")  # latest review wins
    assert ma.decide(v, "owner", [APPROVE], "", required=2) != []


def test_rollback_lines_must_be_filled_in() -> None:
    v = ma.classify([("added", "migrations/0042.sql")], {})
    assert ma.decide(v, "owner", [APPROVE], "") != []
    assert ma.decide(v, "owner", [APPROVE], "Backup: <where>\nRollback: TBD") != []
    body = "## Safety\n- **Backup:** pg_dump to s3://backups/2026-12-28\n- Rollback: migrate down to 0041"
    assert ma.decide(v, "owner", [APPROVE], body) == []


def test_auto_never_waits() -> None:
    v = ma.classify([("modified", "src/orders/service.py")], {})
    assert ma.decide(v, "owner", [], "") == []


def test_wired_into_projects_and_this_repository() -> None:
    template = (ROOT / "templates/github/workflows/merge-authority.yml").read_text()
    assert "pull_request_review" in template and "<FRAMEWORK_COMMIT_SHA>" in template
    assert "merge-authority.yml" in (ROOT / "scripts/connect.sh").read_text()
    assert (
        "reusable-merge-authority.yml"
        in (ROOT / ".github/workflows/merge-authority.yml").read_text()
    )
    assert "scripts/*" in (ROOT / "docs/merge-policy.yml").read_text()
    assert (
        "merge-authority"
        in (ROOT / "templates/claude/framework-section.md").read_text()
    )
    assert (
        "merge-authority` is green"
        in (ROOT / "templates/claude/operating-mode-autonomous.md").read_text()
    )


def test_prose_and_tests_mentioning_sql_are_not_data_operations() -> None:
    prose = (
        "+  approval+rollback: destructive SQL (DROP, TRUNCATE, DELETE without WHERE)"
    )
    assert level(["scripts/tool.py"], {"scripts/tool.py": prose}) == "auto"
    sql_in_test = "+    db.execute('DELETE FROM users;')"
    assert (
        level(["tests/test_cleanup.py"], {"tests/test_cleanup.py": sql_in_test})
        == "auto"
    )
    assert (
        level(
            ["src/jobs/x.py"], {"src/jobs/x.py": '+db.execute("TRUNCATE TABLE audit")'}
        )
        == "approval+rollback"
    )
    assert (
        level(
            ["src/jobs/x.py"], {"src/jobs/x.py": "+DROP TABLE IF EXISTS legacy_orders;"}
        )
        == "approval+rollback"
    )


def test_comments_never_count_but_sql_files_always_do() -> None:
    comment = '+# never run "DELETE FROM users" here'
    assert level(["src/jobs/x.py"], {"src/jobs/x.py": comment}) == "auto"
    assert (
        level(["src/jobs/x.ts"], {"src/jobs/x.ts": "+  // TRUNCATE TABLE audit;"})
        == "auto"
    )
    # A .sql file is a database change by its path, whatever its lines say.
    assert (
        level(["db/seed.sql"], {"db/seed.sql": "+-- DROP TABLE old;"})
        == "approval+rollback"
    )
