import { ApiError, request } from './api';
import { downloadExport, toQueryString } from './fileDownload';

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

  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);
  if (filters.dateField && filters.dateField !== 'issueDate') {
    params.set('dateField', filters.dateField);
  }
  if (filters.period && filters.period !== 'all') params.set('period', filters.period);
  if (filters.q && filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.contactId) params.set('contactId', filters.contactId);
  if (filters.sortBy) params.set('sortBy', filters.sortBy);
  if (filters.sortOrder) params.set('sortOrder', filters.sortOrder);
  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));

  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

async function invoiceRequest(path, options) {
  const response = await request(path, options);
  return response.data;
}

export function createInvoice(payload) {
  return invoiceRequest('/invoices', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchInvoices(filters = {}) {
  const qs = buildInvoiceQuery({ page: 1, limit: 8, ...filters });
  return request(`/invoices${qs}`);
}

export function listInvoices(filters = {}) {
  const qs = buildInvoiceQuery({ limit: 100, ...filters });
  return invoiceRequest(`/invoices${qs}`);
}

export function describeApiError(error) {
  if (error instanceof ApiError) {
    const details = Object.values(error.details || {}).filter(Boolean).join(' ');
    return [error.message, details].filter(Boolean).join(' ');
  }
  return 'Impossible de joindre le serveur. Vérifiez qu’il est démarré.';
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

export function archiveInvoice(id) {
  return invoiceRequest(`/invoices/${id}/archive`, { method: 'PATCH' });
}

export function restoreInvoice(id) {
  return invoiceRequest(`/invoices/${id}/restore`, { method: 'PATCH' });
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
 * Downloads the CSV of every invoice matching `filters` (the list's current
 * filters, all pages). Returns { filename, count, truncated }.
 */
export function exportInvoicesCsv(filters = {}) {
  const { status, direction, q, dateFrom, dateTo, dateField, period, contactId, sortBy, sortOrder } = filters;
  const qs = toQueryString({
    status,
    direction,
    q,
    dateFrom,
    dateTo,
    dateField: dateField === 'issueDate' ? undefined : dateField,
    period,
    contactId,
    sortBy,
    sortOrder,
  });
  return downloadExport(`/invoices/export${qs}`, 'factures.csv');
}
