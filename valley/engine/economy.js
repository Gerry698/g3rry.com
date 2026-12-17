// Layer 4, livelihood: clearing and tilling, the harvest, dues, flocks, hunger, lending and debt.
import { stream } from './rng.js';
import { COVER, activeHouseholds, neighbours4, slopeAt } from './world.js';
import { venison } from './wild.js';
import { note, recent, allRecent } from './ledger.js';
import { person, mouths, hands, landOf, newParcel, giveParcel, addGrudge, grudgeLevel } from './people.js';
import { isWooded } from './cover.js';

const NEED = 235;            // kg of grain a grown mouth eats in a year
const SEED = 11;             // kg sown on a cell
const SEED_EATEN = 0.2;      // how much of its seed a starving house will eat
const SEED_BACK = 1.3;       // what a neighbour wants back for a measure of seed
const SEED_LORD = 1.5;       // what the lord's steward wants back
const CELLS_PER_HAND = 24;   // cells one pair of hands can crop
export const RENT_STEP = 0.05;      // the lord raises or eases the rent by a twentieth of the crop at a time

// The lord takes what the land will bear. When, for years together, the middling house has had far more than it
// eats, his steward comes and the rent goes up; when holdings stand empty or half the valley cannot get through
// the winter, it comes down, because a tenant who has gone pays nothing. This is why better farming does not by
// itself make a village safe from hunger: the gain is shared with someone who was not there for the work.
function reviewRent(world, households) {
  if (world.year < 60 || households.length < 6) return;
  const rng = stream(world, 'rent', world.year);
  // After a famine he is asked at once, and sometimes listens; otherwise the matter comes up once in a long while.
  const starved = recent(world, 'famine', 2);
  const since = world.year - (world.rentSince || 0);
  if (!(starved && since >= 4 ? rng.chance(1 / 4) : since >= 15 && rng.chance(1 / 10))) return;
  const scores = households.map((h) => h.score).sort((a, b) => a - b);
  const median = scores[scores.length >> 1];
  let vacant = 0, held = 0;
  for (const p of world.parcels) { if (p.hh < 0) vacant += p.cells.length; else held += p.cells.length; }
  const empty = vacant * 12 > held;
  const rent = world.rent || 0;
  const share = (steps) => Math.round((0.08 + world.outside.tax + steps * RENT_STEP) * 100);
  if (median > 1.55 && !empty && !starved && rent < 4) {
    world.rent = rent + 1; world.rentSince = world.year;
    note(world, 'rent-raised', { step: world.rent, share: share(world.rent), living: Math.round(median * 100) / 100 }, [recent(world, 'good-harvest', 12), recent(world, 'technique-common', 30)]);
  } else if ((median < 1.12 || empty) && rent > -2) {
    // Below what was first agreed he will go a little way, in bad times: part of the dues forgiven.
    world.rent = rent - 1; world.rentSince = world.year;
    note(world, 'rent-eased', { step: world.rent, share: share(world.rent), empty, living: Math.round(median * 100) / 100 }, [starved, recent(world, 'epidemic-deaths', 15), empty ? recent(world, 'emigration', 10) : null]);
  }
}

export const cycleOf = (h) => (h.tech.threeField ? 3 : 2);
// An iron share turns more ground, and more again where there is a smith to keep it sharp.
const share = (world, h) => (h.tech.ironShare ? (world.trades && world.trades.smith ? 1.2 : 1.15) : 1);
export const work = (world, kind) => world.works.find((w) => w.kind === kind && w.alive) || null;

function holdsSaying(world, h, action) {
  for (const id of h.lore) {
    const saying = world.lore[id];
    if (saying.action === action && world.weather.signals[saying.signal]) return saying;
  }
  return null;
}

function canClear(world, i, h) {
  const c = world.cover[i];
  if (c === COVER.RIVER || c === COVER.OXBOW || c === COVER.MOOR) return false;
  if (c === COVER.MARSH && !(h && h.tech.drains)) return false;      // marsh is waste until someone knows how to drain it
  if (world.rel[i] > 520) return false;
  const p = world.parcel[i];
  if (p >= 0 && world.parcels[p].hh >= 0) return false;
  if (world.occupied.has(i)) return false;
  if (world.rules.woodBan && world.rules.woodBan.cells.has(i)) return false;
  return true;
}

function clearingScore(world, i, fear) {
  let s = world.fert[i] + (world.floor[i] ? 14 : 0) - slopeAt(world, i) * 0.3 - world.reach[i] * 0.5;
  if (world.rel[i] < fear) s -= 34;
  if (world.cover[i] === COVER.WOOD) s -= 7;
  return s;
}

