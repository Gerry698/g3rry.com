// A count of the valley as it stands this year, for a reader who wants figures rather than the annals: who lives
// there, what the land is under, which rules and customs hold, how the speech has moved. Reads the world; changes nothing.
import { COVER, activeHouseholds } from './world.js';
import { HOUSE_TECHS, outsideCensus } from './outside.js';
import { present, ageOf, landOf, person, displayName } from './people.js';
import { spell, GLOSS_ZH, ROOTS } from './language.js';
import { sayingText } from './annals.js';

const CHANGE_ZH = {
  'final-vowel': '长词丢了末尾的元音', voicing: '元音之间的 p、t、k 软成 b、d、g', palatal: 'e、i 前的 k 念成 ch', 'sh-i': 'i 前的 s 念成 sh',
  'h-loss': '词首的 h 不出声了', 'w-v': 'w 念成 v', 'al-ol': 'l 前的 a 念成 o', 'u-o': '词尾的 u 念成 o', 'e-i': 'm、n 前的 e 念成 i',
  'dr-r': 'dr 省成 r', 'th-d': 'th 念成 d', 'g-y': 'e、i 前的 g 念成 y', syncope: '长词中间掉了一个元音', 'p-f': '词首的 p 念成 f',
  'b-v': '元音之间的 b 念成 v', devoicing: '词尾的 d、g、b 硬成 t、k、p', 'o-u': 'm、n 前的 o 念成 u', 'l-u': '辅音前的 l 化成 u',
  's-r': '元音之间的 s 念成 r', 'i-e': '词尾的 i 念成 e', 'nd-n': 'nd 省成 n', 'sk-sh': 'sk 念成 sh', 'k-h': '元音之间的 k 弱成 h',
  'm-n': '词尾的 m 念成 n', 'rn-n': 'rn 省成 n', ei: '元音前的 e 念成 i',
};
// Sayings whose sign really does go before the trouble they guard against.
const SOUND = { 'coldMarch>sowLate': 1, 'drySpring>hardy': 1, 'earlySnow>stockWood': 1 };
// Everyday words a reader can follow through the centuries.
const WORDS = ['water', 'river', 'stone', 'house', 'wood', 'field', 'bridge', 'sheep', 'snow', 'fire', 'wolf', 'hill'];

