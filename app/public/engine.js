// Dose engine. Pure functions, shared by the app, the Worker and the tests.
// It only applies rules; every number comes from a rule record.

export const FORMS = ['tablet', 'soft-tablet', 'sachet', 'liquid', 'drops', 'nasal', 'topical', 'vaginal', 'rectal', 'lozenge'];
// 'refer' means the product information advises against it unless a doctor decides;
// 'avoid' means contraindicated, so no dose is shown.
export const LEVELS = ['ok', 'caution', 'refer', 'avoid'];
const RANK = { ok: 0, caution: 1, refer: 2, avoid: 3 };

const clean = (x, d = 2) => Number(x.toFixed(d));
export const num = (x) => clean(x).toLocaleString('en-US', { maximumFractionDigits: 2 });
const range = (a, b, unit) => (a === b ? `${num(a)} ${unit}` : `${num(a)} to ${num(b)} ${unit}`);

export function ageText(months) {
  if (months < 24) return `${months} month${months === 1 ? '' : 's'}`;
  const y = clean(months / 12, 1);
  return `${y} years`;
}

export const keyOf = (tokens) => tokens.join('+');
export const findRule = (rules, key) => rules.find((r) => r.match.includes(key));

/** Worst pregnancy level for the given trimester ('1','2','3' or '' when not known). */
export function pregnancyLevel(rule, trimester) {
  const p = rule.preg;
  if (!p) return 'caution';
  if (trimester) return p['t' + trimester];
  return ['t1', 't2', 't3'].map((t) => p[t]).sort((a, b) => RANK[b] - RANK[a])[0];
}

/** Pregnancy and breastfeeding warnings shown on every result, whether or not the box is ticked. */
export function alwaysWarn(rule) {
  const out = [];
  const names = { 1: 'first', 2: 'second', 3: 'third' };
  const words = { avoid: 'Contraindicated', refer: 'Not recommended' };
  for (const level of ['avoid', 'refer']) {
    const at = [1, 2, 3].filter((t) => rule.preg?.['t' + t] === level);
    const when = at.length === 3 ? '' : ` (${at.map((t) => names[t]).join(' and ')} trimester)`;
    if (at.length) out.push({ on: 'pregnancy', level, title: `${words[level]} in pregnancy${when}`, text: out.length ? '' : rule.preg.text });
  }
  const l = rule.lact?.level;
  if (words[l]) out.push({ on: 'breastfeeding', level: l, title: `${words[l]} in breastfeeding`, text: rule.lact.text });
  return out;
}

const needsWeight = (b) => b.per === 'kg' || b.wFrom != null || b.wTo != null;
const weightFits = (b, w) => (b.wFrom == null || w >= b.wFrom) && (b.wTo == null || w <= b.wTo);
const ageFits = (b, a) => a >= (b.ageFrom ?? 0) && (b.ageTo == null || a < b.ageTo);

function pickBand(bands, { age, weight }) {
  if (age != null) {
    const inAge = bands.filter((b) => ageFits(b, age));
    if (!inAge.length) return { need: null };
    const ready = inAge.find((b) => !needsWeight(b) || (weight != null && weightFits(b, weight)));
    if (ready) return { band: ready };
    return { need: weight == null ? 'weight' : null };
  }
  if (weight != null) {
    // Weight alone is only enough for a band the rule marks as safe to use that way.
    const band = bands.find((b) => b.per === 'kg' && b.weightOnly && weightFits(b, weight));
    if (band) return { band, confirmAge: band };
  }
  return { need: 'age' };
}

export function bandDose(b, weight) {
  const d = { per: b.per, freq: b.freq, maxDoses: b.maxDoses ?? null, note: b.note || '', duration: b.duration || '' };
  if (b.per === 'text') return { ...d, head: b.text, maxDay: b.maxDay ?? null, unit: 'mg' };
  const k = b.per === 'kg' ? weight : 1;
  const cap = b.cap ?? Infinity;
  const lo = Math.min(b.lo * k, cap);
  const hi = Math.min((b.hi ?? b.lo) * k, cap);
  const maxDay = Math.min(b.maxDay ?? Infinity, b.maxDayKg && weight != null ? b.maxDayKg * weight : Infinity);
  const unit = b.per === 'ml' ? 'mL' : 'mg';
  const whole = (x) => (unit === 'mg' && x >= 20 ? Math.floor(x + 1e-9) : Math.floor(x * 100 + 1e-6) / 100);
  return { ...d, lo, hi, unit, maxDay: Number.isFinite(maxDay) ? whole(maxDay) : null, head: range(whole(lo), whole(hi), unit) };
}

