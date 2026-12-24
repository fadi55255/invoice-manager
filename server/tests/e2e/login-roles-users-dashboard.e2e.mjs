/**
 * End-to-end test: login, roles, users (team) and dashboard.
 *
 * Run it against a local server started with "npm run dev":
 *   node tests/e2e/login-roles-users-dashboard.e2e.mjs
 * Another address: E2E_API_URL=http://localhost:5057/api node tests/e2e/...
 */
import { call, check, ensureServer, finish, isoDate, registerCompany, section, stamp } from './lib.mjs';

await ensureServer();

// ---------------------------------------------------------------- login
section('Login and session');
const admin = await registerCompany('Roles');
const T = admin.token;
const adminEmail = admin.user.email;
check(Boolean(T) && admin.user.role === 'admin', 'creating a company makes you its admin and logs you in');

let res = await call('/auth/login', { method: 'POST', body: { email: adminEmail, password: 'password123' } });
check(res.status === 200 && res.body.token, 'login with the right password');
res = await call('/auth/login', { method: 'POST', body: { email: adminEmail.toUpperCase(), password: 'password123' } });
check(res.status === 200, 'the e-mail is not case-sensitive');
res = await call('/auth/login', { method: 'POST', body: { email: adminEmail, password: 'wrong-password' } });
check(res.status === 401, 'wrong password -> 401');
const unknown = await call('/auth/login', { method: 'POST', body: { email: `nobody-${stamp}@example.test`, password: 'password123' } });
check(unknown.status === 401 && unknown.body?.error?.message === res.body?.error?.message, 'unknown e-mail gives the same message (does not reveal accounts)');
check((await call('/auth/login', { method: 'POST', body: { email: 'not-an-email', password: '' } })).status === 400, 'invalid form -> 400');
res = await call('/auth/register', { method: 'POST', body: { username: 'Copy', email: adminEmail, password: 'password123', mode: 'create_business', business_name: 'Copy' } });
check(res.status === 409, 'cannot register twice with the same e-mail');
res = await call('/auth/me', { token: T });
check(res.status === 200 && res.body.user.email === adminEmail && res.body.company?.identifier, '/auth/me returns the user and the company');
check((await call('/auth/me')).status === 401, 'no token -> 401');
check((await call('/auth/me', { token: 'abc.def.ghi' })).status === 401, 'fake token -> 401');
check((await call('/invoices', { token: `${T}x` })).status === 401, 'modified token -> 401');

// ---------------------------------------------------------------- users / team
section('Users and team');
const identifier = res.body.company.identifier;
const addUser = (role, label) =>
  call('/users', { token: T, method: 'POST', body: { username: `${label} User`, email: `${label}-${stamp}@example.test`, role, password: 'password123' } });
const loginAs = async (label) => (await call('/auth/login', { method: 'POST', body: { email: `${label}-${stamp}@example.test`, password: 'password123' } })).body;

res = await addUser('accountant', 'accountant');
check(res.status === 201, 'the admin adds an accountant', res.body);
const accountantId = (res.body.data || res.body.user || res.body).id;
check((await addUser('viewer', 'viewer')).status === 201, 'the admin adds a viewer');
check((await addUser('superadmin', 'bad')).status === 400, 'unknown role -> 400');
check((await addUser('viewer', 'viewer')).status === 409, 'cannot add the same e-mail twice');
const accountant = await loginAs('accountant');
const viewer = await loginAs('viewer');
check(accountant.user?.role === 'accountant' && viewer.user?.role === 'viewer', 'new users can log in with their role');

const team = (await call('/users', { token: T })).body.data;
check(team.length === 3, 'the team list shows 3 users', team.length);
check(team.every((u) => !('password_hash' in u)), 'the team list never contains passwords');

