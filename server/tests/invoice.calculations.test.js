import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeInvoice } from '../src/modules/invoices/invoice.calculations.js';

test('computes invoice totals with 2-decimal rounding', () => {
  const result = computeInvoice([
    { quantity: 3, unitPrice: 33.35, taxRate: 19 },
    { quantity: 1.5, unitPrice: 0.67, taxRate: 0 },
  ]);

  assert.deepEqual(result, { subtotal: 101.06, tax: 19.01, total: 120.07 });
});
