/**
 * permissions.js — Frontend copy of the role permission table.
 *
 * Used only to HIDE buttons a role cannot use. The real protection is on the
 * server (server/src/shared/permissions.js), which must stay identical to this file.
 * See docs/PERMISSIONS.md.
 */

const ALL = ['admin', 'accountant', 'viewer'];
const STAFF = ['admin', 'accountant'];
const ADMIN = ['admin'];

export const PERMISSIONS = {
  'company.read': ALL,
  'company.update': ADMIN,

  'members.read': ADMIN,
  'members.manage': ADMIN,
  'business.leave': ALL,

  // Own profile (every user, only their own account)
  'profile.read': ALL,
  'profile.update': ALL,

  'contacts.read': ALL,
  'contacts.create': STAFF,
  'contacts.update': STAFF,
  'contacts.archive': STAFF,

  'invoices.read': ALL,
  'invoices.export': ALL,
  'invoices.create': STAFF,
  'invoices.update': STAFF,
  'invoices.send': STAFF,
  'invoices.void_request': STAFF,
  'invoices.void': ADMIN,

  'payments.read': ALL,
  'payments.export': ALL,
  'payments.record': STAFF,
  'reminders.send': STAFF,

  'reports.read': ALL,
  'activity_logs.read': ADMIN,
};

export const ROLE_LABELS = {
  admin: 'Administrateur',
  accountant: 'Comptable',
  viewer: 'Observateur',
};

export function can(role, action) {
  return Boolean(role && PERMISSIONS[action]?.includes(role));
}
