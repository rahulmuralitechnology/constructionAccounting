#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Framework Update Manager (framework Section 45.2). Standard library only.

Run in a consuming project's root, on a fresh update branch. It:

  1. fetches the framework `track` branch and resolves its exact commit SHA;
  2. stops if the project already uses that commit;
  3. merges the new framework into the subtree with `git subtree merge --squash`;
  4. updates `.engineering-framework.json` and, only when the framework's reusable workflows
     changed (2.7; `--repin-always` forces it), repins every reusable-workflow reference to the
     same commit and lets ci.yml be started by the update job, all in one commit; installs skills that are new in
     the framework version (customized project skills are kept);
  5. writes a migration report from the framework CHANGELOG (sections newer than the old
     version), the changed framework files, and a breaking-change flag (major version bump or
     a "Breaking" section).

It never pushes and never merges itself. The reusable workflow decides what happens next: with
auto-merge (the default since 2.7) a non-breaking update that changes no workflow file is
pushed, verified by the project's CI and merged with the default GITHUB_TOKEN; otherwise it
opens a pull request or an issue. Exit 0 in all non-error cases. Results go to stdout and, in
GitHub Actions, $GITHUB_OUTPUT: updated, old_version, new_version, new_commit, breaking,
workflows_changed.
"""

from __future__ import annotations

import argparse
import os
import re
import shutil

# Bandit: runs only the vendored framework's own installer with a fixed argv.
import subprocess  # nosec B404
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
import agent_files
from framework_common import (
    MANIFEST_NAME,
    FrameworkError,
    changelog_sections,
    git,
    load_manifest,
    parse_version,
    renamed,
    save_manifest,
    workflow_commit,
    workflow_files,
    workflow_pin_re,
)


def set_outputs(**values: str) -> None:
    for k, v in values.items():
        print(f"{k}={v}")
    if out := os.environ.get("GITHUB_OUTPUT"):
        with open(out, "a", encoding="utf-8") as fh:
            for k, v in values.items():
                fh.write(f"{k}={v}\n")


def migrate_repository_name(root: Path, manifest: dict[str, Any]) -> list[str]:
    """Move the manifest and workflow references from an old framework name (2.10 rename).

    GitHub Actions does not follow repository renames, so the `uses:` references must change.
    Returns the files changed; the caller then repins.
    """
    changed = []
    for key in ("repository", "workflow_repository"):
        value = str(manifest.get(key, ""))
        if renamed(value) != value:
            manifest[key] = renamed(value)
            changed.append(MANIFEST_NAME)
    for wf in workflow_files(root):
        text = wf.read_text(encoding="utf-8")
        new = renamed(text)
        if new != text:
            wf.write_text(new, encoding="utf-8")
            changed.append(str(wf.relative_to(root)))
    return sorted(set(changed))


def repin_workflows(root: Path, workflow_repository: str, commit: str) -> list[str]:
    pin_re = workflow_pin_re(workflow_repository)
    changed = []
    for wf in workflow_files(root):
        text = wf.read_text(encoding="utf-8")
        new = pin_re.sub(lambda m: m.group("prefix") + commit, text)
        if new != text:
            wf.write_text(new, encoding="utf-8")
            changed.append(str(wf.relative_to(root)))
    return changed


REUSABLE_DIR = ".github/workflows"


def workflows_changed(root: Path, old: str, new: str) -> bool:
    """True when the framework's reusable workflows differ between two framework commits.

    Unknown (old commit not in local history) counts as changed, so pins are never left stale.
    """
    try:
        git("cat-file", "-e", f"{old}^{{commit}}", cwd=root)
    except FrameworkError:
        return True
    # Bandit: fixed git argv, no shell.
    done = subprocess.run(  # nosec B603 B607
        ["git", "diff", "--quiet", old, new, "--", REUSABLE_DIR],
        cwd=root,
        check=False,
        capture_output=True,
    )
    return done.returncode != 0


_ON_BLOCK = re.compile(r"^on:\n", re.MULTILINE)
_PERMS = re.compile(r"^(?P<indent>[ ]+)issues: write.*$", re.MULTILINE)


def upgrade_callers(root: Path) -> list[str]:
    """Let tokenless updates run CI and merge (2.7): idempotent edits to the caller workflows.

    * ci.yml can be started by the update job (`workflow_dispatch`);
    * framework-update.yml grants `actions: write`, needed to start ci.yml and read its result.
    Runs only when the update repins, i.e. when workflow files are being changed anyway.
    """
    changed: list[str] = []
    wf_dir = root / ".github" / "workflows"
    ci = wf_dir / "ci.yml"
    if ci.is_file():
        text = ci.read_text(encoding="utf-8")
        if "workflow_dispatch" not in text and _ON_BLOCK.search(text):
            ci.write_text(
                _ON_BLOCK.sub("on:\n  workflow_dispatch:\n", text, count=1),
                encoding="utf-8",
            )
            changed.append(ci.relative_to(root).as_posix())
    upd = wf_dir / "framework-update.yml"
    if upd.is_file():
        text = upd.read_text(encoding="utf-8")
        m = _PERMS.search(text)
        if "actions: write" not in text and m:
            text = (
                text[: m.end()]
                + f"\n{m.group('indent')}actions: write # start ci.yml and read its result"
                + text[m.end() :]
            )
            upd.write_text(text, encoding="utf-8")
            changed.append(upd.relative_to(root).as_posix())
    return changed


NEW_CALLERS = (
    "merge-authority.yml",
)  # caller workflows added after a project connected


def install_missing_callers(
    root: Path, manifest: dict[str, Any], commit: str
) -> list[str]:
    """Install caller workflows a project does not have yet (2.11: merge-authority.yml),
    pinned like connect.sh does. Runs only when the update repins workflow files anyway."""
    prefix = str(manifest.get("prefix", "engineering-framework"))
    added = []
    for name in NEW_CALLERS:
        dest = root / ".github" / "workflows" / name
        src = root / prefix / "templates" / "github" / "workflows" / name
        if dest.exists() or not src.is_file():
            continue
        text = src.read_text(encoding="utf-8").replace("<FRAMEWORK_COMMIT_SHA>", commit)
        text = text.replace(
            "framework-scripts-dir: scripts", f"framework-scripts-dir: {prefix}/scripts"
        )
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(text, encoding="utf-8")
        added.append(dest.relative_to(root).as_posix())
    return added


def install_skills_from_new_version(root: Path, prefix: str, previous: Path) -> str:
    """Run the NEWLY merged framework's skill installer, so new skills reach the project.

    Uses the installer from the updated subtree (not this possibly older updater), and never
    overwrites customized skills. Returns its output for the migration report.
    """
    installer = root / prefix / "scripts" / "install_skills.py"
    source = root / prefix / "templates" / "skills"
    if not installer.is_file() or not source.is_dir():
        return "(this framework version has no skill installer)"
    cmd = [
        sys.executable,
        str(installer),
        "--project",
        str(root),
        "--source",
        str(source),
    ]
    if previous.is_dir():
        cmd += ["--previous", str(previous)]
    # Bandit: fixed argv to the vendored framework's own script, no shell.
    result = subprocess.run(cmd, check=False, capture_output=True, text=True)  # nosec B603
    if result.returncode != 0:
        raise FrameworkError(f"skill installation failed: {result.stderr.strip()}")
    return result.stdout.strip()


def sync_claude_md(root: Path, prefix: str) -> str:
    """Refresh CLAUDE.md with the NEW version's sync script (2.5+), so new rules arrive with it."""
    script = root / prefix / "scripts" / "claude_md.py"
    if not script.is_file():
        return "CLAUDE.md: unchanged (the new version has no claude_md.py)."
    # Bandit: fixed argv, the vendored script just merged in, no shell.
    done = subprocess.run(  # nosec B603
        [sys.executable, str(script), "--root", str(root)],
        check=False,
        capture_output=True,
        text=True,
    )
    if done.returncode != 0:
        raise FrameworkError(f"claude_md.py failed: {done.stderr.strip()}")
    return done.stdout.strip()


