/**
 * fileDownload.js — Downloads a file (CSV export, …) from the API with the
 * user's token, then makes the browser save it.
 */
import { ApiError } from './api';

const configuredApiUrl = import.meta.env.VITE_API_URL?.replace(/\/$/, '');
const API_BASE = configuredApiUrl
  ? `${configuredApiUrl}${configuredApiUrl.endsWith('/api') ? '' : '/api'}`
  : '/api';

function authHeaders() {
  const token = localStorage.getItem('invoice_manager_token') || localStorage.getItem('token');
  return {
    'x-dev-role': import.meta.env.VITE_DEV_ROLE || 'admin',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/** Builds "?a=1&b=2" from an object, skipping empty values and "all". */
export function toQueryString(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    const text = Array.isArray(value) ? value.join(',') : String(value).trim();
    if (text && text !== 'all') search.set(key, text);
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

/** Reads the file name from Content-Disposition: attachment; filename="x.csv". */
function filenameFrom(response, fallback) {
  const header = response.headers.get('Content-Disposition') || '';
  const match = /filename="?([^";]+)"?/i.exec(header);
  return match ? match[1] : fallback;
}

/** Makes the browser save a Blob under `filename`. */
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * GETs `path` (e.g. "/invoices/export?status=paid"), saves the file and returns
 * { filename, count, truncated } (count / truncated come from X-Export-* headers).
 */
export async function downloadExport(path, fallbackName) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, { headers: authHeaders() });
  } catch {
    throw new ApiError(0, 'Impossible de joindre le serveur. Vérifiez qu’il est démarré.');
  }

  if (!response.ok) {
    let payload = {};
    try {
      payload = await response.json();
    } catch {
      // not JSON
    }
    if (response.status === 401) {
      localStorage.removeItem('invoice_manager_token');
      window.dispatchEvent(new Event('invoice-manager:unauthorized'));
    }
    throw new ApiError(
      response.status,
      payload.error?.message || `L’export a échoué (erreur ${response.status}).`,
      payload.error?.code,
      payload.error?.details
    );
  }

  const blob = await response.blob();
  const filename = filenameFrom(response, fallbackName);
  saveBlob(blob, filename);
  const count = Number(response.headers.get('X-Export-Count'));
  return {
    filename,
    count: Number.isFinite(count) ? count : null,
    truncated: response.headers.get('X-Export-Truncated') === 'true',
  };
}
