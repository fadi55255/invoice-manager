const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export function computeInvoice(items = []) {
  let subtotal = 0;
  let tax = 0;

  for (const item of items) {
    const qty = Number(item.quantity) || 0;
    const unitPrice = Number(item.unitPrice) || 0;
    const taxRate = Number(item.taxRate) || 0;

    const lineSubtotal = round2(qty * unitPrice);
    const lineTax = round2((lineSubtotal * taxRate) / 100);
    subtotal = round2(subtotal + lineSubtotal);
    tax = round2(tax + lineTax);
  }

  return {
    subtotal,
    tax,
    total: round2(subtotal + tax),
  };
}

export function computePayableBalance(total, paidAmount, status) {
  if (status === 'void') return 0;
  const t = Number(total) || 0;
  const p = Number(paidAmount) || 0;
  return round2(Math.max(0, t - p));
}

export function shouldMarkOverdue({ status, dueDate, balance, todayIso }) {
  if (!['sent', 'partially_paid'].includes(status)) return false;
  if (round2(balance) <= 0) return false;
  if (!dueDate || !todayIso) return false;
  return String(dueDate).slice(0, 10) < String(todayIso).slice(0, 10);
}
