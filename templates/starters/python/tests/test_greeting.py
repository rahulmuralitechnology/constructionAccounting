import pytest

from app import greet

# Every test here is a unit test (evidence type for requirement traceability).
pytestmark = pytest.mark.evidence("unit_test")


@pytest.mark.req("FR-001")
def test_greets_by_name() -> None:
    assert greet("  Asha ") == "Hello, Asha!"


@pytest.mark.req("FR-002")
@pytest.mark.parametrize("name", ["", "   "])
def test_rejects_blank_names(name: str) -> None:
    with pytest.raises(ValueError):
        greet(name)
