import { query } from '../../config/pool.js';

export const dashboardRepository = {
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
};
