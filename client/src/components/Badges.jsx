import { INVOICE_STATUS_LABELS } from '../utils/formatters';

const INVOICE_STATUS_STYLES = {
  draft: 'bg-[#F1F3F6] text-[#4B5563]',
  sent: 'bg-[#ECE9FE] text-[#6050E6]',
  partially_paid: 'bg-[#E1F5F8] text-[#0E7490]',
  paid: 'bg-[#E3F8EC] text-[#15803D]',
  overdue: 'bg-[#FDECEC] text-[#DC2626]',
  void: 'bg-[#F3F4F6] text-[#6B7280]',
};

export function InvoiceStatusBadge({ status }) {
  const style = INVOICE_STATUS_STYLES[status] || INVOICE_STATUS_STYLES.draft;
  return (
    <span
      className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${style}`}
    >
      {INVOICE_STATUS_LABELS[status] || status}
    </span>
  );
}

export function VoidStatusBadge({ status }) {
  if (status !== 'pending' && status !== 'rejected') return null;
  const isPending = status === 'pending';
  return (
    <span
      className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
        isPending
          ? 'bg-[#FFF4E5] text-[#B45309]'
          : 'bg-[#FDECEC] text-[#DC2626]'
      }`}
    >
      {isPending ? 'Demande d’annulation en attente' : 'Annulation rejetée'}
    </span>
  );
}

export function ContactTypeBadge({ type }) {
  const styles =
    type === 'client'
      ? 'bg-[#E1F5F8] text-[#0E7490]'
      : 'bg-[#EFEBFF] text-[#6B5CE7]';

  return (
    <span
      className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${styles}`}
    >
      {type === 'client' ? 'Client' : 'Fournisseur'}
    </span>
  );
}

export function AvatarInitial({ name = '', size = 'sm' }) {
  const initial = name.trim().charAt(0).toUpperCase() || '?';
  const sizeClass =
    size === 'sm' ? 'w-7 h-7 text-xs' : size === 'lg' ? 'w-16 h-16 text-2xl' : 'w-9 h-9 text-sm';

  return (
    <span
      className={`${sizeClass} rounded-full bg-[#EFEBFF] text-[#6B5CE7] font-semibold inline-flex items-center justify-center shrink-0`}
    >
      {initial}
    </span>
  );
}

const ROLE_BADGE = {
  admin: { label: 'Administrateur', style: 'bg-[#EDECFC] text-[#6050E6]' },
  accountant: { label: 'Comptable', style: 'bg-[#E1F5F8] text-[#0E7490]' },
  viewer: { label: 'Observateur', style: 'bg-[#F1F3F6] text-[#4B5563]' },
};

/** Role of a user (admin / accountant / viewer). */
export function RoleBadge({ role }) {
  const badge = ROLE_BADGE[role] || { label: role || '—', style: 'bg-[#F1F3F6] text-[#4B5563]' };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${badge.style}`}
    >
      {badge.label}
    </span>
  );
}

const USER_STATUS_BADGE = {
  active: { label: 'Actif', style: 'bg-[#E3F8EC] text-[#15803D]', dot: 'bg-[#3C9F91]' },
  pending: { label: 'En attente', style: 'bg-[#FEF1EC] text-[#C2410C]', dot: 'bg-[#F28B65]' },
  deactivated: { label: 'Désactivé', style: 'bg-[#F3F4F6] text-[#6B7280]', dot: 'bg-[#9CA3AF]' },
};

/** Account status, always with a readable label (not color only). */
export function UserStatusBadge({ status }) {
  const badge = USER_STATUS_BADGE[status] || USER_STATUS_BADGE.deactivated;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${badge.style}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} aria-hidden="true" />
      {badge.label}
    </span>
  );
}
