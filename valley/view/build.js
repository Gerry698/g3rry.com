// Turns one year's data into what the picture is drawn from: a fine height field, what covers each cell, what is
// worn or stands on the ground, and the small meshes of houses and works. Plain arrays in, plain arrays out, so it
// can run in a worker. The data covers the valley only; the hills behind it and the valley running on at either end
// are made up here, the same every year, so the valley sits in a country and not on a tray.
import { RIVER } from './place.js';

export const F = 4;                      // fine samples to a cell
export const CANOPY = 0.5;               // height of full woodland, in cells
export const WATER = -0.016;             // the river's surface
export const FALL = 0.004;               // drop of the valley floor per cell
export const MX = 44, MY = 40;           // country drawn beyond the data, in cells
export const OV = 8;                     // samples to a cell for what is drawn flat on the ground
export const REACH = 0.5;                // how far from a path its nearness is recorded, in cells
export const VERTEX = 11;                // floats to a vertex of a house or work: place, normal, colour, base, state
export const LAMP = 1000;                // added to base on a dwelling's walls (shaders.js PROP_VS reads it back)
const TALL = { mill: 0.5, shrine: 0.5, smithy: 0.42, school: 0.5, granary: 0.5, market: 0.3, inn: 0.52, shieling: 0.28, kiln: 0.24, weir: 0.22, pound: 0.12 };
const KIND = { RIVER: 0, OXBOW: 1, MARSH: 2, MEADOW: 3, ARABLE: 4, FALLOW: 5, SCRUB: 6, WOOD: 7, BARE: 8, MOOR: 9 };

// Height above the river in decimetres, as the picture shows it: the floor is doubled so terraces read, the high
// slopes are held down so they do not wall the valley in.
export const lift = (dm) => (2 * dm) / (1 + dm / 1500) / 250;

const normalize = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (x, y) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

// The light (the sun, or the moon at night), as the shaders have it; the shadows of buildings are laid on the ground
// here. The page sets it from the hour (sky.js) before any year is made, and hands it to the workers with each year.
export let SUN = normalize([-0.8, 0.4, 0.46]);
export function setSun(v) { SUN = normalize(v); }

// The bend the picture puts on the data's grid (the same lines as toData in the shaders), and its inverse.
const bendAt = (px, pz) => [2.2 * Math.sin(pz * 0.06 + 0.7), 4.5 * Math.sin(px * 0.028 + 1.3) + 1.6 * Math.sin(px * 0.071 + 4.0)];
// The row of the data on which the mountain's river runs at a column of the picture (x in cells): where its line
// (place.js, in the picture's frame) crosses that column, nearest the valley's middle, taken back through the bend.
function lineRow(x) {
  let best = null;
  for (let i = 0; i + 1 < RIVER.length; i++) {
    const a = RIVER[i], b = RIVER[i + 1];
    if (a[0] === b[0] || (a[0] - x) * (b[0] - x) > 0) continue;
    const z = a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
    if (best === null || Math.abs(z - 32) < Math.abs(best - 32)) best = z;
  }
  if (best === null) best = 32;
  return best + bendAt(x, best)[1];
}
const LINE = { west: lineRow(-MX), east: lineRow(128 + MX) };
export function toWorld(dx, dy) {
  let px = dx, pz = dy;
  for (let n = 0; n < 6; n++) { const b = bendAt(px, pz); px = dx - b[0]; pz = dy - b[1]; }
  return [px, pz];
}

// A smooth surface through values given at cell centres, sampled F times a cell (cubic B-spline).
function spread(src, W, H) {
  const FW = W * F + 1, FH = H * F + 1;
  const rows = new Float32Array(FW * H), out = new Float32Array(FW * FH);
  const taps = (k, n) => {
    const t = k / F - 0.5, i = Math.floor(t), f = t - i, f2 = f * f, f3 = f2 * f;
    const at = (v) => clamp(v, 0, n - 1);
    return [at(i - 1), at(i), at(i + 1), at(i + 2), (1 - 3 * f + 3 * f2 - f3) / 6, (3 * f3 - 6 * f2 + 4) / 6, (-3 * f3 + 3 * f2 + 3 * f + 1) / 6, f3 / 6];
  };
  for (let k = 0; k < FW; k++) {
    const [a, b, c, d, wa, wb, wc, wd] = taps(k, W);
    for (let y = 0; y < H; y++) { const o = y * W; rows[y * FW + k] = src[o + a] * wa + src[o + b] * wb + src[o + c] * wc + src[o + d] * wd; }
  }
  for (let j = 0; j < FH; j++) {
    const [a, b, c, d, wa, wb, wc, wd] = taps(j, H);
    const o = j * FW, oa = a * FW, ob = b * FW, oc = c * FW, od = d * FW;
    for (let k = 0; k < FW; k++) out[o + k] = rows[oa + k] * wa + rows[ob + k] * wb + rows[oc + k] * wc + rows[od + k] * wd;
  }
  return out;
}

export function sizes(W, H) {
  const EW = W + 2 * MX, EH = H + 2 * MY;
  return { W, H, EW, EH, FW: EW * F + 1, FH: EH * F + 1, OW: W * OV, OH: H * OV };
}

