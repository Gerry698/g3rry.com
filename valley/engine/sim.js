// The founding, the world outside, and the order of a year.
import { stream } from './rng.js';
import { COVER, createWorld, axisY, activeHouseholds } from './world.js';
import { note, recent } from './ledger.js';
import { stepClimate, stepFlood, stepLandslides, migrateRiver, rasterRiver, stepOxbows, riverBefore } from './land.js';
import { stepCover, stepWildfire } from './cover.js';
import { initLanguage } from './language.js';
import { addPerson, addHousehold, present, ageOf, mouths, leave, arrive, stepDeaths, stepBirths, stepMarriages,
  stepSuccession, stepMigration, stepSociety, landOf, stepFission } from './people.js';
import { spring, harvest, riverTakes, claimNewLand, stepHoldings } from './economy.js';
import { computeReach, placeHouse, floodDamage, slideDamage, fires, stepWorks, riverMoved, stepPaths, chooseFord } from './built.js';
import { stepCulture, coinPlace, lowWater } from './culture.js';
import { compileYear } from './annals.js';
import { initOutside, stepArrivals, stepTrust, stepWars, carry, bring } from './outside.js';
import { stepTrades } from './trades.js';
import { stepBank } from './bank.js';

const newYearStats = () => ({ births: 0, deaths: 0, by: {}, marriages: 0, splits: 0, left: 0, arrived: 0, disputes: 0, lack: 0, paths: 0 });

export function found(seed, options = {}) {
  const world = createWorld(seed, options);
  const standing = options.decrees || [];
  const rng = stream(world, 'founding');
  rasterRiver(world);
  riverBefore(world, 300);
  initLanguage(world);
  Object.assign(world, {
    grudges: new Map(), pendingSuccession: [], newLandClaims: [], strayDisputes: [], newLandDisputes: [],
    headman: -1, ease: 2, yearStats: newYearStats(), outsideNow: {}, hungerEvent: null, floodMemory: 0, access: 0.62,
    wet: new Uint8Array(world.size), occupied: new Set(), decrees: [], forced: null, founded: 0, bell: 0, villageFire: null, returns: [], founding: true, dead: 0,
  });
  initOutside(world);
  world.rules = { inheritance: { kind: 'partible', event: null, since: 0 }, stint: null, woodBan: null, alluvion: null, surnames: null };

  // The settlers take the widest stretch of terrace on the north bank.
  const { width, height } = world;
  let bestX = Math.round(width * 0.5), bestCount = -1;
  const terrace = (x, y) => { const i = y * width + x; return world.floor[i] && world.rel[i] >= 38 && world.rel[i] <= 62 && y < axisY(world, x); };
  for (let x = Math.round(width * 0.32); x < Math.round(width * 0.7); x++) {
    let count = 0;
    for (let dx = -8; dx <= 8; dx++) for (let y = 0; y < height; y++) if (terrace(x + dx, y)) count++;
    if (count > bestCount) { bestCount = count; bestX = x; }
  }
  let centre = -1;
  for (let y = height - 1; y >= 0; y--) if (terrace(bestX, y) && world.rel[y * width + bestX] >= 41) { centre = y * width + bestX; break; }
  if (centre < 0) for (let y = 0; y < height; y++) if (terrace(bestX, y)) centre = y * width + bestX;
  world.centre = centre;
  // The way out of the valley leaves along the south bank at the eastern end.
  world.exit = -1;
  for (let y = Math.ceil(axisY(world, width - 2)); y < height; y++) {
    const i = y * width + width - 2;
    if (world.floor[i] && world.rel[i] >= 36) { world.exit = i; break; }
  }
  if (world.exit < 0) world.exit = (height - 8) * width + width - 2;

  const count = options.households || 12;
  for (let k = 0; k < count; k++) {
    const h = addHousehold(world, null);
    const man = addPerson(world, rng, { sex: 'm', born: -22 - rng.int(15), hh: h.id });
    const wife = addPerson(world, rng, { sex: 'f', born: -19 - rng.int(13), hh: h.id });
    man.spouse = wife.id; wife.spouse = man.id; h.head = man.id;
    const kids = rng.int(4);
    for (let c = 0; c < kids; c++) addPerson(world, rng, { sex: rng.chance(0.5) ? 'm' : 'f', born: -1 - rng.int(10), mother: wife.id, father: man.id, hh: h.id });
    h.grain = mouths(world, h) * 235 * 1.4; h.sheep = 3 + rng.int(4); h.coin = 8 + rng.int(8);
    placeHouse(world, h, centre, rng);
  }
  world.weather = { signals: {}, events: {}, stage: 10, flood: null };
  computeReach(world);
  for (let round = 0; round < 9; round++) spring(world);
  world.works.push({ id: world.works.length, kind: 'ford', cell: chooseFord(world), built: 0, alive: true, place: -1 });
  world.founding = false;

  world.settlers = world.people.length; world.peopleMark = 0; world.settlersGone = false;
  const first = note(world, 'founding', { households: count, people: world.people.length });
  world.village = coinPlace(world, 'village', centre, rng.chance(0.5) ? ['new', 'stead'] : ['high', 'stead'], first).id;
  world.riverName = coinPlace(world, 'river', -1, rng.chance(0.5) ? ['cold', 'water'] : ['long', 'river'], first).id;
  for (const d of standing) decree(world, d);
  world.annals.push({ year: 0, lines: compileYear(world, 0) });
  return world;
}

