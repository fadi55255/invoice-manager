/**
 * Turns what the user typed in a search box into an ILIKE "contains" pattern.
 * %, _ and \ are escaped so they are searched literally (backslash is the
 * default LIKE escape character in PostgreSQL). Without this, typing "%" or "_"
 * matched every row.
 */
export function containsPattern(text) {
  return `%${String(text).replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}