export function spring(world) {
  const rng = stream(world, 'spring', world.year);
  const out = [0, 0, 0, 0];
  const fear = Math.min(30, 8 + world.floodMemory * 0.45);
  const vacant = () => world.parcels.filter((p) => p.hh < 0 && p.cells.length >= 4);
  for (const h of activeHouseholds(world)) {
    h.sowLate = !!holdsSaying(world, h, 'sowLate');
    h.hardy = !!holdsSaying(world, h, 'hardy');
    h.stockWood = !!holdsSaying(world, h, 'stockWood');
    const m = mouths(world, h), hd = hands(world, h);
    const cycle = cycleOf(h);
    const usable = (hd * CELLS_PER_HAND * share(world, h) * cycle) / (cycle - 1);
    // How much ground a mouth needs falls as the ground gives more.
    const target = Math.min(usable, (m * (cycle === 3 ? 13.5 : 17.5) * 1.12) / (world.plenty || 1));
    let have = landOf(world, h);
    if (have >= target - 2) continue;
    // Empty holdings are taken up before any wood is felled.
    const empty = vacant();
    if (empty.length) {
      const house = world.houses[h.house];
      const hx = house ? house.cell % world.width : 0, hy = house ? (house.cell / world.width) | 0 : 0;
      empty.sort((a, b) => {
        const da = Math.abs(a.cells[0] % world.width - hx) + Math.abs(((a.cells[0] / world.width) | 0) - hy);
        const db = Math.abs(b.cells[0] % world.width - hx) + Math.abs(((b.cells[0] / world.width) | 0) - hy);
        return da - db || a.id - b.id;
      });
      giveParcel(world, empty[0], h);
      have += empty[0].cells.length;
      continue;
    }
    let want = Math.min(target - have, Math.round(2 + hd * (h.assart || have < 8 ? 5 : 2.2)));
    if (want < 2) continue;
    // Grow outward from what the household already holds, or from the house if it holds nothing.
    const frontier = new Map();
    const push = (i) => { if (canClear(world, i, h) && !frontier.has(i)) frontier.set(i, clearingScore(world, i, fear)); };
    const seeds = [];
    for (const id of h.parcels) for (const i of world.parcels[id].cells) seeds.push(i);
    if (!seeds.length && h.house >= 0) seeds.push(world.houses[h.house].cell);
    for (const i of seeds) { const n = neighbours4(world, i, out); for (let k = 0; k < n; k++) push(out[k]); }
    if (!frontier.size && h.house >= 0) {
      // Hemmed in by neighbours' fields: start a new field on the nearest free ground.
      const hx = world.houses[h.house].cell % world.width, hy = (world.houses[h.house].cell / world.width) | 0;
      let best = -1, bestScore = -1e9;
      for (let i = 0; i < world.size; i++) {
        if (!canClear(world, i, h)) continue;
        const d = Math.abs(i % world.width - hx) + Math.abs(((i / world.width) | 0) - hy);
        if (d > 40) continue;
        const score = clearingScore(world, i, fear) - d * 2.5;
        if (score > bestScore) { bestScore = score; best = i; }
      }
      if (best >= 0) frontier.set(best, clearingScore(world, best, fear));
    }
    const taken = [];
    while (want > 0 && frontier.size) {
      let best = -1, bestScore = -1e9;
      for (const [i, s] of frontier) if (s > bestScore || (s === bestScore && i < best)) { best = i; bestScore = s; }
      frontier.delete(best);
      if (bestScore < -25) break;
      taken.push(best); want--;
      const n = neighbours4(world, best, out);
      for (let k = 0; k < n; k++) if (!taken.includes(out[k])) push(out[k]);
    }
    if (!taken.length) continue;
    const slope = taken.filter((i) => !world.floor[i]).length * 2 >= taken.length;
    const steep = taken.some((i) => !world.floor[i] && slopeAt(world, i) >= 85);
    const drained = taken.filter((i) => world.cover[i] === COVER.MARSH).length;
    const head = person(world, h.head);
    let event = null;
    if (!world.founding && (taken.length >= 3 || slope)) {
      const causes = [h.origin >= 0 && world.year - (h.originYear || 0) < 15 ? h.origin : null, recent(world, 'holdings-small', 15), drained * 2 >= taken.length && world.techniques.drains ? world.techniques.drains.event : null];
      event = note(world, 'clearing', { hh: h.id, who: head ? head.id : -1, cells: taken.length, slope, steep, drained, cell: taken[0] }, causes);
      h.lastClearing = event.id;
    }
    for (const i of taken) {
      world.cover[i] = COVER.FALLOW; world.age[i] = 0; world.timber[i] = 0;
      if (world.parcel[i] >= 0) {
        const old = world.parcels[world.parcel[i]];
        old.cells = old.cells.filter((c) => c !== i);
      }
      world.clearedBy[i] = event ? event.id : h.lastClearing;
    }
    // Join the new ground to a field it touches, or make a new field of it.
    let joined = null;
    for (const i of taken) {
      const n = neighbours4(world, i, out);
      for (let k = 0; k < n && !joined; k++) {
        const p = world.parcel[out[k]];
        if (p >= 0 && world.parcels[p].hh === h.id && world.parcels[p].slope === slope && !taken.includes(out[k])) joined = world.parcels[p];
      }
      if (joined) break;
    }
    if (joined && joined.cells.length < 60) { for (const i of taken) { joined.cells.push(i); world.parcel[i] = joined.id; } }
    else { const parcel = newParcel(world, h.id, taken, slope); parcel.clearing = event ? event.id : -1; if (event) event.parcel = parcel.id; }
    h.cleared += taken.length;
    void rng;
  }
}

