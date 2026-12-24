/**
 * Invoice CSV export (GET /api/invoices/export) and the shared CSV helper.
 * Uses the dev auth bypass; the database is replaced by mocks of invoicesRepository.
 */
import { describe, it, before, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { buildCsv, csvCell, csvFilename, formatCsvAmount } from '../src/shared/csv.js';

const COMPANY_ID = '00000000-0000-4000-8000-0000000000c0';

const sampleInvoice = (overrides = {}) => ({
  id: '11111111-1111-4111-8111-111111111111',
  number: 'INV-2026-0001',
  supplierReference: null,
  contactName: 'Boulangerie El Amel',
  contactEmail: 'amel@example.dz',
  direction: 'vente',
  archived: false,
  createdAt: '2026-12-01',
  dueDate: '2026-12-31',
  subtotal: 1000,
  taxTotal: 190,
  total: 1190,
  paidAmount: 500,
  balance: 690,
  status: 'partially_paid',
  statusLabel: 'Partiellement payée',
  ...overrides,
});

function parseCsv(text) {
  return text
    .replace(/^\uFEFF/, '')
    .trim()
    .split('\r\n')
    .map((line) => line.slice(1, -1).split('";"').map((cell) => cell.replace(/""/g, '"')));
}

describe('CSV helper (shared/csv.js)', () => {
  it('starts with a UTF-8 BOM, uses ";" and CRLF line ends', () => {
    const csv = buildCsv(['A', 'B'], [['1', '2']]);
    assert.equal(csv.charCodeAt(0), 0xfeff);
    assert.equal(csv, '\uFEFF"A";"B"\r\n"1";"2"\r\n');
  });

  it('doubles quotes inside a cell', () => {
    assert.equal(csvCell('Le "Grand" Café'), '"Le ""Grand"" Café"');
  });

  it('neutralises formulas (= + - @ tab) so Excel shows them as text', () => {
    for (const value of ['=1+1', '+213555', '-2+3', '@SUM(A1)', '\tcmd']) {
      assert.equal(csvCell(value), `"'${value}"`, value);
    }
    assert.equal(csvCell(-12.5), '"-12.5"', 'real numbers are not changed');
    assert.equal(csvCell('Alger'), '"Alger"');
  });

  it('formats amounts with 2 decimals and a comma', () => {
    assert.equal(formatCsvAmount(1234.5), '1234,50');
    assert.equal(formatCsvAmount('0.1'), '0,10');
    assert.equal(formatCsvAmount(null), '0,00');
    assert.equal(formatCsvAmount('abc'), '0,00');
  });

  it('names the file with the date', () => {
    assert.equal(csvFilename('factures', new Date(2026, 0, 5)), 'factures-2026-01-05.csv');
  });
});

let server;
let baseUrl;
let invoicesRepository;

async function exportRequest(query = '', role = 'admin') {
  const res = await fetch(`${baseUrl}/api/invoices/export${query}`, { headers: { 'x-dev-role': role } });
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes) };
}

