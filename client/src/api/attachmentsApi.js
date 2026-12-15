import { request, requestBlob } from './api';

export async function listInvoiceAttachments(invoiceId) {
  const response = await request(`/invoices/${invoiceId}/attachments`);
  return response.data;
}

export async function uploadInvoiceAttachment(invoiceId, file) {
  const formData = new FormData();
  formData.append('file', file);
  const response = await request(`/invoices/${invoiceId}/attachments`, {
    method: 'POST',
    body: formData,
  });
  return response.data;
}

export function downloadInvoiceAttachment(attachmentId) {
  return requestBlob(`/attachments/${attachmentId}/download`);
}

export async function deleteInvoiceAttachment(attachmentId) {
  const response = await request(`/attachments/${attachmentId}`, {
    method: 'DELETE',
  });
  return response.data;
}
