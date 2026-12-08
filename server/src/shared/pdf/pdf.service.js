import path from 'node:path';
import { pool } from '../../config/pool.js';
import '../../config/env.js'; // loads dotenv so process.env is filled
import { AppError } from '../errors.js';
import { buildInvoicePdf } from './invoice.template.js';

// Directions that must NOT get a PDF (PDF is for sales invoices only).
// Adjust to the exact values stored in invoices.direction.
const PURCHASE_DIRECTIONS = ['purchase', 'payable', 'achat', 'supplier'];

export async function generateInvoicePdf(id, companyId) {
  const inv = await pool.query(
    `SELECT i.*, c.name AS contact_name, c.email AS contact_email, c.phone AS contact_phone,
            c.nif AS contact_nif, c.address AS contact_address, c.city AS contact_city,
            c.postal_code AS contact_postal_code
       FROM invoices i JOIN contacts c ON c.id = i.contact_id
      WHERE i.id = $1 AND i.company_id = $2`,
    [id, companyId]
  );
  const invoice = inv.rows[0];
  if (!invoice) throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
  if (PURCHASE_DIRECTIONS.includes(String(invoice.direction).toLowerCase())) {
    throw new AppError(400, 'Le PDF est disponible uniquement pour les factures de vente.', 'PDF_NOT_AVAILABLE');
  }

  const items = await pool.query(
    'SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY sort_order, id',
    [id]
  );

  const company = {
    name: process.env.COMPANY_NAME || 'Ma Société',
    address: process.env.COMPANY_ADDRESS || '',
    logoPath: process.env.COMPANY_LOGO_PATH ? path.resolve(process.cwd(), process.env.COMPANY_LOGO_PATH) : '',
  };

  const buffer = await buildInvoicePdf({ company, invoice, items: items.rows });
  return { buffer, filename: `${String(invoice.number).replace(/[^\w.-]/g, '_')}.pdf` };
}