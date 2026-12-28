package com.example.discount;

import java.math.BigDecimal;
import java.math.RoundingMode;

/** Applies percentage discounts to prices (FR-001 to FR-003). */
public final class DiscountCalculator {

  private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

  private DiscountCalculator() {}

  /**
   * Returns the price after applying the discount, rounded half-up to cents.
   *
   * @param price the original price, not negative
   * @param percent the discount percentage, from 0 to 100
   * @return the discounted price
   */
  public static BigDecimal apply(BigDecimal price, BigDecimal percent) {
    if (price == null || price.signum() < 0) {
      throw new IllegalArgumentException("price must be zero or positive");
    }
    if (percent == null || percent.signum() < 0 || percent.compareTo(HUNDRED) > 0) {
      throw new IllegalArgumentException("percent must be between 0 and 100");
    }
    BigDecimal factor = HUNDRED.subtract(percent).divide(HUNDRED);
    return price.multiply(factor).setScale(2, RoundingMode.HALF_UP);
  }
}
