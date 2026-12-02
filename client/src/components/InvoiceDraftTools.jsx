import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import DraftActions from './DraftActions';
import DraftEditModal from './DraftEditModal';
import PdfButton from './PdfButton';

// ONE drop-in component for the invoice preview footer:
//   <InvoiceDraftTools invoice={previewInvoice} />
// Draft + admin/accountant -> Modifier / Supprimer.  Sales invoices (every role) -> Générer le PDF.
// After a save/delete the list is refreshed (page reload by default, or your own onChanged callback).
export default function InvoiceDraftTools({ invoice, onChanged }) {
  const auth = useAuth();
  const [editing, setEditing] = useState(false);
  if (!invoice) return null;

  const role = String(auth?.user?.role || import.meta.env.VITE_DEV_ROLE || 'admin').toLowerCase();
  const refresh = () => (onChanged ? onChanged() : window.location.reload());

  return (
    <>
      {!invoice.archived && (
        <DraftActions invoice={invoice} role={role} onEdit={() => setEditing(true)} onDeleted={refresh} />
      )}
      <PdfButton invoice={invoice} />
      {editing && (
        <DraftEditModal invoiceId={invoice.id} onClose={() => setEditing(false)} onSaved={refresh} />
      )}
    </>
  );
}