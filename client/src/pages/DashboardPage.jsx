/**
 * DashboardPage.jsx — Overview of the company's invoices (design: docs/design/DASHBOARD.md).
 * Read-only: every role can see it (permission `reports.read`).
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, CheckCircle2, RefreshCw } from 'lucide-react';
import { ApiError, getDashboard } from '../api/dashboardApi';
import { Notice } from '../components/FormControls';
import { formatDateTimeFR, formatDZD, INVOICE_STATUS_LABELS } from '../utils/formatters';

const CARD =
  'bg-white border border-[#E5E7EB] rounded-[12px] p-5 shadow-[0_1px_3px_rgba(0,0,0,0.05)]';

const STATUS_COLORS = {
  draft: '#9CA3AF',
  sent: '#897DF9',
  partially_paid: '#F28B65',
  paid: '#3C9F91',
  overdue: '#E57373',
  void: '#D1D5DB',
};

function plural(count, word) {
  return `${count} ${word}${count > 1 ? 's' : ''}`;
}

function SectionTitle({ title, hint }) {
  return (
    <h2 className="mb-3 flex flex-wrap items-baseline gap-x-2 text-[15px] font-semibold text-[#171717]">
      {title}
      {hint && <span className="text-[12.5px] font-normal text-[#6B7280]">{hint}</span>}
    </h2>
  );
}

function CountChip({ children }) {
  return (
    <span className="shrink-0 rounded-[6px] bg-[#F5F5F7] px-2 py-0.5 text-[12px] font-semibold text-[#6B7280]">
      {children}
    </span>
  );
}

/** "2026-12" → "décembre 2026" */
function formatMonthFR(month) {
  const [year, monthIndex] = String(month || '').split('-').map(Number);
  if (!year || !monthIndex) return '';
  return new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(
    new Date(year, monthIndex - 1, 1)
  );
}

const METRIC_TONES = {
  purple: { icon: 'bg-[#EDECFC] text-[#897DF9]', amount: 'text-[#171717]' },
  orange: { icon: 'bg-[#FDEEE8] text-[#F28B65]', amount: 'text-[#171717]' },
  red: { icon: 'bg-[#FBEAEA] text-[#E57373]', amount: 'text-[#E57373]' },
  green: { icon: 'bg-[#E6F3F1] text-[#3C9F91]', amount: 'text-[#3C9F91]' },
};

