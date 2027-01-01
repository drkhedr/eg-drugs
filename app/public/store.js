import { keyOf } from './engine.js';

export const state = { user: null, rules: [], protocols: [], strengths: [], products: [], byId: new Map(), ingredients: [], at: 0, offline: false, picked: [], patient: blankPatient(), protocol: null };
export function blankPatient() {
  return { age: '', unit: 'years', weight: '', pregnant: false, trimester: '', breastfeeding: false, allergy: false, kidney: false, liver: false, ulcer: false };
}

let onSignedOut = () => {};
export const whenSignedOut = (fn) => (onSignedOut = fn);

export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(path, { method, headers: method === 'GET' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
  } catch {
    throw Object.assign(new Error('No connection. Check the internet and try again.'), { offline: true });
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (data.code === 'login') { clear(); onSignedOut(); }
  throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { code: data.code, status: res.status });
}

const KEY = 'otc-dose';
export function clear() {
  localStorage.removeItem(KEY);
  Object.assign(state, { user: null, rules: [], protocols: [], strengths: [], picked: [], patient: blankPatient(), protocol: null });
}

export async function loadData() {
  try {
    const d = await api('GET', '/api/data');
    Object.assign(state, d, { offline: false });
    localStorage.setItem(KEY, JSON.stringify({ user: state.user, ...d }));
  } catch (e) {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!e.offline || !saved) throw e;
    Object.assign(state, saved, { offline: true });
  }
  await loadCatalog();
  applyStrengths();
}

async function loadCatalog() {
  if (state.products.length) return;
  const res = await fetch('/catalog.json');
  if (!res.ok) throw new Error('The drug list did not load. Try again.');
  state.products = await res.json();
  for (const p of state.products) { p.key = keyOf(p.i); p.s = `${p.n} ${p.key}`.toLowerCase(); p.base = [p.mg, p.mm]; state.byId.set(p.id, p); }
}

function applyStrengths() {
  for (const p of state.products) [p.mg, p.mm] = p.base;
  for (const s of state.strengths) {
    const p = state.byId.get(s.product_id);
    if (p) { p.mg = s.mg ?? undefined; p.mm = s.mg_ml ?? undefined; }
  }
  const keys = new Map();
  for (const p of state.products) if (p.key) keys.set(p.key, (keys.get(p.key) || 0) + 1);
  const covered = new Set(state.rules.flatMap((r) => r.match));
  state.ingredients = [
    ...state.rules.map((r) => ({ key: r.match[0], name: r.name, rule: r, count: r.match.reduce((n, m) => n + (keys.get(m) || 0), 0) })),
    ...[...keys].filter(([k]) => !covered.has(k)).map(([k, count]) => ({ key: k, name: title(k.replace(/\+/g, ' + ')), count })),
  ];
}
export const title = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Turns a saved item ({k:'i',v:key} or {k:'p',v:productId}) into what the screens need. */
export function resolve(item) {
  if (item.k === 'p') {
    const p = state.byId.get(item.v);
    if (!p) return { item, label: 'Product no longer listed', tokens: [], rules: [], products: [] };
    const rule = state.rules.find((r) => r.match.includes(p.key));
    return { item, label: p.n, tokens: p.i, product: p, rule, rules: rule ? [rule] : parts(p.i), products: rule ? sameRule(rule) : [p] };
  }
  const rule = state.rules.find((r) => r.match.includes(item.v));
  const tokens = item.v.split('+');
  return { item, label: rule?.name || title(item.v.replace(/\+/g, ' + ')), tokens, rule, rules: rule ? [rule] : parts(tokens), products: rule ? sameRule(rule) : state.products.filter((p) => p.key === item.v) };
}
const parts = (tokens) => tokens.map((t) => state.rules.find((r) => r.match.includes(t))).filter(Boolean);
const sameRule = (rule) => state.products.filter((p) => rule.match.includes(p.key));

export function search(q, { products = true, limit = 30 } = {}) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return { ingredients: [], products: [], total: 0 };
  const has = (s) => words.every((w) => s.includes(w));
  const first = (s) => (s.startsWith(words[0]) ? 0 : 1);
  const ing = state.ingredients.filter((i) => has(`${i.name} ${i.key}`.toLowerCase()))
    .sort((a, b) => !!b.rule - !!a.rule || first(a.name.toLowerCase()) - first(b.name.toLowerCase()) || b.count - a.count);
  const pr = products ? state.products.filter((p) => has(p.s)).sort((a, b) => first(a.s) - first(b.s) || a.n.localeCompare(b.n)) : [];
  return { ingredients: ing.slice(0, 6), products: pr.slice(0, limit), total: pr.length };
}

// Feature counts only. Nothing about the patient or the drugs chosen is sent.
const counts = {};
let sending;
export function track(feature) {
  counts[feature] = (counts[feature] || 0) + 1;
  clearTimeout(sending);
  sending = setTimeout(flush, 4000);
}
export async function flush() {
  if (!Object.keys(counts).length || !state.user) return;
  const batch = { ...counts };
  for (const k of Object.keys(counts)) delete counts[k];
  try {
    const r = await fetch('/api/events', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ counts: batch }) });
    if (!r.ok && r.status >= 500) throw 0;
  } catch {
    for (const [k, n] of Object.entries(batch)) counts[k] = (counts[k] || 0) + n;
  }
}
addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
