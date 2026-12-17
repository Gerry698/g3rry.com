// Layer 1, the land: climate and weather, the river's wandering, floods and landslides.
import { stream } from './rng.js';
import { COVER, idx, inside, neighbours4, slopeAt } from './world.js';
import { note, allRecent } from './ledger.js';
import { bankBefore, bankAfter } from './bank.js';

// Month 0 is early spring; month 11 is late winter.
const BASE_TEMP = [3, 8, 12, 16, 18, 17, 13, 8, 3, -1, -3, -1];
const BASE_RAIN = [60, 65, 80, 90, 85, 80, 70, 75, 70, 65, 60, 55];

export function stepClimate(world) {
  const rng = stream(world, 'climate', world.year);
  const c = world.climate || (world.climate = { t: 0, p: 0, a: 0.4, b: 0, cold: 0, snow: 0, winter: 0 });
  // A slow swing of about seventy years: a point turning on a circle (constants are cos and sin of 2π/70).
  const cos = 0.9959743, sin = 0.0896393;
  const a = c.a * cos - c.b * sin, b = c.a * sin + c.b * cos;
  c.a = a; c.b = b;
  let coldEvent = null;
  if (c.cold > 0) c.cold--;
  else if (rng.chance(1 / 90)) {
    c.cold = 2 + rng.int(2);
    coldEvent = note(world, 'cold-years', { years: c.cold + 1 });
  }
  c.t = 0.55 * c.t + rng.gauss() * 0.45;
  c.p = 0.3 * c.p + rng.gauss() * 0.8;
  const T = c.t + c.a + (c.cold > 0 || coldEvent ? -1.4 : 0);
  const P = c.p + c.b * 0.6;

  const temp = [], rain = [], tempAnomaly = [], rainRatio = [];
  for (let m = 0; m < 12; m++) {
    tempAnomaly.push(T + rng.gauss() * (m === 0 ? 1.3 : 1.0));
    rainRatio.push(Math.max(0.1, 1 + 0.2 * P + rng.gauss() * 0.3));
  }
  // Real links for weather-lore to find: a cold start to spring tends to bring a late frost,
  // a dry spring a dry summer, an early snow a hard winter.
  tempAnomaly[2] = T + 0.55 * (tempAnomaly[0] - T) + rng.gauss();
  const summer = Math.max(0.1, 1 + 0.2 * P + 0.5 * (rainRatio[1] - 1 - 0.2 * P) + rng.gauss() * 0.25);
  rainRatio[4] = summer * (0.9 + rng.float() * 0.2);
  rainRatio[5] = summer * (0.9 + rng.float() * 0.2);
  const winterAnomaly = T + 0.5 * (tempAnomaly[7] - T) + rng.gauss() * 0.9;
  for (let m = 9; m < 12; m++) tempAnomaly[m] = winterAnomaly + rng.gauss() * 0.5;
  for (let m = 0; m < 12; m++) { temp.push(BASE_TEMP[m] + tempAnomaly[m]); rain.push(BASE_RAIN[m] * rainRatio[m]); }

  const signals = {
    coldMarch: tempAnomaly[0] < -1.3,
    drySpring: rainRatio[1] < 0.7,
    earlySnow: tempAnomaly[7] < -1.3,
    berries: rng.chance(0.18),     // two signs that mean nothing
    geese: rng.chance(0.18),
  };
  const growing = (tempAnomaly[1] + tempAnomaly[2] + tempAnomaly[3] + tempAnomaly[4]) / 4;

  // The year's highest water: last winter's snow, and the heaviest storm.
  const snowTerm = 5 * Math.max(-1.2, Math.min(3, c.snow)) * (tempAnomaly[1] > 0 ? 1.2 : 0.8);
  const u = Math.max(0.004, rng.float());
  const stormTerm = Math.min(62, 6 * (1 / Math.sqrt(u) - 1) * (1 + 0.15 * P));
  const stageNatural = Math.max(4, 9 + snowTerm + stormTerm);
  const floodMonth = snowTerm > stormTerm ? 1 : 2 + rng.int(6);

  world.weather = {
    T, P, temp, rain, signals, growing,
    // The same sky falls differently on a high valley and a low one, a wet one and a dry one.
    lateFrost: tempAnomaly[2] < -1.6 + (world.make.high - 0.3) * 0.6,
    drought: summer < 0.62 - (world.make.wet - 0.3) * 0.1,
    // How far the summer fell short, in hundredths: how low the river stands by August.
    dry: Math.max(0, Math.floor((0.62 - (world.make.wet - 0.3) * 0.1 - summer) * 100)),
    wetHarvest: rainRatio[6] > 1.45 - (world.make.wet - 0.3) * 0.22,
    harshWinter: winterAnomaly < -1.5 + (world.make.high - 0.3) * 0.6,
    stageNatural, stage: stageNatural, floodMonth, flood: null, coldEvent,
    events: {},
  };
  // A decree from outside the valley overrides the dice for this year (see sim.js).
  const forced = world.forced || {};
  const by = (key) => (forced[key] !== undefined ? forced.events[key] : null);
  {
    const fw = world.weather;
    if (forced.frost !== undefined) fw.lateFrost = forced.frost;
    if (forced.drought !== undefined) { fw.drought = forced.drought; fw.dry = forced.drought ? Math.max(fw.dry, 8) : 0; }
    if (forced.wet !== undefined) fw.wetHarvest = forced.wet;
    if (forced.winter !== undefined) fw.harshWinter = forced.winter;
    if (forced.growing !== undefined) fw.growing = forced.growing;
    if (forced.calm) { fw.stageNatural = Math.min(fw.stageNatural, 14); fw.stage = fw.stageNatural; }
    if (forced.stage !== undefined) { fw.stageNatural = forced.stage; fw.stage = forced.stage; if (forced.month !== undefined) fw.floodMonth = forced.month; }
  }
  // Snow lying for next spring.
  c.snow = ((rainRatio[9] + rainRatio[10] + rainRatio[11]) / 3 - 1) * 3 - winterAnomaly * 0.5;

  const w = world.weather;
  if (w.lateFrost) w.events.lateFrost = note(world, 'late-frost', {}, [coldEvent, by('frost')]);
  if (w.drought) w.events.drought = note(world, 'drought', { dry: w.dry }, [by('drought')]);
  if (w.wetHarvest) w.events.wetHarvest = note(world, 'wet-harvest', {}, [by('wet')]);
  if (w.harshWinter) w.events.harshWinter = note(world, 'harsh-winter', {}, [coldEvent, by('winter')]);
}

