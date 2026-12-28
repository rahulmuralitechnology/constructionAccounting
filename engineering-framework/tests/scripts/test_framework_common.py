"""Unit tests for scripts/framework_common.py (framework Section 45)."""

from __future__ import annotations

import json
from pathlib import Path

import framework_common as fc
import pytest

SHA = "a" * 40
CHANGELOG = """# Changelog

## [2.0.0] – 2099-01-01
### Breaking
- x

## [1.4.0] – 2026-12-14
- y

## [1.3.0] – 2026-12-14
- z
"""


def test_changelog_sections_newer_than_version() -> None:
    got = [v for v, _ in fc.changelog_sections(CHANGELOG, "1.3.0")]
    assert got == ["2.0.0", "1.4.0"]
    assert fc.changelog_sections(CHANGELOG, "2.0.0") == []


def test_parse_version_rejects_non_semver() -> None:
    assert fc.parse_version("1.10.2") == (1, 10, 2)
    with pytest.raises(fc.FrameworkError):
        fc.parse_version("v1.2")


def test_workflow_pin_regex_matches_only_framework_workflows() -> None:
    pin = fc.workflow_pin_re("owner/fw")
    text = (
        "uses: owner/fw/.github/workflows/a.yml@" + SHA + "\n"
        "uses: Owner/FW/.github/workflows/b.yml@<FRAMEWORK_COMMIT_SHA>\n"
        "uses: actions/checkout@" + SHA + " # v7\n"
    )
    refs = [m.group("ref") for m in pin.finditer(text)]
    assert refs == [SHA, "<FRAMEWORK_COMMIT_SHA>"]


def test_load_manifest_validation(tmp_path: Path) -> None:
    good = {
        "repository": "r",
        "workflow_repository": "o/r",
        "track": "production",
        "prefix": "engineering-framework",
        "version": "1.4.0",
        "commit": SHA,
    }
    p = tmp_path / fc.MANIFEST_NAME
    p.write_text(json.dumps(good))
    assert fc.load_manifest(p)["commit"] == SHA
    for key, value in [("commit", "abc"), ("version", "latest"), ("track", "")]:
        p.write_text(json.dumps({**good, key: value}))
        with pytest.raises(fc.FrameworkError):
            fc.load_manifest(p)
