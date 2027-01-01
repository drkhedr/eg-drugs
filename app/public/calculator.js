import { h, more, list, notice, date } from './ui.js';
import { state, search, resolve, track, blankPatient } from './store.js';
import { assess, alwaysWarn, duplicates, groupProducts, fit, oddWeight } from './engine.js';

/** Search box that adds ingredients or brands. Used here and in the protocol editor. */
export function picker(items, onChange, { label = 'Ingredients or brands' } = {}) {
  const input = h('input', { type: 'search', id: 'pick', autocomplete: 'off', placeholder: 'Paracetamol, Brufen…', 'aria-controls': 'pick-list' });
  const results = h('div', { id: 'pick-list', class: 'results' });
  const chips = h('div', { class: 'chips' });
  const add = (item) => {
    if (!items.some((i) => i.k === item.k && i.v === item.v)) items.push(item);
    input.value = '';
    results.replaceChildren();
    draw();
    onChange();
    input.focus();
  };
  const draw = () => chips.replaceChildren(...items.map((it, n) => {
    const r = resolve(it);
    return h('button', { type: 'button', class: 'chip picked', 'aria-label': `Remove ${r.label}`, onclick: () => { items.splice(n, 1); draw(); onChange(); } }, r.label, h('span', { 'aria-hidden': 'true' }, '×'));
  }));
  input.addEventListener('input', () => {
    const r = search(input.value, { limit: 8 });
    const empty = input.value.trim() && !r.ingredients.length && !r.products.length;
    results.replaceChildren(
      ...r.ingredients.map((i) => h('button', { type: 'button', onclick: () => add({ k: 'i', v: i.key }) }, h('b', null, i.name), h('small', null, i.rule ? 'Ingredient with dose' : 'Ingredient, no dose yet'))),
      ...r.products.map((p) => h('button', { type: 'button', onclick: () => add({ k: 'p', v: p.id }) }, h('b', null, p.n), h('small', null, p.i.join(' + ') || 'Ingredient not listed'))),
      ...(empty ? [h('p', { class: 'hint' }, 'No match. Check the spelling or try the ingredient name.')] : []));
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); results.querySelector('button')?.click(); }
    if (e.key === 'Escape') results.replaceChildren();
  });
  draw();
  return h('div', { class: 'field' }, h('label', { for: 'pick' }, label), input, results, chips);
}

const amount = (v) => (v === '' || !(Number(v) > 0) ? null : Number(v));
export function patientFor(p) {
  const a = p.age === '' ? null : Number(p.age);
  const age = a == null || !(a >= 0) ? null : p.unit === 'years' ? a * 12 : a;
  return { ...p, age, weight: amount(p.weight) };
}

// The syringe shows the largest volume of the range against a real scale.
function syringe(ml) {
  const size = [1, 2.5, 5, 10, 20, 30].find((s) => s >= ml - 1e-9);
  if (!size) return null;
  const s = (t, p, ...k) => h('svg:' + t, p, ...k);
  const x = (v) => 14 + (v / size) * 200;
  const ticks = Array.from({ length: 11 }, (_, i) => i);
  return s('svg', { viewBox: '0 0 262 44', class: 'syringe', role: 'img', 'aria-label': `${ml} mL on a ${size} mL oral syringe` },
    s('path', { d: 'M2 18h12M2 14v8', class: 'line' }),
    s('rect', { x: 14, y: 8, width: x(ml) - 14, height: 20, class: 'fill' }),
    s('rect', { x: x(ml), y: 8, width: 5, height: 20, class: 'plunger' }),
    s('path', { d: `M${x(ml) + 5} 18H${Math.max(x(ml) + 30, 246)}M${Math.max(x(ml) + 30, 246)} 9v18`, class: 'line' }),
    s('rect', { x: 14, y: 8, width: 200, height: 20, rx: 2, class: 'barrel' }),
    ticks.map((i) => s('path', { d: `M${14 + i * 20} 28v${i % 5 ? -5 : -9}`, class: 'line' })),
    [0, size / 2, size].map((v) => s('text', { x: x(v), y: 41, 'text-anchor': 'middle' }, String(v))));
}

const brands = (ps) => {
  const row = (p) => h('li', null, h('a', { href: `#/drug/${p.id}` }, p.n), p.p && h('span', null, `${p.p} EGP`));
  return [h('ul', { class: 'brands' }, ps.slice(0, 3).map(row)), ps.length > 3 && more(`Show ${ps.length - 3} more`, h('ul', { class: 'brands' }, ps.slice(3).map(row)))];
};