export function census(world) {
  const people = world.people.filter(present), households = activeHouseholds(world);
  const ages = [0, 0, 0];
  for (const p of people) { const a = ageOf(world, p); ages[a < 14 ? 0 : a < 50 ? 1 : 2]++; }
  const given = new Map();
  for (const p of people) given.set(p.given, (given.get(p.given) || 0) + 1);
  const names = [...given].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));

  const land = new Array(10).fill(0);
  for (let i = 0; i < world.size; i++) land[world.cover[i]]++;
  const holdings = households.map((h) => landOf(world, h)).sort((a, b) => a - b);
  const held = holdings.reduce((sum, n) => sum + n, 0);

  const rules = world.rules, since = (rule) => (rule ? rule.since : null);
  const stats = world.stats.length ? world.stats[world.stats.length - 1] : null;
  const head = person(world, world.headman);
  const village = world.places[world.village];
  const lang = world.language;
  const tech = {};
  for (const k of HOUSE_TECHS) tech[k] = households.filter((h) => h.tech[k]).length;
  const alive = (kind) => world.works.some((w) => w.alive && w.kind === kind);

  return {
    ages, headman: head && present(head) ? displayName(world, head) : null,
    // Roofs: the oldest house lived in, and how many stand empty.
    roofs: (() => {
      const standing = world.houses.filter((h) => h.state === 'standing');
      const oldest = standing.reduce((a, b) => (!a || b.built < a.built ? b : a), null);
      const who = oldest ? person(world, world.households[oldest.hh].head) : null;
      return { oldest: oldest ? world.year - oldest.built : 0, who: who ? displayName(world, who) : null, stone: standing.filter((h) => h.stone).length, empty: world.houses.filter((h) => h.state === 'ruin').length };
    })(),
    // Families that came from outside and are still called strangers (no marriage into an old house yet).
    strangers: households.filter((h) => h.strangeUntil > world.year).length,
    // Children sent out of the valley to work in a hungry year within the last ten, and not back.
    away: world.people.filter((p) => p.how === 'service' && p.left >= 0 && world.year - p.left <= 10).length,
    // Houses that do not speak to each other, the oldest such silence, and the stones that keep lines from being argued over.
    feuds: (() => { const f = [...world.grudges.values()].filter((g) => g.feud); return { n: f.length, oldest: f.length ? world.year - Math.min(...f.map((g) => g.feud.y)) : 0 }; })(),
    meres: (() => { const m = world.works.filter((w) => w.alive && w.kind === 'mere'); return { stones: m.length, lines: new Set(m.map((w) => w.event)).size }; })(),
    // The seat: how long he has held it, how he came by it, what he is like, how many of his house before him.
    seat: head && present(head) && world.seat && world.seat.who === head.id ? { years: world.year - world.seat.since, by: world.seat.by, temper: head.temper, line: world.seat.line || 1, age: world.year - head.born } : null,
    names: names.slice(0, 5).map(([form, n]) => [spell(form), n]), nameCount: names.length,
    land: { wood: land[COVER.WOOD], scrub: land[COVER.SCRUB], meadow: land[COVER.MEADOW], plough: land[COVER.ARABLE] + land[COVER.FALLOW], moor: land[COVER.MOOR], water: land[COVER.RIVER] + land[COVER.OXBOW] + land[COVER.MARSH], bare: land[COVER.BARE] },
    // Of every hundred measures reaped, how many go to the lord and the church; and how the year's crop stood to the year's need.
    dues: Math.round((0.08 + world.outside.tax + (world.outside.war ? 0.04 : 0) + (world.rent || 0) * 0.05) * 100),
    crop: world.harvest && world.harvest.need ? Math.round((world.harvest.gross / world.harvest.need) * 100) / 100 : 0,
    // What runs wild: a count of heads, whether the lord has claimed the deer, whether there is a price on wolves.
    wild: world.wild ? { deer: Math.round(world.wild.deer), wolves: Math.round(world.wild.wolves), law: world.wild.law ? world.wild.law.since : 0, bounty: world.wild.bounty ? world.wild.bounty.since : 0,
      gone: world.wild.wolves === 0 ? world.wild.gone : 0 } : null,
    sheep: world.pasture ? world.pasture.sheep : 0, perMouth: stats ? Math.round((stats.landPerMouth || 0) * 10) / 10 : 0, lack: stats ? Math.round(stats.lack * 100) / 100 : 0,
    births: stats ? stats.births : 0, deaths: stats ? stats.deaths : 0,
    holdings: { top: held ? Math.round((100 * holdings[holdings.length - 1]) / held) : 0, landless: holdings.filter((n) => n === 0).length, median: holdings.length ? holdings[holdings.length >> 1] : 0 },
    works: { bridge: alive('bridge'), mill: alive('mill'), shrine: alive('shrine'), smithy: alive('smithy'), market: alive('market'), school: alive('school'), granary: alive('granary'),
      shieling: alive('shieling'), kiln: alive('kiln'), weir: alive('weir'), quarry: alive('quarry'), inn: alive('inn'), pound: alive('pound'), well: alive('well'), stoneBridge: world.works.some((w) => w.alive && w.kind === 'bridge' && w.stone),
      highBridge: world.works.some((w) => w.alive && w.kind === 'bridge' && w.high), piers: !!world.piers,
      // The bank: how long, how much ground it shuts in, since when, how often the water has been through it, and whether it is kept up.
      bank: world.bank && world.bank.alive ? { cells: world.bank.cells.length, inside: world.bank.inside.length, since: world.bank.built, breaches: world.bank.breaches, kept: world.bank.state >= 60, gap: !!world.bank.gap } : null,
      leat: !!world.leat && world.works.some((w) => w.alive && w.kind === 'mill' && w.cell === world.leat.site) }, road: !!world.outside.road,
    make: { wide: Math.round(world.make.wide * 100) / 100, steep: Math.round(world.make.steep * 100) / 100, high: Math.round(world.make.high * 100) / 100, wet: Math.round(world.make.wet * 100) / 100, through: world.make.through },
    trades: ['miller', 'smith', 'weaver', 'teacher', 'collier', 'fisher', 'mason', 'innkeeper', 'keeper', 'hayward'].map((k) => [k, k === 'miller' ? (alive('mill') ? 1 : 0) : households.filter((h) => h.craft === k).length]).filter((x) => x[1] > 0),      // a miller's heirs keep the name, not the trade
    hamlets: world.places.filter((p) => p.kind === 'hamlet' && p.alive).map((p) => ({ name: spell(p.form), gloss: p.glossZh, since: p.coined, houses: p.houses || 0, deserted: p.deserted || null })),
    sizes: (() => { const n = households.map((h) => h.members.length).sort((a, b) => a - b); return { median: n.length ? n[n.length >> 1] : 0, largest: n.length ? n[n.length - 1] : 0 }; })(),
    rules: {
      inheritance: { kind: rules.inheritance.kind, since: rules.inheritance.since },
      stint: since(rules.stint), woodBan: rules.woodBan ? { since: rules.woodBan.since, cells: rules.woodBan.cells.size } : null,
      alluvion: since(rules.alluvion), surnames: since(rules.surnames),
    },
    customs: world.customs.filter((c) => c.alive).map((c) => ({ kind: c.kind, founded: c.founded, strength: Math.round(c.strength), forgotten: c.forgotten ? c.forgotten.y : null })),
    lapsed: world.customs.filter((c) => !c.alive).map((c) => ({ kind: c.kind, founded: c.founded, lapsed: c.lapsed ? c.lapsed.y : null })),
    tech, outside: outsideCensus(world),
    tales: world.tales.filter((t) => t.alive).map((t) => ({ kind: t.kind, year: t.year, truth: Math.round(t.truth * 10) / 10, said: Math.round(t.said * 10) / 10, strength: Math.round(t.strength),
      ...(t.kind === 'headman' ? { who: displayName(world, world.people[world.events[t.event].who]) } : {}) })),
    lore: world.lore.filter((s) => s.holders > 0).map((s) => ({ text: sayingText(s), holders: s.holders, born: s.born, sound: !!SOUND[`${s.signal}>${s.action}`] })),
    sound: world.events.filter((e) => e.type === 'sound-change').map((e) => ({ y: e.y, text: CHANGE_ZH[e.change] || e.says })),
    words: WORDS.filter((g) => lang.lexicon[g] !== ROOTS[g]).slice(0, 6).map((g) => ({ gloss: GLOSS_ZH[g], first: spell(ROOTS[g]), now: spell(lang.lexicon[g]) })),
    village: village.history.map((h) => ({ y: h.y, form: spell(h.form) })),
  };
}
