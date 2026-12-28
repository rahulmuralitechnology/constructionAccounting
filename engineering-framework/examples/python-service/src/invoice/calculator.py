"""Invoice calculations using exact decimal arithmetic (FR-001 to FR-004)."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")


class InvalidInvoiceError(ValueError):
    """Raised when invoice input violates FR-003."""


@dataclass(frozen=True)
class InvoiceLine:
    """A single invoice line."""

    description: str
    quantity: int
    unit_price: Decimal

    def __post_init__(self) -> None:
        if not isinstance(self.unit_price, Decimal):
            raise InvalidInvoiceError("unit_price must be a Decimal")
        if self.quantity < 0:
            raise InvalidInvoiceError("quantity must not be negative")
        if self.unit_price < 0:
            raise InvalidInvoiceError("unit_price must not be negative")

    @property
    def amount(self) -> Decimal:
        return self.unit_price * self.quantity


def subtotal(lines: Iterable[InvoiceLine]) -> Decimal:
    """Return the sum of line amounts, rounded to cents."""
    total = sum((line.amount for line in lines), Decimal("0"))
    return total.quantize(CENT, rounding=ROUND_HALF_UP)


def total_with_tax(lines: Iterable[InvoiceLine], tax_rate_percent: Decimal) -> Decimal:
    """Return subtotal plus tax, rounded half-up to cents."""
    if not isinstance(tax_rate_percent, Decimal):
        raise InvalidInvoiceError("tax_rate_percent must be a Decimal")
    if not Decimal("0") <= tax_rate_percent <= Decimal("100"):
        raise InvalidInvoiceError("tax_rate_percent must be between 0 and 100")
    base = subtotal(lines)
    tax = (base * tax_rate_percent / Decimal("100")).quantize(CENT, rounding=ROUND_HALF_UP)
    return base + tax
