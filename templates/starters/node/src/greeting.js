// @ts-check
/**
 * Greet a user by name (FR-001, FR-002).
 * @param {unknown} name
 * @returns {string}
 */
export function greet(name) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new TypeError('name must be a non-blank string');
  }
  return `Hello, ${name.trim()}!`;
}
