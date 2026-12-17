// Writes the valley out as data for the viewer: a file to every 25 years (where things are, and what they are) and an
// index with every year's lines. The page only ever reads these; it does not run the valley.
//   node valley/lab/export.mjs --seed 11 --years 300 [--out work/valley-data] [--decree "40:flood:stage=55"]
import fs from 'node:fs';
import path from 'node:path';
import { found, stepYear, decree, fingerprint } from '../engine/sim.js';
import { snapshot } from '../engine/snapshot.js';
import { census } from '../engine/census.js';

const args = process.argv.slice(2);
const option = (name, fallback) => { const k = args.indexOf(`--${name}`); return k >= 0 ? args[k + 1] : fallback; };
const seed = Number(option('seed', 11)), years = Number(option('years', 300));
const out = path.join(option('out', 'work/valley-data'), `seed-${seed}`);

const decrees = String(option('decree', '')).split(';').filter(Boolean).map((text) => {
  const [year, kind, ...rest] = text.split(':');
  const d = { year: Number(year), kind };
  for (const pair of rest.join(':').split(',').filter(Boolean)) {
    const [k, v] = pair.split('=');
    d[k] = v === 'true' ? true : v === 'false' ? false : Number(v);
  }
  return d;
});

const b64 = (typed) => Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength).toString('base64');
const round = (v) => Math.round(v * 100) / 100;

// A year is written as what changed since the year before; every BLOCK years a file starts again from the whole
// ground, so any year can be had from one file.
const BLOCK = Number(option('block', 25));
const pairs = (list) => b64(Int16Array.from(list));
const GRIDS = ['rel', 'cover', 'timber', 'path', 'parcel'];

function gridsOf(snap) {
  const n = snap.cover.length;
  // Resting ploughland is kept as a count to each parcel, not cell by cell: which cells rest changes every year.
  const cover = new Uint8Array(n), rest = new Map();
  for (let i = 0; i < n; i++) {
    cover[i] = snap.cover[i] === 5 ? 4 : snap.cover[i];
    if (snap.cover[i] === 5 && snap.parcel[i] >= 0) rest.set(snap.parcel[i], (rest.get(snap.parcel[i]) || 0) + 1);
  }
  // Standing timber and the wear of paths in coarse steps, so a year's slow growth is not a change to every cell.
  const timber = Uint8Array.from(snap.timber, (v) => Math.min(255, Math.round(v / 8) * 8));
  const path = Uint8Array.from(snap.path, (v) => (v ? Math.max(1, Math.min(255, Math.round(v / 8) * 8)) : 0));
  const own = new Map();
  for (let i = 0; i < n; i++) if (snap.parcel[i] >= 0) own.set(snap.parcel[i], snap.holder[i]);
  return { grids: { rel: snap.rel, cover, timber, path, parcel: snap.parcel }, rest, own };
}

