# SPDX-License-Identifier: Apache-2.0
"""Commit-bound evidence provenance (v1.5 spec AC-7)."""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path
from typing import Any

import evidence_manifest as em
import pytest
import traceability as t

REQS = """schema_version: 1
requirements:
  - id: SEC-001
    title: No known vulnerable dependencies
    risk: high
    verification: {required: [dependency_scan]}
"""
PIP_CLEAN = '{"dependencies": [{"name": "a", "vulns": []}]}'
JUNIT = "<testsuites/>"


def git(repo: Path, *args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=repo, check=True, capture_output=True, text=True
    ).stdout.strip()


@pytest.fixture
def repo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    git(tmp_path, "init", "-q")
    git(tmp_path, "config", "user.email", "t@example.invalid")
    git(tmp_path, "config", "user.name", "t")
    (tmp_path / "docs").mkdir()
    (tmp_path / "docs" / "requirements.yml").write_text(REQS)
    (tmp_path / ".gitignore").write_text("reports/\n")
    git(tmp_path, "add", ".")
    git(tmp_path, "commit", "-qm", "init")
    monkeypatch.chdir(tmp_path)
    for var in ("GITHUB_ACTIONS", "CI", "GITHUB_SHA", "GITHUB_EVENT_NAME"):
        monkeypatch.delenv(var, raising=False)
    return tmp_path


def ci(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GITHUB_ACTIONS", "true")


def produce(manifest: Path = em.DEFAULT_MANIFEST, state: str = "ran") -> None:
    """Simulate the gates: start a manifest, write and record the reports."""
    assert em.main(["init", "--manifest", str(manifest)]) == 0
    Path("reports/junit.xml").write_text(JUNIT)
    Path("reports/pip-audit.json").write_text(PIP_CLEAN)
    em.record(manifest, "tests", Path("reports/junit.xml"), "pytest", "9", "ran", 0)
    em.record(
        manifest,
        "dependencies",
        Path("reports/pip-audit.json"),
        "pip-audit",
        "2",
        state,
        0,
    )


def gate(*extra: str) -> tuple[int, dict[str, Any]]:
    code = t.main(
        ["--requirements", "docs/requirements.yml", "--junit", "reports/junit.xml",
         "--evidence", "AUTO=pip-audit:reports/pip-audit.json",
         "--manifest", str(em.DEFAULT_MANIFEST),
         "--out-md", "reports/t.md", "--out-json", "reports/t.json", "--strict", *extra]
    )  # fmt: skip
    return code, json.loads(Path("reports/t.json").read_text())


def sec(data: dict[str, Any]) -> dict[str, Any]:
    return data["requirements"][0]


def test_ci_run_with_clean_manifest_verifies(
    repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    ci(monkeypatch)
    produce()
    code, data = gate()
    assert (code, sec(data)["outcome"]) == (0, t.VERIFIED)
    assert data["provenance"]["mode"] == "ci"
    assert data["provenance"]["commit"] == git(repo, "rev-parse", "HEAD")


def test_ac7_substituted_report_fails(
    repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    ci(monkeypatch)
    produce()
    Path("reports/pip-audit.json").write_text('{"dependencies": []}')
    code, data = gate()
    assert sec(data)["outcome"] == t.FAILED
    assert "substituted or modified" in sec(data)["gates"][0]["detail"]
    assert code == 1


def test_ac7_unlisted_report_fails(repo: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    ci(monkeypatch)
    produce()
    Path("reports/other.json").write_text(PIP_CLEAN)
    code = t.main(
        ["--requirements", "docs/requirements.yml", "--junit", "reports/junit.xml",
         "--evidence", "AUTO=pip-audit:reports/other.json", "--manifest", str(em.DEFAULT_MANIFEST),
         "--out-md", "reports/t.md", "--out-json", "reports/t.json", "--strict"]
    )  # fmt: skip
    data = json.loads(Path("reports/t.json").read_text())
    assert "not listed in the evidence manifest" in sec(data)["gates"][0]["detail"]
    assert code == 1


def test_ac7_skipped_tool_is_never_a_clean_result(
    repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    produce(state="skipped")
    code, data = gate()
    assert sec(data)["outcome"] == t.FAILED
    assert "'skipped'" in sec(data)["gates"][0]["detail"]
    assert code == 1


def test_ac7_evidence_from_another_commit_fails(
    repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    ci(monkeypatch)
    produce()
    (repo / "README.md").write_text("change")
    git(repo, "add", "README.md")
    git(repo, "commit", "-qm", "next")
    code, data = gate()
    assert any(
        "but the commit being evaluated is" in e for e in data["provenance"]["errors"]
    )
    assert code == 1


def test_ac7_missing_manifest_fails(
    repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    ci(monkeypatch)
    produce()
    em.DEFAULT_MANIFEST.unlink()
    code, data = gate()
    assert any("not found" in e for e in data["provenance"]["errors"])
    assert sec(data)["outcome"] == t.FAILED
    assert code == 1


def test_ac7_report_older_than_the_run_fails(
    repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    ci(monkeypatch)
    produce()
    report = Path("reports/pip-audit.json")
    data = json.loads(em.DEFAULT_MANIFEST.read_text())
    old = data["started_at_epoch"] - 3600
    os.utime(report, (old, old))
    code, out = gate()
    assert "written before this run started" in sec(out)["gates"][0]["detail"]
    assert code == 1


def test_dirty_tree_is_refused_in_ci(
    repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    ci(monkeypatch)
    (repo / "docs" / "requirements.yml").write_text(REQS + "# edited\n")
    assert em.main(["init"]) == 1


def test_tracked_change_during_ci_run_fails(
    repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    ci(monkeypatch)
    produce()
    (repo / "docs" / "requirements.yml").write_text(REQS + "# edited\n")
    code, data = gate()
    assert any("tracked files changed" in e for e in data["provenance"]["errors"])
    assert code == 1


def test_local_run_is_labelled_and_allows_dirty_tree(
    repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (repo / "notes.txt").write_text("x")
    git(repo, "add", "notes.txt")  # staged change: dirty
    produce()
    code, data = gate()
    assert data["provenance"]["mode"] == "local"
    assert code == 0
    md = Path("reports/t.md").read_text()
    assert "Run: **LOCAL**" in md
    assert "must not be bundled or attested" in md


def test_recording_a_missing_report_as_ran_fails(repo: Path) -> None:
    assert em.main(["init"]) == 0
    code = em.main(
        ["record", "--gate", "x", "--tool", "y", "--report", "reports/none.json"]
    )
    assert code == 1


def test_pull_request_head_sha_is_recorded(
    repo: Path, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    event = tmp_path / "event.json"
    event.write_text(json.dumps({"pull_request": {"head": {"sha": "abc123"}}}))
    ci(monkeypatch)
    monkeypatch.setenv("GITHUB_EVENT_NAME", "pull_request")
    monkeypatch.setenv("GITHUB_EVENT_PATH", str(event))
    data = em.init(em.DEFAULT_MANIFEST)
    assert data["pr_head_sha"] == "abc123"
    assert data["commit"] == git(repo, "rev-parse", "HEAD")
