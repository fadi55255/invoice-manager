import { pool, query } from '../../config/pool.js';
import { calculateBalance, calculatePaid, roundMoney, toCents, fromCents } from './payment.calculations.js';

export const paymentsRepository = {
  async recordPayment(companyId, userId, data) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const invoiceResult = await client.query(
        `SELECT id, number, total, status, company_id,
                due_date < CURRENT_DATE AS is_overdue,
                void_status
         FROM invoices
         WHERE id = $1 AND company_id = $2
         FOR UPDATE`,
        [data.invoice_id, companyId]
      );
      if (invoiceResult.rowCount === 0) {
        await client.query('ROLLBACK');
        return { kind: 'not_found' };
      }

      const invoice = invoiceResult.rows[0];
      if (invoice.void_status === 'pending') {
        await client.query('ROLLBACK');
        return { kind: 'pending' };
      }
      if (['draft', 'paid', 'void'].includes(invoice.status)) {
        await client.query('ROLLBACK');
        return { kind: 'status', status: invoice.status };
      }

      const paymentsResult = await client.query(
        `SELECT amount FROM payments WHERE invoice_id = $1 AND company_id = $2`,
        [invoice.id, companyId]
      );
      const existing = paymentsResult.rows.map((row) => Number(row.amount));
      const remaining = calculateBalance(Number(invoice.total), existing);
      const amount = roundMoney(data.amount);

      if (toCents(amount) > toCents(remaining)) {
        await client.query('ROLLBACK');
        return { kind: 'over_balance', remaining };
      }

      const inserted = await client.query(
        `INSERT INTO payments
           (invoice_id, amount, payment_date, method, reference, notes, recorded_by, company_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, invoice_id, amount, payment_date, method, reference, notes, recorded_by, created_at, company_id`,
        [invoice.id, amount, data.payment_date, data.method,
         data.reference || '', data.notes || '', userId, companyId]
      );

      const allPayments = [...existing, amount];
      const paid = calculatePaid(allPayments);
      const balance = calculateBalance(Number(invoice.total), allPayments);
      const nextStatus =
        toCents(balance) === 0n
          ? 'paid'
          : invoice.is_overdue
            ? 'overdue'
            : 'partially_paid';
      await client.query(
        `UPDATE invoices SET paid_amount = $1, status = $2, updated_by = $3, updated_at = NOW()
         WHERE id = $4 AND company_id = $5`,
        [paid, nextStatus, userId, invoice.id, companyId]
      );

      await client.query('COMMIT');
      const row = inserted.rows[0];
      return {
        kind: 'created',
        payment: {
          id: row.id,
          invoiceId: row.invoice_id,
          amount: Number(row.amount),
          paymentDate: String(row.payment_date).slice(0, 10),
          method: row.method,
          reference: row.reference,
          notes: row.notes,
          recordedBy: row.recorded_by,
          createdAt: row.created_at,
        },
        balance,
        paid,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  async getOverview(companyId) {
    const result = await query(
      `SELECT i.id, i.number, i.total, i.status,
              COALESCE(SUM(p.amount), 0) AS paid
       FROM invoices i
       LEFT JOIN payments p ON p.invoice_id = i.id AND p.company_id = i.company_id
       WHERE i.company_id = $1
       GROUP BY i.id, i.number, i.total, i.status
       ORDER BY i.issue_date DESC, i.created_at DESC`,
      [companyId]
    );

    const rows = result.rows.map((row) => {
      const total = roundMoney(row.total);
      const paid = roundMoney(row.paid);
      return {
        invoiceId: row.id,
        invoiceNumber: row.number,
        total,
        paid,
        remaining: roundMoney(Math.max(0, total - paid)),
        status: row.status,
      };
    });

    return {
      total: roundMoney(rows.reduce((sum, row) => sum + row.total, 0)),
      paid: roundMoney(rows.reduce((sum, row) => sum + row.paid, 0)),
      remaining: roundMoney(rows.reduce((sum, row) => sum + row.remaining, 0)),
      invoices: rows,
    };
  },

  async listPayableInvoices(companyId) {
    const result = await query(
      `SELECT i.id, i.number, i.total, i.status,
              COALESCE(SUM(p.amount), 0) AS paid
       FROM invoices i
       LEFT JOIN payments p ON p.invoice_id = i.id AND p.company_id = i.company_id
       WHERE i.company_id = $1
       GROUP BY i.id, i.number, i.total, i.status
       HAVING i.status IN ('sent', 'partially_paid', 'overdue')
          AND i.total - COALESCE(SUM(p.amount), 0) > 0
       ORDER BY i.issue_date DESC`,
      [companyId]
    );
    return result.rows.map((row) => {
      const total = roundMoney(row.total);
      const paid = roundMoney(row.paid);
      return {
        id: row.id,
        number: row.number,
        total,
        paid,
        remaining: roundMoney(total - paid),
        status: row.status,
      };
    });
  },
};