function stepOutside(world) {
  const rng = stream(world, 'outside', world.year);
  const out = world.outside, now = (world.outsideNow = {});
  stepWars(world);
  if (out.priceUntil && world.year > out.priceUntil) { out.price = 1; out.priceUntil = 0; }
  if (!out.priceUntil && rng.chance(1 / 15)) {
    out.price = Math.round((0.65 + rng.float() * 0.9) * 100) / 100; out.priceUntil = world.year + 3 + rng.int(4);
    if (world.ways.rail) out.price = Math.round((1 + (out.price - 1) * 0.5) * 100) / 100;      // grain comes and goes by rail
    note(world, 'price-shock', { price: out.price });
  }
  if (rng.chance(1 / 20)) {
    const tax = Math.round((0.05 + rng.float() * 0.12) * 100) / 100;
    if (Math.abs(tax - out.tax) >= 0.03) { note(world, 'tax-change', { tax, up: tax > out.tax }); out.tax = tax; }
  }
  if (world.year > 12 && rng.chance(out.war ? 1 / 5 : 1 / 32)) {
    const men = world.people.filter((p) => present(p) && p.sex === 'm' && ageOf(world, p) >= 18 && ageOf(world, p) <= 35 && world.households[p.hh].head !== p.id);
    const taken = men.filter(() => rng.chance(0.35)).slice(0, 5);
    if (taken.length) {
      const event = note(world, 'levy', { n: taken.length, who: taken[0].id, war: !!out.war }, [out.war]);
      for (const p of taken) { leave(world, p, 'levied'); if (rng.chance(0.4)) world.returns.push({ id: p.id, year: world.year + 3 + rng.int(4) }); }
      now.levy = event;
    }
  }
  for (const back of world.returns.filter((r) => r.year === world.year)) {
    const p = world.people[back.id], h = world.households[p.hh];
    if (h.alive && p.died < 0) {
      p.left = -1; p.how = null; h.members.push(p.id);
      if (back.town) h.coin += 20;
      // A child sent into service in a hungry year comes back grown, with a little saved and what was seen outside.
      let event = null;
      if (back.service !== undefined) {
        h.coin += 8;
        event = note(world, 'service-return', { who: p.id, hh: h.id, years: world.year - world.events[back.service].y, age: world.year - p.born }, [back.service]);
      }
      carry(world, h, 'returner', event);
    }
  }
  // A road that goes on over the pass carries more than one that ends at the village: strangers, wares, sickness.
  const through = world.make.through;
  if (world.year > 8 && rng.chance(!out.road ? 1 / 60 : (world.trades && world.trades.market ? 1 / 38 : 1 / 45) * (through ? 1.3 : 0.8))) {
    // Those who lived through the last sickness do not take the next one as hard.
    now.epidemic = { severity: (0.05 + rng.float() * 0.15) * (recent(world, 'epidemic-deaths', 18) ? 0.35 : 1), event: note(world, 'epidemic', { road: out.road }, [out.road ? out.roadEvent : null]) };
  }
  if (!out.road && world.year > (through ? 70 : 110) && rng.chance(through ? 1 / 50 : 1 / 90)) { out.road = true; out.roadEvent = note(world, 'road', { through }); }
  if (!world.rules.surnames && world.year > 70 && rng.chance(1 / 50)) now.clerk = note(world, 'clerk', {});
  const households = activeHouseholds(world).length;
  if (rng.chance(world.trades && world.trades.inn ? 1 / 8 : !out.road ? 1 / 20 : through ? 1 / 10 : 1 / 14) && households < 60 && (world.landPerMouth === undefined || world.landPerMouth > 19 / (world.plenty || 1)) && world.ease > 1.3) {
    const event = note(world, 'strangers', {});
    arrive(world, rng, [event], rng.chance(0.7));
  } else {
    let empty = 0;
    for (const parcel of world.parcels) if (parcel.hh < 0) empty += parcel.cells.length;
    if (empty >= 30 && rng.chance(0.25)) {
      arrive(world, rng, [recent(world, 'household-ended', 8), recent(world, 'epidemic-deaths', 8), recent(world, 'famine', 8)], rng.chance(0.3), 'land');
    }
  }
  stepArrivals(world);
}

