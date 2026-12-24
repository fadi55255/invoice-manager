// Member 5 — edit / delete a draft invoice. Every rule is enforced here, not in the UI.
import { pool } from '../../config/pool.js';
import { AppError } from '../../shared/errors.js';
import { computeInvoice } from './invoice.calculations.js';

const NOT_DRAFT_MSG = 'Seules les factures en brouillon peuvent être modifiées ou supprimées.';

// pg returns DATE columns as local-midnight JS Dates -> back to 'YYYY-MM-DD'
const toYmd = (d) =>
  d instanceof Date
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    : String(d).slice(0, 10);

async function inTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Locks the row so two people cannot edit/send the same draft at the same time.
async function lockDraft(client, id, companyId) {
  const { rows } = await client.query(
    'SELECT * FROM invoices WHERE id = $1 AND company_id = $2 FOR UPDATE',
    [id, companyId]
  );
  const invoice = rows[0];
  if (!invoice) throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
  if (invoice.void_status === 'pending') {
    throw new AppError(409, 'Cette facture fait l’objet d’une demande d’annulation en attente.', 'VOID_REQUEST_PENDING');
  }
  if (invoice.status === 'void') {
    throw new AppError(400, 'Impossible de modifier ou supprimer une facture annulée.', 'INVOICE_VOID');
  }
  if (invoice.status !== 'draft') throw new AppError(409, NOT_DRAFT_MSG, 'INVOICE_NOT_DRAFT');
  return invoice;
}

function logActivity(client, id, action, user, metadata = {}) {
  return client.query(
    `INSERT INTO activity_logs (entity_type, entity_id, action, actor_id, actor_email, actor_role, metadata, company_id)
     VALUES ('invoice', $1, $2, $3, $4, $5, $6::jsonb, $7)`,
    [id, action, user.id, user.email, user.role, JSON.stringify(metadata), user.company_id]
  );
}

export async function updateDraft(id, body, user) {
  await inTransaction(async (client) => {
    const current = await lockDraft(client, id, user.company_id);

    const contactId = body.contactId ?? current.contact_id;
    const issueDate = body.issueDate ?? toYmd(current.issue_date);
    const dueDate = body.dueDate ?? toYmd(current.due_date);
    if (dueDate < issueDate) {
      throw new AppError(400, "L'échéance ne peut pas précéder la date d'émission.", 'INVALID_DATES');
    }

    if (body.contactId) {
      const c = await client.query(
        'SELECT 1 FROM contacts WHERE id = $1 AND is_archived = false AND company_id = $2 AND type = $3',
        [contactId, user.company_id, current.direction === 'achat' ? 'fournisseur' : 'client']
      );
      if (!c.rowCount) throw new AppError(400, 'Contact introuvable ou archivé.', 'INVALID_CONTACT');
    }

    // Totals always come from the shared calculator, never from the client.
    const calc = computeInvoice(body.items);

    await client.query(
      `UPDATE invoices
          SET contact_id = $1, issue_date = $2, due_date = $3, notes = $4,
              subtotal = $5, tax_total = $6, total = $7, updated_by = $8, updated_at = NOW()
        WHERE id = $9 AND company_id = $10`,
      [contactId, issueDate, dueDate, body.notes ?? current.notes, calc.subtotal, calc.tax, calc.total, user.id, id, user.company_id]
    );

    // line_total / line_tax are generated columns: do not insert them.
    await client.query(
      `DELETE FROM invoice_items ii
       WHERE ii.invoice_id = $1
         AND EXISTS (SELECT 1 FROM invoices i WHERE i.id = ii.invoice_id AND i.company_id = $2)`,
      [id, user.company_id]
    );
    for (const [i, it] of body.items.entries()) {
      await client.query(
        `INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, tax_rate, sort_order)
         SELECT inv.id, $2, $3, $4, $5, $6
         FROM invoices inv WHERE inv.id = $1 AND inv.company_id = $7`,
        [id, it.description, it.quantity, it.unitPrice, it.taxRate, i, user.company_id]
      );
    }

    await logActivity(client, id, 'draft_updated', user, { number: current.number, total: calc.total });
  });

  return getDraftEditorData(id, user.company_id);
}

export async function deleteDraft(id, user) {
  await inTransaction(async (client) => {
    const current = await lockDraft(client, id, user.company_id);
    await client.query(
      'DELETE FROM invoices WHERE id = $1 AND company_id = $2',
      [id, user.company_id]
    ); // invoice_items cascade
    await logActivity(client, id, 'draft_deleted', user, { number: current.number });
  });
}

// Everything the edit screen needs, in one call (own SQL: independent from invoices.service.js).
export async function getDraftEditorData(id, companyId) {
  const inv = await pool.query(
    `SELECT id, number, status, direction, contact_id,
            to_char(issue_date, 'YYYY-MM-DD') AS issue_date,
            to_char(due_date, 'YYYY-MM-DD') AS due_date,
            notes, subtotal, tax_total, total, paid_amount, balance
       FROM invoices WHERE id = $1 AND company_id = $2`,
    [id, companyId]
  );
  const i = inv.rows[0];
  if (!i) throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');

  const items = await pool.query(
    `SELECT description, quantity, unit_price, tax_rate, line_total, line_tax
       FROM invoice_items ii
       JOIN invoices inv ON inv.id = ii.invoice_id
       WHERE ii.invoice_id = $1 AND inv.company_id = $2
       ORDER BY ii.sort_order, ii.id`,
    [id, companyId]
  );
  const contacts = await pool.query(
    `SELECT id, name, type FROM contacts
       WHERE company_id = $1 AND (is_archived = false OR id = $2)
       ORDER BY name`,
    [companyId, i.contact_id]
  );
  const n = (v) => Number(v ?? 0);
  if (!Array.isArray(items.rows)) throw new AppError(503, 'Impossible de charger les lignes de la facture.', 'DRAFT_ITEMS_LOAD_FAILED');

  return {
    invoice: {
      id: i.id, number: i.number, status: i.status, direction: i.direction,
      contactId: i.contact_id, issueDate: i.issue_date, dueDate: i.due_date, notes: i.notes,
      subtotal: n(i.subtotal), taxTotal: n(i.tax_total), total: n(i.total),
      paidAmount: n(i.paid_amount), balance: n(i.balance),
      items: items.rows.map((r) => ({
        description: r.description, quantity: n(r.quantity), unitPrice: n(r.unit_price),
        taxRate: n(r.tax_rate), lineTotal: n(r.line_total), lineTax: n(r.line_tax),
      })),
    },
    contacts: contacts.rows,
  };
}
