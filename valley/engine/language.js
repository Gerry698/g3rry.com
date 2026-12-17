// The valley's speech: a word-stock, the names made from it, and the sound changes that wear both.
// Words are plain strings of one letter per sound; S, T and C stand for sh, th and ch.
import { stream } from './rng.js';
import { note, recent } from './ledger.js';

export const ROOTS = {
  water: 'senu', river: 'aruna', stone: 'kadra', old: 'mora', new: 'tivi', burnt: 'haska', ford: 'pela',
  bridge: 'doraka', mill: 'kurna', oak: 'tamala', birch: 'liwa', wood: 'gatu', hill: 'breno', field: 'talu',
  meadow: 'weSa', marsh: 'soga', lake: 'mela', bend: 'kopa', house: 'duna', stead: 'dava', high: 'ura',
  low: 'neTu', far: 'paru', white: 'lupa', black: 'kora', red: 'rudi', cold: 'hita', wolf: 'ulka',
  deer: 'sarna', sheep: 'mavi', bell: 'tinka', grave: 'navo', drowned: 'duku', fire: 'fasa', big: 'maka',
  little: 'piku', long: 'sila', upper: 'tura', lower: 'hala', dry: 'kesa', kept: 'wardi', lost: 'lema',
  stranger: 'gali', miller: 'kurneru', shepherd: 'maveru', headman: 'toka', widow: 'iSa', quiet: 'Suma',
  glad: 'feya', grim: 'dreka', young: 'yuna', elder: 'morana', way: 'vida', scar: 'skara', clearing: 'roda',
  snow: 'niva', flood: 'vala', hunger: 'gopa', bridgewright: 'dorakeru', holy: 'sante', market: 'koru',
  smith: 'gomeru', weaver: 'vebaru', teacher: 'lekanu',
  summer: 'yara', collier: 'haskeru', fisher: 'peSkaru', mason: 'kadreru', innkeeper: 'dunaru', keeper: 'tulkaru', hayward: 'zagaru',
  tall: 'veka', lame: 'hopi', fair: 'lina', dark: 'morka', loud: 'braga', lefthand: 'kiva', lucky: 'sela',
};

// What each word means, as the annals give it: short, the way a place name is glossed.
export const GLOSS_ZH = {
  water: '水', river: '河', stone: '石', old: '旧', new: '新', burnt: '焦', ford: '渡', bridge: '桥', mill: '磨', oak: '橡',
  birch: '桦', wood: '林', hill: '丘', field: '田', meadow: '甸', marsh: '泽', lake: '湖', bend: '湾', house: '屋', stead: '居',
  high: '高', low: '低', far: '远', white: '白', black: '乌', red: '赤', cold: '寒', wolf: '狼', deer: '鹿', sheep: '羊',
  bell: '钟', grave: '坟', drowned: '沉', fire: '火', big: '大', little: '小', long: '长', upper: '上', lower: '下', dry: '枯',
  kept: '禁', lost: '失', stranger: '外乡人', miller: '磨坊主', shepherd: '牧羊人', headman: '头人', widow: '寡妇', quiet: '寡言',
  glad: '乐呵', grim: '冷脸', young: '少', elder: '长者', way: '道', scar: '崖', clearing: '垦', snow: '雪', flood: '洪',
  hunger: '饥', bridgewright: '造桥匠', holy: '圣', market: '集', tall: '高个', lame: '跛', fair: '白净', dark: '黝黑',
  loud: '大嗓门', lefthand: '左撇子', lucky: '好运', smith: '铁匠', weaver: '织户', teacher: '先生',
  summer: '夏', collier: '烧炭的', fisher: '打鱼的', mason: '石匠', innkeeper: '店家', keeper: '看林的', hayward: '看栏的',
};

const NATIVE = ['tam', 'ven', 'kal', 'mir', 'dan', 'ulo', 'sef', 'bren', 'had', 'lis', 'yor', 'tal', 'ket', 'im',
  // Two elements make a name; none of them may pair into an English word ("mar" + "ket", "tam" + "ed" did).
  'aru', 'wen', 'gar', 'nel', 'osk', 'od', 'ril', 'fen', 'mur', 'hol'];
const FOREIGN = ['stra', 'vik', 'zel', 'oS', 'drin', 'kev', 'ilz', 'baS', 'yev', 'gro', 'miz', 'Ca', 'lod', 'ruk'];

const V = 'aeiou';
const vowels = (word) => { let n = 0; for (const ch of word) if (V.includes(ch)) n++; return n; };

