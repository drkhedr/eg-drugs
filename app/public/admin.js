import { h, field, act, toast, confirmBox, date, list, notice, more } from './ui.js';
import { state, api, loadData } from './store.js';
import { FORMS, ageText } from './engine.js';
import { infoBlocks, contraBanner } from './calculator.js';

const NAMES = { dose_check: 'Dose checks', drug_search: 'Drug searches', drug_details: 'Drug pages opened', protocol_use: 'Protocols used', protocol_create: 'Protocols created', app_open: 'App opened' };
const pages = { '': overview, users, doses, dose: doseReview, edit: doseEdit, strengths };
const nav = [['', 'Overview'], ['users', 'Users'], ['doses', 'Doses'], ['strengths', 'Missing strengths']];

export function admin(page = '', arg) {
  const on = { dose: 'doses', edit: 'doses' }[page] ?? page;
  return h('div', { class: 'narrow' },
    h('nav', { class: 'sub-nav', 'aria-label': 'Admin' }, nav.map(([p, t]) => h('a', { href: `#/admin/${p}`, 'aria-current': on === p ? 'page' : null }, t))),
    (pages[page] || overview)(arg));
}
const load = (fn) => {
  const box = h('div', { class: 'narrow' }, h('p', { class: 'hint' }, 'Loading…'));
  const run = async () => { try { box.replaceChildren(...[await fn(run)].flat().filter(Boolean)); } catch (e) { box.replaceChildren(h('p', { class: 'error' }, e.message), h('button', { class: 'btn quiet', onclick: run }, 'Try again')); } };
  run();
  return box;
};
const s = (t, p, ...k) => h('svg:' + t, p, ...k);

function overview() {
  return load(async () => {
    const d = await api('GET', '/api/admin/stats');
    const u = d.users;
    const tile = (n, t, href) => h(href ? 'a' : 'div', { href }, h('b', null, (n || 0).toLocaleString('en-US')), t);
    const top = Math.max(1, ...d.features.map((f) => f.n));
    const peak = Math.max(4, ...d.days.map((x) => x.n));
    const readout = h('p', { class: 'hint', 'aria-live': 'polite' }, 'Point at or tap a bar for the exact number.');
    const nice = (day) => new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return [
      h('h1', null, 'Overview'),
      h('div', { class: 'tiles' },
        tile(u.pending, 'waiting for activation', '#/admin/users/pending'), tile(u.active, 'active accounts', '#/admin/users/active'),
        tile(d.active7, 'used the app in 7 days'), tile(u.banned, 'banned', '#/admin/users/banned'), tile(d.rules.draft, 'doses to review', '#/admin/doses')),
      h('section', { class: 'chart' }, h('h2', null, 'Most used features, last 30 days'),
        h('div', null, d.features.map((f) => h('div', null,
          h('p', null, NAMES[f.feature], ' ', h('b', null, f.n.toLocaleString('en-US')), h('small', null, ` by ${f.users} user${f.users === 1 ? '' : 's'}`)),
          s('svg', { viewBox: '0 0 300 12', preserveAspectRatio: 'none', 'aria-hidden': 'true', height: 10 }, f.n > 0 && s('rect', { class: 'mark', width: Math.max(2, (f.n / top) * 300), height: 10, rx: 3 })))))),
      h('section', { class: 'chart' }, h('h2', null, 'Activity per day, last 30 days'),
        s('svg', { viewBox: '0 0 330 130', role: 'img', 'aria-label': 'Bar chart of feature uses per day. The table below has the same numbers.' },
          s('path', { class: 'axis', d: 'M28 10.5H330M28 105.5H330' }), s('text', { x: 24, y: 14, 'text-anchor': 'end' }, String(peak)), s('text', { x: 24, y: 109, 'text-anchor': 'end' }, '0'),
          d.days.map((x, i) => {
            const height = (x.n / peak) * 95;
            const show = () => (readout.textContent = `${nice(x.day)}: ${x.n.toLocaleString('en-US')} uses`);
            return [s('rect', { class: 'hit', x: 30 + i * 10, y: 5, width: 10, height: 105, onmouseenter: show, onclick: show }),
              s('rect', { class: 'mark', x: 31 + i * 10, y: 105 - height, width: 8, height, rx: Math.min(3, height / 2), 'pointer-events': 'none' })];
          }),
          s('text', { x: 30, y: 123 }, nice(d.days[0].day)), s('text', { x: 330, y: 123, 'text-anchor': 'end' }, 'Today')),
        readout,
        more('Show as a table', h('table', null, h('thead', null, h('tr', null, h('th', null, 'Day'), h('th', null, 'Uses'))), h('tbody', null, [...d.days].reverse().map((x) => h('tr', null, h('td', null, nice(x.day)), h('td', null, String(x.n)))))))),
    ];
  });
}

