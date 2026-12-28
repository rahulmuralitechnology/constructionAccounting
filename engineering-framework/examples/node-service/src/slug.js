// @ts-check
/**
 * Convert a title into a URL slug (FR-001 to FR-004).
 * @param {unknown} title
 * @param {number} [maxLength=60]
 * @returns {string}
 */
export function slugify(title, maxLength = 60) {
  if (typeof title !== 'string') {
    throw new TypeError('title must be a string');
  }
  const slug = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.slice(0, maxLength).replace(/-+$/g, '');
}