// ---------------------------------------------------------------------------------------------
// River

const RATE = 0.45;

function erodibility(world, x, y) {
  const cx = Math.floor(x), cy = Math.floor(y);
  if (!inside(world, cx, cy)) return 0;
  const i = idx(world, cx, cy);
  const rel = world.rel[i];
  let e = rel < 17 ? 1 : rel < 27 ? 0.55 : rel < 46 ? 0.16 : 0.02;
  if (world.cover[i] === COVER.WOOD) e *= 0.7;
  return e;
}

function resample(points, spacing) {
  const out = [points[0]];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    let at = spacing - carry;
    while (at <= length) {
      out.push({ x: a.x + dx * (at / length), y: a.y + dy * (at / length) });
      at += spacing;
    }
    carry = length - (at - spacing);
  }
  const last = points[points.length - 1], tail = out[out.length - 1];
  if ((last.x - tail.x) * (last.x - tail.x) + (last.y - tail.y) * (last.y - tail.y) > 0.01) out.push(last);
  else out[out.length - 1] = last;
  return out;
}

// High water leaves a bar of gravel somewhere along the channel and the stream is pushed aside round it.
// That is where new bends begin; without it the old ones travel down the valley and nothing follows them.
function shoals(world, rng, line, stage) {
  const count = stage >= 40 ? 2 : stage >= 24 ? 1 : 0;      // only water high enough to be called a flood
  if (!count) return line;
  const pts = line.map((p) => ({ x: p.x, y: p.y })), n = pts.length, size = 1.3, wide = 8;
  for (let k = 0; k < count; k++) {
    const at = 12 + rng.int(Math.max(1, n - 24)), side = rng.chance(0.5) ? 1 : -1, reach = size * (0.6 + 0.8 * rng.float());
    for (let i = Math.max(4, at - 3 * wide); i <= Math.min(n - 5, at + 3 * wide); i++) {
      const tx = line[i + 1].x - line[i - 1].x, ty = line[i + 1].y - line[i - 1].y, tl = Math.sqrt(tx * tx + ty * ty) || 1;
      const nx = -ty / tl, ny = tx / tl, d = (i - at) / wide;
      const fall = 1 / (1 + d * d * d * d);
      const e = erodibility(world, line[i].x + nx * side, line[i].y + ny * side);
      pts[i].x += nx * side * reach * fall * e; pts[i].y += ny * side * reach * fall * e;
    }
  }
  return resample(pts, 0.5);
}

