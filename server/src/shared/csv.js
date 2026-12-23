/**
 * csv.js — Builds CSV files that open correctly in Excel (French settings).
 *
 * - Separator ";" (Excel in French uses "," as the decimal mark).
 * - UTF-8 with a BOM so accents (é, à…) display correctly.
 * - Every cell is quoted, and quotes inside a cell are doubled.
 * - Formula injection protection: a text cell starting with = + - @ (or a
 *   tab / carriage return) is prefixed with ' so Excel shows it as text
 *   instead of running it as a formula (OWASP "CSV injection").
 */

const FORMULA_START = /^[=+\-@\t\r]/;

/** Amount as "1234,50" (2 decimals, comma). Empty or invalid values give "0,00". */
export function formatCsvAmount(value) {
  const number = Number(value);
  return (Number.isFinite(number) ? number : 0).toFixed(2).replace('.', ',');
}

/** Quotes one cell and neutralises formulas. Numbers are never prefixed. */
export function csvCell(value) {
  if (value === null || value === undefined) return '""';
  let text = String(value);
  if (typeof value !== 'number' && FORMULA_START.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * @param {string[]} headers
 * @param {Array<Array<unknown>>} rows
 * @returns {string} the CSV file content (with BOM, lines separated by \r\n)
 */
export function buildCsv(headers, rows) {
  return (
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n') +
    '\r\n'
  );
}

/** "factures-2026-12-23.csv" — the date of the server (local time). */
export function csvFilename(prefix, now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${prefix}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.csv`;
}

/** Sends a CSV file as a download. */
export function sendCsv(res, filename, content) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  // Lets the browser read these headers when the client runs on another domain.
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, X-Export-Count, X-Export-Truncated');
  res.send(content);
}