// Seed time. A house that ate its seed corn in the hungry winter has to find seed before it can sow: out of what
// it has left, with what coin it has, from the common store if there is one, and then from a neighbour it is on
// terms with, who wants a third as much again back at harvest. What it cannot find stays unsown.
function seedTime(world, households) {
  const eaten = world.seedEaten || null;
  world.seedEaten = null;
  const store = work(world, 'granary');
  const price = world.outside.price * (world.ways.rail ? 0.85 : 1);
  const clerk = world.clerkEvent >= 0 ? world.events[world.clerkEvent] : null;
  let fromStore = 0, storeHouses = 0, bareCells = 0, lordKg = 0, lordHouses = 0;
  const bare = [];
  for (const h of households) {
    h.sowLimit = -1;
    if (!(h.seedGone > 0)) continue;
    let lack = h.seedGone;
    h.seedGone = 0;
    const own = Math.min(lack, h.grain);
    h.grain -= own; lack -= own;
    if (lack > 0 && h.coin > 0) {
      const cost = (1.25 * price) / (12 * world.access);
      const kg = Math.min(lack, h.coin / cost);
      h.coin -= kg * cost; lack -= kg;
    }
    if (lack > 0 && store && store.grain > 0) {
      const kg = Math.min(lack, store.grain);
      store.grain -= kg; store.given += kg; lack -= kg; fromStore += kg; storeHouses++;
    }
    if (lack >= SEED) {
      const lenders = households.filter((l) => l.id !== h.id && l.grain - l.need * 0.3 >= SEED * 2 && grudgeLevel(world, l.id, h.id) < 3)
        .sort((a, b) => (b.grain - b.need * 0.3) - (a.grain - a.need * 0.3) || a.id - b.id);
      for (const lender of lenders) {
        if (lack < SEED) break;
        const kg = Math.min(lack, lender.grain - lender.need * 0.3);
        lender.grain -= kg; lack -= kg;
        let debt = h.debts.find((d) => d.to === lender.id);
        if (!debt) { debt = { to: lender.id, kg: 0, year: world.year, event: null }; h.debts.push(debt); }
        debt.kg += kg * SEED_BACK;
        debt.seed = true;
        if (kg >= SEED * 4) {
          const event = note(world, 'seed-lent', { hh: h.id, to: lender.id, cells: Math.round(kg / SEED), who: [h.head, lender.head] }, [eaten]);
          if (!debt.event) debt.event = event;
        }
      }
    }
    // Once the lord keeps a clerk in reach his steward will see a holding sown, for the sake of his own dues:
    // seed now, half as much again back off the threshing floor before anyone else is paid.
    if (lack >= SEED && clerk) {
      h.seedDue = (h.seedDue || 0) + lack * SEED_LORD;
      lordKg += lack; lordHouses++; lack = 0;
    }
    if (lack >= SEED) {
      const cells = Math.ceil(lack / SEED);
      h.sowLimit = Math.max(0, (h.cropped || 0) - cells);
      bareCells += cells; bare.push(h.head);
    }
  }
  if (storeHouses) note(world, 'seed-store', { houses: storeHouses, cells: Math.round(fromStore / SEED) }, [eaten, store.event]);
  if (lordHouses) note(world, 'seed-lord', { houses: lordHouses, cells: Math.round(lordKg / SEED) }, [eaten, clerk]);
  if (bareCells >= 3) note(world, 'unsown', { houses: bare.length, cells: bareCells, who: bare.slice(0, 3) }, [eaten]);
}