export function migrateRiver(world) {
  const rng = stream(world, 'river', world.year);
  const stage = world.weather.stage;
  const vigour = 0.5 + Math.min(2.2, stage / 22);
  let line = world.river;
  line = shoals(world, rng, line, stage);
  // Several small steps a year keep the line stable; curvature is read over a span of three nodes.
  const STEPS = 6, SPAN = 3, keep = 0.8;
  for (let step = 0; step < STEPS; step++) {
    const pts = line, n = pts.length;
    const curvature = new Float64Array(n);
    for (let i = SPAN; i < n - SPAN; i++) {
      const ax = pts[i].x - pts[i - SPAN].x, ay = pts[i].y - pts[i - SPAN].y;
      const bx = pts[i + SPAN].x - pts[i].x, by = pts[i + SPAN].y - pts[i].y;
      const la = Math.sqrt(ax * ax + ay * ay), lb = Math.sqrt(bx * bx + by * by);
      if (la < 1e-6 || lb < 1e-6) continue;
      curvature[i] = (ax * by - ay * bx) / (la * lb * 0.5 * (la + lb));
    }
    // The bank a bend eats is set less by the bend itself than by the bends just upstream of it.
    const moved = new Array(n);
    let upstream = 0;
    for (let i = 0; i < n; i++) {
      upstream = upstream * keep + curvature[i] * (1 - keep);
      if (i < 4 || i > n - 5) { moved[i] = { x: pts[i].x, y: pts[i].y }; continue; }
      const tx = pts[i + 1].x - pts[i - 1].x, ty = pts[i + 1].y - pts[i - 1].y;
      const tl = Math.sqrt(tx * tx + ty * ty) || 1;
      const nx = -ty / tl, ny = tx / tl;
      let shift = (RATE * vigour * (2.5 * upstream - curvature[i]) + (rng.float() - 0.5) * 0.02) / STEPS;
      shift = Math.max(-0.06, Math.min(0.06, shift));
      const side = shift > 0 ? -1 : 1;
      const e = erodibility(world, pts[i].x + nx * side, pts[i].y + ny * side);
      moved[i] = { x: pts[i].x - nx * shift * e, y: pts[i].y - ny * shift * e };
    }
    const smooth = moved.map((p, i) => (i < 4 || i > n - 5) ? p : {
      x: p.x * 0.8 + (moved[i - 1].x + moved[i + 1].x) * 0.1,
      y: p.y * 0.8 + (moved[i - 1].y + moved[i + 1].y) * 0.1,
    });
    line = resample(smooth, 0.5);
  }

  // A bend that has nearly closed on itself is cut through; the loop is left as a lake.
  // In a great flood the water goes straight across a neck it would otherwise take years to wear through.
  const cutoffs = [];
  const high = world.weather ? world.weather.stage : 0;
  const reach = high >= 46 ? 12 : high >= 38 ? 6.5 : 1.2;
  const span = reach > 2 ? 30 : 14;
  for (let i = 4; i < line.length - span - 2; i++) {
    for (let j = line.length - 5; j > i + span; j--) {
      const dx = line[i].x - line[j].x, dy = line[i].y - line[j].y;
      if (dx * dx + dy * dy < reach) {
        const loop = line.slice(i + 1, j);
        cutoffs.push(loop);
        line = [...line.slice(0, i + 1), ...line.slice(j)];
        break;
      }
    }
  }
  world.river = line;
  const changes = rasterRiver(world);
  for (const loop of cutoffs) {
    const cells = [];
    for (const p of loop) {
      const cx = Math.floor(p.x), cy = Math.floor(p.y);
      if (!inside(world, cx, cy)) continue;
      const i = idx(world, cx, cy);
      if (world.riverCells.has(i) || cells.includes(i)) continue;
      cells.push(i);
    }
    if (cells.length < 3) continue;
    for (const i of cells) { world.cover[i] = COVER.OXBOW; world.age[i] = 0; world.rel[i] = 1; }
    const oxbow = { id: world.oxbows.length, cells, year: world.year, silt: 0, place: -1 };
    world.oxbows.push(oxbow);
    if (world.before) continue;                       // nobody was there to see it
    const event = note(world, 'cutoff', { oxbow: oxbow.id, cell: cells[cells.length >> 1], cells: cells.length }, [world.weather.flood]);
    changes.cutoffs.push({ oxbow, event });
  }
  return changes;
}

