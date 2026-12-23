/**
 * Dashboard totals (GET /api/dashboard → totals): every total must equal the sum
 * of the invoices it is made of. The expected values are added up here, invoice
 * by invoice, independently of dashboard.calculations.js.
 * Uses the local auth bypass (DEV_BYPASS_AUTH=true); the database is replaced by
 * a mock of dashboardRepository.
 */
import { describe, it, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { computeTotals } from '../src/modules/dashboard/dashboard.calculations.js';

const COMPANY_ID = '00000000-0000-4000-8000-0000000000c0';
const STATUSES = ['draft', 'sent', 'partially_paid', 'paid', 'overdue', 'void'];

function invoice(direction, status, total, paidAmount = 0) {
  return {
    id: `${direction}-${status}-${total}-${paidAmount}`,
    direction,
    status,
    total,
    paidAmount,
    balance: Math.round((total - paidAmount) * 100) / 100,
    dueDate: '2027-01-31',
  };
}

// Every status and both directions, with amounts that have cents.
const INVOICES = [
  invoice('vente', 'paid', 119000, 119000),
  invoice('vente', 'paid', 2380.5, 2380.5),
  invoice('vente', 'sent', 59500.99),
  invoice('vente', 'partially_paid', 35700, 10000.25),
  invoice('vente', 'overdue', 11900.1, 0),
  invoice('vente', 'overdue', 4760, 4000),
  invoice('vente', 'draft', 23800),
  invoice('vente', 'void', 5950),
  invoice('achat', 'paid', 47600, 47600),
  invoice('achat', 'sent', 1190.45),
  invoice('achat', 'partially_paid', 8330, 3000),
  invoice('achat', 'overdue', 2975.3, 975.3),
  invoice('achat', 'draft', 1000),
  invoice('achat', 'void', 700, 200),
];

/** Exact sum of a money field (in cents, then back to DA). */
function sum(list, field) {
  return list.reduce((cents, inv) => cents + Math.round(Number(inv[field]) * 100), 0) / 100;
}

const isCounted = (inv) => inv.status !== 'draft' && inv.status !== 'void';

function expectedGroup(list) {
  return {
    count: list.length,
    total: sum(list, 'total'),
    paid: sum(list, 'paidAmount'),
    balance: sum(list, 'balance'),
  };
}

describe('Dashboard totals — calculation (computeTotals)', () => {
  const totals = computeTotals(INVOICES);

  it('counts every invoice of the company', () => {
    assert.equal(totals.invoiceCount, INVOICES.length);
  });

  it('sales = sum of the client invoices (without drafts and void)', () => {
    const sales = INVOICES.filter((inv) => inv.direction === 'vente' && isCounted(inv));
    assert.deepEqual(totals.sales, expectedGroup(sales));
  });

  it('purchases = sum of the supplier invoices (without drafts and void)', () => {
    const purchases = INVOICES.filter((inv) => inv.direction === 'achat' && isCounted(inv));
    assert.deepEqual(totals.purchases, expectedGroup(purchases));
  });

  it('total = paid + remaining balance, for sales and for purchases', () => {
    for (const group of [totals.sales, totals.purchases]) {
      assert.equal(Math.round(group.paid * 100) + Math.round(group.balance * 100), Math.round(group.total * 100));
    }
  });

  it('each status = number and sum of the invoices with that status', () => {
    for (const status of STATUSES) {
      const list = INVOICES.filter((inv) => inv.status === status);
      assert.deepEqual(totals.byStatus[status], { count: list.length, total: sum(list, 'total') }, status);
    }
  });

  it('the status counts add up to the number of invoices', () => {
    const count = STATUSES.reduce((n, status) => n + totals.byStatus[status].count, 0);
    assert.equal(count, totals.invoiceCount);
  });

  it('sent + partially paid + paid + overdue = sales + purchases', () => {
    const byStatusCents = ['sent', 'partially_paid', 'paid', 'overdue'].reduce(
      (cents, status) => cents + Math.round(totals.byStatus[status].total * 100),
      0
    );
    const salesAndPurchasesCents =
      Math.round(totals.sales.total * 100) + Math.round(totals.purchases.total * 100);
    assert.equal(byStatusCents, salesAndPurchasesCents);
  });

  it('drafts and void invoices are not in the sales / purchases totals', () => {
    const onlyExcluded = computeTotals([
      invoice('vente', 'draft', 1000),
      invoice('vente', 'void', 2000),
      invoice('achat', 'draft', 3000),
      invoice('achat', 'void', 4000, 500),
    ]);
    assert.deepEqual(onlyExcluded.sales, { count: 0, total: 0, paid: 0, balance: 0 });
    assert.deepEqual(onlyExcluded.purchases, { count: 0, total: 0, paid: 0, balance: 0 });
    assert.equal(onlyExcluded.byStatus.draft.count, 2);
    assert.equal(onlyExcluded.byStatus.void.total, 6000);
  });

  it('adds amounts with cents exactly (no floating point error)', () => {
    const totalsCents = computeTotals([
      invoice('vente', 'sent', 0.1),
      invoice('vente', 'sent', 0.2),
      ...Array.from({ length: 1000 }, () => invoice('achat', 'sent', 0.01)),
    ]);
    assert.equal(totalsCents.sales.total, 0.3);
    assert.equal(totalsCents.purchases.total, 10);
    assert.equal(totalsCents.purchases.count, 1000);
  });

  it('accepts amounts given as strings (as PostgreSQL NUMERIC returns them)', () => {
    const fromDb = computeTotals([
      { direction: 'vente', status: 'partially_paid', total: '1500.75', paidAmount: '500.25', balance: '1000.50' },
    ]);
    assert.deepEqual(fromDb.sales, { count: 1, total: 1500.75, paid: 500.25, balance: 1000.5 });
  });

  it('returns zeros when the company has no invoice', () => {
    const none = computeTotals([]);
    assert.equal(none.invoiceCount, 0);
    assert.deepEqual(none.sales, { count: 0, total: 0, paid: 0, balance: 0 });
    for (const status of STATUSES) assert.deepEqual(none.byStatus[status], { count: 0, total: 0 });
  });
});

describe('Dashboard totals — API (GET /api/dashboard)', () => {
  let server;
  let baseUrl;
  let dashboardRepository;
  let pool;

  async function getDashboard(role = 'admin') {
    const res = await fetch(`${baseUrl}/api/dashboard`, { headers: { 'x-dev-role': role } });
    return { status: res.status, body: await res.json() };
  }

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DEV_BYPASS_AUTH = 'true';
    process.env.DEV_COMPANY_ID = COMPANY_ID;

    const app = (await import('../src/app.js')).default;
    dashboardRepository = (await import('../src/modules/dashboard/dashboard.repository.js')).dashboardRepository;
    pool = (await import('../src/config/pool.js')).pool;

    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  // The payments of the month are tested in dashboard.metrics.test.js.
  beforeEach(() => {
    mock.method(dashboardRepository, 'listPaymentsBetween', async () => []);
    mock.method(dashboardRepository, 'syncOverdueStatuses', async () => 0);
  });
  afterEach(() => mock.restoreAll());

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
  });

  it('returns totals equal to the sum of the company invoices', async () => {
    mock.method(dashboardRepository, 'listInvoices', async () => INVOICES);

    const res = await getDashboard();

    assert.equal(res.status, 200);
    const { totals } = res.body.data;
    assert.equal(totals.invoiceCount, INVOICES.length);
    assert.equal(totals.sales.total, sum(INVOICES.filter((i) => i.direction === 'vente' && isCounted(i)), 'total'));
    assert.equal(totals.purchases.balance, sum(INVOICES.filter((i) => i.direction === 'achat' && isCounted(i)), 'balance'));
    assert.equal(totals.byStatus.overdue.total, sum(INVOICES.filter((i) => i.status === 'overdue'), 'total'));
    assert.ok(!Number.isNaN(Date.parse(res.body.data.generatedAt)));
  });

  it('refreshes overdue statuses of the company before reading the invoices', async () => {
    const order = [];
    dashboardRepository.syncOverdueStatuses.mock.mockImplementation(async (companyId) => {
      order.push(`sync:${companyId}`);
      return 1;
    });
    mock.method(dashboardRepository, 'listInvoices', async () => {
      order.push('list');
      return [];
    });

    await getDashboard('viewer');

    assert.deepEqual(order, [`sync:${COMPANY_ID}`, 'list']);
  });

  it('only reads the invoices of the logged-in user company', async () => {
    const listInvoices = mock.method(dashboardRepository, 'listInvoices', async () => []);

    await getDashboard();

    assert.equal(listInvoices.mock.callCount(), 1);
    assert.deepEqual(listInvoices.mock.calls[0].arguments, [COMPANY_ID]);
  });

  for (const role of ['admin', 'accountant', 'viewer']) {
    it(`is readable by the ${role} role`, async () => {
      mock.method(dashboardRepository, 'listInvoices', async () => INVOICES);

      const res = await getDashboard(role);

      assert.equal(res.status, 200);
      assert.equal(res.body.data.totals.invoiceCount, INVOICES.length);
    });
  }

  it('answers 500 without totals when the database fails', async () => {
    mock.method(dashboardRepository, 'listInvoices', async () => {
      throw new Error('connection lost');
    });
    mock.method(console, 'error', () => {}); // the error handler logs the error

    const res = await getDashboard();

    assert.equal(res.status, 500);
    assert.equal(res.body.data, undefined);
  });
});
