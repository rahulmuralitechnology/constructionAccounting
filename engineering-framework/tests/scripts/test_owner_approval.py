# SPDX-License-Identifier: Apache-2.0
"""2.3: a sole owner may approve their own C4 task where the profile allows it."""

from __future__ import annotations

from typing import Any

import approvals as apv


def gh(merged_by: str, permission: str, merged: bool = True) -> apv.Fetch:
    def fetch(path: str) -> Any:
        if "/collaborators/" in path:
            return {"permission": permission}
        if path.split("?")[0].endswith("/reviews"):
            return [{"user": {"login": "owner"}, "state": "APPROVED"}]
        if path.split("?")[0].endswith("/files"):
            return [{"filename": "docs/approvals.yml"}]
        return {
            "user": {"login": "owner"},
            "merged": merged,
            "merged_by": {"login": merged_by},
        }

    return fetch


def check(fetch: apv.Fetch, path: str = "docs/approvals.yml") -> list[str]:
    return apv.verify(fetch, "o/r", 5, "owner", path, owner=True)


def test_owner_who_merged_and_administers_is_verified() -> None:
    assert check(gh("owner", "admin")) == []


def test_owner_approval_needs_merge_by_the_owner() -> None:
    assert any("merged by" in p for p in check(gh("someone", "admin")))


def test_owner_approval_needs_admin() -> None:
    assert any("administrator" in p for p in check(gh("owner", "write")))


def test_owner_approval_needs_merged_pr() -> None:
    assert any("not merged" in p for p in check(gh("owner", "admin", merged=False)))


def test_owner_approval_must_record_in_file() -> None:
    assert any("did not change" in p for p in check(gh("owner", "admin"), "x.yml"))


def test_review_mode_still_rejects_self_approval() -> None:
    problems = apv.verify(gh("owner", "admin"), "o/r", 5, "owner", None)
    assert any("is the author" in p for p in problems)
