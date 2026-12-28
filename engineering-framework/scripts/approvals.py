#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Verify approvals against GitHub pull-request reviews (2.0, governance).

An approval (a waiver in requirements.yml, or a task approval in docs/approvals.yml) names
`approved_by` (a GitHub login) and `pull_request` (a number). It counts only if, on GitHub:

  * the pull request is merged;
  * the approver's latest review on it is APPROVED;
  * the approver is not the pull request's author;
  * the pull request changed the file that records the approval;
  * at least N distinct people other than the author approved it (N from the profile's
    `approvers_required`; enterprise-regulated requires 2).

Owner approval (2.3, task approvals only, `method: owner`): where the profile sets
`owner_task_approval: true`, a sole owner may approve their own C4 task. It counts only if the
pull request is merged, changed the approvals file, and was merged by `approved_by`, who must
have admin rights on the repository. Waivers never accept this.

    approvals.py verify --pull-request 42 --approved-by reviewer-1 --path docs/requirements.yml
                        [--repo owner/name] [--approvers-required 1]

Needs GITHUB_TOKEN (read access to pull requests) and GITHUB_REPOSITORY or --repo.
Standard library only.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
from collections.abc import Callable
from typing import Any

API = "https://api.github.com"
Fetch = Callable[[str], Any]


class ApprovalError(Exception):
    """Approvals cannot be checked (no token, API error)."""


def github_fetch(token: str, api: str = API) -> Fetch:
    def fetch(path: str) -> Any:
        if not path.startswith("/"):
            raise ApprovalError(f"bad API path {path!r}")
        req = urllib.request.Request(
            api + path,
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:  # nosec B310
                return json.loads(resp.read().decode("utf-8"))
        except OSError as exc:
            raise ApprovalError(f"GitHub API {path}: {exc}") from exc

    return fetch


def fetch_from_env(repo: str | None = None) -> tuple[Fetch, str]:
    token = os.environ.get("GITHUB_TOKEN")
    repo = repo or os.environ.get("GITHUB_REPOSITORY")
    if not token or not repo:
        raise ApprovalError(
            "GITHUB_TOKEN and GITHUB_REPOSITORY are needed to verify approvals"
        )
    # GitHub Actions sets GITHUB_API_URL (also how GitHub Enterprise Server is reached).
    api = os.environ.get("GITHUB_API_URL", API).rstrip("/")
    if not api.startswith(("https://", "http://127.0.0.1", "http://localhost")):
        raise ApprovalError(f"GITHUB_API_URL must be https (got {api!r})")
    return github_fetch(token, api), repo


def latest_states(reviews: list[dict[str, Any]]) -> dict[str, str]:
    """Each reviewer's latest decisive review state (comments do not change a decision)."""
    states: dict[str, str] = {}
    for r in reviews:
        login = (r.get("user") or {}).get("login")
        state = r.get("state")
        if login and state in ("APPROVED", "CHANGES_REQUESTED", "DISMISSED"):
            states[login] = state
    return states


def verify(
    fetch: Fetch,
    repo: str,
    pull_request: int,
    approved_by: str,
    path: str | None = None,
    approvers_required: int = 1,
    owner: bool = False,
) -> list[str]:
    """Problems with the approval; an empty list means it is verified."""
    where = f"PR #{pull_request}"
    if owner:
        return verify_owner(fetch, repo, pull_request, approved_by, path)
    try:
        pr = fetch(f"/repos/{repo}/pulls/{pull_request}")
        reviews = fetch(f"/repos/{repo}/pulls/{pull_request}/reviews?per_page=100")
        files = (
            fetch(f"/repos/{repo}/pulls/{pull_request}/files?per_page=100")
            if path
            else []
        )
    except ApprovalError as exc:
        return [f"{where}: {exc}"]
    problems = []
    author = (pr.get("user") or {}).get("login")
    if not pr.get("merged"):
        problems.append(f"{where} is not merged")
    approvers = {u for u, s in latest_states(reviews).items() if s == "APPROVED"} - {
        author
    }
    if approved_by == author:
        problems.append(f"{where}: {approved_by} is the author and cannot approve it")
    elif approved_by not in approvers:
        problems.append(f"{where}: no current APPROVED review by {approved_by}")
    if len(approvers) < approvers_required:
        problems.append(
            f"{where}: {len(approvers)} approver(s) other than the author; {approvers_required} required"
        )
    if path and path not in {f.get("filename") for f in files}:
        problems.append(
            f"{where} did not change {path}, where the approval is recorded"
        )
    return problems


def verify_owner(
    fetch: Fetch, repo: str, pull_request: int, approved_by: str, path: str | None
) -> list[str]:
    """Owner approval: merged by approved_by, who administers the repository."""
    where = f"PR #{pull_request}"
    try:
        pr = fetch(f"/repos/{repo}/pulls/{pull_request}")
        perm = fetch(f"/repos/{repo}/collaborators/{approved_by}/permission")
        files = (
            fetch(f"/repos/{repo}/pulls/{pull_request}/files?per_page=100")
            if path
            else []
        )
    except ApprovalError as exc:
        return [f"{where}: {exc}"]
    problems = []
    if not pr.get("merged"):
        problems.append(f"{where} is not merged")
    merged_by = (pr.get("merged_by") or {}).get("login")
    if merged_by != approved_by:
        problems.append(
            f"{where}: merged by {merged_by}, not by the owner {approved_by}"
        )
    if (perm or {}).get("permission") != "admin":
        problems.append(f"{where}: {approved_by} is not an administrator of {repo}")
    if path and path not in {f.get("filename") for f in files}:
        problems.append(
            f"{where} did not change {path}, where the approval is recorded"
        )
    return problems


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    sub = ap.add_subparsers(dest="command", required=True)
    v = sub.add_parser("verify")
    v.add_argument("--pull-request", type=int, required=True)
    v.add_argument("--approved-by", required=True)
    v.add_argument("--path")
    v.add_argument("--repo")
    v.add_argument("--approvers-required", type=int, default=1)
    args = ap.parse_args(argv)
    try:
        fetch, repo = fetch_from_env(args.repo)
    except ApprovalError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    problems = verify(
        fetch,
        repo,
        args.pull_request,
        args.approved_by,
        args.path,
        args.approvers_required,
    )
    for p in problems:
        print(f"ERROR: {p}", file=sys.stderr)
    if not problems:
        print(f"Verified: {args.approved_by} approved PR #{args.pull_request}.")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
