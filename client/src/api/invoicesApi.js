import { ApiError, request } from './api';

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
