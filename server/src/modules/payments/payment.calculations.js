export const PAYMENT_METHODS = ['cash', 'bank_transfer', 'card', 'cheque'];

export function roundMoney(value) {
  const cents = BigInt(Math.round((Number(value) + Number.EPSILON) * 100));
  return Number(cents) / 100;
}

export function toCents(value) {
  return BigInt(Math.round((Number(value) + Number.EPSILON) * 100));
}

export function fromCents(cents) {
  return Number(cents) / 100;
}

export function calculateBalance(total, payments) {
  const totalCents = toCents(total);
  const paidCents = payments.reduce((sum, payment) => sum + toCents(payment), 0n);
  return fromCents(totalCents - paidCents < 0n ? 0n : totalCents - paidCents);
}

export function calculatePaid(payments) {
  return fromCents(payments.reduce((sum, payment) => sum + toCents(payment), 0n));
}
