import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Download,
  Filter,
  Plus,
  RotateCcw,
  Search,
  Send,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import {
  exportInvoicesToCSV,
  formatDateFR,
  formatDZD,
  INVOICE_STATUS_LABELS,
} from '../utils/formatters';
import { AvatarInitial, InvoiceStatusBadge } from '../components/Badges';
import { createInvoice, describeApiError, downloadInvoicePdf, sendInvoice } from '../api/invoicesApi';
import { useAuth } from '../context/AuthContext';

const PAGE_SIZE = 8;
const VAT_RATES = [0, 9, 19];
const DEFAULT_VAT_RATE = 19;
const DEFAULT_DUE_DAYS = 30;
const TOAST_DURATION_MS = 3500;
const HIDE_SCROLLBAR =
  '[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden';

const DIRECTION_LABELS = {
  all: 'Toutes',
  vente: 'Ventes',
  achat: 'Achats',
};

const PERIOD_LABELS = {
  all: 'Période',
  this_month: 'Ce mois',
  last_month: 'Mois dernier',
  quarter: 'Ce trimestre',
};

/* ------------------------------------------------------------------ */
/*  Pure helpers: calculations, validation                             */
/* ------------------------------------------------------------------ */

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

const toNumber = (value) => {
  const n = parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

const isBlank = (value) => String(value ?? '').trim() === '';
const isValidNumber = (value) =>
  !isBlank(value) && Number.isFinite(parseFloat(String(value).replace(',', '.')));

const toISODate = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;

const addDaysISO = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toISODate(d);
};

const isValidISODate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(new Date(value).getTime());

function computeLine(item) {
  const quantity = toNumber(item.quantity);
  const unitPrice = toNumber(item.unitPrice);
  const taxRate = toNumber(item.taxRate);
  const subtotal = round2(quantity * unitPrice);
  const tax = round2((subtotal * taxRate) / 100);
  return { subtotal, tax, total: round2(subtotal + tax) };
}

function computeTotals(items) {
  const lines = items.map(computeLine);
  const subtotal = round2(lines.reduce((acc, l) => acc + l.subtotal, 0));
  const tax = round2(lines.reduce((acc, l) => acc + l.tax, 0));
  return { subtotal, tax, total: round2(subtotal + tax) };
}

const getInvoiceDirection = (invoice) =>
  invoice.direction || invoice.category || (invoice.type === 'purchase' ? 'achat' : 'vente');

const getInvoiceType = (invoice) =>
  invoice.type ?? (getInvoiceDirection(invoice) === 'achat' ? 'purchase' : 'sales');

const getInvoiceBalance = (invoice) => {
  if (invoice.status === 'void') return 0;
  if (invoice.balance != null && Number.isFinite(Number(invoice.balance))) {
    return round2(Number(invoice.balance));
  }
  return round2(Math.max(0, toNumber(invoice.total) - toNumber(invoice.paidAmount)));
};

const isArchived = (invoice) => Boolean(invoice.archived) || invoice.status === 'void';

const CONTACT_TYPES = {
  sales: ['customer', 'client'],
  purchase: ['supplier', 'fournisseur'],
};

function validateInvoiceDraft({ type, contactId, issueDate, dueDate, items }) {
  const errors = { contactId: '', issueDate: '', dueDate: '', total: '', lines: {} };

  if (!contactId) {
    errors.contactId =
      type === 'purchase' ? 'Sélectionnez un fournisseur.' : 'Sélectionnez un client.';
  }

  if (!isValidISODate(issueDate)) {
    errors.issueDate = "La date d'émission est obligatoire.";
  }

  if (!isValidISODate(dueDate)) {
    errors.dueDate = "La date d'échéance est obligatoire.";
  } else if (isValidISODate(issueDate) && dueDate < issueDate) {
    errors.dueDate = "L'échéance ne peut pas précéder la date d'émission.";
  }

  items.forEach((item) => {
    const lineErrors = {};

    if (isBlank(item.description)) {
      lineErrors.description = 'La désignation est obligatoire.';
    } else if (item.description.trim().length > 200) {
      lineErrors.description = '200 caractères maximum.';
    }

    if (!isValidNumber(item.quantity)) {
      lineErrors.quantity = 'Quantité obligatoire.';
    } else if (toNumber(item.quantity) <= 0) {
      lineErrors.quantity = 'Doit être supérieure à 0.';
    }

    if (!isValidNumber(item.unitPrice)) {
      lineErrors.unitPrice = 'Prix obligatoire.';
    } else if (toNumber(item.unitPrice) < 0) {
      lineErrors.unitPrice = 'Ne peut pas être négatif.';
    }

    const rate = toNumber(item.taxRate);
    if (!isValidNumber(item.taxRate) || rate < 0 || rate > 100) {
      lineErrors.taxRate = 'TVA invalide.';
    }

    if (Object.keys(lineErrors).length > 0) errors.lines[item.id] = lineErrors;
  });

  if (Object.keys(errors.lines).length === 0 && computeTotals(items).total <= 0) {
    errors.total = 'Le total de la facture doit être supérieur à 0.';
  }

  const isValid =
    !errors.contactId &&
    !errors.issueDate &&
    !errors.dueDate &&
    !errors.total &&
    Object.keys(errors.lines).length === 0;

  return { errors, isValid };
}

let lineCounter = 0;
const nextLineId = () => `line-${++lineCounter}`;

const createEmptyLine = () => ({
  id: nextLineId(),
  description: '',
  quantity: '1',
  unitPrice: '',
  taxRate: String(DEFAULT_VAT_RATE),
});

function invoiceToFormLines(invoice) {
  if (invoice.items?.length) {
    return invoice.items.map((item) => ({
      id: nextLineId(),
      description: item.description || '',
      quantity: String(item.quantity ?? 1),
      unitPrice: String(item.unitPrice ?? ''),
      taxRate: String(item.taxRate ?? DEFAULT_VAT_RATE),
    }));
  }

  const total = toNumber(invoice.total);
  return [
    {
      id: nextLineId(),
      description: 'Prestation',
      quantity: '1',
      unitPrice: total > 0 ? String(round2(total / (1 + DEFAULT_VAT_RATE / 100))) : '',
      taxRate: String(DEFAULT_VAT_RATE),
    },
  ];
}


/* ------------------------------------------------------------------ */
/*  Small UI pieces                                                    */
/* ------------------------------------------------------------------ */

const inputClass = (hasError) =>
  `w-full bg-white border rounded-xl px-3 py-2 text-[13px] text-[#1A1D26] placeholder:text-[#9AA1B2] focus:outline-none focus:ring-2 transition-colors ${
    hasError
      ? 'border-[#E5484D] focus:border-[#E5484D] focus:ring-[#E5484D]/15'
      : 'border-[#E6E8EE] focus:border-[#8B7EF8] focus:ring-[#8B7EF8]/15'
  }`;

function FieldError({ message }) {
  if (!message) return null;
  return (
    <p className="mt-1 flex items-center gap-1 text-[11.5px] text-[#E5484D]" role="alert">
      <AlertCircle className="w-3 h-3 shrink-0" />
      <span>{message}</span>
    </p>
  );
}

function Field({ label, required, error, className = '', children }) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-[12px] font-medium text-[#4B5563] mb-1.5">
        {label}
        {required && <span className="text-[#E5484D]"> *</span>}
      </span>
      {children}
      <FieldError message={error} />
    </label>
  );
}