let before = null, file = null;
function yearEntry(snap, count) {
  const { width } = snap;
  const at = (cell) => ({ x: cell % width, y: (cell / width) | 0 });
  const now = gridsOf(snap);
  const river = pairs(Array.from(snap.river, (v) => Math.round(v * 100)));
  const places = new Map(snap.places.map((p) => [p.id, JSON.stringify({ id: p.id, kind: p.kind, name: p.name, gloss: p.gloss, ...at(p.cell) })]));
  const fresh = !file || snap.year - file.from >= BLOCK;
  if (fresh) {
    flush();
    // Grids, row by row from the north-west corner: height above the river in decimetres (int16), what covers the
    // ground (uint8), standing timber (uint8), how worn the paths are (uint8, 0 for none), which parcel it is (int16, -1 for none).
    file = { from: snap.year, width, height: snap.height, cell: 25, key: Object.fromEntries(GRIDS.map((k) => [k, b64(now.grids[k])])), years: [] };
  }
  const entry = { year: snap.year };
  if (!fresh) {
    // Each grid as pairs of (cell, new value), only where it changed.
    const g = {};
    for (const k of GRIDS) {
      const was = before.grids[k], is = now.grids[k], changed = [];
      for (let i = 0; i < is.length; i++) if (is[i] !== was[i]) changed.push(i, is[i]);
      if (changed.length) g[k] = pairs(changed);
    }
    entry.g = g;
  }
  // Which household holds each parcel: all of them in the first year of a file, afterwards only those that changed hands.
  const own = [];
  for (const [p, hh] of now.own) if (fresh || before.own.get(p) !== hh) own.push(p, hh);
  entry.own = pairs(own);
  entry.rest = pairs([...now.rest].flat());
  if (fresh || river !== before.river) entry.river = river;         // ×100, x then y
  // Houses as x, y and a number: 1 a ruin, 2 of stone, 4 with a chimney.
  entry.houses = snap.houses.flatMap((h) => [h.cell % width, (h.cell / width) | 0, (h.ruin ? 1 : 0) + (h.stone ? 2 : 0) + (h.stack ? 4 : 0)]);
  // A bridge of stone or set high on piers says so; a mill's cut carries its cells, x then y, from the river to the mill.
  entry.works = snap.works.map((w) => ({ kind: w.kind, ...at(w.cell), ...(w.stone ? { stone: 1 } : {}), ...(w.high ? { high: 1 } : {}), ...(w.side ? { side: w.side } : {}),...(w.crest ? { crest: w.crest } : {}), ...(w.broke ? { broke: 1 } : {}),...(w.cells ? { cells: w.cells.flatMap((c) => [c % width, (c / width) | 0]) } : {}) }));
  if (fresh) entry.places = [...places.values()].map((t) => JSON.parse(t));
  else {
    const set = [], drop = [];
    for (const [id, text] of places) if (before.places.get(id) !== text) set.push(JSON.parse(text));
    for (const id of before.places.keys()) if (!places.has(id)) drop.push(id);
    if (set.length || drop.length) entry.pl = { set, drop };
  }
  // The summer, where it was out of the ordinary: dry (hundredths short of rain), wet at harvest, growing months warm or cold.
  const sky = {};
  if (snap.sky.dry) sky.dry = snap.sky.dry;
  if (snap.sky.wet) sky.wet = 1;
  if (Math.abs(snap.sky.growing) >= 0.5) sky.growing = snap.sky.growing;
  if (snap.sky.blight) sky.blight = 1;
  if (Object.keys(sky).length) entry.sky = sky;
  Object.assign(entry, { holds: snap.holds, flood: snap.flood, pop: snap.pop, households: snap.households, village: snap.village,
    // The year in figures: people, land, rules, customs, speech.
    census: count });
  file.years.push(entry);
  before = { grids: Object.fromEntries(GRIDS.map((k) => [k, now.grids[k].slice()])), own: now.own, river, places };
}
let bytes = 0, files = 0;
function flush() {
  if (!file) return;
  const text = JSON.stringify(file);
  bytes += text.length; files++;
  fs.writeFileSync(path.join(out, `b${String(file.from).padStart(4, '0')}.json`), text);
}

fs.mkdirSync(out, { recursive: true });
// A shorter run must not leave the tail of a longer one behind.
for (const name of fs.readdirSync(out)) if (/^b\d+\.json$/.test(name)) fs.rmSync(path.join(out, name));
const world = found(seed);
for (const d of decrees) decree(world, d);
const index = { seed, decrees, width: world.width, height: world.height, cell: 25, block: BLOCK, years: [], series: { pop: [], households: [], births: [], deaths: [], lack: [], perMouth: [], wood: [], plough: [], meadow: [], sheep: [], deer: [], wolves: [], top: [], abroad: [], inside: [] } };
const started = Date.now();
const write = () => {
  const snap = snapshot(world);
  const count = census(world);
  yearEntry(snap, count);
  index.years.push({ year: snap.year, lines: snap.lines, marks: snap.marks, flood: snap.flood, pop: snap.pop, households: snap.households, village: snap.village });
  // Series for the small charts, one value a year.
  const s = index.series;
  s.pop.push(snap.pop); s.households.push(snap.households); s.births.push(count.births); s.deaths.push(count.deaths); s.lack.push(count.lack);
  s.perMouth.push(count.perMouth); s.wood.push(count.land.wood); s.plough.push(count.land.plough); s.meadow.push(count.land.meadow); s.sheep.push(count.sheep); s.top.push(count.holdings.top);
  s.deer.push(count.wild ? count.wild.deer : 0); s.wolves.push(count.wild ? count.wild.wolves : 0);
  s.abroad.push(count.outside.list.length); s.inside.push(count.outside.list.filter((x) => x.since !== null).length);
};
write();
while (world.year < years && stepYear(world)) write();
flush();
index.last = world.year;
index.villageFirst = index.years[0].village;
index.fingerprint = fingerprint(world);
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index));
console.log(`seed ${seed}: ${index.years.length} years to ${out} in ${files} files, ${(bytes / index.years.length / 1024).toFixed(1)} KB a year, ${((Date.now() - started) / 1000).toFixed(1)} s, fingerprint ${index.fingerprint}`);
