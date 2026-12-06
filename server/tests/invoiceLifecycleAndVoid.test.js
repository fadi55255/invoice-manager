import { describe, expect, it } from 'vitest';
import {
  ALLOWED_TRANSITIONS,
  assertCanTransition,
} from '../src/shared/invoiceStatuses.js';
import {
  voidApproveSchema,
  voidRejectSchema,
  voidRequestSchema,
} from '../src/modules/invoices/invoices.schema.js';

describe('invoice status transitions', () => {
  it('allows every transition declared by the lifecycle matrix', () => {
    for (const [currentStatus, nextStatuses] of Object.entries(ALLOWED_TRANSITIONS)) {
      for (const nextStatus of nextStatuses) {
        expect(() => assertCanTransition(currentStatus, nextStatus)).not.toThrow();
      }
    }
  });

  it('rejects paid and void as terminal statuses', () => {
    expect(() => assertCanTransition('paid', 'overdue')).toThrow();
    expect(() => assertCanTransition('paid', 'void')).toThrow();
    expect(() => assertCanTransition('void', 'draft')).toThrow();
    expect(() => assertCanTransition('void', 'sent')).toThrow();
  });

  it('rejects transitions outside the lifecycle matrix', () => {
    expect(() => assertCanTransition('draft', 'paid')).toThrow();
    expect(() => assertCanTransition('overdue', 'sent')).toThrow();
  });
});

describe('void request validation', () => {
  it('rejects a missing or short void reason', () => {
    expect(voidRequestSchema.safeParse({}).success).toBe(false);
    expect(voidRequestSchema.safeParse({ reason: 'court' }).success).toBe(false);
  });

  it('accepts a reason with at least five characters', () => {
    expect(voidRequestSchema.safeParse({ reason: 'Erreur de facturation' }).success).toBe(true);
  });

  it('allows optional reason fields for direct void approval and rejection', () => {
    expect(voidApproveSchema.safeParse({}).success).toBe(true);
    expect(
      voidApproveSchema.safeParse({ reason: 'Facture créée par erreur' }).success
    ).toBe(true);
    expect(voidRejectSchema.safeParse({}).success).toBe(true);
  });

  it('rejects short optional reasons only when they are provided', () => {
    expect(
      voidApproveSchema.safeParse({ reason: 'n/a' }).success
    ).toBe(false);
  });
});
