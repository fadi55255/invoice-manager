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
    `INSERT INTO invoice_counters (company_id, direction, year, last_seq)
     VALUES ($1, $2, $3, 1)
     ON CONFLICT (company_id, direction, year)
     DO UPDATE SET last_seq = invoice_counters.last_seq + 1
     RETURNING last_seq`,
    [companyId, normalizedDir, year]
  );

  const seq = Number(rows[0].last_seq);
  const padded = String(seq).padStart(4, '0');
  return `${prefix}-${year}-${padded}`;
}
