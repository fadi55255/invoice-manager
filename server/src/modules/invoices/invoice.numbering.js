// Generates unique, sequential invoice numbers per company, direction, and year.
// Sales (vente): INV-YYYY-NNNN | Purchases (achat): PUR-YYYY-NNNN
// Counter increments atomically in DB and is never decremented or reused.

const PREFIX_BY_DIRECTION = {
  vente: 'INV',
  achat: 'PUR',
};

export function getInvoicePrefix(direction) {
  return PREFIX_BY_DIRECTION[direction] || 'INV';
}

export async function nextInvoiceNumber(client, direction, issueDate, companyId) {
  if (!companyId) {
    throw new Error('nextInvoiceNumber requires companyId');
  }
  const normalizedDir = direction === 'achat' ? 'achat' : 'vente';
  const prefix = getInvoicePrefix(normalizedDir);
  const year = String(issueDate || '').slice(0, 4) || String(new Date().getUTCFullYear());

  const { rows } = await client.query(
    `INSERT INTO invoice_counters (company_id, prefix, year, last_number)
     VALUES ($1, $2, $3, 1)
     ON CONFLICT (company_id, prefix, year)
     DO UPDATE SET last_number = invoice_counters.last_number + 1
     RETURNING last_number`,
    [companyId, prefix, year]
  );

  const seq = Number(rows[0].last_number);
  const padded = String(seq).padStart(4, '0');
  return `${prefix}-${year}-${padded}`;
}
