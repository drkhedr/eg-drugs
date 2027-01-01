import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, fit, groupProducts, duplicates, oddWeight, validateRule } from '../public/engine.js';

// A made-up medicine: these numbers test the arithmetic and are not clinical.
const rule = {
  id: 'testol', name: 'Testol', cls: 'test', match: ['testol'],
  bands: [
    { grp: 'By mouth', per: 'kg', ageFrom: 3, ageTo: 144, wFrom: 5, weightOnly: true, wTo: 40, lo: 10, hi: 15, cap: 500, maxDoses: 4, maxDayKg: 50, maxDay: 2000, freq: 'Every 6 hours', forms: ['liquid', 'drops', 'tablet'] },
    { grp: 'By mouth', per: 'dose', ageFrom: 24, ageTo: 48, lo: 180, hi: 180, maxDoses: 4, freq: 'Every 6 hours', forms: ['liquid'] },
    { grp: 'By mouth', per: 'dose', ageFrom: 192, lo: 500, hi: 1000, maxDoses: 4, maxDay: 4000, freq: 'Every 6 hours', forms: ['tablet', 'liquid'] },
  ],
  preg: { t1: 'ok', t2: 'caution', t3: 'avoid', text: 'x' }, lact: { level: 'avoid', text: 'y' }, kidney: { level: 'avoid', text: 'z' },
  sources: [{ t: 'a', u: 'https://example.com' }],
};
const pt = (o) => ({ age: null, weight: null, ...o });
const liquid = (mm) => ({ n: 'x syrup', f: 'liquid', mm });
const one = (p) => assess(rule, p).groups[0];

test('weight dose, capped by the single and daily limits', () => {
  const g = one(pt({ age: 60, weight: 20 }));
  assert.equal(g.dose.head, '200 to 300 mg');
  assert.equal(g.dose.maxDay, 1000);
  assert.equal(one(pt({ age: 140, weight: 39 })).dose.hi, 500);
});
test('age only uses an age dose, otherwise asks for weight', () => {
  assert.equal(one(pt({ age: 30 })).dose.head, '180 mg');
  assert.equal(assess(rule, pt({ age: 60 })).status, 'need-weight');
});
test('weight only asks to confirm the age, and never falls through to an adult dose', () => {
  const a = assess(rule, pt({ weight: 12 }));
  assert.equal(a.status, 'dose');
  assert.match(a.cautions[0].title, /at least 3 months/);
  assert.equal(assess(rule, pt({ weight: 4 })).status, 'need-age');
  assert.equal(assess(rule, pt({ weight: 70 })).status, 'need-age');
});
test('outside every age band is referred', () => {
  assert.equal(assess(rule, pt({ age: 2, weight: 6 })).status, 'refer');
  assert.equal(assess(rule, pt({ age: 160, weight: 50 })).status, 'refer');
});
test('volumes round down and never pass the highest dose', () => {
  for (let w = 5; w < 40; w += 0.3)
    for (const mm of [20, 24, 32, 50, 100]) {
      const g = one(pt({ age: 60, weight: w }));
      const f = fit(liquid(mm), g, pt({ age: 60, weight: w }));
      if (f.ok) assert.ok(f.ml[1] * mm <= g.dose.hi + 1e-6 && f.ml[1] * mm >= g.dose.lo * 0.9, `${w} kg ${mm}`);
    }
});
test('missing concentration, modified release and wrong strength give no amount', () => {
  const p = pt({ age: 240 });
  const g = one(p);
  assert.equal(fit(liquid(undefined), g, p).reason, 'Concentration missing');
  assert.equal(fit({ n: 'a tab', f: 'tablet', mg: 500, mr: 1 }, g, p).ok, false);
  assert.equal(fit({ n: 'a tab', f: 'tablet', mg: 1200 }, g, p).ok, false);
  assert.equal(fit({ n: 'a tab', f: 'tablet', mg: 500 }, g, p).text, '1 to 2 tablets');
  assert.equal(fit({ n: 'a amp', f: 'injection', mg: 500 }, g, p), null);
});
test('whole tablets are not offered under 6 years', () => {
  const p = pt({ age: 48, weight: 20 });
  assert.match(fit({ n: 'a 250mg tab', f: 'tablet', mg: 250 }, one(p), p).reason, /under 6/);
});
test('pregnancy and breastfeeding contraindications always show, and stop the dose when ticked', () => {
  const a = assess(rule, pt({ age: 300 }));
  assert.deepEqual(a.always.map((c) => c.title), ['Contraindicated in pregnancy (third trimester)', 'Contraindicated in breastfeeding']);
  assert.equal(assess(rule, pt({ age: 300, pregnant: true, trimester: '3' })).status, 'stop');
  assert.equal(assess(rule, pt({ age: 300, pregnant: true, trimester: '' })).status, 'stop');
  assert.equal(assess(rule, pt({ age: 300, pregnant: true, trimester: '2' })).status, 'dose');
  const s = assess(rule, pt({ age: 300, breastfeeding: true }));
  assert.equal(s.status, 'stop');
  assert.equal(s.groups.length, 0);
});
test('conditions without advice warn rather than pass silently', () => {
  assert.equal(assess(rule, pt({ age: 300, kidney: true })).status, 'stop');
  assert.match(assess(rule, pt({ age: 300, liver: true })).cautions[0].title, /No approved advice/);
});
test('products are grouped by strength', () => {
  const p = pt({ age: 300 });
  const r = groupProducts([{ n: 'a 500 tab', f: 'tablet', mg: 500 }, { n: 'b 500 tab', f: 'tablet', mg: 500 }, { n: 'c 100 tab', f: 'tablet', mg: 100 }], one(p), p);
  assert.equal(r.good[0].products.length, 2);
  assert.equal(r.bad.length, 1);
});
test('duplicate ingredients and types', () => {
  const d = duplicates([
    { label: 'A', tokens: ['testol'], rules: [{ id: 't', name: 'T', cls: 'NSAID' }] },
    { label: 'B', tokens: ['caffeine', 'testol'], rules: [{ id: 'u', name: 'U', cls: 'NSAID' }] },
  ]);
  assert.equal(d.length, 2);
});
test('odd weight and rule validation', () => {
  assert.equal(oddWeight(24, 12), false);
  assert.equal(oddWeight(24, 40), true);
  assert.deepEqual(validateRule(rule), []);
  assert.ok(validateRule({ ...rule, sources: [] }).length);
  assert.ok(validateRule({ ...rule, bands: [{ ...rule.bands[0], cap: undefined }] }).length);
});