def build_report(
    *,
    root: Path,
    prefix: str,
    old: dict[str, str],
    new_version: str,
    new_commit: str,
    breaking: bool,
    sections: list[tuple[str, str]],
    diffstat: str,
    repinned: list[str],
    skills_log: str,
    claude_log: str = "",
) -> str:
    lines = [
        f"## Framework update: {old['version']} → {new_version}",
        "",
        f"- Previous commit: `{old['commit']}`",
        f"- New commit: `{new_commit}`",
        f"- Breaking change: **{'YES — review carefully, never auto-merge' if breaking else 'no'}**",
        f"- Workflows repinned: {', '.join(f'`{w}`' for w in repinned) or 'none (reusable workflows unchanged, so no file in .github/workflows changes)'}",
        "",
        "This pull request only updates the vendored framework, its version manifest and the",
        "reusable-workflow pins. It does not change application code. Use the migration steps",
        "below (Claude Code: follow the 'Framework updates' section of CLAUDE.md) to adapt the",
        "project, then let CI run every gate before merging.",
        "",
        "### Checklist",
        "- [ ] CI passed on this PR (all gates, including `framework-version`).",
        "- [ ] Changelog reviewed; applicable changes planned or applied.",
        "- [ ] Breaking changes (if any) migrated and approved by a maintainer.",
        "",
        "### Framework changelog since your version",
        "",
    ]
    lines += [text for _, text in sections] or [
        "_No changelog entries found for this range._"
    ]
    lines += [
        "",
        "### Claude Code skills (.claude/skills)",
        "",
        "Installed and updated skills come from the new framework version. Customized skills are",
        "kept as they are; compare them with the framework's templates/skills and merge by hand.",
        "",
        "```",
        skills_log or "(none)",
        "```",
        "",
        "### CLAUDE.md",
        "",
        "The framework and operating-mode sections are regenerated from the new version.",
        "Everything else in CLAUDE.md is the project's own and was not changed.",
        "",
        "```",
        claude_log or "(no change)",
        "```",
    ]
    lines += [
        "",
        "### Changed framework files",
        "",
        "```",
        diffstat or "(no file changes)",
        "```",
    ]
    return "\n".join(lines) + "\n"


