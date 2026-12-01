const API_BASE =
  import.meta.env.VITE_API_URL?.replace(/\/$/, '') || '/api';
const DEV_ROLE = import.meta.env.VITE_DEV_ROLE || 'admin';

export class ApiError extends Error {
  constructor(status, message, code, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request(path, init = {}) {
  const token =
    localStorage.getItem('invoice_manager_token') ||
    localStorage.getItem('token');

  const headers = {
    'Content-Type': 'application/json',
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

  return res.json();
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
  async checkHealth() {
    try {
      const res = await request('/health');
      return res.status === 'ok';
    } catch {
      return false;
    }
  },

  async listContacts() {
    const res = await request('/contacts?archived=all&limit=100');
    return res.data;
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

  async listInvoices() {
    const res = await request('/invoices?limit=100');
    return res.data;
  },
};