// Silt. Water standing on low ground leaves a skin of mud, more where it stands deeper, so ground the river has cut
// down is built back up over some generations. It is never built higher than the floor was before the river came
// through, nor higher than ordinary floods reach: a terrace the river has eaten comes back as flood plain.
const PLAIN = 16;
function settle(world, rng, depthAt) {
  for (let i = 0; i < world.size; i++) {
    if (!world.floor[i]) continue;
    const c = world.cover[i];
    if (c === COVER.RIVER || c === COVER.OXBOW) continue;
    const top = world.ground[i] < PLAIN ? world.ground[i] : PLAIN;
    if (world.rel[i] >= top) continue;
    const depth = depthAt(i);
    if (depth <= 0) continue;
    if (rng.chance(depth >= 9 ? 0.3 : depth * 0.035)) world.rel[i]++;
  }
}

// The river is far older than the village. Before anyone comes it is left to wander for some centuries, so that
// the settlers find worn bends, a belt of low ground and old channels grown over, not a line drawn yesterday.
export function riverBefore(world, years) {
  world.before = true;
  world.ground = Int16Array.from(world.rel);        // the floor as it lay before the river began to work it
  const left = new Int16Array(world.size).fill(-1);
  for (let k = 0; k < years; k++) {
    world.year = k - years;
    const rng = stream(world, 'before', k);
    const u = Math.max(0.004, rng.float());
    const natural = Math.max(4, 9 + Math.min(62, 6 * (1 / Math.sqrt(u) - 1)));
    world.weather = { stage: natural <= 45 ? natural : 45 + (natural - 45) * 0.35, flood: null };
    const changes = migrateRiver(world);
    for (const i of changes.gained) left[i] = k;
    stepOxbows(world);
    const stage = Math.round(world.weather.stage);
    settle(world, rng, (i) => stage - world.rel[i]);
  }
  // What the river left behind has grown over according to how long ago it left.
  for (let i = 0; i < world.size; i++) {
    const c = world.cover[i];
    if (c === COVER.RIVER || c === COVER.OXBOW) continue;
    let age = left[i] >= 0 ? years - left[i] : -1;
    if (age < 0 && (c === COVER.MARSH || c === COVER.MEADOW) && world.rel[i] <= 6 && world.age[i] === 0) age = 60;   // an old channel, silted
    if (age < 0) continue;
    if (c === COVER.MARSH && age < 90) continue;
    if (age >= 45) { world.cover[i] = COVER.WOOD; world.age[i] = Math.min(120, age); world.timber[i] = Math.min(90, age); }
    else if (age >= 14) { world.cover[i] = COVER.SCRUB; world.age[i] = age; world.timber[i] = Math.min(30, age); }
    else if (age >= 4) { world.cover[i] = COVER.MEADOW; world.age[i] = age; }
  }
  world.year = 0; world.before = false; world.weather = null;
}

