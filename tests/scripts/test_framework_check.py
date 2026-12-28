# SPDX-License-Identifier: Apache-2.0
import pytest
from framework_check import license_required


@pytest.mark.parametrize(
    ("version", "expected"),
    [
        ("1.4.3", False),
        ("1.5.0", True),
        ("1.10.0", True),
        ("2.0.0", True),
        ("1.0", False),
        ("garbage", True),
    ],
)
def test_license_required_from_1_5(version: str, expected: bool) -> None:
    assert license_required(version) is expected
