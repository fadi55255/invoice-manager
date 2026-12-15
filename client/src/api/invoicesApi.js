import { ApiError, request } from './api';

// Calls to the invoices API (server/src/modules/invoices/invoices.routes.js).
//
// By default requests go to the same address as the page ("/api/invoices"),
// which works when Vite forwards "/api" to http://localhost:5000 (see vite.config.js).
// To call the server directly instead, create client/.env.development with:
//   VITE_API_URL=http://localhost:5000
// (the server must then allow requests from http://localhost:5173, i.e. CORS).

export { ApiError };

function buildInvoiceQuery(filters = {}) {
  const params = new URLSearchParams();

  if (filters.status && filters.status !== 'all') {
    const statusValue = Array.isArray(filters.status)
      ? filters.status.join(',')
      : filters.status;
    if (statusValue) params.set('status', statusValue);
  }

  if (filters.direction && filters.direction !== 'all') {
    params.set('direction', filters.direction);
  }

  if (filters.dateFrom) {
    params.set('dateFrom', filters.dateFrom);
  }

  if (filters.dateTo) {
    params.set('dateTo', filters.dateTo);
  }

  if (filters.dateField && filters.dateField !== 'issueDate') {
    params.set('dateField', filters.dateField);
  }

  if (filters.period && filters.period !== 'all') {
    params.set('period', filters.period);
  }

  if (filters.q && filters.q.trim()) {
    params.set('q', filters.q.trim());
  }

  if (filters.contactId) {
    params.set('contactId', filters.contactId);
  }

  if (filters.sortBy) {
    params.set('sortBy', filters.sortBy);
  }

  if (filters.sortOrder) {
    params.set('sortOrder', filters.sortOrder);
  }

  if (filters.page) {
    params.set('page', String(filters.page));
  }

  if (filters.limit) {
    params.set('limit', String(filters.limit));
  }

  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

async function invoiceRequest(path, options) {
  const response = await request(path, options);
  return response.data;
}

/**
 * Creates a draft invoice.
 * payload: { direction: 'vente' | 'achat', contactId, issueDate, dueDate, notes,
 *            items: [{ description, quantity, unitPrice, taxRate }] }
 * The server generates the number and recalculates all totals.
 * Returns the saved invoice (real id, real number, status "draft").
 */
export function createInvoice(payload) {
  return invoiceRequest('/invoices', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getInvoiceById(id) {
  return invoiceRequest(`/invoices/${id}`);
}

export function sendInvoice(id) {
  return invoiceRequest(`/invoices/${id}/send`, { method: 'POST' });
}

export function resendInvoice(id, payload = {}) {
  return invoiceRequest(`/invoices/${id}/resend`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function requestInvoiceVoid(id, reason) {
  return invoiceRequest(`/invoices/${id}/void-request`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function approveInvoiceVoid(id, reason) {
  return invoiceRequest(`/invoices/${id}/void-approve`, {
    method: 'POST',
    body: JSON.stringify(reason ? { reason } : {}),
  });
}

export function rejectInvoiceVoid(id, rejectionReason) {
  return invoiceRequest(`/invoices/${id}/void-reject`, {
    method: 'POST',
    body: JSON.stringify(rejectionReason ? { rejection_reason: rejectionReason } : {}),
  });
}

export function updateDraftInvoice(id, payload) {
  return invoiceRequest(`/invoices/${id}/draft`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

function getApiBase() {
  const configured = import.meta.env.VITE_API_URL?.replace(/\/$/, '');
  return configured
    ? `${configured}${configured.endsWith('/api') ? '' : '/api'}`
    : '/api';
}

function authHeaders(extra = {}) {
  const token =
    localStorage.getItem('invoice_manager_token') ||
    localStorage.getItem('token');
  return {
    'x-dev-role': import.meta.env.VITE_DEV_ROLE || 'admin',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

export async function deleteDraftInvoice(id) {
  const response = await fetch(`${getApiBase()}/invoices/${id}/draft`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  if (!response.ok) {
    throw new ApiError(response.status, 'Impossible de supprimer la facture brouillon.');
  }
  return true;
}

export async function downloadInvoicePdf(id) {
  const response = await fetch(`${getApiBase()}/invoices/${id}/pdf`, {
    headers: authHeaders(),
  });
  if (!response.ok) {
    throw new ApiError(response.status, 'Impossible de télécharger le PDF.');
  }
  return response.blob();
}

/**
 * Fetches filtered & paginated invoices from GET /api/invoices.
 * Returns { data, pagination, summary }.
 */
export function fetchInvoices(filters = {}) {
  const qs = buildInvoiceQuery({ page: 1, limit: 8, ...filters });
  return request(`/invoices${qs}`);
}

/** Returns matching invoices array (kept for backward compatibility). */
export function listInvoices(filters = {}) {
  const qs = buildInvoiceQuery({ limit: 100, ...filters });
  return invoiceRequest(`/invoices${qs}`);
}

/** Turns any error into a message the user can read. */
export function describeApiError(error) {
  if (error instanceof ApiError) {
    const details = Object.values(error.details || {}).filter(Boolean).join(' ');
    return [error.message, details].filter(Boolean).join(' ');
  }
  return 'Impossible de joindre le serveur. Vérifiez qu’il est démarré.';
}
