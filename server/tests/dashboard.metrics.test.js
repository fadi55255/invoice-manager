/**
 * Dashboard financial metrics (GET /api/dashboard → metrics): receivable, payable,
 * overdue and paid this month, each checked against the invoice and payment data.
 * The expected values are computed here, from the data, independently of
 * dashboard.calculations.js. Definitions: docs/design/DASHBOARD.md.
 */
import { describe, it, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMetrics,
  monthRange,
  toISODate,
} from '../src/modules/dashboard/dashboard.calculations.js';

const COMPANY_ID = '00000000-0000-4000-8000-0000000000c0';
const TODAY = '2026-12-11';

let nextId = 1;
function invoice(direction, status, total, paidAmount, dueDate) {
  return {
    id: `inv-${nextId++}`,
    direction,
    status,
    total,
    paidAmount,
    balance: Math.round((total - paidAmount) * 100) / 100,
    dueDate,
  };
}

// A month of activity of one company, seen on 11/12/2026.
const INVOICES = [
  // Clients (vente)
  invoice('vente', 'sent', 59500, 0, '2027-01-10'), //            open, not due
  invoice('vente', 'sent', 11900.5, 0, '2026-12-11'), //          open, due TODAY → not overdue yet
  invoice('vente', 'sent', 23800.25, 0, '2026-12-01'), //         open, past due, job not run yet → overdue
  invoice('vente', 'partially_paid', 35700, 15700.75, '2026-12-31'), // open, not due
  invoice('vente', 'overdue', 47600, 0, '2026-11-15'), //         overdue
  invoice('vente', 'overdue', 9520, 4520, '2026-11-30'), //       overdue, partly paid
  invoice('vente', 'paid', 119000, 119000, '2026-11-01'), //      paid, past due → not open
  invoice('vente', 'draft', 5000, 0, '2026-10-01'), //            draft → never counted
  invoice('vente', 'void', 7000, 0, '2026-10-01'), //             void → never counted
  // Suppliers (achat)
  invoice('achat', 'sent', 1190.4, 0, '2027-02-01'), //           open, not due
  invoice('achat', 'partially_paid', 8330, 3330, '2026-12-05'), // open, past due → overdue
  invoice('achat', 'overdue', 2975.6, 0, '2026-11-20'), //        overdue
  invoice('achat', 'paid', 47600, 47600, '2026-12-20'), //        paid → not open
  invoice('achat', 'void', 3000, 1000, '2026-09-01'), //          void → never counted
];

const PAYMENTS = [
  { direction: 'vente', amount: 119000, paymentDate: '2026-12-01' }, // first day of the month
  { direction: 'vente', amount: 15700.75, paymentDate: '2026-12-09' },
  { direction: 'vente', amount: 4520, paymentDate: '2026-12-31' }, //   last day of the month
  { direction: 'vente', amount: 1000, paymentDate: '2026-11-30' }, //   last month → not counted
  { direction: 'vente', amount: 2000, paymentDate: '2027-01-01' }, //   next month → not counted
  { direction: 'achat', amount: 47600, paymentDate: '2026-12-03' },
  { direction: 'achat', amount: 3330, paymentDate: '2026-12-10' },
  { direction: 'achat', amount: 500, paymentDate: '2026-11-02' }, //    last month → not counted
];

/** Exact sum of a money field (in cents, then back to DA). */
function sum(list, field) {
  return list.reduce((cents, item) => cents + Math.round(Number(item[field]) * 100), 0) / 100;
}

const OPEN = ['sent', 'partially_paid', 'overdue'];
const isOpen = (inv) => OPEN.includes(inv.status) && inv.balance > 0;
const isLate = (inv) => isOpen(inv) && (inv.status === 'overdue' || inv.dueDate < TODAY);
const inDecember = (p) => p.paymentDate >= '2026-12-01' && p.paymentDate <= '2026-12-31';

