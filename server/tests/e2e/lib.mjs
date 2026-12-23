/**
 * Small helpers shared by the end-to-end scripts in this folder.
 * They talk to a RUNNING server over HTTP (default http://localhost:5000/api,
 * change it with E2E_API_URL). Every run registers new companies with unique
 * e-mails, so it never touches existing data.
 */
export const API = (process.env.E2E_API_URL || 'http://localhost:5000/api').replace(/\/$/, '');
export const stamp = Date.now();

let failures = 0;
let passes = 0;
export function check(ok, message, extra) {
  if (ok) passes++;
  else failures++;
  const detail = !ok && extra !== undefined ? ` -> ${JSON.stringify(extra).slice(0, 400)}` : '';
  console.log(`${ok ? 'PASS' : 'FAIL'} ${message}${detail}`);
}
export function section(title) {
  console.log(`\n== ${title} ==`);
}
export function finish() {
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

/** JSON request. Returns { status, body, headers }. */
export async function call(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, body: json, headers: res.headers };
}

/** CSV download. Returns { status, headers, text (BOM kept), rows (parsed) }. */
export async function download(path, token) {
  const res = await fetch(API + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()));
  return { status: res.status, headers: res.headers, text, rows: res.ok ? parseCsv(text) : [] };
}

/** Parses the app's CSV format (";" separator, every cell quoted, CRLF). */
export function parseCsv(text) {
  const body = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ';') { row.push(cell); cell = ''; }
    else if (ch === '\r') { /* skip */ }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export function isoDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Registers a new company + admin. Returns the auth response ({ token, user }). */
export async function registerCompany(label) {
  const res = await call('/auth/register', {
    method: 'POST',
    body: {
      username: `${label} Admin`,
      email: `e2e-${label.toLowerCase().replace(/\W+/g, '')}-${stamp}@example.test`,
      password: 'password123',
      mode: 'create_business',
      business_name: `${label} ${stamp}`,
    },
  });
  if (res.status !== 201 && res.status !== 200) {
    console.error('Cannot register a test company. Is the server running at', API, '?', res.status, res.body);
    process.exit(2);
  }
  return res.body;
}

export async function ensureServer() {
  try {
    const res = await fetch(API + '/health');
    if (!res.ok) throw new Error(String(res.status));
  } catch (error) {
    console.error(`The server is not reachable at ${API} (${error.message}). Start it with "npm run dev" first.`);
    process.exit(2);
  }
}
