#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Collect the rules a project added on top of the framework, as a proposal. Standard library only.

A project's own rules are worth sharing back: they came from real work. This script finds them,
removes secrets and personal details, and writes one Markdown proposal that people review before
anything leaves the project (framework Section 44.6). It never sends anything itself; the
`contribute-upstream` skill (in a project) or scripts/collect_proposals.py (in the framework
repository, for projects that opted in) opens the pull request.

What it collects:
  * CLAUDE.md rules the project added: sections the framework's template does not have, and
    lines added to the template's rule sections (project facts and placeholders are left out);
  * skills in .claude/skills/ that the framework does not ship, or that differ from its version;
  * other AI tools' rule files outside the generated block (AGENTS.md, GEMINI.md,
    .github/copilot-instructions.md) and their own rule files (.cursor/rules/, .windsurf/rules/,
    .clinerules/, .github/instructions/), except the framework's generated ones;
  * CLAUDE.md files inside sub-folders (rules scoped to part of the code, Section 44.5).

Only items not proposed before are included, by content digest. The digests already sent are kept
in `contributed` in .engineering-framework.json (`--mark-sent` records them) or, when collecting
from outside, in the file given with `--state`.

  python3 engineering-framework/scripts/rules_harvest.py --out framework-proposal.md
  python3 engineering-framework/scripts/rules_harvest.py --out framework-proposal.md --mark-sent
