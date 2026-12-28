"""Greeting logic for the starter project (FR-001, FR-002)."""


def greet(name: str) -> str:
    """Return a greeting for a non-blank name."""
    cleaned = name.strip()
    if not cleaned:
        raise ValueError("name must not be blank")
    return f"Hello, {cleaned}!"