function users(first = '') {
  let status = ['pending', 'active', 'banned'].includes(first) ? first : '';
  let offset = 0;
  const box = h('div', { class: 'narrow' });
  const q = h('input', { type: 'search', oninput: () => { clearTimeout(q.t); q.t = setTimeout(() => run(true), 300); } });
  const filter = h('select', { onchange: (e) => { status = e.target.value; run(true); } }, [['', 'All'], ['pending', 'Waiting for activation'], ['active', 'Active'], ['banned', 'Banned']].map(([v, t]) => h('option', { value: v, selected: v === status }, t)));
  let turn = 0;
  const run = async (fresh) => {
    const mine = ++turn;
    if (fresh) offset = 0;
    try {
      const d = await api('GET', `/api/admin/users?status=${status}&offset=${offset}&q=${encodeURIComponent(q.value)}`);
      if (mine !== turn) return;
      if (fresh) box.replaceChildren();
      box.querySelector('.more')?.remove();
      box.append(...d.users.map(row));
      if (!box.children.length) box.append(h('p', { class: 'hint' }, 'No accounts match.'));
      if (d.more) box.append(h('button', { class: 'btn quiet more', onclick: act(async () => { offset += 50; await run(); }) }, 'Show more'));
    } catch (e) { toast(e.message); }
  };
  const set = (u, to, message) => act(async () => {
    if (to === 'banned' && !(await confirmBox(`Ban ${u.name}?`, 'They will be logged out and cannot log in until you lift the ban.', 'Ban user'))) return;
    await api('POST', `/api/admin/users/${u.id}/status`, { status: to });
    toast(message);
    await run(true);
  });
  const label = { pending: 'Waiting for activation', active: 'Active', banned: 'Banned' };
  const row = (u) => h('article', { class: 'user' },
    h('div', { class: 'top' }, h('h2', null, u.name), h('span', { class: `status ${u.status}` }, u.role === 'admin' ? 'Admin' : label[u.status])),
    h('p', null, h('a', { href: `tel:${u.phone}` }, u.phone), u.pharmacy && `, ${u.pharmacy}`),
    h('p', { class: 'hint' }, `Joined ${date(u.created_at)}. Last active: ${date(u.last_seen)}. ${u.checks} dose checks.`),
    u.role !== 'admin' && h('div', { class: 'row' },
      u.status === 'pending' && h('button', { class: 'btn', onclick: set(u, 'active', 'Account activated') }, 'Activate'),
      u.status === 'banned' && h('button', { class: 'btn', onclick: set(u, 'active', 'Ban lifted') }, 'Lift ban'),
      u.status !== 'banned' && h('button', { class: 'btn quiet danger', onclick: set(u, 'banned', 'User banned') }, 'Ban'),
      h('button', { class: 'btn quiet', onclick: act(async () => {
        if (!(await confirmBox(`Reset the password for ${u.name}?`, 'Their current password stops working and they are logged out.', 'Reset password'))) return;
        const r = await api('POST', `/api/admin/users/${u.id}/reset`);
        const d = h('dialog', { 'aria-label': 'Temporary password' }, h('h2', null, 'Temporary password'), h('p', { class: 'temp' }, r.password), h('p', null, `Send it to ${u.name}. It is shown only once, and they choose a new one when they log in.`),
          h('div', { class: 'row' }, h('button', { class: 'btn', onclick: act(async () => { await navigator.clipboard.writeText(r.password); toast('Password copied'); }) }, 'Copy password'), h('button', { class: 'btn quiet', onclick: () => d.close() }, 'Done')));
        d.addEventListener('close', () => d.remove());
        document.body.append(d);
        d.showModal();
      }) }, 'Reset password')));
  run(true);
  return [h('h1', null, 'Users'), h('div', { class: 'two' }, field('Name, number or pharmacy', q), field('Status', filter)), box];
}

