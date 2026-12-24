import { Fragment, useEffect, useMemo, useState } from 'react';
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
  Loader2,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatDateFR,
  formatDZD,
  INVOICE_STATUS_LABELS,
} from '../utils/formatters';
import { AvatarInitial, InvoiceStatusBadge } from '../components/Badges';
import { archiveInvoice, createInvoice, describeApiError, downloadInvoicePdf, exportInvoicesCsv, restoreInvoice, sendInvoice, updateDraftInvoice } from '../api/invoicesApi';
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

const isArchived = (invoice) => Boolean(invoice.archived);

const CONTACT_TYPES = {
  sales: ['customer', 'client'],
  purchase: ['supplier', 'fournisseur'],
};

function validateInvoiceDraft({ type, contactId, issueDate, dueDate, supplierReference, items }) {
  const errors = { contactId: '', issueDate: '', dueDate: '', supplierReference: '', total: '', lines: {} };

  if (!contactId) {
    errors.contactId =
      type === 'purchase' ? 'Sélectionnez un fournisseur.' : 'Sélectionnez un client.';
  }
  if (type === 'purchase' && String(supplierReference || '').trim().length > 120) {
    errors.supplierReference = '120 caractères maximum.';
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
    if (isBlank(item.description)) lineErrors.description = 'La désignation est obligatoire.';
    else if (item.description.trim().length > 200) lineErrors.description = '200 caractères maximum.';

    if (!isValidNumber(item.quantity)) lineErrors.quantity = 'Quantité obligatoire.';
    else if (toNumber(item.quantity) <= 0) lineErrors.quantity = 'Doit être supérieure à 0.';

    if (!isValidNumber(item.unitPrice)) lineErrors.unitPrice = 'Prix obligatoire.';
    else if (toNumber(item.unitPrice) < 0) lineErrors.unitPrice = 'Ne peut pas être négatif.';

    const rate = toNumber(item.taxRate);
    if (!isValidNumber(item.taxRate) || rate < 0 || rate > 100) lineErrors.taxRate = 'TVA invalide.';

    if (Object.keys(lineErrors).length > 0) errors.lines[item.id] = lineErrors;
  });

  if (Object.keys(errors.lines).length === 0 && computeTotals(items).total <= 0) {
    errors.total = 'Le total de la facture doit être supérieur à 0.';
  }

  const isValid =
    !errors.contactId &&
    !errors.supplierReference &&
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
    <label className={`block min-w-0 ${className}`}>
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
      <button type="button" onClick={onClose} aria-label="Fermer" className="ml-1 p-0.5 rounded-md hover:bg-[#D1FAE5]">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

