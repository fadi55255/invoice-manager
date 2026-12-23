/**
 * permissions.js — Single source of truth for "which role can do what".
 *
 * Every protected route checks one of these actions with `requirePermission(action)`.
 * The human-readable version of this table lives in docs/PERMISSIONS.md and the
 * frontend copy in client/src/utils/permissions.js: keep all three in sync.
 */

export const ROLES = ['admin', 'accountant', 'viewer'];

const ALL = ['admin', 'accountant', 'viewer'];
const STAFF = ['admin', 'accountant'];
const ADMIN = ['admin'];

export const PERMISSIONS = {
  // Company details & settings
  'company.read': ALL,
  'company.update': ADMIN,

  // Team / membership
  'members.read': ADMIN,
  'members.manage': ADMIN,
  'business.leave': ALL,

  // Own profile (every user, only their own account)
  'profile.read': ALL,
  'profile.update': ALL,

  // Contacts (clients & suppliers)
  'contacts.read': ALL,
  'contacts.create': STAFF,
  'contacts.update': STAFF,
  'contacts.archive': STAFF,

  // Invoices
  'invoices.read': ALL,
  'invoices.export': ALL,
  'invoices.create': STAFF,
  'invoices.update': STAFF,
  'invoices.send': STAFF,
  'invoices.void_request': STAFF,
  'invoices.void': ADMIN,

  // Payments & reminders
  'payments.read': ALL,
  'payments.export': ALL,
  'payments.record': STAFF,
  'reminders.send': STAFF,

  // Dashboard, reports & audit
  'reports.read': ALL,
  'activity_logs.read': ADMIN,
};

export function can(role, action) {
  const allowed = PERMISSIONS[action];
  if (!allowed) {
    // Unknown action: deny by default so a typo never opens access.
    return false;
  }
  return allowed.includes(role);
}

export function permissionsForRole(role) {
  return Object.keys(PERMISSIONS).filter((action) => can(role, action));
}