/** One financial metric: label, icon, amount and a short explanation. */
function MetricCard({ label, icon: Icon, tone, amount, children }) {
  const colors = METRIC_TONES[tone];
  return (
    <section className={CARD} aria-label={label}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-medium text-[#6B7280]">{label}</h3>
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${colors.icon}`}>
          <Icon size={18} aria-hidden="true" />
        </span>
      </div>
      <p className={`mt-3 text-[22px] font-bold whitespace-nowrap ${amount > 0 ? colors.amount : 'text-[#171717]'}`}>
        {formatDZD(amount)}
      </p>
      <p className="mt-1.5 text-[12.5px] text-[#6B7280]">{children}</p>
    </section>
  );
}

function Strong({ children }) {
  return <span className="font-semibold text-[#171717]">{children}</span>;
}

function MetricCards({ metrics }) {
  const { receivable, payable, overdue, paidThisMonth } = metrics;
  return (
    <div className={METRICS_GRID}>
      <MetricCard label="À recevoir" icon={ArrowDownLeft} tone="purple" amount={receivable.amount}>
        <Strong>{receivable.count}</Strong> {receivable.count > 1 ? 'factures clients non soldées' : 'facture client non soldée'}
      </MetricCard>
      <MetricCard label="À payer" icon={ArrowUpRight} tone="orange" amount={payable.amount}>
        <Strong>{payable.count}</Strong>{' '}
        {payable.count > 1 ? 'factures fournisseurs non soldées' : 'facture fournisseur non soldée'}
      </MetricCard>
      <MetricCard label="En retard" icon={AlertTriangle} tone="red" amount={overdue.amount}>
        <Strong>{overdue.count}</Strong> {overdue.count > 1 ? 'factures échues' : 'facture échue'}
        {overdue.count > 0 && ` · ${formatDZD(overdue.receivable)} clients`}
      </MetricCard>
      <MetricCard label="Payé ce mois-ci" icon={CheckCircle2} tone="green" amount={paidThisMonth.received}>
        <Strong>{paidThisMonth.receivedCount}</Strong>{' '}
        {paidThisMonth.receivedCount > 1 ? 'paiements reçus' : 'paiement reçu'}
        {' · '}
        {formatDZD(paidThisMonth.paidOut)} payés
      </MetricCard>
    </div>
  );
}

/** "Ventes" / "Achats" card: total invoiced, paid part (bar) and remaining balance. */
function DirectionTotalCard({ title, subtitle, group }) {
  const paidPercent = group.total > 0 ? Math.min(100, (group.paid / group.total) * 100) : 0;
  return (
    <section className={CARD} aria-label={title}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[15px] font-semibold text-[#171717]">{title}</h3>
        <CountChip>{plural(group.count, 'facture')}</CountChip>
      </div>
      <p className="mt-3.5 text-[24px] font-bold text-[#171717] whitespace-nowrap">
        {formatDZD(group.total)}
      </p>
      <p className="mt-0.5 text-[12.5px] text-[#6B7280]">{subtitle}</p>
      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-[#F0F1F3]"
        role="progressbar"
        aria-label={`${title} : part payée`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(paidPercent)}
      >
        <div className="h-full rounded-full bg-[#3C9F91]" style={{ width: `${paidPercent}%` }} />
      </div>
      <dl className="mt-3.5 divide-y divide-[#F0F1F3] border-t border-[#F0F1F3] text-[13.5px]">
        <div className="flex justify-between gap-3 py-2.5">
          <dt className="text-[#6B7280]">Payé</dt>
          <dd className="font-semibold text-[#3C9F91] whitespace-nowrap">{formatDZD(group.paid)}</dd>
        </div>
        <div className="flex justify-between gap-3 pt-2.5">
          <dt className="text-[#6B7280]">Solde restant</dt>
          <dd className="font-semibold text-[#171717] whitespace-nowrap">{formatDZD(group.balance)}</dd>
        </div>
      </dl>
    </section>
  );
}

/** Number of invoices and their total for each of the 6 statuses. */
function StatusCard({ byStatus, invoiceCount }) {
  return (
    <section className={`${CARD} md:col-span-2 xl:col-span-1`} aria-label="Factures par statut">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[15px] font-semibold text-[#171717]">Factures par statut</h3>
        <CountChip>{invoiceCount} au total</CountChip>
      </div>
      <ul className="mt-2 divide-y divide-[#F0F1F3] text-[13.5px]">
        {Object.keys(STATUS_COLORS).map((status) => (
          <li key={status} className="flex items-center gap-2.5 py-2">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: STATUS_COLORS[status] }}
              aria-hidden="true"
            />
            <span className="flex-1 min-w-0 truncate text-[#171717]">{INVOICE_STATUS_LABELS[status]}</span>
            <span className="w-8 text-right text-[#6B7280]">{byStatus[status]?.count ?? 0}</span>
            <span className="w-[120px] text-right font-semibold text-[#171717] whitespace-nowrap">
              {formatDZD(byStatus[status]?.total ?? 0)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LoadingCards({ count, className }) {
  return (
    <div className={className} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`${CARD} h-[170px] animate-pulse`}>
          <div className="h-3 w-24 rounded bg-[#F0F1F3]" />
          <div className="mt-5 h-6 w-40 rounded bg-[#F0F1F3]" />
          <div className="mt-3 h-3 w-32 rounded bg-[#F0F1F3]" />
        </div>
      ))}
    </div>
  );
}

const METRICS_GRID = 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-7';
const TOTALS_GRID = 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4';

export default function DashboardPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getDashboard()
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError('');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError && err.status !== 500
            ? err.message
            : 'Impossible de charger le tableau de bord. Vérifiez que le serveur est démarré.'
        );
      })
      .finally(() => {
        if (!cancelled) setRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const reload = () => {
    setRefreshing(true);
    setReloadKey((key) => key + 1);
  };

  const totals = data?.totals;
  const metrics = data?.metrics;
  const loading = !data && !error;

  return (
    <div className="max-w-full">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-semibold text-[#171717]">Tableau de bord</h1>
          <p className="mt-1 text-[14px] text-[#6B7280]">Vue d’ensemble de vos factures et paiements.</p>
        </div>
        <div className="flex items-center gap-3">
          {data && (
            <span className="hidden sm:inline text-[12.5px] text-[#6B7280]">
              Mis à jour le {formatDateTimeFR(data.generatedAt)}
            </span>
          )}
          <button
            type="button"
            onClick={reload}
            disabled={refreshing || loading}
            className="h-10 px-4 rounded-[8px] border border-[#E5E7EB] bg-white text-[13.5px] font-semibold text-[#171717] hover:bg-[#F5F5F7] disabled:opacity-60 flex items-center gap-2"
          >
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
            Actualiser
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <Notice notice={{ type: 'error', message: error }} className="flex-1" />
          {!data && (
            <button
              type="button"
              onClick={reload}
              className="h-10 px-4 rounded-[8px] bg-[#897DF9] text-white text-[13.5px] font-semibold hover:bg-[#7769E8]"
            >
              Réessayer
            </button>
          )}
        </div>
      )}

      {totals && totals.invoiceCount === 0 && (
        <Notice
          className="mb-5"
          notice={{
            type: 'info',
            message: (
              <>
                Aucune facture pour le moment.{' '}
                <Link to="/invoices" className="font-semibold underline">
                  Voir les factures
                </Link>
              </>
            ),
          }}
        />
      )}

      <SectionTitle
        title="Indicateurs financiers"
        hint={metrics ? formatMonthFR(metrics.paidThisMonth.month) : ''}
      />
      {loading && <LoadingCards count={4} className={METRICS_GRID} />}
      {metrics && <MetricCards metrics={metrics} />}

      <SectionTitle title="Totaux des factures" hint="hors brouillons et factures annulées" />
      {loading && <LoadingCards count={3} className={TOTALS_GRID} />}
      {totals && (
        <div className={TOTALS_GRID}>
          <DirectionTotalCard title="Ventes" subtitle="Total facturé aux clients" group={totals.sales} />
          <DirectionTotalCard
            title="Achats"
            subtitle="Total facturé par les fournisseurs"
            group={totals.purchases}
          />
          <StatusCard byStatus={totals.byStatus} invoiceCount={totals.invoiceCount} />
        </div>
      )}

      {totals && (
        <p className="mt-5 text-[12px] text-[#9CA3AF]">
          Montants en dinars algériens (DA), calculés à partir des factures et paiements de votre entreprise.
        </p>
      )}
    </div>
  );
}
