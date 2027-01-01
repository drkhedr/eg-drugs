// Turns a free-text product name and ingredient string into the few facts the
// dose engine needs. Anything ambiguous is left empty, never guessed.

const ALIASES = [
  [/^acetaminophen$/, 'paracetamol'],
  [/^hyoscin[e]?[- ]n[- ]butyl ?bromid[e]?$/, 'hyoscine butylbromide'],
  [/^(aspirin|acetyl ?salicylic acid)$/, 'aspirin'],
  [/^(guaiphen[ei]sin|guaiphensin)$/, 'guaifenesin'],
  [/^(chlorphenir?amine|chlorpheneramine|chlorphenamine)$/, 'chlorpheniramine'],
  [/^alumini?um hydroxide$/, 'aluminium hydroxide'],
  [/^(simethicone|simeticone|dimethicone)$/, 'simethicone'],
  [/^zinc (gluconate|sulfate|sulphate|picolinate|acetate)$/, 'zinc'],
  [/^glucose$/, 'glucose'],
  [/^(phenylepherine|phenylephrine)$/, 'phenylephrine'],
  [/^bromohexine$/, 'bromhexine'],
  [/^diclofenac .*$/, 'diclofenac'],
];

export function tokens(active) {
  const list = (active || '')
    .toLowerCase()
    .split('+')
    .map((t) =>
      t
        .replace(/\([^)]*\)?/g, ' ')
        .replace(/\b\d[\d.,]*\s*(mg|mcg|gm?|iu|%|ml)\b/g, ' ')
        .replace(/\b(hydrochloride|hcl|hydrobromide|hbr|maleate|dihydrochloride)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean)
    .map((t) => (ALIASES.find(([re]) => re.test(t)) || [0, t])[1]);
  return [...new Set(list)].sort();
}

export function form(name) {
  const n = name.toLowerCase();
  if (/\b(amp|amps|ampoules?|vials?|i\.?v\.?|i\.?m\.?|inj|injection|syringes?|inf\.)(?![a-z])|for infusion/.test(n)) return 'injection';
  if (/inhal|\binh\./.test(n)) return 'other';
  if (/\bvag/.test(n)) return 'vaginal';
  if (/supp\b|supp\.|suppositor|rectal|enema/.test(n)) return 'rectal';
  if (/\b(eye|ophth|ear|otic)\b/.test(n)) return 'eye-ear';
  if (/nasal/.test(n)) return 'nasal';
  if (/cream|\bgel\b|ointment|\boint|topical|\btop\.|lotion|shampoo|powder \d+ ?gm|aerosol|spray|soap|emulgel|\bpatch/.test(n)) return 'topical';
  if (/lozenge|lozeng|pastil/.test(n)) return 'lozenge';
  if (/(oral|infant|baby|paed\w*)?\s*(drops|dps)\b|\bdrops?\b/.test(n)) return 'drops';
  // A "1% solution" with no mention of the mouth is for the skin.
  if (/\d ?% ?(solution|soln)/.test(n) && !/oral/.test(n)) return 'topical';
  if (/syrup|syp\b|\bsusp|suspension|elixir|oral sol|oral liquid|oral pwd|emulsion|pd\. for oral|powder for oral/.test(n) && !/sachet/.test(n)) return 'liquid';
  if (/sachet|packet/.test(n)) return 'sachet';
  if (/chew|disint|disent|disper|odf|dissol|quick ?tab|quicketab|eff\w*\.? ?|orodis|\bdis\. tab|soluble|oral films|orally/.test(n) && /tab|film|odf|eff/.test(n)) return 'soft-tablet';
  if (/(tab|tabs|tablets?|caps?|capsules?|caplets?)\b/.test(n)) return 'tablet';
  return 'other';
}

const MG = { mg: 1, gm: 1000, g: 1000, gram: 1000, mcg: 0.001 };
const round = (x) => Math.round(x * 1e4) / 1e4;

export function strength(name, f) {
  const n = name.toLowerCase().replace(/(\d),(\d{3})/g, '$1$2');
  const perMl = n.match(/(\d+(?:\.\d+)?)\s*(mg|gm|g|mcg)\s*\/\s*(\d+(?:\.\d+)?)?\s*(ml|l)\b/);
  const multi = /\d\s*(?:mg|gm|g)?\s*\/\s*\d+(?:\.\d+)?\s*(?:mg|gm|g)\b/.test(n);
  if (multi) return {};
  if (['liquid', 'drops', 'nasal', 'topical', 'vaginal'].includes(f) || (f === 'sachet' && perMl)) {
    if (perMl) {
      const vol = Number(perMl[3] || 1) * (perMl[4] === 'l' ? 1000 : 1);
      return { mgMl: round((Number(perMl[1]) * MG[perMl[2]]) / vol) };
    }
    const pct = n.match(/(\d+(?:\.\d+)?)\s*%/);
    if (pct) return { mgMl: round(Number(pct[1]) * 10) };
    if (f !== 'vaginal') return {};
  }
  if (['tablet', 'soft-tablet', 'sachet', 'rectal', 'vaginal', 'lozenge'].includes(f)) {
    if (perMl) return {};
    const all = [...n.matchAll(/(\d+(?:\.\d+)?)\s*(mg|gm|g|mcg)(?![a-z])/g)];
    if (all.length === 1) return { mg: round(Number(all[0][1]) * MG[all[0][2]]) };
  }
  return {};
}

export const modifiedRelease = (name) =>
  /\b(s\.?r|e\.?r|m\.?r|x\.?r|retard|ext\.? ?rel|extended|prolonged|modified|sustained|slow)\b|\blong\b|\bjoint\b/i.test(name);

export function parseProduct(r) {
  const f = form(r.name);
  const s = strength(r.name, f);
  const out = { id: Number(r.id), n: r.name.replace(/\s+/g, ' ').trim(), i: tokens(r.active), f };
  if (r.price && Number(r.price) > 0) out.p = Number(r.price);
  if (r.company) out.c = r.company.trim();
  if (r.description) out.d = r.description.trim();
  if (s.mg) out.mg = s.mg;
  if (s.mgMl) out.mm = s.mgMl;
  if (modifiedRelease(r.name)) out.mr = 1;
  return out;
}