describe('Dashboard metrics — checked against the invoice data (computeMetrics)', () => {
  const metrics = computeMetrics(INVOICES, PAYMENTS, TODAY);

  describe('À recevoir (receivable)', () => {
    const open = INVOICES.filter((inv) => inv.direction === 'vente' && isOpen(inv));

    it('= sum of the balances of the unpaid client invoices', () => {
      assert.equal(metrics.receivable.amount, sum(open, 'balance'));
      assert.equal(metrics.receivable.amount, 167800);
    });

    it('counts the unpaid client invoices', () => {
      assert.equal(metrics.receivable.count, open.length);
      assert.equal(metrics.receivable.count, 6);
    });

    it('ignores paid, draft and void invoices and supplier invoices', () => {
      const only = computeMetrics(
        [
          invoice('vente', 'paid', 1000, 1000, '2026-12-01'),
          invoice('vente', 'draft', 2000, 0, '2026-12-01'),
          invoice('vente', 'void', 3000, 0, '2026-12-01'),
          invoice('achat', 'sent', 4000, 0, '2027-01-01'),
        ],
        [],
        TODAY
      );
      assert.deepEqual(only.receivable, { count: 0, amount: 0 });
    });

    it('ignores an open invoice whose balance is already 0', () => {
      const zero = computeMetrics([invoice('vente', 'partially_paid', 500, 500, '2027-01-01')], [], TODAY);
      assert.deepEqual(zero.receivable, { count: 0, amount: 0 });
    });
  });

  describe('À payer (payable)', () => {
    const open = INVOICES.filter((inv) => inv.direction === 'achat' && isOpen(inv));

    it('= sum of the balances of the unpaid supplier invoices', () => {
      assert.equal(metrics.payable.amount, sum(open, 'balance'));
      assert.equal(metrics.payable.amount, 9166);
    });

    it('counts the unpaid supplier invoices', () => {
      assert.equal(metrics.payable.count, open.length);
      assert.equal(metrics.payable.count, 3);
    });

    it('receivable + payable = all open balances', () => {
      const allOpenCents = Math.round(sum(INVOICES.filter(isOpen), 'balance') * 100);
      assert.equal(
        Math.round(metrics.receivable.amount * 100) + Math.round(metrics.payable.amount * 100),
        allOpenCents
      );
    });
  });

  describe('En retard (overdue)', () => {
    const late = INVOICES.filter(isLate);

    it('= sum of the balances of the open invoices past their due date', () => {
      assert.equal(metrics.overdue.amount, sum(late, 'balance'));
      assert.equal(metrics.overdue.amount, 84375.85);
      assert.equal(metrics.overdue.count, late.length);
      assert.equal(metrics.overdue.count, 5);
    });

    it('splits the overdue amount between clients and suppliers', () => {
      assert.equal(metrics.overdue.receivable, sum(late.filter((i) => i.direction === 'vente'), 'balance'));
      assert.equal(metrics.overdue.payable, sum(late.filter((i) => i.direction === 'achat'), 'balance'));
      assert.equal(
        Math.round(metrics.overdue.receivable * 100) + Math.round(metrics.overdue.payable * 100),
        Math.round(metrics.overdue.amount * 100)
      );
    });

    it('counts a sent invoice past its due date even before the daily overdue job', () => {
      const result = computeMetrics([invoice('vente', 'sent', 100, 0, '2026-12-10')], [], TODAY);
      assert.equal(result.overdue.count, 1);
      assert.equal(result.overdue.amount, 100);
    });

    it('does not count an invoice due today', () => {
      const result = computeMetrics([invoice('vente', 'sent', 100, 0, TODAY)], [], TODAY);
      assert.equal(result.overdue.count, 0);
    });

    it('does not count paid or void invoices, even past their due date', () => {
      const result = computeMetrics(
        [invoice('vente', 'paid', 100, 100, '2026-01-01'), invoice('achat', 'void', 100, 0, '2026-01-01')],
        [],
        TODAY
      );
      assert.deepEqual(result.overdue, { count: 0, amount: 0, receivable: 0, payable: 0 });
    });

    it('an overdue invoice is also part of receivable or payable', () => {
      assert.ok(metrics.overdue.receivable <= metrics.receivable.amount);
      assert.ok(metrics.overdue.payable <= metrics.payable.amount);
    });
  });

  describe('Payé ce mois-ci (paid this month)', () => {
    const december = PAYMENTS.filter(inDecember);

    it('= sum of the client payments dated this month', () => {
      const received = december.filter((p) => p.direction === 'vente');
      assert.equal(metrics.paidThisMonth.received, sum(received, 'amount'));
      assert.equal(metrics.paidThisMonth.received, 139220.75);
      assert.equal(metrics.paidThisMonth.receivedCount, received.length);
      assert.equal(metrics.paidThisMonth.receivedCount, 3);
    });

    it('= sum of the supplier payments dated this month, separately', () => {
      const paidOut = december.filter((p) => p.direction === 'achat');
      assert.equal(metrics.paidThisMonth.paidOut, sum(paidOut, 'amount'));
      assert.equal(metrics.paidThisMonth.paidOut, 50930);
      assert.equal(metrics.paidThisMonth.paidOutCount, paidOut.length);
    });

    it('counts the first and the last day of the month, not the days around it', () => {
      const result = computeMetrics(
        [],
        [
          { direction: 'vente', amount: 1, paymentDate: '2026-11-30' },
          { direction: 'vente', amount: 10, paymentDate: '2026-12-01' },
          { direction: 'vente', amount: 100, paymentDate: '2026-12-31' },
          { direction: 'vente', amount: 1000, paymentDate: '2027-01-01' },
        ],
        TODAY
      );
      assert.equal(result.paidThisMonth.received, 110);
      assert.equal(result.paidThisMonth.receivedCount, 2);
    });

    it('gives the month it is about', () => {
      assert.equal(metrics.paidThisMonth.month, '2026-12');
    });

    it('is 0 when nothing was paid this month', () => {
      const result = computeMetrics(INVOICES, [], TODAY);
      assert.deepEqual(result.paidThisMonth, {
        month: '2026-12', received: 0, receivedCount: 0, paidOut: 0, paidOutCount: 0,
      });
    });
  });

  it('accepts amounts given as strings (as PostgreSQL NUMERIC returns them)', () => {
    const result = computeMetrics(
      [{ direction: 'vente', status: 'overdue', total: '200.10', paidAmount: '100.05', balance: '100.05', dueDate: '2026-11-01' }],
      [{ direction: 'vente', amount: '0.10', paymentDate: '2026-12-02' }, { direction: 'vente', amount: '0.20', paymentDate: '2026-12-03' }],
      TODAY
    );
    assert.equal(result.receivable.amount, 100.05);
    assert.equal(result.overdue.amount, 100.05);
    assert.equal(result.paidThisMonth.received, 0.3);
  });
});

