const configuredApiUrl = import.meta.env.VITE_API_URL?.replace(/\/$/, '');
const API_BASE = configuredApiUrl
  ? `${configuredApiUrl}${configuredApiUrl.endsWith('/api') ? '' : '/api'}`
  : '/api';
const DEV_ROLE = import.meta.env.VITE_DEV_ROLE || 'admin';

export class ApiError extends Error {
  constructor(status, message, code, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function sendRequest(path, init = {}) {
  const token =
    localStorage.getItem('invoice_manager_token') ||
    localStorage.getItem('token');

  const headers = {
    ...(typeof FormData !== 'undefined' && init.body instanceof FormData
      ? {}
      : { 'Content-Type': 'application/json' }),
    'x-dev-role': DEV_ROLE,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(init.headers || {}),
  };

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    let payload = {};
    try {
      payload = await res.json();
    } catch {
      // ignore non-json error response
    }
    if (res.status === 401) {
      localStorage.removeItem('invoice_manager_token');
      window.dispatchEvent(new Event('invoice-manager:unauthorized'));
    }
    throw new ApiError(
      res.status,
      payload.error?.message || `Erreur HTTP ${res.status}`,
      payload.error?.code,
      payload.error?.details
    );
  }

  return res;
}

export async function request(path, init = {}) {
  const response = await sendRequest(path, init);
  return response.json();
}

export async function requestBlob(path, init = {}) {
  const response = await sendRequest(path, init);
  return response.blob();
}

function buildQueryString(params = {}) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value));
    }
  });
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

export const api = {
  async login(email, password) {
    return request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },
  async register(values) {
    return request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(values),
    });
  },
  async getCurrentUser() {
    return request('/auth/me');
  },
  async logout() {
    return request('/auth/logout', { method: 'POST' });
  },

  // --- Company & membership (/api/business) ---
  async getBusiness() {
    const result = await request('/business/me');
    return result.data;
  },
  async updateBusiness(values) {
    const result = await request('/business/me', {
      method: 'PATCH',
      body: JSON.stringify(values),
    });
    return result.data;
  },
  async listMembers() {
    const result = await request('/business/members');
    return result.data;
  },
  async approveMembership(userId, role) {
    const result = await request(`/business/requests/${userId}/approve`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    return result.data;
  },
  async rejectMembership(userId) {
    const result = await request(`/business/requests/${userId}/reject`, {
      method: 'PATCH',
    });
    return result.data;
  },
  async changeMemberRole(userId, role) {
    const result = await request(`/business/members/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    return result.data;
  },
  async removeMember(userId) {
    const result = await request(`/business/members/${userId}`, {
      method: 'DELETE',
    });
    return result.data;
  },
  async leaveBusiness() {
    const result = await request('/business/leave', { method: 'POST' });
    return result.data;
  },

  // --- Users screen (/api/users, admin only) ---
  async listUsers() {
    const result = await request('/users');
    return result.data;
  },
  /** Returns { data: user, temporaryPassword } (temporaryPassword is null if one was chosen). */
  async createUser(values) {
    return request('/users', { method: 'POST', body: JSON.stringify(values) });
  },
  async changeUserRole(userId, role) {
    const result = await request(`/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    return result.data;
  },
  async deactivateUser(userId) {
    const result = await request(`/users/${userId}/deactivate`, { method: 'PATCH' });
    return result.data;
  },
  async reactivateUser(userId) {
    const result = await request(`/users/${userId}/reactivate`, { method: 'PATCH' });
    return result.data;
  },

  // --- Own profile (/api/profile) ---
  async getProfile() {
    const result = await request('/profile');
    return result.data;
  },
  async updateProfile(values) {
    const result = await request('/profile', {
      method: 'PATCH',
      body: JSON.stringify(values),
    });
    return result.data;
  },
  async changePassword(currentPassword, newPassword) {
    return request('/profile/password', {
      method: 'PATCH',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },
  async checkHealth() {
    try {
      const res = await request('/health');
      return res.status === 'ok';
    } catch {
      return false;
    }
  },

  /**
   * Fetches contacts from the backend filter API with type, archived, city, search, and pagination.
   * Returns { data, pagination, counts, cities }.
   */
  async getContacts({
    type = 'all',
    archived = 'false',
    city,
    q,
    page = 1,
    limit = 100,
  } = {}) {
    const qs = buildQueryString({
      type,
      archived,
      city: city && city !== 'all' ? city : undefined,
      q: q?.trim() || undefined,
      page,
      limit,
    });
    return request(`/contacts${qs}`);
  },

  async getContactById(id) {
    const res = await request(`/contacts/${id}`);
    return res.data;
  },

  async listContacts() {
    const contacts = [];
    let page = 1;

    while (true) {
      const res = await request(
        `/contacts?archived=false&type=all&limit=100&page=${page}`
      );
      contacts.push(...res.data);
      if (page >= res.pagination.totalPages) return contacts;
      page += 1;
    }
  },

  async createContact(values) {
    const res = await request('/contacts', {
      method: 'POST',
      body: JSON.stringify(values),
    });
    return res.data;
  },

  async updateContact(id, values) {
    const res = await request(`/contacts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(values),
    });
    return res.data;
  },

  async archiveContact(id) {
    const res = await request(`/contacts/${id}/archive`, {
      method: 'PATCH',
    });
    return res.data;
  },

  async restoreContact(id) {
    const res = await request(`/contacts/${id}/restore`, {
      method: 'PATCH',
    });
    return res.data;
  },

  async listInvoices(filters = {}) {
    const qs = buildQueryString({ limit: 100, ...filters });
    const res = await request(`/invoices${qs}`);
    return res.data;
  },
};
