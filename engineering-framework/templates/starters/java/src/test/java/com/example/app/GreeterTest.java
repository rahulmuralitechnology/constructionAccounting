package com.example.app;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class GreeterTest {

  @Test
  @DisplayName("[FR-001] [evidence:unit_test] greets a user by name")
  void greetsByName() {
    assertEquals("Hello, Asha!", Greeter.greet("  Asha "));
  }

  @Test
  @DisplayName("[FR-002] [evidence:unit_test] rejects blank or missing names")
  void rejectsBlankNames() {
    assertThrows(IllegalArgumentException.class, () -> Greeter.greet("   "));
    assertThrows(IllegalArgumentException.class, () -> Greeter.greet(null));
  }
}
