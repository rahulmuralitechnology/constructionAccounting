package com.example.discount;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.math.BigDecimal;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class DiscountCalculatorTest {

  @Test
  @DisplayName("[FR-001] [evidence:unit_test] applies a percentage discount")
  void appliesDiscount() {
    assertEquals(new BigDecimal("80.00"), DiscountCalculator.apply(bd("100"), bd("20")));
  }

  @Test
  @DisplayName("[FR-001] [evidence:unit_test] zero and full discounts")
  void boundaryDiscounts() {
    assertEquals(new BigDecimal("19.99"), DiscountCalculator.apply(bd("19.99"), bd("0")));
    assertEquals(new BigDecimal("0.00"), DiscountCalculator.apply(bd("19.99"), bd("100")));
  }

  @Test
  @DisplayName("[FR-002] [evidence:unit_test] rounds half-up to cents")
  void roundsHalfUp() {
    assertEquals(new BigDecimal("0.08"), DiscountCalculator.apply(bd("0.15"), bd("50")));
  }

  @Test
  @DisplayName("[FR-003] [evidence:unit_test] rejects invalid prices")
  void rejectsInvalidPrices() {
    assertThrows(IllegalArgumentException.class, () -> DiscountCalculator.apply(null, bd("10")));
    assertThrows(
        IllegalArgumentException.class, () -> DiscountCalculator.apply(bd("-0.01"), bd("10")));
  }

  @Test
  @DisplayName("[FR-003] [evidence:unit_test] rejects discounts outside 0 to 100")
  void rejectsInvalidPercentages() {
    assertThrows(IllegalArgumentException.class, () -> DiscountCalculator.apply(bd("1"), null));
    assertThrows(IllegalArgumentException.class, () -> DiscountCalculator.apply(bd("1"), bd("-1")));
    assertThrows(
        IllegalArgumentException.class, () -> DiscountCalculator.apply(bd("1"), bd("100.01")));
  }

  private static BigDecimal bd(String value) {
    return new BigDecimal(value);
  }
}
