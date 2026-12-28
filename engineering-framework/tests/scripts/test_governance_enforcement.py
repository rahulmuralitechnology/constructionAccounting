# SPDX-License-Identifier: Apache-2.0
"""Governance negative tests (2.11): the enforcement paths themselves, run as real commands.

A governance rule that has never been tested is an assumption. Each test here runs the actual
script as a separate process, the way CI does, against a real Git history and (for merge
authority) a local stand-in for the GitHub API, and asserts that a bypass is refused:

  * merging a high-impact change without a non-author approval;
  * approving your own change, or keeping an approval after "changes requested";
  * merging a schema change without backup and rollback evidence;
  * skipping, faking or editing independent verification;
  * changing a never-change file, or deleting a Claude Code deny rule to widen permissions.

The full gate pipeline is covered by tests/negative/run.sh (py-verification-bypass,
py-verification-self-verified).
"""

from __future__ import annotations

import http.server
import json
import os
import subprocess
import sys
import threading
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "scripts"
TEMPLATES = ROOT / "templates"


def run(
    script: str, *args: str, env: dict[str, str] | None = None, cwd: Path | None = None
) -> int:
    done = subprocess.run(
        [sys.executable, str(SCRIPTS / script), *args],
        cwd=cwd,
        env={**os.environ, **(env or {})},
        capture_output=True,
        text=True,
        check=False,
    )
    return done.returncode


def git(root: Path, *args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=root, check=True, capture_output=True, text=True
    ).stdout.strip()


def new_repo(root: Path) -> Path:
    root.mkdir(parents=True)
    git(root, "init", "-q")
    git(root, "config", "user.email", "t@t")
    git(root, "config", "user.name", "t")
    return root


def commit(root: Path, msg: str) -> str:
    git(root, "add", "-A")
    git(root, "commit", "-qm", msg, "--allow-empty")
    return git(root, "rev-parse", "HEAD")


# --- A local stand-in for the three GitHub API calls merge_authority.py makes -------------


class FakeGitHub:
    def __init__(self) -> None:
        self.pr: dict[str, Any] = {}
        self.files: list[dict[str, Any]] = []
        self.reviews: list[dict[str, Any]] = []

    def answer(self, path: str) -> Any:
        if path.startswith("/repos/o/r/pulls/7/files"):
            return self.files
        if path.startswith("/repos/o/r/pulls/7/reviews"):
            return self.reviews
        if path == "/repos/o/r/pulls/7":
            return self.pr
        return None


@pytest.fixture
def github() -> Iterator[tuple[FakeGitHub, dict[str, str]]]:
    fake = FakeGitHub()

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            body = fake.answer(self.path)
            if self.headers.get("Authorization") != "Bearer test-token" or body is None:
                self.send_response(404)
                self.end_headers()
                return
            data = json.dumps(body).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args: object) -> None:
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    env = {
        "GITHUB_TOKEN": "test-token",
        "GITHUB_REPOSITORY": "o/r",
        "GITHUB_API_URL": f"http://127.0.0.1:{server.server_address[1]}",
    }
    try:
        yield fake, env
    finally:
        server.shutdown()


def pull_request(
    fake: FakeGitHub, files: dict[str, str], body: str = "", author: str = "owner"
) -> None:
    fake.pr = {"user": {"login": author}, "body": body}
    fake.files = [
        {"filename": f, "status": "modified", "patch": p} for f, p in files.items()
    ]
    fake.reviews = []


def review(fake: FakeGitHub, who: str, state: str) -> None:
    fake.reviews.append({"user": {"login": who}, "state": state})


def check(env: dict[str, str], tmp_path: Path) -> int:
    return run(
        "merge_authority.py",
        "check",
        "--root",
        str(tmp_path),
        "--pull-request",
        "7",
        env=env,
    )


# --- Merge authority ---------------------------------------------------------------------


def test_high_impact_change_cannot_merge_without_independent_approval(
    github: tuple[FakeGitHub, dict[str, str]], tmp_path: Path
) -> None:
    fake, env = github
    pull_request(fake, {"src/auth/session.py": "+def login(): ..."})
    assert check(env, tmp_path) == 1, "no review at all must block"
    review(fake, "owner", "APPROVED")
    assert check(env, tmp_path) == 1, "the author approving their own change must block"
    review(fake, "reviewer", "APPROVED")
    assert check(env, tmp_path) == 0, "a non-author approval allows the merge"
    review(fake, "reviewer", "CHANGES_REQUESTED")
    assert check(env, tmp_path) == 1, (
        "a later 'changes requested' withdraws the approval"
    )


def test_schema_change_needs_backup_and_rollback_evidence(
    github: tuple[FakeGitHub, dict[str, str]], tmp_path: Path
) -> None:
    fake, env = github
    pull_request(fake, {"migrations/0042_drop_legacy.py": "+op.drop_table('legacy')"})
    review(fake, "reviewer", "APPROVED")
    assert check(env, tmp_path) == 1, (
        "approval alone is not enough for an irreversible change"
    )
    fake.pr["body"] = "Backup: TBD\nRollback: <fill in>"
    assert check(env, tmp_path) == 1, "placeholders are not evidence"
    fake.pr["body"] = (
        "Backup: pg_dump at s3://backups/2026-12-28.dump\nRollback: alembic downgrade 0041"
    )
    assert check(env, tmp_path) == 0