/**
 * patient: { age: months|null, weight: kg|null, pregnant, trimester, breastfeeding,
 *            allergy, kidney, liver, ulcer }
 */
export function assess(rule, patient) {
  const stops = [];
  const cautions = [];
  const notes = [];
  const add = (level, title, text) => {
    (level === 'avoid' ? stops : level === 'ok' ? notes : cautions).push({ title, text: text || '' });
  };
  if (patient.pregnant) {
    const level = pregnancyLevel(rule, patient.trimester);
    const when = patient.trimester ? ` (trimester ${patient.trimester})` : ' (trimester not given)';
    add(level, { avoid: 'Contraindicated in pregnancy', caution: 'Caution in pregnancy', refer: 'Not recommended in pregnancy', ok: 'Can be used in pregnancy' }[level] + when, rule.preg?.text);
  }
  if (patient.breastfeeding) {
    const level = rule.lact?.level || 'caution';
    add(level, { avoid: 'Contraindicated in breastfeeding', caution: 'Caution in breastfeeding', refer: 'Not recommended in breastfeeding', ok: 'Can be used in breastfeeding' }[level], rule.lact?.text);
  }
  for (const [k, name] of [['kidney', 'kidney disease'], ['liver', 'liver disease'], ['ulcer', 'stomach ulcer']]) {
    if (!patient[k]) continue;
    const c = rule[k];
    if (c) add(c.level, { avoid: `Do not give in ${name}`, caution: `Caution in ${name}`, refer: `Not recommended in ${name}`, ok: `No change needed in ${name}` }[c.level], c.text);
    else add('caution', `No approved advice for ${name}`, 'Check a reference or refer.');
  }
  if (patient.allergy) add('caution', 'Check the allergy before giving', rule.allergy);

  const groups = [];
  let need = null;
  let confirm = null;
  for (const g of [...new Set(rule.bands.map((b) => b.grp))]) {
    const bands = rule.bands.filter((b) => b.grp === g);
    const r = pickBand(bands, patient);
    if (r.band) {
      groups.push({ grp: g, band: r.band, dose: bandDose(r.band, patient.weight) });
      if (r.confirmAge?.ageFrom) confirm = Math.max(confirm || 0, r.confirmAge.ageFrom);
    } else if (r.need) need = need || r.need;
  }
  if (confirm) cautions.unshift({ title: `Confirm the patient is at least ${ageText(confirm)} old`, text: 'The dose below uses weight only.' });

  let status = 'dose';
  if (stops.length) status = 'stop';
  else if (!groups.length) status = need ? `need-${need}` : 'refer';
  return { status, groups: status === 'dose' ? groups : [], stops, cautions, notes, always: alwaysWarn(rule) };
}

const floorTo = (x, step) => Math.floor(x / step + 1e-6) * step;
const ceilTo = (x, step) => Math.ceil(x / step - 1e-6) * step;

const unitName = (p, n) => {
  const s = /\bcaps?\b|capsule|\dcaps?\b/i.test(p.n) ? 'capsule' : p.f === 'sachet' ? 'sachet' : p.f === 'rectal' ? 'suppository' : /film|odf/i.test(p.n) && !/tab|f\.c/i.test(p.n) ? 'film' : 'tablet';
  return n === 1 ? s : s === 'suppository' ? 'suppositories' : s + 's';
};

