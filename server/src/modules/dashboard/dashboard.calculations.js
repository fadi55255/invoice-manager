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

/** Statuses of an invoice that still waits for (part of) its payment. */
export const OPEN_STATUSES = ['sent', 'partially_paid', 'overdue'];

/** Local date as "YYYY-MM-DD" (the date of the server, not UTC). */
export function toISODate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** First day of the month of `today` and first day of the next month ("YYYY-MM-DD"). */
export function monthRange(today) {
  const [year, month] = today.split('-').map(Number);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const pad = (n) => String(n).padStart(2, '0');
  return {
    month: `${year}-${pad(month)}`,
    from: `${year}-${pad(month)}-01`,
    to: `${nextYear}-${pad(nextMonth)}-01`,
  };
}

/** Sent, partially paid or overdue, with a balance above 0. */
export function isOpen(invoice) {
  return OPEN_STATUSES.includes(invoice.status) && toCents(invoice.balance) > 0n;
}

/** Open and past its due date (also before the daily overdue job has run). */
export function isOverdue(invoice, today) {
  if (!isOpen(invoice)) return false;
  return invoice.status === 'overdue' || (Boolean(invoice.dueDate) && invoice.dueDate < today);
}

/**
 * Receivable, payable, overdue and paid this month.
 * @param {Array} invoices same shape as for computeTotals, plus `dueDate` ("YYYY-MM-DD")
 * @param {Array<{direction: string, amount: number|string, paymentDate: string}>} payments
 * @param {string} today "YYYY-MM-DD"
 */
export function computeMetrics(invoices, payments, today) {
  const receivable = { count: 0, amount: 0n };
  const payable = { count: 0, amount: 0n };
  const overdue = { count: 0, amount: 0n, receivable: 0n, payable: 0n };

  for (const invoice of invoices) {
    if (!isOpen(invoice)) continue;
    const balance = toCents(invoice.balance);
    const isSale = invoice.direction !== 'achat';
    const group = isSale ? receivable : payable;
    group.count += 1;
    group.amount += balance;

    if (isOverdue(invoice, today)) {
      overdue.count += 1;
      overdue.amount += balance;
      if (isSale) overdue.receivable += balance;
      else overdue.payable += balance;
    }
  }

  const range = monthRange(today);
  const paid = { received: 0n, receivedCount: 0, paidOut: 0n, paidOutCount: 0 };
  for (const payment of payments) {
    const date = String(payment.paymentDate).slice(0, 10);
    if (date < range.from || date >= range.to) continue;
    if (payment.direction === 'achat') {
      paid.paidOut += toCents(payment.amount);
      paid.paidOutCount += 1;
    } else {
      paid.received += toCents(payment.amount);
      paid.receivedCount += 1;
    }
  }

  return {
    receivable: { count: receivable.count, amount: fromCents(receivable.amount) },
    payable: { count: payable.count, amount: fromCents(payable.amount) },
    overdue: {
      count: overdue.count,
      amount: fromCents(overdue.amount),
      receivable: fromCents(overdue.receivable),
      payable: fromCents(overdue.payable),
    },
    paidThisMonth: {
      month: range.month,
      received: fromCents(paid.received),
      receivedCount: paid.receivedCount,
      paidOut: fromCents(paid.paidOut),
      paidOutCount: paid.paidOutCount,
    },
  };
}
