// Layer 2, what grows and what runs wild: succession, felling, grazing, fire, deer and wolves.
import { stream } from './rng.js';
import { COVER, neighbours4, activeHouseholds } from './world.js';
import { note, recent } from './ledger.js';
import { stepWild } from './wild.js';

export function isWooded(cover) { return cover === COVER.WOOD || cover === COVER.SCRUB; }

// Fell timber from the nearest standing wood. Returns how much was got and how far they went for it.
export function fell(world, units) {
  if (!world.woodOrder || world.woodOrderYear !== world.year) {
    const order = [];
    for (let i = 0; i < world.size; i++) {
      if (world.cover[i] === COVER.WOOD && world.reach && world.reach[i] < 1e8) order.push(i);
    }
    order.sort((a, b) => world.reach[a] - world.reach[b] || a - b);
    world.woodOrder = order; world.woodOrderYear = world.year; world.woodCursor = 0;
  }
  const banned = world.rules.woodBan ? world.rules.woodBan.cells : null;
  let got = 0, far = 0;
  const order = world.woodOrder;
  while (got < units && world.woodCursor < order.length) {
    const i = order[world.woodCursor];
    if (world.cover[i] !== COVER.WOOD || world.timber[i] < 30 || (banned && banned.has(i))) { world.woodCursor++; continue; }
    const take = Math.min(40, world.timber[i] - 8, units - got);
    world.timber[i] -= take; got += take; far = world.reach[i];
    if (world.timber[i] < 30) world.woodCursor++;
  }
  return { got, far };
}

export function stepCover(world) {
  const rng = stream(world, 'cover', world.year);
  const households = activeHouseholds(world);

  // Grazing: the flocks keep the nearest open ground open.
  const sheep = households.reduce((sum, h) => sum + h.sheep, 0);
  const grazed = new Uint8Array(world.size);
  let pasture = 0;
  if (world.reach) {
    const open = [];
    for (let i = 0; i < world.size; i++) {
      const c = world.cover[i];
      // Open ground within a walk of the village, and in summer within a walk of the hut on the moor.
      if ((c === COVER.MEADOW || c === COVER.MOOR || c === COVER.BARE) && world.parcel[i] < 0 && (world.reach[i] < 90 || (world.summerReach && world.summerReach[i] < 70))) open.push(i);
    }
    open.sort((a, b) => world.reach[a] - world.reach[b] || a - b);
    pasture = open.length;
    const need = Math.min(open.length, Math.ceil(sheep / 0.7));
    for (let k = 0; k < need; k++) grazed[open[k]] = 1;
  }
  world.pasture = { cells: pasture, capacity: Math.floor(pasture * 0.7 * (world.ways.enclosure ? 0.65 : 1)), sheep };
  if (sheep > world.pasture.capacity * 1.15 && sheep > 20 && !recent(world, 'overgrazing', 12)) {
    world.pasture.over = note(world, 'overgrazing', { sheep, capacity: world.pasture.capacity }, []);
  }

  // Succession. Where the deer are too many for the wood, young trees are eaten off as they come.
  const browsed = !!(world.wild && world.wild.deerPressure > 0.9);
  const toWood = browsed ? 0.05 : 0.12, toScrub = browsed ? 0.06 : 0.1;
  for (let i = 0; i < world.size; i++) {
    const c = world.cover[i];
    if (world.age[i] < 65000) world.age[i]++;
    const age = world.age[i];
    if (c === COVER.WOOD) { if (world.timber[i] < 100 && (world.year + i) % 5 < 4) world.timber[i] += world.timber[i] < 30 ? 2 : 1; continue; }
    if (c === COVER.RIVER || c === COVER.OXBOW || c === COVER.MARSH || c === COVER.ARABLE) continue;
    if (c === COVER.SCRUB) {
      if (age > 32 && rng.chance(toWood)) { world.cover[i] = COVER.WOOD; world.age[i] = 0; world.timber[i] = 28; }
      continue;
    }
    if (c === COVER.MOOR) continue;
    const owned = world.parcel[i] >= 0 && world.parcels[world.parcel[i]].hh >= 0;
    if (c === COVER.BARE) {
      if (age > 2 && rng.chance(world.floor[i] ? 0.35 : 0.1)) { world.cover[i] = grazed[i] || owned ? COVER.MEADOW : COVER.SCRUB; world.age[i] = 0; }
      continue;
    }
    if (owned || grazed[i]) continue;
    // Open ground nobody works or grazes goes back to scrub.
    if ((c === COVER.FALLOW && age > 5) || (c === COVER.MEADOW && age > 14)) {
      if (rng.chance(toScrub)) { world.cover[i] = COVER.SCRUB; world.age[i] = 0; }
    }
  }

  // Fuel. Every hearth burns wood; a hard winter foreseen burns more.
  let demand = 0;
  for (const h of households) demand += (46 + h.members.length * 3 + (h.stockWood ? 22 : 0)) * (h.tech.stove ? 0.67 : 1);
  const fuel = fell(world, demand);
  world.fuel = { demand, got: fuel.got, far: fuel.far, short: fuel.got < demand * 0.85 };
  if ((fuel.far > 70 || world.fuel.short) && households.length > 6 && !recent(world, 'wood-exhausted', 30)) {
    world.fuel.event = note(world, 'wood-exhausted', { far: Math.round(fuel.far) }, []);
  }

  // Deer and wolves, counted, never drawn.
  let wooded = 0, moor = 0;
  for (let i = 0; i < world.size; i++) { if (isWooded(world.cover[i])) wooded++; else if (world.cover[i] === COVER.MOOR) moor++; }
  stepWild(world, households, wooded, moor);
}

// A dry summer and a spark. Returns the burnt cells so buildings in the way can burn too.
export function stepWildfire(world) {
  if (!world.weather.drought) return null;
  const rng = stream(world, 'fire', world.year);
  if (!rng.chance(0.3)) return null;
  const candidates = [];
  for (let i = 0; i < world.size; i++) if (isWooded(world.cover[i]) && world.reach && world.reach[i] < 60) candidates.push(i);
  if (!candidates.length) return null;
  const start = rng.pick(candidates);
  const burnt = [start];
  const seen = new Set(burnt);
  const queue = [start];
  const out = [0, 0, 0, 0];
  while (queue.length && burnt.length < 140) {
    const i = queue.shift();
    const n = neighbours4(world, i, out);
    for (let k = 0; k < n; k++) {
      const j = out[k];
      if (seen.has(j)) continue;
      seen.add(j);
      const c = world.cover[j];
      const p = c === COVER.SCRUB ? 0.62 : c === COVER.WOOD ? 0.47 : c === COVER.FALLOW || c === COVER.MEADOW ? 0.12 : 0;
      if (p && rng.chance(p)) { burnt.push(j); queue.push(j); }
    }
  }
  if (burnt.length < 12) return null;
  for (const i of burnt) {
    if (isWooded(world.cover[i])) { world.cover[i] = COVER.BARE; world.age[i] = 0; world.timber[i] = 0; world.fert[i] = Math.min(100, world.fert[i] + 6); }
  }
  const event = note(world, 'wildfire', { cell: start, cells: burnt.length }, [world.weather.events.drought]);
  return { cells: burnt, event };
}
