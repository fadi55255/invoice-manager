// Must be called with the same client (transaction) that inserts the invoice.
// Numbering is per company: each company has its own INV-2026-0001, INV-2026-0002...
export async function nextInvoiceNumber(client, direction, issueDate, companyId) {
  if (!companyId) {
    throw new Error('nextInvoiceNumber requires a companyId');
  }
  const prefix = direction === 'achat' ? 'PUR' : 'INV';
  const year = Number(issueDate.slice(0, 4));

  // One atomic statement: it locks the counter row until COMMIT,
  // so two simultaneous requests can never get the same number.
  const { rows } = await client.query(
    `INSERT INTO invoice_counters (company_id, prefix, year, last_number)
     VALUES ($1, $2, $3, 1)
     ON CONFLICT (company_id, prefix, year)
     DO UPDATE SET last_number = invoice_counters.last_number + 1
     RETURNING last_number`,
    [companyId, prefix, year]
  );

  return `${prefix}-${year}-${String(rows[0].last_number).padStart(4, '0')}`;
}