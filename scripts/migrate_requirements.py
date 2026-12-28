#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Convert a v1.4.x requirements table (docs/requirements.md) to docs/requirements.yml.

v1.5 spec, "Backward compatibility and migration" (AC-9). Standard library only.

    migrate_requirements.py [--input docs/requirements.md] [--output docs/requirements.yml]

What it decides, and what it leaves to a person:
  * Every requirement gets its category from the ID prefix and risk "medium" (SEC: "high").
    Risk is a guess; every entry says so in a "# REVIEW risk" comment.
  * FR, BR, AI and DEF use their category default evidence; nothing to decide.
  * NFR rows that mention coverage require `coverage`. Other NFR rows have no default
    evidence, so the output leaves `required: []` with a REVIEW comment. The file is then
    invalid until a person declares the evidence. This is deliberate: guessing would let
    the gate verify something nobody decided.
  * SEC rows were verified by scanners in v1.4.x. Rows whose text is about dependency
    vulnerabilities or static analysis keep those scanners as required evidence. Any other
    SEC row (authentication, authorization, crypto, ...) moves to the security default
    (integration_test or security_test) with a REVIEW comment: it will be PARTIAL until
    such tests exist, which is the point of v1.5.

Exit codes: 0 = written, nothing to review beyond risk; 2 = written, entries need a decision
(listed on stderr); 1 = error. The input file is left in place; delete it after review.
"""

from __future__ import annotations

import argparse
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

ID_RE = re.compile(r"^(BR|FR|NFR|SEC|AI|DEF)-\d{3,}$")
# 2.3: project prefixes such as AUTH-01 or LV-01 are kept as they are and declared in id_prefixes.
CUSTOM_ID_RE = re.compile(r"^([A-Z][A-Z0-9]{0,11})-\d{2,}$")
BUILTIN = {"BR", "FR", "NFR", "SEC", "AI", "DEF"}
SECURITY_PREFIX = re.compile(
    r"AUTH|SEC|PERM|ACL|RBAC|CRYPT|AUDIT|PRIV|SESS|IAM|LOGIN|TOKEN|GDPR|PII",
    re.IGNORECASE,
)


def custom_category(prefix: str, titles: list[str]) -> str:
    """Category for a project prefix: security if its name or most titles say so."""
    if SECURITY_PREFIX.search(prefix):
        return "security"
    sec = sum(bool(SECURITY_PREFIX.search(t)) for t in titles)
    return "security" if titles and sec * 2 > len(titles) else "functional"


DEPENDENCY_WORDS = re.compile(
    r"vulnerab|dependenc|audit|grype|cve|sca\b|supply.chain", re.IGNORECASE
)
SAST_WORDS = re.compile(
    r"\bsast\b|static.analysis|bandit|spotbugs|findsecbugs|semgrep", re.IGNORECASE
)
COVERAGE_WORDS = re.compile(r"coverage", re.IGNORECASE)


@dataclass
class Entry:
    rid: str
    title: str
    risk: str
    required: list[str] | None = None  # None = category default
    review: list[str] = field(default_factory=list)  # decisions a person must make


def parse_markdown(text: str) -> list[tuple[str, str, str]]:
    rows: list[tuple[str, str, str]] = []
    seen: set[str] = set()
    for line in text.splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        m = CUSTOM_ID_RE.fullmatch(cells[0]) if len(cells) >= 2 else None
        if m and (ID_RE.fullmatch(cells[0]) or m.group(1) not in BUILTIN):
            if cells[0] in seen:  # v1.4.3 kept the last row; keep that behaviour
                rows = [r for r in rows if r[0] != cells[0]]
            seen.add(cells[0])
            rows.append((cells[0], cells[1], cells[2] if len(cells) > 2 else ""))
    return rows


def classify(
    rid: str, title: str, verification: str, prefixes: dict[str, str] | None = None
) -> Entry:
    prefix = rid.split("-")[0]
    custom = (prefixes or {}).get(prefix)
    if custom == "security":
        prefix = "SEC"
    elif custom:
        prefix = "FR"
    text = f"{title} {verification}"
    if prefix == "SEC":
        entry = Entry(rid, title, "high")
        scanners = []
        if DEPENDENCY_WORDS.search(text):
            scanners.append("dependency_scan")
        if SAST_WORDS.search(text):
            scanners.append("sast")
        if scanners:
            entry.required = scanners
            entry.review.append(
                "confirm this requirement is about scanning, not a functional security control"
            )
        else:
            entry.review.append(
                "was verified by scanners in v1.4.x; now needs integration_test or "
                "security_test evidence (PARTIAL until those tests exist)"
            )
        return entry
    entry = Entry(rid, title, "medium")
    if prefix == "NFR":
        if COVERAGE_WORDS.search(text):
            entry.required = ["coverage"]
        else:
            entry.required = []
            entry.review.append(
                "declare the evidence that verifies this requirement "
                "(for example performance_test); the file is invalid until you do"
            )
    return entry


def quote(text: str) -> str:
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def render(prefixes: dict[str, str], entries: list[Entry], source: Path) -> str:
    lines = [
        f"# Migrated from {source.as_posix()} by scripts/migrate_requirements.py.",
        "# Review every '# REVIEW' comment, then delete the comments and the old Markdown file.",
        "# Spec: docs/specs/v1.5-technical-specification.md in the framework.",
        "schema_version: 1",
    ]
    if prefixes:
        lines.append("id_prefixes:")
        for k, v in sorted(prefixes.items()):
            lines.append(
                f"  {k}: {v}  # REVIEW category: guessed from the prefix and titles"
            )
    lines.append("requirements:")
    for e in entries:
        lines += [
            f"  - id: {e.rid}",
            f"    title: {quote(e.title)}",
            f"    risk: {e.risk}  # REVIEW risk: set by migration",
        ]
        for note in e.review:
            lines.append(f"    # REVIEW: {note}")
        if e.required is not None:
            lines += ["    verification:", f"      required: [{', '.join(e.required)}]"]
    return "\n".join(lines) + "\n"


def migrate(source: Path, target: Path, force: bool = False) -> list[Entry]:
    if not source.is_file():
        raise SystemExit(f"{source} not found")
    if target.exists() and not force:
        raise SystemExit(f"{target} exists; pass --force to overwrite")
    rows = parse_markdown(source.read_text(encoding="utf-8"))
    if not rows:
        raise SystemExit(f"no requirement IDs found in {source}")
    titles: dict[str, list[str]] = {}
    for rid, title, _ in rows:
        head = rid.split("-")[0]
        if head not in BUILTIN:
            titles.setdefault(head, []).append(title)
    prefixes = {k: custom_category(k, v) for k, v in titles.items()}
    entries = [classify(*row, prefixes) for row in rows]
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(render(prefixes, entries, source), encoding="utf-8")
    return entries


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    ap.add_argument("--input", type=Path, default=Path("docs/requirements.md"))
    ap.add_argument("--output", type=Path, default=Path("docs/requirements.yml"))
    ap.add_argument(
        "--force", action="store_true", help="overwrite an existing output file"
    )
    args = ap.parse_args(argv)
    entries = migrate(args.input, args.output, args.force)
    decisions = [(e.rid, note) for e in entries for note in e.review]
    print(f"Wrote {args.output} with {len(entries)} requirements.")
    if decisions:
        print(f"{len(decisions)} decision(s) need review:", file=sys.stderr)
        for rid, note in decisions:
            print(f"  {rid}: {note}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
