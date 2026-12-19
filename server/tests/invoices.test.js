import { describe, it, before, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

const COMPANY_ID = '00000000-0000-4000-8000-0000000000c0';
const CONTACT_UUID = '22222222-2222-4222-8222-222222222201';

let app;
let server;
let baseUrl;
let invoicesRepository;
let buildInvoiceFilterWhereClause;

function emptyListResponse(overrides = {}) {
  return {
    data: [],
    pagination: { page: 1, limit: 10, total: 0, totalPages: 1 },
    summary: {
      receivableTotal: 428450,
      payableTotal: 27300,
      overdueTotal: 124750,
      paidThisMonth: 38400,
      partiallyPaidTotal: 96000,
      statusCounts: {
        draft: 1,
        sent: 1,
        partially_paid: 1,
        paid: 1,
        overdue: 1,
        void: 1,
      },
    },
    ...overrides,
  };
}

async function getJson(path, role = 'viewer') {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'x-dev-role': role },
  });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, headers: res.headers, body };
}

describe('Invoices Filter API (/api/invoices)', () => {
  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DEV_BYPASS_AUTH = 'true';
    process.env.DEV_COMPANY_ID = COMPANY_ID;

    const appMod = await import('../src/app.js');
    const repoMod = await import('../src/modules/invoices/invoices.repository.js');

    app = appMod.default;
    invoicesRepository = repoMod.invoicesRepository;
    buildInvoiceFilterWhereClause = repoMod.buildInvoiceFilterWhereClause;

    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterEach(() => {
    mock.restoreAll();
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('returns metadata for all 6 canonical statuses (GET /api/invoices/statuses)', async () => {
    const res = await getJson('/api/invoices/statuses');

    assert.equal(res.status, 200);
    assert.equal(res.body.data.length, 6);
    assert.deepEqual(
      res.body.data.map((s) => s.code),
      ['draft', 'sent', 'partially_paid', 'paid', 'overdue', 'void']
    );
  });

  // -------------------------------------------------------------------------
  // Individual filter: Status
  // -------------------------------------------------------------------------
  describe('Status filtering (individual)', () => {
    for (const status of ['draft', 'sent', 'partially_paid', 'paid', 'overdue', 'void']) {
      it(`filters by single canonical status "${status}"`, async () => {
        mock.method(invoicesRepository, 'syncOverdueStatuses', async () => 0);
        const listMock = mock.method(invoicesRepository, 'list', async () =>
          emptyListResponse()
        );

        const res = await getJson(`/api/invoices?status=${status}`);

        assert.equal(res.status, 200);
        assert.equal(listMock.mock.callCount(), 1);
        const passed = listMock.mock.calls[0].arguments[0];
        assert.deepEqual(passed.statuses, [status]);
        assert.equal(passed.companyId, COMPANY_ID);
      });
    }

    it('supports comma-separated multi-status and French/English aliases', async () => {
      mock.method(invoicesRepository, 'syncOverdueStatuses', async () => 0);
      const listMock = mock.method(invoicesRepository, 'list', async () =>
        emptyListResponse()
      );

      const res = await getJson('/api/invoices?status=overdue,cancelled,envoyee');

      assert.equal(res.status, 200);
      const passed = listMock.mock.calls[0].arguments[0];
      assert.deepEqual(passed.statuses, ['overdue', 'void', 'sent']);
    });

    it('treats status=all as unfiltered', async () => {
      mock.method(invoicesRepository, 'syncOverdueStatuses', async () => 0);
      const listMock = mock.method(invoicesRepository, 'list', async () =>
        emptyListResponse()
      );

      const res = await getJson('/api/invoices?status=all');

      assert.equal(res.status, 200);
      assert.equal(listMock.mock.calls[0].arguments[0].statuses, undefined);
    });

    it('rejects unknown status values with 400 VALIDATION_ERROR', async () => {
      const res = await getJson('/api/invoices?status=unknown_state', 'admin');

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    });
  });

  // -------------------------------------------------------------------------
  // Individual filter: Date Range
  // -------------------------------------------------------------------------
  describe('Date range filtering (individual)', () => {
    it('filters by dateFrom only', async () => {
      mock.method(invoicesRepository, 'syncOverdueStatuses', async () => 0);
      const listMock = mock.method(invoicesRepository, 'list', async () =>
        emptyListResponse()
      );

      const res = await getJson('/api/invoices?dateFrom=2026-11-01');

      assert.equal(res.status, 200);
      const passed = listMock.mock.calls[0].arguments[0];
      assert.equal(passed.dateFrom, '2026-11-01');
      assert.equal(passed.dateTo, undefined);
      assert.equal(passed.dateField, 'issueDate');
    });

    it('filters by dateTo only', async () => {
      mock.method(invoicesRepository, 'syncOverdueStatuses', async () => 0);
      const listMock = mock.method(invoicesRepository, 'list', async () =>
        emptyListResponse()
      );

      const res = await getJson('/api/invoices?dateTo=2026-11-30');

      assert.equal(res.status, 200);
      const passed = listMock.mock.calls[0].arguments[0];
      assert.equal(passed.dateFrom, undefined);
      assert.equal(passed.dateTo, '2026-11-30');
    });

    it('filters by full date range (dateFrom + dateTo) and supports startDate/endDate aliases', async () => {
      mock.method(invoicesRepository, 'syncOverdueStatuses', async () => 0);
      const listMock = mock.method(invoicesRepository, 'list', async () =>
        emptyListResponse()
      );

      const res = await getJson(
        '/api/invoices?startDate=2026-10-01&endDate=2026-10-31&dateField=dueDate'
      );

      assert.equal(res.status, 200);
      const passed = listMock.mock.calls[0].arguments[0];
      assert.equal(passed.dateFrom, '2026-10-01');
      assert.equal(passed.dateTo, '2026-10-31');
      assert.equal(passed.dateField, 'dueDate');
    });

    it('rejects dateFrom after dateTo with 400 VALIDATION_ERROR', async () => {
      const res = await getJson('/api/invoices?dateFrom=2026-12-15&dateTo=2026-11-01');

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.ok(res.body.error.details.dateRange);
    });

    it('rejects invalid calendar dates like 2026-02-31 with 400 VALIDATION_ERROR', async () => {
      const res = await getJson('/api/invoices?dateFrom=2026-02-31');

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    });

    it('rejects malformed date format with 400 VALIDATION_ERROR', async () => {
      const res = await getJson('/api/invoices?dateTo=24/11/2026');

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    });
  });

  // -------------------------------------------------------------------------
  // Individual filter: Direction (Sales / Purchase)
  // -------------------------------------------------------------------------
  describe('Direction filtering (individual)', () => {
    it('filters by sales direction using "sales" and "vente"', async () => {
      mock.method(invoicesRepository, 'syncOverdueStatuses', async () => 0);
      const listMock = mock.method(invoicesRepository, 'list', async () =>
        emptyListResponse()
      );

      const res1 = await getJson('/api/invoices?direction=sales');
      const res2 = await getJson('/api/invoices?direction=vente');

      assert.equal(res1.status, 200);
      assert.equal(res2.status, 200);
      assert.equal(listMock.mock.calls[0].arguments[0].direction, 'vente');
      assert.equal(listMock.mock.calls[1].arguments[0].direction, 'vente');
    });

    it('filters by purchase direction using "purchase" and "achat"', async () => {
      mock.method(invoicesRepository, 'syncOverdueStatuses', async () => 0);
      const listMock = mock.method(invoicesRepository, 'list', async () =>
        emptyListResponse()
      );

      const res1 = await getJson('/api/invoices?direction=purchase');
      const res2 = await getJson('/api/invoices?direction=achat');

      assert.equal(res1.status, 200);
      assert.equal(res2.status, 200);
      assert.equal(listMock.mock.calls[0].arguments[0].direction, 'achat');
      assert.equal(listMock.mock.calls[1].arguments[0].direction, 'achat');
    });

    it('rejects invalid direction values with 400 VALIDATION_ERROR', async () => {
      const res = await getJson('/api/invoices?direction=refund');

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    });
  });

  // -------------------------------------------------------------------------
  // Combined filters
  // -------------------------------------------------------------------------
  describe('Combined filters', () => {
    it('combines status + direction', async () => {
      mock.method(invoicesRepository, 'syncOverdueStatuses', async () => 0);
      const listMock = mock.method(invoicesRepository, 'list', async () =>
        emptyListResponse()
      );

      const res = await getJson('/api/invoices?status=sent,partially_paid&direction=sales');

      assert.equal(res.status, 200);
      const passed = listMock.mock.calls[0].arguments[0];
      assert.deepEqual(passed.statuses, ['sent', 'partially_paid']);
      assert.equal(passed.direction, 'vente');
    });

    it('combines status + date range', async () => {
      mock.method(invoicesRepository, 'syncOverdueStatuses', async () => 0);
      const listMock = mock.method(invoicesRepository, 'list', async () =>
        emptyListResponse()
      );

      const res = await getJson(
        '/api/invoices?status=overdue&dateFrom=2026-10-01&dateTo=2026-12-01'
      );

      assert.equal(res.status, 200);
      const passed = listMock.mock.calls[0].arguments[0];
      assert.deepEqual(passed.statuses, ['overdue']);
      assert.equal(passed.dateFrom, '2026-10-01');
      assert.equal(passed.dateTo, '2026-12-01');
    });

    it('combines direction + date range', async () => {
      mock.method(invoicesRepository, 'syncOverdueStatuses', async () => 0);
      const listMock = mock.method(invoicesRepository, 'list', async () =>
        emptyListResponse()
      );

      const res = await getJson(
        '/api/invoices?direction=purchase&dateFrom=2026-09-01&dateTo=2026-11-30'
      );

      assert.equal(res.status, 200);
      const passed = listMock.mock.calls[0].arguments[0];
      assert.equal(passed.direction, 'achat');
      assert.equal(passed.dateFrom, '2026-09-01');
      assert.equal(passed.dateTo, '2026-11-30');
    });

    it('combines status + direction + date range + search + contactId + sorting + pagination', async () => {
      mock.method(invoicesRepository, 'syncOverdueStatuses', async () => 0);
      const listMock = mock.method(invoicesRepository, 'list', async () =>
        emptyListResponse()
      );

      const res = await getJson(
        `/api/invoices?status=paid&direction=sales&dateFrom=2026-01-01&dateTo=2026-12-31&q=Tassili&contactId=${CONTACT_UUID}&sortBy=balance&sortOrder=asc&page=2&limit=20`
      );

      assert.equal(res.status, 200);
      const passed = listMock.mock.calls[0].arguments[0];
      assert.deepEqual(passed.statuses, ['paid']);
      assert.equal(passed.direction, 'vente');
      assert.equal(passed.dateFrom, '2026-01-01');
      assert.equal(passed.dateTo, '2026-12-31');
      assert.equal(passed.q, 'Tassili');
      assert.equal(passed.contactId, CONTACT_UUID);
      assert.equal(passed.sortBy, 'balance');
      assert.equal(passed.sortOrder, 'asc');
      assert.equal(passed.page, 2);
      assert.equal(passed.limit, 20);
    });

    it('ignores empty query params cleanly (e.g. ?status=&direction=&dateFrom=&dateTo=)', async () => {
      mock.method(invoicesRepository, 'syncOverdueStatuses', async () => 0);
      const listMock = mock.method(invoicesRepository, 'list', async () =>
        emptyListResponse()
      );

      const res = await getJson('/api/invoices?status=&direction=&dateFrom=&dateTo=&q=');

      assert.equal(res.status, 200);
      const passed = listMock.mock.calls[0].arguments[0];
      assert.equal(passed.statuses, undefined);
      assert.equal(passed.direction, undefined);
      assert.equal(passed.dateFrom, undefined);
      assert.equal(passed.dateTo, undefined);
      assert.equal(passed.q, undefined);
    });
  });

  // -------------------------------------------------------------------------
  // SQL WHERE-clause builder unit tests (guarantees SQL & company isolation)
  // -------------------------------------------------------------------------
  describe('buildInvoiceFilterWhereClause SQL builder', () => {
    it('always enforces company_id = $1 and builds parameterized conditions for combined filters', () => {
      const { whereClause, params } = buildInvoiceFilterWhereClause({
        companyId: COMPANY_ID,
        statuses: ['sent', 'overdue'],
        direction: 'vente',
        dateFrom: '2026-10-01',
        dateTo: '2026-11-30',
        dateField: 'issueDate',
        q: 'El Amel',
      });
      
      assert.strictEqual(
        whereClause,
        "WHERE i.company_id = $1 AND i.status = ANY($2::text[]) AND i.direction = $3 AND (i.number ILIKE $4 OR COALESCE(i.supplier_reference, '') ILIKE $4 OR c.name ILIKE $4 OR c.email ILIKE $4) AND i.issue_date >= $5::date AND i.issue_date <= $6::date"
      );

      assert.deepEqual(params, [
        COMPANY_ID,
        ['sent', 'overdue'],
        'vente',
        '%El Amel%',
        '2026-10-01',
        '2026-11-30',
      ]);
    });

    it('switches date column to i.due_date when dateField is "dueDate"', () => {
      const { whereClause, params } = buildInvoiceFilterWhereClause({
        companyId: COMPANY_ID,
        dateFrom: '2026-11-01',
        dateTo: '2026-12-01',
        dateField: 'dueDate',
      });

      assert.ok(whereClause.includes('i.due_date >= $2::date'));
      assert.ok(whereClause.includes('i.due_date <= $3::date'));
      assert.deepEqual(params, [COMPANY_ID, '2026-11-01', '2026-12-01']);
    });

    it('throws if companyId is missing', () => {
      assert.throws(() => buildInvoiceFilterWhereClause({}));
    });
  });
});
