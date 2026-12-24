/**
 * Payment history (GET /api/payments) and CSV export (GET /api/payments/export).
 * Uses the dev auth bypass; the database is replaced by mocks of paymentsRepository
 * (and of pool.query for the WHERE-clause checks).
 */
import { describe, it, before, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

const COMPANY_ID = '00000000-0000-4000-8000-0000000000c0';

const samplePayment = (overrides = {}) => ({
  id: '22222222-2222-4222-8222-222222222222',
  invoiceId: '11111111-1111-4111-8111-111111111111',
  invoiceNumber: 'INV-2026-0001',
  direction: 'vente',
  contactName: 'Boulangerie El Amel',
  amount: 1500.5,
  paymentDate: '2026-12-20',
  method: 'bank_transfer',
  reference: 'VIR-001',
  notes: 'Acompte',
  recordedBy: 'Sara Benali',
  createdAt: '2026-12-20T10:00:00.000Z',
  ...overrides,
});

function parseCsv(text) {
  return text
    .replace(/^\uFEFF/, '')
    .trim()
    .split('\r\n')
    .map((line) => line.slice(1, -1).split('";"').map((cell) => cell.replace(/""/g, '"')));
}

let server;
let baseUrl;
let paymentsRepository;
let buildPaymentFilterWhereClause;

async function get(path, role = 'admin') {
  const res = await fetch(`${baseUrl}${path}`, { headers: { 'x-dev-role': role } });
  const bytes = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // CSV
  }
  return { status: res.status, headers: res.headers, text, json };
}

