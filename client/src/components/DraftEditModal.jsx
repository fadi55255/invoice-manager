import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Trash2, Save, Loader2, X } from 'lucide-react';
import { fetchInvoiceEditor } from '../api/draftPdf';
import { updateDraftInvoice } from '../api/invoicesApi';

// Self-contained "edit draft" form shown in a modal. Talks only to Member 5's own endpoints.
const PURCHASE_DIRECTIONS = ['purchase', 'payable', 'achat', 'supplier'];
const nf = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n) => `${nf.format(n || 0)} DA`;
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const INPUT = 'h-10 w-full rounded-[8px] border border-[#E5E7EB] bg-white px-3 text-[14px] text-[#171717] focus:outline-none focus:ring-2 focus:ring-[#897DF9] disabled:bg-[#F5F5F7]';
const LABEL = 'mb-1 block text-[13px] font-medium text-[#171717]';

export default function DraftEditModal({ invoiceId, onClose, onSaved }) {
  const keyRef = useRef(0);
  const [invoice, setInvoice] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [details, setDetails] = useState({});
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let alive = true;
    fetchInvoiceEditor(invoiceId)
      .then(({ invoice: inv, contacts: list }) => {
        if (!alive) return;
        if (!inv || !Array.isArray(inv.items) || !Array.isArray(list)) throw new Error('Impossible de charger toutes les lignes de la facture. Réessayez avant d’enregistrer.');
        setInvoice(inv);
        setContacts(list);
        setForm({
          contactId: inv.contactId, issueDate: inv.issueDate, dueDate: inv.dueDate, notes: inv.notes || '',
          items: inv.items.map((it) => ({ key: keyRef.current++, description: it.description, quantity: it.quantity, unitPrice: it.unitPrice, taxRate: it.taxRate })),
        });
      })
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [invoiceId]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const options = useMemo(() => {
    if (!invoice) return [];
    const isPurchase = PURCHASE_DIRECTIONS.includes(String(invoice.direction).toLowerCase());
    const wanted = isPurchase ? ['supplier', 'fournisseur'] : ['customer', 'client'];
    return contacts.filter((c) => c.id === invoice.contactId || wanted.includes(String(c.type).toLowerCase()));
  }, [contacts, invoice]);

  const totals = useMemo(() => {
    let subtotal = 0, tax = 0;
    for (const it of form?.items || []) {
      const line = round2(Number(it.quantity || 0) * Number(it.unitPrice || 0));
      subtotal += line;
      tax += round2((line * Number(it.taxRate || 0)) / 100);
    }
    return { subtotal: round2(subtotal), tax: round2(tax), total: round2(subtotal + tax) };
  }, [form]);

  const setField = (name, value) => setForm((f) => ({ ...f, [name]: value }));
  const setItem = (key, name, value) => setForm((f) => ({ ...f, items: f.items.map((it) => (it.key === key ? { ...it, [name]: value } : it)) }));
  const addItem = () => setForm((f) => ({ ...f, items: [...f.items, { key: keyRef.current++, description: '', quantity: 1, unitPrice: 0, taxRate: 19 }] }));
  const removeItem = (key) => setForm((f) => ({ ...f, items: f.items.filter((it) => it.key !== key) }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true); setError(''); setDetails({}); setSuccess('');
    try {
      await updateDraftInvoice(invoiceId, {
        contactId: form.contactId, issueDate: form.issueDate, dueDate: form.dueDate, notes: form.notes,
        items: form.items.map(({ description, quantity, unitPrice, taxRate }) => ({ description, quantity, unitPrice, taxRate })),
      });
      setSuccess('Brouillon enregistré.');
      setTimeout(() => onSaved?.(), 600);
    } catch (err) {
      setError(err.message);
      setDetails(err.details || {});
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
      <div className="flex max-h-[92vh] w-full max-w-4xl min-w-0 flex-col rounded-[12px] border border-[#E5E7EB] bg-white">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
          <h2 className="text-[18px] font-semibold text-[#171717]">Modifier le brouillon {invoice?.number}</h2>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-[8px] border border-[#E5E7EB] p-2.5 text-[#6B7280] hover:bg-[#F5F5F7]"><X size={16} /></button>
        </div>

        <div className="min-w-0 overflow-y-auto p-6">
          {loading && <div className="flex items-center gap-2 text-[14px] text-[#6B7280]"><Loader2 size={16} className="animate-spin" /> Chargement…</div>}
          {!loading && !form && <p className="text-[14px] text-[#E57373]">{error || 'Facture introuvable.'}</p>}

          {form && invoice.status !== 'draft' && (
            <p className="rounded-[8px] bg-[#EDECFC] px-4 py-3 text-[13px] text-[#6B5CE7]">Cette facture n’est plus un brouillon : elle ne peut plus être modifiée.</p>
          )}

          {form && invoice.status === 'draft' && (
            <form id="draft-edit-form" onSubmit={save} className="min-w-0 space-y-6">
              <div className="grid min-w-0 gap-4 sm:grid-cols-3">
                <div>
                  <label className={LABEL} htmlFor="de-contact">Contact</label>
                  <select id="de-contact" className={INPUT} value={form.contactId} onChange={(e) => setField('contactId', e.target.value)}>
                    {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL} htmlFor="de-issue">Date d’émission</label>
                  <input id="de-issue" type="date" className={INPUT} value={form.issueDate} onChange={(e) => setField('issueDate', e.target.value)} required />
                </div>
                <div>
                  <label className={LABEL} htmlFor="de-due">Échéance</label>
                  <input id="de-due" type="date" className={INPUT} value={form.dueDate} onChange={(e) => setField('dueDate', e.target.value)} required />
                </div>
              </div>
              <div>
                <label className={LABEL} htmlFor="de-notes">Notes</label>
                <textarea id="de-notes" rows={2} className={`${INPUT} h-auto py-2`} value={form.notes} onChange={(e) => setField('notes', e.target.value)} />
              </div>

              <div>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-[16px] font-semibold text-[#171717]">Lignes</h3>
                  <button type="button" onClick={addItem} className="inline-flex items-center gap-2 rounded-[8px] border border-[#E5E7EB] bg-white px-4 py-2.5 text-[14px] font-medium text-[#171717] hover:bg-[#F5F5F7]">
                    <Plus size={16} /> Ajouter une ligne
                  </button>
                </div>
                <div className="w-full max-w-full min-w-0 overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left">
                    <thead>
                      <tr className="bg-[#F5F5F7] text-[12px] font-medium text-[#6B7280]">
                        <th className="rounded-l-[8px] px-3 py-2.5">Description</th>
                        <th className="w-24 px-3 py-2.5">Qté</th>
                        <th className="w-36 px-3 py-2.5">Prix unitaire</th>
                        <th className="w-24 px-3 py-2.5">TVA %</th>
                        <th className="w-36 px-3 py-2.5 text-right">Total HT</th>
                        <th className="w-12 rounded-r-[8px] px-3 py-2.5" />
                      </tr>
                    </thead>
                    <tbody>
                      {form.items.map((it) => (
                        <tr key={it.key} className="border-b border-[#E5E7EB] align-top">
                          <td className="px-3 py-2"><input className={INPUT} value={it.description} onChange={(e) => setItem(it.key, 'description', e.target.value)} aria-label="Description" /></td>
                          <td className="px-3 py-2"><input className={INPUT} type="number" min="0" step="0.01" value={it.quantity} onChange={(e) => setItem(it.key, 'quantity', e.target.value)} aria-label="Quantité" /></td>
                          <td className="px-3 py-2"><input className={INPUT} type="number" min="0" step="0.01" value={it.unitPrice} onChange={(e) => setItem(it.key, 'unitPrice', e.target.value)} aria-label="Prix unitaire" /></td>
                          <td className="px-3 py-2"><input className={INPUT} type="number" min="0" max="100" step="0.01" value={it.taxRate} onChange={(e) => setItem(it.key, 'taxRate', e.target.value)} aria-label="TVA" /></td>
                          <td className="px-3 py-4 text-right text-[14px] text-[#171717]">{money(round2(Number(it.quantity || 0) * Number(it.unitPrice || 0)))}</td>
                          <td className="px-3 py-2">
                            {form.items.length > 1 && (
                              <button type="button" onClick={() => removeItem(it.key)} aria-label="Supprimer la ligne" className="mt-1 rounded-[8px] p-2 text-[#6B7280] hover:bg-[#F5F5F7] hover:text-[#E57373]"><Trash2 size={16} /></button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <dl className="ml-auto mt-5 w-full max-w-xs space-y-1.5 text-[14px]">
                  <div className="flex justify-between text-[#6B7280]"><dt>Sous-total HT</dt><dd>{money(totals.subtotal)}</dd></div>
                  <div className="flex justify-between text-[#6B7280]"><dt>TVA</dt><dd>{money(totals.tax)}</dd></div>
                  <div className="flex justify-between text-[16px] font-semibold text-[#171717]"><dt>Total TTC</dt><dd>{money(totals.total)}</dd></div>
                  <p className="pt-1 text-[12px] text-[#6B7280]">Aperçu : le total définitif est calculé par le serveur à l’enregistrement.</p>
                </dl>
              </div>

              {error && (
                <div className="rounded-[8px] border border-[#E57373] bg-[#FDECEC] px-4 py-3 text-[13px] text-[#DC2626]" role="alert">
                  <p>{error}</p>
                  {Object.entries(details).map(([field, msg]) => <p key={field}>• {msg}</p>)}
                </div>
              )}
              {success && <p className="rounded-[8px] bg-[#E3F8EC] px-4 py-3 text-[13px] text-[#15803D]" role="status">{success}</p>}
            </form>
          )}
        </div>

        {form && invoice.status === 'draft' && (
          <div className="flex justify-end gap-2 border-t border-[#E5E7EB] px-6 py-4">
            <button type="button" onClick={onClose} className="rounded-[8px] border border-[#E5E7EB] bg-white px-4 py-2.5 text-[14px] font-medium text-[#171717] hover:bg-[#F5F5F7]">Annuler</button>
            <button type="submit" form="draft-edit-form" disabled={saving || loading || !form}
              className="inline-flex items-center gap-2 rounded-[8px] bg-[#897DF9] px-4 py-2.5 text-[14px] font-medium text-white hover:bg-[#7769E8] focus:outline-none focus:ring-2 focus:ring-[#897DF9] disabled:opacity-50">
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Enregistrer
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
