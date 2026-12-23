/** Payment methods accepted by the API, with their French labels. */
export const PAYMENT_METHODS = [
  { value: 'cash', label: 'Espèces' },
  { value: 'bank_transfer', label: 'Virement bancaire' },
  { value: 'card', label: 'Carte bancaire' },
  { value: 'cheque', label: 'Chèque' },
];

const LABELS = Object.fromEntries(PAYMENT_METHODS.map((m) => [m.value, m.label]));
LABELS.virement = 'Virement bancaire'; // older demo data

export function paymentMethodLabel(method) {
  return LABELS[method] || method || '—';
}
