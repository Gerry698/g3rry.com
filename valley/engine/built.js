// Layer 5, what people build: houses and where they dare to put them, the paths their feet make,
// the ford, the bridge, the mill, the shrine, and what flood, fire and the river do to all of it.
import { stream } from './rng.js';
import { COVER, activeHouseholds, slopeAt } from './world.js';
import { note, recent, allRecent } from './ledger.js';
import { person, membersOf, present, kill, landOf, mouths, giveByname, ageOf, seatTemper } from './people.js';
import { fell } from './cover.js';
import { work } from './economy.js';

// ---------------------------------------------------------------------------------------------
// Getting about

function stepCost(world, i, fordCell, bridgeCell) {
  const c = world.cover[i];
  if (c === COVER.RIVER) return i === bridgeCell ? 1.2 : i === fordCell ? 9 : 60;
  let cost = c === COVER.WOOD ? 2.2 : c === COVER.SCRUB ? 2 : c === COVER.MARSH || c === COVER.OXBOW ? 4.5 : c === COVER.MOOR ? 1.6 : c === COVER.ARABLE ? 1.4 : 1.1;
  if (world.path[i]) cost = Math.min(cost, 1) * 0.55;
  return cost;
}

// One heap for every search (a search never runs inside another): a cell is pushed at most once for each of its
// four neighbours, so four slots a cell is room enough.
class Heap {
  constructor(room) { this.keys = new Float64Array(room); this.vals = new Int32Array(room); this.size = 0; }
  push(key, val) {
    const k = this.keys, v = this.vals;
    let i = this.size++;
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.keys, v = this.vals;
    const top = v[0], n = --this.size, lastK = k[n], lastV = v[n];
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lastK) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lastK; v[i] = lastV;
    }
    return top;
  }
}
let scratch = null;

// The cheapest way from one cell to every other. With `targets` the search stops once all of them are settled:
// what it says about those cells is the same as a full search would say, and the rest of the map is left unknown.
export function stepCosts(world) {
  const ford = work(world, 'ford'), bridge = work(world, 'bridge');
  const fordCell = ford ? ford.cell : -1, bridgeCell = bridge ? bridge.cell : -1;
  const cost = new Float64Array(world.size);
  for (let i = 0; i < world.size; i++) cost[i] = stepCost(world, i, fordCell, bridgeCell);
  return cost;
}
// `cost` is what stepCosts gives; a caller making many searches in one year hands the same one to each.
export function travel(world, source, targets = null, cost = stepCosts(world)) {
  const { width, size, rel } = world;
  const dist = new Float32Array(size).fill(1e9);
  const prev = new Int32Array(size).fill(-1);
  if (!scratch || scratch.size !== size) scratch = { size, heap: new Heap(size * 4 + 4), done: new Uint8Array(size), wanted: new Uint8Array(size) };
  const { heap, done } = scratch;
  heap.size = 0; done.fill(0);
  let left = 0, wanted = null;
  if (targets) {
    wanted = scratch.wanted; wanted.fill(0);
    for (const t of targets) if (t >= 0 && !wanted[t]) { wanted[t] = 1; left++; }
    if (!left) return { dist, prev };
  }
  dist[source] = 0; heap.push(0, source);
  while (heap.size) {
    const i = heap.pop();
    if (done[i]) continue;
    done[i] = 1;
    if (wanted && wanted[i] && --left === 0) break;
    const x = i % width, d = dist[i], here = rel[i];
    // West, east, up the map, down the map: the order decides between ways of equal cost, so it stays as it is.
    for (let k = 0; k < 4; k++) {
      let j;
      if (k === 0) { if (x === 0) continue; j = i - 1; }
      else if (k === 1) { if (x === width - 1) continue; j = i + 1; }
      else if (k === 2) { if (i < width) continue; j = i - width; }
      else { j = i + width; if (j >= size) continue; }
      if (done[j]) continue;
      const nd = d + cost[j] + Math.abs(rel[j] - here) * 0.04;
      if (nd < dist[j]) { dist[j] = nd; prev[j] = i; heap.push(nd, j); }
    }
  }
  return { dist, prev };
}

// The village is where the houses stand thickest, not the middle of every roof in the valley: once hamlets hold
// half the houses the middle of them all is an empty field. It stays where it is until another knot of houses
// has plainly outgrown it.
export function villageCentre(world) {
  const { width } = world;
  const standing = world.houses.filter((house) => house.state === 'standing');
  if (!standing.length) return world.centre;
  const apart = (a, b) => Math.max(Math.abs(a % width - b % width), Math.abs(((a / width) | 0) - ((b / width) | 0)));
  const round = (cell) => standing.filter((house) => apart(house.cell, cell) <= 6);
  let best = null, bestN = 0, home = null, homeN = 0;
  for (const house of standing) {
    const n = round(house.cell).length;
    if (n > bestN) { bestN = n; best = house; }
    if (n > homeN && apart(house.cell, world.centre) <= 6) { homeN = n; home = house; }
  }
  // Like is measured against like: the thickest knot anywhere against the thickest part of the village as it is.
  const settled = home && (bestN < homeN * 1.4 + 1 || world.year - (world.centreSince || 0) < 40);
  if (!settled && home) world.centreSince = world.year;
  const knot = round(settled ? home.cell : best.cell);
  let sx = 0, sy = 0;
  for (const house of knot) { sx += house.cell % width; sy += (house.cell / width) | 0; }
  return Math.round(sy / knot.length) * width + Math.round(sx / knot.length);
}

