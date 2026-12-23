import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Loader2, X } from 'lucide-react';
import { formatDateTimeFR } from '../utils/formatters';

export default function InvoiceVoidModal({
  mode = 'request',
  invoice,
  requesterName,
  requestedAt,
  reason,
  onClose,
  onSubmit,
  loading = false,
  error = '',
}) {
  const [voidReason, setVoidReason] = useState(reason || '');
  const [rejectionReason, setRejectionReason] = useState('');
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    const onKey = (event) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = (event) => {
    event?.preventDefault();
    setValidationError('');

    if (mode === 'review') {
      onSubmit?.({ approved: true });
      return;
    }

    if (voidReason.trim().length < 5) {
      setValidationError('Le motif d’annulation doit contenir au moins 5 caractères.');
      return;
    }
    onSubmit?.({ reason: voidReason.trim() });
  };

  const reject = () => {
    setValidationError('');
    onSubmit?.({ approved: false, rejectionReason: rejectionReason.trim() });
  };

  const title =
    mode === 'direct_void'
      ? 'Annuler définitivement la facture'
      : mode === 'review'
        ? 'Examiner la demande d’annulation'
        : 'Demander l’annulation';

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
      <div className="max-h-[calc(100dvh-32px)] w-full max-w-lg overflow-y-auto rounded-[12px] border border-[#E5E7EB] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
          <div>
            <p className="text-[12px] text-[#6B7280]">Facture {invoice?.number || ''}</p>
            <h2 className="mt-0.5 text-[18px] font-semibold text-[#171717]">{title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-[8px] border border-[#E5E7EB] p-2.5 text-[#6B7280] hover:bg-[#F5F5F7]">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4 px-6 py-5">
          {mode === 'review' ? (
            <div className="space-y-4">
              <dl className="space-y-2 rounded-[8px] border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-3 text-[13px]">
                <div className="flex justify-between gap-4">
                  <dt className="text-[#6B7280]">Demandée par</dt>
                  <dd className="text-right font-medium text-[#171717]">{requesterName || 'Utilisateur'}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[#6B7280]">Date de la demande</dt>
                  <dd className="text-right text-[#171717]">{formatDateTimeFR(requestedAt)}</dd>
                </div>
                <div>
                  <dt className="text-[#6B7280]">Motif</dt>
                  <dd className="mt-1 whitespace-pre-wrap text-[#171717]">{reason || '—'}</dd>
                </div>
              </dl>

              <div>
                <label htmlFor="void-rejection" className="mb-1 block text-[13px] font-medium text-[#171717]">
                  Commentaire de rejet (facultatif)
                </label>
                <textarea
                  id="void-rejection"
                  rows={3}
                  value={rejectionReason}
                  onChange={(event) => setRejectionReason(event.target.value)}
                  className="w-full rounded-[8px] border border-[#E5E7EB] px-3 py-2 text-[14px] focus:outline-none focus:ring-2 focus:ring-[#897DF9]"
                  placeholder="Expliquez pourquoi la demande est rejetée"
                />
              </div>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="void-reason" className="mb-1 block text-[13px] font-medium text-[#171717]">
                  Motif d&apos;annulation
                </label>
                <textarea
                  id="void-reason"
                  rows={4}
                  value={voidReason}
                  onChange={(event) => setVoidReason(event.target.value)}
                  className="w-full rounded-[8px] border border-[#E5E7EB] px-3 py-2 text-[14px] focus:outline-none focus:ring-2 focus:ring-[#897DF9]"
                  placeholder="Expliquez la raison de l’annulation"
                />
              </div>

              {mode === 'request' ? (
                <div className="flex items-start gap-2 rounded-[8px] border border-[#F5CBA7] bg-[#FFF7ED] px-3 py-3 text-[13px] text-[#9A5B13]">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  <p>La demande devra être approuvée par un administrateur avant que la facture devienne annulée.</p>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-[8px] border border-[#E57373] bg-[#FDECEC] px-3 py-3 text-[13px] text-[#DC2626]">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  <p>Cette action est définitive. La facture annulée ne pourra plus être modifiée ni payée.</p>
                </div>
              )}
            </>
          )}

          {(validationError || error) && (
            <p className="rounded-[8px] border border-[#E57373] bg-[#FDECEC] px-3 py-2 text-[13px] text-[#DC2626]" role="alert">
              {validationError || error}
            </p>
          )}
        </form>

        <div className="flex flex-col-reverse justify-end gap-2 border-t border-[#E5E7EB] px-4 py-4 sm:flex-row sm:px-6">
          <button type="button" onClick={onClose} className="rounded-[8px] border border-[#E5E7EB] px-4 py-2.5 text-[14px] font-medium text-[#374151] hover:bg-[#F5F5F7]">
            Annuler
          </button>
          {mode === 'review' ? (
            <>
              <button type="button" onClick={reject} disabled={loading} className="rounded-[8px] border border-[#E5E7EB] px-4 py-2.5 text-[14px] font-medium text-[#374151] hover:bg-[#F5F5F7] disabled:opacity-50">
                Rejeter la demande
              </button>
              <button type="button" onClick={submit} disabled={loading} className="inline-flex items-center gap-2 rounded-[8px] bg-[#DC2626] px-4 py-2.5 text-[14px] font-medium text-white hover:bg-[#B91C1C] disabled:opacity-50">
                {loading ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                Approuver l&apos;annulation
              </button>
            </>
          ) : (
            <button type="button" onClick={submit} disabled={loading} className="inline-flex items-center gap-2 rounded-[8px] bg-[#DC2626] px-4 py-2.5 text-[14px] font-medium text-white hover:bg-[#B91C1C] disabled:opacity-50">
              {loading ? <Loader2 size={16} className="animate-spin" /> : <AlertTriangle size={16} />}
              {mode === 'direct_void' ? 'Annuler la facture' : 'Envoyer la demande'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