// Mark the cells the river now runs through. Returns what was gained and lost.
export function rasterRiver(world) {
  const next = new Set();
  for (const p of world.river) {
    const cx = Math.floor(p.x), cy = Math.floor(p.y);
    if (inside(world, cx, cy)) next.add(idx(world, cx, cy));
  }
  const lost = [], gained = [];
  for (const i of next) {
    if (world.riverCells.has(i)) continue;
    lost.push({ cell: i, cover: world.cover[i], parcel: world.parcel[i] });
    world.cover[i] = COVER.RIVER; world.rel[i] = 0; world.age[i] = 0; world.timber[i] = 0;
    world.floor[i] = 1; world.foot[i] = 0; world.path[i] = 0;
  }
  for (const i of world.riverCells) {
    if (next.has(i)) continue;
    if (world.cover[i] !== COVER.RIVER) continue;      // already claimed by a cutoff
    world.cover[i] = COVER.BARE; world.rel[i] = 4; world.age[i] = 0; world.fert[i] = 88;
    gained.push(i);
  }
  world.riverCells = next;
  return { lost, gained, cutoffs: [] };
}

export function stepOxbows(world) {
  for (const oxbow of world.oxbows) {
    if (oxbow.silt >= 100) continue;
    oxbow.silt += 1 + (world.weather.stage > 20 ? 2 : 0);
    const kind = oxbow.silt >= 70 ? COVER.MEADOW : oxbow.silt >= 35 ? COVER.MARSH : COVER.OXBOW;
    for (const i of oxbow.cells) {
      if (world.cover[i] === COVER.RIVER) continue;
      if (world.cover[i] === COVER.OXBOW || world.cover[i] === COVER.MARSH) {
        if (world.cover[i] !== kind) { world.cover[i] = kind; world.age[i] = 0; world.rel[i] = kind === COVER.MEADOW ? 6 : 3; }
      }
    }
    if (oxbow.silt >= 70 && !oxbow.done) {
      oxbow.done = true; oxbow.silt = 100;
      if (!world.before) note(world, 'oxbow-silted', { oxbow: oxbow.id, place: oxbow.place }, []);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Flood

// How bare the valley sides are: cleared slopes shed water faster.
export function bareSlopes(world) {
  let side = 0, bare = 0;
  for (let i = 0; i < world.size; i++) {
    if (world.floor[i] || world.rel[i] > world.moorLine) continue;
    side++;
    const c = world.cover[i];
    if (c !== COVER.WOOD && c !== COVER.SCRUB) bare++;
  }
  return side ? bare / side : 0;
}

export function stepFlood(world) {
  const w = world.weather;
  const bare = bareSlopes(world);
  w.bare = bare;
  // Bare slopes shed the rain faster; the valley floor can only hold so much before it spills down the valley.
  const raised = w.stageNatural + Math.max(0, w.stageNatural - 9) * 0.8 * bare;
  w.stage = raised <= 45 ? raised : 45 + (raised - 45) * 0.35;
  world.flooded.fill(0);
  const stage = Math.round(w.stage);
  // A river held in by a long bank cannot spread, and stands that much higher against everything else.
  const held = world.bank && world.bank.alive && !world.bank.gap && world.bank.cells.length >= 16 && stage >= 20;
  const level = stage + (held ? 2 : 0);
  const bank = bankBefore(world, level), wall = bank ? world.bankH : null;
  // Water spreads from the river through every connected cell lower than the stage, and over no bank higher than it.
  const queue = [...world.riverCells];
  const seen = new Uint8Array(world.size);
  for (const i of queue) seen[i] = 1;
  const out = [0, 0, 0, 0];
  let count = 0;
  while (queue.length) {
    const i = queue.pop();
    const depth = level - world.rel[i];
    world.flooded[i] = Math.min(250, depth);
    count++;
    const n = neighbours4(world, i, out);
    for (let k = 0; k < n; k++) {
      const j = out[k];
      if (!seen[j] && world.rel[j] + (wall ? wall[j] : 0) < level) { seen[j] = 1; queue.push(j); }
    }
  }
  w.floodedCells = count;
  if (stage >= 24) {
    const causes = [];
    if (world.forced && world.forced.stage !== undefined) causes.push(world.forced.events.stage);
    // If the bare slopes are what lifted this water over the mark, the clearings are a cause.
    if (w.stage - w.stageNatural >= 4) {
      const clearings = allRecent(world, ['clearing'], 60).filter((e) => e.slope && e.cells >= 3).sort((a, b) => b.cells - a.cells || b.id - a.id);
      causes.push(...clearings.slice(0, 3));
    }
    w.flood = note(world, 'flood', { stage, natural: Math.round(w.stageNatural), month: w.floodMonth, cells: count, great: stage >= 40, highest: !world.events.some((e) => e.type === 'flood' && e.y > world.year - 45 && e.stage >= stage) && world.year >= 25 }, causes);
  }
  if (bank) bankAfter(world, level);
  settle(world, stream(world, 'silt', world.year), (i) => world.flooded[i]);
  // What the water leaves also feeds the ground.
  for (let i = 0; i < world.size; i++) {
    const depth = world.flooded[i];
    if (depth > 2 && world.floor[i] && world.cover[i] !== COVER.RIVER) {
      world.fert[i] = Math.min(100, world.fert[i] + Math.min(10, depth >> 1));
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Landslides

// A slope is weakest in the years after it is cleared, while the old roots rot. Ground that has been worked for a
// generation holds better, and a scar that has already come down has nothing left to shed.
function looseness(world, i) {
  if (world.cover[i] === COVER.BARE) return 0;
  const e = world.clearedBy && world.clearedBy[i] >= 0 ? world.events[world.clearedBy[i]] : null;
  const p = world.parcel[i], hh = p >= 0 ? world.parcels[p].hh : -1;
  const walled = hh >= 0 && world.households[hh].tech.terraces ? 0.25 : 1;      // walls across the slope hold it
  return (e && world.year - e.y <= 25 ? 1 : 0.25) * walled;
}

export function stepLandslides(world) {
  const w = world.weather;
  const wet = (w.P > 0.8 ? 1 : 0) + (w.wetHarvest ? 1 : 0) + (w.stage > 30 ? 1 : 0);
  if (!wet) return [];
  const rng = stream(world, 'slide', world.year);
  const slides = [];
  const candidates = [];
  for (let i = 0; i < world.size; i++) {
    if (world.floor[i] || world.rel[i] > world.moorLine) continue;
    const c = world.cover[i];
    const cleared = c === COVER.ARABLE || c === COVER.FALLOW || c === COVER.MEADOW || c === COVER.BARE;
    if (!cleared) continue;
    if (slopeAt(world, i) < 85) continue;
    candidates.push(i);
  }
  for (const i of candidates) {
    if (slides.length >= 2) break;
    if (!rng.chance(0.012 * wet * looseness(world, i))) continue;
    const cells = [i];
    let at = i;
    const out = [0, 0, 0, 0];
    for (let step = 0; step < 7; step++) {
      const n = neighbours4(world, at, out);
      let low = at;
      for (let k = 0; k < n; k++) if (world.rel[out[k]] < world.rel[low]) low = out[k];
      if (low === at || world.cover[low] === COVER.RIVER) break;
      cells.push(low); at = low;
      if (world.floor[low] && step > 2) break;
    }
    const clearing = world.clearedBy ? world.clearedBy[i] : -1;
    const event = note(world, 'landslide', { cell: i, cells: cells.length }, [clearing >= 0 ? clearing : null, w.flood, w.events.wetHarvest]);
    slides.push({ cells, event });
  }
  return slides;
}