// Each change: a name, what a chronicler would say of it, and what it does to one word.
const CHANGES = [
  ['final-vowel', 'long words lost their last vowel', (w) => vowels(w) >= 3 ? w.replace(/([^aeiou])[aeiou]$/, '$1') : w],
  ['voicing', 'p, t and k between vowels softened to b, d and g', (w) => w.replace(/(?<=[aeiou])p(?=[aeiou])/g, 'b').replace(/(?<=[aeiou])t(?=[aeiou])/g, 'd').replace(/(?<=[aeiou])k(?=[aeiou])/g, 'g')],
  ['palatal', 'k before e and i became ch', (w) => w.replace(/k(?=[ei])/g, 'C')],
  ['sh-i', 's before i became sh', (w) => w.replace(/s(?=i)/g, 'S')],
  ['h-loss', 'h at the start of a word fell silent', (w) => w.replace(/^h(?=[aeiou])/, '')],
  ['w-v', 'w hardened to v', (w) => w.replace(/w/g, 'v')],
  ['al-ol', 'a before l darkened to o', (w) => w.replace(/a(?=l)/g, 'o')],
  ['u-o', 'a final u opened to o', (w) => w.replace(/u$/, 'o')],
  ['e-i', 'e before m and n rose to i', (w) => w.replace(/e(?=[nm])/g, 'i')],
  ['dr-r', 'dr was eased to r', (w) => w.replace(/dr/g, 'r')],
  ['th-d', 'th became d', (w) => w.replace(/T/g, 'd')],
  ['g-y', 'g before e and i softened to y', (w) => w.replace(/g(?=[ei])/g, 'y')],
  ['syncope', 'a middle vowel dropped out of long words', (w) => vowels(w) >= 3 ? w.replace(/^([^aeiou]*[aeiou][^aeiou])[aeiou]([^aeiou][aeiou])/, '$1$2') : w],
  ['p-f', 'p at the start of a word became f', (w) => w.replace(/^p/, 'f')],
  ['b-v', 'b between vowels became v', (w) => w.replace(/(?<=[aeiou])b(?=[aeiou])/g, 'v')],
  ['devoicing', 'd, g and b at the end of a word hardened to t, k and p', (w) => w.replace(/d$/, 't').replace(/g$/, 'k').replace(/b$/, 'p').replace(/v$/, 'f')],
  ['o-u', 'o before m and n rose to u', (w) => w.replace(/o(?=[nm])/g, 'u')],
  ['l-u', 'l before another consonant melted into u', (w) => w.replace(/(?<=[aeo])l(?=[^aeioul])/g, 'u')],
  ['s-r', 's between vowels turned to r', (w) => w.replace(/(?<=[aeiou])s(?=[aeiou])/g, 'r')],
  ['i-e', 'a final i opened to e', (w) => w.replace(/i$/, 'e')],
  ['nd-n', 'nd was eased to n', (w) => w.replace(/nd/g, 'n')],
  ['sk-sh', 'sk became sh', (w) => w.replace(/sk/g, 'S')],
  ['k-h', 'k between vowels weakened to h', (w) => w.replace(/(?<=[aeiou])k(?=[aeiou])/g, 'h')],
  ['m-n', 'a final m became n', (w) => w.replace(/m$/, 'n')],
  ['rn-n', 'rn was eased to n', (w) => w.replace(/rn/g, 'n')],
  ['ei', 'e before a vowel closed to i', (w) => w.replace(/e(?=[aou])/g, 'i')],
];

function apply(change, word) {
  const next = change[2](word).replace(/(.)\1+/g, '$1');
  return next.length < 3 || vowels(next) < 1 ? word : next;
}

