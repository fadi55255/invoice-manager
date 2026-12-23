/**
 * End-to-end test: invoice status, reminders, list filters and CSV exports.
 *
 * Run it against a local server started with "npm run dev" and NO SMTP settings
 * (e-mails are then only printed in the server terminal):
 *   node tests/e2e/status-reminders-filters-export.e2e.mjs
 * Another address: E2E_API_URL=http://localhost:5057/api node tests/e2e/...
 */
import { call, check, download, ensureServer, finish, isoDate, registerCompany, section, stamp } from './lib.mjs';

await ensureServer();
const admin = await registerCompany('Status');
const T = admin.token;
const other = await registerCompany('Other');

const newContact = async (body) => (await call('/contacts', { token: T, method: 'POST', body })).body.data;
const client = await newContact({ type: 'client', name: 'Client Test', email: `client-${stamp}@example.test`, city: 'Oran' });
const supplier = await newContact({ type: 'fournisseur', name: 'Sonelgaz', email: `sonelgaz-${stamp}@example.test`, city: 'Alger' });
const evil = await newContact({ type: 'client', name: '=HYPERLINK("http://evil")', email: `evil-${stamp}@example.test`, city: 'Alger' });

async function newInvoice({ dueIn = 10, contact = client, direction = 'vente', price = 1000, supplierReference } = {}) {
  const res = await call('/invoices', {
    token: T,
    method: 'POST',
    body: {
      direction,
      contactId: contact.id,
      issueDate: isoDate(-30),
      dueDate: isoDate(dueIn),
      items: [{ description: 'Prestation', quantity: 1, unitPrice: price, taxRate: 19 }],
      ...(supplierReference ? { supplierReference } : {}),
    },
  });
  if (res.status !== 201) throw new Error(`cannot create invoice: ${JSON.stringify(res.body)}`);
  return res.body.data;
}
const getInvoice = async (id) => (await call(`/invoices/${id}`, { token: T })).body.data;
const send = (id) => call(`/invoices/${id}/send`, { token: T, method: 'POST', body: {} });
const pay = (id, amount, method = 'cash', date = isoDate(0), reference = '') =>
  call('/payments', { token: T, method: 'POST', body: { invoice_id: id, amount, payment_date: date, method, reference } });

// ---------------------------------------------------------------- status
section('Invoice status');
const inv = await newInvoice(); // total 1190
check(inv.status === 'draft', 'a new invoice is a draft', inv.status);
check((await pay(inv.id, 10)).status === 400, 'a draft cannot receive a payment');
let res = await send(inv.id);
check(res.status === 200, 'send the invoice', res.body);
check((await getInvoice(inv.id)).status === 'sent', 'status becomes "sent"');
await pay(inv.id, 190, 'cash', isoDate(0), 'REC-001');
let got = await getInvoice(inv.id);
check(got.status === 'partially_paid' && Number(got.balance) === 1000, 'a partial payment -> "partially_paid", balance 1000', [got.status, got.balance]);
check([400, 409].includes((await pay(inv.id, 1000.01)).status), 'cannot pay more than the balance');
await pay(inv.id, 1000, 'cheque');
got = await getInvoice(inv.id);
check(got.status === 'paid' && Number(got.balance) === 0, 'the last payment -> "paid", balance 0', [got.status, got.balance]);
check((await pay(inv.id, 1)).status === 400, 'a paid invoice cannot receive a payment');

const late = await newInvoice({ dueIn: -5 });
await send(late.id);
const overdueList = (await call('/invoices?status=overdue', { token: T })).body.data;
check(overdueList.some((i) => i.id === late.id), 'a sent invoice past its due date is listed as "overdue"');
check((await getInvoice(late.id)).status === 'overdue', 'the overdue status is saved');
await pay(late.id, 100, 'card', isoDate(-1));
check((await getInvoice(late.id)).status === 'overdue', 'a partial payment keeps a late invoice "overdue"');

// ---------------------------------------------------------------- reminders
section('Reminders');
const remind = (id, token = T, body = { message: 'Merci de régler la facture.' }) =>
  call(`/reminders/invoice/${id}`, { token, method: 'POST', body });
