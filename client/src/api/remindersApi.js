import { request } from './api';

export async function fetchInvoiceReminders(invoiceId) {
  const res = await request(`/reminders/invoice/${invoiceId}`);
  return res.data;
}

export async function sendManualInvoiceReminder(invoiceId, message = '') {
  const res = await request(`/reminders/invoice/${invoiceId}`, {
    method: 'POST',
    body: JSON.stringify({ message }),
  });
  return res.data;
}