export function spell(form) {
  if (!form) return '';
  const text = form.replace(/S/g, 'sh').replace(/T/g, 'th').replace(/C/g, 'ch');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function initLanguage(world) {
  const rng = stream(world, 'language');
  const lang = {
    lexicon: { ...ROOTS },
    applied: [],
    nextChange: 45 + rng.int(50),
    given: { m: [], f: [] },
  };
  const make = (sex, elements) => {
    const a = rng.pick(elements);
    let b = rng.pick(elements);
    if (b === a) b = elements[(elements.indexOf(a) + 5) % elements.length];
    return ending(a + b, sex, elements === NATIVE ? 'a' : 'e');
  };
  for (const sex of ['m', 'f']) {
    while (lang.given[sex].length < 14) {
      const form = make(sex, NATIVE);
      if (!lang.given[sex].some((g) => g.form === form)) lang.given[sex].push({ form, first: form, weight: 1 + rng.float() * 2, origin: 'valley', bearers: 0, since: 0 });
    }
  }
  world.language = lang;
}

// A woman's name ends in the vowel of its speech; it takes the place of a vowel already there.
function ending(stem, sex, vowel) {
  const form = sex === 'f' ? (V.includes(stem[stem.length - 1]) ? stem.slice(0, -1) : stem) + vowel : stem;
  return form.replace(/(.)\1+/g, '$1');
}

export function coinGiven(world, rng, sex, origin) {
  const elements = origin === 'foreign' ? FOREIGN : NATIVE;
  const lang = world.language;
  for (let tries = 0; tries < 20; tries++) {
    const a = rng.pick(elements), b = rng.pick(elements);
    if (a === b) continue;
    let form = ending(a + b, sex, origin === 'foreign' ? 'e' : 'a');
    for (const k of lang.applied) form = apply(CHANGES[k], form);
    if (lang.given[sex].some((g) => g.form === form)) continue;
    const entry = { form, first: form, weight: origin === 'foreign' ? 0 : 1, origin, bearers: 0, since: world.year };
    lang.given[sex].push(entry);
    return lang.given[sex].length - 1;
  }
  return 0;
}

// A name in fashion is given more often, but not in proportion: nobody wants the fifth child of that name in the lane.
export function pickGiven(world, rng, sex) {
  const pool = world.language.given[sex];
  // (weight to the power three quarters, by square roots). A name that only a stranger or two has borne, or that
  // nobody has borne for generations, is not one that parents think of; it spreads when a grandchild is named for
  // its bearer.
  const weights = pool.map((g) => (g.weight < 1 ? 0 : Math.sqrt(g.weight) * Math.sqrt(Math.sqrt(g.weight))));
  return rng.weighted(weights.some((w) => w > 0) ? weights : pool.map((g) => g.weight));
}

// A family from outside comes with a family name already, in the speech of wherever it came from.
const FAMILY_ENDS = ['ek', 'an', 'or', 'in', 'ov'];
export function coinSurname(world, rng) {
  const taken = new Set();
  for (const h of world.households) if (h.surname) taken.add(h.surname);
  for (const p of world.people) if (p.byname && p.died < 0 && p.left < 0) taken.add(p.byname);
  let form = '';
  for (let tries = 0; tries < 12; tries++) {
    const a = rng.pick(FOREIGN), b = rng.pick(FOREIGN);
    form = compound(rng.chance(0.45) && a !== b ? [a, b, rng.pick(FAMILY_ENDS)] : [a, rng.pick(FAMILY_ENDS)]);
    for (const k of world.language.applied) form = apply(CHANGES[k], form);
    if (form.length >= 5 && !taken.has(form)) break;
  }
  return form;
}

export const word = (world, gloss) => world.language.lexicon[gloss];

// Join words into one name, the way speech runs them together.
export function compound(forms) {
  let out = '';
  for (const form of forms) {
    if (!form) continue;
    if (out && V.includes(out[out.length - 1]) && V.includes(form[0])) out = out.slice(0, -1);
    out += form;
  }
  return out.replace(/(.)\1+/g, '$1');
}

// A long name said every day loses a syllable.
export function wear(form) {
  if (vowels(form) < 4) return form;
  let next = form.replace(/([aeiou][^aeiou])[aeiou]([^aeiou][aeiou][^aeiou]*)$/, '$1$2');
  if (next === form) next = form.replace(/[aeiou]$/, '');
  next = next.replace(/(.)\1+/g, '$1').replace(/([^aeiou])[^aeiou]([^aeiou])/g, '$1$2');
  return next.length >= 4 ? next : form;
}

export function stepLanguage(world) {
  const lang = world.language;
  // Given names drift in and out of fashion.
  for (const sex of ['m', 'f']) for (const g of lang.given[sex]) g.weight *= 0.985;
  if (world.year < lang.nextChange) return null;
  const rng = stream(world, 'soundchange', world.year);
  lang.nextChange = world.year + 38 + rng.int(60);
  const words = Object.values(lang.lexicon);
  const options = [];
  for (let k = 0; k < CHANGES.length; k++) {
    // A change that ran its course long ago can run again over the words made since.
    if (lang.appliedAt && lang.appliedAt[k] !== undefined && world.year - lang.appliedAt[k] < 260) continue;
    let touched = 0;
    for (const w of words) if (apply(CHANGES[k], w) !== w) touched++;
    if (touched >= 3) options.push(k);
  }
  if (!options.length) return null;
  const k = rng.pick(options);
  const change = CHANGES[k];
  lang.applied.push(k); (lang.appliedAt || (lang.appliedAt = {}))[k] = world.year;
  const examples = [];
  for (const gloss of Object.keys(lang.lexicon)) {
    const before = lang.lexicon[gloss], after = apply(change, before);
    if (after !== before) { lang.lexicon[gloss] = after; if (examples.length < 3) examples.push({ gloss, before, after }); }
  }
  for (const sex of ['m', 'f']) for (const g of lang.given[sex]) g.form = apply(change, g.form);
  let renamed = 0;
  for (const place of world.places) {
    if (!place.alive) continue;
    const after = apply(change, place.form);
    if (after !== place.form) { place.history.push({ y: world.year, form: after, why: change[0] }); place.form = after; renamed++; }
  }
  for (const h of world.households) if (h.surname) h.surname = apply(change, h.surname);
  const strangers = recent(world, 'immigration', 15, (e) => e.foreign);
  return note(world, 'sound-change', { change: change[0], says: change[1], examples, places: renamed }, [strangers]);
}