export function harvest(world) {
  const rng = stream(world, 'harvest', world.year);
  const w = world.weather;
  const households = activeHouseholds(world);
  seedTime(world, households);
  const mill = work(world, 'mill');
  const miller = mill && mill.hh >= 0 && world.households[mill.hh].alive ? world.households[mill.hh] : null;
  // In a dry summer the river will not turn the wheel for weeks on end, and the hand querns come out again.
  const idle = mill && w.drought && w.dry >= 20;
  if (idle) note(world, 'mill-idle', { weeks: Math.min(16, 3 + (w.dry >> 1)), who: miller ? miller.head : -1 }, [w.events.drought]);
  // The hunger stone showing, and people still knowing what it means: grain is bought and sheep are sold before
  // the price turns, not after.
  const warned = !!(world.stoneSeen && world.stoneSeen.known);
  const out = [0, 0, 0, 0];
  const floodInSeason = w.floodMonth >= 1 && w.floodMonth <= 6;
  let totalNeed = 0, totalGross = 0, floodLoss = 0, tolls = 0;
  const drowned = [];       // sown cells the water took this year
  const price = world.outside.price * (world.ways.rail ? 0.85 : 1), access = world.access;     // grain from far off comes in by rail

  // What a sown cell gives this year, and what the cropping takes out of the ground.
  const reap = (i, h, wf, cycle, manure) => {
    const c = world.cover[i];
    if (c !== COVER.ARABLE) { world.cover[i] = COVER.ARABLE; world.age[i] = 0; }
    let y = 62 * (world.fert[i] / 78) * wf * (world.floor[i] ? 1 : h.tech.terraces ? 0.93 : 0.85);
    // Potatoes do best where grain does worst; in a blight year they rot in the ground.
    if (h.tech.potato) y *= world.outside.blight ? 0.45 : !world.floor[i] || world.fert[i] < 60 ? 1.5 : world.wet[i] >= 2 && !h.tech.drains ? 0.9 : 1.12;   // they rot in sodden ground
    let lost = 0;
    const depth = world.flooded[i];
    if (depth >= (h.tech.drains ? 6 : 3) && floodInSeason) {
      const loss = w.floodMonth <= 1 && depth < 10 ? 0.5 : 1;
      lost = y * loss; y -= lost;
      drowned.push(i);
    }
    if (world.wild && world.wild.deerPressure > 0.8 && !h.tech.hedges) {
      const n = neighbours4(world, i, out);
      for (let k = 0; k < n; k++) if (isWooded(world.cover[out[k]])) { y *= 0.86; break; }
    }
    world.fert[i] = Math.max(18, world.fert[i] - (cycle === 3 ? 2.3 : 3) - (world.floor[i] ? 0 : h.tech.terraces ? 1 : 2.5) + manure * 0.5);
    floodLoss += lost;
    return y;
  };
  const rest = (i, manure) => {
    if (world.cover[i] !== COVER.FALLOW) { world.cover[i] = COVER.FALLOW; world.age[i] = 0; }
    world.fert[i] = Math.min(100, world.fert[i] + 4.5 + manure);
  };

  // Each house works its own land first, as far as its hands go.
  const offers = [];
  for (const h of households) {
    const cycle = cycleOf(h);
    const capacity = hands(world, h) * CELLS_PER_HAND * (mill ? (idle ? 1.03 : 1.08) : 1) * (h.stockWood ? 0.96 : 1) * share(world, h);
    // A high valley has a shorter summer.
    let wf = (1 - 0.1 * Math.max(0, -w.growing) + 0.04 * Math.max(0, Math.min(1, w.growing))) * (1 - (world.make.high - 0.3) * 0.1);
    if (w.lateFrost) wf *= h.sowLate ? 0.95 : 0.66; else if (h.sowLate) wf *= 0.93;
    if (w.drought) wf *= h.hardy ? 0.88 : 0.62; else if (h.hardy) wf *= 0.91;
    if (w.wetHarvest) wf *= 0.82;
    let cropped = 0, gross = 0, tilled = 0;
    const manure =Math.min(1.5, h.sheep / Math.max(8, landOf(world, h)) * 6) + (h.tech.legumes ? (h.tech.threeField ? 2 : 1.2) : 0);   // beans in the resting ground feed it
    for (const id of h.parcels) {
      const parcel = world.parcels[id];
      for (const i of parcel.cells) {
        const c = world.cover[i];
        if (c === COVER.RIVER) continue;
        if (c === COVER.BARE && world.fert[i] < 25) { world.fert[i] += 1; continue; }
        const phase = (i * 7 + parcel.id) % cycle;
        const sown = cycle === 3 ? (phase + world.year) % 3 !== 0 : (phase + world.year) % 2 === 0;
        // Ground that keeps going under in the growing season is given up to grass.
        const avoid = world.wet[i] >= 4 && !h.tech.drains;
        if (avoid) {
          if (c !== COVER.MEADOW) { world.cover[i] = COVER.MEADOW; world.age[i] = 0; }
          world.fert[i] = Math.min(100, world.fert[i] + 2);
          continue;
        }
        tilled++;
        if (!sown) { rest(i, manure); continue; }
        // No seed for it: the ground rests another year whether it is its turn or not.
        if (h.sowLimit >= 0 && cropped >= h.sowLimit) { rest(i, manure); continue; }
        if (cropped >= capacity) { offers.push({ i, h, wf, cycle, manure }); continue; }
        cropped++;
        gross += reap(i, h, wf, cycle, manure);
      }
    }
    h.cropped = cropped; h.tilled = tilled; h.gross = gross; h.spare = Math.max(0, capacity - cropped); h.shareIn = 0; h.shareOut = 0; h.seedOut = 0;
    h.need = mouths(world, h) * NEED;
  }
  // How sodden the floor is: ground that goes under in the growing season stays wet for years, held or not.
  for (let i = 0; i < world.size; i++) {
    if (!world.floor[i]) continue;
    if (world.flooded[i] >= 3 && floodInSeason) world.wet[i] = Math.min(12, world.wet[i] + (w.stage < 28 ? 4 : 1));
    else if (world.wet[i] > 0) world.wet[i]--;
  }

  // Land with no hands to work it is let on shares to those with hands and too little land:
  // half the crop to the one who works it, half to the one who owns it.
  const workers = households.filter((h) => h.spare >= 1);
  let shared = 0;
  for (const offer of offers) {
    let best = null, bestWant = 0;
    for (const h of workers) {
      if (h.spare < 1 || h.id === offer.h.id || grudgeLevel(world, h.id, offer.h.id) >= 3) continue;
      const want = 1.6 - (h.grain * 0.5 + h.gross * 0.7 + h.shareIn) / Math.max(1, h.need);
      if (want > bestWant) { bestWant = want; best = h; }
    }
    if (!best) { rest(offer.i, offer.manure); continue; }
    const y = reap(offer.i, offer.h, offer.wf, offer.cycle, offer.manure);
    best.spare -= 1; best.shareIn += y * 0.5;
    offer.h.shareOut += y * 0.5; offer.h.seedOut += 1; offer.h.gross += y * 0.5;
    best.landlord = offer.h.id;
    shared++;
  }
  world.sharedCells = shared;

  for (const h of households) {
    // The lord and the church take their part of the whole crop from whoever owns the ground.
    // Owed in coin, the dues take more grain when grain is cheap and less when it is dear.
    const dues = (h.gross + h.shareOut) * (0.08 + world.outside.tax + (world.outside.war ? 0.04 : 0) + (world.rent || 0) * RENT_STEP) * (world.ways.moneyRent ? 1 / price : 1);
    const toll = miller && miller.id !== h.id ? (h.gross + h.shareIn) * (idle ? 0.025 : 0.04) : 0;
    tolls += toll;
    const net = h.gross + h.shareIn - (h.cropped + h.seedOut) * SEED - dues - toll - (h.seedDue || 0);
    h.seedDue = 0;
    h.grain = h.grain * 0.92 + net;
    h.net = net;
    totalNeed += h.need; totalGross += h.gross + h.shareIn;
    h.score = 0.7 * h.score + 0.3 * (net / Math.max(1, h.need));

    // The flock.
    const pasture = world.pasture || { capacity: 0, sheep: 0 };
    const crowded = pasture.sheep > pasture.capacity;
    if (h.sheep > 0) {
      h.coin += h.sheep * 0.8 * price * access * (h.tech.spinning && !world.ways.cheapCloth ? 1.5 : 1);
      h.sheep = Math.round(h.sheep * (crowded ? 0.9 : 1.2));
      // With the flocks on the moor all summer the meadows by the village can be mown for the winter.
      if (w.harshWinter) h.sheep = Math.round(h.sheep * (world.trades && world.trades.shieling ? 0.95 : 0.88));
    } else if (h.coin > 12 && !crowded) { h.sheep = 2; h.coin -= 10; }
    let cap = Math.round(hands(world, h) * (world.trades && world.trades.shieling ? 12 : 9));      // one herd for the whole village in summer
    if (world.rules.stint) cap = Math.min(cap, Math.max(2, Math.floor(pasture.capacity / Math.max(1, households.length))));
    if (h.sheep > cap) { h.coin += (h.sheep - cap) * 6 * price * access; h.sheep = cap; }
  }
  if (miller) miller.grain += tolls;
  // What a cell of ploughland gives, sown or resting, taken over many years, against what it gave the first
  // settlers. Resting a third of the ground instead of half counts here, as a better crop does: it is how many
  // mouths a holding can feed that people marry, stay or leave by.
  const croppedAll = households.reduce((sum, h) => sum + (h.tilled || 0), 0);
  if (croppedAll > 20) world.yieldCell = world.yieldCell ? world.yieldCell * 0.95 + (totalGross / croppedAll) * 0.05 : totalGross / croppedAll;
  if (world.year <= 25 || !world.yieldBase) world.yieldBase = world.yieldCell || 44;
  world.plenty = Math.max(1, Math.min(2.4, (world.yieldCell || world.yieldBase) / world.yieldBase));

  // First reckoning of who is short, before anyone helps anyone.
  let shortTotal = 0, sheepSold = 0;
  for (const h of households) {
    h.short = Math.max(0, h.need - h.grain);
    // Buy with coin, then sell sheep.
    if (h.short > 0 && h.coin > 0) {
      const cost = ((warned ? 1 : 1.25) * price) / (12 * access);
      const kg = Math.min(h.short, h.coin / cost);
      h.coin -= kg * cost; h.grain += kg; h.short -= kg;
    }
    while (h.short > 20 && h.sheep > 0) { h.sheep--; sheepSold++; const kg = Math.min(h.short, (warned ? 78 : 60) * access); h.grain += kg; h.short -= kg; }
    shortTotal += h.short;
  }
  // How short the village is before neighbours help, and how short it will still be after.
  const strain = totalNeed ? shortTotal / totalNeed : 0;
  let spareTotal = 0;
  for (const h of households) spareTotal += Math.max(0, h.grain - h.need * 1.35);
  const store = work(world, 'granary');
  if (store) spareTotal += store.grain;
  // What the weir can spare, where there is one; and in a short year what the woods can, deer by deer.
  let fish = (world.fish || 0) + venison(world, households, shortTotal, totalNeed);
  spareTotal += fish;
  const lack = totalNeed ? Math.max(0, shortTotal - spareTotal) / totalNeed : 0;
  // The year's reckoning, kept for whoever wants figures: it decides nothing.
  world.harvest = { drowned, gross: totalGross, need: totalNeed, strain, lack, short: households.filter((h) => h.short > 0).length, houses: households.length, weather: (w.lateFrost ? 1 : 0) + (w.drought ? 1 : 0) + (w.wetHarvest ? 1 : 0) };
  world.hungerEvent = null;
  if (lack > 0.03 || strain > 0.22) {
    const taxEvent = world.outside.tax >= 0.14 ? recent(world, 'tax-change', 8) : null;
    const causes = [w.events.lateFrost, w.events.drought, w.events.wetHarvest, floodLoss > totalGross * 0.08 ? w.flood : null,
      taxEvent, (world.rent || 0) >= 2 ? recent(world, 'rent-raised', 20) : null, recent(world, 'holdings-small', 15), recent(world, 'landslide', 1, (e) => e.cells >= 20), recent(world, 'levy', 3), recent(world, 'granary-sold', 5),
      world.outside.blight && households.some((h) => h.tech.potato) ? world.outside.blightEvent : null];
    world.hungerEvent = note(world, lack > 0.14 ? 'famine' : 'dearth', { lack: Math.round(Math.max(lack, strain) * 100), households: households.filter((h) => h.short > 0).length, sheep: sheepSold }, causes);
  } else if (totalGross > totalNeed * 2.1 && !recent(world, 'good-harvest', 12)) {
    note(world, 'good-harvest', {}, []);
  }
  // What the stone's showing came to this year: hunger all the same, or a winter got through.
  if (world.stoneSeen) { world.stoneSeen.hungry = !!world.hungerEvent; world.stoneSeen.strain = Math.round(strain * 100); world.stoneSeen.sheep = sheepSold; }

  // Fish goes first to the houses that are short: it will not keep.
  if (fish > 0 && shortTotal > 0) {
    for (const h of [...households].sort((a, b) => b.short - a.short || a.id - b.id)) {
      if (h.short <= 0 || fish <= 0) continue;
      const kg = Math.min(h.short, fish);
      h.grain += kg; h.short -= kg; fish -= kg;
    }
  }
  // The common store is opened before anyone has to borrow.
  if (store && store.grain > 0 && shortTotal > 0) {
    for (const h of [...households].sort((a, b) => b.short / Math.max(1, b.need) - a.short / Math.max(1, a.need) || a.id - b.id)) {
      if (h.short <= 0 || store.grain <= 0) continue;
      const kg = Math.min(h.short, store.grain);
      h.grain += kg; h.short -= kg; store.grain -= kg; store.given += kg; store.fed++;
    }
  }
  // Neighbours lend to neighbours they are on terms with.
  const sharing = world.customs.find((c) => c.kind === 'first-loaf' && c.alive && c.strength >= 40);
  const lenders = households.filter((h) => h.grain > h.need * 1.45).sort((a, b) => (b.grain - b.need) - (a.grain - a.need) || a.id - b.id);
  for (const h of households) {
    if (h.short <= 20) continue;
    for (const lender of lenders) {
      if (h.short <= 20) break;
      if (lender.id === h.id || grudgeLevel(world, lender.id, h.id) >= 3) continue;
      const spare = lender.grain - lender.need * (sharing ? 1.15 : 1.35);
      if (spare < 40) continue;
      const kg = Math.min(spare, h.short);
      lender.grain -= kg; h.grain += kg; h.short -= kg;
      if (sharing) continue;            // given, not lent
      let debt = h.debts.find((d) => d.to === lender.id);
      if (!debt) {
        debt = { to: lender.id, kg: 0, year: world.year, event: null };
        h.debts.push(debt);
      }
      debt.kg += kg;
      if (!debt.event && debt.kg >= 180) {
        debt.event = note(world, 'debt', { hh: h.id, to: lender.id, kg: Math.round(debt.kg), who: [h.head, lender.head] }, [world.hungerEvent]);
      }
    }
  }
  // A house still short after all that eats what it had put by to sow.
  let seedHouses = 0, seedCells = 0;
  const ate = [];
  for (const h of households) {
    if (h.short <= 20) continue;
    // Not all of it: most is not touched while anyone in the house can still stand.
    const kg = Math.min(h.short, (h.cropped + h.seedOut) * SEED * SEED_EATEN);
    if (kg < SEED * 2) continue;
    // Nobody does it two winters running: a house that has been through one spring without seed keeps it.
    if (h.seedAte >= world.year - 1) continue;
    h.seedAte = world.year;
    h.grain += kg; h.short -= kg; h.seedGone = kg;
    seedHouses++; seedCells += Math.round(kg / SEED); ate.push(h.head);
  }
  if (seedHouses) world.seedEaten = note(world, 'seed-eaten', { houses: seedHouses, cells: seedCells, who: ate.slice(0, 3) }, [world.hungerEvent]);
  for (const h of households) {
    h.hunger = h.need > 0 ? Math.min(1, Math.max(0, 1 - h.short / h.need)) : 1;
    h.grain = Math.max(0, h.grain - h.need);
    // Pay what is owed, or lose the land.
    for (const debt of [...h.debts]) {
      const lender = world.households[debt.to];
      if (!lender.alive) { h.debts = h.debts.filter((d) => d !== debt); continue; }
      const reserve = h.need * 0.35;
      if (h.grain > reserve) {
        const pay = Math.min(debt.kg, h.grain - reserve);
        h.grain -= pay; lender.grain += pay; debt.kg -= pay;
      }
      if (debt.kg < 5) { h.debts = h.debts.filter((d) => d !== debt); continue; }
      debt.kg *= 1.08;
      if (world.year - debt.year >= 4 && debt.kg > h.need * 1.4 && h.parcels.length && (h.lastSeized || -99) < world.year - 15) {
        h.lastSeized = world.year;
        const parcels = h.parcels.map((id) => world.parcels[id]).sort((a, b) => b.cells.length - a.cells.length || a.id - b.id);
        // Land to the value of the debt: a whole small field, or a piece cut from a large one.
        const want = Math.max(4, Math.min(40, Math.round(debt.kg / 30)));
        let parcel = parcels.filter((p) => p.cells.length <= want * 1.5).sort((a, b) => b.cells.length - a.cells.length || a.id - b.id)[0];
        if (!parcel) {
          const big = parcels[0];
          const cut = big.cells.slice(-want);
          big.cells = big.cells.slice(0, -want);
          parcel = newParcel(world, -1, cut, big.slope);
        }
        if (!parcel.cells.length) { h.debts = h.debts.filter((d) => d !== debt); continue; }
        giveParcel(world, parcel, lender);
        const event = note(world, 'land-seized', debt.seed ? { from: h.id, to: lender.id, cells: parcel.cells.length, parcel: parcel.id, who: [h.head, lender.head], left: landOf(world, h), seed: true }
          : { from: h.id, to: lender.id, cells: parcel.cells.length, parcel: parcel.id, who: [h.head, lender.head], left: landOf(world, h) }, [debt.event, world.hungerEvent]);
        h.seizure = event;
        addGrudge(world, h.id, lender.id, 2.6, event);
        h.debts = h.debts.filter((d) => d !== debt);
      }
    }
    // Sell what will not keep.
    const reserve = h.need * 1.05;
    if (h.grain > reserve) {
      const sell = (h.grain - reserve) * 0.85;
      h.grain -= sell; h.coin += (sell / 12) * price * access;
    }
    // Salt, iron and cloth: most of the coin goes back down the valley.
    h.coin *= 0.82;
  }

  // Are the holdings getting too small to live on?
  const perMouth = households.map((h) => landOf(world, h) / Math.max(1, mouths(world, h))).sort((a, b) => a - b);
  const median = perMouth.length ? perMouth[perMouth.length >> 1] : 99;
  world.landPerMouth = median;
  // A quarter of the houses on little land and living thin, after holdings have been divided.
  const lowLand = perMouth.length ? perMouth[(perMouth.length - 1) >> 2] : 99;
  const living = households.map((h) => h.score).sort((a, b) => a - b);
  const lowLiving = living.length ? living[(living.length - 1) >> 2] : 9;
  const splits = allRecent(world, ['inheritance'], 30).filter((e) => e.split).slice(-3);
  if (lowLand < 17 / world.plenty && lowLiving < 1 && splits.length >= 2 && households.length >= 6 && !recent(world, 'holdings-small', 30)) {
    note(world, 'holdings-small', { median: Math.round(median * 10) / 10 }, splits);
  }
  world.yearStats.lack = lack;
  reviewRent(world, households);
  void rng;
}