export function computeReach(world) {
  const before = world.centre;
  world.centre = villageCentre(world);
  // The village itself has gone elsewhere: told once, when it has moved a good way.
  if (world.year > 0 && before >= 0) {
    const far = Math.max(Math.abs(before % world.width - world.centre % world.width), Math.abs(((before / world.width) | 0) - ((world.centre / world.width) | 0)));
    if (far >= 10) note(world, 'centre-moved', { from: before, to: world.centre, far }, [recent(world, 'hamlet-founded', 200), recent(world, 'house-lost', 5), recent(world, 'village-fire', 5)]);
  }
  world.reach = travel(world, world.centre).dist;
  world.occupied = new Set();
  for (const house of world.houses) if (house.state === 'standing') world.occupied.add(house.cell);
  for (const w of world.works) if (w.alive && w.kind !== 'ford' && w.kind !== 'bridge' && w.kind !== 'mere') world.occupied.add(w.cell);
}

// Feet make the paths. Each household's year of errands is walked once and left on the ground.
export function stepPaths(world) {
  for (let i = 0; i < world.size; i++) world.foot[i] *= 0.82;
  const mill = work(world, 'mill'), shrine = work(world, 'shrine');
  // Where everybody goes, the ways are worked out once from the place itself: all who go there then share the
  // last stretch, as people do. (A way costs the same walked from either end, but for its two end cells.)
  const wood = world.woodOrder && world.woodOrder.length ? world.woodOrder[Math.min(world.woodCursor, world.woodOrder.length - 1)] : -1;
  const cost = stepCosts(world);
  const shared = [[world.centre, 30, 0], [mill ? mill.cell : -1, 22, 0], [shrine ? shrine.cell : -1, 16, 0], [world.exit, 8, 1], [wood, 14, 0]]
    .filter(([to]) => to >= 0).map(([to, weight, perHead]) => ({ weight, perHead, prev: travel(world, to, null, cost).prev }));
  // A household's way to its own fields is its own errand: a search from the door, no further than the furthest
  // field. People keep to the way they know: it is thought out afresh every fourth year (not all houses in the
  // same year), and at once when the house, the fields, the ford or the bridge are no longer where they were.
  if (!world.fieldWays) world.fieldWays = new Map();
  const ford = work(world, 'ford'), bridge = work(world, 'bridge');
  const crossing = `${ford ? ford.cell : -1}/${bridge ? bridge.cell : -1}`;
  const live = new Set();
  for (const h of activeHouseholds(world)) {
    if (h.house < 0) continue;
    live.add(h.id);
    const from = world.houses[h.house].cell;
    let known = world.fieldWays.get(h.id);
    if (!known || known.from !== from || (world.year + h.id) % 4 === 0) { known = { from, routes: new Map() }; world.fieldWays.set(h.id, known); }
    // The way to a field is kept while the spot in it they walk to is still theirs; a new field, or one whose
    // middle the river took, is found a way of its own, and so is any way over the river when the crossing moves.
    const fresh = [];
    for (const id of h.parcels) {
      const parcel = world.parcels[id];
      if (!parcel.cells.length) continue;
      const route = known.routes.get(id);
      if (!route || world.parcel[route.to] !== id || (route.wet && route.crossing !== crossing)) fresh.push([id, parcel.cells[parcel.cells.length >> 1]]);
    }
    if (fresh.length) {
      const { prev, dist } = travel(world, from, fresh.map(([, to]) => to), cost);
      for (const [id, to] of fresh) {
        const cells = [];
        let wet = false;
        if (dist[to] <= 1e8) for (let at = to, guard = 0; at !== from && at >= 0 && guard < 4000; at = prev[at], guard++) { cells.push(at); if (world.cover[at] === COVER.RIVER) wet = true; }
        known.routes.set(id, { to, cells, wet, crossing });
      }
    }
    for (const id of h.parcels) {
      const parcel = world.parcels[id], route = known.routes.get(id);
      if (!parcel.cells.length || !route) continue;
      const weight = 4 + parcel.cells.length * 0.9, cells = route.cells;
      for (let c = 0; c < cells.length; c++) world.foot[cells[c]] += weight;
    }
    if (known.routes.size > h.parcels.length) for (const id of known.routes.keys()) if (!h.parcels.includes(id)) known.routes.delete(id);
    for (const way of shared) {
      const weight = way.weight + way.perHead * h.members.length;      // the way out of the valley is walked by everyone in the house
      // From the door to the place: every cell trodden but the doorstep itself.
      for (let at = way.prev[from], guard = 0; at >= 0 && guard < 4000; at = way.prev[at], guard++) world.foot[at] += weight;
    }
  }
  for (const id of world.fieldWays.keys()) if (!live.has(id)) world.fieldWays.delete(id);
  let paths = 0;
  for (let i = 0; i < world.size; i++) {
    const on = world.foot[i] >= 55 && world.cover[i] !== COVER.RIVER ? 1 : 0;
    world.path[i] = on; paths += on;
  }
  world.yearStats.paths = paths;
}

// ---------------------------------------------------------------------------------------------
// Houses

// The lowest ground a household will build on: what the stone says while it is heeded, else what is remembered.
export function floodLine(world) {
  const stone = world.customs.find((c) => c.kind === 'flood-stone' && c.alive && c.strength >= 40);
  if (stone) return stone.stage + 2;
  return Math.max(14, world.floodMemory * 0.85);
}

