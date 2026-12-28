from decimal import Decimal

import pytest

from invoice import InvalidInvoiceError, InvoiceLine, subtotal, total_with_tax

# Every test here is a unit test (evidence type for requirement traceability).
pytestmark = pytest.mark.evidence("unit_test")


@pytest.mark.req("FR-001")
def test_subtotal_sums_quantity_times_price() -> None:
    lines = [
        InvoiceLine("widget", 3, Decimal("2.50")),
        InvoiceLine("gadget", 1, Decimal("10.00")),
    ]
    assert subtotal(lines) == Decimal("17.50")


@pytest.mark.req("FR-001")
def test_subtotal_of_no_lines_is_zero() -> None:
    assert subtotal([]) == Decimal("0.00")


@pytest.mark.req("FR-002")
@pytest.mark.parametrize(
    ("rate", "expected"),
    [
        (Decimal("0"), Decimal("10.00")),
        (Decimal("18"), Decimal("11.80")),
        (Decimal("12.5"), Decimal("11.25")),
        (Decimal("100"), Decimal("20.00")),
    ],
)
def test_total_with_tax(rate: Decimal, expected: Decimal) -> None:
    assert total_with_tax([InvoiceLine("x", 1, Decimal("10.00"))], rate) == expected


@pytest.mark.req("FR-002")
def test_tax_rounds_half_up() -> None:
    # 0.10 * 5% = 0.005 -> rounds half-up to 0.01
    assert total_with_tax([InvoiceLine("x", 1, Decimal("0.10"))], Decimal("5")) == Decimal("0.11")


@pytest.mark.req("FR-003")
@pytest.mark.parametrize(
    ("quantity", "price"),
    [(-1, Decimal("1.00")), (1, Decimal("-0.01"))],
)
def test_rejects_negative_inputs(quantity: int, price: Decimal) -> None:
    with pytest.raises(InvalidInvoiceError):
        InvoiceLine("bad", quantity, price)


@pytest.mark.req("FR-003")
@pytest.mark.parametrize("rate", [Decimal("-0.01"), Decimal("100.01")])
def test_rejects_tax_rate_out_of_range(rate: Decimal) -> None:
    with pytest.raises(InvalidInvoiceError):
        total_with_tax([], rate)


@pytest.mark.req("FR-004")
def test_rejects_float_money() -> None:
    with pytest.raises(InvalidInvoiceError):
        InvoiceLine("float", 1, 0.1)  # type: ignore[arg-type]
    with pytest.raises(InvalidInvoiceError):
        total_with_tax([], 5.0)  # type: ignore[arg-type]


@pytest.mark.req("FR-004")
def test_decimal_avoids_float_error() -> None:
    lines = [InvoiceLine("a", 1, Decimal("0.10")), InvoiceLine("b", 1, Decimal("0.20"))]
    assert subtotal(lines) == Decimal("0.30")
