import { describe, it, before, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

const COMPANY_ID = '00000000-0000-4000-8000-0000000000c0';
const SAMPLE_UUID = '11111111-1111-4111-8111-111111111101';

const sampleContact = {
  id: SAMPLE_UUID,
  type: 'client',
  name: 'Boulangerie El Amel',
  email: 'client1@example.dz',
  phone: '0555 12 34 56',
  nif: '001216098765432',
  address: '14 Rue Didouche Mourad',
  city: 'Alger',
  postalCode: '16000',
  invoiceCount: 3,
  archived: false,
  archivedAt: null,
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-01T10:00:00.000Z',
};

let app;
let server;
let baseUrl;
let contactsRepository;
let pool;

function emptyContactsList(data = []) {
  return {
    data,
    pagination: { page: 1, limit: 50, total: data.length, totalPages: 1 },
    counts: { all: 6, client: 4, fournisseur: 2, archived: 1 },
    cities: ['Alger', 'Blida', 'Oran'],
  };
}

async function apiRequest(path, { method = 'GET', role = 'admin', body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-dev-role': role,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const parsed = await res.json();
  return { status: res.status, body: parsed };
}

describe('Contacts API & Type Filtering (/api/contacts)', () => {
  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DEV_BYPASS_AUTH = 'true';
    process.env.DEV_COMPANY_ID = COMPANY_ID;

    const appMod = await import('../src/app.js');
    const repoMod = await import('../src/modules/contacts/contacts.repository.js');
    const poolMod = await import('../src/config/pool.js');

    app = appMod.default;
    contactsRepository = repoMod.contactsRepository;
    pool = poolMod.pool;

    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterEach(() => {
    mock.restoreAll();
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  // -------------------------------------------------------------------------
  // Contact Type Filtering (All, Customers, Suppliers)
  // -------------------------------------------------------------------------
  describe('Contact type filtering (GET /api/contacts)', () => {
    it('defaults to type="all" when type query param is omitted', async () => {
      const listMock = mock.method(contactsRepository, 'list', async () =>
        emptyContactsList([sampleContact])
      );

      const res = await apiRequest('/api/contacts', { role: 'viewer' });

      assert.equal(res.status, 200);
      assert.equal(listMock.mock.callCount(), 1);
      const filters = listMock.mock.calls[0].arguments[0];
      assert.equal(filters.type, 'all');
      assert.equal(filters.archived, 'false');
      assert.equal(filters.companyId, COMPANY_ID);
    });

    it('filters Customers using "client", "customer", and "customers"', async () => {
      const listMock = mock.method(contactsRepository, 'list', async () =>
        emptyContactsList([sampleContact])
      );

      for (const param of ['client', 'customer', 'customers', 'clients']) {
        const res = await apiRequest(`/api/contacts?type=${param}`, { role: 'viewer' });
        assert.equal(res.status, 200);
      }

      assert.equal(listMock.mock.callCount(), 4);
      for (const call of listMock.mock.calls) {
        assert.equal(call.arguments[0].type, 'client');
      }
    });

    it('filters Suppliers using "fournisseur", "supplier", and "suppliers"', async () => {
      const listMock = mock.method(contactsRepository, 'list', async () =>
        emptyContactsList()
      );

      for (const param of ['fournisseur', 'supplier', 'suppliers', 'fournisseurs']) {
        const res = await apiRequest(`/api/contacts?type=${param}`, { role: 'viewer' });
        assert.equal(res.status, 200);
      }

      assert.equal(listMock.mock.callCount(), 4);
      for (const call of listMock.mock.calls) {
        assert.equal(call.arguments[0].type, 'fournisseur');
      }
    });

    it('combines contact type filter with city, search, and archived state', async () => {
      const listMock = mock.method(contactsRepository, 'list', async () =>
        emptyContactsList([sampleContact])
      );

      const res = await apiRequest(
        '/api/contacts?type=customer&city=Alger&q=Amel&archived=false',
        { role: 'viewer' }
      );

      assert.equal(res.status, 200);
      const filters = listMock.mock.calls[0].arguments[0];
      assert.equal(filters.type, 'client');
      assert.equal(filters.city, 'Alger');
      assert.equal(filters.q, 'Amel');
      assert.equal(filters.archived, 'false');
    });

    it('rejects invalid contact type with 400 VALIDATION_ERROR', async () => {
      const res = await apiRequest('/api/contacts?type=partner', { role: 'viewer' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    });
  });

  // -------------------------------------------------------------------------
  // Contacts CRUD & RBAC
  // -------------------------------------------------------------------------
  describe('Contacts CRUD & RBAC', () => {
    it('creates a contact when payload is valid (POST /api/contacts)', async () => {
      mock.method(pool, 'query', async () => ({ rows: [], rowCount: 0 }));
      mock.method(contactsRepository, 'findActiveByEmail', async () => null);
      const createMock = mock.method(
        contactsRepository,
        'create',
        async () => sampleContact
      );

      const res = await apiRequest('/api/contacts', {
        method: 'POST',
        role: 'accountant',
        body: {
          type: 'client',
          name: 'Boulangerie El Amel',
          email: 'client1@example.dz',
          phone: '0555 12 34 56',
          city: 'Alger',
        },
      });

      assert.equal(res.status, 201);
      assert.equal(res.body.data.name, 'Boulangerie El Amel');
      assert.equal(createMock.mock.callCount(), 1);
    });

    it('rejects contact creation when required name is missing', async () => {
      const res = await apiRequest('/api/contacts', {
        method: 'POST',
        role: 'admin',
        body: {
          type: 'client',
          name: '',
          email: 'client1@example.dz',
        },
      });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.equal(res.body.error.details.name, 'Le nom est obligatoire.');
    });

    it('forbids viewer role from creating a contact', async () => {
      const res = await apiRequest('/api/contacts', {
        method: 'POST',
        role: 'viewer',
        body: {
          type: 'client',
          name: 'Test SARL',
          email: 'test@example.dz',
        },
      });

      assert.equal(res.status, 403);
      assert.equal(res.body.error.code, 'FORBIDDEN');
    });

    it('edits an existing contact (PATCH /api/contacts/:id)', async () => {
      mock.method(pool, 'query', async () => ({ rows: [], rowCount: 0 }));
      mock.method(contactsRepository, 'findById', async () => sampleContact);
      mock.method(contactsRepository, 'update', async () => ({
        ...sampleContact,
        city: 'Oran',
      }));

      const res = await apiRequest(`/api/contacts/${SAMPLE_UUID}`, {
        method: 'PATCH',
        role: 'accountant',
        body: { city: 'Oran' },
      });

      assert.equal(res.status, 200);
      assert.equal(res.body.data.city, 'Oran');
    });

    it('returns 409 when creating a duplicate active email', async () => {
      mock.method(contactsRepository, 'findActiveByEmail', async () => ({
        id: SAMPLE_UUID,
      }));

      const res = await apiRequest('/api/contacts', {
        method: 'POST',
        role: 'admin',
        body: {
          type: 'client',
          name: 'Duplicate',
          email: 'client1@example.dz',
        },
      });

      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, 'DUPLICATE_EMAIL');
    });
  });
});
