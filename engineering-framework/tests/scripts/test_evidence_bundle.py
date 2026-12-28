"""Unit tests for scripts/evidence_bundle.py (framework Section 27.4)."""

from __future__ import annotations

import hashlib
import json
import zipfile
from pathlib import Path

import evidence_bundle as eb
import pytest


def test_bundle_contents_and_hashes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GITHUB_ACTOR", "someone")
    monkeypatch.setenv("GITHUB_RUN_ID", "42")
    monkeypatch.setenv("GITHUB_REPOSITORY", "o/r")
    monkeypatch.setenv("GITHUB_SERVER_URL", "https://github.com")
    a = tmp_path / "a.txt"
    a.write_text("alpha")
    out = tmp_path / "out"
    assert eb.main(["--out", str(out), "--name", "t", "--tool", "x=1", str(a)]) == 0

    manifest = json.loads((out / "manifest.json").read_text())
    assert manifest["files"][0]["sha256"] == hashlib.sha256(b"alpha").hexdigest()
    assert manifest["run"]["run_url"] == "https://github.com/o/r/actions/runs/42"
    assert manifest["unverified_metadata"]["github_actor"] == "someone"
    assert (
        "not an independently verified"
        in manifest["unverified_metadata"]["note"].lower()
    )
    assert "github_actor" not in manifest["run"]

    with zipfile.ZipFile(out / eb.ZIP_NAME) as zf:
        assert sorted(zf.namelist()) == ["a.txt", "manifest.json"]
        assert zf.read("a.txt") == b"alpha"


def test_rejects_missing_and_duplicate_names(tmp_path: Path) -> None:
    with pytest.raises(SystemExit):
        eb.main(
            ["--out", str(tmp_path / "o"), "--name", "t", str(tmp_path / "missing")]
        )
    (tmp_path / "d1").mkdir()
    (tmp_path / "d2").mkdir()
    for d in ("d1", "d2"):
        (tmp_path / d / "same.txt").write_text(d)
    with pytest.raises(SystemExit):
        eb.main(
            [
                "--out",
                str(tmp_path / "o"),
                "--name",
                "t",
                str(tmp_path / "d1/same.txt"),
                str(tmp_path / "d2/same.txt"),
            ]
        )