/** How much of this product gives the band's dose, or why it can't be used. */
export function fit(product, group, patient) {
  const { band, dose } = group;
  const no = (reason) => ({ ok: false, reason });
  if (!band.forms.includes(product.f)) return null;
  if (product.mr) return no('Modified release. Follow its own leaflet.');
  const c = band.conc;
  if (c) {
    if (!product.mm && product.mg) return null;
    if (!product.mm) return no('Concentration missing');
    if (product.mm < c[0] * 0.999 || product.mm > c[1] * 1.001) return no('Different strength. Not for this dose.');
  }
  if (dose.per === 'text') return { ok: true, text: band.text, rank: 0 };
  if (dose.per === 'ml') return { ok: true, text: range(clean(dose.lo), clean(dose.hi), 'mL'), ml: [dose.lo, dose.hi], rank: 0 };

  const adult = patient.age != null && patient.age >= 144;
  if (product.f === 'liquid' || product.f === 'drops' || (product.f === 'sachet' && product.mm)) {
    if (!product.mm) return no('Concentration missing');
    const a = dose.lo / product.mm;
    const b = dose.hi / product.mm;
    const step = b < 2.5 || product.f === 'drops' ? 0.1 : 0.5;
    const hi = floorTo(b, step);
    const lo = Math.min(ceilTo(a, step), hi);
    if (hi < 0.1 || hi * product.mm < dose.lo * 0.9) return no('Too concentrated to measure this dose');
    if (lo > 30) return no('Volume too large');
    return { ok: true, text: range(clean(lo), clean(hi), 'mL'), ml: [clean(lo), clean(hi)], rank: (adult ? 2 : 0) + (product.f === 'drops' ? (hi <= 2.5 ? 0 : 3) : hi >= 2 && hi <= 15 ? 0 : 1) };
  }
  if (!product.mg && product.mm) return null;
  if (!product.mg) return no('Strength missing');
  const young = patient.age != null ? patient.age < 72 : patient.weight != null && patient.weight < 20;
  if (young && product.f === 'tablet') return no('Use a liquid under 6 years');
  const counts = [];
  for (let n = 1; n <= (band.maxUnits ?? 2); n++) {
    const mg = n * product.mg;
    if (mg >= dose.lo * 0.999 && mg <= dose.hi * 1.001) counts.push(n);
  }
  if (!counts.length) return no(product.mg > dose.hi ? 'Too strong for this patient' : 'Too weak for this dose');
  const [lo, hi] = [counts[0], counts.at(-1)];
  return { ok: true, text: lo === hi ? `${lo} ${unitName(product, lo)}` : `${lo} to ${hi} ${unitName(product, hi)}`, rank: lo - 1 };
}

const FORM_NAMES = { tablet: 'Tablet or capsule', 'soft-tablet': 'Chewable, dispersible or effervescent', sachet: 'Sachet', liquid: 'Oral liquid', drops: 'Oral drops', nasal: 'Nasal', topical: 'Skin', vaginal: 'Vaginal', rectal: 'Rectal', lozenge: 'Lozenge' };
export function strengthText(p) {
  if (p.mm) {
    if (['topical', 'nasal', 'vaginal'].includes(p.f)) return `${clean(p.mm / 10, 3)}%`;
    return p.f === 'drops' ? `${num(p.mm)} mg per mL` : `${num(p.mm * 5)} mg per 5 mL`;
  }
  return p.mg ? `${num(p.mg)} mg` : '';
}
export const productKind = (p) => [FORM_NAMES[p.f] || 'Other form', strengthText(p)].filter(Boolean).join(' ');

/** Products grouped by form and strength, best first; unsuitable ones kept apart. */
export function groupProducts(products, group, patient) {
  const good = new Map();
  const bad = new Map();
  for (const p of products) {
    const f = fit(p, group, patient);
    if (!f) continue;
    const key = `${productKind(p)}|${f.ok ? f.text : f.reason}`;
    const m = f.ok ? good : bad;
    if (!m.has(key)) m.set(key, { kind: productKind(p), fit: f, form: p.f, products: [] });
    m.get(key).products.push(p);
  }
  const sorted = [...good.values()].sort((a, b) => a.fit.rank - b.fit.rank || b.products.length - a.products.length);
  return { good: sorted, bad: [...bad.values()] };
}

/** Same ingredient, or two medicines from one class, across the selected items. */
export function duplicates(items) {
  const out = [];
  const seen = new Map();
  for (const it of items) for (const t of it.tokens) seen.set(t, [...(seen.get(t) || []), it.label]);
  for (const [t, labels] of seen) if (labels.length > 1) out.push({ title: `${t[0].toUpperCase() + t.slice(1)} is in more than one item`, text: labels.join(' and ') });
  const cls = new Map();
  for (const it of items) for (const r of it.rules) if (r.cls) cls.set(r.cls, (cls.get(r.cls) || new Map()).set(r.id, r.name));
  for (const [c, m] of cls) if (m.size > 1) out.push({ title: `Two medicines of the same type: ${c}`, text: [...m.values()].join(' and ') });
  return out;
}

