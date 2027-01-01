import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProduct } from '../scripts/parse-product.mjs';

const p = (name, active = 'x') => parseProduct({ id: 1, name, active });
test('strengths come from names exactly, or stay empty', () => {
  assert.equal(p('cetal 250mg/5ml 60ml susp').mm, 50);
  assert.equal(p('pyral 2.4g/100ml syrup 125ml').mm, 24);
  assert.equal(p('peopobruf 50mg/1.25ml oral drops. 15 ml').mm, 40);
  assert.equal(p('ibufen 2% susp. 120ml').mm, 20);
  assert.equal(p('duphalac 667gm/l syrup 200ml').mm, 667);
  assert.equal(p('doliprane 1 gm 20 tabs').mg, 1000);
  assert.equal(p('piodol suspension 100 ml').mm, undefined);
  assert.equal(p('zincorhea 20 mg syrup 80 ml').mm, undefined);
  assert.equal(p('maalox plus 200/200/25mg 40 chewable tab').mg, undefined);
});
test('forms', () => {
  const f = { 'perfalgan 1 gm/100ml sol. for i.v. vial': 'injection', 'panadol 500mg 24 f.c.tabs': 'tablet', 'paramol 125mg 5 paediatric supp': 'rectal', 'canesten 3 2% vaginal cream 20 gm': 'vaginal', 'otrivin 0.05% pediatric nasal drops 15 ml': 'nasal', 'cetal 100mg/ml oral drops 15 ml': 'drops', 'hyposec 20mg 14caps': 'tablet', 'ors 10 sachet': 'sachet', 'candistan 1% solution 20 ml': 'topical', 'cetrichew 5mg 20 chewable f.c. tabs': 'soft-tablet' };
  for (const [n, want] of Object.entries(f)) assert.equal(p(n).f, want, n);
  assert.equal(p('stopadol 650 mg 30 ext. rel. tabs').mr, 1);
});
test('ingredient names are matched across spellings', () => {
  assert.deepEqual(p('a', 'caffeine+paracetamol(acetaminophen)').i, ['caffeine', 'paracetamol']);
  assert.deepEqual(p('a', 'hyoscin-n-butylbromid').i, ['hyoscine butylbromide']);
});
