const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { app } = require('../dist/app');
const { env } = require('../dist/config/env');
const { pool } = require('../dist/db/pool');

let server;
let baseUrl;
let adminToken;
let coordinatorToken;
let adminEmail;

async function get(path, token) {
  return fetch(`${baseUrl}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

async function json(response) {
  return response.json();
}

test.before(async () => {
  const users = await pool.query(
    "SELECT user_id, role, email FROM users WHERE is_active = true AND role IN ('ADMIN', 'FIELD_COORDINATOR') ORDER BY role, created_at LIMIT 20",
  );
  const admin = users.rows.find((user) => user.role === 'ADMIN');
  const coordinator = users.rows.find((user) => user.role === 'FIELD_COORDINATOR');
  assert.ok(admin, 'Supabase needs one active administrator for authenticated integration checks');
  assert.ok(coordinator, 'Supabase needs one active field coordinator for role checks');
  adminEmail = admin.email;
  adminToken = jwt.sign({ role: admin.role }, env.accessSecret, { subject: admin.user_id, expiresIn: '5m' });
  coordinatorToken = jwt.sign({ role: coordinator.role }, env.accessSecret, { subject: coordinator.user_id, expiresIn: '5m' });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('health and authentication boundaries return the documented status codes', async () => {
  const health = await get('/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await json(health), { status: 'ok' });
  assert.equal((await get('/api/v1/session')).status, 401);
  assert.equal((await get('/api/v1/schools')).status, 401);
});

test('filtered school query returns a paged response for multiple filters', async () => {
  const response = await get('/api/v1/schools?page=1&page_size=10&search=__qa_no_match__&district=__qa_no_match__&verification_status=VERIFIED', adminToken);
  assert.equal(response.status, 200);
  const payload = await json(response);
  assert.deepEqual(payload.data, []);
  assert.equal(payload.total_count, 0);
  assert.equal(payload.page_size, 10);
});

test('filtered assessments and direct requirements keep list and count filters aligned', async () => {
  const assessments = await get('/api/v1/assessments?page=1&page_size=10&school_id=__qa_no_match__&status=DRAFT&search=__qa_no_match__', adminToken);
  assert.equal(assessments.status, 200);
  assert.deepEqual((await json(assessments)).data, []);

  const requirements = await get('/api/v1/direct-requirements?page=1&page_size=10&status=__qa_no_match__&urgency=__qa_no_match__&search=__qa_no_match__', adminToken);
  assert.equal(requirements.status, 200);
  assert.deepEqual((await json(requirements)).data, []);
});

test('admin and coordinator task lists use their respective role scopes', async () => {
  const adminList = await get('/api/v1/admin/tasks?page=1&page_size=10&status=Pending&priority=High', adminToken);
  assert.equal(adminList.status, 200);
  assert.ok(Array.isArray((await json(adminList)).data));

  const coordinatorList = await get('/api/v1/field-coordinator/tasks?page=1&page_size=10', coordinatorToken);
  assert.equal(coordinatorList.status, 200);
  assert.ok(Array.isArray((await json(coordinatorList)).data));
  assert.equal((await get('/api/v1/admin/tasks?page=1&page_size=10', coordinatorToken)).status, 403);
});

test('user search filters results and preserves the paged API shape', async () => {
  const query = new URLSearchParams({ page: '1', page_size: '10', search: adminEmail });
  const response = await get(`/api/v1/users?${query}`, adminToken);
  assert.equal(response.status, 200);
  const payload = await json(response);
  assert.equal(payload.total_count, 1);
  assert.equal(payload.data[0].email, adminEmail);
});

test('reports return compatible shapes and invalid pagination is a client error', async () => {
  const summary = await get('/api/v1/reports/summary', adminToken);
  assert.equal(summary.status, 200);
  const summaryPayload = await json(summary);
  assert.ok(Array.isArray(summaryPayload.open_by_priority));
  assert.ok(Array.isArray(summaryPayload.status_funnel));

  const coverage = await get('/api/v1/reports/coverage', adminToken);
  assert.equal(coverage.status, 200);
  const coveragePayload = await json(coverage);
  assert.equal(Number.isFinite(Number(coveragePayload.coverage_percent)), true);
  assert.equal(Number.isInteger(coveragePayload.verified_schools), true);
  assert.equal((await get('/api/v1/schools?page=0', adminToken)).status, 400);
});

test('school update rejects invalid payloads before writing', async () => {
  const response = await fetch(`${baseUrl}/api/v1/schools/not-a-school-id`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(response.status, 400);
  assert.equal((await json(response)).error.code, 'VALIDATION_ERROR');
});