// ---------------------------------------------------------------------------------------------
// Decrees: the one way the valley's history can be bent from above. A decree is dated, takes effect
// at the start of its year, and enters the ledger as something that came from outside the valley,
// so everything that follows from it can still be traced. The history is a function of the seed and
// the list of decrees, in order; nothing else.
export const DECREES = {
  flood: 'the river rises: stage in decimetres (24 to 62, default 42), month 1 to 7',
  'fair-year': 'no frost, drought, wet harvest, hard winter or flood this year',
  frost: 'a frost in late spring', drought: 'a dry summer', 'wet-harvest': 'rain at harvest', 'hard-winter': 'a hard winter',
  sickness: 'a sickness comes up the valley: severity 0.03 to 0.3 (default 0.12)',
  strangers: 'a household arrives: foreign true or false, threeField true or false',
  tax: 'the lord sets his due: value 0.03 to 0.25', price: 'the price of grain outside: value 0.5 to 1.8, for years',
  bring: 'a thing from outside is brought to one house, whatever the year: craft ironShare, chimney, legumes, drains, spinning, potato, inoculation or stove',
  road: 'the road reaches the valley mouth', clerk: 'the lord\u2019s clerk comes to write the houses down',
};

export function decree(world, d) {
  if (!DECREES[d.kind]) throw new Error(`unknown decree: ${d.kind}`);
  const year = Math.max(world.year + 1, Math.round(d.year || 0));
  world.decrees.push({ ...d, year });
  return year;
}

function applyDecrees(world) {
  world.forced = null;
  const due = world.decrees.filter((d) => d.year === world.year);
  if (!due.length) return;
  const rng = stream(world, 'decree', world.year);
  const clamp = (v, lo, hi, fallback) => Math.max(lo, Math.min(hi, typeof v === 'number' && v === v ? v : fallback));
  const forced = (world.forced = { events: {} });
  const out = world.outside, now = world.outsideNow;
  for (const d of due) {
    const { year, ...what } = d;
    const event = note(world, 'decree', what);
    const set = (key, value) => { forced[key] = value; forced.events[key] = event; };
    if (d.kind === 'flood') { set('stage', clamp(d.stage, 24, 62, 42)); if (d.month !== undefined) forced.month = clamp(d.month, 1, 7, 4); }
    else if (d.kind === 'fair-year') { set('frost', false); set('drought', false); set('wet', false); set('winter', false); set('growing', 1.2); forced.calm = true; }
    else if (d.kind === 'frost') set('frost', true);
    else if (d.kind === 'drought') set('drought', true);
    else if (d.kind === 'wet-harvest') set('wet', true);
    else if (d.kind === 'hard-winter') set('winter', true);
    else if (d.kind === 'sickness') now.epidemic = { severity: clamp(d.severity, 0.03, 0.3, 0.12), event: note(world, 'epidemic', { road: out.road }, [event]) };
    else if (d.kind === 'strangers') {
      const came = arrive(world, rng, [note(world, 'strangers', {}, [event])], d.foreign !== false);
      if (d.threeField) came.h.tech.threeField = true;
    } else if (d.kind === 'tax') {
      const tax = clamp(d.value, 0.03, 0.25, out.tax);
      note(world, 'tax-change', { tax, up: tax > out.tax }, [event]); out.tax = tax;
    } else if (d.kind === 'price') {
      out.price = clamp(d.value, 0.5, 1.8, 1); out.priceUntil = world.year + clamp(d.years, 1, 12, 4);
      note(world, 'price-shock', { price: out.price }, [event]);
    } else if (d.kind === 'road' && !out.road) { out.road = true; out.roadEvent = note(world, 'road', {}, [event]); }
    else if (d.kind === 'clerk' && !world.rules.surnames) now.clerk = note(world, 'clerk', {}, [event]);
    else if (d.kind === 'bring') bring(world, d.craft, event);
  }
}