function MiniBarChart({ bars, colorClass }) {
  return (
    <div className="flex items-end gap-1.5 h-10 mt-3" aria-hidden="true">
      {bars.map((height, idx) => (
        <span
          key={idx}
          style={{ height: `${height}%` }}
          className={`flex-1 rounded-t-[3px] rounded-b-[2px] ${colorClass}`}
        />
      ))}
    </div>
  );
}

function ArchivedBadge() {
  return (
    <span className="inline-flex items-center rounded-md bg-[#F1F2F5] px-2.5 py-1 text-[12px] font-medium text-[#4B5563]">
      Archivée
    </span>
  );
}

function Toast({ message, onClose }) {
  if (!message) return null;
  return (
    <div
      role="status"
      className="fixed top-5 right-5 z-[60] flex items-center gap-2.5 max-w-sm rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-[13px] font-medium text-[#047857] shadow-lg"
    >
      <CheckCircle2 className="w-4 h-4 shrink-0" />
      <span>{message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Fermer"
        className="ml-1 p-0.5 rounded-md hover:bg-[#D1FAE5]"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Create / edit invoice screen                                       */
/* ------------------------------------------------------------------ */

function CreateInvoiceForm({ contacts, initialInvoice, onCancel, onSave }) {
  const isEditing = Boolean(initialInvoice);

  const [type, setType] = useState(() => (initialInvoice ? getInvoiceType(initialInvoice) : 'sales'));
  const [contactId, setContactId] = useState(() => {
    if (!initialInvoice) return '';
    const byId = contacts.find((c) => c.id === initialInvoice.contactId);
    if (byId) return byId.id;
    return contacts.find((c) => c.name === initialInvoice.contactName)?.id ?? '';
  });
  const [issueDate, setIssueDate] = useState(() => {
    const value = (initialInvoice?.issueDate || initialInvoice?.createdAt || '').slice(0, 10);
    return isValidISODate(value) ? value : toISODate(new Date());
  });
  const [dueDate, setDueDate] = useState(() => {
    const value = (initialInvoice?.dueDate || '').slice(0, 10);
    return isValidISODate(value) ? value : addDaysISO(DEFAULT_DUE_DAYS);
  });
  const [notes, setNotes] = useState(() => initialInvoice?.notes || '');
  const [items, setItems] = useState(() =>
    initialInvoice ? invoiceToFormLines(initialInvoice) : [createEmptyLine()]
  );
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');

  const contactOptions = useMemo(() => {
    const wanted = CONTACT_TYPES[type === 'purchase' ? 'purchase' : 'sales'];
    return contacts.filter((c) => !(c.archived || c.isArchived) && wanted.includes(c.type));
  }, [contacts, type]);

  const totals = useMemo(() => computeTotals(items), [items]);

  const { errors, isValid } = useMemo(
    () => validateInvoiceDraft({ type, contactId, issueDate, dueDate, items }),
    [type, contactId, issueDate, dueDate, items]
  );

  const updateItem = (id, patch) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));

  const addItem = () => setItems((prev) => [...prev, createEmptyLine()]);

  const removeItem = (id) =>
    setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.id !== id) : prev));

  const handleTypeChange = (nextType) => {
    setType(nextType);
    setContactId('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setShowErrors(true);
    setServerError('');

    const result = validateInvoiceDraft({ type, contactId, issueDate, dueDate, items });
    if (!result.isValid) return;

    const contact = contacts.find((c) => c.id === contactId);
    if (!contact) return;

    setSaving(true);
    try {
      const saved = await createInvoice({
        direction: type === 'purchase' ? 'achat' : 'vente',
        contactId,
        issueDate,
        dueDate,
        notes: notes.trim(),
        items: items.map((item) => ({
          description: item.description.trim(),
          quantity: toNumber(item.quantity),
          unitPrice: toNumber(item.unitPrice),
          taxRate: toNumber(item.taxRate),
        })),
      });

      onSave(
        {
          ...saved,
          type,
          tax: saved.taxTotal,
          issueDate,
          notes: notes.trim(),
          archived: false,
          replaces: initialInvoice ? initialInvoice.number : '',
        },
        initialInvoice || null
      );
    } catch (error) {
      setServerError(describeApiError(error));
    } finally {
      setSaving(false);
    }
  };

  const hasAnyError = showErrors && !isValid;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            aria-label="Retour à la liste"
            className="p-2 rounded-xl bg-white border border-[#E6E8EE] text-[#4B5563] hover:bg-[#F7F8FA] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <p className="text-[12px] text-[#8C93A4]">Factures</p>
            <h1 className="text-[22px] font-bold tracking-tight text-[#1A1D26]">
              {isEditing ? 'Modifier le brouillon' : 'Nouvelle facture'}
            </h1>
          </div>
        </div>
        <InvoiceStatusBadge status="draft" />
      </div>

      {isEditing && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#E4E0FE] bg-[#F5F3FF] px-4 py-3 text-[13px] text-[#5B4FD1]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            En enregistrant, une nouvelle facture brouillon est créée et l'ancienne facture{' '}
            <strong>{initialInvoice.number}</strong> est archivée.
          </span>
        </div>
      )}

      {hasAnyError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#F5C2C4] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#B42318]"
        >
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>Veuillez corriger les champs signalés avant d'enregistrer la facture.</span>
        </div>
      )}

      {serverError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#F5C2C4] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#B42318]"
        >
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{serverError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 space-y-4">
          <div className="bg-white rounded-2xl border border-[#ECEEF2] shadow-[0_1px_3px_rgba(16,24,40,0.03)] p-5">
            <h2 className="text-[14px] font-semibold text-[#1A1D26] mb-4">
              Informations générales
            </h2>

            <div className="mb-4">
              <span className="block text-[12px] font-medium text-[#4B5563] mb-1.5">
                Type de facture
              </span>
              <div className="inline-flex items-center bg-[#EFF1F5] p-1 rounded-xl">
                {[
                  { id: 'sales', label: 'Facture de vente' },
                  { id: 'purchase', label: "Facture d'achat" },
                ].map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => handleTypeChange(option.id)}
                    className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-medium whitespace-nowrap transition-all ${
                      type === option.id
                        ? 'bg-white text-[#1A1D26] shadow-xs'
                        : 'text-[#6B7280] hover:text-[#1A1D26]'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Field
                label={type === 'purchase' ? 'Fournisseur' : 'Client'}
                required
                error={showErrors ? errors.contactId : ''}
                className="md:col-span-3"
              >
                <div className="relative">
                  <select
                    value={contactId}
                    onChange={(e) => setContactId(e.target.value)}
                    className={`${inputClass(showErrors && errors.contactId)} appearance-none pr-9 cursor-pointer`}
                  >
                    <option value="">
                      {contactOptions.length === 0
                        ? type === 'purchase'
                          ? 'Aucun fournisseur disponible'
                          : 'Aucun client disponible'
                        : type === 'purchase'
                        ? 'Sélectionner un fournisseur'
                        : 'Sélectionner un client'}
                    </option>
                    {contactOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.email ? ` · ${c.email}` : ''}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-[#6B7280] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </Field>

              <Field label="Date d'émission" required error={showErrors ? errors.issueDate : ''}>
                <input
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className={inputClass(showErrors && errors.issueDate)}
                />
              </Field>

              <Field label="Date d'échéance" required error={showErrors ? errors.dueDate : ''}>
                <input
                  type="date"
                  value={dueDate}
                  min={issueDate || undefined}
                  onChange={(e) => setDueDate(e.target.value)}
                  className={inputClass(showErrors && errors.dueDate)}
                />
              </Field>

              <Field label="N° de facture">
                <input
                  type="text"
                  value="Attribué à l'enregistrement"
                  readOnly
                  tabIndex={-1}
                  className="w-full bg-[#F7F8FA] border border-[#E6E8EE] rounded-xl px-3 py-2 text-[13px] text-[#8C93A4] cursor-not-allowed"
                />
              </Field>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#ECEEF2] shadow-[0_1px_3px_rgba(16,24,40,0.03)] overflow-hidden">
            <div className="px-5 pt-5 pb-3 flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-[#1A1D26]">Lignes de facture</h2>
              <span className="text-[12px] text-[#8C93A4]">
                {items.length} ligne{items.length > 1 ? 's' : ''}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full table-fixed text-left border-collapse">
                <thead>
                  <tr className="bg-[#FAFAFC] border-y border-[#F0F1F5] text-[12px] font-medium text-[#7A8194]">
                    <th className="py-3 px-5">Désignation</th>
                    <th className="py-3 px-3 w-[90px]">Quantité</th>
                    <th className="py-3 px-3 w-[130px]">Prix unitaire</th>
                    <th className="py-3 px-3 w-[96px]">TVA</th>
                    <th className="py-3 px-3 w-[130px] text-right">Total HT</th>
                    <th className="py-3 px-4 w-11">
                      <span className="sr-only">Supprimer</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F3F7]">
                  {items.map((item, index) => {
                    const lineErrors = (showErrors && errors.lines[item.id]) || {};
                    const line = computeLine(item);
                    const currentRate = toNumber(item.taxRate);
                    const rateOptions = VAT_RATES.includes(currentRate)
                      ? VAT_RATES
                      : [...VAT_RATES, currentRate];
                    return (
                      <tr key={item.id} className="align-top">
                        <td className="py-3 px-5">
                          <input
                            type="text"
                            value={item.description}
                            onChange={(e) => updateItem(item.id, { description: e.target.value })}
                            placeholder={`Produit ou service ${index + 1}`}
                            aria-label={`Désignation ligne ${index + 1}`}
                            className={inputClass(lineErrors.description)}
                          />
                          <FieldError message={lineErrors.description} />
                        </td>
                        <td className="py-3 px-3">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            inputMode="decimal"
                            value={item.quantity}
                            onChange={(e) => updateItem(item.id, { quantity: e.target.value })}
                            aria-label={`Quantité ligne ${index + 1}`}
                            className={`${inputClass(lineErrors.quantity)} tabular-nums`}
                          />
                          <FieldError message={lineErrors.quantity} />
                        </td>
                        <td className="py-3 px-3">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            inputMode="decimal"
                            value={item.unitPrice}
                            onChange={(e) => updateItem(item.id, { unitPrice: e.target.value })}
                            placeholder="0,00"
                            aria-label={`Prix unitaire ligne ${index + 1}`}
                            className={`${inputClass(lineErrors.unitPrice)} tabular-nums`}
                          />
                          <FieldError message={lineErrors.unitPrice} />
                        </td>
                        <td className="py-3 px-3">
                          <div className="relative">
                            <select
                              value={item.taxRate}
                              onChange={(e) => updateItem(item.id, { taxRate: e.target.value })}
                              aria-label={`TVA ligne ${index + 1}`}
                              className={`${inputClass(lineErrors.taxRate)} appearance-none pr-8 cursor-pointer`}
                            >
                              {rateOptions.map((rate) => (
                                <option key={rate} value={rate}>
                                  {rate} %
                                </option>
                              ))}
                            </select>
                            <ChevronDown className="w-4 h-4 text-[#6B7280] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>
                          <FieldError message={lineErrors.taxRate} />
                        </td>
                        <td className="py-3 px-3 pt-[21px] text-right text-[13px] font-semibold text-[#1A1D26] whitespace-nowrap tabular-nums">
                          {formatDZD(line.subtotal)}
                        </td>
                        <td className="py-3 px-4 pt-4 text-right">
                          <button
                            type="button"
                            onClick={() => removeItem(item.id)}
                            disabled={items.length === 1}
                            title="Supprimer la ligne"
                            aria-label={`Supprimer la ligne ${index + 1}`}
                            className="p-1.5 rounded-lg text-[#8C93A4] hover:bg-[#FEF2F2] hover:text-[#E5484D] transition-colors disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[#8C93A4] disabled:cursor-not-allowed"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="px-5 py-4 border-t border-[#F0F1F5] bg-[#FAFAFC]">
              <button
                type="button"
                onClick={addItem}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-dashed border-[#C9CEDB] text-[13px] font-medium text-[#6B5CE7] hover:bg-[#FAF9FF] hover:border-[#8B7EF8] transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Ajouter une ligne</span>
              </button>
              <FieldError message={showErrors ? errors.total : ''} />
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#ECEEF2] shadow-[0_1px_3px_rgba(16,24,40,0.03)] p-5">
            <Field label="Notes (optionnel)">
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                maxLength={500}
                placeholder="Conditions de paiement, remarques…"
                className={`${inputClass(false)} resize-none`}
              />
            </Field>
          </div>
        </div>

        <div className="xl:col-span-4">
          <div className="xl:sticky xl:top-6 rounded-2xl bg-gradient-to-br from-[#7B6EF6] to-[#9C8DFC] p-5 text-white shadow-[0_8px_20px_rgba(123,110,246,0.22)]">
            <p className="text-[12.5px] font-medium text-white/85">Récapitulatif</p>
            <p className="mt-1 text-[12px] text-white/80">Numéro attribué à l'enregistrement</p>

            <dl className="mt-5 space-y-2.5 text-[13px]">
              <div className="flex justify-between">
                <dt className="text-white/80">Sous-total</dt>
                <dd className="font-semibold tabular-nums">{formatDZD(totals.subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-white/80">TVA</dt>
                <dd className="font-semibold tabular-nums">{formatDZD(totals.tax)}</dd>
              </div>
            </dl>

            <div className="mt-4 pt-4 border-t border-white/25">
              <p className="text-[12.5px] font-medium text-white/85">Total TTC</p>
              <p className="mt-1 text-[26px] font-bold tracking-tight tabular-nums">
                {formatDZD(totals.total)}
              </p>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="submit"
                disabled={saving}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white text-[#6B5CE7] text-[13px] font-semibold hover:bg-white/95 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {saving
                    ? 'Enregistrement…'
                    : isEditing
                    ? 'Enregistrer les modifications'
                    : 'Enregistrer en brouillon'}
                </span>
              </button>
              <button
                type="button"
                onClick={onCancel}
                disabled={saving}
                className="w-full px-4 py-2.5 rounded-xl border border-white/40 text-white text-[13px] font-medium hover:bg-white/10 transition-colors disabled:opacity-60"
              >
                Annuler
              </button>
            </div>

            <p className="mt-4 text-[11.5px] leading-snug text-white/75">
              La facture est enregistrée au statut « Brouillon ». Son numéro définitif est attribué à
              l'enregistrement et n'est jamais réutilisé.
            </p>
          </div>
        </div>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/*  Invoices list                                                      */
/* ------------------------------------------------------------------ */

export function InvoicesList({
  invoices = [],
  contacts = [],
  readOnly = false,
  // Backend filter API props (when passed by InvoicesListRoute in App.jsx)
  serverFiltering = false,
  filters: controlledFilters,
  onFiltersChange,
  pagination: serverPagination,
  summary: serverSummary,
  isFetching = false,
  onInvoiceCreated,
  onInvoiceReplaced,
  onInvoiceArchived,
  onInvoiceSent,
}) {
  const navigate = useNavigate();
  const { can } = useAuth();
  const [view, setView] = useState('list');
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [toast, setToast] = useState('');

  // Local filter state (used directly when not server-controlled, and for immediate input feedback)
  const [localDirection, setLocalDirection] = useState('all');
  const [localStatus, setLocalStatus] = useState('all');
  const [localDateFrom, setLocalDateFrom] = useState('');
  const [localDateTo, setLocalDateTo] = useState('');
  const [localDateField, setLocalDateField] = useState('issueDate');
  const [localPeriod, setLocalPeriod] = useState('all');
  const [searchInput, setSearchInput] = useState(controlledFilters?.q || '');
  const [localPage, setLocalPage] = useState(1);

  const [previewInvoice, setPreviewInvoice] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);

  const directionFilter = serverFiltering ? controlledFilters?.direction ?? 'all' : localDirection;
  const statusFilter = serverFiltering ? controlledFilters?.status ?? 'all' : localStatus;
  const dateFrom = serverFiltering ? controlledFilters?.dateFrom ?? '' : localDateFrom;
  const dateTo = serverFiltering ? controlledFilters?.dateTo ?? '' : localDateTo;
  const dateField = serverFiltering ? controlledFilters?.dateField ?? 'issueDate' : localDateField;
  const periodFilter = serverFiltering ? controlledFilters?.period ?? 'all' : localPeriod;
  const currentPage = serverFiltering ? controlledFilters?.page ?? 1 : localPage;

  const dateRangeError =
    dateFrom && dateTo && dateFrom > dateTo
      ? 'La date de début doit être antérieure ou égale à la date de fin.'
      : '';

  // Keep search input synced when filters are reset externally
  useEffect(() => {
    if (serverFiltering && (controlledFilters?.q ?? '') === '' && searchInput !== '') {
      setSearchInput('');
    }
  }, [serverFiltering, controlledFilters?.q]);

  // Debounce search query before calling backend filter API
  useEffect(() => {
    if (!serverFiltering || !onFiltersChange) return undefined;
    const trimmed = searchInput.trim();
    if (trimmed === (controlledFilters?.q ?? '')) return undefined;
    const timer = setTimeout(() => {
      onFiltersChange({ q: trimmed, page: 1 });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, serverFiltering, onFiltersChange, controlledFilters?.q]);

  const updateFilter = (patch) => {
    if (serverFiltering && onFiltersChange) {
      onFiltersChange({ ...patch, page: patch.page ?? 1 });
      return;
    }
    if ('direction' in patch) setLocalDirection(patch.direction);
    if ('status' in patch) setLocalStatus(patch.status);
    if ('dateFrom' in patch) setLocalDateFrom(patch.dateFrom);
    if ('dateTo' in patch) setLocalDateTo(patch.dateTo);
    if ('dateField' in patch) setLocalDateField(patch.dateField);
    if ('period' in patch) setLocalPeriod(patch.period);
    if ('q' in patch) setSearchInput(patch.q);
    setLocalPage(patch.page ?? 1);
  };

  const handleResetFilters = () => {
    setSearchInput('');
    updateFilter({
      direction: 'all',
      status: 'all',
      dateFrom: '',
      dateTo: '',
      dateField: 'issueDate',
      period: 'all',
      q: '',
      page: 1,
    });
  };

  const allInvoices = useMemo(() => {
    return invoices;
  }, [invoices]);

  const activeInvoices = useMemo(
    () => allInvoices.filter((i) => !isArchived(i)),
    [allInvoices]
  );

  const availableContacts = useMemo(() => {
    if (contacts.length > 0) return contacts;
    const map = new Map();
    invoices.forEach((inv) => {
      const dir = getInvoiceDirection(inv);
      const key = `${dir}:${inv.contactName}`;
      if (!map.has(key)) {
        map.set(key, {
          id: inv.contactId ?? `auto-${key}`,
          name: inv.contactName,
          email: inv.contactEmail,
          type: dir === 'achat' ? 'supplier' : 'customer',
          archived: false,
        });
      }
    });
    return [...map.values()];
  }, [contacts, invoices]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(''), TOAST_DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const kpis = useMemo(() => {
    if (serverSummary) {
      const receivableTotal = Number(serverSummary.receivableTotal ?? 0);
      const overdueTotal = Number(serverSummary.overdueTotal ?? 0);
      const paidTotal = Number(serverSummary.paidThisMonth ?? 0);
      const partialTotal = Number(serverSummary.partiallyPaidTotal ?? 0);
      const billedTotal = receivableTotal + paidTotal;
      const collectedRatio =
        billedTotal > 0
          ? Math.min(100, Math.round((paidTotal / billedTotal) * 100))
          : 0;

      return {
        receivableTotal,
        overdueTotal,
        paidTotal,
        partialTotal,
        progressPercent: Math.max(collectedRatio, 12),
      };
    }

    const overdueTotal = activeInvoices
      .filter((i) => i.status === 'overdue')
      .reduce((acc, i) => acc + getInvoiceBalance(i), 0);

    const paidTotal = activeInvoices
      .filter((i) => i.status === 'paid')
      .reduce((acc, i) => acc + toNumber(i.total), 0);

    const partialTotal = activeInvoices
      .filter((i) => i.status === 'partially_paid')
      .reduce((acc, i) => acc + toNumber(i.total), 0);

    const receivableTotal = activeInvoices
      .filter((i) => ['sent', 'partially_paid', 'overdue'].includes(i.status))
      .reduce((acc, i) => acc + getInvoiceBalance(i), 0);

    const billedTotal = activeInvoices
      .filter((i) => i.status !== 'void' && i.status !== 'draft')
      .reduce((acc, i) => acc + toNumber(i.total), 0);

    const collectedRatio =
      billedTotal > 0
        ? Math.min(
            100,
            Math.round(((billedTotal - receivableTotal) / billedTotal) * 100)
          )
        : 0;

    return {
      receivableTotal,
      overdueTotal,
      paidTotal,
      partialTotal,
      progressPercent: Math.max(collectedRatio, 12),
    };
  }, [serverSummary, activeInvoices]);

  // Client-side fallback filtering (skipped when serverFiltering is active)
  const filteredInvoices = useMemo(() => {
    if (serverFiltering) {
      return allInvoices;
    }

    const q = searchInput.trim().toLowerCase();
    const now = new Date();

    return allInvoices.filter((inv) => {
      if (directionFilter !== 'all' && getInvoiceDirection(inv) !== directionFilter) {
        return false;
      }

      if (statusFilter !== 'all' && inv.status !== statusFilter) {
        return false;
      }

      const targetDate = (dateField === 'dueDate' ? inv.dueDate : inv.createdAt || '').slice(0, 10);
      if (dateFrom && !dateRangeError && targetDate && targetDate < dateFrom) return false;
      if (dateTo && !dateRangeError && targetDate && targetDate > dateTo) return false;

      if (periodFilter !== 'all' && targetDate) {
        const created = new Date(targetDate);
        const monthDiff =
          (now.getFullYear() - created.getFullYear()) * 12 +
          (now.getMonth() - created.getMonth());
        if (periodFilter === 'this_month' && monthDiff !== 0) return false;
        if (periodFilter === 'last_month' && monthDiff !== 1) return false;
        if (periodFilter === 'quarter' && (monthDiff < 0 || monthDiff > 2)) {
          return false;
        }
      }

      if (q) {
        const matches =
          (inv.number || '').toLowerCase().includes(q) ||
          (inv.contactName || '').toLowerCase().includes(q) ||
          (inv.contactEmail || '').toLowerCase().includes(q);
        if (!matches) return false;
      }

      return true;
    });
  }, [
    serverFiltering,
    allInvoices,
    directionFilter,
    statusFilter,
    dateFrom,
    dateTo,
    dateField,
    dateRangeError,
    periodFilter,
    searchInput,
  ]);

  const totalCount = serverFiltering
    ? serverPagination?.total ?? filteredInvoices.length
    : filteredInvoices.length;
  const totalPages = serverFiltering
    ? Math.max(1, serverPagination?.totalPages ?? 1)
    : Math.max(1, Math.ceil(filteredInvoices.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedInvoices = serverFiltering
    ? filteredInvoices
    : filteredInvoices.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  // Active filter chips
  const activeChips = useMemo(() => {
    const chips = [];
    if (directionFilter !== 'all') {
      chips.push({
        key: 'direction',
        label: `Direction : ${DIRECTION_LABELS[directionFilter] || directionFilter}`,
        onClear: () => updateFilter({ direction: 'all' }),
      });
    }
    if (statusFilter !== 'all') {
      chips.push({
        key: 'status',
        label: `Statut : ${INVOICE_STATUS_LABELS[statusFilter] || statusFilter}`,
        onClear: () => updateFilter({ status: 'all' }),
      });
    }
    if (dateFrom || dateTo) {
      const prefix = dateField === 'dueDate' ? 'Échéance' : 'Émission';
      const rangeText =
        dateFrom && dateTo
          ? `${formatDateFR(dateFrom)} → ${formatDateFR(dateTo)}`
          : dateFrom
            ? `À partir du ${formatDateFR(dateFrom)}`
            : `Jusqu'au ${formatDateFR(dateTo)}`;
      chips.push({
        key: 'dateRange',
        label: `${prefix} : ${rangeText}`,
        onClear: () => updateFilter({ dateFrom: '', dateTo: '' }),
      });
    }
    if (periodFilter !== 'all') {
      chips.push({
        key: 'period',
        label: `Période : ${PERIOD_LABELS[periodFilter] || periodFilter}`,
        onClear: () => updateFilter({ period: 'all' }),
      });
    }
    if (searchInput.trim()) {
      chips.push({
        key: 'q',
        label: `Recherche : « ${searchInput.trim()} »`,
        onClear: () => {
          setSearchInput('');
          updateFilter({ q: '' });
        },
      });
    }
    return chips;
  }, [directionFilter, statusFilter, dateFrom, dateTo, dateField, periodFilter, searchInput]);

  const handleOpenCreate = () => {
    if (readOnly || !can('invoices.create')) return;
    setEditingInvoice(null);
    setView('form');
  };

  const canEditDraft = (invoice) =>
    !readOnly &&
    can('invoices.update') &&
    invoice.status === 'draft' &&
    invoice.voidStatus !== 'pending' &&
    !isArchived(invoice);

  const canSendDraft = (invoice) =>
    !readOnly &&
    can('invoices.send') &&
    invoice.status === 'draft' &&
    invoice.voidStatus !== 'pending' &&
    !isArchived(invoice);

  const handleOpenEdit = (invoice) => {
    if (!canEditDraft(invoice)) return;
    setPreviewInvoice(null);
    setEditingInvoice(invoice);
    setView('form');
  };

  const handleSendInvoice = async (invoice) => {
    if (!canSendDraft(invoice)) return;
    try {
      const sentInvoice = await sendInvoice(invoice.id);
      onInvoiceSent?.(sentInvoice);
      setPreviewInvoice(null);
      setToast(`Facture ${invoice.number} envoyée.`);
    } catch (error) {
      setToast(describeApiError(error));
    }
  };

  const handleDownloadPdf = async (invoice) => {
    try {
      const blob = await downloadInvoicePdf(invoice.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${invoice.number}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setToast(describeApiError(error));
    }
  };

  const handleCloseForm = () => {
    setEditingInvoice(null);
    setView('list');
  };

  const handleSaveInvoice = (newInvoice, replacedInvoice) => {
    if (replacedInvoice) {
      onInvoiceReplaced?.(replacedInvoice, newInvoice);
      setToast(
        `Facture ${newInvoice.number} enregistrée.`
      );
    } else {
      onInvoiceCreated?.(newInvoice);
      setToast(`Facture ${newInvoice.number} créée en brouillon.`);
    }

    setEditingInvoice(null);
    setView('list');
    handleResetFilters();
  };

  const handleAskArchive = (invoice) => {
    if (readOnly || invoice.status === 'void') return;
    setToast('Utilisez le workflow d’annulation pour cette facture.');
  };

  const handleConfirmArchive = () => {
    setConfirmAction(null);
  };

  const directionTabs = [
    { id: 'all', label: 'Toutes' },
    { id: 'vente', label: 'Ventes' },
    { id: 'achat', label: 'Achats' },
  ];

  if (view === 'form') {
    return (
      <>
        <CreateInvoiceForm
          key={editingInvoice ? editingInvoice.id : 'new'}
          contacts={availableContacts}
          initialInvoice={editingInvoice}
          onCancel={handleCloseForm}
          onSave={handleSaveInvoice}
        />
        <Toast message={toast} onClose={() => setToast('')} />
      </>
    );
  }

  return (
    <div className="space-y-6">
      <Toast message={toast} onClose={() => setToast('')} />

      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight text-[#1A1D26]">
            Liste des factures
          </h1>
          <p className="text-[12.5px] text-[#8C93A4] mt-0.5">
            Suivez vos factures de vente et d'achat, leurs statuts et leurs soldes restants.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => exportInvoicesToCSV(paginatedInvoices)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-[#E6E8EE] text-[#1A1D26] text-[13px] font-medium hover:bg-[#F7F8FA] transition-colors"
          >
            <Download className="w-4 h-4 text-[#4B5563]" />
            <span>Exporter CSV</span>
          </button>

          {!readOnly && can('invoices.create') && (
            <button
              type="button"
              onClick={handleOpenCreate}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#7B6EF6] to-[#9889FB] text-white text-[13px] font-medium shadow-[0_4px_12px_rgba(123,110,246,0.28)] hover:opacity-95 transition-opacity"
            >
              <Plus className="w-4 h-4" />
              <span>Nouvelle facture</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-4 rounded-2xl bg-gradient-to-br from-[#7B6EF6] to-[#9C8DFC] p-5 text-white shadow-[0_8px_20px_rgba(123,110,246,0.22)] flex flex-col justify-between">
          <div>
            <p className="text-[12.5px] font-medium text-white/85">
              Total à recevoir
            </p>
            <p className="mt-2 text-[26px] font-bold tracking-tight tabular-nums">
              {formatDZD(kpis.receivableTotal)}
            </p>
            <p className="mt-1 text-[12px] text-white/80 tabular-nums">
              Dont en retard : {formatDZD(kpis.overdueTotal)}
            </p>
          </div>
          <div className="mt-5 h-2 w-full rounded-full bg-white/25 overflow-hidden">
            <div
              className="h-full rounded-full bg-white/95 transition-all duration-500"
              style={{ width: `${kpis.progressPercent}%` }}
            />
          </div>
        </div>

        <div className="xl:col-span-3 rounded-2xl bg-white border border-[#ECEEF2] p-5 flex flex-col justify-between shadow-[0_1px_3px_rgba(16,24,40,0.03)]">
          <div>
            <p className="text-[12.5px] font-medium text-[#4B5563]">
              Payées ce mois
            </p>
            <p className="mt-2 text-[24px] font-bold leading-tight text-[#1A1D26] tabular-nums">
              {formatDZD(kpis.paidTotal)}
            </p>
          </div>
          <MiniBarChart
            bars={[35, 65, 40, 80, 55, 100, 68, 38, 70, 52]}
            colorClass="bg-[#8275F5]"
          />
        </div>

        <div className="xl:col-span-3 rounded-2xl bg-white border border-[#ECEEF2] p-5 flex flex-col justify-between shadow-[0_1px_3px_rgba(16,24,40,0.03)]">
          <div>
            <p className="text-[12.5px] font-medium text-[#4B5563]">
              Partiellement payées
            </p>
            <p className="mt-2 text-[24px] font-bold leading-tight text-[#1A1D26] tabular-nums">
              {formatDZD(kpis.partialTotal)}
            </p>
          </div>
          <MiniBarChart
            bars={[38, 52, 74, 66, 86, 72, 95, 78, 60, 92]}
            colorClass="bg-[#23B5C6]"
          />
        </div>

        <div className="xl:col-span-2 rounded-2xl bg-white border border-[#ECEEF2] p-5 flex flex-col justify-between shadow-[0_1px_3px_rgba(16,24,40,0.03)]">
          <div>
            <p className="text-[12.5px] font-medium text-[#4B5563]">
              En retard
            </p>
            <p className="mt-2 text-[22px] font-bold leading-tight text-[#1A1D26] tabular-nums">
              {formatDZD(kpis.overdueTotal)}
            </p>
          </div>
          <MiniBarChart
            bars={[72, 42, 95, 58, 28, 78, 36, 88]}
            colorClass="bg-[#F07A57]"
          />
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-[#ECEEF2] shadow-[0_1px_3px_rgba(16,24,40,0.03)] p-4 space-y-3.5">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          {/* Direction Filter Tabs (All / Sales / Purchase) */}
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="tablist"
              aria-label="Filtrer par direction"
              className="inline-flex items-center bg-[#EFF1F5] p-1 rounded-xl"
            >
              {directionTabs.map((tab) => {
                const isActive = directionFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => updateFilter({ direction: tab.id })}
                    className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-medium whitespace-nowrap transition-all ${
                      isActive
                        ? 'bg-white text-[#1A1D26] shadow-xs'
                        : 'text-[#6B7280] hover:text-[#1A1D26]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {activeChips.length > 0 && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium text-[#6B5CE7] bg-[#F5F3FF] hover:bg-[#ECE8FE] transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Réinitialiser ({activeChips.length})</span>
              </button>
            )}
          </div>

          {/* Search + Status + Period */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 sm:flex-initial">
              <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Rechercher N°, contact…"
                aria-label="Rechercher une facture"
                className="w-full sm:w-[210px] pl-9 pr-3 py-2 bg-white border border-[#E6E8EE] rounded-xl text-[13px] text-[#1A1D26] placeholder:text-[#6B7280] focus:outline-none focus:border-[#8B7EF8] focus:ring-2 focus:ring-[#8B7EF8]/15"
              />
            </div>

            <div className="relative">
              <select
                value={statusFilter}
                onChange={(e) => updateFilter({ status: e.target.value })}
                aria-label="Filtrer par statut"
                className="appearance-none bg-white border border-[#E6E8EE] rounded-xl pl-3.5 pr-9 py-2 text-[13px] font-medium text-[#1A1D26] focus:outline-none focus:border-[#8B7EF8] focus:ring-2 focus:ring-[#8B7EF8]/15 cursor-pointer"
              >
                <option value="all">Statut : Tous</option>
                {Object.keys(INVOICE_STATUS_LABELS).map((statusKey) => (
                  <option key={statusKey} value={statusKey}>
                    {INVOICE_STATUS_LABELS[statusKey]}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-[#6B7280] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            <div className="relative">
              <select
                value={periodFilter}
                onChange={(e) =>
                  updateFilter({
                    period: e.target.value,
                    ...(e.target.value !== 'all' ? { dateFrom: '', dateTo: '' } : {}),
                  })
                }
                aria-label="Filtrer par période rapide"
                className="appearance-none bg-white border border-[#E6E8EE] rounded-xl pl-3.5 pr-9 py-2 text-[13px] font-medium text-[#1A1D26] focus:outline-none focus:border-[#8B7EF8] focus:ring-2 focus:ring-[#8B7EF8]/15 cursor-pointer"
              >
                <option value="all">Période : Toutes</option>
                <option value="this_month">Ce mois</option>
                <option value="last_month">Mois dernier</option>
                <option value="quarter">Ce trimestre</option>
              </select>
              <ChevronDown className="w-4 h-4 text-[#6B7280] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>
        </div>

        {/* Date Range Row */}
        <div className="pt-3 border-t border-[#F2F3F7] flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#6B7280] mr-1">
            <Calendar className="w-3.5 h-3.5 text-[#7B6EF6]" />
            <span>Plage de dates :</span>
          </div>

          <div className="relative">
            <select
              value={dateField}
              onChange={(e) => updateFilter({ dateField: e.target.value })}
              aria-label="Champ de date à filtrer"
              className="appearance-none bg-[#FAFAFC] border border-[#E6E8EE] rounded-xl pl-3 pr-8 py-1.5 text-[12.5px] font-medium text-[#374151] focus:outline-none focus:border-[#8B7EF8] cursor-pointer"
            >
              <option value="issueDate">Date d'émission</option>
              <option value="dueDate">Date d'échéance</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-[#6B7280] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          <label className="inline-flex items-center gap-1.5 text-[12.5px] text-[#4B5563]">
            <span>Du</span>
            <input
              type="date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={(e) =>
                updateFilter({
                  dateFrom: e.target.value,
                  period: e.target.value ? 'all' : periodFilter,
                })
              }
              aria-label="Date de début"
              className="bg-white border border-[#E6E8EE] rounded-xl px-2.5 py-1.5 text-[12.5px] text-[#1A1D26] focus:outline-none focus:border-[#8B7EF8] focus:ring-2 focus:ring-[#8B7EF8]/15"
            />
          </label>

          <label className="inline-flex items-center gap-1.5 text-[12.5px] text-[#4B5563]">
            <span>Au</span>
            <input
              type="date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={(e) =>
                updateFilter({
                  dateTo: e.target.value,
                  period: e.target.value ? 'all' : periodFilter,
                })
              }
              aria-label="Date de fin"
              className="bg-white border border-[#E6E8EE] rounded-xl px-2.5 py-1.5 text-[12.5px] text-[#1A1D26] focus:outline-none focus:border-[#8B7EF8] focus:ring-2 focus:ring-[#8B7EF8]/15"
            />
          </label>

          {isFetching && (
            <span className="ml-auto text-[12px] text-[#7B6EF6] font-medium">
              Actualisation…
            </span>
          )}
        </div>

        {dateRangeError && (
          <p role="alert" className="flex items-center gap-1.5 text-[12px] text-[#DC2626]">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{dateRangeError}</span>
          </p>
        )}

        {/* Active Filter Chips */}
        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="inline-flex items-center gap-1 text-[11.5px] text-[#8C93A4]">
              <Filter className="w-3 h-3" />
              Filtres actifs :
            </span>
            {activeChips.map((chip) => (
              <span
                key={chip.key}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F5F3FF] border border-[#E4E0FE] text-[12px] font-medium text-[#5B4FD1]"
              >
                <span>{chip.label}</span>
                <button
                  type="button"
                  onClick={chip.onClear}
                  aria-label={`Retirer le filtre ${chip.label}`}
                  className="hover:text-[#1A1D26]"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Invoices Table with Status Badge & Balance */}
      <div className="bg-white rounded-2xl border border-[#ECEEF2] shadow-[0_1px_3px_rgba(16,24,40,0.03)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAFAFC] border-b border-[#F0F1F5] text-[12px] font-medium text-[#7A8194]">
                <th className="py-3.5 px-5">N° facture</th>
                <th className="py-3.5 px-4">Contact</th>
                <th className="py-3.5 px-4 hidden xl:table-cell">Émission</th>
                <th className="py-3.5 px-4 hidden md:table-cell">Échéance</th>
                <th className="py-3.5 px-4 text-right">Total</th>
                <th className="py-3.5 px-4 text-right">Solde</th>
                <th className="py-3.5 px-5">Statut</th>
                <th className="py-3.5 px-5 text-right">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody
              className={`divide-y divide-[#F2F3F7] text-[13px] transition-opacity ${
                isFetching ? 'opacity-60' : 'opacity-100'
              }`}
            >
              {paginatedInvoices.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-12 px-5 text-center text-[#8C93A4]"
                  >
                    <p>Aucune facture ne correspond à vos filtres.</p>
                    {activeChips.length > 0 && (
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#F5F3FF] text-[#6B5CE7] text-[12.5px] font-medium hover:bg-[#ECE8FE]"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Réinitialiser les filtres</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedInvoices.map((invoice) => {
                  const dir = getInvoiceDirection(invoice);
                  const balance = getInvoiceBalance(invoice);
                  const paidAmount = toNumber(invoice.paidAmount);

                  let balanceColorClass = 'text-[#1A1D26]';
                  if (invoice.status === 'void') {
                    balanceColorClass = 'text-[#9CA3AF]';
                  } else if (balance === 0) {
                    balanceColorClass = 'text-[#15803D]';
                  } else if (invoice.status === 'overdue') {
                    balanceColorClass = 'text-[#DC2626]';
                  } else if (invoice.status === 'partially_paid') {
                    balanceColorClass = 'text-[#0E7490]';
                  }

                  return (
                    <tr
                      key={invoice.id}
                      onClick={() => navigate(`/invoices/${invoice.id}`)}
                      className="hover:bg-[#FAF9FF]/70 transition-colors cursor-pointer"
                    >
                      <td className="py-4 px-5 whitespace-nowrap">
                        <p className="font-semibold text-[#1A1D26]">
                          {invoice.number}
                        </p>
                        <p className="text-[11px] font-medium text-[#8C93A4]">
                          {dir === 'achat' ? 'Achat' : 'Vente'}
                        </p>
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-3">
                          <AvatarInitial name={invoice.contactName} />
                          <div className="leading-tight">
                            <p className="font-semibold text-[#1A1D26] break-words">
                              {invoice.contactName}
                            </p>
                            <p className="text-[11.5px] text-[#8C93A4] break-all">
                              {invoice.contactEmail}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-4 text-[#374151] whitespace-nowrap tabular-nums hidden xl:table-cell">
                        {formatDateFR(invoice.createdAt)}
                      </td>
                      <td className="py-4 px-4 text-[#374151] whitespace-nowrap tabular-nums hidden md:table-cell">
                        {formatDateFR(invoice.dueDate)}
                      </td>
                      <td className="py-4 px-4 text-right font-medium text-[#374151] whitespace-nowrap tabular-nums">
                        {formatDZD(invoice.total)}
                      </td>
                      <td className="py-4 px-4 text-right whitespace-nowrap tabular-nums">
                        <p className={`font-semibold ${balanceColorClass}`}>
                          {invoice.status === 'void' ? '—' : formatDZD(balance)}
                        </p>
                        {invoice.status === 'partially_paid' && paidAmount > 0 && (
                          <p className="text-[11px] text-[#8C93A4]">
                            Payé : {formatDZD(paidAmount)}
                          </p>
                        )}
                      </td>
                      <td className="py-4 px-5">
                        <div className="flex items-center gap-1.5">
                          <InvoiceStatusBadge status={invoice.status} />
                          {invoice.voidStatus === 'pending' || invoice.void_status === 'pending' ? (
                            <span className="inline-flex items-center rounded-full bg-[#FFF4E5] px-2 py-0.5 text-[11px] font-medium text-[#B45309]">
                              Annulation en attente
                            </span>
                          ) : null}
                          {Boolean(invoice.archived) && invoice.status !== 'void' && (
                            <ArchivedBadge />
                          )}
                        </div>
                      </td>
                      <td className="py-4 px-5">
                        <div className="flex items-center justify-end gap-2 text-[#8C93A4]">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              navigate(`/invoices/${invoice.id}`);
                            }}
                            title="Voir la facture"
                            aria-label="Voir la facture"
                            className="p-1.5 rounded-lg hover:bg-[#F3F4F8] hover:text-[#1A1D26] transition-colors"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {invoice.status !== 'draft' &&
                            String(invoice.direction || invoice.category).toLowerCase() === 'vente' && (
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  handleDownloadPdf(invoice);
                                }}
                                title="Télécharger PDF"
                                className="p-1.5 rounded-lg hover:bg-[#F3F4F8] hover:text-[#6B5CE7] transition-colors"
                              >
                                <FileText className="w-4 h-4" />
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-5 py-3.5 bg-[#FAFAFC] border-t border-[#F0F1F5] flex items-center justify-between text-[12px] text-[#8C93A4]">
          <span>
            {totalPages > 1
              ? `Page ${safePage} sur ${totalPages} · ${totalCount} facture${totalCount > 1 ? 's' : ''}`
              : `${totalCount} facture${totalCount > 1 ? 's' : ''}`}
          </span>

          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => updateFilter({ page: Math.max(1, safePage - 1) })}
                aria-label="Page précédente"
                className="w-7 h-7 rounded-lg bg-white border border-[#E6E8EE] flex items-center justify-center text-[#4B5563] disabled:opacity-40 hover:bg-gray-50"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>

              {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                <button
                  key={page}
                  type="button"
                  onClick={() => updateFilter({ page })}
                  className={`w-7 h-7 rounded-lg text-[12px] font-semibold transition-colors ${
                    page === safePage
                      ? 'bg-[#7E72F2] text-white shadow-xs'
                      : 'bg-white border border-[#E6E8EE] text-[#4B5563] hover:bg-gray-50'
                  }`}
                >
                  {page}
                </button>
              ))}

              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => updateFilter({ page: Math.min(totalPages, safePage + 1) })}
                aria-label="Page suivante"
                className="w-7 h-7 rounded-lg bg-white border border-[#E6E8EE] flex items-center justify-center text-[#4B5563] disabled:opacity-40 hover:bg-gray-50"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Archive / Restore Confirmation Modal */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/35 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            className="bg-white rounded-2xl border border-[#ECEEF2] shadow-xl w-full max-w-sm p-6"
          >
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-full bg-[#F3F1FF] text-[#6B5CE7] flex items-center justify-center shrink-0">
                {confirmAction.archive ? (
                  <Archive className="w-5 h-5" />
                ) : (
                  <ArchiveRestore className="w-5 h-5" />
                )}
              </span>
              <div>
                <h2 className="text-[16px] font-bold text-[#1A1D26]">
                  {confirmAction.archive ? 'Archiver cette facture ?' : 'Restaurer cette facture ?'}
                </h2>
                <p className="mt-1 text-[13px] leading-snug text-[#6B7280]">
                  {confirmAction.archive
                    ? `La facture ${confirmAction.invoice.number} sera marquée comme archivée. Vous pourrez la restaurer à tout moment.`
                    : `La facture ${confirmAction.invoice.number} sera remise dans la liste principale.`}
                </p>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl border border-[#E6E8EE] text-[13px] font-medium text-[#374151] hover:bg-gray-50"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleConfirmArchive}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#7B6EF6] to-[#9889FB] text-white text-[13px] font-medium shadow-[0_4px_12px_rgba(123,110,246,0.28)] hover:opacity-95 transition-opacity"
              >
                {confirmAction.archive ? 'Archiver' : 'Restaurer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/35 backdrop-blur-[1px]">
          <div className={`bg-white rounded-2xl border border-[#ECEEF2] shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto ${HIDE_SCROLLBAR}`}>
            <div className="flex items-start justify-between mb-4">
              <div>
                <p className="text-[12px] text-[#8C93A4]">
                  {getInvoiceDirection(previewInvoice) === 'achat' ? "Facture d'achat" : 'Facture de vente'}
                </p>
                <h2 className="text-[18px] font-bold text-[#1A1D26]">
                  {previewInvoice.number}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPreviewInvoice(null)}
                className="p-1 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mb-4 flex items-center gap-2">
              <InvoiceStatusBadge status={previewInvoice.status} />
              {previewInvoice.voidStatus === 'pending' || previewInvoice.void_status === 'pending' ? (
                <span className="inline-flex items-center rounded-full bg-[#FFF4E5] px-2 py-0.5 text-[11px] font-medium text-[#B45309]">
                  Annulation en attente
                </span>
              ) : null}
              {Boolean(previewInvoice.archived) && previewInvoice.status !== 'void' && (
                <ArchivedBadge />
              )}
            </div>

            <dl className="space-y-3 text-[13px] border-t border-[#F0F1F5] pt-4">
              <div className="flex justify-between">
                <dt className="text-[#8C93A4]">Contact</dt>
                <dd className="font-semibold text-[#1A1D26]">
                  {previewInvoice.contactName}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8C93A4]">Date d'émission</dt>
                <dd className="text-[#1A1D26]">
                  {formatDateFR(previewInvoice.createdAt)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8C93A4]">Échéance</dt>
                <dd className="text-[#1A1D26]">
                  {formatDateFR(previewInvoice.dueDate)}
                </dd>
              </div>

              {previewInvoice.replaces && (
                <div className="flex justify-between">
                  <dt className="text-[#8C93A4]">Remplace</dt>
                  <dd className="text-[#1A1D26]">{previewInvoice.replaces}</dd>
                </div>
              )}
              {previewInvoice.voidReason && (
                <div className="flex justify-between">
                  <dt className="text-[#8C93A4]">Motif</dt>
                  <dd className="text-[#1A1D26]">{previewInvoice.voidReason}</dd>
                </div>
              )}

              {previewInvoice.items?.length > 0 && (
                <div className="pt-2 border-t border-[#F0F1F5] space-y-2">
                  {previewInvoice.items.map((item) => (
                    <div key={item.id} className="flex justify-between gap-3">
                      <dt className="text-[#4B5563]">
                        {item.description}
                        <span className="text-[#8C93A4] tabular-nums">
                          {' '}
                          · {item.quantity} × {formatDZD(item.unitPrice)} · TVA {item.taxRate} %
                        </span>
                      </dt>
                      <dd className="text-[#1A1D26] whitespace-nowrap tabular-nums">
                        {formatDZD(round2(item.quantity * item.unitPrice))}
                      </dd>
                    </div>
                  ))}
                </div>
              )}

              {previewInvoice.subtotal != null && (previewInvoice.tax != null || previewInvoice.taxTotal != null) && (
                <>
                  <div className="flex justify-between pt-2 border-t border-[#F0F1F5]">
                    <dt className="text-[#8C93A4]">Sous-total</dt>
                    <dd className="text-[#1A1D26] tabular-nums">
                      {formatDZD(previewInvoice.subtotal)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#8C93A4]">TVA</dt>
                    <dd className="text-[#1A1D26] tabular-nums">
                      {formatDZD(previewInvoice.tax ?? previewInvoice.taxTotal)}
                    </dd>
                  </div>
                </>
              )}

              <div className="flex justify-between pt-2 border-t border-[#F0F1F5]">
                <dt className="font-semibold text-[#1A1D26]">Total TTC</dt>
                <dd className="font-bold text-[#1A1D26] tabular-nums">
                  {formatDZD(previewInvoice.total)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8C93A4]">Montant payé</dt>
                <dd className="text-[#15803D] font-medium tabular-nums">
                  {formatDZD(previewInvoice.paidAmount ?? 0)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="font-semibold text-[#1A1D26]">Solde restant</dt>
                <dd
                  className={`font-bold tabular-nums ${
                    previewInvoice.status === 'overdue'
                      ? 'text-[#DC2626]'
                      : getInvoiceBalance(previewInvoice) === 0
                        ? 'text-[#15803D]'
                        : 'text-[#6B5CE7]'
                  }`}
                >
                  {previewInvoice.status === 'void'
                    ? '—'
                    : formatDZD(getInvoiceBalance(previewInvoice))}
                </dd>
              </div>
            </dl>

            <div className="mt-6 flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPreviewInvoice(null)}
                className="px-4 py-2 rounded-xl border border-[#E6E8EE] text-[13px] font-medium text-[#374151] hover:bg-gray-50"
              >
                Fermer
              </button>

              {canEditDraft(previewInvoice) && (
                <>
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(previewInvoice)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#DDD8FD] text-[13px] font-medium text-[#6B5CE7] hover:bg-[#F5F3FF]"
                  >
                    <Pencil className="w-4 h-4" />
                    <span>Modifier</span>
                  </button>
                </>
              )}
              {canSendDraft(previewInvoice) && (
                <>
                  <button
                    type="button"
                    onClick={() => handleSendInvoice(previewInvoice)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-[#7B6EF6] to-[#9889FB] text-white text-[13px] font-medium shadow-[0_4px_12px_rgba(123,110,246,0.28)] hover:opacity-95 transition-opacity"
                  >
                    <Send className="w-4 h-4" />
                    <span>Envoyer</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
