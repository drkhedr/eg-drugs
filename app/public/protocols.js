import { h, field, act, toast, confirmBox } from './ui.js';
import { state, api, loadData, resolve, track } from './store.js';
import { picker } from './calculator.js';

export function protocols() {
  const group = (t, xs) => xs.length > 0 && h('section', null, h('h2', null, t), h('ul', { class: 'rows' }, xs.map((p) => h('li', null,
    h('button', { class: 'rowbtn', onclick: () => { state.protocol = p.id; state.picked = structuredClone(p.items); location.hash = '#/'; } }, h('b', null, p.name), h('small', null, p.items.map((i) => resolve(i).label).join(', '))),
    p.mine && h('a', { href: `#/protocol/${p.id}`, 'aria-label': `Edit ${p.name}` }, 'Edit')))));
  const mine = state.protocols.filter((p) => p.mine);
  return h('div', { class: 'narrow' },
    h('div', { class: 'top' }, h('h1', null, 'Protocols'), h('a', { class: 'btn', href: '#/protocol/new' }, 'Add protocol')),
    !state.protocols.length && h('div', { class: 'empty' }, h('h2', null, 'Save the medicines you use for a disease'), h('p', null, 'Add a disease and its ingredients once. Then open it for any patient to see every dose together.')),
    state.protocols.length > 0 && h('p', { class: 'hint' }, 'Tap a protocol to use it for a patient.'),
    group('Your protocols', mine), group('Published for everyone', state.protocols.filter((p) => !p.mine)));
}

export function protocolEdit(id) {
  const old = id === 'new' ? null : state.protocols.find((p) => String(p.id) === id && p.mine);
  if (id !== 'new' && !old) return h('div', { class: 'narrow' }, h('h1', null, 'Protocol not found'), h('a', { href: '#/protocols' }, 'See all protocols'));
  const items = structuredClone(old?.items || []);
  const name = h('input', { required: true, maxlength: 80, value: old?.name || '', placeholder: 'Common cold' });
  const notes = h('textarea', { rows: 3, maxlength: 1000 });
  notes.value = old?.notes || '';
  const shared = h('input', { type: 'checkbox', checked: !!old?.shared });
  const done = async (message) => { await loadData(); toast(message); location.hash = '#/protocols'; };
  return h('div', { class: 'narrow' }, h('h1', null, old ? 'Edit protocol' : 'Add protocol'),
    h('form', { onsubmit: act(async () => {
      const body = { name: name.value, notes: notes.value, items, shared: shared.checked };
      await api(old ? 'PUT' : 'POST', old ? `/api/protocols/${old.id}` : '/api/protocols', body);
      if (!old) track('protocol_create');
      await done('Protocol saved');
    }) },
      field('Disease', name), picker(items, () => {}), field('Notes', notes, 'Optional. Shown when the protocol is used.'),
      state.user.role === 'admin' && h('label', { class: 'check' }, shared, 'Publish for all users'),
      h('div', { class: 'row' }, h('button', { class: 'btn' }, 'Save protocol'),
        old && h('button', { type: 'button', class: 'btn quiet danger', onclick: act(async () => {
          if (!(await confirmBox('Delete this protocol?', `"${old.name}" will be removed for good.`, 'Delete protocol'))) return;
          await api('DELETE', `/api/protocols/${old.id}`);
          if (state.protocol === old.id) state.protocol = null;
          await done('Protocol deleted');
        }) }, 'Delete protocol'))));
}