export function placeHouse(world, h, near, rng) {
  const { width, height } = world;
  const nx = near % width, ny = (near / width) | 0;
  const line = floodLine(world);
  // Ground behind a bank that has held for a generation stops being thought of as the river's.
  const bank = world.bank && world.bank.alive && !world.bank.gap && world.year - world.bank.built >= 20 && world.year - world.bank.lastBreach >= 20 ? world.bank : null;
  const dry = bank ? world.bankIn : null;
  // Nobody builds on top of an empty house that is still standing there.
  const ruins = new Set();
  for (const o of world.houses) if (o.state === 'ruin') ruins.add(o.cell);
  const pick = (minRel, radius) => {
    let best = -1, bestScore = -1e9;
    for (let y = Math.max(0, ny - radius); y <= Math.min(height - 1, ny + radius); y++) {
      for (let x = Math.max(0, nx - radius); x <= Math.min(width - 1, nx + radius); x++) {
        const i = y * width + x;
        const c = world.cover[i];
        if (c === COVER.RIVER || c === COVER.OXBOW || c === COVER.MARSH || world.occupied.has(i) || ruins.has(i)) continue;
        if ((world.rel[i] < minRel && !(dry && dry[i] && !world.bankH[i] && world.rel[i] >= 10)) || slopeAt(world, i) > 45) continue;
        const owner = world.parcel[i] >= 0 ? world.parcels[world.parcel[i]].hh : -1;
        let score = -(Math.abs(x - nx) + Math.abs(y - ny)) * 3 - (owner >= 0 && owner !== h.id ? 14 : 0) - Math.max(0, world.rel[i] - 75) * 0.25;
        if (world.path[i]) score += 4;
        score += rng.float() * 6;
        if (score > bestScore) { bestScore = score; best = i; }
      }
    }
    return best;
  };
  let cell = pick(line, 8);
  if (cell < 0) cell = pick(line, 16);
  if (cell < 0) cell = pick(12, 16);
  if (cell < 0) return null;
  const house = { id: world.houses.length, cell, built: world.year, state: 'standing', hh: h.id, stone: !!h.tech.stone, rel: world.rel[cell], place: -1, below: null };
  world.houses.push(house);
  world.occupied.add(cell);
  h.house = house.id;
  if (world.parcel[cell] >= 0) {
    const parcel = world.parcels[world.parcel[cell]];
    parcel.cells = parcel.cells.filter((c) => c !== cell);
    world.parcel[cell] = -1;
  }
  if (world.cover[cell] === COVER.WOOD || world.cover[cell] === COVER.SCRUB || world.cover[cell] === COVER.ARABLE) { world.cover[cell] = COVER.MEADOW; world.age[cell] = 0; }
  // Building below the old flood mark once nobody heeds it.
  const stone = world.customs.find((c) => c.kind === 'flood-stone');
  if (stone && house.rel < stone.stage && !(stone.alive && stone.strength >= 40) && !recent(world, 'built-below-stone', 15)) {
    house.below = note(world, 'built-below-stone', { hh: h.id, who: h.head, stage: stone.stage }, [stone.lapsed, stone.forgotten]);
  } else if (stone && house.rel < stone.stage) house.below = recent(world, 'built-below-stone', 40);
  if (dry && dry[cell] && house.rel < line) {
    // One house, one telling: if it has just been noted as the first below the stone, that stands for both.
    const told = house.below && house.below.y === world.year && house.below.hh === h.id ? house.below : null;
    house.behind = told || recent(world, 'built-behind-bank', 30) || note(world, 'built-behind-bank', { hh: h.id, who: h.head, years: world.year - Math.max(bank.built, bank.lastBreach) }, [bank.event]);
  }
  return house;
}

function loseHouse(world, house, how) {
  house.state = 'lost'; house.lostYear = world.year; house.how = how;
  world.occupied.delete(house.cell);
  const h = world.households[house.hh];
  if (h && h.house === house.id) { h.house = -1; h.lastHouse = house.id; }
}

export function floodDamage(world) {
  const w = world.weather;
  const rng = stream(world, 'flooddamage', world.year);
  const bridge = work(world, 'bridge'), mill = work(world, 'mill');
  world.access = (bridge ? 1 : 0.62) * (world.outside.road ? 1.2 : 1) * (world.ways.rail ? 1.4 : 1) * (world.trades && world.trades.market ? 1.12 : 1);
  if (!bridge && w.stage >= 21) {
    world.access *= 0.7;
    if (!recent(world, 'trade-cut', 8)) world.tradeCut = note(world, 'trade-cut', { stage: Math.round(w.stage) }, [w.flood]);
    // Someone tries the ford in high water.
    if (rng.chance(0.14)) {
      const adults = world.people.filter((p) => present(p) && ageOf(world, p) >= 16 && ageOf(world, p) < 60);
      if (adults.length) { const p = rng.pick(adults); const e = kill(world, p, 'drowned', w.flood); if (e) { e.where = 'ford'; world.fordDeath = e; } }
    }
  }
  if (!w.flood) return;
  const lost = [], below = [];
  let drowned = 0, behind = 0;
  for (const house of world.houses) {
    if (house.state !== 'standing') continue;
    const depth = world.flooded[house.cell];
    if (depth < 5) continue;
    if (!rng.chance(Math.min(0.95, (depth - 3) / 14) * (house.stone ? 0.5 : 1))) continue;
    const h = world.households[house.hh];
    for (const p of membersOf(world, h)) {
      if (present(p) && rng.chance(depth >= 12 ? 0.06 : 0.015)) { kill(world, p, 'drowned', w.flood); drowned++; }
    }
    loseHouse(world, house, 'flood');
    lost.push(house);
    if (house.below) below.push(house.below);
    if (house.behind && w.bankBreach) { below.push(house.behind); behind++; }
  }
  if (lost.length) {
    w.housesLost = note(world, 'house-lost', { n: lost.length, drowned, how: 'flood', who: world.households[lost[0].hh].head, houses: lost.map((x) => x.id), behind }, [w.flood, ...below.slice(0, 2), w.bankBreach]);
  }
  // A deck set on piers above the highest water anyone remembers goes only in the greatest floods, and the piers stay.
  if (bridge && w.stage >= (bridge.high ? 50 : 38) && rng.chance(((w.stage - 30) / 45) * (bridge.stone ? 0.12 : bridge.high ? 0.5 : 1))) {
    bridge.alive = false; bridge.lostYear = world.year;
    w.bridgeLost = note(world, 'bridge-lost', { how: 'flood', work: bridge.id, age: world.year - bridge.built, piers: !!world.piers }, [w.flood]);
  }
  if (mill && w.stage >= 34 && world.flooded[mill.cell] >= 9 && rng.chance(0.35)) {
    mill.alive = false; mill.lostYear = world.year; world.occupied.delete(mill.cell);
    w.millLost = note(world, 'mill-lost', { how: 'flood', work: mill.id }, [w.flood]);
  }
}

