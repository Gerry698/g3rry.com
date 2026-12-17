// The country round the valley, as the site's mountain has it (src/mountain). The valley lies on the mountain's river
// where it has left the foot of the massif and runs out across the plain towards the far ranges; this works out, once,
// what the valley sees of that country: the plain about it, the far ranges, and the massif up the river. It writes
//   valley/view/skyline.bin   the ground on rings round the valley, in the picture's own cells
//   valley/view/place.js      where the valley lies on the mountain's map (read by sky.js and the mountain's lights)
// Run it again whenever the mountain's terrain changes: node valley/lab/skyline.mjs [--r 52]
import { writeFileSync } from 'node:fs';
import { createTerrain, forestAt, treeLineAt } from '../../src/mountain/terrain.js';
import { noise2, fbm, hexToLinear, smoothstep, clamp, lerp } from '../../src/mountain/math.js';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? Number(args[i + 1]) : fallback; };

// The picture's frame: cells of 25 m; the data is W x H cells, its middle at (W / 2, H / 2).
const W = 128, H = 64, CELL = 25, UNIT = 340 / CELL;          // cells to one of the mountain's units (340 m)
const FALL = 0.004, WATER = -0.016;                           // as build.js has them
const DRAWN = { x: 44, y: 40 };                               // country the valley draws round its data (MX, MY)

const terrain = createTerrain();
const river = terrain.water.river;
const deg = (a) => a * 180 / Math.PI;

// Where: the stretch of the river at distance r from the summit (default 52 units, about 18 km), out on the plain
// short of the far ranges, so the massif is still the highest thing on the valley's skyline. The valley's x runs
// down the river as it runs there (its heading over a few units either way), its y a quarter turn from that.
const R = option('r', 52);
const at = river.findIndex((node) => Math.hypot(node.x, node.z) >= R);
const span = river.filter((node, i) => Math.abs(node.s - river[at].s) < 4 && i > 6);
const heading = Math.atan2(span.reduce((s, n) => s + n.tz, 0), span.reduce((s, n) => s + n.tx, 0));
const origin = river[at];
const c = Math.cos(heading), s = Math.sin(heading);
const CX = W / 2, CZ = H / 2;
// A point of the picture (cells) on the mountain's map (units), and back.
const toMountain = (px, pz) => { const dx = (px - CX) / UNIT, dz = (pz - CZ) / UNIT; return [origin.x + dx * c - dz * s, origin.z + dx * s + dz * c]; };
const toPicture = (x, z) => { const dx = x - origin.x, dz = z - origin.z; return [CX + (dx * c + dz * s) * UNIT, CZ + (-dx * s + dz * c) * UNIT]; };
const level = origin.w;                                       // the river's surface there, in the mountain's units
const floorAt = (px) => WATER + (W - px) * FALL;              // the valley's own river surface, in cells

// ---------- the ground on rings ----------
// Rings from just inside the data's edge outwards, each a little wider than the last, to the edge of the mountain's
// world; spokes evenly round. Far out a ring is several of the mountain's units wide, as the mountain's own mesh is.
const SPOKES = 288, FIRST = 36, GROW = 1.036, EDGE = 186;     // EDGE: the mountain's world ends at 190 units
const radii = [];
for (let r = FIRST; ; r = Math.max(r * GROW, r + 2)) {
  radii.push(r);
  if (r > 3600) break;
}
const RINGS = radii.length;
// The ground the valley's own picture leaves at its edge: its floor carried on along the river, low hills either
// side (build.js raises them to some 7 to 10 cells). The mountain's ground takes over from it some way out.
const outside = (px, pz) => Math.hypot(Math.max(Math.abs(px - CX) - W / 2, 0), Math.max(Math.abs(pz - CZ) - H / 2, 0));
const heights = new Int16Array(RINGS * SPOKES), colours = new Uint8Array(RINGS * SPOKES * 3), wet = new Int16Array(RINGS * SPOKES);

