import { validateRule } from '../public/engine.js';
import { egyptianPhone, hashPassword, newToken, sameText, sha256, temporaryPassword } from './auth.js';

const SESSION_DAYS = 30;
const DAY = 86400000;
export const FEATURES = ['dose_check', 'drug_search', 'drug_details', 'protocol_use', 'protocol_create', 'app_open'];

class Fail extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const text = (v, max, what, required = true) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) throw new Fail(400, `${what} is missing`);
  if (s.length > max) throw new Fail(400, `${what} is too long`);
  return s;
};
const password = (v) => {
  if (typeof v !== 'string' || v.length < 8) throw new Fail(400, 'Use a password of at least 8 characters');
  if (v.length > 200) throw new Fail(400, 'Password is too long');
  return v;
};
const cairoDay = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(ms);
const cookie = (value, maxAge) => `session=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
const publicUser = (u) => ({ id: u.id, name: u.name, phone: u.phone, pharmacy: u.pharmacy, role: u.role, mustChange: !!u.must_change });

async function throttle(db, key, limit) {
  const now = Date.now();
  const row = await db
    .prepare(
      `INSERT INTO attempts (key, count, reset_at) VALUES (?1, 1, ?2)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN reset_at < ?3 THEN 1 ELSE count + 1 END,
         reset_at = CASE WHEN reset_at < ?3 THEN ?2 ELSE reset_at END
       RETURNING count`,
    )
    .bind(key, now + 15 * 60000, now)
    .first();
  if (row.count > limit) throw new Fail(429, 'Too many attempts. Try again in 15 minutes.');
}

async function startSession(db, userId) {
  const token = newToken();
  const now = Date.now();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    db.prepare('DELETE FROM attempts WHERE reset_at < ?').bind(now),
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(token), userId, now + SESSION_DAYS * DAY),
  ]);
  return cookie(token, SESSION_DAYS * 86400);
}

const readToken = (req) => (req.headers.get('cookie') || '').match(/(?:^|;\s*)session=([\w-]+)/)?.[1];

async function currentUser(req, db) {
  const token = readToken(req);
  if (!token) return null;
  const user = await db
    .prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
    .bind(await sha256(token), Date.now())
    .first();
  if (!user || user.status !== 'active') return null;
  if (!user.last_seen || Date.now() - user.last_seen > 3600000) await db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').bind(Date.now(), user.id).run();
  return user;
}

const ruleRow = (r) => ({ ...JSON.parse(r.data), status: r.status, version: r.version, approvedAt: r.approved_at });

function protocolBody(b) {
  const items = Array.isArray(b.items) ? b.items : [];
  if (!items.length) throw new Fail(400, 'Add at least one ingredient');
  if (items.length > 20) throw new Fail(400, 'A protocol can hold up to 20 items');
  const ok = items.map((i) => {
    if (i?.k === 'i' && typeof i.v === 'string' && i.v.length <= 300) return { k: 'i', v: i.v };
    if (i?.k === 'p' && Number.isInteger(i.v)) return { k: 'p', v: i.v };
    throw new Fail(400, 'One of the items is not valid');
  });
  return { name: text(b.name, 80, 'Disease name'), notes: text(b.notes, 1000, 'Notes', false), items: JSON.stringify(ok) };
}

// [method, path, access, handler]. Access: 'open', 'user' or 'admin'.
const routes = [
  ['POST', '/api/setup', 'open', async ({ db, body, env, ip }) => {
    await throttle(db, `setup:${ip}`, 10);
    if (!env.SETUP_CODE || !sameText(await sha256(String(body.code ?? '')), await sha256(env.SETUP_CODE))) throw new Fail(403, 'Setup code is not right');
    const phone = egyptianPhone(body.phone);
    if (!phone) throw new Fail(400, 'Enter an Egyptian mobile number, like 01012345678');
    const name = text(body.name, 80, 'Name');
    const { salt, hash } = await hashPassword(password(body.password));
    const row = await db
      .prepare(
        `INSERT INTO users (phone, name, role, status, salt, hash, created_at)
         SELECT ?, ?, 'admin', 'active', ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin')
         ON CONFLICT(phone) DO NOTHING RETURNING *`,
      )
      .bind(phone, name, salt, hash, Date.now())
      .first();
    if (!row) throw new Fail(409, 'An admin already exists, or this number is registered');
    return json({ user: publicUser(row) }, 200, { 'set-cookie': await startSession(db, row.id) });
  }],
  ['POST', '/api/register', 'open', async ({ db, body, ip }) => {
    await throttle(db, `register:${ip}`, 20);
    const phone = egyptianPhone(body.phone);
    if (!phone) throw new Fail(400, 'Enter an Egyptian mobile number, like 01012345678');
    const name = text(body.name, 80, 'Name');
    const pharmacy = text(body.pharmacy, 120, 'Pharmacy', false);
    const { salt, hash } = await hashPassword(password(body.password));
    const r = await db
      .prepare('INSERT INTO users (phone, name, pharmacy, salt, hash, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(phone) DO NOTHING')
      .bind(phone, name, pharmacy, salt, hash, Date.now())
      .run();
    if (!r.meta.changes) throw new Fail(409, 'This number is already registered');
    return json({ pending: true }, 201);
  }],
  ['POST', '/api/login', 'open', async ({ db, body, ip }) => {
    const phone = egyptianPhone(body.phone);
    if (!phone) throw new Fail(400, 'Enter an Egyptian mobile number, like 01012345678');
    await throttle(db, `login:${ip}`, 60);
    await throttle(db, `login:${ip}:${phone}`, 8);
    const user = await db.prepare('SELECT * FROM users WHERE phone = ?').bind(phone).first();
    const { hash } = await hashPassword(String(body.password ?? ''), user?.salt || 'AAAAAAAAAAAAAAAAAAAAAA==');
    if (!user || !sameText(hash, user.hash)) throw new Fail(401, 'Phone number or password is not right');
    if (user.status === 'pending') throw new Fail(403, 'Your account is waiting for the admin to activate it', 'pending');
    if (user.status === 'banned') throw new Fail(403, 'This account is suspended. Contact the admin.', 'banned');
    await db.prepare('DELETE FROM attempts WHERE key = ?').bind(`login:${ip}:${phone}`).run();
    return json({ user: publicUser(user) }, 200, { 'set-cookie': await startSession(db, user.id) });
  }],
  ['POST', '/api/logout', 'open', async ({ db, req }) => {
    const token = readToken(req);
    if (token) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
  }],
  ['GET', '/api/me', 'user', async ({ user }) => json({ user: publicUser(user) })],
  ['POST', '/api/password', 'user', async ({ db, user, body }) => {
    await throttle(db, `password:${user.id}`, 10);
    const { hash } = await hashPassword(String(body.current ?? ''), user.salt);
    if (!sameText(hash, user.hash)) throw new Fail(400, 'Current password is not right');
    if (body.next === body.current) throw new Fail(400, 'Choose a different password');
    const next = await hashPassword(password(body.next));
    await db.batch([
      db.prepare('UPDATE users SET salt = ?, hash = ?, must_change = 0 WHERE id = ?').bind(next.salt, next.hash, user.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
    ]);
    return json({ ok: true }, 200, { 'set-cookie': await startSession(db, user.id) });
  }],

  ['GET', '/api/data', 'user', async ({ db, user }) => {
    const admin = user.role === 'admin';
    const [rules, strengths, protocols] = await db.batch([
      db.prepare(`SELECT * FROM rules ${admin ? '' : "WHERE status = 'approved'"} ORDER BY id`),
      db.prepare('SELECT product_id, mg, mg_ml FROM strengths'),
      db.prepare(`SELECT * FROM protocols WHERE owner_id = ?1 OR shared = 1 ${admin ? 'OR owner_id IS NULL' : ''} ORDER BY name`).bind(user.id),
    ]);
    return json({
      rules: rules.results.map(ruleRow),
      strengths: strengths.results,
      protocols: protocols.results.map((p) => ({
        id: p.id, name: p.name, notes: p.notes, items: JSON.parse(p.items), shared: !!p.shared,
        mine: p.owner_id === user.id || (admin && p.owner_id === null),
      })),
      at: Date.now(),
    });
  }],
  ['POST', '/api/events', 'user', async ({ db, user, body }) => {
    const list = Object.entries(body.counts || {}).filter(([f, n]) => FEATURES.includes(f) && Number.isInteger(n) && n > 0);
    if (list.length)
      await db.batch(
        list.map(([f, n]) =>
          db
            .prepare('INSERT INTO usage_daily (day, feature, user_id, count) VALUES (?, ?, ?, ?) ON CONFLICT(day, feature, user_id) DO UPDATE SET count = count + excluded.count')
            .bind(cairoDay(), f, user.id, Math.min(n, 200)),
        ),
      );
    return json({ ok: true });
  }],

  ['POST', '/api/protocols', 'user', async ({ db, user, body }) => {
    const p = protocolBody(body);
    const { n } = await db.prepare('SELECT COUNT(*) n FROM protocols WHERE owner_id = ?').bind(user.id).first();
    if (n >= 200) throw new Fail(400, 'You have reached 200 protocols. Delete one first.');
    const shared = user.role === 'admin' && body.shared ? 1 : 0;
    const row = await db
      .prepare('INSERT INTO protocols (owner_id, name, notes, items, shared, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(user.id, p.name, p.notes, p.items, shared, Date.now())
      .first();
    return json({ id: row.id }, 201);
  }],
  ['PUT', '/api/protocols/:id', 'user', async ({ db, user, body, params }) => {
    const p = protocolBody(body);
    const admin = user.role === 'admin';
    const r = await db
      .prepare(`UPDATE protocols SET name = ?, notes = ?, items = ?, shared = ?, updated_at = ? WHERE id = ? AND (owner_id = ? ${admin ? 'OR owner_id IS NULL' : ''})`)
      .bind(p.name, p.notes, p.items, admin && body.shared ? 1 : 0, Date.now(), params.id, user.id)
      .run();
    if (!r.meta.changes) throw new Fail(404, 'Protocol not found');
    return json({ ok: true });
  }],
  ['DELETE', '/api/protocols/:id', 'user', async ({ db, user, params }) => {
    const r = await db
      .prepare(`DELETE FROM protocols WHERE id = ? AND (owner_id = ? ${user.role === 'admin' ? 'OR owner_id IS NULL' : ''})`)
      .bind(params.id, user.id)
      .run();
    if (!r.meta.changes) throw new Fail(404, 'Protocol not found');
    return json({ ok: true });
  }],

  ['GET', '/api/admin/users', 'admin', async ({ db, url }) => {
    const q = `%${(url.searchParams.get('q') || '').trim().replace(/[\\%_]/g, '\\$&')}%`;
    const status = url.searchParams.get('status') || '';
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
    const { results } = await db
      .prepare(
        `SELECT u.id, u.phone, u.name, u.pharmacy, u.role, u.status, u.must_change, u.created_at, u.last_seen,
                (SELECT COALESCE(SUM(count), 0) FROM usage_daily d WHERE d.user_id = u.id AND d.feature = 'dose_check') AS checks
         FROM users u
         WHERE (?1 = '' OR u.status = ?1) AND (u.name LIKE ?2 ESCAPE '\\' OR u.phone LIKE ?2 ESCAPE '\\' OR u.pharmacy LIKE ?2 ESCAPE '\\')
         ORDER BY u.status = 'pending' DESC, u.created_at DESC LIMIT 51 OFFSET ?3`,
      )
      .bind(status, q, offset)
      .all();
    return json({ users: results.slice(0, 50), more: results.length > 50 });
  }],
  ['POST', '/api/admin/users/:id/status', 'admin', async ({ db, params, body }) => {
    if (!['active', 'banned'].includes(body.status)) throw new Fail(400, 'Status is not valid');
    const r = await db.prepare("UPDATE users SET status = ? WHERE id = ? AND role <> 'admin'").bind(body.status, params.id).run();
    if (!r.meta.changes) throw new Fail(400, 'This account cannot be changed');
    if (body.status === 'banned') await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(params.id).run();
    return json({ ok: true });
  }],
  ['POST', '/api/admin/users/:id/reset', 'admin', async ({ db, params }) => {
    const temp = temporaryPassword();
    const { salt, hash } = await hashPassword(temp);
    const r = await db.prepare("UPDATE users SET salt = ?, hash = ?, must_change = 1 WHERE id = ? AND role <> 'admin'").bind(salt, hash, params.id).run();
    if (!r.meta.changes) throw new Fail(400, 'This account cannot be changed');
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(params.id).run();
    return json({ password: temp });
  }],
  ['GET', '/api/admin/stats', 'admin', async ({ db }) => {
    const from = (d) => cairoDay(Date.now() - (d - 1) * DAY);
    const [users, active, features, days, rules] = await db.batch([
      db.prepare('SELECT status, COUNT(*) n FROM users GROUP BY status'),
      db.prepare('SELECT COUNT(DISTINCT user_id) n FROM usage_daily WHERE day >= ?').bind(from(7)),
      db.prepare('SELECT feature, SUM(count) n, COUNT(DISTINCT user_id) users FROM usage_daily WHERE day >= ? GROUP BY feature ORDER BY n DESC').bind(from(30)),
      db.prepare("SELECT day, SUM(count) n FROM usage_daily WHERE day >= ? AND feature <> 'app_open' GROUP BY day ORDER BY day").bind(from(30)),
      db.prepare('SELECT status, COUNT(*) n FROM rules GROUP BY status'),
    ]);
    const map = (r) => Object.fromEntries(r.results.map((x) => [x.status, x.n]));
    return json({
      users: map(users), active7: active.results[0].n, rules: map(rules),
      features: FEATURES.map((f) => ({ feature: f, n: 0, users: 0, ...features.results.find((x) => x.feature === f) })).sort((a, b) => b.n - a.n),
      days: Array.from({ length: 30 }, (_, i) => cairoDay(Date.now() - (29 - i) * DAY)).map((day) => ({ day, n: days.results.find((x) => x.day === day)?.n || 0 })),
    });
  }],
  ['PUT', '/api/admin/rules/:id', 'admin', async ({ db, params, body }) => {
    const { status, version, approvedAt, ...data } = body.rule || {};
    const problems = validateRule(data);
    if (data.id !== params.id) problems.push('Short name does not match');
    if (problems.length) throw new Fail(400, problems.join('. '));
    const others = await db.prepare('SELECT id, data FROM rules WHERE id <> ?').bind(params.id).all();
    const clash = others.results.find((o) => JSON.parse(o.data).match.some((m) => data.match.includes(m)));
    if (clash) throw new Fail(400, `"${clash.id}" already covers this ingredient`);
    // Any edit goes back to draft, so a changed dose is never live without a new approval.
    const r = body.isNew
      ? await db.prepare('INSERT INTO rules (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING').bind(params.id, JSON.stringify(data), Date.now()).run()
      : await db
          .prepare("UPDATE rules SET data = ?, status = 'draft', approved_by = NULL, approved_at = NULL, version = version + 1, updated_at = ? WHERE id = ? AND version = ?")
          .bind(JSON.stringify(data), Date.now(), params.id, version ?? -1)
          .run();
    if (!r.meta.changes) throw new Fail(409, body.isNew ? 'This short name is already used' : 'This was changed somewhere else. Reload and try again.');
    return json({ ok: true });
  }],
  ['POST', '/api/admin/rules/:id/approve', 'admin', async ({ db, user, params, body }) => {
    const r = await db
      .prepare("UPDATE rules SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ? AND version = ?")
      .bind(user.id, Date.now(), params.id, body.version ?? -1)
      .run();
    if (!r.meta.changes) throw new Fail(409, 'This was changed after you opened it. Reload and review it again.');
    return json({ ok: true });
  }],
  ['POST', '/api/admin/rules/:id/withdraw', 'admin', async ({ db, params }) => {
    await db.prepare("UPDATE rules SET status = 'draft', approved_by = NULL, approved_at = NULL WHERE id = ?").bind(params.id).run();
    return json({ ok: true });
  }],
  ['PUT', '/api/admin/strengths/:id', 'admin', async ({ db, user, params, body }) => {
    const n = (v) => (v == null || v === '' ? null : Number(v));
    const [mg, ml] = [n(body.mg), n(body.mgMl)];
    if ([mg, ml].some((v) => v !== null && !(v > 0 && v < 100000))) throw new Fail(400, 'Enter a number above zero');
    if (mg === null && ml === null) await db.prepare('DELETE FROM strengths WHERE product_id = ?').bind(params.id).run();
    else
      await db
        .prepare(
          `INSERT INTO strengths (product_id, mg, mg_ml, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(product_id) DO UPDATE SET mg = excluded.mg, mg_ml = excluded.mg_ml, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        )
        .bind(params.id, mg, ml, user.id, Date.now())
        .run();
    return json({ ok: true });
  }],
];

