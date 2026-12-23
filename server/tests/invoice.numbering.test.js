import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextInvoiceNumber } from '../src/modules/invoices/invoice.numbering.js';

test('generates sequential numbers per company, prefix, and year', async () => {
  const counters = new Map();
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      const key = params.join(':');
      const last_number = (counters.get(key) || 0) + 1;
      counters.set(key, last_number);
      return { rows: [{ last_number }] };
    },
  };

  assert.equal(await nextInvoiceNumber(client, 'vente', '2099-01-15', 'company-a'), 'INV-2099-0001');
  assert.equal(await nextInvoiceNumber(client, 'vente', '2099-03-20', 'company-a'), 'INV-2099-0002');
  assert.equal(await nextInvoiceNumber(client, 'vente', '2100-01-15', 'company-a'), 'INV-2100-0001');
  assert.equal(await nextInvoiceNumber(client, 'achat', '2099-01-15', 'company-a'), 'PUR-2099-0001');
  assert.equal(await nextInvoiceNumber(client, 'vente', '2099-01-15', 'company-b'), 'INV-2099-0001');
  assert.ok(calls.every(({ sql }) => sql.includes('(company_id, prefix, year, last_number)')));
  assert.deepEqual(calls.map(({ params }) => params), [
    ['company-a', 'INV', '2099'],
    ['company-a', 'INV', '2099'],
    ['company-a', 'INV', '2100'],
    ['company-a', 'PUR', '2099'],
    ['company-b', 'INV', '2099'],
  ]);
});
