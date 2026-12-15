import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Download, X, Loader2 } from 'lucide-react';
import { fetchInvoicePdfUrl } from '../api/draftPdf';

// Same list as the server (pdf.service.js): purchase invoices have no PDF.
const PURCHASE_DIRECTIONS = ['purchase', 'payable', 'achat', 'supplier'];

export default function PdfButton({ invoice }) {
  const [url, setUrl] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const rawDirection = invoice?.direction ?? invoice?.category ?? invoice?.type;
  if (
    !invoice ||
    invoice.status === 'draft' ||
    PURCHASE_DIRECTIONS.includes(String(rawDirection).toLowerCase())
  ) {
    return null;
  }

  const open = async () => {
    setLoading(true);
    setError('');
    try {
      setUrl(await fetchInvoicePdfUrl(invoice.id));
    } catch (e) {
      setError(e.message || 'Impossible de générer le PDF.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <button type="button" onClick={open} disabled={loading}
        className="inline-flex items-center gap-2 rounded-[8px] bg-[#897DF9] px-4 py-2.5 text-[14px] font-medium text-white hover:bg-[#7769E8] focus:outline-none focus:ring-2 focus:ring-[#897DF9] disabled:opacity-50">
        {loading ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
        <span>Générer le PDF</span>
      </button>
      {error && <p className="mt-2 w-full text-[12px] text-[#E57373]">{error}</p>}

      {url && createPortal(
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <div className="flex h-[90vh] w-full max-w-4xl flex-col rounded-[12px] border border-[#E5E7EB] bg-white">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
              <h2 className="text-[18px] font-semibold text-[#171717]">Aperçu de la facture {invoice.number}</h2>
              <div className="flex gap-2">
                <a href={url} download={`${invoice.number}.pdf`}
                  className="inline-flex items-center gap-2 rounded-[8px] border border-[#E5E7EB] bg-white px-4 py-2.5 text-[14px] font-medium text-[#171717] hover:bg-[#F5F5F7]">
                  <Download size={16} /> Télécharger
                </a>
                <button type="button" onClick={() => setUrl(null)} aria-label="Fermer l'aperçu"
                  className="rounded-[8px] border border-[#E5E7EB] bg-white p-2.5 text-[#6B7280] hover:bg-[#F5F5F7]">
                  <X size={16} />
                </button>
              </div>
            </div>
            <iframe title="Aperçu PDF" src={url} className="h-full w-full rounded-b-[12px]" />
          </div>
        </div>,
        document.body
      )}
    </>
  );
}