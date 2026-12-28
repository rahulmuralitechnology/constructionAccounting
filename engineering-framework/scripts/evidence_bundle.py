#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Assemble a CI evidence bundle (framework Sections 27.4 and 36). Standard library only.

Writes OUT_DIR containing:
  * a copy of each evidence file
  * manifest.json with SHA-256 and size of every file, tool versions and run metadata
  * evidence-bundle.zip containing all of the above (the attestation subject)

Run metadata comes from the GitHub Actions environment when present (repository,
workflow, run ID and attempt, commit, ref, event). github.actor is recorded under
"unverified_metadata": it is the account that triggered the run as reported by the
CI platform. It is not an independently verified human identity, and a signed
attestation over this bundle does not prove who the person was.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil

# Bandit: only fixed git commands.
import subprocess  # nosec B404
import sys
import zipfile
from datetime import UTC, datetime
from pathlib import Path

ZIP_NAME = "evidence-bundle.zip"


def git(*args: str) -> str:
    try:
        cmd = ["git", *args]
        # Bandit: fixed git argv, no shell, no user-controlled input.
        result = subprocess.run(cmd, check=True, capture_output=True, text=True)  # nosec B603
        return result.stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def run_metadata() -> dict[str, str | None]:
    env = os.environ.get
    server, repo, run_id = (
        env("GITHUB_SERVER_URL"),
        env("GITHUB_REPOSITORY"),
        env("GITHUB_RUN_ID"),
    )
    return {
        "platform": "github-actions" if env("GITHUB_ACTIONS") == "true" else "local",
        "repository": repo,
        "workflow": env("GITHUB_WORKFLOW"),
        "workflow_ref": env("GITHUB_WORKFLOW_REF"),
        "job": env("GITHUB_JOB"),
        "run_id": run_id,
        "run_attempt": env("GITHUB_RUN_ATTEMPT"),
        "run_url": f"{server}/{repo}/actions/runs/{run_id}"
        if server and repo and run_id
        else None,
        "event": env("GITHUB_EVENT_NAME"),
        "commit": env("GITHUB_SHA") or git("rev-parse", "HEAD"),
        "ref": env("GITHUB_REF_NAME") or git("rev-parse", "--abbrev-ref", "HEAD"),
        "runner_os": env("RUNNER_OS"),
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    ap.add_argument("--out", required=True, type=Path, help="output directory")
    ap.add_argument("--name", required=True, help="bundle name, e.g. python-gates")
    ap.add_argument("--tool", action="append", default=[], metavar="NAME=VERSION")
    ap.add_argument("files", nargs="+", type=Path)
    args = ap.parse_args(argv)

    missing = [str(f) for f in args.files if not f.is_file()]
    if missing:
        raise SystemExit("Missing evidence files: " + ", ".join(missing))
    names = [f.name for f in args.files]
    if len(names) != len(set(names)) or "manifest.json" in names or ZIP_NAME in names:
        raise SystemExit(
            "Evidence file names must be unique and not manifest.json or the zip name"
        )

    args.out.mkdir(parents=True, exist_ok=True)
    entries = []
    for f in args.files:
        dest = args.out / f.name
        shutil.copy2(f, dest)
        entries.append(
            {
                "file": f.name,
                "source": str(f),
                "sha256": sha256(dest),
                "bytes": dest.stat().st_size,
            }
        )

    manifest = {
        "schema": "mse-framework/evidence-manifest/v2",
        "bundle": args.name,
        "generated_utc": datetime.now(UTC).isoformat(timespec="seconds"),
        "run": run_metadata(),
        "unverified_metadata": {
            "github_actor": os.environ.get("GITHUB_ACTOR"),
            "triggering_actor": os.environ.get("GITHUB_TRIGGERING_ACTOR"),
            "note": (
                "Account names reported by the CI platform. Not an independently verified "
                "human identity; the attestation proves the workflow and commit that produced "
                "this bundle, not who the person was."
            ),
        },
        "tools": dict(t.partition("=")[::2] for t in args.tool),
        "files": entries,
    }
    manifest_path = args.out / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    zip_path = args.out / ZIP_NAME
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name in [*names, "manifest.json"]:
            info = zipfile.ZipInfo(
                name, date_time=(1980, 1, 1, 0, 0, 0)
            )  # stable timestamps
            info.compress_type = zipfile.ZIP_DEFLATED
            zf.writestr(info, (args.out / name).read_bytes())

    print(json.dumps(manifest, indent=2))
    print(f"\nBundle: {zip_path} sha256={sha256(zip_path)}")
    if out := os.environ.get("GITHUB_OUTPUT"):
        with open(out, "a", encoding="utf-8") as fh:
            fh.write(f"bundle-path={zip_path}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