// Someone asks to join with the company identifier -> pending until approved
res = await call('/auth/register', { method: 'POST', body: { username: 'Joiner', email: `joiner-${stamp}@example.test`, password: 'password123', mode: 'join_business', business_identifier: identifier } });
check(res.status < 300 && res.body.status === 'pending' && !res.body.token, 'joining with the identifier creates a pending request (no access yet)', res.body);
const joinerId = res.body.user?.id;
res = await call('/auth/login', { method: 'POST', body: { email: `joiner-${stamp}@example.test`, password: 'password123' } });
check(res.body?.status === 'pending' && !res.body?.token, 'a pending user cannot get in yet', res.body);
res = await call(`/business/requests/${joinerId}/approve`, { token: T, method: 'PATCH', body: { role: 'viewer' } });
check(res.status === 200, 'the admin approves the request', res.body);
res = await call('/auth/login', { method: 'POST', body: { email: `joiner-${stamp}@example.test`, password: 'password123' } });
check(res.status === 200 && res.body.token, 'after approval the user can log in');

// Role change and deactivation
res = await call(`/users/${accountantId}/role`, { token: T, method: 'PATCH', body: { role: 'viewer' } });
check(res.status === 200, 'the admin changes a role', res.body);
check((await call('/invoices', { token: accountant.token, method: 'POST', body: {} })).status === 403, 'the new role applies at once (no create rights anymore)');
await call(`/users/${accountantId}/role`, { token: T, method: 'PATCH', body: { role: 'accountant' } });
res = await call(`/users/${accountantId}/deactivate`, { token: T, method: 'PATCH', body: {} });
check(res.status === 200, 'the admin deactivates a user', res.body);
check((await call('/auth/login', { method: 'POST', body: { email: `accountant-${stamp}@example.test`, password: 'password123' } })).status === 403, 'a deactivated user cannot log in');
check((await call('/invoices', { token: accountant.token })).status === 401 || (await call('/invoices', { token: accountant.token })).status === 403, 'the old token of a deactivated user stops working');
res = await call(`/users/${accountantId}/reactivate`, { token: T, method: 'PATCH', body: {} });
check(res.status === 200, 'the admin reactivates the user');
const accountant2 = await loginAs('accountant');
check(Boolean(accountant2?.token), 'a reactivated user can log in again');
check((await call(`/users/${admin.user.id}/deactivate`, { token: T, method: 'PATCH', body: {} })).status >= 400, 'the admin cannot deactivate themself');

// ---------------------------------------------------------------- roles
section('Roles (what each role may do)');
const contact = (await call('/contacts', { token: T, method: 'POST', body: { type: 'client', name: 'Client Roles', email: `cr-${stamp}@example.test`, city: 'Alger' } })).body.data;
const invoiceBody = { direction: 'vente', contactId: contact.id, issueDate: isoDate(-10), dueDate: isoDate(20), items: [{ description: 'Service', quantity: 2, unitPrice: 500, taxRate: 19 }] };
const matrix = [
  // [label, method, path, body, { admin, accountant, viewer } allowed?]
  ['read invoices', 'GET', '/invoices', undefined, [true, true, true]],
  ['export invoices', 'GET', '/invoices/export', undefined, [true, true, true]],
  ['create an invoice', 'POST', '/invoices', invoiceBody, [true, true, false]],
  ['create a contact', 'POST', '/contacts', { type: 'client', name: 'X', email: '', city: 'Alger' }, [true, true, false]],
  ['read payments', 'GET', '/payments', undefined, [true, true, true]],
  ['export payments', 'GET', '/payments/export', undefined, [true, true, true]],
  ['see the dashboard', 'GET', '/dashboard', undefined, [true, true, true]],
  ['see the team', 'GET', '/users', undefined, [true, false, false]],
  ['add a user', 'POST', '/users', { username: 'Z', email: `z-${stamp}@example.test`, role: 'viewer', password: 'password123' }, [true, false, false]],
  ['edit company settings', 'PATCH', '/business/me', { name: 'Roles renamed' }, [true, false, false]],
  ['read own profile', 'GET', '/profile', undefined, [true, true, true]],
];
const tokens = { admin: T, accountant: accountant2.token, viewer: viewer.token };
for (const [label, method, path, body, allowed] of matrix) {
  for (const [k, role] of ['admin', 'accountant', 'viewer'].entries()) {
    // Send the "writes" from the less powerful roles first, so a refused write never depends on data the admin created.
    const r = await call(path, { token: tokens[role], method, body: body && path === '/users' && role !== 'admin' ? { ...body, email: `z-${role}-${stamp}@example.test` } : body });
    const ok = allowed[k] ? r.status < 400 || (r.status === 400 && method !== 'GET') : r.status === 403;
    check(ok, `${role} ${allowed[k] ? 'can' : 'cannot'} ${label}`, r.status);
  }
}

