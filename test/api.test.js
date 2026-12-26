const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server');

test('auth, roles, validation and CRUD', async t => {
  const server = createApp(':memory:').listen(0);
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}/api`;
  const call = (url, method = 'GET', body, cookie = '') =>
    fetch(`${base}/${url}`, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const login = async (role, password) =>
    (await call('login', 'POST', { email: `${role}@example.com`, password })).headers.get('set-cookie').split(';')[0];

  assert.equal((await call('employees')).status, 401);
  const admin = await login('admin', process.env.ADMIN_PASSWORD || 'Admin@123');
  const viewer = await login('viewer', 'Viewer@123');
  const person = { name: 'Test User', email: 't@example.com', department: 'Design', title: 'Designer', salary: 1, joined: '2026-01-01', status: 'Active' };

  assert.equal((await call('employees', 'POST', person, viewer)).status, 403);
  assert.equal((await call('employees', 'POST', { ...person, email: 'bad' }, admin)).status, 400);
  const created = await call('employees', 'POST', person, admin);
  assert.equal(created.status, 201);
  assert.equal((await call('employees', 'POST', person, admin)).status, 409);
  const list = await (await call('employees?search=Test', 'GET', undefined, viewer)).json();
  assert.equal(list.total, 1);
  assert.equal(list.rows[0].salary, undefined);
  const { id } = await created.json();
  assert.equal((await call(`employees/${id}`, 'DELETE', undefined, admin)).status, 204);
});