describe('GET /api/invoices/export', () => {
  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DEV_BYPASS_AUTH = 'true';
    process.env.DEV_COMPANY_ID = COMPANY_ID;
    const app = (await import('../src/app.js')).default;
    invoicesRepository = (await import('../src/modules/invoices/invoices.repository.js')).invoicesRepository;
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(() => mock.restoreAll());

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  function mockRepository(rows = [sampleInvoice()], truncated = false) {
    mock.method(invoicesRepository, 'syncOverdueStatuses', async () => 0);
    return mock.method(invoicesRepository, 'listForExport', async () => ({ data: rows, truncated }));
  }

  it('downloads a CSV file named factures-YYYY-MM-DD.csv', async () => {
    mockRepository();
    const res = await exportRequest();

    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/csv; charset=utf-8/);
    assert.match(res.headers.get('content-disposition'), /^attachment; filename="factures-\d{4}-\d{2}-\d{2}\.csv"$/);
    assert.equal(res.text.charCodeAt(0), 0xfeff);
    assert.equal(res.headers.get('x-export-count'), '1');
  });

  it('writes one row per invoice with French dates and amounts', async () => {
    mockRepository([sampleInvoice(), sampleInvoice({ number: 'PUR-2026-0001', direction: 'achat', supplierReference: 'SG-778', archived: true })]);
    const rows = parseCsv((await exportRequest()).text);
    const header = rows[0];

    assert.equal(rows.length, 3);
    assert.deepEqual(header.slice(0, 3), ['N° facture', 'Type', 'Réf. fournisseur']);
    const sale = Object.fromEntries(header.map((h, i) => [h, rows[1][i]]));
    assert.equal(sale['Type'], 'Vente');
    assert.equal(sale['Date de facture'], '01/12/2026');
    assert.equal(sale['Échéance'], '31/12/2026');
    assert.equal(sale['Total TTC (DA)'], '1190,00');
    assert.equal(sale['Payé (DA)'], '500,00');
    assert.equal(sale['Solde (DA)'], '690,00');
    assert.equal(sale['Statut'], 'Partiellement payée');
    assert.equal(sale['Archivée'], 'Non');
    const purchase = Object.fromEntries(header.map((h, i) => [h, rows[2][i]]));
    assert.equal(purchase['Type'], 'Achat');
    assert.equal(purchase['Réf. fournisseur'], 'SG-778');
    assert.equal(purchase['Archivée'], 'Oui');
  });

  it('passes the current list filters and the company from the token', async () => {
    const list = mockRepository();
    await exportRequest(
      '?status=sent,overdue&direction=achat&q=%20sonel%20&dateFrom=2026-01-01&dateTo=2026-06-30&dateField=dueDate&period=this_month&sortBy=total&sortOrder=asc&companyId=99999999-9999-4999-8999-999999999999'
    );

    const filters = list.mock.calls[0].arguments[0];
    assert.equal(filters.companyId, COMPANY_ID, 'company comes from the token, not the query');
    assert.deepEqual(filters.statuses, ['sent', 'overdue']);
    assert.equal(filters.direction, 'achat');
    assert.equal(filters.q, 'sonel');
    assert.equal(filters.dateFrom, '2026-01-01');
    assert.equal(filters.dateTo, '2026-06-30');
    assert.equal(filters.dateField, 'dueDate');
    assert.equal(filters.period, 'this_month');
    assert.equal(filters.sortBy, 'total');
    assert.equal(filters.sortOrder, 'asc');
  });

  it('updates overdue statuses before exporting', async () => {
    mockRepository();
    await exportRequest();
    assert.equal(invoicesRepository.syncOverdueStatuses.mock.calls[0].arguments[0], COMPANY_ID);
  });

  it('exports an empty file (header only) when nothing matches', async () => {
    mockRepository([]);
    const res = await exportRequest('?status=paid');
    assert.equal(res.status, 200);
    assert.equal(parseCsv(res.text).length, 1);
    assert.equal(res.headers.get('x-export-count'), '0');
  });

  it('neutralises formulas typed in contact names', async () => {
    mockRepository([sampleInvoice({ contactName: '=HYPERLINK("http://evil")' })]);
    const rows = parseCsv((await exportRequest()).text);
    assert.equal(rows[1][3], `'=HYPERLINK("http://evil")`);
  });

  it('says when the export was cut at the maximum number of rows', async () => {
    mockRepository([sampleInvoice()], true);
    const res = await exportRequest();
    assert.equal(res.headers.get('x-export-truncated'), 'true');
  });

  for (const query of ['?status=banana', '?dateFrom=2026-12-31&dateTo=2026-01-01', '?sortBy=password', '?period=yesterday']) {
    it(`rejects invalid filters (${query}) with 400`, async () => {
      const list = mockRepository();
      const res = await exportRequest(query);
      assert.equal(res.status, 400);
      assert.equal(list.mock.callCount(), 0);
    });
  }

  for (const role of ['admin', 'accountant', 'viewer']) {
    it(`is allowed for ${role} (invoices.export)`, async () => {
      mockRepository();
      assert.equal((await exportRequest('', role)).status, 200);
    });
  }
});
