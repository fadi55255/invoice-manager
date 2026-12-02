import { ApiError, request } from './api';

// Calls to the invoices API (server/src/modules/invoices/invoices.routes.js).
//
// By default requests go to the same address as the page ("/api/invoices"),
// which works when Vite forwards "/api" to http://localhost:5000 (see vite.config.js).
// To call the server directly instead, create client/.env.development with:
//   VITE_API_URL=http://localhost:5000
// (the server must then allow requests from http://localhost:5173, i.e. CORS).

export { ApiError };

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

/** Returns the first 100 invoices; list pagination is handled in the UI. */
export function listInvoices() {
  return invoiceRequest('/invoices?limit=100');
}

/** Turns any error into a message the user can read. */
export function describeApiError(error) {
  if (error instanceof ApiError) {
    const details = Object.values(error.details || {}).filter(Boolean).join(' ');
    return [error.message, details].filter(Boolean).join(' ');
  }
  return 'Impossible de joindre le serveur. Vérifiez qu’il est démarré.';
}