function CreateInvoiceForm({ contacts, initialInvoice, defaultType = 'sales', onCancel, onSave }) {
  const isEditing = Boolean(initialInvoice);
  const [type, setType] = useState(() =>
    initialInvoice ? getInvoiceType(initialInvoice) : defaultType
  );
  const [contactId, setContactId] = useState(() => {
    if (!initialInvoice) return '';
    const byId = contacts.find((c) => c.id === initialInvoice.contactId);
    if (byId) return byId.id;
    return contacts.find((c) => c.name === initialInvoice.contactName)?.id ?? '';
  });
  const [supplierReference, setSupplierReference] = useState(
    () => initialInvoice?.supplierReference || ''
  );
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

  const isPurchase = type === 'purchase';

  const contactOptions = useMemo(() => {
    const wanted = CONTACT_TYPES[isPurchase ? 'purchase' : 'sales'];
    return contacts.filter((c) => !(c.archived || c.isArchived) && wanted.includes(c.type));
  }, [contacts, isPurchase]);

  const totals = useMemo(() => computeTotals(items), [items]);
  const { errors, isValid } = useMemo(
    () => validateInvoiceDraft({ type, contactId, issueDate, dueDate, supplierReference, items }),
    [type, contactId, issueDate, dueDate, supplierReference, items]
  );

  const updateItem = (id, patch) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  const addItem = () => setItems((prev) => [...prev, createEmptyLine()]);
  const removeItem = (id) =>
    setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.id !== id) : prev));

  const handleTypeChange = (nextType) => {
    setType(nextType);
    setContactId('');
    if (nextType !== 'purchase') setSupplierReference('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setShowErrors(true);
    setServerError('');

    const result = validateInvoiceDraft({ type, contactId, issueDate, dueDate, supplierReference, items });
    if (!result.isValid) return;

    setSaving(true);
    try {
      const payload = {
        direction: isPurchase ? 'achat' : 'vente',
        contactId,
        supplierReference: isPurchase ? supplierReference.trim() : undefined,
        issueDate,
        dueDate,
        notes: notes.trim(),
        items: items.map((item) => ({
          description: item.description.trim(),
          quantity: toNumber(item.quantity),
          unitPrice: toNumber(item.unitPrice),
          taxRate: toNumber(item.taxRate),
        })),
      };
      const saved = isEditing
        ? await updateDraftInvoice(initialInvoice.id, payload)
        : await createInvoice(payload);

      onSave(
        {
          ...saved,
          type,
          tax: saved.taxTotal,
          issueDate,
          notes: notes.trim(),
          archived: false,
        },
        initialInvoice || null
      );
    } catch (error) {
      setServerError(describeApiError(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="w-full min-w-0 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            aria-label="Retour à la liste"
            className="p-2 rounded-xl bg-white border border-[#E6E8EE] text-[#4B5563] hover:bg-[#F7F8FA]"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <p className="text-[12px] text-[#8C93A4]">
              {isPurchase ? 'Factures d’achat' : 'Factures de vente'}
            </p>
            <h1 className="text-[22px] font-bold tracking-tight text-[#1A1D26]">
              {isEditing
                ? 'Modifier le brouillon'
                : isPurchase
                  ? 'Nouvelle facture d’achat'
                  : 'Nouvelle facture'}
            </h1>
          </div>
        </div>
        <InvoiceStatusBadge status="draft" />
      </div>

      {isPurchase && (
        <div className="rounded-xl border border-[#E4E0FE] bg-[#F5F3FF] px-4 py-3 text-[13px] text-[#5B4FD1]">
          Numérotation automatique <strong>PUR-AAAA-NNNN</strong> (jamais réutilisée) · Aucun rappel automatique envoyé aux fournisseurs.
        </div>
      )}

      {showErrors && !isValid && (
        <div role="alert" className="rounded-xl border border-[#F5C2C4] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#B42318]">
          Veuillez corriger les champs signalés avant d&apos;enregistrer la facture.
        </div>
      )}

      {serverError && (
        <div role="alert" className="rounded-xl border border-[#F5C2C4] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#B42318]">
          {serverError}
        </div>
      )}

      <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="min-w-0 space-y-4 xl:col-span-8">
          <div className="min-w-0 rounded-2xl border border-[#ECEEF2] bg-white p-5">
            <h2 className="text-[14px] font-semibold text-[#1A1D26] mb-4">Informations générales</h2>

            <div className="mb-4 inline-flex items-center bg-[#EFF1F5] p-1 rounded-xl">
              {[
                { id: 'sales', label: 'Facture de vente' },
                { id: 'purchase', label: "Facture d'achat" },
              ].map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => handleTypeChange(option.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-medium ${
                    type === option.id ? 'bg-white text-[#1A1D26] shadow-xs' : 'text-[#6B7280]'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-3">
              <Field
                label={isPurchase ? 'Fournisseur' : 'Client'}
                required
                error={showErrors ? errors.contactId : ''}
                className={isPurchase ? 'md:col-span-2' : 'md:col-span-3'}
              >
                <div className="relative">
                  <select
                    value={contactId}
                    onChange={(e) => setContactId(e.target.value)}
                    className={`${inputClass(showErrors && errors.contactId)} appearance-none pr-9`}
                  >
                    <option value="">
                      {isPurchase ? 'Sélectionner un fournisseur' : 'Sélectionner un client'}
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

              {isPurchase && (
                <Field
                  label="Référence fournisseur"
                  error={showErrors ? errors.supplierReference : ''}
                >
                  <input
                    type="text"
                    value={supplierReference}
                    onChange={(e) => setSupplierReference(e.target.value)}
                    placeholder="Ex. FRN-2026-014"
                    maxLength={120}
                    className={inputClass(showErrors && errors.supplierReference)}
                  />
                </Field>
              )}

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
                  value={isPurchase ? 'PUR-AAAA-NNNN (auto)' : 'INV-AAAA-NNNN (auto)'}
                  readOnly
                  tabIndex={-1}
                  className="w-full bg-[#F7F8FA] border border-[#E6E8EE] rounded-xl px-3 py-2 text-[13px] text-[#8C93A4]"
                />
              </Field>
            </div>
          </div>

          <div className="min-w-0 overflow-hidden rounded-2xl border border-[#ECEEF2] bg-white">
            <div className="px-5 pt-5 pb-3 flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-[#1A1D26]">Lignes de facture</h2>
              <span className="text-[12px] text-[#8C93A4]">{items.length} ligne(s)</span>
            </div>
            <div className="w-full max-w-full min-w-0 overflow-x-auto">
              <table className="w-full min-w-[640px] table-fixed text-left border-collapse">
                <thead>
                  <tr className="bg-[#FAFAFC] border-y border-[#F0F1F5] text-[12px] font-medium text-[#7A8194]">
                    <th className="py-3 px-5">Désignation</th>
                    <th className="py-3 px-3 w-[90px]">Quantité</th>
                    <th className="py-3 px-3 w-[130px]">Prix unitaire</th>
                    <th className="py-3 px-3 w-[96px]">TVA</th>
                    <th className="py-3 px-3 w-[130px] text-right">Total HT</th>
                    <th className="py-3 px-4 w-11"><span className="sr-only">Supprimer</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F3F7]">
                  {items.map((item, index) => {
                    const lineErrors = (showErrors && errors.lines[item.id]) || {};
                    const line = computeLine(item);
                    return (
                      <tr key={item.id} className="align-top">
                        <td className="py-3 px-5">
                          <input
                            type="text"
                            value={item.description}
                            onChange={(e) => updateItem(item.id, { description: e.target.value })}
                            placeholder={`Produit ou service ${index + 1}`}
                            className={inputClass(lineErrors.description)}
                          />
                          <FieldError message={lineErrors.description} />
                        </td>
                        <td className="py-3 px-3">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={item.quantity}
                            onChange={(e) => updateItem(item.id, { quantity: e.target.value })}
                            className={`${inputClass(lineErrors.quantity)} tabular-nums`}
                          />
                          <FieldError message={lineErrors.quantity} />
                        </td>
                        <td className="py-3 px-3">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.unitPrice}
                            onChange={(e) => updateItem(item.id, { unitPrice: e.target.value })}
                            className={`${inputClass(lineErrors.unitPrice)} tabular-nums`}
                          />
                          <FieldError message={lineErrors.unitPrice} />
                        </td>
                        <td className="py-3 px-3">
                          <select
                            value={item.taxRate}
                            onChange={(e) => updateItem(item.id, { taxRate: e.target.value })}
                            className={`${inputClass(lineErrors.taxRate)}`}
                          >
                            {VAT_RATES.map((rate) => (
                              <option key={rate} value={rate}>{rate} %</option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-3 pt-[21px] text-right text-[13px] font-semibold text-[#1A1D26] tabular-nums">
                          {formatDZD(line.subtotal)}
                        </td>
                        <td className="py-3 px-4 pt-4 text-right">
                          <button
                            type="button"
                            onClick={() => removeItem(item.id)}
                            disabled={items.length === 1}
                            className="p-1.5 rounded-lg text-[#8C93A4] hover:text-[#E5484D] disabled:opacity-30"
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
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-dashed border-[#C9CEDB] text-[13px] font-medium text-[#6B5CE7]"
              >
                <Plus className="w-4 h-4" />
                <span>Ajouter une ligne</span>
              </button>
              <FieldError message={showErrors ? errors.total : ''} />
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#ECEEF2] p-5">
            <Field label="Notes (optionnel)">
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                maxLength={500}
                className={`${inputClass(false)} resize-none`}
              />
            </Field>
          </div>
        </div>

        <div className="min-w-0 xl:col-span-4">
          <div className="min-w-0 rounded-2xl bg-gradient-to-br from-[#7B6EF6] to-[#9C8DFC] p-5 text-white xl:sticky xl:top-6">
            <p className="text-[12.5px] font-medium text-white/85">Récapitulatif en direct</p>
            <dl className="mt-5 space-y-2.5 text-[13px]">
              <div className="flex justify-between">
                <dt className="text-white/80">Sous-total HT</dt>
                <dd className="font-semibold tabular-nums">{formatDZD(totals.subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-white/80">TVA</dt>
                <dd className="font-semibold tabular-nums">{formatDZD(totals.tax)}</dd>
              </div>
            </dl>
            <div className="mt-4 pt-4 border-t border-white/25">
              <p className="text-[12.5px] font-medium text-white/85">Total TTC</p>
              <p className="mt-1 text-[26px] font-bold tabular-nums">{formatDZD(totals.total)}</p>
            </div>
            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="submit"
                disabled={saving}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white text-[#6B5CE7] text-[13px] font-semibold"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{saving ? 'Enregistrement…' : 'Enregistrer en brouillon'}</span>
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="w-full px-4 py-2.5 rounded-xl border border-white/40 text-white text-[13px] font-medium"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}

export function InvoicesList({
  invoices = [],
  contacts = [],
  readOnly = false,
  serverFiltering = false,
  filters: controlledFilters,
  onFiltersChange,
  pagination: serverPagination,
  summary: serverSummary,
  isFetching = false,
  onInvoiceCreated,
  onInvoiceReplaced,
  onInvoiceSent,
}) {
  const navigate = useNavigate();
  const { can } = useAuth();
  const [view, setView] = useState('list');
  const [formDefaultType, setFormDefaultType] = useState('sales');
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [patches, setPatches] = useState({});
  const [toast, setToast] = useState('');

  const [localDirection, setLocalDirection] = useState('all');
  const [localStatus, setLocalStatus] = useState('all');
  const [localDateFrom, setLocalDateFrom] = useState('');
  const [localDateTo, setLocalDateTo] = useState('');
  const [localDateField, setLocalDateField] = useState('issueDate');
  const [localPeriod, setLocalPeriod] = useState('all');
  const [searchInput, setSearchInput] = useState(controlledFilters?.q || '');
  const [localPage, setLocalPage] = useState(1);
  const [previewInvoice, setPreviewInvoice] = useState(null);
  const [sendTarget, setSendTarget] = useState(null);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [expandedInvoiceIds, setExpandedInvoiceIds] = useState(() => new Set());
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const directionFilter = serverFiltering ? controlledFilters?.direction ?? 'all' : localDirection;
  const statusFilter = serverFiltering ? controlledFilters?.status ?? 'all' : localStatus;
  const dateFrom = serverFiltering ? controlledFilters?.dateFrom ?? '' : localDateFrom;
  const dateTo = serverFiltering ? controlledFilters?.dateTo ?? '' : localDateTo;
  const dateField = serverFiltering ? controlledFilters?.dateField ?? 'issueDate' : localDateField;
  const periodFilter = serverFiltering ? controlledFilters?.period ?? 'all' : localPeriod;
  const currentPage = serverFiltering ? controlledFilters?.page ?? 1 : localPage;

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
    updateFilter({ direction: 'all', status: 'all', dateFrom: '', dateTo: '', dateField: 'issueDate', period: 'all', q: '', page: 1 });
  };

  const allInvoices = useMemo(
    () => invoices.map((inv) => (patches[inv.id] ? { ...inv, ...patches[inv.id] } : inv)),
    [invoices, patches]
  );

  // Exports every invoice matching the current filters (all pages), from the server.
  const handleExport = async () => {
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setExportError('La date de début doit être antérieure ou égale à la date de fin.');
      return;
    }
    setExporting(true);
    setExportError('');
    try {
      const { count, truncated } = await exportInvoicesCsv({
        status: statusFilter,
        direction: directionFilter,
        q: serverFiltering ? controlledFilters?.q : searchInput,
        dateFrom,
        dateTo,
        dateField,
        period: periodFilter,
        contactId: controlledFilters?.contactId,
        sortBy: controlledFilters?.sortBy,
        sortOrder: controlledFilters?.sortOrder,
      });
      if (count === 0) setToast('Aucune facture ne correspond aux filtres : le fichier ne contient que les en-têtes.');
      else if (truncated) setToast(`Export limité aux ${count} premières factures. Affinez les filtres pour tout exporter.`);
      else setToast(count === null ? 'Export CSV téléchargé.' : `${count} facture${count > 1 ? 's' : ''} exportée${count > 1 ? 's' : ''} en CSV.`);
    } catch (error) {
      setExportError(describeApiError(error));
    } finally {
      setExporting(false);
    }
  };

  const handlePdfDownload = async (invoice) => {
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

  const confirmSend = async () => {
    if (!sendTarget || !can('invoices.send')) return;
    setActionBusy(true);
    try {
      await sendInvoice(sendTarget.id);
      setSendTarget(null);
      setPreviewInvoice(null);
      setToast(`Facture ${sendTarget.number} envoyée.`);
      onInvoiceSent?.();
    } catch (error) {
      setToast(describeApiError(error));
    } finally {
      setActionBusy(false);
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget) return;
    setActionBusy(true);
    try {
      const action = archiveTarget.archived ? archiveInvoice : restoreInvoice;
      await action(archiveTarget.invoice.id);
      setPatches((current) => ({
        ...current,
        [archiveTarget.invoice.id]: { archived: archiveTarget.archived },
      }));
      setToast(archiveTarget.archived ? 'Facture archivée.' : 'Facture restaurée.');
      setArchiveTarget(null);
      onInvoiceSent?.();
    } catch (error) {
      setToast(describeApiError(error));
    } finally {
      setActionBusy(false);
    }
  };

  const kpis = useMemo(() => {
    if (serverSummary) {
      const receivableTotal = Number(serverSummary.receivableTotal ?? 0);
      const overdueTotal = Number(serverSummary.overdueTotal ?? 0);
      const paidTotal = Number(serverSummary.paidThisMonth ?? 0);
      const partialTotal = Number(serverSummary.partiallyPaidTotal ?? 0);
      return { receivableTotal, overdueTotal, paidTotal, partialTotal, progressPercent: 65 };
    }
    const receivableTotal = allInvoices
      .filter((i) => i.direction === 'vente' && ['sent', 'partially_paid', 'overdue'].includes(i.status))
      .reduce((acc, i) => acc + getInvoiceBalance(i), 0);
    const overdueTotal = allInvoices
      .filter((i) => i.status === 'overdue')
      .reduce((acc, i) => acc + getInvoiceBalance(i), 0);
    const paidTotal = allInvoices.filter((i) => i.status === 'paid').reduce((acc, i) => acc + toNumber(i.total), 0);
    const partialTotal = allInvoices.filter((i) => i.status === 'partially_paid').reduce((acc, i) => acc + toNumber(i.total), 0);
    return { receivableTotal, overdueTotal, paidTotal, partialTotal, progressPercent: 65 };
  }, [serverSummary, allInvoices]);

  const totalCount = serverFiltering ? serverPagination?.total ?? allInvoices.length : allInvoices.length;
  const totalPages = serverFiltering ? Math.max(1, serverPagination?.totalPages ?? 1) : Math.max(1, Math.ceil(allInvoices.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  if (view === 'form') {
    return (
      <>
        <CreateInvoiceForm
          key={editingInvoice ? editingInvoice.id : `new-${formDefaultType}`}
          contacts={contacts}
          initialInvoice={editingInvoice}
          defaultType={formDefaultType}
          onCancel={() => { setEditingInvoice(null); setView('list'); }}
          onSave={(newInv, oldInv) => {
            if (oldInv) {
              onInvoiceReplaced?.(oldInv, newInv);
            } else {
              onInvoiceCreated?.(newInv);
            }
            setEditingInvoice(null);
            setView('list');
            setToast(`Facture ${newInv.number} enregistrée.`);
          }}
        />
        <Toast message={toast} onClose={() => setToast('')} />
      </>
    );
  }

  return (
    <div className="w-full min-w-0 space-y-6">
      <Toast message={toast} onClose={() => setToast('')} />

      <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight text-[#1A1D26]">Liste des factures</h1>
          <p className="text-[12.5px] text-[#8C93A4] mt-0.5">Factures de vente (INV-) et d’achat (PUR-).</p>
        </div>
        <div className="flex items-center gap-2.5">
          {can('invoices.export') && (
            <button
              type="button"
              onClick={handleExport}
              disabled={exporting}
              title="Exporter toutes les factures correspondant aux filtres actuels"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-[#E6E8EE] text-[#1A1D26] text-[13px] font-medium hover:bg-[#F5F5F7] disabled:opacity-60 disabled:cursor-wait"
            >
              {exporting ? <Loader2 className="w-4 h-4 animate-spin text-[#4B5563]" /> : <Download className="w-4 h-4 text-[#4B5563]" />}
              <span>{exporting ? 'Export…' : 'Exporter CSV'}</span>
            </button>
          )}
          {!readOnly && (
            <button
                type="button"
                onClick={() => { setEditingInvoice(null); setFormDefaultType('sales'); setView('form'); }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#7B6EF6] to-[#9889FB] text-white text-[13px] font-medium"
              >
                <Plus className="w-4 h-4" />
                <span>Nouvelle facture</span>
            </button>
          )}
        </div>
      </div>

      {exportError && (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-[#E57373] bg-[#E57373]/10 px-4 py-3 text-[13px] text-[#B91C1C]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="flex-1">{exportError}</span>
          <button type="button" onClick={() => setExportError('')} aria-label="Fermer" className="p-0.5 rounded-md hover:bg-black/5">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-12">
        <div className="min-w-0 rounded-2xl bg-gradient-to-br from-[#7B6EF6] to-[#9C8DFC] p-5 text-white xl:col-span-4">
          <p className="text-[12.5px] text-white/85">Total à recevoir</p>
          <p className="mt-2 text-[26px] font-bold tabular-nums">{formatDZD(kpis.receivableTotal)}</p>
          <p className="mt-1 text-[12px] text-white/80 tabular-nums">Dont en retard : {formatDZD(kpis.overdueTotal)}</p>
        </div>
        <div className="min-w-0 rounded-2xl border border-[#ECEEF2] bg-white p-5 xl:col-span-3">
          <p className="text-[12.5px] text-[#4B5563]">Payées ce mois</p>
          <p className="mt-2 text-[24px] font-bold tabular-nums">{formatDZD(kpis.paidTotal)}</p>
          <MiniBarChart bars={[35, 65, 40, 80, 55, 100, 68, 38]} colorClass="bg-[#8275F5]" />
        </div>
        <div className="min-w-0 rounded-2xl border border-[#ECEEF2] bg-white p-5 xl:col-span-3">
          <p className="text-[12.5px] text-[#4B5563]">Partiellement payées</p>
          <p className="mt-2 text-[24px] font-bold tabular-nums">{formatDZD(kpis.partialTotal)}</p>
          <MiniBarChart bars={[38, 52, 74, 66, 86, 72, 95, 78]} colorClass="bg-[#23B5C6]" />
        </div>
        <div className="min-w-0 rounded-2xl border border-[#ECEEF2] bg-white p-5 xl:col-span-2">
          <p className="text-[12.5px] text-[#4B5563]">En retard</p>
          <p className="mt-2 text-[22px] font-bold tabular-nums">{formatDZD(kpis.overdueTotal)}</p>
          <MiniBarChart bars={[72, 42, 95, 58, 28, 78, 36, 88]} colorClass="bg-[#F07A57]" />
        </div>
      </div>

      <div className="w-full max-w-full min-w-0 space-y-3 rounded-2xl border border-[#ECEEF2] bg-white p-4">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center bg-[#EFF1F5] p-1 rounded-xl">
            {Object.entries(DIRECTION_LABELS).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => updateFilter({ direction: id })}
                className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-medium ${
                  directionFilter === id ? 'bg-white text-[#1A1D26] shadow-xs' : 'text-[#6B7280]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2.5">
            <div className="relative w-full min-w-0 sm:w-auto">
              <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => { setSearchInput(e.target.value); updateFilter({ q: e.target.value }); }}
                placeholder="N°, réf. fournisseur, contact…"
                className="w-full min-w-0 max-w-full rounded-xl border border-[#E6E8EE] bg-white py-2 pl-9 pr-3 text-[13px]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => updateFilter({ status: e.target.value })}
              className="bg-white border border-[#E6E8EE] rounded-xl px-3 py-2 text-[13px] font-medium"
            >
              <option value="all">Statut : Tous</option>
              {Object.keys(INVOICE_STATUS_LABELS).map((k) => (
                <option key={k} value={k}>{INVOICE_STATUS_LABELS[k]}</option>
              ))}
            </select>
            <select
              value={periodFilter}
              onChange={(e) => updateFilter({ period: e.target.value })}
              className="bg-white border border-[#E6E8EE] rounded-xl px-3 py-2 text-[13px] font-medium"
            >
              {Object.entries(PERIOD_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2.5 border-t border-[#F2F3F7] pt-3 text-[12.5px]">
          <Calendar className="w-3.5 h-3.5 text-[#7B6EF6]" />
          <select value={dateField} onChange={(e) => updateFilter({ dateField: e.target.value })} className="max-w-full rounded-xl border border-[#E6E8EE] bg-[#FAFAFC] px-2.5 py-1.5">
            <option value="issueDate">Date d&apos;émission</option>
            <option value="dueDate">Date d&apos;échéance</option>
          </select>
          <input type="date" value={dateFrom} onChange={(e) => updateFilter({ dateFrom: e.target.value })} className="max-w-full rounded-xl border border-[#E6E8EE] px-2.5 py-1.5" />
          <input type="date" value={dateTo} onChange={(e) => updateFilter({ dateTo: e.target.value })} className="max-w-full rounded-xl border border-[#E6E8EE] px-2.5 py-1.5" />
          {(directionFilter !== 'all' || statusFilter !== 'all' || dateFrom || dateTo || searchInput) && (
            <button type="button" onClick={handleResetFilters} className="inline-flex items-center gap-1 text-[#6B5CE7] font-medium ml-auto">
              <RotateCcw className="w-3.5 h-3.5" /> Réinitialiser
            </button>
          )}
        </div>
      </div>

      <div className="w-full max-w-full min-w-0 overflow-hidden rounded-2xl border border-[#ECEEF2] bg-white">
        <div className="w-full max-w-full min-w-0 overflow-x-auto">
          <table className="w-full min-w-[940px] text-left border-collapse">
            <thead>
              <tr className="bg-[#FAFAFC] border-b border-[#F0F1F5] text-[12px] font-medium text-[#7A8194]">
                <th className="py-3.5 px-5">N° facture</th>
                <th className="py-3.5 px-4">Contact</th>
                <th className="py-3.5 px-4 hidden xl:table-cell">Émission</th>
                <th className="py-3.5 px-4 hidden md:table-cell">Échéance</th>
                <th className="py-3.5 px-4 text-right">Total</th>
                <th className="py-3.5 px-4 text-right">Solde</th>
                <th className="py-3.5 px-5">Statut</th>
                <th className="py-3.5 px-5 text-right"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className={`divide-y divide-[#F2F3F7] text-[13px] ${isFetching ? 'opacity-60' : ''}`}>
              {allInvoices.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 px-5 text-center text-[#8C93A4]">
                    <Filter className="w-5 h-5 mx-auto mb-2 opacity-60" />
                    Aucune facture ne correspond à vos filtres.
                  </td>
                </tr>
              ) : (
                allInvoices.map((invoice) => {
                  const dir = getInvoiceDirection(invoice);
                  const balance = getInvoiceBalance(invoice);
                  const isOverduePurchase = dir === 'achat' && invoice.status === 'overdue';

                  return (
                    <Fragment key={invoice.id}>
                    <tr className={isOverduePurchase ? 'bg-[#FEF2F2]/50' : ''}>
                      <td className="py-4 px-5 whitespace-nowrap">
                        <p className="font-semibold text-[#1A1D26]">{invoice.number}</p>
                        <p className="text-[11px] text-[#8C93A4]">
                          {dir === 'achat' ? 'Achat' : 'Vente'}
                          {invoice.supplierReference ? ` · Réf: ${invoice.supplierReference}` : ''}
                        </p>
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-3">
                          <AvatarInitial name={invoice.contactName} />
                          <div>
                            <p className="font-semibold text-[#1A1D26]">{invoice.contactName}</p>
                            <p className="text-[11.5px] text-[#8C93A4]">{invoice.contactEmail}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-4 text-[#374151] tabular-nums hidden xl:table-cell">{formatDateFR(invoice.createdAt)}</td>
                      <td className="py-4 px-4 text-[#374151] tabular-nums hidden md:table-cell">{formatDateFR(invoice.dueDate)}</td>
                      <td className="py-4 px-4 text-right font-medium tabular-nums">{formatDZD(invoice.total)}</td>
                      <td className="py-4 px-4 text-right tabular-nums">
                        <span className={invoice.status === 'overdue' ? 'text-[#DC2626] font-semibold' : balance === 0 ? 'text-[#15803D] font-semibold' : 'font-semibold'}>
                          {invoice.status === 'void' ? '—' : formatDZD(balance)}
                        </span>
                      </td>
                      <td className="py-4 px-5">
                        <div className="flex items-center gap-1.5">
                          {isArchived(invoice) ? <ArchivedBadge /> : <InvoiceStatusBadge status={invoice.status} />}
                          {!isArchived(invoice) && isOverduePurchase && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-[#FEE2E2] text-[#B91C1C]">
                              Échéance dépassée
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-4 px-5 text-right">
                        <div className="inline-flex items-center gap-2 text-[#8C93A4]">
                          <button type="button" title="Afficher les produits" aria-label={`Afficher les produits de ${invoice.number}`} aria-expanded={expandedInvoiceIds.has(invoice.id)} onClick={() => setExpandedInvoiceIds((current) => { const next = new Set(current); next.has(invoice.id) ? next.delete(invoice.id) : next.add(invoice.id); return next; })} className="p-1.5 rounded-lg hover:bg-[#F3F4F8]"><ChevronDown className={`w-4 h-4 transition-transform ${expandedInvoiceIds.has(invoice.id) ? 'rotate-180' : ''}`} /></button>
                          <button type="button" title="Voir la facture" aria-label={`Voir la facture ${invoice.number}`} onClick={() => navigate(`/invoices/${invoice.id}`)} className="p-1.5 rounded-lg hover:bg-[#F3F4F8]">
                            <Eye className="w-4 h-4" />
                          </button>
                          {getInvoiceDirection(invoice) === 'vente' && invoice.status !== 'void' && (
                            <button type="button" title="Télécharger le PDF" aria-label={`Télécharger le PDF de ${invoice.number}`} onClick={() => handlePdfDownload(invoice)} className="p-1.5 rounded-lg hover:bg-[#F3F4F8]">
                              <Download className="w-4 h-4" />
                            </button>
                          )}
                          {!readOnly && can('invoices.update') && (
                            <button
                              type="button"
                              title={isArchived(invoice) ? 'Restaurer la facture' : 'Archiver la facture'}
                              aria-label={`${isArchived(invoice) ? 'Restaurer' : 'Archiver'} la facture ${invoice.number}`}
                              onClick={() => setArchiveTarget({ invoice, archived: !isArchived(invoice) })}
                              className="p-1.5 rounded-lg hover:bg-[#F3F4F8]"
                            >
                              {isArchived(invoice) ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {expandedInvoiceIds.has(invoice.id) && <tr><td colSpan={8} className="bg-[#FAFAFC] px-8 py-3"><div className="space-y-2">{(invoice.items || []).length ? invoice.items.map((item) => <div key={item.id || `${invoice.id}-${item.description}`} className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto_auto] gap-5 text-[12px] text-[#4B5563]"><span>{item.description}</span><span>Qté {item.quantity}</span><span>{formatDZD(item.unitPrice)}</span><span>TVA {item.taxRate}%</span><span className="font-medium">{formatDZD(item.lineTotal)} HT</span></div>) : <p className="text-[12px] text-[#8C93A4]">Aucun produit sur cette facture.</p>}</div></td></tr>}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3.5 bg-[#FAFAFC] border-t border-[#F0F1F5] flex items-center justify-between text-[12px] text-[#8C93A4]">
          <span>{totalPages > 1 ? `Page ${safePage} sur ${totalPages} · ${totalCount} facture(s)` : `${totalCount} facture(s)`}</span>
          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button type="button" title="Page précédente" aria-label="Page précédente" disabled={safePage <= 1} onClick={() => updateFilter({ page: safePage - 1 })} className="w-7 h-7 rounded-lg bg-white border border-[#E6E8EE] flex items-center justify-center disabled:opacity-40">
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button type="button" title="Page suivante" aria-label="Page suivante" disabled={safePage >= totalPages} onClick={() => updateFilter({ page: safePage + 1 })} className="w-7 h-7 rounded-lg bg-white border border-[#E6E8EE] flex items-center justify-center disabled:opacity-40">
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {previewInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/35">
          <div className={`bg-white rounded-2xl border border-[#ECEEF2] shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto ${HIDE_SCROLLBAR}`}>
            <div className="flex items-start justify-between mb-4">
              <div>
                <p className="text-[12px] text-[#8C93A4]">
                  {getInvoiceDirection(previewInvoice) === 'achat' ? "Facture d'achat" : 'Facture de vente'}
                </p>
                <h2 className="text-[18px] font-bold text-[#1A1D26]">{previewInvoice.number}</h2>
              </div>
              <button type="button" title="Fermer" aria-label="Fermer la fenêtre de facture" onClick={() => setPreviewInvoice(null)} className="p-1 rounded-lg text-gray-400 hover:bg-gray-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <dl className="space-y-2.5 text-[13px] border-t border-[#F0F1F5] pt-4">
              {previewInvoice.supplierReference && (
                <div className="flex justify-between">
                  <dt className="text-[#8C93A4]">Réf. fournisseur</dt>
                  <dd className="font-medium">{previewInvoice.supplierReference}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-[#8C93A4]">Contact</dt>
                <dd className="font-semibold">{previewInvoice.contactName}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8C93A4]">Échéance</dt>
                <dd>{formatDateFR(previewInvoice.dueDate)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8C93A4]">Total TTC</dt>
                <dd className="font-bold">{formatDZD(previewInvoice.total)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8C93A4]">Solde restant</dt>
                <dd className="font-bold text-[#6B5CE7]">{formatDZD(getInvoiceBalance(previewInvoice))}</dd>
              </div>
            </dl>
            {getInvoiceDirection(previewInvoice) === 'achat' && (
              <p className="mt-4 text-[11.5px] text-[#6B7280] bg-[#F9FAFB] rounded-lg px-3 py-2">
                Les rappels de paiement sont désactivés pour les factures d&apos;achat.
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              {previewInvoice.status === 'draft' && !isArchived(previewInvoice) && !readOnly && can('invoices.update') && (
                <button
                  type="button"
                  onClick={() => { setEditingInvoice(previewInvoice); setPreviewInvoice(null); setView('form'); }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DDD8FD] text-[#6B5CE7] text-[13px] font-medium"
                >
                  <Pencil className="w-4 h-4" /> Modifier
                </button>
              )}
              {previewInvoice.status === 'draft' && !isArchived(previewInvoice) && getInvoiceDirection(previewInvoice) === 'vente' && (
                <button type="button" onClick={() => handlePdfDownload(previewInvoice)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E6E8EE] text-[13px] font-medium">
                  <Download className="w-4 h-4" /> Télécharger PDF
                </button>
              )}
              <button type="button" onClick={() => setPreviewInvoice(null)} className="px-4 py-2 rounded-xl border border-[#E6E8EE] text-[13px] font-medium">
                Fermer
              </button>
              {previewInvoice.status === 'draft' && !isArchived(previewInvoice) && getInvoiceDirection(previewInvoice) === 'vente' && !readOnly && can('invoices.send') && (
                <button type="button" onClick={() => setSendTarget(previewInvoice)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#7B6EF6] text-white text-[13px] font-medium">
                  <Send className="w-4 h-4" /> Envoyer
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {sendTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/35 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#ECEEF2] bg-white p-6 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="send-invoice-title">
            <h2 id="send-invoice-title" className="text-[18px] font-bold text-[#1A1D26]">Envoyer la facture ?</h2>
            <p className="mt-2 text-[13px] text-[#6B7280]">La facture {sendTarget.number} sera envoyée au client par e-mail.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={actionBusy} onClick={() => setSendTarget(null)} className="rounded-xl border border-[#E6E8EE] px-4 py-2 text-[13px] font-medium">Annuler</button>
              <button type="button" disabled={actionBusy} onClick={confirmSend} className="rounded-xl bg-[#7B6EF6] px-4 py-2 text-[13px] font-medium text-white disabled:opacity-50">{actionBusy ? 'Envoi…' : 'Confirmer l’envoi'}</button>
            </div>
          </div>
        </div>
      )}
      {archiveTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/35 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#ECEEF2] bg-white p-6 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="archive-invoice-title">
            <h2 id="archive-invoice-title" className="text-[18px] font-bold text-[#1A1D26]">{archiveTarget.archived ? 'Archiver la facture ?' : 'Restaurer la facture ?'}</h2>
            <p className="mt-2 text-[13px] text-[#6B7280]">{archiveTarget.invoice.number} {archiveTarget.archived ? 'sera masquée dans son statut courant.' : 'retrouvera l’affichage de son statut courant.'}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={actionBusy} onClick={() => setArchiveTarget(null)} className="rounded-xl border border-[#E6E8EE] px-4 py-2 text-[13px] font-medium">Annuler</button>
              <button type="button" disabled={actionBusy} onClick={confirmArchive} className="rounded-xl bg-[#7B6EF6] px-4 py-2 text-[13px] font-medium text-white disabled:opacity-50">{actionBusy ? 'Enregistrement…' : archiveTarget.archived ? 'Archiver' : 'Restaurer'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
