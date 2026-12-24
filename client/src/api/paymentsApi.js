import { request, ApiError } from './api';
import { downloadExport, toQueryString } from './fileDownload';

export { ApiError };

export async function getPaymentsOverview() {
  const response = await request('/payments/overview');
  return response.data;
}

export async function getPayableInvoices() {
  const response = await request('/payments/payable-invoices');
  return response.data;
}

export async function recordPayment(payload) {
  const response = await request('/payments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return response.data;
}

/** Filters of the payment history, as query parameters. */
function paymentFilterParams({ dateFrom, dateTo, method, direction, q } = {}) {
  return { dateFrom, dateTo, method, direction, q };
}

/** Payment history: { data, pagination, summary }. */
export async function listPayments(filters = {}, { page = 1, limit = 10 } = {}) {
  const qs = toQueryString({ ...paymentFilterParams(filters), page, limit });
  return request(`/payments${qs}`);
}

/** Downloads the CSV of every payment matching `filters`. Returns { filename, count, truncated }. */
export function exportPaymentsCsv(filters = {}) {
  return downloadExport(`/payments/export${toQueryString(paymentFilterParams(filters))}`, 'paiements.csv');
}
