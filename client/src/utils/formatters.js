/**
 * Formats numbers to Algerian Dinar style: "428 450,00 DA"
 */
export function formatDZD(amount) {
  const num = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const formatted = new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
  return `${formatted.replace(/\u202f/g, ' ')} DA`;
}

export function formatCurrencyDA(amount) {
  return formatDZD(amount);
}

/**
 * Formats ISO date "2026-11-24" to "24/11/2026"
 */
export function formatDateFR(isoDate) {
  if (!isoDate) return '—';
  if (isoDate instanceof Date) {
    const day = String(isoDate.getDate()).padStart(2, '0');
    const month = String(isoDate.getMonth() + 1).padStart(2, '0');
    return `${day}/${month}/${isoDate.getFullYear()}`;
  }
  const datePart = String(isoDate).slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (!match) return '—';
  const [, year, month, day] = match;
  const date = new Date(`${datePart}T00:00:00`);
  if (Number.isNaN(date.getTime())) return '—';
  return `${day}/${month}/${year}`;
}

export const INVOICE_STATUS_LABELS = {
  draft: 'Brouillon',
  sent: 'Envoyée',
  partially_paid: 'Partiellement payée',
  paid: 'Payée',
  overdue: 'En retard',
  void: 'Annulée',
};

/**
 * Exports filtered invoices to a downloadable UTF-8 CSV file
 */
export function exportInvoicesToCSV(invoices) {
  const headers = [
    'N° facture',
    'Contact',
    'E-mail',
    'Catégorie',
    'Date de création',
    'Échéance',
    'Total (DA)',
    'Payé (DA)',
    'Solde (DA)',
    'Statut',
  ];

  const rows = invoices.map((inv) => {
    const total = Number(inv.total ?? 0);
    const paid = Number(inv.paidAmount ?? 0);
    const balance =
      inv.status === 'void'
        ? 0
        : inv.balance != null
          ? Number(inv.balance)
          : Math.max(0, total - paid);

    return [
      inv.number,
      inv.contactName,
      inv.contactEmail,
      inv.category === 'achat' || inv.direction === 'achat' ? 'Achat' : 'Vente',
      formatDateFR(inv.createdAt),
      formatDateFR(inv.dueDate),
      total.toFixed(2).replace('.', ','),
      paid.toFixed(2).replace('.', ','),
      balance.toFixed(2).replace('.', ','),
      INVOICE_STATUS_LABELS[inv.status] || inv.status,
    ];
  });

  const csvContent =
    '\uFEFF' +
    [headers, ...rows]
      .map((row) =>
        row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(';')
      )
      .join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `factures-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Formats an ISO timestamp as "06/12/2026 à 14:32" (local time), or a fallback.
 */
export function formatDateTimeFR(isoDateTime, fallback = '—') {
  if (!isoDateTime) return fallback;
  const date = new Date(isoDateTime);
  if (Number.isNaN(date.getTime())) return fallback;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} à ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}
