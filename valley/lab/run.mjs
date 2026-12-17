// Run one valley and write out what happened: the annals, the gazetteer, the causal chains, maps.
//   node valley/lab/run.mjs --seed 7 --years 300 --out work/valley-p0/seed-7 [--maps 50]
import fs from 'node:fs';
import path from 'node:path';
import { found, stepYear, fingerprint } from '../engine/sim.js';
import { LAYER, ancestry } from '../engine/ledger.js';
import { spell } from '../engine/language.js';
import { sayingText } from '../engine/annals.js';
import { drawSvg } from './draw.mjs';

export function runWorld(seed, years, onYear = null, decrees = []) {
  const world = found(seed, { decrees });
  const started = Date.now();
  for (let y = 0; y < years; y++) {
    if (!stepYear(world)) break;
    if (onYear) onYear(world);
  }
  world.elapsed = Date.now() - started;
  return world;
}

const LAYER_NAME = ['谷外', '地貌', '草木', '人口', '生计', '营造', '文化'];

// Chains: for each event, the layers its causes reach back through.
export function chains(world) {
  // For every event, the sets of layers that a single line of causes leading to it can pass through.
  const masks = [];
  const bits = (m) => { let n = 0; for (let b = 1; b <= 6; b++) if (m & (1 << b)) n++; return n; };
  const found = [];
  for (const event of world.events) {
    const own = LAYER[event.type] ? 1 << LAYER[event.type] : 0;
    const set = new Set([own]);
    for (const id of event.causes) for (const m of masks[id]) set.add(m | own);
    masks[event.id] = set;
    let best = 0;
    for (const m of set) if (bits(m) > bits(best)) best = m;
    if (bits(best) >= 3) {
      const layers = []; for (let b = 1; b <= 6; b++) if (best & (1 << b)) layers.push(b);
      found.push({ event, layers });
    }
  }
  return found;
}

// The best path behind an event: the one that crosses the most layers.
function bestTrail(world, event) {
  let best = [];
  let bestLayers = 0;
  const walk = (current, trail, depth) => {
    const here = [current, ...trail];
    const layers = new Set(here.map((e) => LAYER[e.type]).filter(Boolean)).size;
    if (layers > bestLayers || (layers === bestLayers && here.length > best.length)) { best = here; bestLayers = layers; }
    if (depth >= 8) return;
    for (const id of current.causes) walk(world.events[id], here, depth + 1);
  };
  walk(event, [], 0);
  return best;
}

export function metrics(world) {
  const stats = world.stats;
  const last = stats[stats.length - 1] || { pop: 0, households: 0 };
  const byType = {};
  for (const e of world.events) byType[e.type] = (byType[e.type] || 0) + 1;
  const cross = chains(world);
  const centuries = Math.max(1, Math.ceil(world.year / 100));
  const perCentury = [];
  for (let c = 0; c < centuries; c++) {
    const lo = c * 100, hi = lo + 100;
    const inC = (e) => e.y > lo && e.y <= hi;
    const culture = world.events.filter((e) => inC(e) && LAYER[e.type] === 6);
    perCentury.push({
      century: c + 1,
      chains3: cross.filter((x) => inC(x.event)).length,
      chains4: cross.filter((x) => inC(x.event) && x.layers.length >= 4).length,
      placeNames: culture.filter((e) => e.type === 'place-named').length,
      soundChanges: culture.filter((e) => e.type === 'sound-change').length,
      customs: culture.filter((e) => e.type === 'custom-founded').length,
      rules: culture.filter((e) => e.type === 'rule-made' || e.type === 'rule-dropped').length,
      floods: world.events.filter((e) => inC(e) && e.type === 'flood').length,
      cutoffs: world.events.filter((e) => inC(e) && e.type === 'cutoff').length,
      famines: world.events.filter((e) => inC(e) && e.type === 'famine').length,
      dearths: world.events.filter((e) => inC(e) && e.type === 'dearth').length,
      popEnd: (stats[Math.min(stats.length - 1, hi - 1)] || last).pop,
    });
  }
  const pops = stats.map((s) => s.pop);
  // Life expectancy at birth among those born and dead within the run.
  const dead = world.people.filter((p) => p.died >= 0 && p.born > 0);
  const e0 = dead.length ? dead.reduce((sum, p) => sum + (p.died - p.born), 0) / dead.length : 0;
  const infants = world.people.filter((p) => p.born > 0 && p.born < world.year - 1);
  const infantDeaths = infants.filter((p) => p.died >= 0 && p.died - p.born <= 1).length;
  return {
    seed: world.seed, years: world.year, dead: world.dead, fingerprint: fingerprint(world), ms: world.elapsed,
    pop: last.pop, households: last.households, popMin: Math.min(...pops), popMax: Math.max(...pops),
    e0: Math.round(e0 * 10) / 10, infantMortality: infants.length ? Math.round((infantDeaths / infants.length) * 1000) / 1000 : 0,
    events: world.events.length, byType, perCentury,
    crossLayer: cross.length,
  };
}

