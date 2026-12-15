import path from 'node:path';
import { pool } from '../../config/pool.js';
import '../../config/env.js'; // loads dotenv so process.env is filled
import { AppError } from '../errors.js';
import { buildInvoicePdf } from './invoice.template.js';
import { calculateBalance, calculatePaid } from '../../modules/payments/payment.calculations.js';

// Directions that must NOT get a PDF (PDF is for sales invoices only).
// Adjust to the exact values stored in invoices.direction.
const PURCHASE_DIRECTIONS = ['purchase', 'payable', 'achat', 'supplier'];

export async function generateInvoicePdf(id, companyId) {
  const inv = await pool.query(
    `SELECT i.*, c.name AS contact_name, c.email AS contact_email, c.phone AS contact_phone,
            c.nif AS contact_nif, c.address AS contact_address, c.city AS contact_city,
            c.postal_code AS contact_postal_code,
            co.name AS issuing_company_name, co.address AS issuing_company_address,
            co.city AS issuing_company_city, co.country AS issuing_company_country
       FROM invoices i
       JOIN contacts c ON c.id = i.contact_id
       JOIN companies co ON co.id = i.company_id
      WHERE i.id = $1 AND i.company_id = $2`,
    [id, companyId]
  );
  const invoice = inv.rows[0];
  if (!invoice) throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
  if (PURCHASE_DIRECTIONS.includes(String(invoice.direction).toLowerCase())) {
    throw new AppError(400, 'Le PDF est disponible uniquement pour les factures de vente.', 'PDF_NOT_AVAILABLE');
  }

  const items = await pool.query(
    `SELECT ii.*
       FROM invoice_items ii
       JOIN invoices i ON i.id = ii.invoice_id
      WHERE ii.invoice_id = $1 AND i.company_id = $2
      ORDER BY ii.sort_order, ii.id`,
    [id, companyId]
  );

  const company = {
    name: invoice.issuing_company_name || process.env.COMPANY_NAME || 'Ma Société',
    address:
      [invoice.issuing_company_address, invoice.issuing_company_city, invoice.issuing_company_country]
        .filter(Boolean)
        .join(', ') || process.env.COMPANY_ADDRESS || '',
    logoPath: process.env.COMPANY_LOGO_PATH ? path.resolve(process.cwd(), process.env.COMPANY_LOGO_PATH) : '',
  };

  const invoiceForPdf = {
    ...invoice,
    paid_amount: calculatePaid([invoice.paid_amount]),
    balance: calculateBalance(Number(invoice.total), [invoice.paid_amount]),
  };
  const buffer = await buildInvoicePdf({ company, invoice: invoiceForPdf, items: items.rows });
  return { buffer, filename: `${String(invoice.number).replace(/[^\w.-]/g, '_')}.pdf` };
}