export function infoBlocks(rule) {
  const block = (t, items) => items?.length && h('section', null, h('h4', null, t), list(items));
  const level = (t, c) => c && `${t}: ${c.text}`;
  return h('div', { class: 'info' },
    block('Used for', rule.uses),
    block('Tell the patient', rule.counsel),
    block('Refer to a doctor if', rule.refer),
    block('Do not use or take care', rule.warn),
    block('Interactions', rule.interact),
    block('Special groups', [level('Pregnancy', rule.preg), level('Breastfeeding', rule.lact), level('Kidney', rule.kidney), level('Liver', rule.liver), level('Stomach ulcer', rule.ulcer), rule.allergy && `Allergy: ${rule.allergy}`].filter(Boolean)),
    h('section', null, h('h4', null, 'Sources'), h('ul', null, rule.sources.map((s) => h('li', null, h('a', { href: s.u, target: '_blank', rel: 'noopener noreferrer' }, s.t)))),
      rule.approvedAt && h('p', { class: 'hint' }, `Approved ${date(rule.approvedAt)}`)));
}

const warnBox = (c) => notice(c.level === 'avoid' ? 'stop' : 'warn strong', c.title, c.text);
export const contraBanner = (rule) => alwaysWarn(rule).map(warnBox);

function card(r, patient) {
  const { rule, product } = r;
  const head = h('header', null, h('h2', null, r.label), rule && product && h('p', { class: 'sub' }, rule.name), rule?.status === 'draft' && h('p', { class: 'draft' }, 'Draft. Users cannot see this dose until you approve it.'));
  if (!rule) {
    return h('article', { class: 'card' }, head,
      r.rules.flatMap((x) => contraBanner(x).map((n) => (n.prepend(h('span', { class: 'from' }, `${x.name}: `)), n))),
      h('p', { class: 'big-note' }, r.tokens.length > 1 ? 'No dose available for this combination.' : 'No dose available yet.'),
      h('p', { class: 'hint' }, 'Follow the product leaflet or a reference.'));
  }
  const a = assess(rule, patient);
  // A ticked condition already has its own, more specific notice.
  const always = a.always.filter((c) => !(c.on === 'pregnancy' ? patient.pregnant : patient.breastfeeding));
  const body = [];
  if (a.status === 'stop') body.push(h('p', { class: 'big-note stop-text' }, 'Do not give'));
  if (a.status === 'need-weight') body.push(h('p', { class: 'big-note' }, 'Enter the weight to get this dose.'));
  if (a.status === 'need-age') body.push(h('p', { class: 'big-note' }, 'Enter the age to get this dose.'));
  if (a.status === 'refer') body.push(h('p', { class: 'big-note stop-text' }, 'No OTC dose for this patient. Refer to a doctor.'));
  for (const g of a.groups) {
    const { good, bad } = groupProducts(r.products, g, patient);
    const d = g.dose;
    const own = product && fit(product, g, patient);
    if (product && !own && a.groups.length > 1) continue;
    const best = own?.ok ? own : good[0]?.fit;
    body.push(h('section', { class: 'dose' },
      a.groups.length > 1 && h('h3', null, g.grp),
      h('p', { class: 'amount' }, own?.ok ? own.text : d.head),
      own?.ok && own.text !== d.head && h('p', { class: 'mg' }, d.head),
      h('p', { class: 'freq' }, d.freq),
      (d.maxDoses || d.maxDay) && h('p', { class: 'max' }, 'Maximum in 24 hours: ', [d.maxDoses && `${d.maxDoses} dose${d.maxDoses === 1 ? '' : 's'}`, d.maxDay && `${d.maxDay.toLocaleString('en-US')} ${d.unit}`].filter(Boolean).join(', ')),
      d.duration && h('p', { class: 'max' }, d.duration),
      d.note && h('p', { class: 'max' }, d.note),
      product && !own?.ok && notice('warn', 'This product does not suit this patient', own?.reason || 'There is no dose for this form.'),
      own?.ok && own.ml && syringe(own.ml[1]),
      good.length
        ? (product && own?.ok ? (x) => more('Other brands and strengths', x) : (x) => x)(h('div', { class: 'strengths' }, good.map((s, i) => h('div', { class: 'strength' },
            h('p', { class: 'kind' }, s.kind, i === 0 && good.length > 1 && !product && h('span', { class: 'tag' }, 'Easiest to give')),
            s.fit.text !== d.head && h('p', { class: 'give' }, 'Give ', h('b', null, s.fit.text)),
            i === 0 && !product && s.fit.ml && syringe(s.fit.ml[1]),
            brands(s.products)))))
        : !best && h('p', { class: 'hint' }, 'No product in the list has a strength that gives this dose.'),
      bad.length > 0 && more('Strengths that do not suit this patient', h('ul', null, bad.map((s) => h('li', null, h('b', null, s.kind), `: ${s.fit.reason} (${s.products.slice(0, 4).map((p) => p.n).join(', ')}${s.products.length > 4 ? ` and ${s.products.length - 4} more` : ''})`))))));
  }
  return h('article', { class: 'card' + (a.status === 'stop' ? ' stopped' : '') }, head,
    a.stops.map((s) => notice('stop', s.title, s.text)),
    always.map(warnBox),
    a.cautions.map((c) => notice('warn', c.title, c.text)),
    a.notes.map((c) => notice('ok', c.title, c.text)),
    body,
    more('Advice, warnings and sources', infoBlocks(rule)));
}

