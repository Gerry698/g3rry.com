// The world's state and its terrain. One object holds everything; every subsystem reads and writes it.
import { noise2, Rng, hashOf } from './rng.js';

export const COVER = { RIVER: 0, OXBOW: 1, MARSH: 2, MEADOW: 3, ARABLE: 4, FALLOW: 5, SCRUB: 6, WOOD: 7, BARE: 8, MOOR: 9 };
export const COVER_NAMES = ['river', 'oxbow', 'marsh', 'meadow', 'arable', 'fallow', 'scrub', 'wood', 'bare', 'moor'];

export const CELL_METRES = 25;

// The make of a valley, drawn once: no two are the same ground, and what can be lived on differs with it.
//   wide   how broad the floor is (1 is middling)
//   steep  how sharply the sides rise (1 is middling)
//   high   0 a low sheltered valley, 1 a high cold one: the moor comes further down, frosts come oftener
//   wet    0 a dry floor, 1 one that stands half in marsh and has rain at harvest
//   through  whether there is a pass at the valley head: a road, when one comes, either goes on over the hills
//            and brings the world's traffic with it, or stops at the village
export function makeOf(seed, given = {}) {
  const rng = new Rng(hashOf(seed >>> 0, 'make'));
  const between = (a, b) => a + (b - a) * rng.float();
  const make = { wide: between(0.76, 1.28), steep: between(0.74, 1.38), high: rng.float(), wet: rng.float(), through: rng.float() < 0.42 };
  return { ...make, ...given };
}

export function createWorld(seed, options = {}) {
  const width = options.width || 128, height = options.height || 64;
  const size = width * height;
  const make = makeOf(seed, options.make);
  const world = {
    seed: seed >>> 0, year: 0, month: 0,
    width, height, size,
    make,
    moorLine: Math.round(620 - (make.high - 0.3) * 300),     // above this height the sides are open moor
    // Height above the river's own level at that point of the valley, in decimetres.
    rel: new Int16Array(size),
    floor: new Uint8Array(size),      // 1 on the valley floor
    cover: new Uint8Array(size),
    age: new Uint16Array(size),       // years since the cover last changed kind
    fert: new Uint8Array(size),       // 0..100
    timber: new Uint8Array(size),     // standing timber on a wooded cell, 0..100
    parcel: new Int32Array(size).fill(-1),
    clearedBy: new Int32Array(size).fill(-1),   // the clearing event that opened this cell
    foot: new Float32Array(size),     // footfall, decaying
    path: new Uint8Array(size),       // 1 where feet have made a path
    flooded: new Uint8Array(size),    // depth of this year's flood, dm (capped)
    river: [],                        // centreline, [{x, y}] in cell units, upstream (west) to downstream
    riverCells: new Set(),
    oxbows: [],
    climate: null, weather: null,
    people: [], households: [], parcels: [], houses: [], works: [],
    places: [], customs: [], tales: [], rules: {}, lore: [], techniques: {},
    language: null,
    events: [], annals: [],
    outside: { tax: 0.12, price: 1, road: false },
    stats: [],
  };
  makeTerrain(world);
  return world;
}

export const idx = (world, x, y) => y * world.width + x;
export const cellX = (world, i) => i % world.width;
export const cellY = (world, i) => (i / world.width) | 0;
export const inside = (world, x, y) => x >= 0 && y >= 0 && x < world.width && y < world.height;

export function neighbours4(world, i, out) {
  const x = i % world.width, y = (i / world.width) | 0;
  let n = 0;
  if (x > 0) out[n++] = i - 1;
  if (x < world.width - 1) out[n++] = i + 1;
  if (y > 0) out[n++] = i - world.width;
  if (y < world.height - 1) out[n++] = i + world.width;
  return n;
}

export function slopeAt(world, i) {
  const out = [0, 0, 0, 0];
  const n = neighbours4(world, i, out);
  let steepest = 0;
  for (let k = 0; k < n; k++) steepest = Math.max(steepest, Math.abs(world.rel[out[k]] - world.rel[i]));
  return steepest;
}

export function axisY(world, x) {
  const h = world.height;
  return h / 2 + (noise2(world.seed, 'axis', x, 0, 34) - 0.5) * h * 0.22;
}

export function floorHalfWidth(world, x) {
  return world.height * (0.17 + noise2(world.seed, 'floorw', x, 0, 26) * 0.1) * world.make.wide;
}

function makeTerrain(world) {
  const { width, height, seed } = world;
  for (let x = 0; x < width; x++) {
    const axis = axisY(world, x), half = floorHalfWidth(world, x);
    for (let y = 0; y < height; y++) {
      const i = idx(world, x, y);
      const d = Math.abs(y + 0.5 - axis);
      const rough = noise2(seed, 'rough', x, y, 7), broad = noise2(seed, 'broad', x, y, 19);
      let rel;
      if (d < half) {
        const t = d / half;
        // A low floodplain, then a terrace a couple of metres up near the valley sides.
        rel = 6 + 30 * t * t + rough * 9 + (t > 0.62 ? 14 + broad * 8 : 0);
        world.floor[i] = 1;
      } else {
        const t = d - half;
        rel = 52 + (t * 22 + t * t * 5.5) * world.make.steep + broad * 60 + rough * 14;
      }
      world.rel[i] = Math.round(rel);
      // Cover at the start: wet woodland and marsh on the floor, forest on the sides, moor on top.
      let cover;
      if (world.floor[i]) {
        const wet = world.make.wet;
        if (rel < 11 + wet * 6 && noise2(seed, 'marsh', x, y, 9) > 0.45 - (wet - 0.3) * 0.3) cover = COVER.MARSH;
        else if (noise2(seed, 'glade', x, y, 11) > 0.72) cover = COVER.MEADOW;
        else cover = COVER.WOOD;
      } else cover = rel > world.moorLine ? COVER.MOOR : COVER.WOOD;
      world.cover[i] = cover;
      world.age[i] = cover === COVER.WOOD ? 120 : 30;
      world.timber[i] = cover === COVER.WOOD ? 90 : 0;
      world.fert[i] = world.floor[i] ? 70 + Math.round(broad * 15) : 48 + Math.round(broad * 12);
    }
  }
  // The river starts as a gently wandering line down the valley axis.
  const river = [];
  for (let s = 0; s <= (width - 1) * 2; s++) {
    const x = s / 2;
    const wobble = (noise2(seed, 'wobble', s, 0, 9) - 0.5) * 5;
    river.push({ x, y: axisY(world, x) + wobble });
  }
  world.river = river;
}

// Living people and households, in stable id order.
export const living = (world) => world.people.filter((p) => p.died < 0);
export const activeHouseholds = (world) => world.households.filter((h) => h.alive);
