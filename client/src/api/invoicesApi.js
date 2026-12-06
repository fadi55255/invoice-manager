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
