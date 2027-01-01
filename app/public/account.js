import { h, field, act, toast } from './ui.js';
import { state, api, clear, flush } from './store.js';

const phoneInput = () => h('input', { type: 'tel', inputmode: 'tel', autocomplete: 'username', required: true, placeholder: '01012345678' });
const pass = (auto) => h('input', { type: 'password', autocomplete: auto, required: true, minlength: auto === 'new-password' ? 8 : null });
const frame = (...kids) => h('main', { class: 'auth' }, h('div', { class: 'brand' }, h('img', { src: '/icon.svg', alt: '', width: 56, height: 56 }), h('p', null, 'OTC Dose')), ...kids);
function form(fields, button, run) {
  const err = h('p', { class: 'error', role: 'alert' });
  return h('form', { onsubmit: act(async () => { err.textContent = ''; try { await run(); } catch (e) { err.textContent = e.message; } }) }, fields, err, h('button', { class: 'btn wide' }, button));
}

export function login(start) {
  const phone = phoneInput(), pw = pass('current-password');
  return frame(h('h1', null, 'Log in'),
    form([field('Mobile number', phone), field('Password', pw)], 'Log in', async () => { state.user = (await api('POST', '/api/login', { phone: phone.value, password: pw.value })).user; await start(); }),
    h('p', null, 'New here? ', h('a', { href: '#/register' }, 'Create an account')),
    h('p', { class: 'hint' }, 'Forgot your password? Ask the admin to reset it.'));
}

export function register() {
  const name = h('input', { required: true, maxlength: 80, autocomplete: 'name' }), phone = phoneInput(), pharmacy = h('input', { maxlength: 120, autocomplete: 'organization' }), pw = pass('new-password');
  const box = frame(h('h1', null, 'Create an account'),
    form([field('Name', name), field('Mobile number', phone, 'An Egyptian number, like 01012345678'), field('Pharmacy', pharmacy, 'Optional'), field('Password', pw, 'At least 8 characters')], 'Create account', async () => {
      await api('POST', '/api/register', { name: name.value, phone: phone.value, pharmacy: pharmacy.value, password: pw.value });
      box.replaceWith(frame(h('h1', null, 'Account created'), h('p', null, 'The admin needs to activate your account before you can log in.'), h('a', { class: 'btn wide', href: '#/login' }, 'Go to log in')));
    }),
    h('p', null, 'Already have an account? ', h('a', { href: '#/login' }, 'Log in')));
  return box;
}

export function setup(start) {
  const code = h('input', { required: true, autocomplete: 'off' }), name = h('input', { required: true, maxlength: 80, autocomplete: 'name' }), phone = phoneInput(), pw = pass('new-password');
  return frame(h('h1', null, 'Create the admin account'), h('p', null, 'This works once, for the first admin.'),
    form([field('Setup code', code), field('Name', name), field('Mobile number', phone), field('Password', pw, 'At least 8 characters')], 'Create admin account', async () => {
      state.user = (await api('POST', '/api/setup', { code: code.value.trim(), name: name.value, phone: phone.value, password: pw.value })).user;
      await start();
    }));
}

const passwordForm = (after) => {
  const cur = pass('current-password'), next = pass('new-password');
  return form([field('Current password', cur), field('New password', next, 'At least 8 characters')], 'Change password', async () => {
    await api('POST', '/api/password', { current: cur.value, next: next.value });
    cur.value = next.value = '';
    toast('Password changed');
    await after();
  });
};
export const mustChange = (start) => frame(h('h1', null, 'Choose a new password'), h('p', null, 'The admin reset your password. Enter the temporary one, then your own.'), passwordForm(async () => { state.user.mustChange = false; await start(); }));

export function account(start) {
  const u = state.user;
  return h('div', { class: 'narrow' }, h('h1', null, 'Account'),
    h('dl', null, [['Name', u.name], ['Mobile number', u.phone], ['Pharmacy', u.pharmacy]].filter(([, v]) => v).map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v)))),
    h('button', { class: 'btn quiet', onclick: act(async () => { await flush(); await api('POST', '/api/logout'); clear(); await start(); }) }, 'Log out'),
    h('h2', null, 'Change password'), passwordForm(async () => {}),
    h('h2', null, 'About'),
    h('p', null, 'Doses support a pharmacist’s judgement and do not replace it. Check the product leaflet.'),
    h('p', null, 'Drug list: ', h('a', { href: 'https://github.com/mahmoudfalous/eg-drugs', target: '_blank', rel: 'noopener noreferrer' }, 'Egyptian Drug Database (eg-drugs) by Mahmoud Mohamed'), ', used under ', h('a', { href: 'https://creativecommons.org/licenses/by/4.0/', target: '_blank', rel: 'noopener noreferrer' }, 'CC BY 4.0'), '. Strength and form were read from product names.'));
}