// The river has moved: fields are lost to it on one bank and new ground is left on the other.
// When one house comes to hold a third of the valley's land, and then half of it, people say so.
export function stepHoldings(world) {
  const houses = activeHouseholds(world);
  if (houses.length < 6) return;
  let total = 0, most = 0, top = null;
  for (const h of houses) { const n = landOf(world, h); total += n; if (n > most) { most = n; top = h; } }
  if (!total || !top) return;
  const share = most / total, mark = share >= 0.5 ? 2 : share >= 0.34 ? 1 : 0;
  const state = world.engrossed || (world.engrossed = { mark: 0, year: -99 });
  if (mark > state.mark || (mark > 0 && world.year - state.year >= 40)) {
    const how = allRecent(world, ['land-seized'], 30).filter((e) => e.to === top.id).slice(-3);
    note(world, 'land-engrossed', { hh: top.id, who: top.head, share: Math.round(share * 100), half: mark === 2, houses: houses.length }, how);
    state.mark = mark; state.year = world.year;
  } else if (share < 0.25) state.mark = 0;
  // Land let on shares is as old as the village, but the year it becomes a fifth of all that is sown is worth a line.
  const shared = world.sharedCells || 0;
  let sown = shared;
  for (const h of houses) sown += h.cropped || 0;
  const letting = world.letting || (world.letting = { year: -99 });
  if (shared >= 40 && shared * 5 >= sown && world.year - letting.year >= 60) {
    note(world, 'sharecropping', { cells: shared, who: top.head }, [recent(world, 'land-engrossed', 30)]);
    letting.year = world.year;
  }
}