export function createBuilder(W = 128, H = 64) {
  const { EW, EH, FW, FH, OW, OH } = sizes(W, H);

  // Noise that never changes from year to year, worked out once for every fine point.
  const FOLD = new Float32Array(FW * FH), CROWN_EDGE = new Float32Array(FW * FH), CROWN_TOP = new Float32Array(FW * FH), HALF = new Float32Array(FW * FH), POOL = new Float32Array(FW * FH);
  for (let j = 0; j < FH; j++) for (let k = 0; k < FW; k++) {
    const i = j * FW + k, x = k / F - MX + 500, y = j / F - MY + 500;
    // Spurs and gullies run down the slope, so they are long across the valley and close-set along it.
    // No two are alike: some stretches of hillside are deeply cut, some hardly at all.
    const wx = x + (vnoise(x * 0.035 + 9, y * 0.035 + 77) - 0.5) * 26, wy = y + (vnoise(x * 0.05 + 41, y * 0.05 + 13) - 0.5) * 10;
    const fold = Math.abs(vnoise(wx * 0.15 + 31, wy * 0.05 + 3) - 0.5) * 2, fold2 = Math.abs(vnoise(wx * 0.37 + 7, wy * 0.13 + 19) - 0.5) * 2;
    const cut = 0.25 + 1.1 * smooth(0.3, 0.75, vnoise(x * 0.045 + 100, y * 0.03 + 60));
    FOLD[i] = ((fold - 0.45) * 1.2 + (fold2 - 0.45) * 0.3) * cut + (vnoise(x * 0.09 + 5, y * 0.09 + 300) - 0.5) * 1.1 + (vnoise(x * 1.1, y * 1.1 + 50) - 0.5) * 0.05;
    CROWN_EDGE[i] = (vnoise(x * 0.8 + 3, y * 0.8 + 5) - 0.5) * 0.34 + (vnoise(x * 2.3, y * 2.3 + 1) - 0.5) * 0.1;
    CROWN_TOP[i] = 0.7 + 0.42 * vnoise(x * 1.1 + 20, y * 1.1 + 9) + 0.14 * vnoise(x * 2.7 + 4, y * 2.7);
    HALF[i] = 0.4 + 0.16 * vnoise(x * 0.31, y * 0.31 + 7);
    POOL[i] = (vnoise(x * 1.3 + 11, y * 1.3) - 0.5) * 0.12;
  }
  const high = new Float32Array(EW * EH), wood = new Float32Array(EW * EH), lake = new Float32Array(EW * EH), shut = new Float32Array(EW * EH);
  const far = new Float32Array(FW * FH);
  const near = [new Float32Array(OW * OH), new Float32Array(OW * OH)], yard = new Float32Array(OW * OH), shade = new Float32Array(OW * OH);

  function build(snap) {
    const { rel, cover, timber, path, parcel } = snap;
    const holder = snap.holder || parcel;        // older files do not say who holds a parcel
    const n = W * H;
    const builtOn = new Set();
    for (const h of snap.houses) builtOn.add(h.y * W + h.x);
    for (const w of snap.works) builtOn.add(w.y * W + w.x);
    const hedged = new Set(snap.hedged || []);        // older files list hedged parcels
    const holds = snap.holds || {};
    const doing = (key) => new Set(holds[key] || []);
    const hedges = doing('hedges'), terraces = doing('terraces'), potato = doing('potato'), legumes = doing('legumes');

    // ---------- what covers each cell ----------
    const coverData = new Uint8Array(n * 4), natData = new Uint8Array(n * 4), nat2Data = new Uint8Array(n * 4);
    // The files say how many cells of each parcel rest; older ones marked the cells themselves.
    const ploughed = new Map(), resting = snap.resting || new Map();
    for (let i = 0; i < n; i++) {
      const kind = cover[i];
      if (parcel[i] >= 0 && (kind === KIND.ARABLE || kind === KIND.FALLOW)) {
        ploughed.set(parcel[i], (ploughed.get(parcel[i]) || 0) + 1);
        if (kind === KIND.FALLOW && !snap.resting) resting.set(parcel[i], (resting.get(parcel[i]) || 0) + 1);
      }
    }
    for (let i = 0; i < n; i++) {
      const kind = cover[i], id = parcel[i] + 1, o = i * 4;
      const hh = parcel[i] >= 0 ? holder[i] : -1;
      coverData[o] = (kind === KIND.FALLOW ? KIND.ARABLE : kind) + (hedged.has(parcel[i]) || hedges.has(hh) ? 128 : 0) + (terraces.has(hh) ? 64 : 0) + (potato.has(hh) ? 32 : 0) + (legumes.has(hh) ? 16 : 0);
      coverData[o + 1] = id & 255; coverData[o + 2] = id >> 8;
      coverData[o + 3] = id > 0 && ploughed.has(parcel[i]) ? Math.round((255 * Math.min(ploughed.get(parcel[i]), resting.get(parcel[i]) || 0)) / ploughed.get(parcel[i])) : 0;
      natData[o] = kind === KIND.SCRUB ? 255 : kind === KIND.WOOD ? 150 : 0;
      natData[o + 1] = kind === KIND.MOOR ? 255 : 0;
      natData[o + 2] = kind === KIND.BARE || kind === KIND.RIVER ? 255 : 0;
      natData[o + 3] = kind === KIND.MARSH || kind === KIND.OXBOW ? 255 : 0;
      nat2Data[o] = id === 0 && (kind === KIND.MEADOW || kind === KIND.ARABLE || kind === KIND.FALLOW) ? 255 : 0;
      nat2Data[o + 1] = (holder[i] + 1) & 255; nat2Data[o + 2] = (holder[i] + 1) >> 8;
    }

    // ---------- the ground ----------
    // The river runs on beyond the data at both ends, bending as it goes into the line the mountain's river takes
    // there (place.js), so that it carries on into the country round the valley (skyline.js) at either end.
    const count = snap.river.length / 2;
    const west = { x: snap.river[0], y: snap.river[1] }, east = { x: snap.river[count * 2 - 2], y: snap.river[count * 2 - 1] };
    const toward = (end, side, d) => ((side < 0 ? LINE.west : LINE.east) - end.y) * smooth(0, 34, d);
    const river = [];
    for (let d = MX + 3; d >= 1; d--) river.push(west.x - d, west.y + toward(west, -1, d));
    for (let k = 0; k < snap.river.length; k++) river.push(snap.river[k]);
    for (let d = 1; d <= MX + 3; d++) river.push(east.x + d, east.y + toward(east, 1, d));

    // Ground a bank shuts in: what water at the bank's crest would cover if it could get there, and cannot. In a
    // year the water went through the bank there is no such ground.
    shut.fill(0);
    const bank = snap.works.find((w) => w.kind === 'bank' && w.crest && !w.broke);
    if (bank) {
      const wall = new Uint8Array(W * H), seen = new Uint8Array(W * H), queue = [];
      for (let k = 0; k + 1 < bank.cells.length; k += 2) wall[bank.cells[k + 1] * W + bank.cells[k]] = 1;
      for (let i = 0; i < W * H; i++) if (cover[i] === KIND.RIVER) { seen[i] = 1; queue.push(i); }
      while (queue.length) {
        const i = queue.pop(), x = i % W, y = (i / W) | 0;
        for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
          if (j >= 0 && !seen[j] && !wall[j] && rel[j] < bank.crest) { seen[j] = 1; queue.push(j); }
        }
      }
      // The bank's own cells count half, so the edge of the dry ground falls along the ridge.
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x;
        shut[(y + MY) * EW + x + MX] = wall[i] ? 0.5 : !seen[i] && rel[i] < bank.crest ? 1 : 0;
      }
    }

    // Cells: the data in the middle; around it, the same valley carried on, and hills rising behind it.
    const inside = (cx, cy) => lift(rel[cy * W + cx]);
    for (let ey = 0; ey < EH; ey++) for (let ex = 0; ex < EW; ex++) {
      const cx = ex - MX, cy = ey - MY, o = ey * EW + ex;
      if (cx >= 0 && cy >= 0 && cx < W && cy < H) {
        const i = cy * W + cx, kind = cover[i];
        high[o] = inside(cx, cy);
        wood[o] = builtOn.has(i) ? 0 : kind === KIND.WOOD ? 0.45 + 0.55 * (timber[i] / 100) : kind === KIND.SCRUB ? 0.12 : 0;
        lake[o] = kind === KIND.OXBOW ? 1 : 0;
        continue;
      }
      const side = cx < 0 ? -1 : 1, past = cx < 0 ? -cx : cx > W - 1 ? cx - (W - 1) : 0;
      const end = side < 0 ? west : east;
      const sy = past > 0 ? end.y + (cy - toward(end, side, past) - end.y) * (1 + past * 0.014) : cy;
      const qx = clamp(cx, 0, W - 1), r0 = clamp(Math.floor(sy), 0, H - 1), r1 = clamp(r0 + 1, 0, H - 1), t = clamp(sy - r0, 0, 1);
      let h = inside(qx, r0) * (1 - t) + inside(qx, r1) * t;
      const out = sy < 0 ? -sy : sy > H - 1 ? sy - (H - 1) : 0;
      if (out > 0) {
        const crest = 13 + 7 * vnoise(ex * 0.05 + 3, ey * 0.02 + (sy < 0 ? 0 : 40)), swell = 2 + 2.6 * vnoise(ex * 0.07 + 11, sy < 0 ? 2 : 60);
        const s = (out - crest) / crest;
        h += swell * (1 - s * s) + (vnoise(ex * 0.09, ey * 0.09) - 0.5) * Math.min(out, 14) * 0.3;
        h = Math.max(h, 0.7);
      }
      high[o] = h;
      const glade = vnoise(ex * 0.21 + 70, ey * 0.21 + 5);
      wood[o] = h > 3.9 ? 0 : h > 3.1 ? 0.9 * (1 - smooth(3.1, 3.9, h + (glade - 0.5) * 0.8)) : glade > 0.78 && h < 0.4 ? 0.1 : 0.95;
      // On the floor past either end the wood does not start at a line: rough grazing first, clumps of trees,
      // then the wood closing in.
      if (past > 0 && h < 0.9) wood[o] *= 0.15 + 0.85 * smooth(2, 11, past + (vnoise(ex * 0.17 + 5, ey * 0.17 + 9) - 0.5) * 14 + (glade - 0.5) * 4);
      lake[o] = 0;
    }
    const highF = spread(high, EW, EH), woodF = spread(wood, EW, EH), lakeF = spread(lake, EW, EH), shutF = bank ? spread(shut, EW, EH) : null;

    // Distance from every fine point to the river's centre line.
    far.fill(9);
    for (let s = 0; s + 3 < river.length; s += 2) {
      const ax = river[s], ay = river[s + 1], bx = river[s + 2], by = river[s + 3];
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1e-6;
      const k0 = Math.max(0, Math.floor((Math.min(ax, bx) - 2 + MX) * F)), k1 = Math.min(FW - 1, Math.ceil((Math.max(ax, bx) + 2 + MX) * F));
      const j0 = Math.max(0, Math.floor((Math.min(ay, by) - 2 + MY) * F)), j1 = Math.min(FH - 1, Math.ceil((Math.max(ay, by) + 2 + MY) * F));
      for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) {
        const px = k / F - MX - ax, py = j / F - MY - ay;
        const t = clamp((px * dx + py * dy) / len2, 0, 1);
        const d = Math.hypot(px - dx * t, py - dy * t);
        if (d < far[j * FW + k]) far[j * FW + k] = d;
      }
    }
    const fine = new Float32Array(FW * FH * 4), ground = new Float32Array(FW * FH);
    for (let i = 0, o = 0; i < FW * FH; i++, o += 4) {
      let g = highF[i];
      // The data gives the slopes as smooth ramps; spurs and gullies are drawn in so they read as hillsides.
      const steep = smooth(0.35, 2.6, g);
      if (steep > 0) g += steep * FOLD[i] * (0.45 + Math.min(g, 7) * 0.13);
      const channel = 1 - smooth(HALF[i] - 0.18, HALF[i] + 0.34, far[i]);
      g += (-0.08 - g) * channel;
      const pool = smooth(0.42, 0.62, lakeF[i] + POOL[i]);
      g += (Math.min(g, -0.055) - g) * pool;
      const crown = smooth(0.3, 0.52, woodF[i] + CROWN_EDGE[i]) * (1 - channel) * (1 - pool) * CROWN_TOP[i];
      ground[i] = g;
      fine[o] = g + crown * CANOPY; fine[o + 1] = crown; fine[o + 2] = Math.min(far[i], 8);
      // The fourth value is how far a point is shut in by a bank: flood water is not drawn there.
      fine[o + 3] = shutF ? smooth(0.3, 0.55, shutF[i]) : 0;
    }
    // Height of the bare ground at a point of the data.
    const groundAt = (x, y) => {
      const fx = clamp((x + MX) * F, 0, EW * F - 0.001), fy = clamp((y + MY) * F, 0, EH * F - 0.001);
      const k = Math.floor(fx), j = Math.floor(fy), tx = fx - k, ty = fy - j, o = j * FW + k;
      return (ground[o] * (1 - tx) + ground[o + 1] * tx) * (1 - ty) + (ground[o + FW] * (1 - tx) + ground[o + FW + 1] * tx) * ty;
    };

    // ---------- lines along the ground ----------
    // Paths, banks and cuts come in the data as runs of cells. Nobody walks or digs from cell centre to cell centre,
    // so each is made a line first: the links between neighbouring cells are followed from end to end (or junction to
    // junction), each point is drawn toward its neighbours along the run, which turns stairs into slants, and the
    // corners are cut, which turns them into bends. Ends and junctions stay where they are.
    const relax = (pts, times) => {
      let p = pts;
      for (let t = 0; t < times; t++) p = p.map((v, k) => (k === 0 || k === p.length - 1 ? v : [(p[k - 1][0] + v[0] + p[k + 1][0]) / 3, (p[k - 1][1] + v[1] + p[k + 1][1]) / 3]));
      return p;
    };
    const bend = (pts, times) => {
      let p = pts;
      for (let t = 0; t < times && p.length > 2; t++) {
        const q = [p[0]];
        for (let k = 0; k + 1 < p.length; k++) {
          const [ax, ay] = p[k], [bx, by] = p[k + 1];
          q.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
        }
        q.push(p[p.length - 1]);
        p = q;
      }
      return p.filter((v, k) => k === 0 || Math.hypot(v[0] - p[k - 1][0], v[1] - p[k - 1][1]) > 1e-4);
    };
    const smoothLine = (pts, loose, cut) => bend(relax(pts, loose), cut);
    // Cells marked in on, as lines; a cell with no neighbour at all is a lone one.
    const linesOf = (on, loose, cut) => {
      const has = (x, y) => x >= 0 && y >= 0 && x < W && y < H && on[y * W + x] === 1;
      const links = [], lone = [], ends = new Map();
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (!has(x, y)) continue;
        const i = y * W + x, before = links.length;
        if (has(x + 1, y)) links.push([i, i + 1]);
        if (has(x, y + 1)) links.push([i, i + W]);
        // A diagonal step is a link only where no straight neighbour already makes the join.
        if (has(x + 1, y + 1) && !has(x + 1, y) && !has(x, y + 1)) links.push([i, i + W + 1]);
        if (has(x - 1, y + 1) && !has(x - 1, y) && !has(x, y + 1)) links.push([i, i + W - 1]);
        if (links.length === before && !has(x - 1, y) && !has(x, y - 1) && !has(x - 1, y - 1) && !has(x + 1, y - 1)) lone.push(i);
      }
      links.forEach(([a, b], k) => { for (const n of [a, b]) { if (!ends.has(n)) ends.set(n, []); ends.get(n).push(k); } });
      const used = new Uint8Array(links.length), runs = [];
      const walk = (from, k) => {
        const run = [from];
        let at = from;
        while (k >= 0 && !used[k]) {
          used[k] = 1;
          at = links[k][0] === at ? links[k][1] : links[k][0];
          run.push(at);
          const next = ends.get(at);
          k = next.length === 2 ? (next[0] === k ? next[1] : next[0]) : -1;
        }
        return run;
      };
      for (const [n, ks] of ends) if (ks.length !== 2) for (const k of ks) if (!used[k]) runs.push(walk(n, k));
      for (let k = 0; k < links.length; k++) if (!used[k]) runs.push(walk(links[k][0], k));      // rings
      return { runs: runs.map((run) => smoothLine(run.map((i) => [(i % W) + 0.5, ((i / W) | 0) + 0.5]), loose, cut)), lone };
    };

    // ---------- what is worn into the ground ----------
    // Paths are kept as nearness to the trodden line (faint ones in red, well-worn ones in alpha), so they can be
    // drawn at any width and grow in from nothing; yards are in green, the shadows of buildings in blue.
    const line = (field, ax, ay, bx, by) => {
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1e-6;
      const k0 = Math.max(0, Math.floor((Math.min(ax, bx) - REACH) * OV)), k1 = Math.min(OW - 1, Math.ceil((Math.max(ax, bx) + REACH) * OV));
      const j0 = Math.max(0, Math.floor((Math.min(ay, by) - REACH) * OV)), j1 = Math.min(OH - 1, Math.ceil((Math.max(ay, by) + REACH) * OV));
      for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) {
        const px = (k + 0.5) / OV - ax, py = (j + 0.5) / OV - ay;
        const t = clamp((px * dx + py * dy) / len2, 0, 1);
        const d = Math.hypot(px - dx * t, py - dy * t);
        if (d < field[j * OW + k]) field[j * OW + k] = d;
      }
    };
    const trod = new Uint8Array(W * H);
    [62, 105].forEach((least, which) => {
      const field = near[which];
      field.fill(REACH);
      for (let i = 0; i < W * H; i++) trod[i] = path[i] >= least ? 1 : 0;
      for (const run of linesOf(trod, 2, 1).runs) for (let k = 0; k + 1 < run.length; k++) line(field, run[k][0], run[k][1], run[k + 1][0], run[k + 1][1]);
    });
    yard.fill(0); shade.fill(0);
    const blob = (field, cx, cy, rx, ry, angle, value) => {
      const reach = Math.max(rx, ry), c = Math.cos(angle), s = Math.sin(angle);
      const k0 = Math.max(0, Math.floor((cx - reach) * OV)), k1 = Math.min(OW - 1, Math.ceil((cx + reach) * OV));
      const j0 = Math.max(0, Math.floor((cy - reach) * OV)), j1 = Math.min(OH - 1, Math.ceil((cy + reach) * OV));
      for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) {
        const px = (k + 0.5) / OV - cx, py = (j + 0.5) / OV - cy;
        const r = Math.hypot((px * c + py * s) / rx, (py * c - px * s) / ry);
        if (r < 1) field[j * OW + k] += value * (r < 0.55 ? 1 : 1 - (r - 0.55) / 0.45);
      }
    };
    const sunFlat = normalize([SUN[0], 0, SUN[2]]), lie = Math.atan2(-sunFlat[2], -sunFlat[0]);
    const stands = [...snap.houses.filter((h) => !h.ruin).map((h) => ({ x: h.x, y: h.y, tall: 0.38 })), ...snap.works.filter((w) => TALL[w.kind]).map((w) => ({ x: w.x, y: w.y, tall: TALL[w.kind] }))];
    for (const s of stands) {
      blob(yard, s.x + 0.5, s.y + 0.5, 0.95, 0.95, 0, 0.59);
      const reach = (s.tall * Math.hypot(SUN[0], SUN[2])) / SUN[1];
      blob(shade, s.x + 0.5 - sunFlat[0] * (reach * 0.5 + 0.1), s.y + 0.5 - sunFlat[2] * (reach * 0.5 + 0.1), reach * 0.5 + 0.3, 0.27, lie, 0.92);
    }
    const overlay = new Uint8Array(OW * OH * 4);
    for (let i = 0, o = 0; i < OW * OH; i++, o += 4) {
      overlay[o] = Math.round(255 * (1 - near[0][i] / REACH)); overlay[o + 3] = Math.round(255 * (1 - near[1][i] / REACH));
      overlay[o + 1] = Math.round(255 * Math.min(1, yard[i])); overlay[o + 2] = Math.round(255 * Math.min(1, shade[i]));
    }

    // ---------- houses and works ----------
    const verts = [], parts = [], chimneys = [];
    // base: the ground under the thing being built; the walls of a dwelling (lamp) carry it raised by LAMP, so the
    // picture knows where a window may be lit after dark.
    let base = 0, lamp = 0;
    const tri = (a, b, c, colour, mid) => {
      let nrm = normalize(cross(sub(b, a), sub(c, a)));
      if (dot(nrm, sub(a, mid)) < 0) nrm = [-nrm[0], -nrm[1], -nrm[2]];
      for (const v of [a, b, c]) verts.push(v[0], v[1], v[2], nrm[0], nrm[1], nrm[2], colour[0], colour[1], colour[2], base + lamp * LAMP, 0);
    };
    const quad = (a, b, c, d, colour, mid) => { tri(a, b, c, colour, mid); tri(a, c, d, colour, mid); };
    // A thing stands at a point of the data; the frame puts it where the picture has that point.
    const frame = (dx, dy, angle, at = groundAt(dx, dy)) => { base = at; const [cx, cz] = toWorld(dx, dy), c = Math.cos(angle), s = Math.sin(angle); return (x, y, z) => [cx + x * c - z * s, at + y, cz + x * s + z * c]; };
    const part = (key, make) => { const start = verts.length / VERTEX; make(); parts.push({ key, start, count: verts.length / VERTEX - start }); };
    const box = (P, xa, xb, ya, yb, za, zb, colour) => {
      const mid = P((xa + xb) / 2, (ya + yb) / 2, (za + zb) / 2);
      quad(P(xa, ya, za), P(xb, ya, za), P(xb, yb, za), P(xa, yb, za), colour, mid); quad(P(xa, ya, zb), P(xb, ya, zb), P(xb, yb, zb), P(xa, yb, zb), colour, mid);
      quad(P(xa, ya, za), P(xa, ya, zb), P(xa, yb, zb), P(xa, yb, za), colour, mid); quad(P(xb, ya, za), P(xb, ya, zb), P(xb, yb, zb), P(xb, yb, za), colour, mid);
      quad(P(xa, yb, za), P(xb, yb, za), P(xb, yb, zb), P(xa, yb, zb), colour, mid);
    };
    const gabled = (P, L, D, wallH, roofH, wall, roof, floor = -0.2) => {
      const x = L / 2, z = D / 2, over = 0.045, eave = wallH - (over * roofH) / z, top = wallH + roofH, mid = P(0, wallH * 0.6, 0);
      box(P, -x, x, floor, wallH, -z, z, wall);
      tri(P(-x, wallH, -z), P(-x, wallH, z), P(-x, top, 0), wall, mid); tri(P(x, wallH, -z), P(x, wallH, z), P(x, top, 0), wall, mid);
      quad(P(-x - over, eave, -z - over), P(x + over, eave, -z - over), P(x + over, top, 0), P(-x - over, top, 0), roof, mid);
      quad(P(-x - over, eave, z + over), P(x + over, eave, z + over), P(x + over, top, 0), P(-x - over, top, 0), roof, mid);
    };
    const rgb = (hex) => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
    const THATCH = ['#b9975c', '#a98a55', '#c2a469'].map(rgb), DAUB = ['#e9dfc7', '#ddd0b3', '#efe6d2'].map(rgb);
    const STONE = rgb('#b9b2a4'), SLATE = rgb('#6a6d75'), TIMBER = rgb('#8a6a45'), DARK = rgb('#5c4630'), WHITE = rgb('#f1ecdf'), GREY = rgb('#a5a197'), RUIN = rgb('#8f8a7e');
    const SOOT = rgb('#4f4b48'), CLOTH = [rgb('#c9b48c'), rgb('#a9705a')], TURF = rgb('#7d8452'), EARTH = rgb('#6f5b43'), WATER = rgb('#6b979a');
    // A cloth roof on four posts.
    const stall = (P, cx, cz, cloth) => {
      const x = 0.14, z = 0.1, mid = P(cx, 0.1, cz);
      for (const sx of [-x, x]) for (const sz of [-z, z]) box(P, cx + sx - 0.012, cx + sx + 0.012, -0.2, 0.15, cz + sz - 0.012, cz + sz + 0.012, DARK);
      quad(P(cx - x - 0.03, 0.14, cz - z - 0.03), P(cx + x + 0.03, 0.14, cz - z - 0.03), P(cx + x + 0.03, 0.22, cz), P(cx - x - 0.03, 0.22, cz), cloth, mid);
      quad(P(cx - x - 0.03, 0.14, cz + z + 0.03), P(cx + x + 0.03, 0.14, cz + z + 0.03), P(cx + x + 0.03, 0.22, cz), P(cx - x - 0.03, 0.22, cz), cloth, mid);
    };

    // Something long laid on the ground along a line of the data, such as a bank or a cut. section gives its shape
    // across, as [how far to the side, how high] from one side to the other; it follows the ground all along, and a
    // shape that closes over the top gets ends.
    const ribbon = (pts, section, colour) => {
      if (pts.length < 2) return;
      base = groundAt(pts[0][0], pts[0][1]);
      const rows = pts.map(([x, y], k) => {
        const [ax, ay] = pts[Math.max(0, k - 1)], [bx, by] = pts[Math.min(pts.length - 1, k + 1)];
        const l = Math.hypot(bx - ax, by - ay) || 1, tx = (bx - ax) / l, ty = (by - ay) / l;
        return section.map(([off, h]) => { const dx = x - ty * off, dy = y + tx * off, [wx, wz] = toWorld(dx, dy); return [wx, groundAt(dx, dy) + h, wz]; });
      });
      for (let k = 0; k + 1 < rows.length; k++) for (let s = 0; s + 1 < section.length; s++) {
        const a = rows[k][s], b = rows[k + 1][s], c = rows[k + 1][s + 1], d = rows[k][s + 1];
        quad(a, b, c, d, colour, [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2 - 1, (a[2] + c[2]) / 2]);
      }
      if (section.length > 2) for (const [row, inner] of [[rows[0], rows[1]], [rows[rows.length - 1], rows[rows.length - 2]]]) {
        const mid = inner[Math.floor(section.length / 2)];
        for (let s = 1; s + 1 < section.length; s++) tri(row[0], row[s], row[s + 1], colour, [mid[0], mid[1] - 0.02, mid[2]]);
      }
    };

    for (const h of snap.houses) {
      const r1 = hash(h.x * 7 + 1, h.y * 13 + 5), r2 = hash(h.x * 3 + 9, h.y * 5 + 2), r3 = hash(h.x + 31, h.y + 17);
      const key = `h${h.x},${h.y},${h.ruin ? 'r' : h.stone ? 's' : 'd'}${h.stack ? 'c' : ''}`;
      part(key, () => {
        const P = frame(h.x + 0.5 + (r1 - 0.5) * 0.2, h.y + 0.5 + (r2 - 0.5) * 0.2, (r3 - 0.5) * 1.5 + (r1 > 0.7 ? Math.PI / 2 : 0));
        if (h.ruin) {
          box(P, -0.24, 0.24, -0.2, 0.07, -0.17, -0.13, RUIN); box(P, -0.24, -0.2, -0.2, 0.11, -0.17, 0.17, RUIN); box(P, 0.02, 0.24, -0.2, 0.05, 0.13, 0.17, RUIN);
        } else {
          lamp = 1; gabled(P, 0.64, 0.42, 0.2, 0.23, h.stone ? STONE : DAUB[Math.floor(r2 * 3)], h.stone ? SLATE : THATCH[Math.floor(r1 * 3)]); lamp = 0;
          // Without a chimney the smoke finds its own way out through the roof.
          if (h.stack) { box(P, 0.2, 0.29, 0.18, 0.5, -0.05, 0.05, h.stone ? GREY : STONE); chimneys.push({ key, at: P(0.245, 0.55, 0), seed: r3 }); }
          else chimneys.push({ key, at: P(0.12, 0.44, 0), seed: r3 });
        }
      });
    }

    // The nearest point of the river, and which way the water runs there.
    const nearest = (x, y) => {
      let best = null;
      for (let s = 0; s + 3 < snap.river.length; s += 2) {
        const ax = snap.river[s], ay = snap.river[s + 1], dx = snap.river[s + 2] - ax, dy = snap.river[s + 3] - ay;
        const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1e-6), 0, 1);
        const d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
        if (!best || d < best.d) best = { d, x: ax + dx * t, y: ay + dy * t, tx: dx, ty: dy };
      }
      return best;
    };
    for (const w of snap.works) {
      const cx = w.x + 0.5, cz = w.y + 0.5;
      // A bank keeps its first cell and its length while its line shifts, so its key carries a sum of the whole line.
      const line = w.kind === 'bank' ? w.cells.reduce((sum, v, k) => (sum + v * (k + 1)) % 99991, 0) : '';
      part(`${w.kind}${w.x},${w.y}${w.stone ? 's' : ''}${w.high ? 'h' : ''}${w.side ? `e${w.side}` : ''}${w.cells ? `c${w.cells.length}` : ''}${line}`, () => {
        if (w.kind === 'bridge' || w.kind === 'piers') {
          const r = nearest(cx, cz);
          if (!r) return;
          const len = Math.hypot(r.tx, r.ty) || 1, ax = -r.ty / len, ay = r.tx / len, reach = 1.25, steps = 6;
          const one = toWorld(r.x + ax * reach, r.y + ay * reach), other = toWorld(r.x - ax * reach, r.y - ay * reach);
          const bank = Math.max(groundAt(r.x + ax * reach, r.y + ay * reach), groundAt(r.x - ax * reach, r.y - ay * reach), 0.02);
          const P = frame(r.x, r.y, Math.atan2(one[1] - other[1], one[0] - other[0]), bank);
          // A deck set high rides well above the banks on its stone piers; an ordinary one barely clears the water.
          const up = w.high ? 0.11 : 0.03;
          const arch = (v) => up + (w.high ? 0.07 : 0.13) * (1 - v * v);
          if (w.kind === 'piers') {
            // What the river left: two rough piers with nothing on them.
            for (const v of [-0.36, 0.36]) box(P, v * reach - 0.08, v * reach + 0.08, -0.4, 0.13, -0.14, 0.14, GREY);
            return;
          }
          for (let s = 0; s < steps; s++) {
            const u0 = -1 + (2 * s) / steps, u1 = -1 + (2 * (s + 1)) / steps, mid = P((u0 + u1) * reach * 0.5, arch((u0 + u1) / 2) - 0.05, 0);
            quad(P(u0 * reach, arch(u0), -0.12), P(u1 * reach, arch(u1), -0.12), P(u1 * reach, arch(u1), 0.12), P(u0 * reach, arch(u0), 0.12), w.stone ? STONE : TIMBER, mid);
            // A timber bridge has a rail; a stone one a parapet, and its sides come down solid to the piers.
            for (const z of [-0.12, 0.12]) quad(P(u0 * reach, arch(u0) - (w.stone ? 0.16 : 0.06), z), P(u1 * reach, arch(u1) - (w.stone ? 0.16 : 0.06), z), P(u1 * reach, arch(u1) + 0.04, z), P(u0 * reach, arch(u0) + 0.04, z), w.stone ? GREY : DARK, mid);
          }
          if (w.high) {
            for (const v of [-0.36, 0.36]) box(P, v * reach - 0.08, v * reach + 0.08, -0.4, arch(v) - 0.02, -0.14, 0.14, GREY);
            // Ramps of earth and stone up to the deck at either end.
            for (const v of [-1, 1]) box(P, v * reach - 0.1, v * reach + 0.1, -0.3, up - 0.01, -0.13, 0.13, STONE);
          } else for (const v of w.stone ? [-0.5, 0, 0.5] : [-0.36, 0.36]) box(P, v * reach - (w.stone ? 0.09 : 0.05), v * reach + (w.stone ? 0.09 : 0.05), -0.4, arch(v) - 0.02, -0.13, 0.13, w.stone ? GREY : DARK);
        } else if (w.kind === 'leat') {
          // The cut: a narrow run of water between low banks of turf, from the river round to the wheel.
          const pts = [];
          for (let k = 0; k + 1 < w.cells.length; k += 2) pts.push([w.cells[k] + 0.5, w.cells[k + 1] + 0.5]);
          pts.push([cx, cz]);
          const run = smoothLine(pts, 2, 2);
          ribbon(run, [[-0.15, -0.05], [-0.085, 0.03], [-0.055, 0.03], [-0.04, 0.006]], TURF);
          ribbon(run, [[0.04, 0.006], [0.055, 0.03], [0.085, 0.03], [0.15, -0.05]], TURF);
          ribbon(run, [[-0.05, 0.014], [0.05, 0.014]], WATER);
        } else if (w.kind === 'bank') {
          // The bank: a turfed ridge along the edge of the ground it shuts in, laid as one run wherever its cells run on.
          const on = new Uint8Array(W * H);
          for (let k = 0; k + 1 < w.cells.length; k += 2) if (w.cells[k] < W && w.cells[k + 1] < H) on[w.cells[k + 1] * W + w.cells[k]] = 1;
          const { runs, lone } = linesOf(on, 2, 2), section = [[-0.17, -0.05], [-0.05, 0.07], [0.05, 0.07], [0.17, -0.05]];
          for (const run of runs) ribbon(run, section, TURF);
          for (const i of lone) ribbon([[(i % W) + 0.2, ((i / W) | 0) + 0.5], [(i % W) + 0.8, ((i / W) | 0) + 0.5]], section, TURF);
        } else if (w.kind === 'mill') {
          // The wheel faces the water: the river, or the end of the cut where the mill stands back from it.
          const cut = snap.works.find((k) => k.kind === 'leat' && k.x === w.x && k.y === w.y);
          const r = cut && cut.cells.length >= 2 ? { x: cut.cells[cut.cells.length - 2] + 0.5, y: cut.cells[cut.cells.length - 1] + 0.5 } : nearest(cx, cz);
          const P = frame(cx, cz, r ? Math.atan2(-(r.x - cx), r.y - cz) : 0);
          gabled(P, 0.62, 0.44, 0.24, 0.22, DAUB[1], THATCH[1]);
          const hub = P(0, 0.13, 0.3), rim = [];
          for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; rim.push([Math.cos(a) * 0.2, 0.13 + Math.sin(a) * 0.2]); }
          for (let k = 0; k < 10; k++) {
            const [xa, ya] = rim[k], [xb, yb] = rim[(k + 1) % 10];
            for (const z of [0.27, 0.33]) tri(P(0, 0.13, z), P(xa, ya, z), P(xb, yb, z), DARK, hub);
            quad(P(xa, ya, 0.27), P(xb, yb, 0.27), P(xb, yb, 0.33), P(xa, ya, 0.33), TIMBER, hub);
          }
        } else if (w.kind === 'shrine') {
          const P = frame(cx, cz, 0.2);
          box(P, -0.17, 0.17, -0.2, 0.26, -0.17, 0.17, WHITE);
          const apex = P(0, 0.52, 0), mid = P(0, 0.2, 0), c = [[-0.21, -0.21], [0.21, -0.21], [0.21, 0.21], [-0.21, 0.21]];
          for (let k = 0; k < 4; k++) tri(P(c[k][0], 0.25, c[k][1]), P(c[(k + 1) % 4][0], 0.25, c[(k + 1) % 4][1]), apex, SLATE, mid);
        } else if (w.kind === 'smithy') {
          const P = frame(cx, cz, 0.9), key = `${w.kind}${w.x},${w.y}`;
          gabled(P, 0.54, 0.4, 0.19, 0.17, STONE, SOOT);
          box(P, 0.27, 0.5, -0.2, 0.15, -0.2, 0.2, TIMBER);                      // the open shed where the horse stands
          box(P, -0.25, -0.13, 0.15, 0.56, -0.07, 0.07, GREY);
          chimneys.push({ key, at: P(-0.19, 0.6, 0), seed: 0.31 }, { key, at: P(-0.19, 0.64, 0.02), seed: 0.77 });
        } else if (w.kind === 'school') {
          const P = frame(cx, cz, -0.4);
          gabled(P, 0.82, 0.4, 0.24, 0.2, WHITE, SLATE);
          box(P, -0.39, -0.31, 0.4, 0.56, -0.04, 0.04, WHITE); box(P, -0.41, -0.29, 0.56, 0.6, -0.06, 0.06, SLATE);
        } else if (w.kind === 'market') {
          const P = frame(cx, cz, 0.3);
          box(P, -0.15, 0.15, -0.2, 0.04, -0.15, 0.15, GREY); box(P, -0.09, 0.09, 0.04, 0.08, -0.09, 0.09, GREY);
          box(P, -0.022, 0.022, 0.08, 0.44, -0.022, 0.022, GREY); box(P, -0.08, 0.08, 0.35, 0.385, -0.02, 0.02, GREY);
          stall(P, 0.42, 0.18, CLOTH[0]); stall(P, -0.4, -0.24, CLOTH[1]); stall(P, 0.1, -0.46, CLOTH[0]);
        } else if (w.kind === 'granary') {
          const P = frame(cx, cz, 1.3);
          for (const sx of [-0.17, 0.17]) for (const sz of [-0.12, 0.12]) box(P, sx - 0.03, sx + 0.03, -0.2, 0.1, sz - 0.03, sz + 0.03, GREY);
          gabled(P, 0.46, 0.34, 0.31, 0.17, TIMBER, THATCH[2], 0.1);
        } else if (w.kind === 'inn') {
          // Longer than a house, two chimneys, a yard wall for the carts and a sign on a post by the road.
          const r = nearest(cx, cz);
          const P = frame(cx, cz, r ? Math.atan2(r.ty, r.tx) : 0.2), key = `${w.kind}${w.x},${w.y}`;
          lamp = 1; gabled(P, 0.92, 0.44, 0.27, 0.23, WHITE, SLATE); lamp = 0;          // the inn keeps a lamp
          for (const sx of [-0.3, 0.3]) { box(P, sx - 0.05, sx + 0.05, 0.3, 0.6, -0.05, 0.05, GREY); chimneys.push({ key, at: P(sx, 0.64, 0), seed: sx > 0 ? 0.21 : 0.63 }); }
          box(P, -0.46, 0.46, -0.2, 0.07, 0.36, 0.4, GREY); box(P, 0.42, 0.46, -0.2, 0.07, 0.22, 0.4, GREY);
          box(P, -0.6, -0.575, -0.2, 0.42, -0.012, 0.012, DARK); box(P, -0.6, -0.5, 0.3, 0.4, -0.01, 0.01, CLOTH[1]);
        } else if (w.kind === 'shieling') {
          // A low hut of field stone under turf, and a fold beside it.
          const P = frame(cx, cz, 0.6), key = `${w.kind}${w.x},${w.y}`;
          gabled(P, 0.4, 0.3, 0.1, 0.12, STONE, TURF);
          for (const [xa, xb, za, zb] of [[0.26, 0.62, -0.2, -0.17], [0.26, 0.62, 0.17, 0.2], [0.59, 0.62, -0.2, 0.2]]) box(P, xa, xb, -0.2, 0.045, za, zb, GREY);
          chimneys.push({ key, at: P(-0.05, 0.24, 0), seed: 0.47 });
        } else if (w.kind === 'well') {
          // A ring of stone knee high, two posts and a beam over it for the rope.
          const P = frame(cx, cz, 0.35);
          for (const [xa, xb, za, zb] of [[-0.1, 0.1, -0.1, -0.06], [-0.1, 0.1, 0.06, 0.1], [-0.1, -0.06, -0.06, 0.06], [0.06, 0.1, -0.06, 0.06]]) box(P, xa, xb, -0.2, 0.05, za, zb, GREY);
          box(P, -0.06, 0.06, -0.2, 0.012, -0.06, 0.06, DARK);
          box(P, -0.12, -0.1, -0.2, 0.17, -0.012, 0.012, TIMBER); box(P, 0.1, 0.12, -0.2, 0.17, -0.012, 0.012, TIMBER);
          box(P, -0.13, 0.13, 0.16, 0.18, -0.014, 0.014, TIMBER);
        } else if (w.kind === 'pound') {
          // A small yard of field stone, chest high, with a gap on one side for the gate and a hurdle across it.
          const P = frame(cx, cz, 0.45);
          for (const [xa, xb, za, zb] of [[-0.3, 0.3, -0.3, -0.25], [-0.3, 0.3, 0.25, 0.3], [-0.3, -0.25, -0.3, 0.3], [0.25, 0.3, -0.3, 0.02]]) box(P, xa, xb, -0.2, 0.075, za, zb, GREY);
          box(P, 0.265, 0.285, -0.2, 0.06, 0.02, 0.25, TIMBER);
        } else if (w.kind === 'kiln') {
          // A mound of earth over stacked wood, stepped, and a shelter of poles for the burner.
          const P = frame(cx, cz, 0.3), key = `${w.kind}${w.x},${w.y}`;
          box(P, -0.24, 0.24, -0.2, 0.07, -0.24, 0.24, EARTH); box(P, -0.17, 0.17, 0.07, 0.15, -0.17, 0.17, EARTH); box(P, -0.09, 0.09, 0.15, 0.2, -0.09, 0.09, SOOT);
          box(P, 0.38, 0.58, -0.2, 0.09, -0.12, 0.12, TIMBER);
          chimneys.push({ key, at: P(0, 0.24, 0), seed: 0.12 }, { key, at: P(0.03, 0.27, -0.02), seed: 0.58 }, { key, at: P(-0.03, 0.3, 0.03), seed: 0.83 });
        } else if (w.kind === 'weir') {
          // A hut by the water and a line of stakes with a rack for drying.
          const P = frame(cx, cz, -0.5);
          gabled(P, 0.34, 0.26, 0.11, 0.12, TIMBER, THATCH[0]);
          for (let k = 0; k < 6; k++) box(P, 0.28 + k * 0.07, 0.3 + k * 0.07, -0.2, 0.1 - (k % 2) * 0.03, 0.2, 0.22, DARK);
          box(P, 0.28, 0.65, 0.06, 0.075, 0.2, 0.22, DARK);
        } else if (w.kind === 'quarry') {
          // A stepped face cut into the slope, and dressed blocks waiting below it.
          const P = frame(cx, cz, 0.1);
          box(P, -0.42, 0.42, -0.2, 0.3, -0.34, -0.2, STONE); box(P, -0.36, 0.3, -0.2, 0.17, -0.2, -0.06, GREY); box(P, -0.26, 0.2, -0.2, 0.07, -0.06, 0.08, STONE);
          for (const [bx, bz] of [[0.2, 0.26], [0.36, 0.2], [-0.1, 0.3]]) box(P, bx - 0.055, bx + 0.055, -0.2, 0.06, bz - 0.04, bz + 0.04, WHITE);
        } else if (w.kind === 'mere') {
          // A boundary stone: knee high, set at the edge of the cell where two holdings meet.
          const [ox, oz] = [[0, 0], [-0.44, 0], [0.44, 0], [0, -0.44], [0, 0.44]][w.side || 0];
          box(frame(cx + ox, cz + oz, 0.2), -0.03, 0.03, -0.1, 0.1, -0.025, 0.025, GREY);
        } else if (w.kind === 'stone') {
          box(frame(cx, cz, 0.5), -0.055, 0.055, -0.1, 0.34, -0.04, 0.04, GREY);
        }
      });
    }

    const places = snap.places.map((p) => {
      const [wx, wz] = toWorld(p.x + 0.5, p.y + 0.5);
      return { ...p, at: [wx, groundAt(p.x + 0.5, p.y + 0.5) + (W - wx) * FALL, wz] };
    });
    // Where each house stands in the picture, for pointing at it.
    const houses = snap.houses.map((h) => { const [wx, wz] = toWorld(h.x + 0.5, h.y + 0.5); return { ...h, at: [wx, groundAt(h.x + 0.5, h.y + 0.5) + (W - wx) * FALL + 0.3, wz] }; });

    return { fine, cover: coverData, nat: natData, nat2: nat2Data, overlay, props: new Float32Array(verts), parts: parts.filter((p) => p.count), chimneys, places, houses };
  }

  return { build };
}
