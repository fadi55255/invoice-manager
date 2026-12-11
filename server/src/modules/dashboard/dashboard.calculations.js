/**
 * dashboard.calculations.js — Pure functions that turn the company's invoices into
 * the dashboard numbers. No database here, so the tests can check every total.
 * Money is added in cents (BigInt) so that 0.1 + 0.2 is exactly 0.30.
 * The definition of each number is in docs/design/DASHBOARD.md.
 */
import { INVOICE_STATUSES } from '../../shared/invoiceStatuses.js';
import { fromCents, toCents } from '../payments/payment.calculations.js';

/** Statuses that are not counted as real invoices in the sales / purchases totals. */
export const EXCLUDED_FROM_TOTALS = ['draft', 'void'];

function emptyGroup() {
  return { count: 0, total: 0n, paid: 0n, balance: 0n };
}

function groupToMoney(group) {
  return {
    count: group.count,
    total: fromCents(group.total),
    paid: fromCents(group.paid),
    balance: fromCents(group.balance),
  };
}

/**
 * Totals of the invoices.
 * @param {Array<{direction: string, status: string, total: number|string,
 *   paidAmount: number|string, balance: number|string}>} invoices
 */
export function computeTotals(invoices) {
  const sales = emptyGroup();
  const purchases = emptyGroup();
  const byStatus = Object.fromEntries(
    INVOICE_STATUSES.map((status) => [status, { count: 0, total: 0n }])
  );

  for (const invoice of invoices) {
    const total = toCents(invoice.total);

    if (byStatus[invoice.status]) {
      byStatus[invoice.status].count += 1;
      byStatus[invoice.status].total += total;
    }

    if (EXCLUDED_FROM_TOTALS.includes(invoice.status)) continue;
    const group = invoice.direction === 'achat' ? purchases : sales;
    group.count += 1;
    group.total += total;
    group.paid += toCents(invoice.paidAmount);
    group.balance += toCents(invoice.balance);
  }

  return {
    invoiceCount: invoices.length,
    sales: groupToMoney(sales),
    purchases: groupToMoney(purchases),
    byStatus: Object.fromEntries(
      Object.entries(byStatus).map(([status, value]) => [
        status,
        { count: value.count, total: fromCents(value.total) },
      ])
    ),
  };
}
