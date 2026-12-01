// Member 5 API helpers. Self-contained (same base URL / token / dev-role headers as the main api file).
const API_BASE = import.meta.env.VITE_API_URL?.replace(/\/$/, '') || '/api';
const DEV_ROLE = import.meta.env.VITE_DEV_ROLE || 'admin';

const headers = () => {
  const token = localStorage.getItem('invoice_manager_token') || localStorage.getItem('token');
  return { 'x-dev-role': DEV_ROLE, ...(token ? { Authorization: `Bearer ${token}` } : {}) };
};

async function failure(res) {
  let message = `Erreur HTTP ${res.status}`;
  let details;
  try {
    const payload = await res.json();
    message = payload.error?.message || message;
    details = payload.error?.details;
  } catch { /* not json */ }
  const err = new Error(message);
  err.status = res.status;
  err.details = details;
  return err;
}

export async function fetchInvoiceEditor(id) {
  const res = await fetch(`${API_BASE}/invoices/${id}/editor`, { headers: headers() });
  if (!res.ok) throw await failure(res);
  return (await res.json()).data; // { invoice, contacts }
}

export async function updateDraft(id, values) {
  const res = await fetch(`${API_BASE}/invoices/${id}/draft`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...headers() },
    body: JSON.stringify(values),
  });
  if (!res.ok) throw await failure(res);
  return (await res.json()).data;
}

export async function deleteDraft(id) {
  const res = await fetch(`${API_BASE}/invoices/${id}/draft`, { method: 'DELETE', headers: headers() });
  if (!res.ok) throw await failure(res);
}

// Returns a blob URL usable in an <iframe> (preview) or an <a download>.
export async function fetchInvoicePdfUrl(id) {
  const res = await fetch(`${API_BASE}/invoices/${id}/pdf`, { headers: headers() });
  if (!res.ok) throw await failure(res);
  return URL.createObjectURL(await res.blob());
}