function doses() {
  const group = (t, xs) => xs.length > 0 && h('section', null, h('h2', null, `${t} (${xs.length})`), h('ul', { class: 'rows' }, xs.map((r) => h('li', null, h('a', { href: `#/admin/dose/${r.id}` }, h('b', null, r.name), h('small', null, r.cls || ''))))));
  return [h('div', { class: 'top' }, h('h1', null, 'Doses'), h('a', { class: 'btn', href: '#/admin/edit/new' }, 'Add ingredient')),
    h('p', null, 'Users only see approved doses. Any edit sends a dose back for review.'),
    group('Waiting for your review', state.rules.filter((r) => r.status === 'draft')), group('Approved', state.rules.filter((r) => r.status === 'approved'))];
}

const whoFor = (b) => {
  const a = b.ageTo == null ? (b.ageFrom ? `${ageText(b.ageFrom)} and over` : 'Any age') : `${ageText(b.ageFrom || 0)} to under ${ageText(b.ageTo)}`;
  const w = b.wFrom != null || b.wTo != null ? `, ${[b.wFrom != null && `from ${b.wFrom} kg`, b.wTo != null && `up to ${b.wTo} kg`].filter(Boolean).join(' and ')}` : '';
  return a + w;
};
const howMuch = (b) => {
  if (b.per === 'text') return b.text;
  const r = b.hi == null || b.hi === b.lo ? b.lo : `${b.lo} to ${b.hi}`;
  return `${r} ${{ kg: 'mg per kg', ml: 'mL', dose: 'mg' }[b.per]}${b.cap ? `, never more than ${b.cap} mg in one dose` : ''}`;
};

function doseReview(id) {
  const r = state.rules.find((x) => x.id === id);
  if (!r) return h('p', null, 'Dose not found.');
  const change = (path, body, message) => act(async () => { await api('POST', `/api/admin/rules/${r.id}/${path}`, body); await loadData(); toast(message); location.hash = '#/admin/doses'; });
  return [h('h1', null, r.name),
    r.status === 'draft' ? notice('warn', 'Draft', 'Check every line against the sources before you approve it.') : notice('ok', 'Approved', `Live for users since ${date(r.approvedAt)}.`),
    contraBanner(r),
    h('h2', null, 'Doses'),
    r.bands.map((b) => h('div', { class: 'band' }, h('h3', null, `${b.grp}: ${whoFor(b)}`), h('p', null, h('b', null, howMuch(b)), `, ${b.freq.charAt(0).toLowerCase()}${b.freq.slice(1)}`),
      list([b.maxDoses && `At most ${b.maxDoses} doses in 24 hours`, (b.maxDay || b.maxDayKg) && `At most ${[b.maxDayKg && `${b.maxDayKg} mg per kg`, b.maxDay && `${b.maxDay} ${b.per === 'ml' ? 'mL' : 'mg'}`].filter(Boolean).join(' or ')} in 24 hours${b.maxDay && b.maxDayKg ? ', whichever is lower' : ''}`,
        b.weightOnly && `Can be used with weight only, from ${b.wFrom} kg`, b.conc && `Only for products of ${b.conc[0]} to ${b.conc[1]} mg per mL`, `Forms: ${b.forms.join(', ')}`, b.duration, b.note].filter(Boolean)))),
    h('div', { class: 'card' }, infoBlocks(r)),
    h('div', { class: 'row' },
      r.status === 'draft' ? h('button', { class: 'btn', onclick: change('approve', { version: r.version }, `${r.name} approved`) }, 'Approve') : h('button', { class: 'btn quiet danger', onclick: change('withdraw', {}, `${r.name} withdrawn`) }, 'Withdraw approval'),
      h('a', { class: 'btn quiet', href: `#/admin/edit/${r.id}` }, 'Edit'),
      h('button', { class: 'btn quiet', onclick: () => { state.picked = [{ k: 'i', v: r.match[0] }]; state.protocol = null; location.hash = '#/'; } }, 'Try it on a patient'))];
}

const LISTS = [['uses', 'Used for'], ['counsel', 'Tell the patient'], ['refer', 'Refer to a doctor if'], ['warn', 'Do not use or take care'], ['interact', 'Interactions']];
const LEVEL = [['ok', 'Can be used'], ['caution', 'Caution'], ['refer', 'Not recommended'], ['avoid', 'Contraindicated']];

