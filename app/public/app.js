import { h, toast } from './ui.js';
import { state, api, loadData, whenSignedOut, track, clear } from './store.js';
import { calculator } from './calculator.js';
import { drugs, drug } from './drugs.js';
import { protocols, protocolEdit } from './protocols.js';
import { login, register, setup, mustChange, account } from './account.js';
import { admin } from './admin.js';

const root = document.getElementById('app');
const path = () => location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);

const views = { '': calculator, drugs, drug, protocols, protocol: protocolEdit, account: () => account(start), admin };
const tabs = [['', 'Dose'], ['drugs', 'Drugs'], ['protocols', 'Protocols']];
const tabOf = { drug: 'drugs', protocol: 'protocols' };

function render() {
  const [page, ...args] = path();
  if (!state.user) {
    root.replaceChildren(page === 'register' ? register() : page === 'setup' ? setup(start) : login(start));
    return;
  }
  if (state.user.mustChange) { root.replaceChildren(mustChange(start)); return; }
  const isAdmin = state.user.role === 'admin';
  const view = page === 'admin' && !isAdmin ? calculator : views[page] || calculator;
  const on = tabOf[page] ?? page;
  const main = h('main', { id: 'main', tabindex: -1 }, view(...args));
  root.replaceChildren(
    h('header', { class: 'bar' }, h('a', { href: '#/', class: 'logo' }, 'OTC Dose'),
      h('nav', { 'aria-label': 'Main' }, [...tabs, ...(isAdmin ? [['admin', 'Admin']] : [])].map(([p, t]) => h('a', { href: `#/${p}`, 'aria-current': on === p ? 'page' : null }, t))),
      h('a', { href: '#/account', class: 'me', 'aria-current': on === 'account' ? 'page' : null }, 'Account')),
    state.offline && h('p', { class: 'offline' }, `No connection. Showing doses saved on ${new Date(state.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}.`) || '',
    main);
}

async function start() {
  if (state.user && !state.user.mustChange) {
    await loadData();
    track('app_open');
    if (['login', 'register', 'setup'].includes(path()[0])) { location.hash = '#/'; return; }
  }
  render();
}

whenSignedOut(render);
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
addEventListener('online', () => state.user && state.offline && start().catch((e) => toast(e.message)));

(async () => {
  try {
    state.user = (await api('GET', '/api/me')).user;
  } catch (e) {
    if (e.offline) {
      try { state.user = JSON.parse(localStorage.getItem('otc-dose') || 'null')?.user ?? null; } catch { clear(); }
    }
  }
  try {
    await start();
  } catch (e) {
    root.replaceChildren(h('main', { class: 'auth' }, h('h1', null, 'The app did not load'), h('p', null, e.message), h('button', { class: 'btn', onclick: () => location.reload() }, 'Try again')));
  }
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
