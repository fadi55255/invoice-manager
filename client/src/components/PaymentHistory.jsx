/**
 * PaymentHistory.jsx — "Historique des paiements" on the Payments page:
 * every payment with filters (search, type, method, dates), pagination and an
 * "Exporter CSV" button that downloads the payments matching the filters.
 */
import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Loader2, RotateCcw, Search } from 'lucide-react';
import { ApiError, exportPaymentsCsv, listPayments } from '../api/paymentsApi';
import { useAuth } from '../context/AuthContext';
import { Notice } from './FormControls';
import { formatDateFR, formatDZD } from '../utils/formatters';
import { PAYMENT_METHODS, paymentMethodLabel } from '../utils/paymentMethods';

const PAGE_SIZE = 10;
const EMPTY_FILTERS = { q: '', direction: 'all', method: 'all', dateFrom: '', dateTo: '' };

const fieldClass =
  'h-10 min-w-0 rounded-[8px] border border-[#E5E7EB] bg-white px-3 text-[13px] text-[#171717] focus:outline-none focus:border-[#897DF9] focus:ring-2 focus:ring-[#897DF9]/15';

function errorMessage(error, fallback) {
  if (error instanceof ApiError && error.status !== 500) {
    const details = Object.values(error.details || {}).filter(Boolean);
    return details.length ? details.join(' ') : error.message;
  }
  return fallback;
}