function doseEdit(id) {
  const old = id === 'new' ? null : state.rules.find((x) => x.id === id);
  if (id !== 'new' && !old) return h('p', null, 'Dose not found.');
  const r = structuredClone(old || { id: '', name: '', cls: '', match: [], bands: [{ grp: 'By mouth', per: 'dose', forms: ['tablet', 'liquid'], freq: '' }], preg: { t1: 'caution', t2: 'caution', t3: 'caution', text: '' }, lact: { level: 'caution', text: '' }, sources: [] });
  const txt = (o, k, props) => h('input', { value: o[k] ?? '', oninput: (e) => (o[k] = e.target.value), ...props });
  const number = (o, k) => h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal', value: o[k] ?? '', oninput: (e) => { if (e.target.value === '') delete o[k]; else o[k] = Number(e.target.value); } });
  const choose = (o, k, opts, then) => h('select', { onchange: (e) => { o[k] = e.target.value; then?.(); } }, opts.map(([v, t]) => h('option', { value: v, selected: o[k] === v }, t)));
  const lines = (k) => { const t = h('textarea', { rows: 4, oninput: (e) => (r[k] = e.target.value.split('\n').map((x) => x.trim()).filter(Boolean)) }); t.value = (r[k] || []).join('\n'); return t; };
  const bands = h('div', { class: 'narrow' });
  const draw = () => bands.replaceChildren(...r.bands.map((b, i) => h('fieldset', { class: 'band' }, h('legend', null, `Dose ${i + 1}`),
    h('div', { class: 'grid3' }, field('Route', txt(b, 'grp')), field('From age (months)', number(b, 'ageFrom')), field('To under (months)', number(b, 'ageTo')), field('From weight (kg)', number(b, 'wFrom')), field('Up to weight (kg)', number(b, 'wTo'))),
    field('Dose type', choose(b, 'per', [['dose', 'mg per dose'], ['kg', 'mg per kg'], ['ml', 'mL per dose'], ['text', 'Written instruction']], draw)),
    b.per === 'text' ? field('Instruction', txt(b, 'text')) : h('div', { class: 'grid3' }, field('Lowest', number(b, 'lo')), field('Highest', number(b, 'hi')), b.per === 'kg' && field('Largest single dose (mg)', number(b, 'cap'))),
    field('How often', txt(b, 'freq', { placeholder: 'Every 4 to 6 hours' })),
    h('div', { class: 'grid3' }, field('Most doses in 24 h', number(b, 'maxDoses')), field('Most in 24 h (mg or mL)', number(b, 'maxDay')), field('Most in 24 h (mg per kg)', number(b, 'maxDayKg')), field('Most tablets per dose', number(b, 'maxUnits'))),
    b.per === 'kg' && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!b.weightOnly, onchange: (e) => (b.weightOnly = e.target.checked) }), 'Can be used when only the weight is known'),
    h('div', null, h('p', { class: 'label' }, 'Forms'), h('div', { class: 'chips' }, FORMS.map((f) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(b.forms.includes(f)), onclick: (e) => { b.forms = b.forms.includes(f) ? b.forms.filter((x) => x !== f) : [...b.forms, f]; e.currentTarget.setAttribute('aria-pressed', b.forms.includes(f)); } }, f)))),
    h('div', { class: 'grid3' }, field('Lowest mg per mL', concInput(b, 0), 'Optional. Limits products by strength.'), field('Highest mg per mL', concInput(b, 1))),
    field('How long', txt(b, 'duration')), field('Note', txt(b, 'note')),
    r.bands.length > 1 && h('button', { type: 'button', class: 'btn quiet danger', onclick: () => { r.bands.splice(i, 1); draw(); } }, 'Remove this dose'))),
    h('button', { type: 'button', class: 'btn quiet', onclick: () => { const last = structuredClone(r.bands.at(-1)); r.bands.push({ grp: last.grp, per: last.per, forms: last.forms, freq: last.freq }); draw(); } }, 'Add another dose'));
  draw();
  const special = (k, name) => { r[k] ||= { level: '', text: '' }; return h('div', { class: 'band' }, field(name, choose(r[k], 'level', [['', 'Not set'], ...LEVEL])), field('Advice', txt(r[k], 'text'))); };
  const match = txt({ v: r.match.join(', ') }, 'v', { oninput: (e) => (r.match = e.target.value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)), list: 'keys' });
  const sources = h('textarea', { rows: 4, oninput: (e) => (r.sources = e.target.value.split('\n').map((x) => x.trim()).filter(Boolean).map((x) => { const m = x.match(/^(.*?)\s*(https:\/\/\S+)$/); return m ? { t: m[1] || m[2], u: m[2] } : { t: x, u: '' }; })) });
  sources.value = r.sources.map((x) => `${x.t} ${x.u}`).join('\n');
  return [h('h1', null, old ? `Edit ${old.name}` : 'Add ingredient'),
    old?.status === 'approved' && notice('warn', 'Saving withdraws this dose', 'Users stop seeing it until you approve it again.'),
    h('form', { onsubmit: act(async () => {
      for (const k of ['kidney', 'liver', 'ulcer']) if (r[k] && !r[k].level && !r[k].text) delete r[k];
      if (!old) r.id = r.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
      await api('PUT', `/api/admin/rules/${r.id}`, { rule: r, isNew: !old });
      await loadData();
      toast('Saved as draft');
      location.hash = `#/admin/dose/${r.id}`;
    }) },
      field('Name', txt(r, 'name', { required: true })), field('Type of medicine', txt(r, 'cls'), 'Two medicines of the same type trigger a warning.'),
      field('Ingredient in the drug list', match, 'As written in the drug list. Separate spellings with commas.'),
      h('datalist', { id: 'keys' }, state.ingredients.filter((i) => !i.rule && i.count > 2).slice(0, 1500).map((i) => h('option', { value: i.key }))),
      bands,
      h('div', { class: 'band' }, h('h2', null, 'Pregnancy'), h('div', { class: 'grid3' }, ['t1', 't2', 't3'].map((t, i) => field(['First trimester', 'Second trimester', 'Third trimester'][i], choose(r.preg, t, LEVEL)))), field('Advice', txt(r.preg, 'text'))),
      special('lact', 'Breastfeeding'), special('kidney', 'Kidney disease'), special('liver', 'Liver disease'), special('ulcer', 'Stomach ulcer'),
      field('Allergy', txt(r, 'allergy')), LISTS.map(([k, t]) => field(t, lines(k), 'One per line')), field('Sources', sources, 'One per line: title, then the https link'),
      h('div', { class: 'row' }, h('button', { class: 'btn' }, 'Save as draft'), h('a', { class: 'btn quiet', href: old ? `#/admin/dose/${old.id}` : '#/admin/doses' }, 'Cancel')))];
}
function concInput(b, i) {
  const set = (v) => { const c = b.conc || [null, null]; c[i] = v; if (c[0] == null && c[1] == null) delete b.conc; else b.conc = c; };
  return h('input', { type: 'number', min: 0, step: 'any', value: b.conc?.[i] ?? '', oninput: (e) => set(e.target.value === '' ? null : Number(e.target.value)) });
}

