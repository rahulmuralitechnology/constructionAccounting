# SPDX-License-Identifier: Apache-2.0
"""Delivery plan validation (v1.8)."""

from __future__ import annotations

import copy
from pathlib import Path
from typing import Any

import plan as pl
import pytest
import requirements_model as rm

EXAMPLE = (
    Path(__file__).resolve().parents[2]
    / "docs"
    / "examples"
    / "greenfield-employee-management"
)


@pytest.fixture
def example() -> tuple[dict[str, Any], dict[str, rm.Requirement]]:
    return pl.load_plan(EXAMPLE / "plan.yml"), rm.load(
        EXAMPLE / "requirements.yml"
    ).requirements


def test_worked_example_is_valid(
    example: tuple[dict[str, Any], dict[str, rm.Requirement]],
) -> None:
    plan, reqs = example
    assert pl.validate(plan, reqs) == []
    assert pl.waves(plan["tasks"])[0] == ["T-001"]
    assert (
        pl.main(
            [
                "validate",
                "--plan",
                str(EXAMPLE / "plan.yml"),
                "--requirements",
                str(EXAMPLE / "requirements.yml"),
            ]
        )
        == 0
    )


def task(plan: dict[str, Any], tid: str) -> dict[str, Any]:
    return next(t for t in plan["tasks"] if t["id"] == tid)


def broken(
    example: tuple[dict[str, Any], dict[str, rm.Requirement]], change: Any
) -> list[str]:
    plan, reqs = copy.deepcopy(example[0]), example[1]
    change(plan)
    return pl.validate(plan, reqs)


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        (
            lambda p: task(p, "T-001").__setitem__("depends_on", ["T-012"]),
            "dependency cycle",
        ),
        (
            lambda p: task(p, "T-005").__setitem__("depends_on", ["T-099"]),
            "depends on unknown task T-099",
        ),
        (
            lambda p: task(p, "T-008").__setitem__("requirements", ["FR-099"]),
            "FR-099 is not in requirements.yml",
        ),
        (
            lambda p: task(p, "T-010").__setitem__("requirements", []),
            "NFR-002: no task delivers this requirement",
        ),
        (
            lambda p: task(p, "T-006").__setitem__("acceptance", []),
            "acceptance criteria are required",
        ),
        (
            lambda p: task(p, "T-003").pop("approval_required"),
            "C4 tasks must set approval_required",
        ),
        (
            lambda p: task(p, "T-006").__setitem__("change_class", "C5"),
            "C5 is never planned",
        ),
        (
            lambda p: (
                task(p, "T-007").__setitem__("kind", "feature")
                or task(p, "T-007").__setitem__("requirements", [])
            ),
            "feature tasks must name the requirements",
        ),
        (
            lambda p: p["tasks"].append(copy.deepcopy(p["tasks"][0])),
            "duplicate task id",
        ),
        (lambda p: task(p, "T-002").__setitem__("owner", "x"), "unknown key 'owner'"),
        (lambda p: p.__setitem__("status", "done"), "status must be draft or approved"),
    ],
)
def test_invalid_plans_are_rejected(
    example: tuple[dict[str, Any], dict[str, rm.Requirement]],
    change: Any,
    expected: str,
) -> None:
    errs = broken(example, change)
    assert any(expected in e for e in errs), errs


def test_render_marks_draft_and_approvals(
    example: tuple[dict[str, Any], dict[str, rm.Requirement]],
) -> None:
    md = pl.render(*example)
    assert "**Status: DRAFT.**" in md
    assert (
        "| 2 | T-003 Tenant-aware schema with row-level security and migrations | feature | C4 | SEC-001 (critical) | T-001 | required |"
        in md
    )