export function slideDamage(world, slides) {
  for (const slide of slides) {
    let buried = 0;
    for (const i of slide.cells) {
      if (world.cover[i] === COVER.RIVER) continue;
      world.cover[i] = COVER.BARE; world.age[i] = 0; world.timber[i] = 0; world.fert[i] = 14; world.foot[i] = 0; world.path[i] = 0;
      for (const house of world.houses) if (house.state === 'standing' && house.cell === i) { loseHouse(world, house, 'slide'); buried++; }
    }
    slide.event.buried = buried;
    if (buried) note(world, 'house-lost', { n: buried, how: 'slide', drowned: 0, who: -1 }, [slide.event]);
  }
}

export function fires(world, wildfire) {
  const rng = stream(world, 'villagefire', world.year);
  const standing = world.houses.filter((x) => x.state === 'standing');
  if (!standing.length) return;
  const curfew = world.customs.find((c) => c.kind === 'cold-hearth' && c.alive && c.strength >= 40);
  let start = null;
  const causes = [];
  if (wildfire) {
    const burnt = new Set(wildfire.cells);
    const out = [-1, 1, -world.width, world.width];
    start = standing.find((house) => out.some((d) => burnt.has(house.cell + d))) || null;
    if (start) causes.push(wildfire.event);
  }
  if (!start && rng.chance(0.007 * (world.weather.drought ? 3.5 : 1) * (curfew ? 0.3 : 1))) {
    start = rng.pick(standing);
    if (world.weather.drought) causes.push(world.weather.events.drought);
  }
  if (!start) return;
  const burning = [start];
  const done = new Set([start.id]);
  for (let k = 0; k < burning.length; k++) {
    const a = burning[k];
    const ax = a.cell % world.width, ay = (a.cell / world.width) | 0;
    for (const b of standing) {
      if (done.has(b.id)) continue;
      const bx = b.cell % world.width, by = (b.cell / world.width) | 0;
      if (Math.max(Math.abs(ax - bx), Math.abs(ay - by)) > 2) continue;
      done.add(b.id);
      const hearth = world.households[b.hh] && world.households[b.hh].tech.chimney ? 0.6 : 1;   // sparks go up the flue, not into the thatch
      if (rng.chance((b.stone ? 0.08 : 0.55) * hearth)) burning.push(b);
    }
  }
  let dead = 0;
  for (const house of burning) {
    const h = world.households[house.hh];
    for (const p of membersOf(world, h)) if (present(p) && rng.chance(0.025)) { kill(world, p, 'fire'); dead++; }
    h.grain *= 0.5;
    loseHouse(world, house, 'fire');
  }
  world.villageFire = note(world, 'village-fire', { n: burning.length, of: standing.length, dead, who: world.households[start.hh].head, cell: start.cell }, causes);
}

// ---------------------------------------------------------------------------------------------
// The year's building

function bankSite(world) {
  let best = -1, bestCost = 1e9;
  for (const r of world.riverCells) {
    for (const d of [-1, 1, -world.width, world.width]) {
      const i = r + d;
      if (i < 0 || i >= world.size || world.cover[i] === COVER.RIVER || world.occupied.has(i)) continue;
      // Near the village, and on a bank firm enough to stand on.
      const cost = world.reach[i] - Math.min(40, world.rel[i]) * 0.6;
      if (cost < bestCost) { bestCost = cost; best = i; }
    }
  }
  return best;
}

// A cut to bring water to a cell that stands back from the river: taken off the river on the side the water
// comes from, no farther than `within` cells away. The cells of the cut from its head to the last before the
// cell, or null when the river is not there to be tapped.
function leatTo(world, cell, within) {
  const { width } = world, x = cell % width, y = (cell / width) | 0;
  const up = world.exit % width > width / 2 ? -1 : 1;
  let head = -1, headD = 1e9;
  for (const r of world.riverCells) {
    const dx = ((r % width) - x) * up, dy = Math.abs(((r / width) | 0) - y);
    if (dx < 1 || dx > within || dy > within) continue;
    const d = dx + dy;
    if (d < headD || (d === headD && r < head)) { headD = d; head = r; }
  }
  if (head < 0) return null;
  // A straight line of cells from the head to the cell, leaving out the river and the cell itself.
  const cells = [];
  let cx = head % width, cy = (head / width) | 0;
  const sx = cx < x ? 1 : -1, sy = cy < y ? 1 : -1, ax = Math.abs(x - cx), ay = Math.abs(y - cy);
  let err = ax - ay;
  for (let guard = 0; guard < 64 && !(cx === x && cy === y); guard++) {
    const i = cy * width + cx;
    if (!world.riverCells.has(i)) cells.push(i);
    const e2 = err * 2;
    if (e2 > -ay) { err -= ay; cx += sx; }
    if (e2 < ax) { err += ax; cy += sy; }
  }
  return cells.length ? cells : null;
}