def run(args: argparse.Namespace) -> int:
    root = args.root.resolve()
    manifest_path = root / MANIFEST_NAME
    manifest = load_manifest(manifest_path)
    prefix = manifest["prefix"]
    remote = args.remote or manifest["repository"]
    track = args.ref or manifest["track"]

    if git("status", "--porcelain", cwd=root):
        raise FrameworkError("working tree is not clean; commit or stash changes first")

    git("fetch", "--quiet", "--no-tags", remote, track, cwd=root)
    new_commit = git("rev-parse", "FETCH_HEAD^{commit}", cwd=root)
    if new_commit == manifest["commit"]:
        print(f"Framework is up to date ({manifest['version']} at {new_commit}).")
        set_outputs(
            updated="false",
            old_version=manifest["version"],
            new_version=manifest["version"],
            new_commit=new_commit,
            breaking="false",
            workflows_changed="false",
        )
        return 0

    new_version = git("show", f"{new_commit}:VERSION", cwd=root).strip()
    old_v, new_v = parse_version(manifest["version"]), parse_version(new_version)
    if new_v < old_v:
        raise FrameworkError(
            f"refusing to downgrade framework {manifest['version']} → {new_version}"
        )

    # Keep the PREVIOUS framework version's skills, so unmodified project skills can be updated.
    previous_skills = Path(tempfile.mkdtemp(prefix="framework-skills-")) / "skills"
    old_skills = root / prefix / "templates" / "skills"
    if old_skills.is_dir():
        shutil.copytree(old_skills, previous_skills)

    git(
        "subtree",
        "merge",
        f"--prefix={prefix}",
        "--squash",
        "-m",
        f"chore(framework): update {prefix}/ to {new_version} ({new_commit[:12]})",
        new_commit,
        cwd=root,
    )

    old = {"version": manifest["version"], "commit": manifest["commit"]}
    old_pins = workflow_commit(manifest)
    moved = migrate_repository_name(root, manifest)
    repin = (
        bool(moved)
        or args.repin_always
        or workflows_changed(root, old_pins, new_commit)
    )
    manifest.update(
        version=new_version,
        commit=new_commit,
        workflow_commit=new_commit if repin else old_pins,
        updated_utc=datetime.now(UTC).isoformat(timespec="seconds"),
    )
    save_manifest(manifest_path, manifest)
    repinned: list[str] = []
    if repin:
        repinned = repin_workflows(root, manifest["workflow_repository"], new_commit)
        repinned = sorted(
            set(repinned)
            | set(upgrade_callers(root))
            | set(install_missing_callers(root, manifest, new_commit))
        )
    skills_log = install_skills_from_new_version(root, prefix, previous_skills)
    claude_log = sync_claude_md(root, prefix)
    git("add", MANIFEST_NAME, *repinned, cwd=root)
    if (root / "CLAUDE.md").is_file():
        git("add", "CLAUDE.md", cwd=root)
    if (root / ".claude" / "skills").is_dir():
        git("add", ".claude/skills", cwd=root)
    if (root / ".claude" / "settings.json").is_file():
        git("add", ".claude/settings.json", cwd=root)
    if (root / "docs" / "agent-policy.yml").is_file():
        git("add", "docs/agent-policy.yml", cwd=root)
    agent_paths = [p for p in agent_files.managed_paths(root) if (root / p).exists()]
    if agent_paths:
        git("add", "--", *agent_paths, cwd=root)
    git(
        "commit",
        "--quiet",
        "-m",
        f"chore(framework): pin manifest and workflows to {new_version} ({new_commit[:12]})",
        cwd=root,
    )

    changelog_path = root / prefix / "CHANGELOG.md"
    changelog = (
        changelog_path.read_text(encoding="utf-8") if changelog_path.is_file() else ""
    )
    sections = changelog_sections(changelog, old["version"])
    breaking = new_v[0] > old_v[0] or any(
        "### breaking" in text.lower() for _, text in sections
    )
    try:
        diffstat = git("diff", "--stat", old["commit"], new_commit, cwd=root)
    except FrameworkError:
        diffstat = (
            "(previous framework commit not available locally; see the changelog)"
        )

    report = build_report(
        root=root,
        prefix=prefix,
        old=old,
        new_version=new_version,
        new_commit=new_commit,
        breaking=breaking,
        sections=sections,
        diffstat=diffstat,
        repinned=repinned,
        skills_log=skills_log,
        claude_log=claude_log,
    )
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(report, encoding="utf-8")
    print(report)
    set_outputs(
        updated="true",
        old_version=old["version"],
        new_version=new_version,
        new_commit=new_commit,
        breaking=str(breaking).lower(),
        workflows_changed=str(bool(repinned)).lower(),
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    ap.add_argument("--root", type=Path, default=Path("."))
    ap.add_argument(
        "--remote", help="framework repository URL or path (default: manifest)"
    )
    ap.add_argument("--ref", help="branch to track (default: manifest 'track')")
    ap.add_argument(
        "--repin-always",
        action="store_true",
        help="repin workflows to the new commit even if the reusable workflows did not change",
    )
    ap.add_argument("--report", type=Path, default=Path("framework-update-report.md"))
    args = ap.parse_args(argv)
    try:
        return run(args)
    except FrameworkError as exc:
        print(f"Framework update FAILED: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