describe('Dashboard metrics — dates', () => {
  it('monthRange gives the first day of the month and of the next one', () => {
    assert.deepEqual(monthRange('2026-12-11'), { month: '2026-12', from: '2026-12-01', to: '2027-01-01' });
    assert.deepEqual(monthRange('2027-01-31'), { month: '2027-01', from: '2027-01-01', to: '2027-02-01' });
    assert.deepEqual(monthRange('2028-02-29'), { month: '2028-02', from: '2028-02-01', to: '2028-03-01' });
  });

  it('toISODate uses the local date', () => {
    assert.equal(toISODate(new Date(2026, 11, 11, 23, 59)), '2026-12-11');
    assert.equal(toISODate(new Date(2027, 0, 1, 0, 0)), '2027-01-01');
  });
});

describe('Dashboard metrics — API (GET /api/dashboard)', () => {
  let server;
  let baseUrl;
  let dashboardRepository;
  let dashboardService;
  let pool;

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DEV_BYPASS_AUTH = 'true';
    process.env.DEV_COMPANY_ID = COMPANY_ID;

    const app = (await import('../src/app.js')).default;
    dashboardRepository = (await import('../src/modules/dashboard/dashboard.repository.js')).dashboardRepository;
    dashboardService = (await import('../src/modules/dashboard/dashboard.service.js')).dashboardService;
    pool = (await import('../src/config/pool.js')).pool;

    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(() => mock.method(dashboardRepository, 'syncOverdueStatuses', async () => 0));
  afterEach(() => mock.restoreAll());

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end();
  });

  it('reads the payments of the current month of the logged-in user company', async () => {
    mock.method(dashboardRepository, 'listInvoices', async () => []);
    const listPayments = mock.method(dashboardRepository, 'listPaymentsBetween', async () => []);

    const res = await fetch(`${baseUrl}/api/dashboard`, { headers: { 'x-dev-role': 'viewer' } });
    const body = await res.json();

    assert.equal(res.status, 200);
    const { from, to } = monthRange(body.data.today);
    assert.deepEqual(listPayments.mock.calls[0].arguments, [COMPANY_ID, from, to]);
  });

  it('returns the 4 metrics computed from the company data', async () => {
    mock.method(dashboardRepository, 'listInvoices', async () => INVOICES);
    mock.method(dashboardRepository, 'listPaymentsBetween', async () => PAYMENTS.filter(inDecember));

    const data = await dashboardService.getDashboard(COMPANY_ID, new Date(2026, 11, 11, 10, 0));

    assert.equal(data.today, TODAY);
    assert.deepEqual(data.metrics, {
      receivable: { count: 6, amount: 167800 },
      payable: { count: 3, amount: 9166 },
      overdue: { count: 5, amount: 84375.85, receivable: 76400.25, payable: 7975.6 },
      paidThisMonth: { month: '2026-12', received: 139220.75, receivedCount: 3, paidOut: 50930, paidOutCount: 2 },
    });
  });

  it('the overdue status of tomorrow follows the date', async () => {
    mock.method(dashboardRepository, 'listInvoices', async () => [invoice('vente', 'sent', 300, 0, TODAY)]);
    mock.method(dashboardRepository, 'listPaymentsBetween', async () => []);

    const today = await dashboardService.getDashboard(COMPANY_ID, new Date(2026, 11, 11, 12, 0));
    const tomorrow = await dashboardService.getDashboard(COMPANY_ID, new Date(2026, 11, 12, 12, 0));

    assert.equal(today.metrics.overdue.count, 0);
    assert.equal(tomorrow.metrics.overdue.count, 1);
    assert.equal(tomorrow.metrics.overdue.amount, 300);
  });
});
