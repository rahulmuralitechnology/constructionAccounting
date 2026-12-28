#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Structured requirements: load, validate and resolve contracts (v1.5 spec, PR 2).

Reads `docs/requirements.yml` (schema_version 1) and checks it against the rules in
docs/specs/v1.5-technical-specification.md ("Traceability data model", "Assurance rules").
The JSON Schema in schemas/requirements.schema.json describes the same structure for
editors; this module is the authority and enforces the cross-field rules a JSON Schema
cannot express (prefix/category agreement, contradictions, waiver completeness).

Contracts: `required` and `any_of` together are the requirement's own contract. If both
are absent or empty (including `verification: {}` or a block with only `supporting`), the
category default applies in full; supporting evidence is added, never substituted.

Waivers: this module checks a waiver's structure only. `approved_by` being a well-formed
GitHub login says nothing about authority; the traceability gate verifies the approval
against the pull request review (spec: "Waiver approval and identity").

A Markdown table (`docs/requirements.md`, v1.4.x) is still accepted in compatibility
mode: categories come from the ID prefix, risk is unknown, and `legacy` is set so the
traceability engine applies the v1.4.3 outcome rules with a deprecation warning.

Usage:  requirements_model.py <requirements.yml|requirements.md>   (exit 1 on any error)
"""

from __future__ import annotations

import argparse
import datetime as dt
import functools
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

SCHEMA_VERSION = 1

ID_RE = re.compile(r"^(BR|FR|NFR|SEC|AI|DEF)-\d{3,}$")
ID_IN_TEXT_RE = re.compile(r"\b(?:BR|FR|NFR|SEC|AI|DEF)-\d{3,}\b")
# 2.3: projects may declare their own prefixes (id_prefixes: {AUTH: security, LV: functional}).
# Such IDs need two or more digits (AUTH-01). Built-in prefixes keep three or more.
PREFIX_RE = re.compile(r"^[A-Z][A-Z0-9]{0,11}$")
ANY_ID_RE = re.compile(r"^([A-Z][A-Z0-9]{0,11})-(\d{2,})$")


def id_text_regex(prefixes: dict[str, str] | None = None) -> re.Pattern[str]:
    """Regex that finds requirement IDs in text: built-in prefixes plus the declared ones."""
    extra = sorted(prefixes or {}, key=len, reverse=True)
    if not extra:
        return ID_IN_TEXT_RE
    alt = "|".join(re.escape(x) for x in extra)
    return re.compile(rf"\b(?:(?:BR|FR|NFR|SEC|AI|DEF)-\d{{3,}}|(?:{alt})-\d{{2,}})\b")


@functools.lru_cache(maxsize=8)
def project_id_regex(root: Path) -> re.Pattern[str]:
    """ID regex for a project directory, from docs/requirements.yml's id_prefixes if any.

    Never fails: without PyYAML or a readable file it falls back to the built-in prefixes.
    """
    path = root / "docs" / "requirements.yml"
    try:
        import yaml

        data = (
            yaml.safe_load(path.read_text(encoding="utf-8")) if path.is_file() else {}
        )
    except Exception:  # noqa: BLE001 - discovery tools must never fail on this
        return ID_IN_TEXT_RE
    prefixes = data.get("id_prefixes") if isinstance(data, dict) else None
    if not isinstance(prefixes, dict):
        return ID_IN_TEXT_RE
    return id_text_regex(
        {
            k: v
            for k, v in prefixes.items()
            if isinstance(k, str) and PREFIX_RE.fullmatch(k)
        }
    )


GITHUB_LOGIN_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")

PREFIX_CATEGORY = {
    "BR": "business",
    "FR": "functional",
    "NFR": "non_functional",
    "SEC": "security",
    "AI": "ai",
    "DEF": "defect",
}
RISKS = ("low", "medium", "high", "critical")

VERIFICATION_TYPES = frozenset(
    {
        "unit_test",
        "integration_test",
        "functional_test",
        "e2e_test",
        "regression_test",
        "security_test",
        "acceptance_test",
        "evaluation",
    }
)
TECHNICAL_TYPES = frozenset(
    {"coverage", "sast", "dependency_scan", "secret_scan", "performance_test"}
)
GOVERNANCE_TYPES = frozenset({"document", "approval", "adr"})
EVIDENCE_TYPES = VERIFICATION_TYPES | TECHNICAL_TYPES | GOVERNANCE_TYPES

# Category defaults (spec: "Assurance rules" -> "Category mapping"). Each inner tuple is
# an any_of group: at least one type in it must pass. Empty = must be declared.
CATEGORY_DEFAULTS: dict[str, tuple[tuple[str, ...], ...]] = {
    "business": (("acceptance_test", "e2e_test"),),
    "functional": (("unit_test", "integration_test"),),
    "non_functional": (),
    "security": (("integration_test", "security_test"),),
    "ai": (("evaluation",),),
    "defect": (("regression_test",),),
}

TOP_KEYS = {"schema_version", "requirements", "profile", "id_prefixes"}
PROFILES_DIR = Path(__file__).resolve().parent.parent / "profiles"
DEFAULT_POLICY: dict[str, Any] = {
    "partial_blocking_risks": ["high", "critical"],
    "control_failed_blocking_risks": ["high", "critical"],
    "min_risk": {},
    "approvers_required": 1,
    "owner_task_approval": False,
}
REQ_KEYS = {
    "id",
    "title",
    "category",
    "risk",
    "verification",
    "enforcement",
    "profile",
}
VERIFICATION_KEYS = {"required", "any_of", "supporting"}
ENFORCEMENT_KEYS = {"strict", "waiver"}
REQUIRED_WAIVER_KEYS = {"justification", "owner", "approved_by", "expires", "review_by"}
WAIVER_KEYS = REQUIRED_WAIVER_KEYS | {
    "pull_request"
}  # pull_request: needed to verify (2.0)


class RequirementsError(Exception):
    """The requirements file is invalid. `errors` lists every problem found."""

    def __init__(self, errors: list[str]) -> None:
        super().__init__("\n".join(errors))
        self.errors = errors


@dataclass(frozen=True)
class Waiver:
    justification: str
    owner: str
    approved_by: str
    expires: dt.date
    review_by: dt.date
    pull_request: int | None = None

    def expired(self, today: dt.date) -> bool:
        return today > self.expires


@dataclass(frozen=True)
class Contract:
    """What must pass for a requirement to be VERIFIED."""

    required: tuple[str, ...] = ()
    any_of: tuple[tuple[str, ...], ...] = ()
    supporting: tuple[str, ...] = ()
    from_default: bool = False


@dataclass(frozen=True)
class Requirement:
    id: str
    title: str
    category: str
    risk: str | None  # None only in legacy (Markdown) mode
    contract: Contract
    strict: bool = True
    waiver: Waiver | None = None
    profile: str | None = None


@dataclass
class RequirementSet:
    requirements: dict[str, Requirement]
    legacy: bool
    source: Path
    warnings: list[str] = field(default_factory=list)
    profile: str | None = None
    policy: dict[str, Any] = field(default_factory=lambda: dict(DEFAULT_POLICY))
    id_prefixes: dict[str, str] = field(default_factory=dict)

    def id_regex(self) -> re.Pattern[str]:
        return id_text_regex(self.id_prefixes)


# --- YAML loading -------------------------------------------------------------------


def _load_yaml(path: Path) -> Any:
    """Parse YAML with a SafeLoader that rejects duplicate keys.

    PyYAML is imported here, not at module level, so legacy Markdown projects keep
    working on runners where only the standard library is installed.
    """
    try:
        import yaml
    except ImportError:
        raise RequirementsError(
            [
                (
                    f"{path}: PyYAML is required for requirements.yml; "
                    "install it with: pip install -r <framework>/scripts/requirements.txt"
                )
            ]
        ) from None

    class UniqueKeyLoader(yaml.SafeLoader):
        """SafeLoader that rejects duplicate mapping keys (PyYAML keeps the last one)."""

    def construct_mapping(
        loader: UniqueKeyLoader, node: yaml.MappingNode, deep: bool = False
    ) -> dict[Any, Any]:
        seen: set[Any] = set()
        for key_node, _ in node.value:
            key = loader.construct_object(key_node, deep=deep)
            try:
                duplicate = key in seen
            except TypeError:
                raise yaml.constructor.ConstructorError(
                    None, None, "mapping keys must be plain values", key_node.start_mark
                ) from None
            if duplicate:
                raise yaml.constructor.ConstructorError(
                    None, None, f"duplicate key {key!r}", key_node.start_mark
                )
            seen.add(key)
        return loader.construct_mapping(node, deep=deep)

    UniqueKeyLoader.add_constructor(
        yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, construct_mapping
    )
    try:
        # UniqueKeyLoader subclasses SafeLoader: no arbitrary object construction.
        text = path.read_text(encoding="utf-8")
        return yaml.load(text, Loader=UniqueKeyLoader)  # nosec B506
    except yaml.YAMLError as exc:
        raise RequirementsError([f"{path}: invalid YAML: {exc}"]) from exc


# --- validation ---------------------------------------------------------------------


def _type_list(value: Any, where: str, errors: list[str]) -> tuple[str, ...]:
    if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
        errors.append(f"{where}: must be a list of evidence types")
        return ()
    for v in value:
        if v not in EVIDENCE_TYPES:
            errors.append(f"{where}: unknown evidence type {v!r}")
    if len(set(value)) != len(value):
        errors.append(f"{where}: lists an evidence type twice")
    return tuple(value)


def _date(value: Any, where: str, errors: list[str]) -> dt.date | None:
    if isinstance(value, dt.date) and not isinstance(value, dt.datetime):
        return value
    if isinstance(value, str):
        try:
            return dt.date.fromisoformat(value)
        except ValueError:
            pass
    errors.append(f"{where}: must be a date (YYYY-MM-DD)")
    return None


def _waiver(raw: Any, where: str, errors: list[str]) -> Waiver | None:
    if raw is None:
        return None
    if not isinstance(raw, dict):
        errors.append(f"{where}: must be a mapping or null")
        return None
    for key in sorted(set(raw) - WAIVER_KEYS):
        errors.append(f"{where}: unknown key {key!r}")
    for key in sorted(REQUIRED_WAIVER_KEYS - set(raw)):
        errors.append(f"{where}: missing {key!r}")
    texts = {}
    for key in ("justification", "owner", "approved_by"):
        val = raw.get(key)
        if key in raw and (not isinstance(val, str) or not val.strip()):
            errors.append(f"{where}.{key}: must be non-empty text")
        texts[key] = val if isinstance(val, str) else ""
    login = texts["approved_by"]
    if login and not GITHUB_LOGIN_RE.fullmatch(login):
        errors.append(f"{where}.approved_by: must be a GitHub login")
    expires = (
        _date(raw.get("expires"), f"{where}.expires", errors)
        if "expires" in raw
        else None
    )
    review = (
        _date(raw.get("review_by"), f"{where}.review_by", errors)
        if "review_by" in raw
        else None
    )
    if expires and review and review > expires:
        errors.append(f"{where}: review_by is after expires")
    pr = raw.get("pull_request")
    if pr is not None and (not isinstance(pr, int) or isinstance(pr, bool) or pr < 1):
        errors.append(f"{where}.pull_request: must be a pull request number")
        pr = None
    if any(k not in raw for k in REQUIRED_WAIVER_KEYS) or not (expires and review):
        return None
    return Waiver(texts["justification"], texts["owner"], login, expires, review, pr)


def _requirement(
    raw: Any, index: int, errors: list[str], prefixes: dict[str, str] | None = None
) -> Requirement | None:
    where = f"requirements[{index}]"
    if not isinstance(raw, dict):
        errors.append(f"{where}: must be a mapping")
        return None
    rid = raw.get("id")
    if isinstance(rid, str):
        where = rid
    before = len(errors)
    for key in sorted(set(raw) - REQ_KEYS):
        errors.append(f"{where}: unknown key {key!r}")

    prefixes = prefixes or {}
    m = ANY_ID_RE.fullmatch(rid) if isinstance(rid, str) else None
    if not (
        isinstance(rid, str)
        and (ID_RE.fullmatch(rid) or (m and m.group(1) in prefixes))
    ):
        errors.append(
            f"{where}: id must look like FR-001 (prefixes BR FR NFR SEC AI DEF) or use a "
            "prefix declared in id_prefixes (AUTH-01)"
        )
        return None
    head = rid.split("-")[0]
    category = PREFIX_CATEGORY.get(head) or prefixes[head]
    if "category" in raw and raw["category"] != category:
        errors.append(
            f"{where}: category {raw['category']!r} does not match prefix (expected {category!r})"
        )
    title = raw.get("title")
    if not isinstance(title, str) or not title.strip():
        errors.append(f"{where}: title is required")
    risk = raw.get("risk")
    if risk not in RISKS:
        errors.append(
            f"{where}: risk is required and must be one of {', '.join(RISKS)}"
        )

    ver = raw.get("verification")
    required: tuple[str, ...] = ()
    any_of: tuple[tuple[str, ...], ...] = ()
    supporting: tuple[str, ...] = ()
    if ver is not None:
        if not isinstance(ver, dict):
            errors.append(f"{where}.verification: must be a mapping")
            ver = {}
        for key in sorted(set(ver) - VERIFICATION_KEYS):
            errors.append(f"{where}.verification: unknown key {key!r}")
        required = _type_list(
            ver.get("required", []), f"{where}.verification.required", errors
        )
        supporting = _type_list(
            ver.get("supporting", []), f"{where}.verification.supporting", errors
        )
        groups = ver.get("any_of", [])
        if not isinstance(groups, list):
            errors.append(f"{where}.verification.any_of: must be a list of lists")
            groups = []
        parsed = []
        for i, group in enumerate(groups):
            g = _type_list(group, f"{where}.verification.any_of[{i}]", errors)
            if isinstance(group, list) and not group:
                errors.append(f"{where}.verification.any_of[{i}]: empty group")
            parsed.append(g)
        any_of = tuple(parsed)
        mandatory = set(required).union(*any_of) if any_of else set(required)
        for t in sorted(mandatory & set(supporting)):
            errors.append(
                f"{where}.verification: {t!r} is both mandatory and supporting"
            )
        in_groups: set[str] = set().union(*any_of)
        for t in sorted(set(required) & in_groups):
            errors.append(
                f"{where}.verification: {t!r} is in required and in an any_of group"
            )
        for t in sorted(mandatory & GOVERNANCE_TYPES):
            errors.append(
                f"{where}.verification: {t!r} is governance evidence and can never verify"
            )

    enf = raw.get("enforcement", {})
    strict = True
    waiver = None
    if not isinstance(enf, dict):
        errors.append(f"{where}.enforcement: must be a mapping")
    else:
        for key in sorted(set(enf) - ENFORCEMENT_KEYS):
            errors.append(f"{where}.enforcement: unknown key {key!r}")
        s = enf.get("strict", True)
        if not isinstance(s, bool):
            errors.append(f"{where}.enforcement.strict: must be true or false")
        else:
            strict = s
        waiver = _waiver(enf.get("waiver"), f"{where}.enforcement.waiver", errors)

    explicit = bool(required or any_of)
    default = CATEGORY_DEFAULTS[category]
    if not explicit and not default:
        errors.append(
            f"{where}: category {category!r} has no default evidence; declare verification.required or any_of"
        )
    contract = (
        Contract(required, any_of, supporting)
        if explicit
        else Contract((), default, supporting, from_default=True)
    )

    profile = raw.get("profile")
    if profile is not None and (not isinstance(profile, str) or not profile.strip()):
        errors.append(f"{where}.profile: must be non-empty text")

    if len(errors) > before or risk not in RISKS or not isinstance(title, str):
        return None
    return Requirement(
        rid, title.strip(), category, risk, contract, strict, waiver, profile
    )


def validate(data: Any, source: Path) -> RequirementSet:
    errors: list[str] = []
    if not isinstance(data, dict):
        raise RequirementsError([f"{source}: top level must be a mapping"])
    for key in sorted(set(data) - TOP_KEYS):
        errors.append(f"{source}: unknown top-level key {key!r}")
    if data.get("schema_version") != SCHEMA_VERSION:
        errors.append(f"{source}: schema_version must be {SCHEMA_VERSION}")
    raw_reqs = data.get("requirements")
    if not isinstance(raw_reqs, list) or not raw_reqs:
        errors.append(f"{source}: requirements must be a non-empty list")
        raw_reqs = []

    profile = data.get("profile")
    policy = dict(DEFAULT_POLICY)
    if profile is not None:
        path = PROFILES_DIR / f"{profile}.yml" if isinstance(profile, str) else None
        if path is None or not path.is_file():
            known = ", ".join(sorted(x.stem for x in PROFILES_DIR.glob("*.yml")))
            errors.append(f"{source}: unknown profile {profile!r} (known: {known})")
        else:
            policy.update(_load_yaml(path).get("policy", {}))
    prefixes: dict[str, str] = {}
    raw_prefixes = data.get("id_prefixes")
    if raw_prefixes is not None:
        if not isinstance(raw_prefixes, dict):
            errors.append(f"{source}: id_prefixes must map PREFIX: category")
        else:
            for k, v in raw_prefixes.items():
                if not isinstance(k, str) or not PREFIX_RE.fullmatch(k):
                    errors.append(
                        f"{source}: id_prefixes key {k!r} must be 1-12 capital letters/digits starting with a letter"
                    )
                elif k in PREFIX_CATEGORY:
                    errors.append(
                        f"{source}: id_prefixes cannot redefine built-in prefix {k}"
                    )
                elif v not in CATEGORY_DEFAULTS:
                    errors.append(
                        f"{source}: id_prefixes {k}: category must be one of {', '.join(sorted(CATEGORY_DEFAULTS))}"
                    )
                else:
                    prefixes[k] = v
    reqs: dict[str, Requirement] = {}
    seen: set[str] = set()
    for i, raw in enumerate(raw_reqs):
        rid = raw.get("id") if isinstance(raw, dict) else None
        duplicate = isinstance(rid, str) and rid in seen
        if duplicate:
            errors.append(f"{rid}: duplicate requirement id (entry {i})")
        elif isinstance(rid, str):
            seen.add(rid)
        req = _requirement(raw, i, errors, prefixes)  # validate duplicates fully too
        if req is not None and not duplicate:
            reqs[req.id] = req
    for req in reqs.values():
        floor = policy.get("min_risk", {}).get(req.category)
        if floor and req.risk and RISKS.index(req.risk) < RISKS.index(floor):
            errors.append(
                f"{req.id}: risk {req.risk} is below the {profile} profile minimum for "
                f"{req.category} ({floor})"
            )
    if errors:
        raise RequirementsError(errors)
    return RequirementSet(
        reqs,
        legacy=False,
        source=source,
        profile=profile if isinstance(profile, str) else None,
        policy=policy,
        id_prefixes=prefixes,
    )


# --- legacy Markdown ----------------------------------------------------------------


def _load_markdown(path: Path) -> RequirementSet:
    reqs: dict[str, Requirement] = {}
    warnings = [
        (
            f"{path}: Markdown requirements are deprecated; convert them to "
            "requirements.yml (see docs/requirements.example.yml). Supported until at least 3.0"
        )
    ]
    for line in path.read_text(encoding="utf-8").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) >= 2 and ID_RE.fullmatch(cells[0]):
            rid = cells[0]
            if rid in reqs:
                # Compatibility with v1.4.3: last row wins, but say so.
                warnings.append(f"{rid}: listed twice in {path}; the last row is used")
            category = PREFIX_CATEGORY[rid.split("-")[0]]
            reqs[rid] = Requirement(
                rid,
                cells[1],
                category,
                None,
                Contract((), CATEGORY_DEFAULTS[category], (), from_default=True),
            )
    if not reqs:
        raise RequirementsError([f"{path}: no requirement IDs found"])
    return RequirementSet(reqs, legacy=True, source=path, warnings=warnings)


def load(path: Path) -> RequirementSet:
    """Load requirements.yml, or a legacy requirements.md in compatibility mode."""
    if not path.is_file():
        raise RequirementsError([f"{path}: not found"])
    if path.suffix in (".yml", ".yaml"):
        return validate(_load_yaml(path), path)
    if path.suffix == ".md":
        return _load_markdown(path)
    raise RequirementsError([f"{path}: expected a .yml, .yaml or .md file"])


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__.splitlines()[0] if __doc__ else None
    )
    parser.add_argument("path", type=Path)
    args = parser.parse_args(argv)
    try:
        result = load(args.path)
    except RequirementsError as exc:
        for err in exc.errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1
    for warning in result.warnings:
        print(f"WARNING: {warning}", file=sys.stderr)
    mode = "legacy Markdown" if result.legacy else f"schema_version {SCHEMA_VERSION}"
    print(f"OK: {len(result.requirements)} requirements ({mode})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
