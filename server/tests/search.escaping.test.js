/**
 * Regression: typing "%" or "_" in a search box matched every invoice/contact,
 * because the text was put into ILIKE without escaping the wildcards.
 */
import { describe, it, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/config/pool.js';
import { containsPattern } from '../src/shared/sqlSearch.js';
import { buildInvoiceFilterWhereClause } from '../src/modules/invoices/invoices.repository.js';
import { contactsRepository } from '../src/modules/contacts/contacts.repository.js';

describe('search escaping', () => {
  afterEach(() => mock.restoreAll());

  it('escapes %, _ and backslash', () => {
    assert.equal(containsPattern('abc'), '%abc%');
    assert.equal(containsPattern('100%'), '%100\\%%');
    assert.equal(containsPattern('a_b'), '%a\\_b%');
    assert.equal(containsPattern('C:\\x'), '%C:\\\\x%');
  });

  it('invoice list search uses the escaped pattern', () => {
    const { params } = buildInvoiceFilterWhereClause({ companyId: 'c1', status: [], q: '%' });
    assert.equal(params.at(-1), '%\\%%');
  });

  it('contact list search uses the escaped pattern', async () => {
    const q = mock.method(pool, 'query', async () => ({ rows: [{ count: 0 }], rowCount: 0 }));
    await contactsRepository.list({ companyId: 'c1', type: 'all', q: '_', page: 1, limit: 10 }).catch(() => {});
    const params = q.mock.calls[0].arguments[1];
    assert.ok(params.includes('%\\_%'), JSON.stringify(params));
  });
});
