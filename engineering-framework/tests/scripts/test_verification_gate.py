# SPDX-License-Identifier: Apache-2.0
"""Section 11.9: the independent-verification gate (real git history, no mocks)."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import verification_gate as vg

MOD = "verification/orders"
RUN = "2026-12-28-1010"


def git(root: Path, *args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=root, check=True, capture_output=True, text=True
    ).stdout.strip()


def commit(root: Path, msg: str) -> str:
    git(root, "add", "-A")
    git(root, "commit", "-qm", msg)
    return git(root, "rev-parse", "HEAD")


def repo(tmp_path: Path) -> tuple[Path, str]:
    root = tmp_path / "p"
    (root / "src" / "orders").mkdir(parents=True)
    git(root, "init", "-q")
    git(root, "config", "user.email", "t@t")
    git(root, "config", "user.name", "t")
    (root / "src" / "orders" / "service.py").write_text("def total(): return 1\n")
    (root / MOD).mkdir(parents=True)
    (root / MOD / "requirements.md").write_text("What was built.\n")
    built = commit(root, "build orders")
    return root, built


def verify(root: Path, tested: str, **over: object) -> str:
    data = {
        "schema": vg.SCHEMA,
        "module": "orders",
        "run": RUN,
        "commit": tested,
        "requirements": ["FR-001"],
        "covers": ["src/orders/"],
        "verifier": f"verifier:{RUN}",
        "builder": "claude-session-1",
        "result": "pass",
        "open_defects": 0,
        **over,
    }
    rdir = root / MOD / "reports" / RUN
    rdir.mkdir(parents=True, exist_ok=True)
    (rdir / "verification.json").write_text(json.dumps(data))
    (root / MOD / "test_orders_api.py").write_text("def test_total(): assert True\n")
    return commit(root, f"verify orders\n\nVerifier-Run: {RUN}")


def trace(risk: str = "critical", outcome: str = "VERIFIED") -> dict[str, object]:
    return {"requirements": [{"id": "FR-001", "risk": risk, "outcome": outcome}]}


def test_valid_report_passes_and_survives_unrelated_changes(tmp_path: Path) -> None:
    root, built = repo(tmp_path)
    head = verify(root, built)
    assert vg.check(root, trace(), head, "critical") == ([], [])
    (root / "README.md").write_text("docs\n")
    (root / MOD / "notes.md").write_text("builder notes are allowed\n")
    head = commit(root, "docs and handoff notes")
    assert vg.check(root, trace(), head, "critical") == ([], [])


def test_stale_when_covered_code_changes(tmp_path: Path) -> None:
    root, built = repo(tmp_path)
    verify(root, built)
    (root / "src" / "orders" / "service.py").write_text("def total(): return 2\n")
    head = commit(root, "change orders")
    errors, _ = vg.check(root, trace(), head, "critical")
    assert errors and "stale" in errors[0]


def test_self_verified_and_missing_tests_rejected(tmp_path: Path) -> None:
    root, built = repo(tmp_path)
    head = verify(root, built, verifier="claude-session-1")
    assert "self-verified" in vg.check(root, trace(), head, "critical")[0][0]
    (root / MOD / "test_orders_api.py").unlink()
    head = commit(root, f"drop tests\n\nVerifier-Run: {RUN}")
    root2, built2 = repo(tmp_path / "b")
    rdir = root2 / MOD / "reports" / RUN
    rdir.mkdir(parents=True)
    data = {
        "schema": vg.SCHEMA,
        "run": RUN,
        "commit": built2,
        "requirements": ["FR-001"],
        "covers": ["src/orders/"],
        "verifier": "v",
        "builder": "b",
        "result": "pass",
        "open_defects": 0,
    }
    (rdir / "verification.json").write_text(json.dumps(data))
    head2 = commit(root2, f"report only\n\nVerifier-Run: {RUN}")
    assert "no verifier tests" in vg.check(root2, trace(), head2, "critical")[0][0]


def test_builder_editing_verifier_files_is_rejected(tmp_path: Path) -> None:
    root, built = repo(tmp_path)
    verify(root, built)
    (root / MOD / "test_orders_api.py").write_text("def test_total(): pass\n")
    head = commit(root, "loosen the verifier test")
    errors, _ = vg.check(root, trace(), head, "critical")
    assert errors and "without a 'Verifier-Run:' trailer" in errors[0]


def test_failing_or_missing_report_and_modes(tmp_path: Path) -> None:
    root, built = repo(tmp_path)
    head = verify(root, built, result="fail", open_defects=2)
    assert "clean pass" in vg.check(root, trace(), head, "critical")[0][0]
    empty = tmp_path / "none"
    empty.mkdir()
    errors, warnings = vg.check(empty, trace("high"), "x" * 40, "critical")
    assert errors == [] and "no verifier report lists it" in warnings[0]
    assert vg.check(empty, trace("high"), "x" * 40, "high")[0]
    assert vg.check(empty, trace("critical"), "x" * 40, "warn")[0] == []
    assert vg.check(empty, trace("critical"), "x" * 40, "off") == ([], [])
    assert vg.check(empty, trace("medium"), "x" * 40, "high") == ([], [])
    assert vg.check(empty, trace("critical", "PARTIAL"), "x" * 40, "high") == ([], [])


def test_cli_uses_manifest_mode(tmp_path: Path) -> None:
    root, built = repo(tmp_path)
    (root / "reports").mkdir()
    (root / "reports" / "traceability.json").write_text(json.dumps(trace("high")))
    assert (
        vg.main(["--root", str(root), "--head", built]) == 0
    )  # default: high only warns
    (root / ".engineering-framework.json").write_text(
        json.dumps({"independent_verification": "high"})
    )
    assert vg.main(["--root", str(root), "--head", built]) == 1
    (root / ".engineering-framework.json").write_text(
        json.dumps({"independent_verification": "bogus"})
    )
    assert vg.main(["--root", str(root), "--head", built]) == 1