res = await remind(late.id);
check(res.status === 201, 'send a manual reminder for an overdue invoice', res.body);
res = await call(`/reminders/invoice/${late.id}`, { token: T });
check(res.status === 200 && res.body.data.reminders.length === 1 && res.body.data.lastReminderAt, 'the reminder log shows it with its date', res.body);
check((await remind(inv.id)).status === 400, 'no reminder for a paid invoice');
const draft = await newInvoice({ dueIn: 5 });
check((await remind(draft.id)).status === 400, 'no reminder for a draft');
check((await remind('00000000-0000-4000-8000-000000000000')).status === 404, 'unknown invoice -> 404');
check((await call('/reminders/invoice/not-a-uuid', { token: T })).status === 400, 'invalid id -> 400');
check((await call(`/reminders/invoice/${late.id}`, { token: other.token })).status === 404, 'another company cannot read our reminder log');
check((await remind(late.id, other.token)).status === 404, 'another company cannot send our reminders');

const viewerEmail = `viewer-${stamp}@example.test`;
await call('/users', { token: T, method: 'POST', body: { username: 'Viewer', email: viewerEmail, role: 'viewer', password: 'password123' } });
const viewer = (await call('/auth/login', { method: 'POST', body: { email: viewerEmail, password: 'password123' } })).body;
check((await remind(late.id, viewer.token)).status === 403, 'a viewer cannot send reminders');
check((await call(`/reminders/invoice/${late.id}`, { token: viewer.token })).status === 200, 'a viewer can read the reminder log');

// ---------------------------------------------------------------- filters
section('Invoice list filters');
const purchase = await newInvoice({ direction: 'achat', contact: supplier, supplierReference: 'SG-778', price: 500 });
await send(purchase.id).catch(() => {});
await newInvoice({ contact: evil, price: 2000 });
const list = async (qs) => (await call(`/invoices?${qs}`, { token: T })).body;
check((await list('limit=100')).pagination.total === 5, '5 invoices in total');
check((await list('status=draft')).data.every((i) => i.status === 'draft'), 'status filter');
check((await list('status=paid,overdue')).pagination.total === 2, 'several statuses at once');
check((await list('direction=achat')).pagination.total === 1, 'purchases only');
check((await list(`q=${encodeURIComponent(inv.number)}`)).pagination.total === 1, 'search by invoice number');
check((await list('q=SG-778')).pagination.total === 1, 'search by supplier reference');
check((await list('q=client%20TEST')).pagination.total === 3, 'search by contact name ignores case');
check((await list('q=%25')).pagination.total === 0, 'searching "%" looks for a real "%" (no match)');
check((await list('q=_')).pagination.total === 0, 'searching "_" looks for a real "_" (no match)');
check((await list(`dateField=dueDate&dateFrom=${isoDate(-6)}&dateTo=${isoDate(-1)}`)).pagination.total === 1, 'due-date range');
const dues = (await list('sortBy=dueDate&sortOrder=asc')).data.map((i) => i.dueDate);
check(dues.every((d, k) => k === 0 || dues[k - 1] <= d), 'sort by due date');
for (const bad of ['status=foo', 'dateFrom=2026-02-31', 'sortBy=hack', 'limit=0', 'period=year', 'dateFrom=2026-05-01&dateTo=2026-04-01']) {
  check((await call(`/invoices?${bad}`, { token: T })).status === 400, `invalid filter "${bad}" -> 400`);
}
check((await call('/invoices', { token: other.token })).body.data.length === 0, 'another company sees none of our invoices');

// ---------------------------------------------------------------- invoice export
section('Invoice CSV export');
let csv = await download('/invoices/export', T);
check(csv.status === 200 && /^text\/csv/.test(csv.headers.get('content-type')), 'the export is a CSV file');
check(/filename="factures-\d{4}-\d{2}-\d{2}\.csv"/.test(csv.headers.get('content-disposition')), 'file name factures-YYYY-MM-DD.csv');
check(csv.text.charCodeAt(0) === 0xfeff, 'starts with a UTF-8 BOM (accents open correctly in Excel)');
check(csv.rows.length === 6 && csv.rows[0][0] === 'N° facture', 'header + 5 invoices', csv.rows.length);
check(csv.rows.some((r) => r[3] === `'=HYPERLINK("http://evil")`), 'a formula in a contact name is neutralised');
check(csv.rows.some((r) => r[0] === inv.number && r[9] === '1190,00'), 'amounts use a comma: 1190,00');
for (const qs of ['direction=achat', 'status=paid,overdue', 'q=sonelgaz', `dateField=dueDate&dateFrom=${isoDate(-6)}&dateTo=${isoDate(-1)}`, 'sortBy=total&sortOrder=desc']) {
  const shown = (await list(`${qs}&limit=100`)).data.map((i) => i.number);
  const exported = (await download(`/invoices/export?${qs}`, T)).rows.slice(1).map((r) => r[0]);
  check(JSON.stringify(shown) === JSON.stringify(exported), `export = list for "${qs}"`, { shown, exported });
}
check((await download('/invoices/export?status=foo', T)).status === 400, 'invalid filter -> 400');
check((await download('/invoices/export')).status === 401, 'export needs to be logged in');
check((await download('/invoices/export', other.token)).rows.length === 1, 'another company exports none of our invoices');
check((await download('/invoices/export', viewer.token)).status === 200, 'a viewer can export');