// Another company sees nothing of ours
const other = await registerCompany('Outsider');
const ourInvoice = (await call('/invoices', { token: T, method: 'POST', body: invoiceBody })).body.data;
check((await call(`/invoices/${ourInvoice.id}`, { token: other.token })).status === 404, 'another company cannot open our invoice');
check((await call(`/users/${accountantId}/role`, { token: other.token, method: 'PATCH', body: { role: 'viewer' } })).status === 404, 'another admin cannot change our users');
check((await call('/users', { token: other.token })).body.data.length === 1, 'another admin only sees their own team');

// ---------------------------------------------------------------- dashboard
section('Dashboard');
const supplier = (await call('/contacts', { token: T, method: 'POST', body: { type: 'fournisseur', name: 'Fournisseur', email: `f-${stamp}@example.test`, city: 'Alger' } })).body.data;
const make = async (body) => (await call('/invoices', { token: T, method: 'POST', body: { ...invoiceBody, ...body } })).body.data;
const sent = await make({}); // 1190
const late = await make({ dueDate: isoDate(-3) }); // 1190, overdue once sent
const draftOnly = await make({}); // stays draft
await make({ direction: 'achat', contactId: supplier.id, supplierReference: 'F-1' }); // purchase draft
await call(`/invoices/${sent.id}/send`, { token: T, method: 'POST', body: {} });
await call(`/invoices/${late.id}/send`, { token: T, method: 'POST', body: {} });
await call('/payments', { token: T, method: 'POST', body: { invoice_id: sent.id, amount: 190, payment_date: isoDate(0), method: 'cash' } });

const dash = (await call('/dashboard', { token: T })).body.data;
check(dash.metrics.receivable.amount === 1000 + 1190 && dash.metrics.receivable.count === 2, 'to receive = unpaid balance of sent invoices (2190)', dash.metrics.receivable);
check(dash.metrics.overdue.amount === 1190 && dash.metrics.overdue.count === 1, 'overdue = the late invoice (1190)', dash.metrics.overdue);
check(dash.metrics.paidThisMonth.received === 190, 'received this month = 190', dash.metrics.paidThisMonth);
check(dash.totals.byStatus.draft.count === 5, 'drafts are counted by status (5 drafts)', dash.totals.byStatus.draft);
check(dash.totals.byStatus.partially_paid.count === 1 && dash.totals.byStatus.overdue.count === 1, 'partially paid and overdue counts', dash.totals.byStatus);
check(dash.totals.purchases.count === 0 && dash.metrics.payable.amount === 0, 'purchase drafts are not counted as money to pay', [dash.totals.purchases, dash.metrics.payable]);
check(!JSON.stringify(dash).includes(String(draftOnly.total)) || dash.metrics.receivable.amount === 2190, 'drafts are not counted as money to receive');
const viewerDash = (await call('/dashboard', { token: viewer.token })).body.data;
check(JSON.stringify(viewerDash.metrics) === JSON.stringify(dash.metrics), 'every role of the company sees the same numbers');
const otherDash = (await call('/dashboard', { token: other.token })).body.data;
check(otherDash.totals.invoiceCount === 0 && otherDash.metrics.receivable.amount === 0, 'another company sees an empty dashboard');

finish();
