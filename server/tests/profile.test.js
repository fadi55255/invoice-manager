/**
 * Profile API (/api/profile) — viewing and updating your own information.
 * Uses the local auth bypass (DEV_BYPASS_AUTH=true): the logged-in user is the
 * dev user below. The database is replaced by mocks of usersRepository.
 */
import { describe, it, before, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';

const COMPANY_ID = '00000000-0000-4000-8000-0000000000c0';
const ME_ID = '00000000-0000-4000-8000-000000000001'; // dev bypass user

const myProfile = {
  id: ME_ID,
  company_id: COMPANY_ID,
  username: 'Sara Benali',
  email: 'sara@masociete.dz',
  phone: '',
  role: 'admin',
  membership_status: 'active',
  created_at: '2026-11-01T10:00:00.000Z',
  updated_at: '2026-11-01T10:00:00.000Z',
  last_login_at: null,
  deactivated_at: null,
};
const company = { id: COMPANY_ID, name: 'Atlas Conseil SARL', identifier: 'BIZ-ATLAS1' };

let server;
let baseUrl;
let usersRepository;
let pool;

async function apiRequest(path, { method = 'GET', role = 'admin', body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-dev-role': role },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json() };
}

describe('Profile API — view and update own information (/api/profile)', () => {
  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DEV_BYPASS_AUTH = 'true';
    process.env.DEV_COMPANY_ID = COMPANY_ID;

    const app = (await import('../src/app.js')).default;
    usersRepository = (await import('../src/modules/users/users.repository.js')).usersRepository;
    pool = (await import('../src/config/pool.js')).pool;

    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(() => mock.restoreAll());

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  /** Activity logs go to the DB: silence them in every test. */
  function mockActivityLog() {
    return mock.method(pool, 'query', async () => ({ rows: [], rowCount: 1 }));
  }

  describe('GET /api/profile', () => {
    for (const role of ['admin', 'accountant', 'viewer']) {
      it(`returns my own profile with my company (${role})`, async () => {
        const findById = mock.method(usersRepository, 'findById', async () => ({ ...myProfile, role }));
        mock.method(usersRepository, 'findCompanySummary', async () => company);

        const res = await apiRequest('/api/profile', { role });

        assert.equal(res.status, 200);
        assert.equal(res.body.data.id, ME_ID);
        assert.equal(res.body.data.email, 'sara@masociete.dz');
        assert.deepEqual(res.body.data.company, company);
        assert.equal(findById.mock.calls[0].arguments[0], ME_ID, 'reads the logged-in user only');
      });
    }

    it('never returns the password hash', async () => {
      mock.method(usersRepository, 'findById', async () => myProfile);
      mock.method(usersRepository, 'findCompanySummary', async () => company);

      const res = await apiRequest('/api/profile');

      assert.equal(res.status, 200);
      assert.equal('password_hash' in res.body.data, false);
      assert.equal(JSON.stringify(res.body).includes('password'), false);
    });

    it('returns 404 if my account no longer exists', async () => {
      mock.method(usersRepository, 'findById', async () => null);

      const res = await apiRequest('/api/profile');

      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, 'USER_NOT_FOUND');
    });
  });

  describe('PATCH /api/profile', () => {
    it('updates my username, e-mail and phone (trimmed, e-mail lowercased)', async () => {
      mockActivityLog();
      mock.method(usersRepository, 'findIdByEmail', async () => null);
      const update = mock.method(usersRepository, 'updateProfile', async (_id, fields) => ({ ...myProfile, ...fields }));
      mock.method(usersRepository, 'findCompanySummary', async () => company);

      const res = await apiRequest('/api/profile', {
        method: 'PATCH',
        role: 'viewer',
        body: { username: '  Sara Haddad ', email: ' SARA.H@Atlas.DZ ', phone: '+213 555 12 34 56' },
      });

      assert.equal(res.status, 200);
      const [id, fields] = update.mock.calls[0].arguments;
      assert.equal(id, ME_ID);
      assert.deepEqual(fields, { username: 'Sara Haddad', email: 'sara.h@atlas.dz', phone: '+213 555 12 34 56' });
      assert.equal(res.body.data.username, 'Sara Haddad');
      assert.equal(res.body.data.email, 'sara.h@atlas.dz');
    });

    it('accepts a partial update (phone only)', async () => {
      mockActivityLog();
      const findIdByEmail = mock.method(usersRepository, 'findIdByEmail', async () => null);
      const update = mock.method(usersRepository, 'updateProfile', async (_id, fields) => ({ ...myProfile, ...fields }));
      mock.method(usersRepository, 'findCompanySummary', async () => company);

      const res = await apiRequest('/api/profile', { method: 'PATCH', body: { phone: '0555 00 11 22' } });

      assert.equal(res.status, 200);
      assert.deepEqual(update.mock.calls[0].arguments[1], { phone: '0555 00 11 22' });
      assert.equal(findIdByEmail.mock.callCount(), 0, 'no e-mail check when e-mail is unchanged');
    });

    it('ignores role, company_id, membership_status and id sent in the body', async () => {
      mockActivityLog();
      mock.method(usersRepository, 'findIdByEmail', async () => null);
      const update = mock.method(usersRepository, 'updateProfile', async (_id, fields) => ({ ...myProfile, ...fields }));
      mock.method(usersRepository, 'findCompanySummary', async () => company);

      const res = await apiRequest('/api/profile', {
        method: 'PATCH',
        role: 'viewer',
        body: {
          username: 'Sara',
          role: 'admin',
          company_id: '99999999-9999-4999-8999-999999999999',
          membership_status: 'active',
          id: '22222222-2222-4222-8222-222222222222',
        },
      });

      assert.equal(res.status, 200);
      const [id, fields] = update.mock.calls[0].arguments;
      assert.equal(id, ME_ID);
      assert.deepEqual(fields, { username: 'Sara' });
    });

    const invalidBodies = [
      ['an empty body', {}, null],
      ['a too short username', { username: 'S' }, 'username'],
      ['an invalid e-mail', { email: 'pas-un-email' }, 'email'],
      ['an empty e-mail', { email: '' }, 'email'],
      ['letters in the phone', { phone: 'abc' }, 'phone'],
      ['a too long phone', { phone: '1'.repeat(51) }, 'phone'],
    ];
    for (const [label, body, field] of invalidBodies) {
      it(`rejects ${label} with 400 and does not save`, async () => {
        const update = mock.method(usersRepository, 'updateProfile', async () => myProfile);

        const res = await apiRequest('/api/profile', { method: 'PATCH', body });

        assert.equal(res.status, 400);
        assert.equal(res.body.error.code, 'VALIDATION_ERROR');
        if (field) assert.ok(res.body.error.details?.[field], `error detail for ${field}`);
        assert.equal(update.mock.callCount(), 0);
      });
    }

    it('rejects an e-mail already used by another account with 409', async () => {
      const findIdByEmail = mock.method(usersRepository, 'findIdByEmail', async () => '33333333-3333-4333-8333-333333333333');
      const update = mock.method(usersRepository, 'updateProfile', async () => myProfile);

      const res = await apiRequest('/api/profile', { method: 'PATCH', body: { email: 'karim@atlas.dz' } });

      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, 'EMAIL_ALREADY_USED');
      assert.ok(res.body.error.details.email);
      assert.deepEqual(findIdByEmail.mock.calls[0].arguments, ['karim@atlas.dz', ME_ID], 'my own e-mail is excluded');
      assert.equal(update.mock.callCount(), 0);
    });
  });

  describe('PATCH /api/profile/password', () => {
    it('changes my password when the current one is correct', async () => {
      mockActivityLog();
      const hash = await bcrypt.hash('password123', 4);
      mock.method(usersRepository, 'getPasswordHash', async () => hash);
      const updatePassword = mock.method(usersRepository, 'updatePassword', async () => true);

      const res = await apiRequest('/api/profile/password', {
        method: 'PATCH',
        body: { currentPassword: 'password123', newPassword: 'newpassword456' },
      });

      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      const [id, newHash] = updatePassword.mock.calls[0].arguments;
      assert.equal(id, ME_ID);
      assert.equal(await bcrypt.compare('newpassword456', newHash), true, 'new password is stored hashed');
    });

    it('refuses a wrong current password with 400', async () => {
      mock.method(usersRepository, 'getPasswordHash', async () => bcrypt.hash('password123', 4));
      const updatePassword = mock.method(usersRepository, 'updatePassword', async () => true);

      const res = await apiRequest('/api/profile/password', {
        method: 'PATCH',
        body: { currentPassword: 'wrong-password', newPassword: 'newpassword456' },
      });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'WRONG_PASSWORD');
      assert.ok(res.body.error.details.currentPassword);
      assert.equal(updatePassword.mock.callCount(), 0);
    });

    it('refuses a too short new password or the same password', async () => {
      const updatePassword = mock.method(usersRepository, 'updatePassword', async () => true);

      const short = await apiRequest('/api/profile/password', {
        method: 'PATCH',
        body: { currentPassword: 'password123', newPassword: 'short' },
      });
      const same = await apiRequest('/api/profile/password', {
        method: 'PATCH',
        body: { currentPassword: 'password123', newPassword: 'password123' },
      });

      assert.equal(short.status, 400);
      assert.ok(short.body.error.details.newPassword);
      assert.equal(same.status, 400);
      assert.ok(same.body.error.details.newPassword);
      assert.equal(updatePassword.mock.callCount(), 0);
    });
  });
});
