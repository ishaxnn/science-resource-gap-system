const test = require('node:test');
const assert = require('node:assert/strict');
const { closeCompletedRequirements } = require('../../dist/jobs/auto-close');

test('automatic closure skips work when another API instance owns the PostgreSQL advisory lock', async () => {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows: [{ acquired: false }] };
    },
  };

  await closeCompletedRequirements(client, 14);

  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /pg_try_advisory_xact_lock/);
});

test('automatic closure queries only overdue completed requirements after acquiring the lock', async () => {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('pg_try_advisory_xact_lock')) return { rows: [{ acquired: true }] };
      return { rows: [] };
    },
  };

  await closeCompletedRequirements(client, 14);

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].params, [14]);
  assert.match(calls[1].sql, /status = 'COMPLETED'/);
  assert.match(calls[1].sql, /FOR UPDATE SKIP LOCKED/);
});