// The mountain's ground colours (terrain.js surfaceColor), as they read from far off: the snow line, rock on steep
// ground, the tree line, forest and meadow.
const COLORS = Object.fromEntries(Object.entries({
  snow: '#eef2f8', snowShade: '#dfe5ef', patchy: '#aeb5c2', rockHigh: '#76736f', rockMid: '#67615f', rockWarm: '#75695d',
  rockLow: '#4c4b52', scree: '#857f7a', tundra: '#7b7a58', meadow: '#5b7a43', meadowDry: '#7f8150', forest: '#2e4a35', moss: '#3f5c3c'
}).map(([name, hex]) => [name, hexToLinear(hex)]));
const MOTTLE = noise2(23);
const mixColor = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function surfaceColor(x, y, z, nx, ny, nz, jitter) {
  const m = fbm(MOTTLE, x * .22, z * .22, 3), local = MOTTLE(x * 1.9 + 40, z * 1.9), drift = MOTTLE(x * .6 - 13, z * .6);
  const north = -nz * .5 + nx * .25;
  const far = smoothstep(60, 120, Math.hypot(x, z));
  const snowLine = 5.1 + (m * 1.1 - north * 1.1) * (1 - far * .8) + far * 9;
  const treeLine = treeLineAt(x, z);
  const wander = lerp(drift * .6, MOTTLE(x * .03 + 7, z * .03) * 3, far);
  const snowiness = smoothstep(snowLine - .6, snowLine + .4, y + wander) * smoothstep(lerp(.46, .2, far), lerp(.66, .36, far), ny + (y - snowLine) * .03 + drift * .05 * (1 - far));
  let color;
  if (snowiness > .5) color = mixColor(COLORS.snow, COLORS.snowShade, clamp(.5 - local, 0, 1));
  else if (snowiness > .42) color = COLORS.patchy;
  else if (ny < .64 || (y > treeLine + .9 && ny < .8)) {
    const band = Math.floor(y * 1.55 + m * 2.2 + x * .07 - z * .05);
    const tone = [COLORS.rockMid, COLORS.rockHigh, COLORS.rockWarm][((band % 3) + 3) % 3];
    color = mixColor(COLORS.rockLow, tone, smoothstep(.5, 4.5, y));
  } else if (y > treeLine) color = ny > .86 ? mixColor(COLORS.tundra, COLORS.meadowDry, clamp(local + .5, 0, 1)) : COLORS.scree;
  else color = mixColor(mixColor(COLORS.meadow, COLORS.meadowDry, clamp(local * .8 + .3, 0, 1)), ny > .8 ? COLORS.forest : COLORS.moss, forestAt(x, z));
  const v = .9 + jitter * .2;
  return [color[0] * v, color[1] * v, color[2] * v];
}
const toByte = (v) => Math.round(clamp(Math.sqrt(v), 0, 1) * 255);
const hash = (a, b) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// The mountain's height at a point of its map, held at the edge of its world beyond it.
const groundAt = (x, z) => { const r = Math.hypot(x, z); if (r > EDGE) { x *= EDGE / r; z *= EDGE / r; } return terrain.height(x, z); };
// Distance from a point of the map to the mountain's river, signed by side (positive to the river's left), in cells.
function riverSide(x, z) {
  let best = Infinity, side = 1;
  for (let i = 8; i + 1 < river.length; i++) {
    const a = river[i], b = river[i + 1], dx = b.x - a.x, dz = b.z - a.z;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (d < best) { best = d; side = (dx * (z - a.z) - dz * (x - a.x)) >= 0 ? 1 : -1; }
  }
  return best * side * UNIT;
}

// The massif has a finer patch of its own (below); the rings leave out the ground well inside it.
const PATCH = { half: 14, step: 0.25 }, INNER = 11.5, HOLE = -32768;
const inPatch = (x, z, half) => Math.abs(x) < half && Math.abs(z) < half;
// Near the valley the ground takes the colours of the valley's own untouched hills (shaders.js, untouchedColour):
// grass low down, bent moor higher up; the mountain's own colours come in further out.
const GRASS = [120, 144, 84].map((v) => (v / 255) ** 2.2), MOOR = [146, 136, 92].map((v) => (v / 255) ** 2.2), WOOD = [54, 84, 48].map((v) => (v / 255) ** 2.2);

const started = Date.now();
for (let k = 0; k < RINGS; k++) for (let a = 0; a < SPOKES; a++) {
  const t = (a / SPOKES) * Math.PI * 2, px = CX + Math.cos(t) * radii[k], pz = CZ + Math.sin(t) * radii[k];
  const [x, z] = toMountain(px, pz);
  const y = groundAt(x, z);
  let cells = (y - level) * UNIT + floorAt(clamp(px, 0, W));
  // Near the valley its own country stands in: the floor carried on along the river past both ends, and the hills
  // either side that build.js raises beyond the data, crests some 13 to 20 cells out.
  const side = Math.abs(pz - CZ) - H / 2, away = smoothstep(30, 220, outside(px, pz));
  const own = 0.6 + 7.4 * smoothstep(-12, 16, side);
  cells = lerp(own, cells, away);
  const i = k * SPOKES + a;
  heights[i] = Math.round(clamp(cells * 8, -32000, 32000));
  const e = .4, nx = groundAt(x - e, z) - groundAt(x + e, z), nz = groundAt(x, z - e) - groundAt(x, z + e), ny = 2 * e, l = Math.hypot(nx, ny, nz);
  // Far off each facet takes a shade of its own, as on the mountain; near the valley a shade per vertex would lie on
  // the rings and spokes as a checker, so there the shade wanders smoothly over the ground instead.
  const far = smoothstep(320, 900, outside(px, pz)), wander = clamp(.5 + .5 * MOTTLE(x * 1.7 + 11, z * 1.7 + 3), 0, 1);
  let colour = surfaceColor(x, y, z, nx / l, ny / l, nz / l, lerp(wander, hash(k, a), far));
  // The woods are where the mountain has its forest floor (forestAt), in the dark green of the valley's own woods.
  const grass = mixColor(GRASS, MOOR, clamp(0.3 + MOTTLE(x * .8, z * .8) * 0.6, 0, 1));
  const near = mixColor(grass, WOOD, smoothstep(.35, .75, forestAt(x, z)) * (1 - smoothstep(5, 9, cells) * .6)).map((v) => v * (.92 + .16 * wander));
  colour = mixColor(near, colour, smoothstep(60, 320, outside(px, pz)));
  for (let ch = 0; ch < 3; ch++) colours[i * 3 + ch] = toByte(colour[ch]);
  wet[i] = inPatch(x, z, INNER) ? HOLE : Math.round(clamp(riverSide(x, z), -32000, 32000));
}