// More than one page and more than the old 100-row limit
const extra = [];
for (let i = 0; i < 100; i += 10) {
  extra.push(...(await Promise.all(Array.from({ length: 10 }, () => newInvoice({ price: 10 })))));
}
csv = await download('/invoices/export', T);
check(csv.rows.length - 1 === 105 && csv.headers.get('x-export-count') === '105', 'exports all 105 invoices (old limit was 100)', csv.rows.length - 1);

// ---------------------------------------------------------------- payments history + export
section('Payment history and CSV export');
// Known gap: purchase invoices stay "draft" (only sales invoices can be sent) and
// drafts cannot be paid, so supplier payments cannot be recorded yet.
const purchasePay = await pay(purchase.id, 100, 'bank_transfer');
if (purchasePay.status !== 201) console.log('NOTE purchase invoices cannot receive payments yet (they stay draft) - team decision needed');
await pay(late.id, 100, 'bank_transfer', isoDate(0), 'VIR-%_77');
const hist = async (qs = '') => (await call(`/payments?${qs}`, { token: T })).body;
let h = await hist();
check(h.pagination.total === 4, 'the history lists the 4 payments', h.pagination);
check(h.summary.received === 1390 && h.summary.paidOut === 0, 'summary: 1390 received, 0 paid out', h.summary);
check(h.data[0].paymentDate >= h.data.at(-1).paymentDate, 'newest payment first');
check(h.data.every((p) => p.recordedBy === 'Status Admin'), 'shows who recorded each payment');
check((await hist('method=cheque')).pagination.total === 1, 'filter by payment method');
check((await hist('direction=vente')).pagination.total === 4 && (await hist('direction=achat')).pagination.total === 0, 'filter by type (client / supplier payments)');
check((await hist(`dateFrom=${isoDate(-1)}&dateTo=${isoDate(-1)}`)).pagination.total === 1, 'filter by payment date');
check((await hist('q=REC-001')).pagination.total === 1, 'search by reference');
check((await hist('q=%25_')).pagination.total === 1, 'searching "%_" finds only the reference that contains it');
check((await hist('limit=3&page=2')).data.length === 1, 'pagination');
csv = await download('/payments/export', T);
check(csv.status === 200 && /filename="paiements-\d{4}-\d{2}-\d{2}\.csv"/.test(csv.headers.get('content-disposition')), 'payments export file paiements-YYYY-MM-DD.csv');
check(csv.rows.length === 5 && csv.rows[0][0] === 'Date du paiement', 'header + 4 payments');
const rec = csv.rows.find((r) => r[6] === 'REC-001');
check(rec && rec[4] === '190,00' && rec[5] === 'Espèces' && rec[2] === 'Paiement client', 'amount, French method name, payment type', rec);
check((await download('/payments/export?method=bank_transfer', T)).rows.length === 2, 'export keeps the filters');
for (const bad of ['method=bitcoin', 'direction=other', 'dateFrom=2026-13-01', 'dateFrom=2026-12-31&dateTo=2026-01-01']) {
  check((await download(`/payments/export?${bad}`, T)).status === 400, `invalid filter "${bad}" -> 400`);
}
check((await download('/payments/export')).status === 401, 'payments export needs to be logged in');
check((await download('/payments/export', other.token)).rows.length === 1, 'another company exports none of our payments');
check((await download('/payments/export', viewer.token)).status === 200, 'a viewer can export payments');

finish();
