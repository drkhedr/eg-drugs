import { h, notice, more } from './ui.js';
import { state, search, track, resolve, title } from './store.js';
import { productKind } from './engine.js';
import { contraBanner, infoBlocks } from './calculator.js';

let last = '';
export function drugs() {
  const out = h('div', { 'aria-live': 'polite' });
  let t;
  const run = (limit = 30) => {
    const r = search(last, { limit });
    if (last.trim().length < 2) { out.replaceChildren(h('p', { class: 'hint' }, `${state.products.length.toLocaleString('en-US')} products sold in Egypt. Type at least two letters.`)); return; }
    out.replaceChildren(
      h('p', { class: 'hint' }, r.total ? `${r.total.toLocaleString('en-US')} products` : 'No match. Check the spelling or try the ingredient name.'),
      h('ul', { class: 'rows' }, r.products.map((p) => h('li', null, h('a', { href: `#/drug/${p.id}` }, h('b', null, p.n), h('small', null, p.i.join(' + ') || 'Ingredient not listed')), p.p && h('span', null, `${p.p} EGP`)))),
      r.total > limit ? h('button', { class: 'btn quiet', onclick: () => run(limit + 50) }, 'Show more') : '');
  };
  const input = h('input', { type: 'search', id: 'dq', value: last, autocomplete: 'off', placeholder: 'Brand or ingredient', oninput: (e) => { last = e.target.value; run(); clearTimeout(t); t = setTimeout(() => last.trim().length > 1 && track('drug_search'), 1500); } });
  run();
  return h('div', { class: 'narrow' }, h('h1', null, 'Drugs'), h('div', { class: 'field' }, h('label', { for: 'dq' }, 'Search all drugs'), input), out);
}

export function drug(id) {
  const p = state.byId.get(Number(id));
  if (!p) return h('div', { class: 'narrow' }, h('h1', null, 'Drug not found'), h('a', { href: '#/drugs' }, 'Search all drugs'));
  track('drug_details');
  const r = resolve({ k: 'p', v: p.id });
  const same = state.products.filter((x) => p.key && x.key === p.key && x.id !== p.id && productKind(x) === productKind(p)).sort((a, b) => (a.p || 1e9) - (b.p || 1e9));
  const row = (k, v) => v && h('div', null, h('dt', null, k), h('dd', null, v));
  return h('div', { class: 'narrow' },
    h('h1', null, p.n),
    (r.rule ? [r.rule] : r.rules).map((x) => contraBanner(x).map((n) => (n.prepend(h('span', { class: 'from' }, `${x.name}: `)), n))),
    h('dl', null, row('Ingredients', p.i.map(title).join(' + ') || 'Not listed'), row('Form and strength', productKind(p)), row('Price', p.p && `${p.p} EGP`), row('Category', p.d && title(p.d)), row('Company', p.c)),
    h('button', { class: 'btn', onclick: () => { state.picked = [{ k: 'p', v: p.id }]; state.protocol = null; location.hash = '#/'; } }, 'Find the dose'),
    r.rule && h('section', { class: 'card' }, h('h2', null, r.rule.name), infoBlocks(r.rule)),
    !r.rule && notice('ok', r.rules.length ? 'No dose for this combination' : 'No dose available yet', 'Follow the product leaflet or a reference.'),
    same.length > 0 && more(`Same ingredient and strength (${same.length})`, h('ul', { class: 'rows' }, same.slice(0, 60).map((x) => h('li', null, h('a', { href: `#/drug/${x.id}` }, h('b', null, x.n)), x.p && h('span', null, `${x.p} EGP`))))));
}
