import { request, ApiError } from './api';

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
