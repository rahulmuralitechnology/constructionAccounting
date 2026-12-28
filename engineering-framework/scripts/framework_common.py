# SPDX-License-Identifier: Apache-2.0
"""Shared helpers for the framework version manifest (framework Section 45.1). Standard library only.

A consuming project records which framework version it uses in `.engineering-framework.json`:

    {
      "repository": "https://github.com/<owner>/<repo>.git",   # where updates come from
      "workflow_repository": "<owner>/<repo>",                  # prefix of reusable workflow refs
      "track": "production",                                    # branch watched for updates
      "prefix": "engineering-framework",                        # Git subtree directory
      "version": "1.4.0",                                       # framework VERSION at `commit`
      "commit": "<40-character SHA>",                           # exact framework commit in use
      "workflow_commit": "<40-character SHA>",                  # commit the workflow pins name
      "update_policy": "pull-request"                           # updates arrive only as PRs
    }

The vendored subtree and this manifest always name the same framework commit. The reusable-
workflow pins name `workflow_commit` (default: `commit`): an update repins them only when the
framework's reusable workflows changed, so most updates touch no file in .github/workflows and
can be applied with the default GITHUB_TOKEN (2.7). scripts/framework_check.py enforces both.
"""

from __future__ import annotations

import json
import re

# Bandit: only fixed git commands with argument lists, never a shell.
import subprocess  # nosec B404
from pathlib import Path
from typing import Any

MANIFEST_NAME = ".engineering-framework.json"
REQUIRED_KEYS = (
    "repository",
    "workflow_repository",
    "track",
    "prefix",
    "version",
    "commit",
)
SHA_RE = re.compile(r"^[0-9a-f]{40}$")
VERSION_RE = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")
CHANGELOG_HEADING_RE = re.compile(r"^## \[(\d+\.\d+\.\d+)\]", re.MULTILINE)


class FrameworkError(Exception):
    """A manifest, version or repository problem that should stop the run."""


def git(*args: str, cwd: Path | None = None) -> str:
    cmd = ["git", *args]
    # Bandit: fixed git argv, no shell.
    result = subprocess.run(cmd, check=False, cwd=cwd, capture_output=True, text=True)  # nosec B603
    if result.returncode != 0:
        raise FrameworkError(f"git {' '.join(args)} failed: {result.stderr.strip()}")
    return result.stdout.strip()


def load_manifest(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise FrameworkError(f"cannot read manifest {path}: {exc}") from exc
    if not isinstance(data, dict):
        raise FrameworkError(f"manifest {path} must be a JSON object")
    missing = [k for k in REQUIRED_KEYS if not data.get(k)]
    if missing:
        raise FrameworkError(f"manifest {path} is missing: {', '.join(missing)}")
    if not SHA_RE.match(str(data["commit"])):
        raise FrameworkError("manifest 'commit' must be a full 40-character commit SHA")
    parse_version(str(data["version"]))
    return data


def dumps_json(data: Any, width: int = 80) -> str:
    """JSON as Prettier prints it: objects expanded, arrays inline when they fit in `width`.

    Projects check formatting with `prettier --check .`, which includes the manifest and
    .claude/settings.json, so every script writes them through this.
    """

    def emit(value: Any, indent: int, used: int) -> str:
        pad = " " * (indent + 2)
        if isinstance(value, dict) and value:
            items = [
                f"{pad}{json.dumps(k)}: {emit(v, indent + 2, len(pad) + len(json.dumps(k)) + 2)}"
                for k, v in value.items()
            ]
            return "{\n" + ",\n".join(items) + "\n" + " " * indent + "}"
        if isinstance(value, list) and value:
            inline = "[" + ", ".join(emit(v, indent + 2, 0) for v in value) + "]"
            if "\n" not in inline and used + len(inline) + 1 <= width:
                return inline
            return (
                "[\n"
                + ",\n".join(pad + emit(v, indent + 2, len(pad)) for v in value)
                + "\n"
                + " " * indent
                + "]"
            )
        return json.dumps(value, ensure_ascii=False)

    return emit(data, 0, 0) + "\n"


def save_manifest(path: Path, data: dict[str, Any]) -> None:
    path.write_text(dumps_json(data), encoding="utf-8")


def parse_version(text: str) -> tuple[int, int, int]:
    m = VERSION_RE.match(text.strip())
    if not m:
        raise FrameworkError(f"not a MAJOR.MINOR.PATCH version: {text!r}")
    return int(m.group(1)), int(m.group(2)), int(m.group(3))


def workflow_pin_re(workflow_repository: str) -> re.Pattern[str]:
    """Matches `uses: <owner>/<repo>/.github/workflows/<file>@<ref>`; group 'ref' is the ref."""
    return re.compile(
        r"(?P<prefix>uses:\s*"
        + re.escape(workflow_repository)
        + r"/\.github/workflows/[^@\s]+@)"
        r"(?P<ref>[^\s#]+)",
        re.IGNORECASE,
    )


def workflow_files(root: Path) -> list[Path]:
    wf = root / ".github" / "workflows"
    return sorted([*wf.glob("*.yml"), *wf.glob("*.yaml")]) if wf.is_dir() else []


def last_subtree_split(root: Path, prefix: str) -> str | None:
    """Framework commit recorded by the most recent `git subtree add/merge --squash`."""
    body = git(
        "log",
        "-1",
        "--format=%B",
        "--fixed-strings",
        f"--grep=git-subtree-dir: {prefix}",
        cwd=root,
    )
    m = re.search(r"git-subtree-split:\s*([0-9a-f]{40})", body)
    return m.group(1) if m else None


def changelog_sections(changelog: str, after: str) -> list[tuple[str, str]]:
    """Return (version, text) for CHANGELOG sections newer than `after`, newest first."""
    floor = parse_version(after)
    heads = list(CHANGELOG_HEADING_RE.finditer(changelog))
    out = []
    for i, h in enumerate(heads):
        end = heads[i + 1].start() if i + 1 < len(heads) else len(changelog)
        if parse_version(h.group(1)) > floor:
            out.append((h.group(1), changelog[h.start() : end].strip()))
    return out


def workflow_commit(manifest: dict[str, Any]) -> str:
    """The framework commit the reusable-workflow pins must name (2.7+; older: `commit`)."""
    return str(manifest.get("workflow_commit") or manifest["commit"])


# Earlier names of the framework repository (2.10 renamed it). An update moves a project from
# an old name to the new one in its manifest and workflow references, once.
RENAMED_REPOSITORIES = {
    "rahulmuralitechnology/master_software_engineering_framework": (
        "rahulmuralitechnology/engineering-framework"
    ),
}


def renamed(name_or_url: str) -> str:
    """Return the value with an old framework repository name replaced by the current one."""
    out = name_or_url
    for old, new in RENAMED_REPOSITORIES.items():
        out = re.sub(re.escape(old), new, out, flags=re.IGNORECASE)
    return out
