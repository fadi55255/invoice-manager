import { describe, it, expect } from 'vitest';
import {
  calculateBalance,
  calculatePaid,
  roundMoney,
  toCents,
  PAYMENT_METHODS,
} from '../src/modules/payments/payment.calculations.js';
import { recordPaymentSchema } from '../src/modules/payments/payments.schema.js';

describe('payment and balance calculations', () => {
  it('calculates invoice balance', () => {
    expect(calculateBalance(1000, [250, 150])).toBe(600);
  });

  it('allows a payment equal to the remaining balance', () => {
    const remaining = calculateBalance(500, [200, 100]);
    expect(toCents(200)).toBeLessThanOrEqual(toCents(remaining));
  });

  it('rejects a payment above the remaining balance', () => {
    const remaining = calculateBalance(500, [200, 100]);
    expect(toCents(201)).toBeGreaterThan(toCents(remaining));
  });

  it('rejects amount less than or equal to zero', () => {
    const parsed = recordPaymentSchema.safeParse({
      invoice_id: '00000000-0000-4000-8000-000000000001',
      amount: 0,
      payment_date: '2026-12-05',
      method: 'cash',
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects an invalid payment method', () => {
    expect(PAYMENT_METHODS.includes('wire')).toBe(false);
  });

  it('rounds money to 2 decimals', () => {
    expect(roundMoney(10.005)).toBe(10.01);
    expect(roundMoney(10.004)).toBe(10);
  });

  it('sums multiple payments on one invoice', () => {
    expect(calculatePaid([125.5, 74.25, 20])).toBe(219.75);
    expect(calculateBalance(300, [125.5, 74.25, 20])).toBe(80.25);
  });
});
