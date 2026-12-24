import { query } from '../../config/pool.js';
import { invoicesRepository } from '../invoices/invoices.repository.js';

export const dashboardRepository = {
  /**
   * Marks sent / partially paid invoices whose due date has passed as "overdue"
   * (same rule as the invoice list), so the status breakdown is never stale.
   */
  async syncOverdueStatuses(companyId) {
    return invoicesRepository.syncOverdueStatuses(companyId);
  },

  /** Every invoice of the company, with only the columns the dashboard needs. */
  async listInvoices(companyId) {
    const result = await query(
      `SELECT id, direction, status, total, paid_amount, balance,
              due_date::text AS due_date
       FROM invoices
       WHERE company_id = $1`,
      [companyId]
    );
    return result.rows.map((row) => ({
      id: row.id,
      direction: row.direction,
      status: row.status,
      total: Number(row.total),
      paidAmount: Number(row.paid_amount),
      balance: Number(row.balance),
      dueDate: row.due_date,
    }));
  },

  /** Payments of the company with from <= payment_date < to, with the direction of their invoice. */
  async listPaymentsBetween(companyId, from, to) {
    const result = await query(
      `SELECT p.id, p.amount, p.payment_date::text AS payment_date, i.direction
       FROM payments p
       JOIN invoices i ON i.id = p.invoice_id AND i.company_id = p.company_id
       WHERE p.company_id = $1
         AND p.payment_date >= $2::date
         AND p.payment_date < $3::date`,
      [companyId, from, to]
    );
    return result.rows.map((row) => ({
      id: row.id,
      amount: Number(row.amount),
      paymentDate: row.payment_date,
      direction: row.direction,
    }));
  },
};