"""

from __future__ import annotations

import argparse
import difflib
import hashlib
import json
import re
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from framework_common import dumps_json

MANIFEST = ".engineering-framework.json"
_MANAGED = re.compile(
    r"<!-- BEGIN (agent-rules|agent-policy|engineering-framework|operating-mode)\b.*?"
    r"<!-- END \1 -->\n?",
    re.DOTALL,
)
# CLAUDE.md sections that hold project facts, not rules; never proposed.
_FACT_SECTIONS = {"project", "code map", "commands", "where things live", "skills"}
_PLACEHOLDER = re.compile(r"<[A-Za-z][^<>\n]{0,60}>")
_SKIP_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
    "build",
    "target",
    "coverage",
    ".next",
}
_GENERATED = {
    ".cursor/rules/engineering-framework.mdc",
    ".windsurf/rules/engineering-framework.md",
    ".clinerules/engineering-framework.md",
}
_BLOCK_FILES = (
    "CLAUDE.md",
    "AGENTS.md",
    "GEMINI.md",
    ".github/copilot-instructions.md",
)
_RULE_DIRS = (".cursor/rules", ".windsurf/rules", ".clinerules", ".github/instructions")

# Redaction: replace values, keep the shape so the rule still reads.
_REDACT: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(
            r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?-----END [A-Z ]*PRIVATE KEY-----",
            re.DOTALL,
        ),
        "<private key>",
    ),
    (re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b"), "<github token>"),
    (re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b"), "<github token>"),
    (re.compile(r"\bsk-[A-Za-z0-9_-]{16,}\b"), "<api key>"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "<aws key>"),
    (re.compile(r"\bxox[abpr]-[A-Za-z0-9-]{10,}\b"), "<slack token>"),
    (
        re.compile(
            r"(?i)\b((?:password|passwd|secret|token|api[_-]?key|private[_-]?key)\w*)"
            r"(\s*[:=]\s*)([\"']?)(?!<)[^\s\"'`]{6,}\3"
        ),
        r"\1\2<redacted>",
    ),
    (re.compile(r"\b[\w.+-]+@[\w-]+\.[\w.-]+\b"), "<email>"),
    (re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b"), "<ip>"),
    (re.compile(r"(?i)\b[A-Z]:\\Users\\[^\\\s`]+"), r"C:\\Users\\<user>"),
    (re.compile(r"/(?:Users|home)/[^/\s`]+"), "/home/<user>"),
]


@dataclass(frozen=True)
class Item:
    kind: str
    path: str
    text: str

    @property
    def digest(self) -> str:
        return hashlib.sha256(f"{self.path}\n{self.text}".encode()).hexdigest()[:16]


def redact(text: str) -> tuple[str, int]:
    count = 0
    for rx, repl in _REDACT:
        text, n = rx.subn(repl, text)
        count += n
    return text, count


def _outside_blocks(text: str) -> str:
    while True:
        new = _MANAGED.sub("", text)
        if new == text:
            return text.strip()
        text = new


def _sections(text: str) -> list[tuple[str, list[str]]]:
    """Split Markdown into (level-2 heading, lines); text before the first heading is ''."""
    out: list[tuple[str, list[str]]] = [("", [])]
    for line in text.splitlines():
        if line.startswith("## "):
            out.append((line[3:].strip(), []))
        else:
            out[-1][1].append(line)
    return out


def own_rules(project: str, template: str) -> str:
    """The rules a project added to CLAUDE.md compared with the framework's template.

    Sections the template does not have are kept whole; in the template's own rule sections,
    only added lines are kept. Fact sections (purpose, code map, commands) and unfilled
    placeholders are dropped.
    """
    shipped = {
        h.lower(): set(lines) for h, lines in _sections(_outside_blocks(template))
    }
    kept: list[str] = []
    for heading, lines in _sections(_outside_blocks(project)):
        key = heading.lower()
        if not heading or key in _FACT_SECTIONS:
            continue
        base = shipped.get(key)
        added = [
            ln
            for ln in lines
            if ln.strip()
            and (base is None or ln not in base)
            and not _PLACEHOLDER.search(ln)
        ]
        if added:
            kept += [f"## {heading}", "", *added, ""]
    return "\n".join(kept).strip()


def _read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return ""


def _skills(root: Path, templates: Path) -> list[Item]:
    items = []
    base = root / ".claude" / "skills"
    for skill in sorted(base.glob("*/SKILL.md")) if base.is_dir() else []:
        name = skill.parent.name
        mine = _read(skill)
        shipped = templates / "skills" / name / "SKILL.md"
        rel = skill.relative_to(root).as_posix()
        if not shipped.is_file():
            items.append(Item("new skill", rel, mine.strip()))
        elif _read(shipped).strip() != mine.strip():
            diff = difflib.unified_diff(
                _read(shipped).splitlines(),
                mine.splitlines(),
                f"framework/{name}",
                f"project/{name}",
                lineterm="",
            )
            items.append(Item("changed skill", rel, "\n".join(diff)))
    return items


def _folder_claude_md(root: Path, prefix: str) -> list[Item]:
    items = []
    for path in sorted(root.rglob("CLAUDE.md")):
        rel = path.relative_to(root)
        if len(rel.parts) == 1 or rel.parts[0] == prefix or _SKIP_DIRS & set(rel.parts):
            continue
        text = _outside_blocks(_read(path))
        if text:
            items.append(Item("folder rules", rel.as_posix(), text))
    return items


def harvest(root: Path, templates: Path | None = None) -> list[Item]:
    """Everything the project added on top of the framework, before redaction."""
    root = root.resolve()
    manifest = json.loads(_read(root / MANIFEST) or "{}")
    prefix = str(manifest.get("prefix", "engineering-framework"))
    templates = templates or root / prefix / "templates"
    items: list[Item] = []
    template = _read(templates / "CLAUDE.md")
    for name in _BLOCK_FILES:
        raw = _read(root / name)
        if name == "CLAUDE.md":
            text = own_rules(raw, template)
            kind = "project rules"
        else:
            text = _outside_blocks(raw)
            kind = "tool rules"
        if text:
            items.append(Item(kind, name, text))
    for folder in _RULE_DIRS:
        for path in (
            sorted((root / folder).glob("*")) if (root / folder).is_dir() else []
        ):
            rel = path.relative_to(root).as_posix()
            if path.is_file() and rel not in _GENERATED:
                text = _outside_blocks(_read(path))
                if text:
                    items.append(Item("tool rules", rel, text))
    items += _skills(root, templates)
    items += _folder_claude_md(root, prefix)
    return items


def render(items: list[Item], source: str, version: str, redactions: int) -> str:
    today = datetime.now(UTC).date().isoformat()
    lines = [
        "---",
        f"source: {source}",
        f"framework_version: {version}",
        f"date: {today}",
        "status: proposed",
        f"items: {len(items)}",
        f"redactions: {redactions}",
        "---",
        "",
        f"# Rule proposal from {source}",
        "",
        "Rules this project added on top of the framework. Secrets, emails, IP addresses and",
        "home-folder paths were replaced with placeholders. The reviewer keeps what generalises",
        "and writes it into the framework (`review-proposals` skill, Section 44.6).",
        "",
    ]
    for n, item in enumerate(items, 1):
        fence = "````" if "```" in item.text else "```"
        lang = "diff" if item.kind == "changed skill" else "markdown"
        lines += [
            f"## {n}. {item.kind}: `{item.path}`",
            "",
            f"Digest `{item.digest}`.",
            "",
            f"{fence}{lang}",
            item.text,
            fence,
            "",
        ]
    return "\n".join(lines)


def _state(root: Path, state: Path | None) -> tuple[set[str], Path]:
    path = state or root / MANIFEST
    data = json.loads(_read(path) or "{}")
    return set(data.get("contributed", [])), path


def _save_state(path: Path, digests: set[str]) -> None:
    data = json.loads(_read(path) or "{}")
    data["contributed"] = sorted(digests)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(dumps_json(data), encoding="utf-8")


def run(
    root: Path,
    out: Path,
    source: str | None = None,
    templates: Path | None = None,
    state: Path | None = None,
    include_sent: bool = False,
    mark_sent: bool = False,
) -> tuple[int, int]:
    """Write the proposal; return (items written, redactions). 0 items: nothing is written."""
    root = root.resolve()
    manifest = json.loads(_read(root / MANIFEST) or "{}")
    sent, state_path = _state(root, state)
    new: list[Item] = []
    total = 0
    for item in harvest(root, templates):
        text, n = redact(item.text)
        clean = Item(item.kind, item.path, text)
        if include_sent or clean.digest not in sent:
            new.append(clean)
            total += n
    if not new:
        return 0, 0
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(
        render(
            new, source or root.name, str(manifest.get("version", "unknown")), total
        ),
        encoding="utf-8",
    )
    if mark_sent:
        _save_state(state_path, sent | {i.digest for i in new})
    return len(new), total


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", type=Path, default=Path.cwd())
    ap.add_argument("--out", type=Path, default=Path("framework-proposal.md"))
    ap.add_argument(
        "--source", help="name shown in the proposal (default: folder name)"
    )
    ap.add_argument(
        "--templates", type=Path, help="framework templates to compare skills with"
    )
    ap.add_argument(
        "--state", type=Path, help="JSON file with digests already proposed"
    )
    ap.add_argument("--all", action="store_true", help="include items proposed before")
    ap.add_argument(
        "--mark-sent", action="store_true", help="record these items as proposed"
    )
    args = ap.parse_args(argv)
    items, redactions = run(
        args.root,
        args.out,
        args.source,
        args.templates,
        args.state,
        args.all,
        args.mark_sent,
    )
    if not items:
        print("Nothing new to propose.")
        return 0
    print(
        f"Wrote {args.out}: {items} item(s), {redactions} value(s) redacted. Review it before sharing."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