function strengths() {
  const covered = new Set(state.rules.filter((r) => r.bands.some((b) => b.per !== 'text' && b.per !== 'ml' || b.conc)).flatMap((r) => r.match));
  const usable = ['tablet', 'soft-tablet', 'sachet', 'liquid', 'drops', 'nasal', 'topical', 'vaginal'];
  const fixed = new Set(state.strengths.map((x) => x.product_id));
  const all = state.products.filter((p) => fixed.has(p.id) || (covered.has(p.key) && usable.includes(p.f) && !p.mr && !p.mg && !p.mm));
  const box = h('ul', { class: 'rows' });
  // [unit shown to the admin, how many of that unit make 1 mg per mL]
  const unitOf = (p) => ({ tablet: ['mg'], 'soft-tablet': ['mg'], sachet: ['mg'], liquid: ['mg per 5 mL', 5], drops: ['mg per mL', 1] }[p.f] || ['%', 0.1]);
  const row = (p) => {
    const [unit, per] = unitOf(p);
    const i = h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal', value: (per ? p.mm && Number((p.mm * per).toPrecision(6)) : p.mg) ?? '', 'aria-label': `Strength of ${p.n}` });
    return h('li', null, h('form', { class: 'user', onsubmit: act(async () => {
      const v = i.value === '' ? null : Number(i.value);
      await api('PUT', `/api/admin/strengths/${p.id}`, per ? { mgMl: v === null ? null : v / per } : { mg: v });
      await loadData();
      toast(v === null ? 'Strength removed' : 'Strength saved');
    }) }, h('b', null, p.n), h('div', { class: 'row' }, h('div', { class: 'join' }, i, h('span', null, unit)), h('button', { class: 'btn quiet' }, 'Save'))));
  };
  box.append(...all.map(row));
  return [h('h1', null, 'Missing strengths'), h('p', null, 'These products have no strength in their name, so no dose is shown for them. Enter it from the pack.'), all.length ? box : h('p', { class: 'hint' }, 'Nothing is missing.')];
}