// Ground for a mill that is not the river's to take: a few cells back from the bank, as high as can be had near
// the village, with the river above it close enough to be tapped.
export function leatSite(world, floor = 26) {
  const { width, height } = world;
  const seen = new Set();
  // Dry, firm, not too steep, and above all but the greatest floods; then the nearer the village the better.
  // Not up the hillside either: water will not climb, and a cut only gains height by being long.
  const fit = (i) => {
    const c = world.cover[i];
    return !(c === COVER.RIVER || c === COVER.OXBOW || c === COVER.MARSH || world.occupied.has(i) || world.rel[i] < floor || world.rel[i] > 70 || slopeAt(world, i) > 45);
  };
  const costOf = (i) => world.reach[i] - Math.min(60, world.rel[i]) * 1.5;
  let best = -1, bestCost = 1e9;
  for (const r of world.riverCells) {
    const rx = r % width, ry = (r / width) | 0;
    for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 3) continue;
      const x = rx + dx, y = ry + dy;
      if (x < 1 || y < 1 || x >= width - 1 || y >= height - 1) continue;
      const i = y * width + x;
      if (seen.has(i)) continue;
      seen.add(i);
      if (!fit(i)) continue;
      const cost = costOf(i);
      if (cost < bestCost || (cost === bestCost && i < best)) { bestCost = cost; best = i; }
    }
  }
  // The best ground may sit right on another bend; take the next best a few times before giving up.
  for (let tries = 0; best >= 0 && tries < 14; tries++) {
    const x = best % width, y = (best / width) | 0;
    let onBank = false;
    for (let dy = -2; dy <= 2 && !onBank; dy++) for (let dx = -2; dx <= 2; dx++) if (world.riverCells.has((y + dy) * width + x + dx)) { onBank = true; break; }
    const cells = onBank ? null : leatTo(world, best, 12);
    if (cells && world.rel[best] <= cells.length * 8 + 8) return { cell: best, cells };
    seen.delete(best);
    best = -1; bestCost = 1e9;
    for (const i of seen) {
      if (!fit(i)) continue;
      const cost = costOf(i);
      if (cost < bestCost || (cost === bestCost && i < best)) { bestCost = cost; best = i; }
    }
  }
  return null;
}

export function chooseFord(world) {
  // The crossing that makes the way from the village to the road out shortest.
  const cx = world.centre % world.width, ex = world.exit % world.width, ey = (world.exit / world.width) | 0;
  let best = -1, bestCost = 1e9;
  for (const r of world.riverCells) {
    const x = r % world.width, y = (r / world.width) | 0;
    const cost = world.reach[r] + Math.abs(x - ex) * 0.6 + Math.abs(y - ey) + Math.abs(x - cx) * 0.2;
    if (cost < bestCost || (cost === bestCost && r < best)) { bestCost = cost; best = r; }
  }
  return best;
}

