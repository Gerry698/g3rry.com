// Layer 5, the bank: an earth bank thrown up round the low fields after the river has had the crop too often.
// It keeps ordinary floods out and is mended every spring for as long as anyone remembers why; the river held
// between banks stands a little higher against everyone left outside; and the water that does come over, or
// through a bank nobody has mended, drowns ground that people had come to think was safe.
import { stream } from './rng.js';
import { COVER, activeHouseholds, neighbours4 } from './world.js';
import { note, recent } from './ledger.js';
import { addGrudge, landOf, seatTemper } from './people.js';

const MAXH = 26;          // as high as a village can pile earth, in decimetres
const LOW = 34, FIRST = 40, TOP = 44;     // a crest is never lower than the first, a new bank never higher than the second, and no bank higher than the last:
                                          // the flood plain ends at the foot of the terrace, and beyond that there is nothing low left to shut in

// Where the bank would run for a given crest: the ground it shuts in, and the cells on its edge that must be raised.
// The ground inside is everything joined to the starting cell that water at the crest would cover, kept a cell back
// from the river, and without the hollows too deep to bank out.
export function planBank(world, crest, start, reach) {
  const { width, height, size } = world;
  const sx = start % width;
  const out = [0, 0, 0, 0];
  const fits = (i) => {
    const x = i % width;
    if (Math.abs(x - sx) > reach) return false;
    const c = world.cover[i];
    if (c === COVER.RIVER || c === COVER.OXBOW) return false;
    if (world.rel[i] >= crest || world.rel[i] < crest - MAXH) return false;
    const n = neighbours4(world, i, out);
    for (let k = 0; k < n; k++) if (world.cover[out[k]] === COVER.RIVER) return false;
    return true;
  };
  if (!fits(start)) return null;
  const inside = new Uint8Array(size), queue = [start], cells = [];
  inside[start] = 1;
  while (queue.length) {
    const i = queue.pop();
    cells.push(i);
    const n = neighbours4(world, i, out), around = out.slice(0, n);
    for (const j of around) if (!inside[j] && fits(j)) { inside[j] = 1; queue.push(j); }
  }
  cells.sort((a, b) => a - b);
  const bank = [];
  let tilled = 0;
  for (const i of cells) {
    if (world.cover[i] === COVER.ARABLE || world.cover[i] === COVER.FALLOW) tilled++;
    const x = i % width, y = (i / width) | 0;
    // At the edge of the map the valley goes on; the bank has to close there too.
    let edge = x === 0 || y === 0 || x === width - 1 || y === height - 1;
    const n = neighbours4(world, i, out);
    for (let k = 0; k < n && !edge; k++) if (!inside[out[k]] && world.rel[out[k]] < crest) edge = true;
    if (edge) bank.push(i);
  }
  return { cells: bank, inside: cells, tilled };
}

function raise(world, bank, plan) {
  const h = world.bankH || (world.bankH = new Uint8Array(world.size)), into = world.bankIn || (world.bankIn = new Uint8Array(world.size));
  h.fill(0); into.fill(0);
  for (const i of plan.cells) h[i] = Math.max(1, Math.min(MAXH, bank.crest - world.rel[i]));
  for (const i of plan.inside) into[i] = 1;
  bank.cells = plan.cells; bank.inside = plan.inside; bank.tilled = plan.tilled; bank.gap = false;
}

// The widest stretch the village can manage: two cells of bank to a household.
// A bank that already stands is put back even if the flood has left little tilled behind it, and even if it runs a
// little longer than a new one would be allowed to.
function widest(world, crest, start, households, standing = 0) {
  let best = null;
  const most = Math.max(Math.min(70, households * 2), standing ? standing + 6 : 0);
  for (const reach of [5, 7, 9, 12, 15, 19]) {
    const plan = planBank(world, crest, start, reach);
    if (!plan || plan.cells.length > most) break;
    best = plan;
  }
  if (!best) return null;
  return standing ? (best.cells.length >= 4 && best.inside.length >= 10 ? best : null) : best.tilled >= 14 && best.cells.length >= 8 ? best : null;
}

