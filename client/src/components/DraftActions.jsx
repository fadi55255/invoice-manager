import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, Trash2, Loader2 } from 'lucide-react';
import { deleteDraft } from '../api/draftPdf';

// Modifier / Supprimer: only for draft invoices, only for admin & accountant.
export default function DraftActions({ invoice, role, onEdit, onDeleted }) {
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const allowed = ['admin', 'accountant'].includes(String(role).toLowerCase());
  if (!invoice || invoice.status !== 'draft' || !allowed) return null;

  const handleDelete = async () => {
    setLoading(true);
    setError('');
    try {
      await deleteDraft(invoice.id);
      setConfirming(false);
      onDeleted?.(invoice.id);
    } catch (e) {
      setError(e.message || 'Impossible de supprimer ce brouillon.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {onEdit && (
          <button type="button" onClick={() => onEdit(invoice)}
            className="inline-flex items-center gap-2 rounded-[8px] border border-[#E5E7EB] bg-white px-4 py-2.5 text-[14px] font-medium text-[#171717] hover:bg-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#897DF9]">
            <Pencil size={16} /> Modifier le brouillon
          </button>
        )}
        <button type="button" onClick={() => setConfirming(true)}
          className="inline-flex items-center gap-2 rounded-[8px] bg-[#E57373] px-4 py-2.5 text-[14px] font-medium text-white hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[#E57373]">
          <Trash2 size={16} /> Supprimer
        </button>
      </div>

      {confirming && createPortal(
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-[12px] border border-[#E5E7EB] bg-white p-6 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
            <h2 className="text-[18px] font-semibold text-[#171717]">Supprimer ce brouillon ?</h2>
            <p className="mt-2 text-[14px] text-[#6B7280]">
              La facture {invoice.number} sera définitivement supprimée. Cette action est irréversible.
            </p>
            {error && <p className="mt-3 text-[12px] text-[#E57373]">{error}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setConfirming(false)} disabled={loading}
                className="rounded-[8px] border border-[#E5E7EB] bg-white px-4 py-2.5 text-[14px] font-medium text-[#171717] hover:bg-[#F5F5F7] disabled:opacity-50">
                Annuler
              </button>
              <button type="button" onClick={handleDelete} disabled={loading}
                className="inline-flex items-center gap-2 rounded-[8px] bg-[#E57373] px-4 py-2.5 text-[14px] font-medium text-white hover:opacity-90 disabled:opacity-50">
                {loading && <Loader2 size={16} className="animate-spin" />} Supprimer
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}