export function stepWorks(world) {
  const rng = stream(world, 'works', world.year);
  const households = activeHouseholds(world);
  const w = world.weather;

  // Houses for those without one.
  const line = floodLine(world);
  const apart = (a, b) => Math.max(Math.abs(a % world.width - b % world.width), Math.abs(((a / world.width) | 0) - ((b / world.width) | 0)));
  let moved = 0, movedWho = -1;
  for (const h of households) {
    if (h.house >= 0) continue;
    const old = h.lastHouse >= 0 ? world.houses[h.lastHouse] : null;
    let near = world.centre;
    if (old) near = old.cell;
    else if (h.origin >= 0 && world.events[h.origin].from !== undefined) {
      const parent = world.households[world.events[h.origin].from];
      if (parent && parent.house >= 0) near = world.houses[parent.house].cell;
    }
    // A house whose land lies far from the village is built by the land.
    if (!old && landOf(world, h) >= 6) {
      let sx = 0, sy = 0, n = 0;
      for (const id of h.parcels) for (const i of world.parcels[id].cells) { sx += i % world.width; sy += (i / world.width) | 0; n++; }
      const lx = Math.round(sx / n), ly = Math.round(sy / n);
      const away = Math.max(Math.abs(lx - world.centre % world.width), Math.abs(ly - ((world.centre / world.width) | 0)));
      if (away >= 18 && rng.chance(0.7)) near = ly * world.width + lx;
    }
    // A house left empty not long ago still has its roof: most would sooner move into it than build.
    let empty = null, emptyFar = 0;
    for (const o of world.houses) {
      if (o.state !== 'ruin' || o.how !== 'empty' || world.year - o.lostYear > 12 || o.rel < line || world.occupied.has(o.cell)) continue;
      const far = apart(o.cell, near);
      if (far <= 8 && (!empty || far < emptyFar)) { empty = o; emptyFar = far; }
    }
    if (empty && rng.chance(0.8)) {
      const last = world.households[empty.hh];
      const origin = h.origin >= 0 && world.events[h.origin].y >= world.year - 2 ? world.events[h.origin] : null;
      note(world, 'house-taken', { hh: h.id, who: h.head, of: last.head, from: last.id, house: empty.id, empty: world.year - empty.lostYear, age: world.year - empty.built,
        stone: !!empty.stone, place: empty.place, came: origin ? origin.type : null }, [origin, old && old.how === 'flood' ? w.housesLost : null]);
      empty.state = 'standing'; empty.hh = h.id; empty.taken = world.year; empty.how = null; empty.lostYear = -1;
      world.occupied.add(empty.cell);
      h.house = empty.id;
      fell(world, 20);      // a few new timbers
      if (old && old.how === 'flood' && empty.rel >= old.rel + 8) { moved++; if (movedWho < 0) movedWho = h.head; }
      continue;
    }
    const house = placeHouse(world, h, near, rng);
    if (!house) continue;
    // What is left of an older empty house close by goes into the new one, its stone or its sound timbers, and
    // nothing of it is left standing. A roofless house next door is worth the carrying; cut stone is worth
    // carrying further. A house that still has its roof is left for someone to live in.
    let robbed = null, robbedFar = 0;
    for (const o of world.houses) {
      // Timber left open to the rain for forty years is not worth taking; stone keeps.
      if (o.state !== 'ruin' || world.year - o.lostYear <= 12 || (!o.stone && world.year - o.lostYear > 40)) continue;
      const far = apart(o.cell, house.cell);
      if (far <= (o.stone && house.stone ? 6 : 3) && (!robbed || far < robbedFar)) { robbed = o; robbedFar = far; }
    }
    if (robbed) {
      note(world, 'ruin', { who: h.head, hh: h.id, of: world.households[robbed.hh].head, house: robbed.id, stone: !!robbed.stone, into: !!house.stone, empty: world.year - robbed.lostYear, place: robbed.place }, []);
      robbed.state = 'trace';
      fell(world, house.stone ? (robbed.stone ? 15 : 60) : (robbed.stone ? 150 : 80));
    } else fell(world, house.stone ? 60 : 150);
    if (old && old.how === 'flood' && house.rel >= old.rel + 8) { moved++; if (movedWho < 0) movedWho = h.head; }
  }
  if (moved) note(world, 'house-moved', { n: moved, who: movedWho }, [w.housesLost, w.flood]);

  // Empty houses fall in.
  for (const house of world.houses) {
    if (house.state === 'standing') {
      const h = world.households[house.hh];
      if (!h.alive || h.house !== house.id) { house.state = 'ruin'; house.lostYear = world.year; house.how = 'empty'; world.occupied.delete(house.cell); }
    }
  }
  // The oldest house lived in is known as that. It is spoken of when it has stood a round hundred years, and
  // when flood, fire or the hillside takes it.
  const known = world.oldestHouse >= 0 ? world.houses[world.oldestHouse] : null;
  if (known && known.state === 'lost' && known.lostYear - known.built >= 100) {
    note(world, 'old-house-lost', { house: known.id, years: known.lostYear - known.built, how: known.how, of: world.households[known.hh].head, stone: !!known.stone },
      [known.how === 'flood' ? w.housesLost : known.how === 'fire' ? recent(world, 'village-fire', 2) : null]);
  }
  let oldest = null;
  for (const house of world.houses) if (house.state === 'standing' && (!oldest || house.built < oldest.built)) oldest = house;
  world.oldestHouse = oldest ? oldest.id : -1;
  if (oldest) {
    const age = world.year - oldest.built;
    if (age >= 100 && age % 100 === 0) {
      const h = world.households[oldest.hh];
      note(world, 'old-house', { house: oldest.id, hh: h.id, who: h.head, years: age, stone: !!oldest.stone, since: oldest.taken !== undefined ? world.year - oldest.taken : age, place: oldest.place }, []);
    }
  }

  const coin = households.reduce((sum, h) => sum + h.coin, 0);
  const pay = (amount) => { for (const h of households) h.coin -= amount * (h.coin / Math.max(1, coin)); };
  const feuding = [...world.grudges.values()].filter((g) => g.feud).length;

  // The ford follows the river.
  let ford = work(world, 'ford');
  if (!ford) { ford = { id: world.works.length, kind: 'ford', cell: chooseFord(world), built: world.year, alive: true, place: -1 }; world.works.push(ford); }

  // A bridge, when the ford has cost them enough.
  let bridge = work(world, 'bridge');
  if (!bridge && world.year >= 8 && households.length >= 6 && coin >= 75 && feuding * 3 < households.length) {
    const drowned = recent(world, 'drowned', 10, (e) => e.where === 'ford');
    const hungry = recent(world, 'trade-cut', 6);
    const fallen = recent(world, 'bridge-lost', 25);
    // Piers left standing in the river make the next bridge quick and cheap to put back.
    const piers = world.piers;
    // A headman who likes to see things done gets it built sooner; one who says little lets it wait.
    const seat = seatTemper(world);
    const chance = 0.03 * (drowned ? 6 : 1) * (hungry ? 3 : 1) * (fallen ? 2 : 1) * (piers ? 2 : 1) * (seat === 'glad' ? 1.7 : seat === 'quiet' ? 0.6 : 1);
    if (rng.chance(Math.min(0.8, chance))) {
      // Where there is a quarry and a man who can dress stone, the bridge is built of it and stands far longer.
      const stone = !!(world.trades && world.trades.mason);
      // A valley that has seen the river take three bridges in one lifetime builds the fourth differently: rough
      // stone piers in the bed and the deck above the highest water the old people can point to. It costs half as
      // much again, so a poor valley puts back what it had.
      // When the river goes elsewhere the piers are left behind, but not the knowing how: it lasts while men who
      // worked on such a bridge are alive, and longer where it was written down.
      const floods = allRecent(world, ['bridge-lost'], 70).filter((e) => e.how === 'flood');
      const known = !!world.highBridge && (world.year - world.highBridge.year <= 45 || !!world.ways.writing);
      const learnt = floods.length >= 3;
      const high = !stone && (!!piers || ((learnt || known) && coin >= 120));
      pay(high ? (piers ? 40 : 110) : 70); fell(world, stone ? 150 : high ? (piers ? 250 : 650) : 500);
      bridge = { id: world.works.length, kind: 'bridge', cell: ford.cell, built: world.year, alive: true, place: -1, stone, high };
      world.works.push(bridge);
      const first = high && !piers;
      const e = note(world, 'bridge-built', { work: bridge.id, who: world.headman, again: !!fallen, stone, high, piers: !!piers, lost: first && learnt ? floods.length : 0, known: first && !learnt },
        [drowned, hungry, fallen, stone ? recent(world, 'quarry-opened', 1000) : null, piers ? piers.event : null, ...(first && learnt ? floods.slice(0, 3) : []), first && !learnt ? world.highBridge.event : null]);
      if ((high || stone) && !piers) world.piers = { built: world.year, event: e };
      // The event remembered is the one in which the valley worked it out for itself.
      if (high) world.highBridge = { year: world.year, event: world.highBridge && !(first && learnt) ? world.highBridge.event : e };
    }
  } else if (bridge && !bridge.stone && world.year - bridge.built > 60 && rng.chance(0.04)) {
    bridge.alive = false; bridge.lostYear = world.year;
    note(world, 'bridge-lost', { how: 'rot', work: bridge.id, age: world.year - bridge.built }, []);
  }

  // A mill.
  let mill = work(world, 'mill');
  if (mill && !(mill.hh >= 0 && world.households[mill.hh].alive)) {
    const taker = [...households].sort((a, b) => landOf(world, a) / mouths(world, a) - landOf(world, b) / mouths(world, b) || a.id - b.id)[0];
    if (taker) { mill.hh = taker.id; taker.craft = 'miller'; const head = person(world, taker.head); if (head) giveByname(world, head, 'miller'); }
  }
  // The cut made for the last mill is still there if the river has not gone from its head or taken the mill's ground.
  if (world.leat && !mill && (world.cover[world.leat.site] === COVER.RIVER || world.occupied.has(world.leat.site))) world.leat = null;
  if (!mill && world.year >= 12 && households.length >= 8 && coin >= 50 && rng.chance(0.08)) {
    // A mill on the bank is the river's to take. After two have gone in one lifetime the next is set back on
    // higher ground, and the water is brought to it down a cut from farther up the valley.
    const gone = allRecent(world, ['mill-lost', 'mill-stranded'], 80);
    let cell = -1, dug = null;
    // A cut dug to a mill the river had left may still end on low ground, where the floods find it as before.
    // Twice flooded where it stands is low enough, whatever the ground looks like.
    const drowned = world.leat ? gone.filter((e) => e.type === 'mill-lost' && e.how === 'flood').length >= 2 : false;
    const low = world.leat && (world.rel[world.leat.site] < 26 || drowned);
    if ((!world.leat || low) && gone.length >= 2 && households.length >= 12 && coin >= 80) {
      const site = leatSite(world, drowned ? Math.max(26, world.rel[world.leat.site] + 12) : 26);
      if (site) { cell = site.cell; dug = site.cells; }
    }
    if (cell < 0 && world.leat) cell = world.leat.site;
    if (cell < 0) cell = bankSite(world);
    if (cell >= 0) {
      const candidates = households.filter((h) => !h.craft && person(world, h.head) && h.head !== world.headman);
      candidates.sort((a, b) => landOf(world, a) / mouths(world, a) - landOf(world, b) / mouths(world, b) || a.id - b.id);
      const taker = candidates[0];
      if (taker) {
        pay(dug ? 75 : 45); fell(world, 350);
        mill = { id: world.works.length, kind: 'mill', cell, built: world.year, alive: true, hh: taker.id, place: -1 };
        world.works.push(mill); world.occupied.add(cell);
        taker.craft = 'miller';
        const head = person(world, taker.head);
        giveByname(world, head, 'miller');
        const before = recent(world, 'mill-lost', 20) || recent(world, 'mill-stranded', 20);
        const old = !dug && world.leat ? world.leat.event : null;
        const e = note(world, 'mill-built', { work: mill.id, who: head.id, hh: taker.id, again: !!before, leat: dug ? dug.length : 0, gone: dug ? gone.length : 0, old: !!old }, [before, old, ...(dug ? gone.slice(0, 2) : [])]);
        if (dug) world.leat = { site: cell, cells: dug, dug: world.year, event: e };
      }
    }
  }

  // A shrine on the knoll, and in time a bell for it.
  let shrine = work(world, 'shrine');
  if (!shrine && households.length >= 4 && (world.year >= world.founded + 4) && rng.chance(0.25)) {
    const cx = world.centre % world.width, cy = (world.centre / world.width) | 0;
    let best = -1, bestRel = -1;
    for (let y = Math.max(0, cy - 7); y <= Math.min(world.height - 1, cy + 7); y++) for (let x = Math.max(0, cx - 7); x <= Math.min(world.width - 1, cx + 7); x++) {
      const i = y * world.width + x;
      if (world.occupied.has(i) || world.cover[i] === COVER.RIVER || world.rel[i] > 110 || slopeAt(world, i) > 60) continue;
      if (world.rel[i] > bestRel) { bestRel = world.rel[i]; best = i; }
    }
    if (best >= 0) {
      shrine = { id: world.works.length, kind: 'shrine', cell: best, built: world.year, alive: true, place: -1 };
      world.works.push(shrine); world.occupied.add(best);
      const calamity = recent(world, 'famine', 6) || recent(world, 'house-lost', 6) || recent(world, 'epidemic-deaths', 6);
      note(world, 'shrine-built', { work: shrine.id, who: world.headman }, [calamity]);
    }
  }
  if (shrine && !world.bell && world.year - shrine.built >= 8 && coin >= 120 && rng.chance(seatTemper(world) === 'glad' ? 0.2 : 0.1)) {
    pay(60); world.bell = world.year;
    note(world, 'bell-hung', { who: world.headman }, []);
  }
  // A well. Nobody digs one while the river runs past the door; it takes a summer of bad water, or dry years
  // one on another, and enough houses to share the digging.
  let dug = null;
  for (const x of world.works) {
    if (!x.alive || x.kind !== 'well') continue;
    const near = apart(x.cell, world.centre) <= 12;
    if (near) dug = x;
    if (x.failed === world.year && near) {
      // A well that went dry is taken down another zhang the same autumn, while the water is still low.
      x.deep++; x.deepened++; x.reach += 10;
      pay(Math.min(coin * 0.3, 10));
      note(world, 'well-deepened', { work: x.id, who: world.headman, deep: x.deep, n: x.deepened }, [world.wellDry]);
    }
  }
  // A village that has moved off from its old well digs another under the same pressures.
  if (!dug && households.length >= 12 && world.headman >= 0) {
    const sick = recent(world, 'bad-water', 4);
    const dry = allRecent(world, ['drought'], 12);
    if ((sick && rng.chance(0.5)) || (!sick && dry.length >= 3 && rng.chance(0.12))) {
      const cx = world.centre % world.width, cy = (world.centre / world.width) | 0, line = floodLine(world);
      let best = -1, bestD = 1e9;
      for (let y = Math.max(0, cy - 5); y <= Math.min(world.height - 1, cy + 5); y++) {
        for (let x = Math.max(0, cx - 5); x <= Math.min(world.width - 1, cx + 5); x++) {
          const i = y * world.width + x, c = world.cover[i];
          if (world.occupied.has(i) || c === COVER.RIVER || c === COVER.OXBOW || c === COVER.MARSH || world.rel[i] < line || slopeAt(world, i) > 45) continue;
          const d = Math.abs(x - cx) + Math.abs(y - cy);
          if (d < bestD) { bestD = d; best = i; }
        }
      }
      if (best >= 0) {
        // Down to the level of the river and a little under: a zhang is ten chi, about three metres.
        const deep = Math.max(1, Math.round((world.rel[best] / 10 + 2.5) / 3.3));
        // How far under the ordinary water it goes decides which summers it lasts through (in the same
        // hundredths as the drought): the diggers stop when the water comes in fast enough.
        const again = world.works.some((x) => x.kind === 'well');
        const well = { id: world.works.length, kind: 'well', cell: best, built: world.year, alive: true, place: -1, deep, deepened: 0, failed: -1, reach: 26 + rng.int(16) };
        world.works.push(well); world.occupied.add(best);
        pay(Math.min(coin * 0.5, 12 + deep * 6));
        note(world, 'well-dug', { work: well.id, who: world.headman, deep, dry: dry.length, again }, [sick, dry[0], dry.length > 1 ? dry[1] : null]);
      }
    }
  }
  for (const house of world.houses) if (house.state === 'ruin' && world.year - house.lostYear > 70) house.state = 'trace';
}