/** A rough typing check only; it never changes a dose. */
export function oddWeight(age, weight) {
  if (age == null || weight == null) return false;
  if (age >= 216) return weight < 30 || weight > 250;
  const y = age / 12;
  const typical = y < 1 ? 3.5 + age * 0.55 : y <= 5 ? 2 * y + 8 : 3 * y + 7;
  return weight < typical * 0.55 || weight > typical * 2.2;
}

/** Returns a list of problems; empty means the rule can be saved. */
export function validateRule(r) {
  const e = [];
  const str = (v) => typeof v === 'string' && v.trim() !== '';
  const nn = (v) => v == null || (typeof v === 'number' && Number.isFinite(v) && v >= 0);
  if (!r || typeof r !== 'object') return ['Nothing to save'];
  if (!/^[a-z0-9-]{2,40}$/.test(r.id || '')) e.push('Short name must use small letters, numbers and dashes');
  if (!str(r.name)) e.push('Name is missing');
  if (!Array.isArray(r.match) || !r.match.length || !r.match.every(str)) e.push('Database ingredient is missing');
  if (!Array.isArray(r.sources) || !r.sources.length || !r.sources.every((s) => str(s.t) && /^https:\/\//.test(s.u || ''))) e.push('Add at least one source with an https link');
  if (!r.preg || !['t1', 't2', 't3'].every((t) => LEVELS.includes(r.preg[t])) || !str(r.preg.text)) e.push('Pregnancy advice is incomplete');
  if (!r.lact || !LEVELS.includes(r.lact.level) || !str(r.lact.text)) e.push('Breastfeeding advice is incomplete');
  for (const k of ['kidney', 'liver', 'ulcer']) if (r[k] && (!LEVELS.includes(r[k].level) || !str(r[k].text))) e.push(`Advice for ${k} is incomplete`);
  for (const k of ['uses', 'warn', 'interact', 'counsel', 'refer']) if (r[k] != null && (!Array.isArray(r[k]) || !r[k].every(str))) e.push(`"${k}" must be a list of text`);
  if (!Array.isArray(r.bands) || !r.bands.length) return [...e, 'Add at least one dose'];
  r.bands.forEach((b, i) => {
    const at = `Dose ${i + 1}: `;
    if (!str(b.grp)) e.push(at + 'route is missing');
    if (!['dose', 'kg', 'ml', 'text'].includes(b.per)) e.push(at + 'dose type is not valid');
    if (!Array.isArray(b.forms) || !b.forms.length || !b.forms.every((f) => FORMS.includes(f))) e.push(at + 'choose at least one form');
    if (!['ageFrom', 'ageTo', 'wFrom', 'wTo', 'lo', 'hi', 'cap', 'maxDoses', 'maxDay', 'maxDayKg', 'maxUnits'].every((k) => nn(b[k]))) e.push(at + 'numbers must be zero or more');
    if (b.ageTo != null && b.ageTo <= (b.ageFrom ?? 0)) e.push(at + 'the "to" age must be above the "from" age');
    if (b.per === 'text') {
      if (!str(b.text)) e.push(at + 'write the dose');
    } else {
      if (!(b.lo > 0)) e.push(at + 'lowest dose is missing');
      if (b.hi != null && b.hi < b.lo) e.push(at + 'highest dose is below the lowest');
      if (b.per === 'kg' && !(b.cap > 0)) e.push(at + 'a weight-based dose needs a maximum single dose');
      if (b.per === 'kg' && b.weightOnly && !(b.wFrom > 0)) e.push(at + 'weight-only use needs a minimum weight');
    }
    if (b.conc && !(Array.isArray(b.conc) && b.conc.length === 2 && b.conc[0] > 0 && b.conc[1] >= b.conc[0])) e.push(at + 'concentration range is not valid');
    if (!str(b.freq)) e.push(at + 'frequency is missing');
  });
  return e;
}