function describe(world, e) {
  const who = e.who !== undefined ? (Array.isArray(e.who) ? e.who : [e.who]).filter((id) => id >= 0).map((id) => spell(world.people[id].given)).join(' & ') : '';
  const bits = [];
  for (const k of ['kind', 'rule', 'tech', 'how', 'n', 'cells', 'stage', 'form', 'gloss', 'change', 'heirs', 'lack']) if (e[k] !== undefined) bits.push(`${k}=${e[k]}`);
  return `y${e.y} ${e.type}[${LAYER_NAME[LAYER[e.type]]}]${who ? ` ${who}` : ''}${bits.length ? ` (${bits.join(', ')})` : ''}`;
}

const KIND_ZH = { village: '村', river: '河', oxbow: '牛轭湖', ruin: '废址', wood: '林', scar: '崩痕', field: '田', shrine: '祠', bridge: '桥', ford: '渡口', stone: '石' };
const CUSTOM_ZH = { 'flood-stone': '洪水石', 'first-loaf': '送头饼', 'cold-hearth': '天黑封灶', procession: '走祠', 'wolf-hunt': '头场雪赶狼' };
const TALE_ZH = { flood: '洪水', famine: '饥荒', fire: '大火', plague: '疫病', wolves: '狼灾', slide: '山崩' };
const WHY_ZH = { coined: '', worn: '磨短' };