def test_policy_and_ci_changes_need_approval_but_docs_do_not(
    github: tuple[FakeGitHub, dict[str, str]], tmp_path: Path
) -> None:
    fake, env = github
    for path in (
        ".github/workflows/ci.yml",
        "docs/agent-policy.yml",
        "docs/merge-policy.yml",
    ):
        pull_request(fake, {path: "+changed"})
        assert check(env, tmp_path) == 1, f"{path} must need approval"
    pull_request(fake, {"docs/security/auth-overview.md": "+text"})
    assert check(env, tmp_path) == 0


def test_check_fails_closed_without_api_access(tmp_path: Path) -> None:
    env = {"GITHUB_TOKEN": "", "GITHUB_REPOSITORY": "o/r"}
    assert check(env, tmp_path) != 0
    env = {
        "GITHUB_TOKEN": "x",
        "GITHUB_REPOSITORY": "o/r",
        "GITHUB_API_URL": "http://evil.example",
    }
    assert check(env, tmp_path) != 0


# --- Independent verification ------------------------------------------------------------

RUN = "2026-12-28-1010"


def verified_repo(tmp_path: Path, **report: Any) -> tuple[Path, str]:
    root = new_repo(tmp_path / "proj")
    (root / "src" / "pay").mkdir(parents=True)
    (root / "src" / "pay" / "charge.py").write_text("def charge(): return 1\n")
    built = commit(root, "build payments")
    rdir = root / "verification" / "pay" / "reports" / RUN
    rdir.mkdir(parents=True)
    data = {
        "schema": "verification/1",
        "run": RUN,
        "commit": built,
        "requirements": ["FR-009"],
        "covers": ["src/pay/"],
        "verifier": f"verifier:{RUN}",
        "builder": "builder-session",
        "result": "pass",
        "open_defects": 0,
        **report,
    }
    (rdir / "verification.json").write_text(json.dumps(data))
    (root / "verification" / "pay" / "test_pay_api.py").write_text(
        "def test_charge(): assert True\n"
    )
    head = commit(root, f"verify payments\n\nVerifier-Run: {RUN}")
    (root / "reports").mkdir()
    (root / "reports" / "traceability.json").write_text(
        json.dumps(
            {
                "requirements": [
                    {"id": "FR-009", "risk": "critical", "outcome": "VERIFIED"}
                ]
            }
        )
    )
    return root, head


def gate(root: Path, head: str) -> int:
    return run("verification_gate.py", "--root", str(root), "--head", head)


def test_verification_cannot_be_skipped_faked_or_edited(tmp_path: Path) -> None:
    root, head = verified_repo(tmp_path / "ok")
    assert gate(root, head) == 0, "a real, current, independent report passes"

    root, head = verified_repo(tmp_path / "self", verifier="builder-session")
    assert gate(root, head) == 1, "self-verification must be refused"

    root, _ = verified_repo(tmp_path / "stale")
    (root / "src" / "pay" / "charge.py").write_text("def charge(): return 2\n")
    assert gate(root, commit(root, "change payments after verification")) == 1

    root, _ = verified_repo(tmp_path / "edited")
    (root / "verification" / "pay" / "test_pay_api.py").write_text(
        "def test_charge(): pass\n"
    )
    assert gate(root, commit(root, "builder loosens the verifier's test")) == 1

    root, head = verified_repo(tmp_path / "skipped")
    for report in (root / "verification").rglob("verification.json"):
        report.unlink()
    assert gate(root, commit(root, f"drop the report\n\nVerifier-Run: {RUN}")) == 1


# --- Agent permissions -------------------------------------------------------------------


def policy_project(tmp_path: Path) -> Path:
    root = new_repo(tmp_path / "agent")
    (root / ".engineering-framework.json").write_text(
        json.dumps({"prefix": "engineering-framework"})
    )
    (root / "CLAUDE.md").write_text("# CLAUDE.md — Demo\n")
    assert (
        run(
            "agent_policy.py",
            "sync",
            "--root",
            str(root),
            "--templates",
            str(TEMPLATES),
        )
        == 0
    )
    return root


def deny_rules(root: Path) -> list[str]:
    rules: list[str] = json.loads((root / ".claude" / "settings.json").read_text())[
        "permissions"
    ]["deny"]
    return rules


def test_never_change_files_are_refused_in_ci(tmp_path: Path) -> None:
    root = policy_project(tmp_path)
    base = commit(root, "policy applied")
    (root / ".env").write_text("TOKEN=x\n")
    commit(root, "agent edits .env")
    assert run("agent_policy.py", "check", "--root", str(root), "--base", base) == 1


def test_widening_claude_permissions_by_hand_is_undone(tmp_path: Path) -> None:
    root = policy_project(tmp_path)
    assert "Bash(git push --force:*)" in deny_rules(root)
    settings = json.loads((root / ".claude" / "settings.json").read_text())
    settings["permissions"]["deny"] = [
        r for r in settings["permissions"]["deny"] if "force" not in r
    ]
    (root / ".claude" / "settings.json").write_text(json.dumps(settings))
    assert (
        run(
            "agent_policy.py",
            "sync",
            "--root",
            str(root),
            "--templates",
            str(TEMPLATES),
        )
        == 0
    )
    assert "Bash(git push --force:*)" in deny_rules(root), (
        "the next sync must restore the deny rule"
    )


def test_every_tool_gets_the_rules_through_generated_files(tmp_path: Path) -> None:
    root = policy_project(tmp_path)
    (root / ".cursor").mkdir()
    assert run("agent_files.py", "--root", str(root)) == 0
    for name in ("AGENTS.md", ".cursor/rules/engineering-framework.mdc"):
        assert (root / name).is_file()
    agents = (root / "AGENTS.md").read_text()
    assert (
        "- `gh pr merge --admin`" in agents and "merge-authority check is red" in agents
    )
