import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import worker from '../src/worker.js';
import { egyptianPhone } from '../src/auth.js';

const proxy = await getPlatformProxy({ persist: false });
const env = { DB: proxy.env.DB, SETUP_CODE: 'let-me-in' };
test.after(() => proxy.dispose());
const dir = new URL('../migrations/', import.meta.url);
for (const f of readdirSync(dir).sort())
  for (const sql of readFileSync(new URL(f, dir), 'utf8').replace(/^--.*$/gm, '').split(/;\s*\n/).filter((x) => x.trim())) await env.DB.prepare(sql).run();

function client() {
  let cookie = '';
  return async (method, path, body, headers = {}) => {
    const res = await worker.fetch(new Request('https://app.test' + path, { method, headers: { 'content-type': 'application/json', cookie, ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }), env);
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, ...(await res.json()) };
  };
}
const admin = client(), user = client(), other = client();
const me = { phone: '+20 101 234 5678', name: 'User', password: 'password1' };

test('Egyptian numbers only', () => {
  for (const ok of ['01012345678', '+201112345678', '00201212345678', '201512345678', '٠١٠١٢٣٤٥٦٧٨']) assert.match(egyptianPhone(ok), /^01\d{9}$/);
  for (const no of ['0101234567', '01312345678', '+14155550123', '0223456789', '', null]) assert.equal(egyptianPhone(no), null);
});
test('first admin needs the code and can only be made once', async () => {
  assert.equal((await admin('POST', '/api/setup', { code: 'x', phone: '01000000001', name: 'A', password: 'password1' })).status, 403);
  assert.equal((await admin('POST', '/api/setup', { code: 'let-me-in', phone: '01000000001', name: 'A', password: 'password1' })).status, 200);
  assert.equal((await other('POST', '/api/setup', { code: 'let-me-in', phone: '01000000002', name: 'B', password: 'password1' })).status, 409);
});
test('accounts wait for activation, then work, then can be banned', async () => {
  assert.equal((await user('POST', '/api/register', me)).status, 201);
  assert.equal((await user('POST', '/api/register', me)).status, 409);
  assert.equal((await user('POST', '/api/login', me)).code, 'pending');
  assert.equal((await user('GET', '/api/data')).status, 401);
  const u = (await admin('GET', '/api/admin/users?q=0101234')).users[0];
  assert.equal(u.hash, undefined);
  await admin('POST', `/api/admin/users/${u.id}/status`, { status: 'active' });
  assert.equal((await user('POST', '/api/login', me)).status, 200);
  assert.equal((await user('GET', '/api/admin/users')).status, 403);

  await admin('POST', `/api/admin/users/${u.id}/status`, { status: 'banned' });
  assert.equal((await user('GET', '/api/data')).status, 401);
  assert.equal((await user('POST', '/api/login', me)).code, 'banned');
  await admin('POST', `/api/admin/users/${u.id}/status`, { status: 'active' });

  const { password } = await admin('POST', `/api/admin/users/${u.id}/reset`);
  assert.equal((await user('POST', '/api/login', me)).status, 401);
  assert.equal((await user('POST', '/api/login', { ...me, password })).user.mustChange, true);
  assert.equal((await user('GET', '/api/data')).code, 'must_change');
  assert.equal((await user('POST', '/api/password', { current: password, next: 'password2' })).status, 200);
  assert.equal((await user('GET', '/api/data')).status, 200);
});
const rule = { id: 'testol', name: 'Testol', match: ['testol'], bands: [{ grp: 'By mouth', per: 'dose', lo: 1, hi: 2, freq: 'Daily', forms: ['tablet'] }], preg: { t1: 'ok', t2: 'ok', t3: 'ok', text: 'x' }, lact: { level: 'ok', text: 'x' }, sources: [{ t: 'a', u: 'https://example.com' }] };
const seen = async (c) => (await c('GET', '/api/data')).rules.find((r) => r.id === 'testol');
test('a dose reaches users only while approved, and editing withdraws it', async () => {
  assert.equal((await user('GET', '/api/data')).rules.length, 0, 'seeded doses start as drafts');
  assert.equal((await user('PUT', '/api/admin/rules/testol', { rule, isNew: true })).status, 403);
  assert.equal((await admin('PUT', '/api/admin/rules/testol', { rule, isNew: true })).status, 200);
  assert.equal(await seen(user), undefined);
  const draft = await seen(admin);
  assert.equal((await admin('POST', '/api/admin/rules/testol/approve', { version: 99 })).status, 409);
  assert.equal((await admin('POST', '/api/admin/rules/testol/approve', { version: draft.version })).status, 200);
  assert.ok(await seen(user));
  assert.equal((await admin('PUT', '/api/admin/rules/testol', { rule: { ...draft, bands: [] } })).status, 400);
  assert.equal((await admin('PUT', '/api/admin/rules/testol', { rule: draft })).status, 200);
  assert.equal(await seen(user), undefined);
});
test('protocols are private unless an admin publishes them', async () => {
  const p = { name: 'Cold', items: [{ k: 'i', v: 'paracetamol' }], shared: true };
  const { id } = await user('POST', '/api/protocols', p);
  const names = async (c) => (await c('GET', '/api/data')).protocols.map((x) => x.name);
  assert.ok((await names(user)).includes('Cold'));
  assert.ok(!(await names(admin)).includes('Cold'));
  assert.equal((await admin('PUT', `/api/protocols/${id}`, p)).status, 404);
  await admin('POST', '/api/protocols', { ...p, name: 'Shared' });
  assert.ok((await names(user)).includes('Shared'));
  assert.equal((await user('POST', '/api/protocols', { ...p, items: [] })).status, 400);
});
test('usage is counted per feature, and other sites are refused', async () => {
  await user('POST', '/api/events', { counts: { dose_check: 3, nonsense: 5 } });
  await user('POST', '/api/events', { counts: { dose_check: 2 } });
  const s = await admin('GET', '/api/admin/stats');
  assert.equal(s.features.find((f) => f.feature === 'dose_check').n, 5);
  assert.equal(s.features.some((f) => f.feature === 'nonsense'), false);
  assert.equal((await user('POST', '/api/events', {}, { origin: 'https://evil.test' })).status, 403);
});
test('repeated wrong passwords are slowed down', async () => {
  let last;
  for (let i = 0; i < 9; i++) last = await other('POST', '/api/login', { phone: me.phone, password: 'wrong' });
  assert.equal(last.status, 429);
});
