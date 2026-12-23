/**
 * Regression: sending a manual reminder crashed with
 * "inconsistent types deduced for parameter $5" (text versus character varying)
 * because the status parameter was used both as a VARCHAR column value and in
 * "CASE WHEN $5 = 'sent'". The parameter must have one explicit type.
 */
import { describe, it, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/config/pool.js';
import { createManualReminderLog } from '../src/modules/reminders/reminders.repository.js';

describe('createManualReminderLog', () => {
  afterEach(() => mock.restoreAll());

  it('gives the status parameter one explicit type everywhere it is used', async () => {
    const q = mock.method(pool, 'query', async () => ({ rows: [{ id: 'r1', status: 'sent' }] }));

    const row = await createManualReminderLog({
      companyId: 'c1',
      invoiceId: 'i1',
      recipientEmail: 'client@test.dz',
      status: 'sent',
    });

    assert.equal(row.id, 'r1');
    const [sql, params] = q.mock.calls[0].arguments;
    const uses = sql.match(/\$5(::\w+)?/g);
    assert.ok(uses.length >= 2, 'status is used for the column and for sent_at');
    assert.ok(uses.every((u) => u === '$5::varchar'), `every use of $5 is cast: ${uses.join(', ')}`);
    assert.equal(params[4], 'sent');
    assert.match(params[2], /^manual_\d+$/);
  });
});