export function report(world, out) {
  fs.mkdirSync(out, { recursive: true });
  const village = world.places[world.village];
  const lines = [`# ${spell(village.first)} 年鉴`, '', `种子 ${world.seed}，共 ${world.year} 年。`, ''];
  for (const year of world.annals) {
    if (!year.lines.length) continue;
    lines.push(`**第 ${year.year} 年**　${year.lines.map((l) => l.text).join('')}`, '');
  }
  fs.writeFileSync(path.join(out, 'annals.md'), lines.join('\n'));

  const g = [`# ${spell(village.form)} 地方志，第 ${world.year} 年`, ''];
  const last = world.stats[world.stats.length - 1];
  if (last) g.push(`${last.households} 户，${last.pop} 口。家业继承：${last.rule === 'partible' ? '诸子平分' : '长子继承'}。`, '');
  g.push('## 地名', '');
  for (const p of world.places) {
    const cause = p.cause >= 0 ? world.events[p.cause] : null;
    const forms = p.history.map((h) => `${spell(h.form)}（第 ${h.y} 年${h.why !== 'coined' ? `，${WHY_ZH[h.why] || '音变'}` : ''}）`).join(' → ');
    g.push(`- **${spell(p.form)}**，${KIND_ZH[p.kind] || p.kind}，意为“${p.glossZh}”。${forms}。${cause ? `来由：${describe(world, cause)}。` : ''}`);
  }
  g.push('', '## 习俗', '');
  for (const c of world.customs) {
    const cause = world.events[c.cause];
    g.push(`- **${CUSTOM_ZH[c.kind] || c.kind}**，始于第 ${c.founded} 年，起因：${describe(world, cause)}。${c.alive ? `仍在守（强度 ${Math.round(c.strength)}）。` : `第 ${c.lapsed ? c.lapsed.y : '?'} 年废止。`}${c.forgotten ? `到第 ${c.forgotten.y} 年，已没人记得缘由。` : ''}`);
  }
  g.push('', '## 谚语', '');
  const TRUE = { 'coldMarch>sowLate': 1, 'drySpring>hardy': 1, 'earlySnow>stockWood': 1 };
  for (const s of world.lore) g.push(`- “${sayingText(s)}”第 ${s.born} 年有人开始说；最多时 ${s.peak} 户信，如今 ${s.holders} 户。${TRUE[`${s.signal}>${s.action}`] ? '这句话有道理。' : '这句话其实没有根据。'}`);
  g.push('', '## 传说', '');
  for (const t of world.tales) g.push(`- 第 ${t.year} 年的${TALE_ZH[t.kind] || t.kind}：实际 ${Math.round(t.truth)}，如今说成 ${Math.round(t.said)}。${t.alive ? `还有人讲（强度 ${Math.round(t.strength)}）。` : '已被遗忘。'}`);
  g.push('', '## 语言', '');
  g.push(`已发生的音变：${world.events.filter((e) => e.type === 'sound-change').map((e) => `第 ${e.y} 年 ${e.change || e.says}`).join('；') || '无'}。`, '');
  g.push(`在用的名字：${[...new Set(world.people.filter((p) => p.died < 0 && p.left < 0).map((p) => spell(p.given)))].join('、')}。`);
  fs.writeFileSync(path.join(out, 'gazetteer.md'), g.join('\n'));

  const cross = chains(world).sort((a, b) => b.layers.length - a.layers.length || a.event.id - b.event.id);
  const c = ['# 跨三层以上的因果链', '', `共有 ${cross.length} 个事件，其单条因果线穿过三层或更多。`, ''];
  const shown = new Set();
  for (const x of cross) {
    const trail = bestTrail(world, x.event);
    const signature = trail.map((e) => e.type).join('>');
    if (shown.has(signature)) continue;
    shown.add(signature);
    c.push(`## ${x.layers.map((l) => LAYER_NAME[l]).join(' + ')}`, '');
    for (const e of trail) c.push(`- ${describe(world, e)}`);
    c.push('');
    if (shown.size >= 40) break;
  }
  fs.writeFileSync(path.join(out, 'chains.md'), c.join('\n'));
  fs.writeFileSync(path.join(out, 'metrics.json'), JSON.stringify(metrics(world), null, 1));
  fs.writeFileSync(path.join(out, 'stats.csv'), ['year,pop,households,births,deaths,lack,landPerMouth,wood,arable,paths,names,places,stage,rule,sheep,land',
    ...world.stats.map((s) => [s.year, s.pop, s.households, s.births, s.deaths, s.lack.toFixed(3), (s.landPerMouth || 0).toFixed(1), s.wood, s.arable, s.paths, s.names, s.places, s.stage.toFixed(1), s.rule, s.sheep, s.land].join(','))].join('\n'));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : fallback; };
  const seed = Number(arg('seed', 1)), years = Number(arg('years', 300)), out = arg('out', `work/valley-p0/seed-${seed}`);
  const every = Number(arg('maps', 0));
  fs.mkdirSync(out, { recursive: true });
  const svgs = [];
  // --decree "120:flood:stage=50;150:strangers:threeField=true"
  const decrees = String(arg('decree', '')).split(';').filter(Boolean).map((text) => {
    const [year, kind, ...rest] = text.split(':');
    const d = { year: Number(year), kind };
    for (const pair of rest.join(':').split(',').filter(Boolean)) { const [k, v] = pair.split('='); d[k] = v === 'true' ? true : v === 'false' ? false : Number(v); }
    return d;
  });
  const world = runWorld(seed, years, (w) => { if (every && w.year % every === 0) svgs.push([w.year, drawSvg(w, 8)]); }, decrees);
  report(world, out);
  if (every) {
    const sharp = (await import('sharp')).default;
    for (const [year, svg] of svgs) await sharp(Buffer.from(svg)).png().toFile(path.join(out, `map-${String(year).padStart(4, '0')}.png`));
  }
  const m = metrics(world);
  console.log(JSON.stringify({ seed, years: m.years, dead: m.dead, pop: m.pop, households: m.households, popMin: m.popMin, popMax: m.popMax, e0: m.e0, infant: m.infantMortality, events: m.events, cross: m.crossLayer, ms: m.ms, fp: m.fingerprint }));
  console.table(m.perCentury);
}
