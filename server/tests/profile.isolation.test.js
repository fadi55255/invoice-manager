/**
 * Isolation tests — a user cannot access or modify another user's profile.
 *
 * - /api/profile has no :id: whatever id a client sends, only the logged-in
 *   user (taken from the token) is read or written.
 * - /api/users (admin only) is scoped to the admin's company: a user of
 *   another company is "not found" (404) and never modified.
 * - Accountants and viewers cannot use /api/users at all (403).
 * - A deactivated account is refused even with a valid token (401).
 *
 * Tests run with real JWT tokens: the database is replaced by a mock of
 * pool.query (for the auth middleware) and of usersRepository.
 */
import { describe, it, before, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

const COMPANY_A = '00000000-0000-4000-8000-0000000000a0';
const COMPANY_B = '00000000-0000-4000-8000-0000000000b0';

const SARA = { id: '11111111-1111-4111-8111-1111111111a1', email: 'sara@atlas.dz', role: 'admin', company_id: COMPANY_A };
const KARIM = { id: '11111111-1111-4111-8111-1111111111a2', email: 'karim@atlas.dz', role: 'viewer', company_id: COMPANY_A };
const YACINE = { id: '11111111-1111-4111-8111-1111111111a3', email: 'yacine@atlas.dz', role: 'accountant', company_id: COMPANY_A };
const OMAR = { id: '22222222-2222-4222-8222-2222222222b1', email: 'omar@other.dz', role: 'admin', company_id: COMPANY_B };
const ALL = [SARA, KARIM, YACINE, OMAR];

let server;
let baseUrl;
let usersRepository;
let pool;
let env;
const deactivatedIds = new Set();

function profileOf(user) {
  return {
    ...user,
    username: user.email.split('@')[0],
    phone: '',
    membership_status: deactivatedIds.has(user.id) ? 'deactivated' : 'active',
    created_at: '2026-11-01T10:00:00.000Z',
    updated_at: '2026-11-01T10:00:00.000Z',
    last_login_at: null,
    deactivated_at: null,
  };
}

/** Fake DB for the auth middleware (SELECT ... FROM users WHERE id = $1) and activity logs. */
function mockDatabase() {
  mock.method(pool, 'query', async (sql, params = []) => {
    if (/FROM users WHERE id = \$1/.test(sql)) {
      const user = ALL.find((u) => u.id === params[0]);
      return user ? { rows: [profileOf(user)], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    return { rows: [], rowCount: 1 };
  });
  // Users of the requested company only — exactly like the real SQL filter.
  mock.method(usersRepository, 'findInCompany', async (companyId, id) => {
    const user = ALL.find((u) => u.id === id && u.company_id === companyId);
    return user ? profileOf(user) : null;
  });
  mock.method(usersRepository, 'findById', async (id) => {
    const user = ALL.find((u) => u.id === id);
    return user ? profileOf(user) : null;
  });
  mock.method(usersRepository, 'findCompanySummary', async (id) => ({ id, name: 'Company', identifier: 'BIZ-TEST' }));
  mock.method(usersRepository, 'countActiveAdmins', async () => 2);
}

function tokenFor(user) {
  return jwt.sign({ sub: user.id, email: user.email, role: user.role }, env.jwtSecret, { expiresIn: '1h' });
}

async function apiRequest(path, { as, method = 'GET', body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(as ? { Authorization: `Bearer ${tokenFor(as)}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json() };
}

describe('Isolation — a user cannot access or modify another user’s profile', () => {
  before(async () => {
    process.env.NODE_ENV = 'test';
    // Real tokens are used here, not the dev bypass.
    process.env.DEV_BYPASS_AUTH = 'false';

    const app = (await import('../src/app.js')).default;
    usersRepository = (await import('../src/modules/users/users.repository.js')).usersRepository;
    pool = (await import('../src/config/pool.js')).pool;
    env = (await import('../src/config/env.js')).env;

    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(() => {
    mock.restoreAll();
    deactivatedIds.clear();
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  describe('Profile API (/api/profile)', () => {
    it('requires authentication', async () => {
      mockDatabase();
      const res = await apiRequest('/api/profile');
      assert.equal(res.status, 401);
    });

    it('always returns the profile of the token owner', async () => {
      mockDatabase();

      const karim = await apiRequest('/api/profile', { as: KARIM });
      const sara = await apiRequest('/api/profile', { as: SARA });

      assert.equal(karim.body.data.id, KARIM.id);
      assert.equal(sara.body.data.id, SARA.id);
    });

    it("has no route to read another user's profile by id (GET /api/profile/:id -> 404)", async () => {
      mockDatabase();

      const res = await apiRequest(`/api/profile/${SARA.id}`, { as: KARIM });

      assert.equal(res.status, 404);
      assert.equal(JSON.stringify(res.body).includes(SARA.email), false, "Sara's data is not leaked");
    });

    it("has no route to modify another user's profile by id (PATCH /api/profile/:id -> 404)", async () => {
      mockDatabase();
      const update = mock.method(usersRepository, 'updateProfile', async () => null);

      const res = await apiRequest(`/api/profile/${SARA.id}`, {
        as: KARIM,
        method: 'PATCH',
        body: { username: 'Hacked' },
      });

      assert.equal(res.status, 404);
      assert.equal(update.mock.callCount(), 0);
    });

    it("an id in the body cannot redirect the update to another user's profile", async () => {
      mockDatabase();
      mock.method(usersRepository, 'findIdByEmail', async () => null);
      const update = mock.method(usersRepository, 'updateProfile', async (id, fields) => ({ ...profileOf(KARIM), ...fields }));

      const res = await apiRequest('/api/profile', {
        as: KARIM,
        method: 'PATCH',
        body: { id: SARA.id, user_id: SARA.id, username: 'Karim B', role: 'admin' },
      });

      assert.equal(res.status, 200);
      assert.equal(update.mock.callCount(), 1);
      const [id, fields] = update.mock.calls[0].arguments;
      assert.equal(id, KARIM.id, 'only my own row is updated');
      assert.deepEqual(fields, { username: 'Karim B' }, 'role cannot be changed from the profile');
    });

    it("cannot take another user's e-mail address", async () => {
      mockDatabase();
      mock.method(usersRepository, 'findIdByEmail', async (email) => ALL.find((u) => u.email === email)?.id ?? null);
      const update = mock.method(usersRepository, 'updateProfile', async () => null);

      const res = await apiRequest('/api/profile', { as: KARIM, method: 'PATCH', body: { email: SARA.email } });

      assert.equal(res.status, 409);
      assert.equal(update.mock.callCount(), 0);
    });

    it("the password change only touches the token owner's password", async () => {
      mockDatabase();
      const getHash = mock.method(usersRepository, 'getPasswordHash', async () => '$2a$04$invalidinvalidinvalidinvalidinvalidinvalidinvalidinval');
      const updatePassword = mock.method(usersRepository, 'updatePassword', async () => true);

      const res = await apiRequest('/api/profile/password', {
        as: KARIM,
        method: 'PATCH',
        body: { userId: SARA.id, currentPassword: 'whatever1', newPassword: 'newpassword123' },
      });

      assert.equal(res.status, 400);
      assert.equal(getHash.mock.calls[0].arguments[0], KARIM.id);
      assert.equal(updatePassword.mock.callCount(), 0);
    });

    it('a deactivated account is refused even with a valid token', async () => {
      mockDatabase();
      deactivatedIds.add(KARIM.id);

      const res = await apiRequest('/api/profile', { as: KARIM });

      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'ACCOUNT_DEACTIVATED');
    });
  });

  describe('Users API (/api/users) — only admins, only their own company', () => {
    const managementCalls = (target) => [
      ['GET', '/api/users', undefined],
      ['POST', '/api/users', { username: 'Nouveau', email: 'nouveau@atlas.dz', role: 'viewer' }],
      ['PATCH', `/api/users/${target.id}/role`, { role: 'admin' }],
      ['PATCH', `/api/users/${target.id}/deactivate`, undefined],
      ['PATCH', `/api/users/${target.id}/reactivate`, undefined],
    ];

    for (const actor of [KARIM, YACINE]) {
      for (const [method, path, body] of managementCalls(SARA)) {
        it(`${actor.role} gets 403 on ${method} ${path.replace(SARA.id, ':id')}`, async () => {
          mockDatabase();
          const updateRole = mock.method(usersRepository, 'updateRole', async () => null);
          const setStatus = mock.method(usersRepository, 'setStatus', async () => null);
          const create = mock.method(usersRepository, 'create', async () => null);

          const res = await apiRequest(path, { as: actor, method, body });

          assert.equal(res.status, 403);
          assert.equal(updateRole.mock.callCount() + setStatus.mock.callCount() + create.mock.callCount(), 0);
        });
      }
    }

    it("an admin cannot change the role of another company's user (404)", async () => {
      mockDatabase();
      const updateRole = mock.method(usersRepository, 'updateRole', async () => null);

      const res = await apiRequest(`/api/users/${OMAR.id}/role`, { as: SARA, method: 'PATCH', body: { role: 'viewer' } });

      assert.equal(res.status, 404);
      assert.equal(updateRole.mock.callCount(), 0);
      const findCall = usersRepository.findInCompany.mock.calls[0].arguments;
      assert.deepEqual(findCall, [COMPANY_A, OMAR.id], "the lookup uses the admin's company from the token");
    });

    it("an admin cannot deactivate or reactivate another company's user (404)", async () => {
      mockDatabase();
      const setStatus = mock.method(usersRepository, 'setStatus', async () => null);

      const deactivate = await apiRequest(`/api/users/${OMAR.id}/deactivate`, { as: SARA, method: 'PATCH' });
      const reactivate = await apiRequest(`/api/users/${OMAR.id}/reactivate`, { as: SARA, method: 'PATCH' });

      assert.equal(deactivate.status, 404);
      assert.equal(reactivate.status, 404);
      assert.equal(setStatus.mock.callCount(), 0);
    });

    it("the users list is read for the admin's own company only", async () => {
      mockDatabase();
      const list = mock.method(usersRepository, 'listByCompany', async (companyId) =>
        ALL.filter((u) => u.company_id === companyId).map(profileOf)
      );

      const res = await apiRequest('/api/users', { as: SARA });

      assert.equal(res.status, 200);
      assert.equal(list.mock.calls[0].arguments[0], COMPANY_A);
      assert.equal(res.body.data.some((u) => u.id === OMAR.id), false);
      assert.equal(JSON.stringify(res.body).includes('password'), false);
    });

    it('a created user always joins the admin’s company (company_id in the body is ignored)', async () => {
      mockDatabase();
      mock.method(usersRepository, 'findIdByEmail', async () => null);
      const create = mock.method(usersRepository, 'create', async (input) => ({
        ...profileOf({ id: '33333333-3333-4333-8333-333333333333', email: input.email, role: input.role, company_id: input.companyId }),
      }));

      const res = await apiRequest('/api/users', {
        as: SARA,
        method: 'POST',
        body: { username: 'Lina', email: 'lina@atlas.dz', role: 'viewer', company_id: COMPANY_B },
      });

      assert.equal(res.status, 201);
      assert.equal(create.mock.calls[0].arguments[0].companyId, COMPANY_A);
      assert.equal(typeof res.body.temporaryPassword, 'string');
    });

    it('an admin cannot deactivate their own account', async () => {
      mockDatabase();
      const setStatus = mock.method(usersRepository, 'setStatus', async () => null);

      const res = await apiRequest(`/api/users/${SARA.id}/deactivate`, { as: SARA, method: 'PATCH' });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'CANNOT_DEACTIVATE_SELF');
      assert.equal(setStatus.mock.callCount(), 0);
    });

    it('the last admin cannot be demoted', async () => {
      mockDatabase();
      mock.method(usersRepository, 'countActiveAdmins', async () => 1);
      const updateRole = mock.method(usersRepository, 'updateRole', async () => null);

      const res = await apiRequest(`/api/users/${SARA.id}/role`, { as: SARA, method: 'PATCH', body: { role: 'viewer' } });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'LAST_ADMIN');
      assert.equal(updateRole.mock.callCount(), 0);
    });

    it('an admin can change the role of a user of the same company', async () => {
      mockDatabase();
      const updateRole = mock.method(usersRepository, 'updateRole', async (companyId, id, role) => ({ ...profileOf(KARIM), role }));

      const res = await apiRequest(`/api/users/${KARIM.id}/role`, { as: SARA, method: 'PATCH', body: { role: 'accountant' } });

      assert.equal(res.status, 200);
      assert.deepEqual(updateRole.mock.calls[0].arguments, [COMPANY_A, KARIM.id, 'accountant']);
      assert.equal(res.body.data.role, 'accountant');
    });

    it('rejects an invalid user id with 400', async () => {
      mockDatabase();
      const res = await apiRequest('/api/users/not-a-uuid/deactivate', { as: SARA, method: 'PATCH' });
      assert.equal(res.status, 400);
    });
  });
});
