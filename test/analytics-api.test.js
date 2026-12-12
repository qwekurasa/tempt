const { test, after } = require('node:test');
const assert = require('node:assert/strict');

process.env.ADMIN_PASSWORD = 'analytics-api-test';
process.env.NO_RATE_LIMIT = '1';
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.VERCEL_ENV;
const app = require('../server');
const server = app.listen(0, '127.0.0.1');
after(() => new Promise(resolve => server.close(resolve)));

test('статистика закрыта паролем, просмотры сохраняются, админ/боты/preview не считаются', async () => {
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (url, opts) => fetch(base + url, opts);
  assert.equal((await request('/api/analytics')).status, 401);
  const login = await request('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: process.env.ADMIN_PASSWORD }) });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const summary = async () => (await request('/api/analytics?fresh', { headers: { cookie } })).json();
  assert.equal((await summary()).month, 0);
  await Promise.all(Array.from({ length: 24 }, async () => {
    assert.equal((await request('/api/analytics/view', { method: 'POST', headers: { 'User-Agent': 'Mozilla/5.0' } })).status, 204);
  }));
  assert.equal((await summary()).today, 24);
  await request('/api/analytics/view', { method: 'POST', headers: { cookie } });
  await request('/api/analytics/view', { method: 'POST', headers: { 'User-Agent': 'Googlebot' } });
  process.env.VERCEL_ENV = 'preview';
  await request('/api/analytics/view', { method: 'POST' });
  delete process.env.VERCEL_ENV;
  assert.equal((await request('/api/analytics/view', { method: 'POST', headers: { Origin: 'https://other.example' } })).status, 403);
  assert.equal((await request('/api/analytics/view', { method: 'POST', headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await summary()).today, 24);
  const response = await request('/api/analytics', { headers: { cookie } });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await response.json()).days.length, 30);
});
