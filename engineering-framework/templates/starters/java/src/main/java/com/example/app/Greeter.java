package com.example.app;

/** Greets users by name (FR-001, FR-002). Replace with your own code. */
public final class Greeter {

  private Greeter() {}

  /**
   * Returns a greeting for a non-blank name.
   *
   * @param name the user's name
   * @return the greeting
   */
  public static String greet(String name) {
    if (name == null || name.isBlank()) {
      throw new IllegalArgumentException("name must not be blank");
    }
    return "Hello, " + name.strip() + "!";
  }
}
