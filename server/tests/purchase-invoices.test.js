import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getInvoicePrefix, nextInvoiceNumber } from '../src/modules/invoices/invoice.numbering.js';
import { validateInvoice } from '../src/modules/invoices/invoice.validation.js';
import {
  computeInvoice,
  computePayableBalance,
  shouldMarkOverdue,
} from '../src/modules/invoices/invoice.calculations.js';
import { invoicesService } from '../src/modules/invoices/invoices.service.js';
import { invoicesRepository } from '../src/modules/invoices/invoices.repository.js';

describe('Sprint 3 — Purchase Invoices (Member 3)', () => {
  it('Task 34: generates unique PUR- numbers per company/year and never reuses counters', async () => {
    assert.equal(getInvoicePrefix('achat'), 'PUR');
    assert.equal(getInvoicePrefix('vente'), 'INV');

    let seq = 0;
    const mockClient = {
      async query() {
        seq += 1;
        return { rows: [{ last_number: seq }] };
      },
    };

    const n1 = await nextInvoiceNumber(mockClient, 'achat', '2026-12-19', 'comp-1');
    const n2 = await nextInvoiceNumber(mockClient, 'achat', '2026-12-19', 'comp-1');
    assert.equal(n1, 'PUR-2026-0001');
    assert.equal(n2, 'PUR-2026-0002');
  });

  it('Task 27 & 35: validates supplierReference, dueDate, line items, and computes subtotal/VAT/total', () => {
    const valid = validateInvoice({
      direction: 'achat',
      contactId: '11111111-1111-4111-8111-111111111101',
      supplierReference: 'SUP-2026-88',
      issueDate: '2026-12-01',
      dueDate: '2026-12-31',
      items: [
        { description: 'Farine T45', quantity: 10, unitPrice: 1200, taxRate: 9 },
        { description: 'Emballage', quantity: 2, unitPrice: 500, taxRate: 19 },
      ],
    });
    assert.equal(valid.isValid, true);

    const totals = computeInvoice([
      { description: 'Farine T45', quantity: 10, unitPrice: 1200, taxRate: 9 },
      { description: 'Emballage', quantity: 2, unitPrice: 500, taxRate: 19 },
    ]);
    assert.equal(totals.subtotal, 13000);
    assert.equal(totals.tax, 1270);
    assert.equal(totals.total, 14270);
  });

  it('Task 28 & 29: reuses payment/balance rules for purchase invoices', () => {
    assert.equal(computePayableBalance(14270, 0, 'sent'), 14270);
    assert.equal(computePayableBalance(14270, 4270, 'partially_paid'), 10000);
    assert.equal(computePayableBalance(14270, 14270, 'paid'), 0);
    assert.equal(computePayableBalance(14270, 0, 'void'), 0);
  });

  it('Task 20: blocks reminders on purchase invoices', async () => {
    const origFind = invoicesRepository.findByIdWithDetails;
    invoicesRepository.findByIdWithDetails = async () => ({
      id: 'inv-1',
      number: 'PUR-2026-0001',
      direction: 'achat',
    });
    try {
      await assert.rejects(
        () => invoicesService.sendReminder('comp-1', 'inv-1', { id: 'u-1', role: 'admin' }),
        (err) => err.code === 'PURCHASE_REMINDERS_NOT_ALLOWED'
      );
    } finally {
      invoicesRepository.findByIdWithDetails = origFind;
    }
  });

  it('Task 38 & 39: marks unpaid or partially paid purchase invoices overdue after due date', () => {
    assert.equal(
      shouldMarkOverdue({ status: 'sent', dueDate: '2026-12-01', balance: 5000, todayIso: '2026-12-19' }),
      true
    );
    assert.equal(
      shouldMarkOverdue({
        status: 'partially_paid',
        dueDate: '2026-12-10',
        balance: 2500,
        todayIso: '2026-12-19',
      }),
      true
    );
    assert.equal(
      shouldMarkOverdue({ status: 'paid', dueDate: '2026-12-01', balance: 0, todayIso: '2026-12-19' }),
      false
    );
    assert.equal(
      shouldMarkOverdue({ status: 'draft', dueDate: '2026-12-01', balance: 5000, todayIso: '2026-12-19' }),
      false
    );
  });
});