// ---------- the massif, finer ----------
// A square of the mountain's map round the summit, a quarter of a unit to a step (the mountain's own mesh there is a
// little finer), so its ridges and faces read from the valley. Its outer edge sinks a little under the rings round it.
const PN = Math.round((2 * PATCH.half) / PATCH.step) + 1;
const patchHeights = new Int16Array(PN * PN), patchColours = new Uint8Array(PN * PN * 3);
for (let j = 0; j < PN; j++) for (let k = 0; k < PN; k++) {
  const x = -PATCH.half + k * PATCH.step, z = -PATCH.half + j * PATCH.step, y = groundAt(x, z), i = j * PN + k;
  const [px] = toPicture(x, z);
  const sink = 3 * smoothstep(INNER + 0.5, PATCH.half, Math.max(Math.abs(x), Math.abs(z)));
  patchHeights[i] = Math.round(clamp(((y - level) * UNIT + floorAt(clamp(px, 0, W)) - sink) * 8, -32000, 32000));
  const e = .15, nx = groundAt(x - e, z) - groundAt(x + e, z), nz = groundAt(x, z - e) - groundAt(x, z + e), ny = 2 * e, l = Math.hypot(nx, ny, nz);
  const colour = surfaceColor(x, y, z, nx / l, ny / l, nz / l, hash(j + 999, k));
  for (let ch = 0; ch < 3; ch++) patchColours[i * 3 + ch] = toByte(colour[ch]);
}

// ---------- the river, from the valley's two ends outwards ----------
// The mountain's centre line in the picture's frame, every few cells, for the shader to draw the water along.
const line = [];
for (let i = 8; i < river.length; i++) {
  const [px, pz] = toPicture(river[i].x, river[i].z);
  if (Math.abs(px - CX) < 3800 && Math.abs(pz - CZ) < 3800) line.push([+px.toFixed(1), +pz.toFixed(1), +(river[i].hw * UNIT).toFixed(1)]);
}

// ---------- write ----------
const header = {
  version: 2, rings: RINGS, spokes: SPOKES, centre: [CX, CZ], radii: radii.map((r) => +r.toFixed(3)), heightScale: 8, hole: HOLE,
  patch: { n: PN, half: PATCH.half, step: PATCH.step, heading: +heading.toFixed(6) },
  place: { r: +Math.hypot(origin.x, origin.z).toFixed(2), bearing: +deg(Math.atan2(origin.z, origin.x)).toFixed(2), axis: +deg(heading).toFixed(2), level: +level.toFixed(4), unit: UNIT, x: +origin.x.toFixed(3), z: +origin.z.toFixed(3) },
  summit: toPicture(0, 0).map((v) => +v.toFixed(1)), summitCells: +((terrain.height(0, 0) - level) * UNIT).toFixed(1),
  pool: toPicture(terrain.water.pool.x, terrain.water.pool.z).map((v) => +v.toFixed(1))
};
const json = Buffer.from(JSON.stringify(header));
const pad = (n) => (4 - (n % 4)) % 4;
const head = 4 + json.length + pad(json.length);
// After the header, each array starts on a multiple of four bytes: ring heights, ring river sides, patch heights,
// ring colours, patch colours.
const parts = [heights, wet, patchHeights, colours, patchColours].map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength));
const out = Buffer.alloc(head + parts.reduce((n, p) => n + p.length + pad(p.length), 0));
out.writeUInt32LE(json.length, 0);
json.copy(out, 4);
for (let at = head, k = 0; k < parts.length; at += parts[k].length + pad(parts[k].length), k++) parts[k].copy(out, at);
const here = new URL('../view/', import.meta.url);
writeFileSync(new URL('skyline.bin', here), out);
writeFileSync(new URL('place.js', here), `// Written by valley/lab/skyline.mjs from the mountain's terrain (src/mountain/terrain.js); do not edit.
// Where the valley lies on the mountain's map: r and bearing of its middle from the summit (units of 340 m; bearings
// from +x towards +z, as the mountain counts them), the heading of the river there (the valley's x runs along it),
// and the river's level there in the mountain's units.
export const PLACE = ${JSON.stringify(header.place)};
// The river's line from the valley's two ends outwards, in the picture's cells: [x, z, half-width on the mountain].
export const RIVER = ${JSON.stringify(line)};
`);
console.log(JSON.stringify({ ...header, radii: `${RINGS} rings ${radii[0]}..${radii.at(-1).toFixed(0)}` }), `\n${out.length} bytes, ${line.length} river points, ${Date.now() - started} ms`);