export default function PaymentHistory({ reloadKey = 0 }) {
  const { can } = useAuth();
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);
  // { key, data, error }: the answer for one combination of filters/page.
  const [result, setResult] = useState({ key: null, data: null, error: '' });
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState(null);

  const invalidRange = Boolean(filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo);
  const requestKey = JSON.stringify({ filters, page, reloadKey });
  const loading = !invalidRange && result.key !== requestKey;

  // Wait until the user stops typing before searching.
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev) => (prev.q === searchInput.trim() ? prev : { ...prev, q: searchInput.trim() }));
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (invalidRange) return undefined;
    let cancelled = false;
    listPayments(filters, { page, limit: PAGE_SIZE })
      .then((data) => {
        if (!cancelled) setResult({ key: requestKey, data, error: '' });
      })
      .catch((error) => {
        if (!cancelled) {
          setResult({ key: requestKey, data: null, error: errorMessage(error, 'Impossible de charger l’historique des paiements.') });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [filters, page, requestKey, invalidRange]);

  const updateFilter = (patch) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    setPage(1);
    setNotice(null);
  };

  const resetFilters = () => {
    setSearchInput('');
    setFilters(EMPTY_FILTERS);
    setPage(1);
    setNotice(null);
  };

  const hasFilters = useMemo(
    () => Object.entries(filters).some(([key, value]) => value !== EMPTY_FILTERS[key]) || searchInput.trim() !== '',
    [filters, searchInput]
  );

  const handleExport = async () => {
    if (invalidRange) return;
    setExporting(true);
    setNotice(null);
    try {
      const { count, truncated } = await exportPaymentsCsv({ ...filters, q: searchInput.trim() });
      if (count === 0) setNotice({ type: 'info', message: 'Aucun paiement ne correspond aux filtres : le fichier ne contient que les en-têtes.' });
      else if (truncated) setNotice({ type: 'info', message: `Export limité aux ${count} premiers paiements. Affinez les filtres pour tout exporter.` });
      else setNotice({ type: 'success', message: count === null ? 'Export CSV téléchargé.' : `${count} paiement${count > 1 ? 's' : ''} exporté${count > 1 ? 's' : ''} en CSV.` });
    } catch (error) {
      setNotice({ type: 'error', message: errorMessage(error, 'L’export des paiements a échoué.') });
    } finally {
      setExporting(false);
    }
  };

  const data = result.data; // the previous rows stay visible (faded) while new ones load
  const rows = data?.data || [];
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };
  const summary = data?.summary;
  const showError = !invalidRange && result.key === requestKey && result.error;

  return (
    <section className="mt-6 w-full max-w-full min-w-0 overflow-hidden rounded-[12px] border border-[#E5E7EB] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#ECEEF2] px-5 py-4">
        <div>
          <h2 className="text-[15px] font-semibold text-[#171717]">Historique des paiements</h2>
          {summary && (
            <p className="mt-0.5 text-[12.5px] text-[#6B7280]">
              {summary.count} paiement{summary.count > 1 ? 's' : ''} · reçus {formatDZD(summary.received)} · versés {formatDZD(summary.paidOut)}
            </p>
          )}
        </div>
        {can('payments.export') && (
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting || invalidRange}
            title="Exporter les paiements correspondant aux filtres"
            className="inline-flex h-10 items-center gap-2 rounded-[8px] border border-[#E5E7EB] bg-white px-4 text-[13px] font-medium text-[#171717] hover:bg-[#F5F5F7] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {exporting ? <Loader2 size={16} className="animate-spin text-[#6B7280]" /> : <Download size={16} className="text-[#6B7280]" />}
            {exporting ? 'Export…' : 'Exporter CSV'}
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-2.5 border-b border-[#ECEEF2] px-5 py-4 sm:grid-cols-2 lg:grid-cols-[minmax(180px,1.4fr)_repeat(2,minmax(140px,1fr))_repeat(2,minmax(130px,1fr))_auto]">
        <div className="relative min-w-0 sm:col-span-2 lg:col-span-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7280]" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="N° facture, contact, référence…"
            aria-label="Rechercher un paiement"
            className={`${fieldClass} w-full pl-9`}
          />
        </div>
        <select value={filters.direction} onChange={(e) => updateFilter({ direction: e.target.value })} aria-label="Type de paiement" className={fieldClass}>
          <option value="all">Tous les types</option>
          <option value="vente">Paiements clients</option>
          <option value="achat">Paiements fournisseurs</option>
        </select>
        <select value={filters.method} onChange={(e) => updateFilter({ method: e.target.value })} aria-label="Mode de paiement" className={fieldClass}>
          <option value="all">Tous les modes</option>
          {PAYMENT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
        <input type="date" value={filters.dateFrom} onChange={(e) => updateFilter({ dateFrom: e.target.value })} aria-label="Du" title="Du" className={fieldClass} />
        <input type="date" value={filters.dateTo} onChange={(e) => updateFilter({ dateTo: e.target.value })} aria-label="Au" title="Au" className={fieldClass} />
        <button
          type="button"
          onClick={resetFilters}
          disabled={!hasFilters}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[8px] px-3 text-[13px] font-medium text-[#6B7280] hover:bg-[#F5F5F7] disabled:opacity-40"
        >
          <RotateCcw size={15} /> Réinitialiser
        </button>
      </div>

      <div className="space-y-3 px-5 empty:hidden [&>*:first-child]:mt-4 [&>*:last-child]:mb-1">
        {invalidRange && <Notice notice={{ type: 'error', message: 'La date de début doit être antérieure ou égale à la date de fin.' }} />}
        {showError && <Notice notice={{ type: 'error', message: result.error }} />}
        {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}
      </div>

      {/* Table */}
      {loading && !data ? (
        <p className="flex items-center justify-center gap-2 px-5 py-8 text-[14px] text-[#6B7280]">
          <Loader2 size={16} className="animate-spin" /> Chargement…
        </p>
      ) : rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-[14px] text-[#6B7280]">
          {hasFilters ? 'Aucun paiement ne correspond aux filtres.' : 'Aucun paiement enregistré pour le moment.'}
        </p>
      ) : (
        <div className={`w-full max-w-full min-w-0 overflow-x-auto transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <table className="w-full min-w-[820px] text-left">
            <thead className="bg-[#F9FAFB] text-[12px] font-semibold text-[#6B7280]">
              <tr>
                <th className="px-5 py-3">Date</th>
                <th className="px-3 py-3">Facture</th>
                <th className="px-3 py-3">Contact</th>
                <th className="px-3 py-3">Mode</th>
                <th className="px-3 py-3">Référence</th>
                <th className="px-3 py-3">Enregistré par</th>
                <th className="px-5 py-3 text-right">Montant</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F1F3] text-[13.5px] text-[#171717]">
              {rows.map((p) => {
                const isPurchase = p.direction === 'achat';
                return (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap px-5 py-3">{formatDateFR(p.paymentDate)}</td>
                    <td className="px-3 py-3">
                      <p className="font-semibold">{p.invoiceNumber}</p>
                      <p className="text-[12px] text-[#6B7280]">{isPurchase ? 'Paiement fournisseur' : 'Paiement client'}</p>
                    </td>
                    <td className="max-w-[220px] truncate px-3 py-3" title={p.contactName}>{p.contactName}</td>
                    <td className="whitespace-nowrap px-3 py-3">{paymentMethodLabel(p.method)}</td>
                    <td className="max-w-[160px] truncate px-3 py-3 text-[#4B5563]" title={p.reference}>{p.reference || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-[#4B5563]">{p.recordedBy || '—'}</td>
                    <td className={`whitespace-nowrap px-5 py-3 text-right font-semibold ${isPurchase ? 'text-[#F28B65]' : 'text-[#3C9F91]'}`}>
                      {isPurchase ? '− ' : '+ '}
                      {formatDZD(p.amount)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 border-t border-[#ECEEF2] bg-[#F9FAFB] px-5 py-3 text-[12.5px] text-[#6B7280]">
          <span>
            Page {pagination.page} sur {pagination.totalPages} · {pagination.total} paiements
          </span>
          <div className="flex items-center gap-1.5">
            <button type="button" aria-label="Page précédente" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)} className="flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#E5E7EB] bg-white disabled:opacity-40">
              <ChevronLeft size={16} />
            </button>
            <button type="button" aria-label="Page suivante" disabled={page >= pagination.totalPages || loading} onClick={() => setPage((p) => p + 1)} className="flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#E5E7EB] bg-white disabled:opacity-40">
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