export function calculator() {
  const p = state.patient;
  const out = h('div', { class: 'out', 'aria-live': 'polite' });
  let counted = '';
  const run = () => {
    const patient = patientFor(p);
    const items = state.picked.map(resolve);
    if (!items.length) {
      out.replaceChildren(h('div', { class: 'empty' }, h('h2', null, 'Add a medicine to see the dose'), h('p', null, 'Enter the age or weight, then search for an ingredient or a brand. You can add several.')));
      return;
    }
    if (patient.age == null && patient.weight == null) {
      out.replaceChildren(h('div', { class: 'empty' }, h('h2', null, 'Enter the age or weight'), h('p', null, 'Both together give the most exact dose.')));
      return;
    }
    const dup = duplicates(items.map((r) => ({ label: r.label, tokens: r.tokens, rules: r.rules })));
    out.replaceChildren(
      ...(oddWeight(patient.age, patient.weight) ? [notice('warn', 'Check the age and weight', 'They do not look right together.')] : []),
      ...dup.map((d) => notice('stop', d.title, d.text)),
      ...items.map((r) => card(r, patient)));
    const sig = JSON.stringify([p, state.picked]);
    if (sig !== counted) { clearTimeout(run.t); run.t = setTimeout(() => { counted = sig; track('dose_check'); if (state.protocol) track('protocol_use'); }, 1500); }
  };
  const numInput = (k, props) => h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: p[k], oninput: (e) => { p[k] = e.target.value; run(); }, ...props });
  const flag = (k, label) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(p[k]), onclick: (e) => { p[k] = !p[k]; e.currentTarget.setAttribute('aria-pressed', p[k]); if (k === 'pregnant') tri.hidden = !p[k]; run(); } }, label);
  const unit = h('select', { 'aria-label': 'Age unit', onchange: (e) => { p.unit = e.target.value; run(); } }, ['years', 'months'].map((u) => h('option', { value: u, selected: p.unit === u }, u)));
  const tri = h('div', { class: 'field', hidden: !p.pregnant }, h('label', { for: 'tri' }, 'Trimester'),
    h('select', { id: 'tri', onchange: (e) => { p.trimester = e.target.value; run(); } }, [['', 'Not sure'], ['1', 'First (weeks 1 to 12)'], ['2', 'Second (weeks 13 to 27)'], ['3', 'Third (week 28 onwards)']].map(([v, t]) => h('option', { value: v, selected: p.trimester === v }, t))));
  const reset = () => { Object.assign(p, blankPatient()); state.picked = []; state.protocol = null; dispatchEvent(new HashChangeEvent('hashchange')); };
  const protocols = h('select', { id: 'proto', onchange: (e) => {
    const x = state.protocols.find((q) => String(q.id) === e.target.value);
    state.protocol = x?.id ?? null;
    state.picked = x ? structuredClone(x.items) : [];
    dispatchEvent(new HashChangeEvent('hashchange'));
  } }, h('option', { value: '' }, 'None'), state.protocols.map((x) => h('option', { value: x.id, selected: x.id === state.protocol }, x.name)));
  const used = state.protocols.find((x) => x.id === state.protocol);
  run();
  return h('div', { class: 'calc' },
    h('form', { class: 'patient', onsubmit: (e) => e.preventDefault() },
      h('div', { class: 'top' }, h('h1', null, 'Find the dose'), h('button', { type: 'button', class: 'link', onclick: reset }, 'New patient')),
      h('div', { class: 'two' },
        h('div', { class: 'field' }, h('label', { for: 'age' }, 'Age'), h('div', { class: 'join' }, numInput('age', { id: 'age' }), unit)),
        h('div', { class: 'field' }, h('label', { for: 'weight' }, 'Weight'), h('div', { class: 'join' }, numInput('weight', { id: 'weight' }), h('span', null, 'kg')))),
      state.protocols.length > 0 && h('div', { class: 'field' }, h('label', { for: 'proto' }, 'Use a protocol'), protocols, used?.notes && h('p', { class: 'hint' }, used.notes)),
      picker(state.picked, run),
      h('fieldset', null, h('legend', null, 'Does any of this apply?'),
        h('div', { class: 'chips' }, flag('pregnant', 'Pregnant'), flag('breastfeeding', 'Breastfeeding'), flag('allergy', 'Drug allergy'), flag('kidney', 'Kidney disease'), flag('liver', 'Liver disease'), flag('ulcer', 'Stomach ulcer')), tri),
      h('p', { class: 'hint' }, 'Patient details stay on this screen and are never saved.')),
    out);
}
