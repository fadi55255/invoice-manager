import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Plus, X } from 'lucide-react';
import { formatDZD } from '../utils/formatters';
import { ApiError, getPaymentsOverview, getPayableInvoices, recordPayment } from '../api/paymentsApi';
import { useAuth } from '../context/AuthContext';
import PaymentHistory from '../components/PaymentHistory';

const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'card', label: 'Card' },
  { value: 'cheque', label: 'Cheque' },
];

const todayISO = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const toNumber = (value) => Number.parseFloat(String(value).replace(',', '.'));

export default function PaymentsPage() {
  const { can } = useAuth();
  const [overview, setOverview] = useState({ total: 0, paid: 0, remaining: 0, invoices: [] });
  const [payableInvoices, setPayableInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);

  const load = async () => {
    setLoading(true);
    try {
      const [overviewData, invoicesData] = await Promise.all([
        getPaymentsOverview(),
        getPayableInvoices(),
      ]);
      setOverview(overviewData);
      setPayableInvoices(invoicesData);
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof ApiError ? error.message : 'Impossible de charger les paiements.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="w-full max-w-full min-w-0">
      <div className="mb-6 flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-semibold text-[#171717]">Paiements</h1>
          <p className="mt-1 text-[14px] text-[#6B7280]">Suivez les encaissements et les soldes des factures.</p>
        </div>
        {can('payments.record') && (
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="h-10 px-4 rounded-[10px] bg-[#7B6EF6] text-white text-[13.5px] font-semibold hover:bg-[#6B5CE7] flex items-center gap-2"
          >
            <Plus size={17} />
            Enregistrer un paiement
          </button>
        )}
      </div>

      {loadError && (
        <div role="alert" className="mb-4 rounded-xl border border-[#F5C2C2] bg-[#FDECEC] px-4 py-3 text-[13px] text-[#B91C1C]">
          {loadError}
        </div>
      )}

      {loading ? (
        <p className="text-[14px] text-[#6B7280]">Chargement des paiements...</p>
      ) : (
        <>
          <div className="mb-6 grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-3">
            {[
              ['Total', overview.total, 'text-[#171717]'],
              ['Paid', overview.paid, 'text-[#16A34A]'],
              ['Remaining', overview.remaining, 'text-[#D97706]'],
            ].map(([label, value, color]) => (
              <div key={label} className="min-w-0 rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
                <p className="text-[13px] font-medium text-[#6B7280]">{label}</p>
                <p className={`mt-2 text-[20px] font-bold ${color}`}>{formatDZD(value)}</p>
              </div>
            ))}
          </div>

          <div className="w-full max-w-full min-w-0 overflow-hidden rounded-[12px] border border-[#E5E7EB] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
            <div className="px-5 py-4 border-b border-[#ECEEF2]">
              <h2 className="text-[15px] font-semibold text-[#171717]">Factures</h2>
            </div>
            {overview.invoices.length === 0 ? (
              <p className="px-5 py-8 text-center text-[14px] text-[#6B7280]">Aucune facture.</p>
            ) : (
              <div className="w-full max-w-full min-w-0 overflow-x-auto">
                <table className="w-full min-w-[520px] table-fixed text-left">
                <thead className="bg-[#F9FAFB] text-[12px] font-semibold text-[#6B7280]">
                  <tr>
                    <th className="px-5 py-3">N° facture</th>
                    <th className="px-3 py-3 text-right">Total</th>
                    <th className="px-3 py-3 text-right">Payé</th>
                    <th className="px-5 py-3 text-right">Remaining</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F1F3]">
                  {overview.invoices.map((row) => (
                    <tr key={row.invoiceId} className="text-[13.5px] text-[#171717]">
                      <td className="px-5 py-3 font-semibold truncate">{row.invoiceNumber}</td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">{formatDZD(row.total)}</td>
                      <td className="px-3 py-3 text-right text-[#16A34A] whitespace-nowrap">{formatDZD(row.paid)}</td>
                      <td className="px-5 py-3 text-right text-[#D97706] whitespace-nowrap">{formatDZD(row.remaining)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </div>
        </>
      )}

      <PaymentHistory reloadKey={historyKey} />

      {formOpen && can('payments.record') && (
        <PaymentModal
          invoices={payableInvoices}
          onClose={() => setFormOpen(false)}
          onSaved={async () => {
            setFormOpen(false);
            setHistoryKey((key) => key + 1);
            await load();
          }}
        />
      )}
    </div>
  );
}

function PaymentModal({ invoices, onClose, onSaved }) {
  const [form, setForm] = useState({
    invoice_id: invoices[0]?.id || '',
    amount: '',
    payment_date: todayISO(),
    method: 'cash',
    reference: '',
    notes: '',
  });
  const [errors, setErrors] = useState({});
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [saving, setSaving] = useState(false);

  const selected = useMemo(
    () => invoices.find((invoice) => invoice.id === form.invoice_id) || null,
    [invoices, form.invoice_id]
  );

  const setField = (name, value) => {
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: '' }));
    setErrorMessage('');
  };

  const validate = () => {
    const next = { invoice_id: '', amount: '', payment_date: '', method: '' };
    if (!form.invoice_id) next.invoice_id = 'Sélectionnez une facture.';
    const amount = toNumber(form.amount);
    if (!form.amount || !Number.isFinite(amount) || amount <= 0) {
      next.amount = 'Le montant doit être supérieur à 0.';
    } else if (selected && round2(amount) > round2(selected.remaining)) {
      next.amount = `Le montant ne peut pas dépasser ${formatDZD(selected.remaining)}.`;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.payment_date)) {
      next.payment_date = 'La date de paiement est obligatoire.';
    }
    if (!METHODS.some((method) => method.value === form.method)) {
      next.method = 'Sélectionnez un mode de paiement.';
    }
    setErrors(next);
    return !Object.values(next).some(Boolean);
  };

  const submit = async (event) => {
    event.preventDefault();
    setSuccessMessage('');
    setErrorMessage('');
    if (!validate()) return;

    setSaving(true);
    try {
      await recordPayment({
        ...form,
        amount: round2(toNumber(form.amount)),
        reference: form.reference.trim(),
        notes: form.notes.trim(),
      });
      setSuccessMessage('Paiement enregistré avec succès.');
      setTimeout(onSaved, 600);
    } catch (error) {
      setErrorMessage(error instanceof ApiError ? error.message : 'Impossible d’enregistrer le paiement.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass = 'w-full h-10 px-3 rounded-[8px] border border-[#D1D5DB] text-[13.5px] text-[#171717] outline-none focus:border-[#7B6EF6]';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30">
      <div className="w-full max-w-lg max-h-[calc(100dvh-32px)] overflow-y-auto bg-white rounded-[14px] shadow-xl">
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 border-b border-[#ECEEF2] bg-white">
          <h2 className="text-[16px] font-semibold text-[#171717]">Enregistrer un paiement</h2>
          <button type="button" onClick={onClose} className="p-1 text-[#6B7280] hover:text-[#171717]" aria-label="Fermer">
            <X size={20} />
          </button>
        </div>
        <form onSubmit={submit} noValidate className="p-5 space-y-4">
          {errorMessage && (
            <div role="alert" className="rounded-[8px] border border-[#F5C2C2] bg-[#FDECEC] px-3 py-2 text-[13px] text-[#B91C1C] flex gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" /> {errorMessage}
            </div>
          )}
          {successMessage && (
            <div role="status" className="rounded-[8px] border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[13px] text-[#15803D] flex gap-2">
              <CheckCircle2 size={16} className="shrink-0 mt-0.5" /> {successMessage}
            </div>
          )}
          <div>
            <label className="block mb-1.5 text-[12.5px] font-semibold text-[#374151]">Facture *</label>
            <select value={form.invoice_id} onChange={(event) => setField('invoice_id', event.target.value)} className={inputClass}>
              <option value="">Sélectionner une facture</option>
              {invoices.map((invoice) => (
                <option key={invoice.id} value={invoice.id}>{invoice.number} - {formatDZD(invoice.remaining)}</option>
              ))}
            </select>
            {errors.invoice_id && <p className="mt-1 text-[12px] text-[#DC2626]">{errors.invoice_id}</p>}
          </div>
          {selected && (
            <div className="rounded-[8px] bg-[#F5F4FE] px-3 py-2 text-[12.5px] text-[#5B4FD9]">
              Solde restant: <span className="font-bold">{formatDZD(selected.remaining)}</span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block mb-1.5 text-[12.5px] font-semibold text-[#374151]">Montant (DA) *</label>
              <input type="number" min="0.01" step="0.01" value={form.amount} onChange={(event) => setField('amount', event.target.value)} className={inputClass} />
              {errors.amount && <p className="mt-1 text-[12px] text-[#DC2626]">{errors.amount}</p>}
            </div>
            <div>
              <label className="block mb-1.5 text-[12.5px] font-semibold text-[#374151]">Date de paiement *</label>
              <input type="date" value={form.payment_date} onChange={(event) => setField('payment_date', event.target.value)} className={inputClass} />
              {errors.payment_date && <p className="mt-1 text-[12px] text-[#DC2626]">{errors.payment_date}</p>}
            </div>
          </div>
          <div>
            <label className="block mb-1.5 text-[12.5px] font-semibold text-[#374151]">Mode de paiement *</label>
            <select value={form.method} onChange={(event) => setField('method', event.target.value)} className={inputClass}>
              {METHODS.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}
            </select>
            {errors.method && <p className="mt-1 text-[12px] text-[#DC2626]">{errors.method}</p>}
          </div>
          <div>
            <label className="block mb-1.5 text-[12.5px] font-semibold text-[#374151]">Référence</label>
            <input value={form.reference} onChange={(event) => setField('reference', event.target.value)} className={inputClass} />
          </div>
          <div>
            <label className="block mb-1.5 text-[12.5px] font-semibold text-[#374151]">Notes</label>
            <textarea value={form.notes} onChange={(event) => setField('notes', event.target.value)} rows={3} className="w-full px-3 py-2 rounded-[8px] border border-[#D1D5DB] text-[13.5px] text-[#171717] outline-none focus:border-[#7B6EF6] resize-y" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="h-10 px-4 rounded-[8px] border border-[#D1D5DB] text-[13.5px] font-semibold text-[#374151]">Annuler</button>
            <button type="submit" disabled={saving} className="h-10 px-4 rounded-[8px] bg-[#7B6EF6] text-white text-[13.5px] font-semibold disabled:opacity-60">
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
