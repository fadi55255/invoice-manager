import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  Download,
  Edit3,
  Plus,
  Send,
  Trash2,
  X,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Paperclip,
  FileDown,
} from 'lucide-react';
import {
  approveInvoiceVoid,
  describeApiError,
  downloadInvoicePdf,
  getInvoiceById,
  rejectInvoiceVoid,
  requestInvoiceVoid,
  resendInvoice,
  sendInvoice,
} from '../api/invoicesApi';
import {
  deleteInvoiceAttachment,
  downloadInvoiceAttachment,
  listInvoiceAttachments,
  uploadInvoiceAttachment,
} from '../api/attachmentsApi';
import {
  fetchInvoiceReminders,
  sendManualInvoiceReminder,
} from '../api/remindersApi';
import { recordPayment } from '../api/paymentsApi';
import { useAuth } from '../context/AuthContext';
import { InvoiceStatusBadge, VoidStatusBadge } from '../components/Badges';
import InvoiceVoidModal from '../components/InvoiceVoidModal';
import DraftEditModal from '../components/DraftEditModal';
import { formatDateFR, formatDateTimeFR, formatDZD } from '../utils/formatters';

const METHODS = {
  cash: 'Espèces',
  bank_transfer: 'Virement',
  card: 'Carte',
  cheque: 'Chèque',
};

const ACTIVITY_LABELS = {
  created: 'Facture créée',
  sent: 'Facture envoyée',
  resent: 'Facture renvoyée par e-mail',
  reminder_sent: 'Rappel envoyé par e-mail',
  recorded: 'Paiement enregistré',
  payment_recorded: 'Paiement enregistré',
  marked_overdue: 'Facture marquée en retard',
  void_requested: 'Demande d’annulation',
  voided: 'Facture annulée',
  void_rejected: 'Demande d’annulation rejetée',
  draft_updated: 'Brouillon modifié',
  draft_deleted: 'Brouillon supprimé',
};

function todayISO() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function toNumber(value) {
  return Number.parseFloat(String(value ?? '').replace(',', '.')) || 0;
}

