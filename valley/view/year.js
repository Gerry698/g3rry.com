// Reads one year out of the data and makes it ready to draw. Used from the worker, and from the page itself where
// workers cannot be had. The data comes a file to every few years: the whole ground for the first of them, and for
// each year after only what changed, so a year is had by starting from the first and stepping forward.
import { createBuilder } from './build.js';

const bytes = (text) => { const raw = atob(text), out = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out; };
const int16 = (text) => (text ? new Int16Array(bytes(text).buffer) : new Int16Array(0));
const name = (year) => String(year).padStart(4, '0');
const GRIDS = { rel: Int16Array, cover: Uint8Array, timber: Uint8Array, path: Uint8Array, parcel: Int16Array };
let builder = null;

// The last few files asked for, each with the ground as it stood in the year last worked out from it.
const KEEP = 3;
const files = new Map();
function fileFor(base, from) {
  const url = `${base}b${name(from)}.json`;
  let file = files.get(url);
  if (file) { files.delete(url); files.set(url, file); return file.loaded; }
  file = { state: null };
  file.loaded = fetch(url).then((response) => {
    if (!response.ok) throw new Error(`第 ${from} 年起的数据读不到`);
    return response.json();
  }).then((data) => { file.data = data; return file; });
  file.loaded.catch(() => files.delete(url));
  files.set(url, file);
  if (files.size > KEEP) files.delete(files.keys().next().value);
  return file.loaded;
}

function begin(data) {
  const grids = {};
  for (const [key, Type] of Object.entries(GRIDS)) grids[key] = Type === Uint8Array ? bytes(data.key[key]) : new Int16Array(bytes(data.key[key]).buffer);
  return { at: -1, grids, own: new Map(), places: new Map(), river: new Float32Array(0) };
}

function advance(state, entry) {
  for (const [key, text] of Object.entries(entry.g || {})) {
    const change = int16(text), grid = state.grids[key];
    for (let k = 0; k < change.length; k += 2) grid[change[k]] = change[k + 1];
  }
  const own = int16(entry.own);
  for (let k = 0; k < own.length; k += 2) state.own.set(own[k], own[k + 1]);
  if (entry.river) state.river = Float32Array.from(int16(entry.river), (v) => v / 100);
  if (entry.places) { state.places.clear(); for (const p of entry.places) state.places.set(p.id, p); }
  if (entry.pl) { for (const id of entry.pl.drop) state.places.delete(id); for (const p of entry.pl.set) state.places.set(p.id, p); }
  state.at++;
}

export async function fromBlocks(base, year, block) {
  const file = await fileFor(base, Math.floor(year / block) * block);
  const { data } = file, want = year - data.from;
  if (want < 0 || want >= data.years.length) throw new Error(`第 ${year} 年的数据读不到`);
  // Everything from here to the end happens in one go, so two years asked for together cannot trip over each other.
  if (!file.state || file.state.at > want) file.state = begin(data);
  const state = file.state;
  while (state.at < want) advance(state, data.years[state.at + 1]);
  const entry = data.years[want], { parcel } = state.grids;
  const holder = new Int16Array(parcel.length).fill(-1);
  for (let i = 0; i < parcel.length; i++) if (parcel[i] >= 0) { const hh = state.own.get(parcel[i]); holder[i] = hh === undefined ? -1 : hh; }
  const rest = int16(entry.rest), resting = new Map();
  for (let k = 0; k < rest.length; k += 2) resting.set(rest[k], rest[k + 1]);
  const houses = [];
  for (let k = 0; k < entry.houses.length; k += 3) { const f = entry.houses[k + 2]; houses.push({ x: entry.houses[k], y: entry.houses[k + 1], ruin: !!(f & 1), stone: !!(f & 2), stack: !!(f & 4) }); }
  return { ...entry, width: data.width, height: data.height, ...state.grids, holder, resting, river: state.river, houses, places: [...state.places.values()].sort((a, b) => a.id - b.id) };
}

// Data written a file to the year, as it was before.
async function fromYearFile(base, year) {
  const response = await fetch(`${base}${name(year)}.json`);
  if (!response.ok) throw new Error(`第 ${year} 年的数据读不到`);
  const d = await response.json();
  return { ...d, rel: new Int16Array(bytes(d.rel).buffer), cover: bytes(d.cover), timber: bytes(d.timber), path: bytes(d.path), parcel: new Int16Array(bytes(d.parcel).buffer),
    holder: d.holder ? new Int16Array(bytes(d.holder).buffer) : null };
}

export async function readYear(base, year, block = 0) {
  const snap = block ? await fromBlocks(base, year, block) : await fromYearFile(base, year);
  builder = builder || createBuilder(snap.width, snap.height);
  const built = builder.build(snap);
  return { year: snap.year, village: snap.village, pop: snap.pop, households: snap.households, flood: snap.flood, census: snap.census || null, sky: snap.sky || {}, ...built };
}

export const buffersOf = (y) => [y.fine.buffer, y.cover.buffer, y.nat.buffer, y.nat2.buffer, y.overlay.buffer, y.props.buffer];