describe('Payments history and export', () => {
  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DEV_BYPASS_AUTH = 'true';
    process.env.DEV_COMPANY_ID = COMPANY_ID;
    const app = (await import('../src/app.js')).default;
    const repoModule = await import('../src/modules/payments/payments.repository.js');
    paymentsRepository = repoModule.paymentsRepository;
    buildPaymentFilterWhereClause = repoModule.buildPaymentFilterWhereClause;
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(() => mock.restoreAll());

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  describe('WHERE clause', () => {
    it('always starts with the company and adds each filter as a parameter', () => {
      const { whereClause, params } = buildPaymentFilterWhereClause({
        companyId: COMPANY_ID,
        dateFrom: '2026-01-01',
        dateTo: '2026-01-31',
        method: 'cash',
        direction: 'achat',
        q: 'sonelgaz',
      });
      assert.match(whereClause, /^WHERE p\.company_id = \$1/);
      assert.deepEqual(params, [COMPANY_ID, '2026-01-01', '2026-01-31', 'cash', 'achat', '%sonelgaz%']);
      assert.ok(!whereClause.includes('sonelgaz'), 'values are never put inside the SQL text');
    });

    it('escapes % and _ typed in the search', () => {
      const { params } = buildPaymentFilterWhereClause({ companyId: COMPANY_ID, q: '50%_off' });
      assert.equal(params[1], '%50\\%\\_off%');
    });

    it('refuses to build a query without a company', () => {
      assert.throws(() => buildPaymentFilterWhereClause({}));
    });
  });

  describe('GET /api/payments', () => {
    it('returns the page, pagination and summary', async () => {
      const result = {
        data: [samplePayment()],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        summary: { count: 1, received: 1500.5, paidOut: 0 },
      };
      const list = mock.method(paymentsRepository, 'listPayments', async () => result);

      const res = await get('/api/payments?method=bank_transfer&direction=vente&q=%20amel%20&dateFrom=2026-12-01&dateTo=2026-12-31&page=2&limit=10');

      assert.equal(res.status, 200);
      assert.deepEqual(res.json, result);
      const filters = list.mock.calls[0].arguments[0];
      assert.equal(filters.companyId, COMPANY_ID);
      assert.equal(filters.method, 'bank_transfer');
      assert.equal(filters.direction, 'vente');
      assert.equal(filters.q, 'amel');
      assert.equal(filters.dateFrom, '2026-12-01');
      assert.equal(filters.dateTo, '2026-12-31');
      assert.equal(filters.page, 2);
      assert.equal(filters.limit, 10);
    });

    it('treats "all" as no filter', async () => {
      const list = mock.method(paymentsRepository, 'listPayments', async () => ({ data: [], pagination: {}, summary: {} }));
      await get('/api/payments?method=all&direction=all');
      const filters = list.mock.calls[0].arguments[0];
      assert.equal(filters.method, undefined);
      assert.equal(filters.direction, undefined);
    });

    for (const role of ['admin', 'accountant', 'viewer']) {
      it(`is readable by ${role}`, async () => {
        mock.method(paymentsRepository, 'listPayments', async () => ({ data: [], pagination: {}, summary: {} }));
        assert.equal((await get('/api/payments', role)).status, 200);
      });
    }
  });

  describe('GET /api/payments/export', () => {
    it('downloads paiements-YYYY-MM-DD.csv with one row per payment', async () => {
      mock.method(paymentsRepository, 'listPaymentsForExport', async () => ({
        data: [
          samplePayment(),
          samplePayment({ id: 'x', invoiceNumber: 'PUR-2026-0002', direction: 'achat', contactName: 'Sonelgaz', method: 'cheque', amount: 200, recordedBy: null }),
        ],
        truncated: false,
      }));

      const res = await get('/api/payments/export');

      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /^text\/csv; charset=utf-8/);
      assert.match(res.headers.get('content-disposition'), /^attachment; filename="paiements-\d{4}-\d{2}-\d{2}\.csv"$/);
      assert.equal(res.text.charCodeAt(0), 0xfeff);
      assert.equal(res.headers.get('x-export-count'), '2');

      const rows = parseCsv(res.text);
      assert.deepEqual(rows[0], [
        'Date du paiement', 'N° facture', 'Type', 'Contact', 'Montant (DA)',
        'Mode de paiement', 'Référence', 'Notes', 'Enregistré par',
      ]);
      assert.deepEqual(rows[1], [
        '20/12/2026', 'INV-2026-0001', 'Paiement client', 'Boulangerie El Amel', '1500,50',
        'Virement bancaire', 'VIR-001', 'Acompte', 'Sara Benali',
      ]);
      assert.equal(rows[2][2], 'Paiement fournisseur');
      assert.equal(rows[2][5], 'Chèque');
      assert.equal(rows[2][8], '');
    });

    it('uses the same filters as the history, with the company from the token', async () => {
      const exp = mock.method(paymentsRepository, 'listPaymentsForExport', async () => ({ data: [], truncated: false }));
      await get('/api/payments/export?method=cash&direction=achat&q=chq&dateFrom=2026-01-01&dateTo=2026-02-01&companyId=99999999-9999-4999-8999-999999999999');
      const filters = exp.mock.calls[0].arguments[0];
      assert.equal(filters.companyId, COMPANY_ID);
      assert.equal(filters.method, 'cash');
      assert.equal(filters.direction, 'achat');
      assert.equal(filters.q, 'chq');
      assert.equal(filters.dateFrom, '2026-01-01');
      assert.equal(filters.dateTo, '2026-02-01');
    });

    it('neutralises formulas in notes and references', async () => {
      mock.method(paymentsRepository, 'listPaymentsForExport', async () => ({
        data: [samplePayment({ notes: '=cmd|"/C calc"!A0', reference: '+33' })],
        truncated: false,
      }));
      const rows = parseCsv((await get('/api/payments/export')).text);
      assert.equal(rows[1][7], `'=cmd|"/C calc"!A0`);
      assert.equal(rows[1][6], "'+33");
    });

    it('exports only the header when nothing matches', async () => {
      mock.method(paymentsRepository, 'listPaymentsForExport', async () => ({ data: [], truncated: false }));
      const res = await get('/api/payments/export?method=card');
      assert.equal(parseCsv(res.text).length, 1);
      assert.equal(res.headers.get('x-export-count'), '0');
    });

    for (const query of ['?method=bitcoin', '?direction=other', '?dateFrom=2026-02-30', '?dateFrom=01/02/2026', '?dateFrom=2026-12-31&dateTo=2026-01-01']) {
      it(`rejects ${query} with 400`, async () => {
        const exp = mock.method(paymentsRepository, 'listPaymentsForExport', async () => ({ data: [], truncated: false }));
        const res = await get(`/api/payments/export${query}`);
        assert.equal(res.status, 400);
        assert.equal(res.json.error.code, 'VALIDATION_ERROR');
        assert.equal(exp.mock.callCount(), 0);
      });
    }

    for (const role of ['admin', 'accountant', 'viewer']) {
      it(`is allowed for ${role} (payments.export)`, async () => {
        mock.method(paymentsRepository, 'listPaymentsForExport', async () => ({ data: [], truncated: false }));
        assert.equal((await get('/api/payments/export', role)).status, 200);
      });
    }
  });
});