function match(method, path) {
  for (const [m, pattern, access, handler] of routes) {
    if (m !== method) continue;
    const a = pattern.split('/');
    const b = path.split('/');
    if (a.length !== b.length) continue;
    const params = {};
    if (a.every((s, i) => (s[0] === ':' ? ((params[s.slice(1)] = decodeURIComponent(b[i])), b[i] !== '') : s === b[i]))) return { access, handler, params };
  }
  return null;
}

export default {
  async fetch(req, env) {
    try {
      const url = new URL(req.url);
      const route = match(req.method, url.pathname);
      if (!route) throw new Fail(404, 'Not found');
      let body = {};
      if (req.method !== 'GET') {
        const origin = req.headers.get('origin');
        if (origin && origin !== url.origin) throw new Fail(403, 'Request refused');
        if (!(req.headers.get('content-type') || '').startsWith('application/json')) throw new Fail(415, 'Send JSON');
        const raw = await req.text();
        if (raw.length > 100000) throw new Fail(413, 'Too much data');
        try {
          body = JSON.parse(raw);
        } catch {
          body = null;
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Fail(400, 'Request is not valid');
      }
      const ctx = { req, env, db: env.DB, url, body, params: route.params, ip: req.headers.get('cf-connecting-ip') || 'local' };
      if (route.access !== 'open') {
        ctx.user = await currentUser(req, env.DB);
        if (!ctx.user) throw new Fail(401, 'Log in again', 'login');
        if (ctx.user.must_change && !['/api/me', '/api/password'].includes(url.pathname)) throw new Fail(403, 'Choose a new password first', 'must_change');
        if (route.access === 'admin' && ctx.user.role !== 'admin') throw new Fail(403, 'Admins only');
      }
      return await route.handler(ctx);
    } catch (e) {
      if (e instanceof Fail) return json({ error: e.message, code: e.code }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong on the server. Try again.' }, 500);
    }
  },
};