function startCell(world, drowned) {
  const cx = world.centre % world.width, cy = (world.centre / world.width) | 0;
  let best = -1, bestD = 1e9;
  for (const i of drowned) {
    const d = Math.abs((i % world.width) - cx) + Math.abs(((i / world.width) | 0) - cy);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

// Called from the flood, before the water spreads: a bank nobody has mended can go in water it was built to hold.
export function bankBefore(world, level) {
  const bank = world.bank;
  if (!bank || !bank.alive) return null;
  const w = world.weather;
  w.bankBreach = null; w.bankHeld = false;
  const against = bank.cells.filter((i) => world.rel[i] < level && world.bankH[i] > 0);
  if (!against.length) return bank;
  const rng = stream(world, 'bank', world.year);
  if (bank.state < 60 && rng.chance(((60 - bank.state) / 60) * 0.7)) {
    // It goes where the water stands deepest against it.
    against.sort((a, b) => world.rel[a] - world.rel[b] || a - b);
    world.bankH[against[0]] = 0;
    bank.broke = { how: 'neglect', cell: against[0] };
  }
  return bank;
}

// Called from the flood, after the water has spread.
export function bankAfter(world, level) {
  const bank = world.bank, w = world.weather;
  if (!bank || !bank.alive) return;
  // Every part of the top stands at the crest, so water higher than the crest is over it everywhere at once.
  const excess = level - bank.crest;
  if (!bank.broke && !bank.gap && excess > 0) {
    const rng = stream(world, 'bankover', world.year);
    if (rng.chance(Math.min(1, 0.1 + excess / 9))) {
      // Water pouring over cuts the back of the bank away, first where the bank is tallest.
      const over = bank.cells.filter((i) => world.bankH[i] > 0).sort((a, b) => world.rel[a] - world.rel[b] || a - b);
      for (const i of over.slice(0, 3)) world.bankH[i] = 0;
      bank.broke = { how: 'over', cell: over[0] };
    } else {
      // It came over the top and the bank stood: a sheet of water on the fields behind, gone in a day or two.
      for (const i of bank.inside) if (world.flooded[i] > excess + 1) world.flooded[i] = excess + 1;
      bank.topped++;
    }
  }
  const wet = bank.inside.filter((i) => world.flooded[i] >= 3);
  if (bank.broke && wet.length >= 6) {
    let tilled = 0;
    for (const i of wet) if (world.cover[i] === COVER.ARABLE || world.cover[i] === COVER.FALLOW) tilled++;
    const lapse = bank.broke.how === 'neglect' ? world.customs.filter((c) => c.kind === 'bank-day' && !c.alive && c.lapsed).map((c) => c.lapsed).pop() : null;
    bank.gap = true; bank.breaches++; bank.lastBreach = world.year;
    w.bankBreach = note(world, 'bank-breached', { how: bank.broke.how, cell: bank.broke.cell, cells: wet.length, tilled, stage: Math.round(w.stage), age: world.year - bank.built, n: bank.breaches }, [w.flood, lapse, bank.event]);
    bank.breach = { how: bank.broke.how, event: w.bankBreach, stage: Math.round(w.stage) };
  } else if (bank.broke) {
    // A small leak in low water: stopped with a few barrows of earth, not worth the telling.
    if (bank.broke.how === 'neglect') world.bankH[bank.broke.cell] = Math.max(1, Math.min(MAXH, bank.crest - world.rel[bank.broke.cell]));
  } else if (level >= 24 && bank.cells.some((i) => world.rel[i] < level - 2)) {
    w.bankHeld = true; bank.held++;
  }
  bank.broke = null;
}

// Once a year, in the autumn: mend it, move it, raise it, give it up, or decide to build one.
export function stepBank(world) {
  const households = activeHouseholds(world);
  const w = world.weather;
  const drowned = world.harvest ? world.harvest.drowned || [] : [];
  const bank = world.bank && world.bank.alive ? world.bank : null;
  if (!bank) {
    world.drownYears = (world.drownYears || []).filter((d) => world.year - d.year <= 12);
    if (drowned.length >= 12 && w.flood) world.drownYears.push({ year: world.year, cells: drowned.length, stage: Math.round(w.stage), event: w.flood });
    const rng = stream(world, 'bankbuild', world.year);
    // Three lost crops inside a dozen years, a village big enough to move that much earth, and someone to call them out.
    // It takes a headman to get every house out with a spade: an eager one sooner, a silent one late.
    const seat = seatTemper(world);
    if (world.drownYears.length < 3 || households.length < 14 || world.headman < 0 || !drowned.length || !rng.chance(seat === 'glad' ? 0.7 : seat === 'quiet' ? 0.2 : 0.4)) return;
    if (world.bank && world.year - world.bank.left < 30) return;
    // Built against the worst water of these years and a little more.
    const crest = Math.max(LOW, Math.min(FIRST, Math.max(...world.drownYears.map((d) => d.stage)) + 4));
    const start = startCell(world, drowned.filter((i) => world.rel[i] >= crest - MAXH));
    const plan = start >= 0 ? widest(world, crest, start, households.length) : null;
    if (!plan) return;
    const made = { alive: true, crest, built: world.year, state: 100, start, breaches: 0, held: 0, topped: 0, lastBreach: -1000, event: null, again: !!world.bank };
    made.event = note(world, 'bank-built', { who: world.headman, cells: plan.cells.length, inside: plan.inside.length, tilled: plan.tilled, cell: plan.cells[plan.cells.length >> 1], years: world.year - world.drownYears[0].year + 1,
      times: world.drownYears.length, again: made.again }, world.drownYears.slice(-3).map((d) => d.event));
    world.bank = made;
    raise(world, made, plan);
    world.drownYears = [];
    return;
  }

  // Mended each spring while the custom holds; left to the moles and the cattle when it does not.
  const day = world.customs.find((c) => c.kind === 'bank-day' && c.alive);
  // When few come of their own accord a hard headman still turns them out; a silent one does not ask.
  const temper = seatTemper(world);
  const slack = temper === 'grim' ? 0 : temper === 'quiet' ? -5 : -2;
  bank.state = Math.max(0, Math.min(100, bank.state + (day && day.strength >= 40 ? 8 : day ? slack : -5)));

  // The river has shifted into it, or the water has been through it.
  let eaten = false;
  for (const i of bank.cells) if (world.cover[i] === COVER.RIVER) { eaten = true; break; }
  if (!eaten && !bank.gap) {
    // Those left outside watch the water that used to spread over the whole floor come to them instead.
    if (w.bankHeld && w.flood && !recent(world, 'bank-quarrel', 60)) {
      const head = world.headman >= 0 ? world.households.find((h) => h.alive && h.head === world.headman) : null;
      const outside = households.filter((h) => head && h.id !== head.id && drowned.some((i) => !world.bankIn[i] && world.parcel[i] >= 0 && world.parcels[world.parcel[i]].hh === h.id));
      outside.sort((a, b) => landOf(world, a) - landOf(world, b) || a.id - b.id);
      if (outside.length) {
        const h = outside[0];
        const e = note(world, 'bank-quarrel', { who: h.head, hh: h.id, with: head.head, cells: drowned.filter((i) => !world.bankIn[i] && world.parcel[i] >= 0 && world.parcels[world.parcel[i]].hh === h.id).length }, [w.flood, bank.event]);
        addGrudge(world, h.id, head.id, 2, e);
      }
    }
    return;
  }
  if (households.length < 9) {
    bank.alive = false; world.bank.left = world.year;
    world.bankH.fill(0); world.bankIn.fill(0);
    note(world, 'bank-left', { age: world.year - bank.built, houses: households.length }, [bank.breach ? bank.breach.event : null, recent(world, 'emigration', 10)]);
    return;
  }
  // After water over the top the village builds higher, as far as earth will stand.
  const breach = bank.gap ? bank.breach : null;
  const lay = (crest) => {
    let start = bank.start;
    if (world.cover[start] === COVER.RIVER || !planBank(world, crest, start, 5)) {
      start = startCell(world, bank.inside.filter((i) => world.cover[i] !== COVER.RIVER && planBank(world, crest, i, 5)));
    }
    const plan = start >= 0 ? widest(world, crest, start, households.length, bank.cells.length) : null;
    return plan ? { plan, start } : null;
  };
  let raised = 0, laid = null;
  if (breach && breach.how === 'over' && bank.crest < TOP) {
    raised = Math.min(3, TOP - bank.crest);
    laid = lay(bank.crest + raised);
    // Higher would mean giving up the lowest fields or more bank than the village can keep: then it is put back as it was.
    if (laid && laid.plan.tilled * 5 >= bank.tilled * 4) bank.crest += raised; else { raised = 0; laid = null; }
  }
  if (!laid) laid = lay(bank.crest);
  const plan = laid ? laid.plan : null, start = laid ? laid.start : -1;
  if (!plan) {
    bank.alive = false; world.bank.left = world.year;
    world.bankH.fill(0); world.bankIn.fill(0);
    note(world, 'bank-left', { age: world.year - bank.built, houses: households.length, river: eaten }, [breach ? breach.event : null, recent(world, 'cutoff', 3)]);
    return;
  }
  const before = bank.cells.length;
  bank.start = start;
  raise(world, bank, plan);
  if (breach) {
    bank.state = Math.max(bank.state, 70);
    note(world, 'bank-mended', { how: breach.how, raised, cells: plan.cells.length, who: world.headman }, [breach.event]);
    bank.breach = null;
  } else {
    note(world, 'bank-moved', { cells: plan.cells.length, was: before }, [recent(world, 'cutoff', 3), w.flood]);
  }
}