function formatFileSize(sizeBytes) {
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1).replace('.', ',')} Ko`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
}

function describeAttachmentError(error) {
  const messagesByCode = {
    NO_FILE_PROVIDED: 'Sélectionnez un fichier à ajouter.',
    FILE_TOO_LARGE: 'Le fichier ne peut pas dépasser 5 Mo.',
    UNSUPPORTED_FILE_TYPE: 'Type de fichier non accepté. Utilisez un PDF, PNG ou JPG/JPEG valide.',
    INVOICE_NOT_FOUND: 'Facture introuvable.',
    ATTACHMENT_NOT_FOUND: 'Pièce jointe introuvable.',
    INVALID_STORAGE_PATH: 'Le chemin du fichier est invalide.',
  };
  if (messagesByCode[error?.code]) return messagesByCode[error.code];

  const message = String(error?.message || '');
  if (/file too large|file size.{0,20}(limit|exceed)/i.test(message)) {
    return 'Le fichier ne peut pas dépasser 5 Mo.';
  }
  if (/unsupported file type|invalid file type|only (pdf|pdf,)/i.test(message)) {
    return 'Type de fichier non accepté. Utilisez un PDF, PNG ou JPG/JPEG valide.';
  }
  if (/no file provided|unexpected field/i.test(message)) {
    return 'Sélectionnez un fichier à ajouter.';
  }
  if (/attachment not found|file not found/i.test(message)) {
    return 'Pièce jointe introuvable.';
  }
  if (/invoice not found/i.test(message)) return 'Facture introuvable.';
  return describeApiError(error);
}

function DetailRow({ label, value }) {
  return (
    <div className="flex min-w-0 items-start justify-between gap-3 text-[13px] sm:gap-4">
      <dt className="shrink-0 text-[#6B7280]">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium text-[#171717]">{value || '—'}</dd>
    </div>
  );
}

function PaymentModal({ invoice, onClose, onSaved }) {
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    const parsedAmount = toNumber(amount);
    const balance = toNumber(invoice.balance);
    if (parsedAmount <= 0) {
      setError('Le montant doit être supérieur à 0.');
      return;
    }
    if (parsedAmount > balance) {
      setError(`Le montant ne peut pas dépasser le solde restant de ${formatDZD(balance)}.`);
      return;
    }
    setSaving(true);
    setError('');
    try {
      await recordPayment({
        invoice_id: invoice.id,
        amount: parsedAmount,
        payment_date: paymentDate,
        method,
        reference,
        notes,
      });
      onSaved();
    } catch (err) {
      setError(describeApiError(err));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
      <div className="max-h-[calc(100dvh-32px)] w-full max-w-md overflow-y-auto rounded-[12px] border border-[#E5E7EB] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-4">
          <h2 className="text-[17px] font-semibold text-[#171717]">Enregistrer un paiement</h2>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-[8px] p-2 text-[#6B7280] hover:bg-[#F5F5F7]">
            <X size={16} />
          </button>
        </div>
        <form onSubmit={submit} className="space-y-4 px-5 py-5">
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
            <div>
              <label className="mb-1 block text-[13px] font-medium">Montant (DA)</label>
              <input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-10 w-full rounded-[8px] border border-[#E5E7EB] px-3" required />
            </div>
            <div>
              <label className="mb-1 block text-[13px] font-medium">Date</label>
              <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="h-10 w-full rounded-[8px] border border-[#E5E7EB] px-3" required />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[13px] font-medium">Mode de paiement</label>
            <select value={method} onChange={(e) => setMethod(e.target.value)} className="h-10 w-full rounded-[8px] border border-[#E5E7EB] px-3">
              {Object.entries(METHODS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[13px] font-medium">Référence</label>
            <input value={reference} onChange={(e) => setReference(e.target.value)} className="h-10 w-full rounded-[8px] border border-[#E5E7EB] px-3" />
          </div>
          <div>
            <label className="mb-1 block text-[13px] font-medium">Notes</label>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-[8px] border border-[#E5E7EB] px-3 py-2" />
          </div>
          {error && <p className="rounded-[8px] border border-[#E57373] bg-[#FDECEC] px-3 py-2 text-[13px] text-[#DC2626]">{error}</p>}
          <div className="flex flex-col-reverse justify-end gap-2 border-t border-[#E5E7EB] pt-4 min-[420px]:flex-row">
            <button type="button" onClick={onClose} className="rounded-[8px] border border-[#E5E7EB] px-4 py-2 text-[13px]">Annuler</button>
            <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-[8px] bg-[#897DF9] px-4 py-2 text-[13px] font-medium text-white disabled:opacity-50">
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
              Enregistrer
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function InvoiceDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const [invoice, setInvoice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [voidModal, setVoidModal] = useState(null);
  const [voidLoading, setVoidLoading] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [draftOpen, setDraftOpen] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const [attachmentsLoading, setAttachmentsLoading] = useState(true);
  const [attachmentsError, setAttachmentsError] = useState('');
  const [attachmentsMessage, setAttachmentsMessage] = useState('');
  const [uploading, setUploading] = useState(false);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState(null);
  const [confirmDeleteAttachmentId, setConfirmDeleteAttachmentId] = useState(null);
  const [resendConfirm, setResendConfirm] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessage] = useState(null);
  const [sendConfirm, setSendConfirm] = useState(false);
  const [sendLoading, setSendLoading] = useState(false);
  const [lastReminderAt, setLastReminderAt] = useState(null);
  const [sendingReminder, setSendingReminder] = useState(false);
  const [reminderMessage, setReminderMessage] = useState(null);

  useEffect(() => {
    if (!attachmentsMessage) return undefined;
    const timeoutId = window.setTimeout(() => setAttachmentsMessage(''), 3500);
    return () => window.clearTimeout(timeoutId);
  }, [attachmentsMessage]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setInvoice(await getInvoiceById(id));
      setError('');
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  const loadAttachments = useCallback(async () => {
    setAttachmentsLoading(true);
    try {
      setAttachments(await listInvoiceAttachments(id));
      setAttachmentsError('');
    } catch (err) {
      setAttachmentsError(describeAttachmentError(err));
    } finally {
      setAttachmentsLoading(false);
    }
  }, [id]);

  const loadReminders = useCallback(async () => {
    try {
      const data = await fetchInvoiceReminders(id);
      setLastReminderAt(data?.lastReminderAt ?? null);
    } catch {
      setLastReminderAt(null);
    }
  }, [id]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      load();
      loadAttachments();
      loadReminders();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load, loadAttachments, loadReminders]);

  const subtotal = useMemo(
    () => (invoice?.items || []).reduce((sum, item) => sum + toNumber(item.lineTotal), 0),
    [invoice]
  );
  const taxTotal = useMemo(
    () => (invoice?.items || []).reduce((sum, item) => sum + toNumber(item.lineTax), 0),
    [invoice]
  );

  if (loading) {
    return <p className="text-[14px] text-[#6B7280]">Chargement de la facture…</p>;
  }
  if (!invoice) {
    return (
      <div className="rounded-[12px] border border-[#E57373] bg-white p-6 text-[14px] text-[#DC2626]">
        {error || 'Facture introuvable.'}
      </div>
    );
  }

  const status = invoice.status;
  const pending = invoice.voidStatus === 'pending';
  const isSale = String(invoice.direction).toLowerCase() === 'vente';
  const canRequestVoid =
    can('invoices.void_request') && !pending && !['draft', 'void', 'paid'].includes(status);
  const canDirectVoid =
    can('invoices.void') && !pending && !['draft', 'void', 'paid'].includes(status);
  const canSend = isSale && can('invoices.send') && status === 'draft' && !pending && !invoice.archived;
  const canEdit = can('invoices.update') && status === 'draft' && !pending && !invoice.archived;
  const canPay =
    can('payments.record') &&
    !pending &&
    !['draft', 'paid', 'void'].includes(status);
  const canDownloadPdf = isSale && status !== 'void';
  const canResend =
    isSale &&
    can('invoices.send') &&
    ['sent', 'partially_paid', 'paid', 'overdue'].includes(status);
  const canSendReminder =
    can('reminders.send') &&
    isSale &&
    ['sent', 'partially_paid', 'overdue'].includes(status) &&
    toNumber(invoice.balance) > 0;

  const handleSendReminder = async () => {
    setSendingReminder(true);
    setReminderMessage(null);
    try {
      const data = await sendManualInvoiceReminder(id);
      setLastReminderAt(data?.lastReminderAt ?? new Date().toISOString());
      setReminderMessage({ type: 'success', text: 'Rappel envoyé avec succès.' });
      await load();
    } catch (err) {
      setReminderMessage({ type: 'error', text: describeApiError(err) });
    } finally {
      setSendingReminder(false);
    }
  };

  const handleAttachmentUpload = async (file) => {
    setAttachmentsError('');
    setAttachmentsMessage('');
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setAttachmentsError('Le fichier ne peut pas dépasser 5 Mo.');
      return;
    }
    const extension = file.name.split('.').pop()?.toLowerCase();
    const allowedMimeTypes = ['application/pdf', 'image/png', 'image/jpeg'];
    const allowedExtensions = ['pdf', 'png', 'jpg', 'jpeg'];
    if (
      !allowedMimeTypes.includes(file.type) &&
      !(file.type === '' && allowedExtensions.includes(extension))
    ) {
      setAttachmentsError('Type de fichier non accepté. Choisissez un PDF, PNG ou JPG/JPEG.');
      return;
    }

    setUploading(true);
    try {
      await uploadInvoiceAttachment(id, file);
      setAttachmentsMessage('Fichier envoyé avec succès.');
      await loadAttachments();
    } catch (err) {
      setAttachmentsError(describeAttachmentError(err));
    } finally {
      setUploading(false);
    }
  };

  const handleAttachmentDownload = async (attachment) => {
    setAttachmentsError('');
    setAttachmentsMessage('');
    try {
      const blob = await downloadInvoiceAttachment(attachment.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = attachment.originalName;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setAttachmentsError(describeAttachmentError(err));
    }
  };

  const handleAttachmentDelete = async (attachment) => {
    setDeletingAttachmentId(attachment.id);
    setAttachmentsError('');
    setAttachmentsMessage('');
    try {
      await deleteInvoiceAttachment(attachment.id);
      setAttachments((current) => current.filter((item) => item.id !== attachment.id));
      setConfirmDeleteAttachmentId(null);
      setAttachmentsMessage('Fichier supprimé avec succès.');
    } catch (err) {
      setAttachmentsError(describeAttachmentError(err));
    } finally {
      setDeletingAttachmentId(null);
    }
  };

  const confirmResend = async () => {
    setResendLoading(true);
    setResendMessage(null);
    try {
      await resendInvoice(id);
      setResendConfirm(false);
      setResendMessage({ type: 'success', text: 'Facture renvoyée par e-mail.' });
      await load();
    } catch (err) {
      setResendMessage({ type: 'error', text: describeApiError(err) });
    } finally {
      setResendLoading(false);
    }
  };

  const submitVoid = async (payload) => {
    setVoidLoading(true);
    setError('');
    try {
      if (voidModal.mode === 'request') {
        await requestInvoiceVoid(id, payload.reason);
      } else if (voidModal.mode === 'direct_void') {
        await approveInvoiceVoid(id, payload.reason);
      } else if (payload.approved) {
        await approveInvoiceVoid(id);
      } else {
        await rejectInvoiceVoid(id, payload.rejectionReason);
      }
      setVoidModal(null);
      await load();
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setVoidLoading(false);
    }
  };

  const downloadPdf = async () => {
    try {
      const blob = await downloadInvoicePdf(id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${invoice.number}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(describeApiError(err));
    }
  };

  const confirmSendInvoice = async () => {
    if (!can('invoices.send')) return;
    setSendLoading(true);
    try {
      await sendInvoice(id);
      setSendConfirm(false);
      await load();
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setSendLoading(false);
    }
  };

  const activityLabel = (action) =>
    ACTIVITY_LABELS[action] || action.replaceAll('_', ' ');

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-5">
      <button type="button" onClick={() => navigate('/invoices')} className="inline-flex items-center gap-2 text-[13px] font-medium text-[#6B7280] hover:text-[#171717]">
        <ArrowLeft size={16} />
        Retour aux factures
      </button>

      {error && (
        <div className="rounded-[8px] border border-[#E57373] bg-[#FDECEC] px-4 py-3 text-[13px] text-[#DC2626]">{error}</div>
      )}

      <div className="flex flex-wrap items-start justify-between gap-4 rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-all text-[22px] font-semibold text-[#171717]">{invoice.number}</h1>
            <span className="rounded-md bg-[#F1F3F6] px-2 py-1 text-xs font-medium text-[#4B5563]">
              {isSale ? 'Vente' : 'Achat'}
            </span>
            {invoice.archived ? (
              <span className="rounded-md bg-[#F1F2F5] px-2 py-1 text-xs font-medium text-[#4B5563]">Archivée</span>
            ) : (
              <><InvoiceStatusBadge status={status} /><VoidStatusBadge status={invoice.voidStatus} /></>
            )}
          </div>
          <p className="mt-2 text-[13px] text-[#6B7280]">
            Émise le {formatDateFR(invoice.issueDate || invoice.createdAt)} · Échéance : {formatDateFR(invoice.dueDate)}
          </p>
          {/* Task 36: Date of the last reminder */}
          <p className="mt-1 text-[13px] text-[#6B7280]">
            Dernier rappel :{' '}
            <span className="font-medium text-[#171717]">
              {lastReminderAt ? formatDateTimeFR(lastReminderAt) : 'Aucun rappel envoyé'}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {canEdit && (
            <button type="button" onClick={() => setDraftOpen(true)} className="inline-flex items-center gap-2 rounded-[8px] border border-[#DDD8FD] px-3 py-2 text-[13px] font-medium text-[#6B5CE7]">
              <Edit3 size={15} /> Modifier
            </button>
          )}
          {canSend && (
            <button type="button" onClick={() => setSendConfirm(true)} className="inline-flex items-center gap-2 rounded-[8px] bg-[#897DF9] px-3 py-2 text-[13px] font-medium text-white">
              <Send size={15} /> Envoyer
            </button>
          )}
          {canPay && (
            <button type="button" onClick={() => setPaymentOpen(true)} className="inline-flex items-center gap-2 rounded-[8px] border border-[#BFE4D5] px-3 py-2 text-[13px] font-medium text-[#15803D]">
              <Plus size={15} /> Enregistrer un paiement
            </button>
          )}
          {canDownloadPdf && (
            <button type="button" onClick={downloadPdf} className="inline-flex items-center gap-2 rounded-[8px] border border-[#E5E7EB] px-3 py-2 text-[13px] font-medium text-[#374151]">
              <Download size={15} /> Télécharger PDF
            </button>
          )}
          {canResend && (
            <button type="button" onClick={() => { setResendConfirm(true); setResendMessage(null); }} className="inline-flex items-center gap-2 rounded-[8px] border border-[#DDD8FD] px-3 py-2 text-[13px] font-medium text-[#6B5CE7]">
              <Send size={15} /> Resend by email
            </button>
          )}
          {/* Task 10: Send-reminder button */}
          {canSendReminder && (
            <button
              type="button"
              onClick={handleSendReminder}
              disabled={sendingReminder}
              className="inline-flex items-center gap-2 rounded-[8px] border border-[#FCD34D] bg-[#FFFBEB] px-3 py-2 text-[13px] font-medium text-[#B45309] disabled:opacity-50"
            >
              {sendingReminder ? <Loader2 size={15} className="animate-spin" /> : <Bell size={15} />}
              {sendingReminder ? 'Envoi…' : 'Envoyer un rappel'}
            </button>
          )}
          {canRequestVoid && (
            <button type="button" onClick={() => setVoidModal({ mode: 'request' })} className="rounded-[8px] border border-[#E57373] px-3 py-2 text-[13px] font-medium text-[#DC2626]">
              Demander l’annulation
            </button>
          )}
          {canDirectVoid && (
            <button type="button" onClick={() => setVoidModal({ mode: 'direct_void' })} className="rounded-[8px] bg-[#DC2626] px-3 py-2 text-[13px] font-medium text-white">
              Annuler la facture
            </button>
          )}
        </div>
      </div>

      {reminderMessage && (
        <div
          role={reminderMessage.type === 'error' ? 'alert' : 'status'}
          className={`rounded-[8px] border px-4 py-3 text-[13px] ${
            reminderMessage.type === 'error'
              ? 'border-[#E57373] bg-[#FDECEC] text-[#DC2626]'
              : 'border-[#BFE4D5] bg-[#ECFDF3] text-[#15803D]'
          }`}
        >
          {reminderMessage.text}
        </div>
      )}

      {resendMessage && (
        <div
          role={resendMessage.type === 'error' ? 'alert' : 'status'}
          className={`rounded-[8px] border px-4 py-3 text-[13px] ${
            resendMessage.type === 'error'
              ? 'border-[#E57373] bg-[#FDECEC] text-[#DC2626]'
              : 'border-[#BFE4D5] bg-[#ECFDF3] text-[#15803D]'
          }`}
        >
          {resendMessage.text}
        </div>
      )}
      {resendConfirm && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#DDD8FD] bg-white p-4">
          <p className="min-w-0 text-[13px] text-[#374151]">
            Resend this invoice to {invoice.contact?.email || 'the customer email on the invoice'}?
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setResendConfirm(false)} disabled={resendLoading} className="rounded-[8px] border border-[#E5E7EB] px-3 py-2 text-[13px]">
              Cancel
            </button>
            <button type="button" onClick={confirmResend} disabled={resendLoading} className="inline-flex items-center gap-2 rounded-[8px] bg-[#897DF9] px-3 py-2 text-[13px] font-medium text-white disabled:opacity-50">
              {resendLoading && <Loader2 size={14} className="animate-spin" />}
              Confirm resend
            </button>
          </div>
        </section>
      )}

      {status === 'void' && (
        <div className="flex items-start gap-3 rounded-[12px] border border-[#F5C2C2] bg-[#FDECEC] p-4 text-[13px] text-[#991B1B]">
          <AlertTriangle size={18} className="shrink-0" />
          <div>
            <p className="font-semibold">Facture annulée</p>
            <p className="mt-1">Motif : {invoice.voidReason || '—'}</p>
            <p className="mt-1">Les modifications et les paiements sont verrouillés.</p>
          </div>
        </div>
      )}

      {pending && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-[12px] border border-[#F5CBA7] bg-[#FFF7ED] p-4 text-[13px] text-[#9A5B13]">
          <div>
            <p className="font-semibold">Demande d’annulation en attente</p>
            <p className="mt-1">
              Demandée par {invoice.voidRequestedByUser?.username || 'un utilisateur'} le {formatDateTimeFR(invoice.voidRequestedAt)}
            </p>
            <p className="mt-1">Motif : {invoice.voidReason || '—'}</p>
          </div>
          {can('invoices.void') && (
            <button type="button" onClick={() => setVoidModal({ mode: 'review' })} className="rounded-[8px] border border-[#E5B98A] bg-white px-3 py-2 font-medium text-[#9A5B13]">
              Examiner la demande
            </button>
          )}
        </div>
      )}

      <div className="grid min-w-0 gap-5 lg:grid-cols-2">
        <section className="min-w-0 rounded-[12px] border border-[#E5E7EB] bg-white p-5">
          <h2 className="mb-4 text-[15px] font-semibold">Émetteur</h2>
          <dl className="space-y-2">
            <DetailRow label="Entreprise" value={invoice.company?.name} />
            <DetailRow label="Identifiant" value={invoice.company?.identifier} />
            <DetailRow label="Adresse" value={[invoice.company?.address, invoice.company?.city, invoice.company?.postalCode].filter(Boolean).join(', ')} />
            <DetailRow label="Téléphone" value={invoice.company?.phone} />
            <DetailRow label="E-mail" value={invoice.company?.email} />
            <DetailRow label="NIF / RC" value={invoice.company?.nif || invoice.company?.taxId} />
          </dl>
        </section>
        <section className="min-w-0 rounded-[12px] border border-[#E5E7EB] bg-white p-5">
          <h2 className="mb-4 text-[15px] font-semibold">{isSale ? 'Client' : 'Fournisseur'}</h2>
          <dl className="space-y-2">
            <DetailRow label="Nom" value={invoice.contact?.name} />
            <DetailRow label="E-mail" value={invoice.contact?.email} />
            <DetailRow label="Téléphone" value={invoice.contact?.phone} />
            <DetailRow label="Adresse" value={[invoice.contact?.address, invoice.contact?.city, invoice.contact?.postalCode].filter(Boolean).join(', ')} />
            <DetailRow label="NIF" value={invoice.contact?.nif} />
          </dl>
        </section>
      </div>

      <section className="w-full max-w-full min-w-0 overflow-hidden rounded-[12px] border border-[#E5E7EB] bg-white">
        <div className="border-b border-[#ECEEF2] px-5 py-4">
          <h2 className="text-[15px] font-semibold">Lignes de facturation</h2>
        </div>
        <div className="w-full max-w-full min-w-0 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left">
            <thead className="bg-[#F9FAFB] text-[12px] text-[#6B7280]">
              <tr>
                <th className="px-5 py-3">Description</th>
                <th className="px-3 py-3 text-right">Quantité</th>
                <th className="px-3 py-3 text-right">Prix unitaire</th>
                <th className="px-3 py-3 text-right">TVA</th>
                <th className="px-5 py-3 text-right">Total HT</th>
                <th className="px-5 py-3 text-right">Total TTC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F1F3] text-[13px]">
              {(invoice.items || []).map((item) => (
                <tr key={item.id}>
                  <td className="px-5 py-3">{item.description}</td>
                  <td className="px-3 py-3 text-right">{item.quantity}</td>
                  <td className="px-3 py-3 text-right">{formatDZD(item.unitPrice)}</td>
                  <td className="px-3 py-3 text-right">{item.taxRate} %</td>
                  <td className="px-5 py-3 text-right font-medium">{formatDZD(item.lineTotal)}</td>
                  <td className="px-5 py-3 text-right font-medium">{formatDZD(item.lineTotal + item.lineTax)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="ml-auto max-w-sm space-y-2 px-5 py-4 text-[13px]">
          <DetailRow label="Sous-total HT" value={formatDZD(subtotal)} />
          <DetailRow label="Total TVA" value={formatDZD(taxTotal)} />
          <DetailRow label="Total TTC" value={formatDZD(invoice.total)} />
          <DetailRow label="Montant payé" value={formatDZD(invoice.paidAmount)} />
          <DetailRow label="Reste à payer" value={status === 'void' ? '—' : formatDZD(invoice.balance)} />
        </dl>
      </section>

      <section
        className="min-w-0 rounded-[12px] border border-[#E5E7EB] bg-white p-5"
        onDragOver={(event) => {
          if (can('invoices.update')) event.preventDefault();
        }}
        onDrop={(event) => {
          if (!can('invoices.update')) return;
          event.preventDefault();
          handleAttachmentUpload(event.dataTransfer.files?.[0]);
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-[15px] font-semibold">
              <Paperclip size={16} /> Pièces jointes
            </h2>
            <p className="mt-1 text-[12px] text-[#6B7280]">Fichiers PDF, PNG et JPG/JPEG jusqu’à 5 Mo.</p>
          </div>
          {can('invoices.update') && (
            <label title="Ajouter un fichier" className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] bg-[#897DF9] px-3 py-2 text-[13px] font-medium text-white hover:bg-[#7769E8]">
              {uploading ? <Loader2 size={15} className="animate-spin" /> : <FileDown size={15} />}
              {uploading ? 'Envoi en cours…' : 'Ajouter un fichier'}
              <input
                type="file"
                aria-label="Ajouter un fichier"
                accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                className="sr-only"
                disabled={uploading}
                onChange={(event) => {
                  handleAttachmentUpload(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
            </label>
          )}
        </div>

        {attachmentsError && (
          <p role="alert" className="mt-4 rounded-[8px] border border-[#E57373] bg-[#FDECEC] px-3 py-2 text-[13px] text-[#DC2626]">
            {attachmentsError}
          </p>
        )}
        {attachmentsMessage && (
          <p role="status" className="mt-4 rounded-[8px] border border-[#BFE4D5] bg-[#ECFDF3] px-3 py-2 text-[13px] text-[#15803D]">
            {attachmentsMessage}
          </p>
        )}
        {attachmentsLoading ? (
          <p className="mt-5 text-[13px] text-[#6B7280]">Chargement des pièces jointes…</p>
        ) : attachments.length === 0 ? (
          <p className="mt-5 text-center text-[13px] text-[#6B7280]">
            Aucune pièce jointe pour le moment. {can('invoices.update') ? 'Déposez un fichier ici ou cliquez sur Ajouter un fichier.' : ''}
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-[#F0F1F3]">
            {attachments.map((attachment) => (
              <li key={attachment.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="break-all text-[13px] font-medium text-[#171717]">{attachment.originalName}</p>
                  <p className="mt-1 break-words text-[12px] text-[#6B7280]">
                    {formatFileSize(attachment.sizeBytes)} · {formatDateTimeFR(attachment.createdAt)} · {attachment.uploadedBy?.name || 'Utilisateur inconnu'}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button type="button" title={`Télécharger ${attachment.originalName}`} onClick={() => handleAttachmentDownload(attachment)} aria-label={`Télécharger ${attachment.originalName}`} className="rounded-[8px] border border-[#E5E7EB] p-2 text-[#374151] hover:bg-[#F5F5F7]">
                    <Download size={15} />
                  </button>
                  {can('invoices.update') && (
                    confirmDeleteAttachmentId === attachment.id ? (
                      <div className="flex items-center gap-2">
                        <span className="text-[12px] text-[#6B7280]">Supprimer cette pièce jointe ?</span>
                        <button type="button" onClick={() => handleAttachmentDelete(attachment)} disabled={deletingAttachmentId === attachment.id} className="rounded-[8px] bg-[#DC2626] px-2.5 py-2 text-[12px] font-medium text-white disabled:opacity-50">
                          {deletingAttachmentId === attachment.id ? 'Suppression…' : 'Confirmer'}
                        </button>
                        <button type="button" title="Annuler la suppression" onClick={() => setConfirmDeleteAttachmentId(null)} disabled={deletingAttachmentId === attachment.id} aria-label="Annuler la suppression" className="rounded-[8px] border border-[#E5E7EB] p-2 text-[#6B7280]">
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <button type="button" title={`Supprimer ${attachment.originalName}`} onClick={() => setConfirmDeleteAttachmentId(attachment.id)} aria-label={`Supprimer la pièce jointe ${attachment.originalName}`} className="rounded-[8px] border border-[#E57373] p-2 text-[#DC2626] hover:bg-[#FDECEC]">
                        <Trash2 size={15} />
                      </button>
                    )
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid min-w-0 gap-5 lg:grid-cols-2">
        <div className="w-full max-w-full min-w-0 overflow-hidden rounded-[12px] border border-[#E5E7EB] bg-white">
          <div className="border-b border-[#ECEEF2] px-5 py-4">
            <h2 className="text-[15px] font-semibold">Paiements enregistrés</h2>
          </div>
          {(invoice.payments || []).length === 0 ? (
            <p className="px-5 py-8 text-center text-[13px] text-[#6B7280]">Aucun paiement enregistré.</p>
          ) : (
            <div className="w-full max-w-full min-w-0 overflow-x-auto">
              <table className="w-full min-w-[420px] text-left text-[13px]">
              <thead className="bg-[#F9FAFB] text-[#6B7280]">
                <tr>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-3 py-3">Mode</th>
                  <th className="px-5 py-3 text-right">Montant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F1F3]">
                {invoice.payments.map((payment) => (
                  <tr key={payment.id}>
                    <td className="px-5 py-3">{formatDateFR(payment.paymentDate)}</td>
                    <td className="px-3 py-3">{METHODS[payment.method] || payment.method}</td>
                    <td className="px-5 py-3 text-right font-medium text-[#15803D]">{formatDZD(payment.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>
        <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-5">
          <h2 className="mb-4 text-[15px] font-semibold">Historique d’activité</h2>
          {(invoice.activity_logs || []).length === 0 ? (
            <p className="text-[13px] text-[#6B7280]">Aucune activité enregistrée.</p>
          ) : (
            <ol className="space-y-4">
              {invoice.activity_logs.map((activity) => (
                <li key={activity.id} className="relative border-l-2 border-[#DDD8FD] pl-4">
                  <CheckCircle2 size={14} className="absolute -left-[8px] top-0 rounded-full bg-white text-[#897DF9]" />
                  <p className="text-[13px] font-medium text-[#171717]">{activityLabel(activity.action)}</p>
                  <p className="mt-0.5 text-[12px] text-[#6B7280]">{formatDateTimeFR(activity.createdAt)}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>

      {draftOpen && (
        <DraftEditModal
          invoiceId={id}
          onClose={() => setDraftOpen(false)}
          onSaved={async () => {
            setDraftOpen(false);
            await load();
          }}
        />
      )}
      {sendConfirm && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[calc(100dvh-32px)] w-full max-w-md overflow-y-auto rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="detail-send-title">
            <h2 id="detail-send-title" className="text-[17px] font-semibold text-[#171717]">Envoyer la facture ?</h2>
            <p className="mt-2 text-[13px] text-[#6B7280]">La facture {invoice.number} sera envoyée au client par e-mail.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={sendLoading} onClick={() => setSendConfirm(false)} className="rounded-[8px] border border-[#E5E7EB] px-4 py-2 text-[13px] font-medium">Annuler</button>
              <button type="button" disabled={sendLoading || !can('invoices.send')} onClick={confirmSendInvoice} className="rounded-[8px] bg-[#897DF9] px-4 py-2 text-[13px] font-medium text-white disabled:opacity-50">{sendLoading ? 'Envoi…' : 'Confirmer l’envoi'}</button>
            </div>
          </div>
        </div>
      )}
      {paymentOpen && canPay && (
        <PaymentModal
          invoice={invoice}
          onClose={() => setPaymentOpen(false)}
          onSaved={async () => {
            setPaymentOpen(false);
            await load();
          }}
        />
      )}
      {voidModal && (
        <InvoiceVoidModal
          mode={voidModal.mode}
          invoice={invoice}
          requesterName={invoice.voidRequestedByUser?.username}
          requestedAt={invoice.voidRequestedAt}
          reason={invoice.voidReason}
          onClose={() => setVoidModal(null)}
          onSubmit={submitVoid}
          loading={voidLoading}
          error={error}
        />
      )}
    </div>
  );
}