export function riverTakes(world, lost) {
  const byHouse = new Map();
  for (const { cell, parcel } of lost) {
    if (parcel < 0) continue;
    const p = world.parcels[parcel];
    p.cells = p.cells.filter((c) => c !== cell);
    world.parcel[cell] = -1;
    if (p.hh >= 0) byHouse.set(p.hh, (byHouse.get(p.hh) || 0) + 1);
  }
  for (const [hh, cells] of byHouse) {
    const h = world.households[hh];
    h.riverLoss = (h.riverLoss || 0) + cells;
    if (h.riverLoss >= Math.min(30, Math.max(12, landOf(world, h) * 0.22))) {
      note(world, 'land-lost', { hh, cells: h.riverLoss, who: h.head, share: h.riverLoss / Math.max(1, h.riverLoss + landOf(world, h)) }, [world.weather.flood]);
      h.riverLoss = 0;
    }
  }
}

export function claimNewLand(world, gained, cause) {
  if (gained.length < 2) return;
  const out = [0, 0, 0, 0];
  const touch = new Map();
  const near = new Map();
  for (const i of gained) {
    const n = neighbours4(world, i, out);
    for (let k = 0; k < n; k++) {
      const p = world.parcel[out[k]];
      if (p < 0) continue;
      const hh = world.parcels[p].hh;
      if (hh < 0 || !world.households[hh].alive) continue;
      touch.set(hh, (touch.get(hh) || 0) + 1);
      if (!near.has(hh)) near.set(hh, world.parcels[p]);
    }
  }
  if (!touch.size) return;
  const ranked = [...touch].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const winner = ranked[0][0];
  world.newLand = (world.newLand || 0) + gained.length;
  if (ranked.length >= 2 && gained.length >= 3 && !world.rules.alluvion) {
    world.newLandClaims.push({ a: ranked[0][0], b: ranked[1][0], event: cause, cells: gained.length });
  }
  const parcel = near.get(winner);
  for (const i of gained) {
    if (world.parcel[i] >= 0 || world.cover[i] !== COVER.BARE) continue;
    parcel.cells.push(i); world.parcel[i] = parcel.id; world.cover[i] = COVER.FALLOW;
  }
}