export function stepYear(world) {
  world.year++;
  world.yearStats = newYearStats();
  const from = world.events.length;
  world.month = 0;
  stepOutside(world);
  applyDecrees(world);
  stepClimate(world);
  computeReach(world);
  world.month = 1; spring(world);
  world.month = world.weather.floodMonth; stepFlood(world); floodDamage(world);
  world.month = 5; slideDamage(world, stepLandslides(world));
  world.month = 4; fires(world, stepWildfire(world));
  world.month = 6; lowWater(world); harvest(world);
  world.month = 8; stepCover(world);
  world.month = 10; stepDeaths(world); stepBirths(world); stepMarriages(world); stepSuccession(world); stepMigration(world); stepSuccession(world); stepFission(world); stepTrust(world);
  if (!activeHouseholds(world).length) { world.dead = world.year; world.annals.push({ year: world.year, lines: compileYear(world, from) }); return false; }
  world.month = 8; computeReach(world); stepWorks(world); stepBank(world); stepTrades(world);
  world.month = 9; stepSociety(world); stepHoldings(world);
  world.month = world.weather.floodMonth;
  const changes = migrateRiver(world);
  riverTakes(world, changes.lost);
  claimNewLand(world, changes.gained, changes.cutoffs.length ? changes.cutoffs[0].event : world.weather.flood);
  riverMoved(world, changes);
  stepOxbows(world);
  world.month = 11; stepCulture(world, from);
  stepPaths(world);

  const people = world.people.filter(present);
  const s = world.yearStats;
  let wood = 0, arable = 0;
  for (let i = 0; i < world.size; i++) { const c = world.cover[i]; if (c === COVER.WOOD) wood++; else if (c === COVER.ARABLE || c === COVER.FALLOW) arable++; }
  const scores = activeHouseholds(world).map((h) => h.score).sort((a, b) => a - b);
  world.ease = scores.length ? scores[scores.length >> 1] : 2;
  world.stats.push({
    year: world.year, pop: people.length, households: activeHouseholds(world).length, births: s.births, deaths: s.deaths,
    lack: s.lack, landPerMouth: world.landPerMouth, wood, arable, paths: s.paths, river: world.river.length,
    names: new Set(people.map((p) => p.given)).size, places: world.places.filter((p) => p.alive).length,
    stage: world.weather.stage, rule: world.rules.inheritance.kind, sheep: world.pasture ? world.pasture.sheep : 0,
    land: activeHouseholds(world).reduce((sum, h) => sum + landOf(world, h), 0),
  });
  // How many they are, when it passes a round number for the first time; and the day the last of those who came
  // up the valley is gone.
  world.month = 11;
  const marks = [100, 150, 200, 300, 400];
  while (world.peopleMark < marks.length && people.length >= marks[world.peopleMark]) {
    note(world, 'people-count', { n: marks[world.peopleMark], households: activeHouseholds(world).length });
    world.peopleMark++;
  }
  if (!world.settlersGone && !people.some((p) => p.id < world.settlers)) {
    world.settlersGone = true;
    let last = null;
    for (let id = 0; id < world.settlers; id++) { const p = world.people[id]; if (p.died === world.year && (!last || p.born > last.born)) last = p; }
    note(world, 'last-settler', { who: last ? last.id : -1, age: last ? world.year - last.born : 0 });
  }
  world.annals.push({ year: world.year, lines: compileYear(world, from) });
  return true;
}

// A hash of everything that matters, to check that the same seed gives the same history.
export function fingerprint(world) {
  let h = 2166136261 >>> 0;
  const add = (n) => { h ^= n & 0xffff; h = Math.imul(h, 16777619) >>> 0; h ^= (n >>> 16) & 0xffff; h = Math.imul(h, 16777619) >>> 0; };
  for (let i = 0; i < world.size; i++) add(world.cover[i] | (world.fert[i] << 8) | ((world.parcel[i] & 0xff) << 16));
  for (const p of world.river) { add(Math.round(p.x * 4096)); add(Math.round(p.y * 4096)); }
  for (const p of world.people) add(p.born * 31 + p.died * 7 + p.hh);
  add(world.events.length);
  for (const e of world.events) add(e.y * 131 + e.type.length + e.causes.length * 17);
  return h.toString(16).padStart(8, '0');
}