// After the river has moved: what stood on its bank may stand in it, or far from it.
export function riverMoved(world, changes) {
  const cutoff = changes.cutoffs.length ? changes.cutoffs[0].event : null;
  for (const { cell } of changes.lost) {
    for (const house of world.houses) {
      if (house.state === 'standing' && house.cell === cell) {
        loseHouse(world, house, 'river');
        note(world, 'house-lost', { n: 1, how: 'river', drowned: 0, who: world.households[house.hh].head, houses: [house.id] }, [world.weather.flood]);
      }
    }
    for (const w of world.works) if (w.alive && w.cell === cell && w.kind !== 'ford' && w.kind !== 'bridge') { w.alive = false; w.lostYear = world.year; world.occupied.delete(cell); if (['smithy', 'school', 'market', 'granary', 'weir', 'inn', 'kiln'].includes(w.kind)) note(world, 'work-lost', { kind: w.kind, how: 'river', age: world.year - w.built }, [world.weather.flood, cutoff]); if (w.kind === 'mill') note(world, 'mill-lost', { how: 'river', work: w.id }, [world.weather.flood]); }
  }
  const mill = work(world, 'mill');
  const riverBy = (cell, within) => {
    const x = cell % world.width, y = (cell / world.width) | 0;
    for (let dy = -within; dy <= within; dy++) for (let dx = -within; dx <= within; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < world.width && ny < world.height && world.riverCells.has(ny * world.width + nx)) return true;
    }
    return false;
  };
  // A cut whose head the river has left is dug again to the water if that is not too far, and is useless if it is.
  const onCut = !!(mill && world.leat && mill.cell === world.leat.site);
  const miller = mill && world.households[mill.hh] ? world.households[mill.hh].head : -1;
  if (world.leat && !riverBy(world.leat.cells[0], 2)) {
    const cells = leatTo(world, world.leat.site, 14);
    if (cells && (!onCut || activeHouseholds(world).length >= 8)) {
      if (onCut && Math.abs(cells.length - world.leat.cells.length) >= 3) note(world, 'leat-dug', { work: mill.id, who: miller, cells: cells.length, cell: mill.cell, again: true }, [cutoff, world.leat.event]);
      world.leat.cells = cells;
    } else world.leat = null;
  }
  if (mill && !(world.leat && mill.cell === world.leat.site) && !riverBy(mill.cell, 2)) {
    // The second time the river leaves a mill dry in one lifetime, the miller does not move after it: he brings
    // the water to the mill.
    const gone = allRecent(world, ['mill-lost', 'mill-stranded'], 80);
    const cells = !onCut && gone.length >= 1 && activeHouseholds(world).length >= 12 ? leatTo(world, mill.cell, 10) : null;
    if (cells) {
      const e = note(world, 'leat-dug', { work: mill.id, who: miller, cells: cells.length, cell: mill.cell, again: false }, [cutoff, ...gone.slice(0, 2)]);
      world.leat = { site: mill.cell, cells, dug: world.year, event: e };
    } else {
      mill.alive = false; mill.lostYear = world.year; mill.stranded = true; world.occupied.delete(mill.cell);
      note(world, 'mill-stranded', { work: mill.id, who: miller, cell: mill.cell, leat: onCut }, [cutoff]);
    }
  }
  const ford = work(world, 'ford');
  if (ford && !world.riverCells.has(ford.cell)) {
    const bridge = work(world, 'bridge');
    const old = ford.cell;
    // A crossing follows a river that has only shifted a little; it is lost when the river goes elsewhere.
    const ox = old % world.width, oy = (old / world.width) | 0;
    let nearest = -1, nearestD = 99;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const nx = ox + dx, ny = oy + dy;
      if (nx < 0 || ny < 0 || nx >= world.width || ny >= world.height) continue;
      const i = ny * world.width + nx, d = Math.abs(dx) + Math.abs(dy);
      if (world.riverCells.has(i) && (d < nearestD || (d === nearestD && i < nearest))) { nearestD = d; nearest = i; }
    }
    if (nearest >= 0 && !cutoff) { ford.cell = nearest; if (bridge) bridge.cell = nearest; return; }
    ford.cell = chooseFord(world);
    world.piers = null;          // whatever stood in the old bed stands in a backwater now
    if (bridge) {
      bridge.alive = false; bridge.lostYear = world.year; bridge.stranded = true;
      note(world, 'bridge-lost', { how: 'stranded', work: bridge.id, age: world.year - bridge.built, cell: old }, [cutoff]);
    }
    const dx = Math.abs(old % world.width - ford.cell % world.width) + Math.abs(((old / world.width) | 0) - ((ford.cell / world.width) | 0));
    if (dx >= 4) note(world, 'ford-moved', { from: old, to: ford.cell, far: dx }, [cutoff]);
  }
}
