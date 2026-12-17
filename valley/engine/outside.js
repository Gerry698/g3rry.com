// The world beyond the valley. It is not modelled: there is no map of it and nobody lives in it. It is a list of
// things that, each in its time, become ordinary out there, and the few ways such a thing can come up the valley:
// with a family of strangers, on a pedlar's back, with a man home from the wars or the town, or by the lord's order.
// Whether the valley takes it is the valley's business. A thing arrives late, is held by one house for years, is
// copied when it is seen to pay, is doubted until the day it proves itself, and can be lost again.
import { stream } from './rng.js';
import { note } from './ledger.js';
import { activeHouseholds } from './world.js';

// at: the year (counted from the founding) by which it is common in the low country, give or take `swing`.
// ways: how it can come. cost: coin to take it up. take: how readily a neighbour copies it once it is trusted.
// doubt: the kind of year that has to come before the valley believes in it.
// What each one does is written where it acts; `does` says where that is.
export const CRAFTS = {
  ironShare: { at: 60, swing: 25, ways: ['pedlar', 'strangers', 'returner'], cost: 18, take: 0.45, does: 'economy: a pair of hands ploughs 15% more ground' },
  chimney: { at: 150, swing: 40, ways: ['strangers', 'returner'], cost: 0, take: 0.3, does: 'built: a house catches fire less; people: fewer die in a hard winter' },
  legumes: { at: 240, swing: 50, ways: ['strangers', 'pedlar'], cost: 6, take: 0.4, does: 'economy: resting ground gains more' },
  drains: { at: 310, swing: 60, ways: ['returner', 'strangers'], cost: 0, take: 0.35, does: 'economy: wet ground stays under the plough; shallow floods spare the crop' },
  spinning: { at: 450, swing: 60, ways: ['pedlar', 'strangers'], cost: 12, take: 0.5, does: 'economy: wool brings half as much again' },
  potato: { at: 560, swing: 50, ways: ['returner', 'pedlar', 'strangers'], cost: 0, take: 0.55, doubt: 'hunger', does: 'economy: poor and sloping ground yields half as much again; fails in a blight' },
  inoculation: { at: 660, swing: 50, ways: ['pedlar', 'returner'], cost: 4, take: 0.5, doubt: 'plague', does: 'people: a sickness kills a third as many in the house' },
  stove: { at: 730, swing: 50, ways: ['pedlar'], cost: 25, take: 0.4, needs: 'road', does: 'cover: the hearth burns a third less wood' },
};
// Things that are not taken up house by house: they come to the whole valley, or simply become true outside.
export const TIDES = {
  writing: { at: 200, swing: 50, needs: 'surnames', does: 'culture: what is written down is not forgotten and does not grow in the telling' },
  moneyRent: { at: 380, swing: 60, does: 'economy: the dues are owed in coin, so they weigh more when grain is cheap' },
  townWork: { at: 800, swing: 50, does: 'people: the young leave more readily, and some come back' },
  rail: { at: 930, swing: 40, does: 'built: the way out is half as long; prices swing less; grain from far off is cheap' },
  enclosure: { at: 520, swing: 70, does: 'cover: the lord fences off part of the common; the pasture carries two thirds of what it did' },
  cheapCloth: { at: 880, swing: 40, does: 'economy: mill-made cloth; the spinning wheel earns nothing extra and the weavers lose their trade' },
};
export const CRAFT_KEYS = Object.keys(CRAFTS);
export const HOUSE_TECHS = ['threeField', 'hedges', 'stone', 'terraces', ...CRAFT_KEYS];

export function initOutside(world) {
  const rng = stream(world, 'outside-times');
  const times = {};
  for (const [key, a] of [...Object.entries(CRAFTS), ...Object.entries(TIDES)]) times[key] = Math.max(20, a.at + Math.round((rng.float() * 2 - 1) * a.swing));
  world.outside.times = times;
  world.outside.blight = 0;
  world.ways = {};
  // Wars out there: nothing is known of them in the valley but the men taken and the dues raised.
  const wars = [];
  for (let y = 90 + rng.int(120); y < 3000;) { const years = 5 + rng.int(12); wars.push({ from: y, to: y + years }); y += years + 120 + rng.int(260); }
  world.outside.wars = wars; world.outside.war = null;
  world.refused = {};
}

const abroad = (world, key) => world.outside.times[key] <= world.year;
const refused = (world, key) => (world.refused[key] || 0) > world.year;
// What a house must have before a thing is any use to it.
const fits = (h, key) => (key === 'stove' ? !!h.tech.chimney : key === 'spinning' ? h.sheep >= 4 : true);
// A smith in the valley makes iron cheap, and cheaper still where he has charcoal burnt at his door.
const priceOf = (world, key) => CRAFTS[key].cost * (key === 'ironShare' && world.trades && world.trades.smith ? (world.trades.collier ? 0.35 : 0.55) : 1);

export function stepWars(world) {
  const out = world.outside;
  for (const war of out.wars) {
    if (war.from === world.year) out.war = note(world, 'war', { years: war.to - war.from });
    else if (war.to === world.year && out.war) { note(world, 'peace', { years: war.to - war.from }, [out.war]); out.war = null; }
  }
}

// A thing the valley turns its back on: every house that had it gives it up, and for a lifetime or two nobody
// will hear of it again.
function refuse(world, rng, key, cause) {
  const houses = activeHouseholds(world).filter((h) => h.tech[key]);
  for (const h of houses) h.tech[key] = false;
  const until = world.year + 50 + rng.int(70);
  world.refused[key] = until;
  (world.lostTechs || (world.lostTechs = {}))[key] = world.year;
  const known = world.techniques[key];
  note(world, 'technique-refused', { tech: key, houses: houses.length, years: until - world.year, kept: known ? world.year - known.since : 0 }, [cause, known ? known.event : null]);
  delete world.techniques[key];
}
const needsMet = (world, a) => !a.needs || (a.needs === 'road' ? world.outside.road : a.needs === 'surnames' ? !!world.rules.surnames : true);

// The first house in the valley to have a thing.
function begin(world, key, h, way, causes = []) {
  h.tech[key] = true;
  const doubted = !!CRAFTS[key].doubt;
  const event = note(world, 'technique-adopted', { tech: key, who: h.head, hh: h.id, first: true, way, doubted, late: world.year - world.outside.times[key] }, causes);
  world.techniques[key] = { known: true, since: world.year, event, spread: null, trusted: !doubted };
  return event;
}

// What someone coming in from outside may bring with them. Called for a family of strangers and for a man come home.
export function carry(world, h, way, cause) {
  const rng = stream(world, 'carry', world.year, h.id);
  for (const key of CRAFT_KEYS) {
    const a = CRAFTS[key];
    if (!abroad(world, key) || !a.ways.includes(way) || h.tech[key] || !needsMet(world, a) || refused(world, key)) continue;
    if (!rng.chance(way === 'strangers' ? 0.4 : 0.3)) continue;
    if (world.techniques[key]) h.tech[key] = true;       // already known here: one more house that has it
    else begin(world, key, h, way, [cause]);
  }
}

export function stepArrivals(world) {
  const rng = stream(world, 'arrivals', world.year);
  const out = world.outside;
  const houses = activeHouseholds(world);

  // The pedlar comes more often once there is a road. He sells one new thing at a time, to whoever can pay.
  const market = (world.trades && world.trades.market ? 1.6 : 1) * (world.trades && world.trades.inn ? 1.3 : 1)      // a bed for the night brings them oftener
    * (!out.road ? 1 : world.make.through ? 1.25 : 0.85);
  if (houses.length && rng.chance((out.road ? 1 / 14 : 1 / 40) * market * Math.min(1.2, world.access))) {
    const wares = CRAFT_KEYS.filter((key) => abroad(world, key) && CRAFTS[key].ways.includes('pedlar') && !world.techniques[key] && needsMet(world, CRAFTS[key]) && !refused(world, key));
    if (wares.length) {
      const key = wares[0], cost = CRAFTS[key].cost;
      // A thing new in the low country is not yet in a pedlar's pack.
      const inPack = world.year - out.times[key] >= 6 || rng.chance(0.25);
      const buyer = houses.filter((h) => h.coin >= cost + 4 && fits(h, key)).sort((a, b) => b.coin - a.coin || a.id - b.id)[0];
      if (inPack && buyer) { buyer.coin -= cost; begin(world, key, buyer, 'pedlar', [out.road ? out.roadEvent : null]); }
    }
  }

  // Seen over the wall. A thing the valley trusts is picked up from whoever has it, slowly while one house has it
  // and faster as more do, whatever that house's standing.
  for (const key of CRAFT_KEYS) {
    const known = world.techniques[key], a = CRAFTS[key];
    if (!known || !known.trusted) continue;
    const holders = houses.filter((h) => h.tech[key]);
    if (!holders.length || holders.length === houses.length) continue;
    const chance = 0.008 + 0.06 * (holders.length / houses.length);
    const cost = priceOf(world, key);
    for (const h of houses) {
      if (h.tech[key] || !fits(h, key) || (cost && h.coin < cost) || !rng.chance(chance)) continue;
      if (cost) h.coin -= cost;
      h.tech[key] = true;
      if (!known.spread) known.spread = note(world, 'technique-adopted', { tech: key, who: h.head, from: holders[0].head }, [known.event]);
    }
  }

  tides(world, rng, houses);
}

function tides(world, rng, houses) {
  const out = world.outside;
  // What comes to the whole valley.
  const tide = (key, chance, causes = []) => {
    if (world.ways[key] || !abroad(world, key) || !needsMet(world, TIDES[key]) || !rng.chance(chance)) return null;
    const event = note(world, 'outside-way', { way: key, late: world.year - out.times[key] }, causes);
    world.ways[key] = { since: world.year, event };
    return event;
  };
  tide('writing', 1 / 18, [world.rules.surnames ? world.rules.surnames.event : null]);
  tide('moneyRent', 1 / 15);
  tide('townWork', 1 / 6);
  tide('enclosure', 1 / 12);
  tide('cheapCloth', 1 / 8);
  if (tide('rail', 1 / 10) && !out.road) { out.road = true; out.roadEvent = world.ways.rail.event; }

  // The potato sickness: it comes from outside, some generations after the potato, and stays two or three years.
  if (out.blight > 0) out.blight--;
  const potato = world.techniques.potato;
  if (!out.blight && potato && world.year - potato.since >= 40 && world.year - (out.blightLast || 0) >= 40 && rng.chance(1 / 90)) {
    out.blightLast = world.year;
    out.blight = 2 + rng.int(2);
    const growers = houses.filter((h) => h.tech.potato).length;
    out.blightEvent = note(world, 'blight', { years: out.blight, houses: growers, of: houses.length }, [potato.event]);
    // Where it was never the valley's bread it is simply given up.
    if (growers * 2 < houses.length && rng.chance(0.6)) refuse(world, rng, 'potato', out.blightEvent);
  }
}

// A doubted thing is believed on the day it is seen to work: the hungry year in which the houses that had it ate,
// the sickness that passed them by. Called once the year's harvest and deaths are known.
export function stepTrust(world) {
  for (const key of CRAFT_KEYS) {
    const known = world.techniques[key], a = CRAFTS[key];
    if (!known || known.trusted || !a.doubt) continue;
    const proof = a.doubt === 'hunger' ? world.hungerEvent : world.outsideNow.epidemic && world.outsideNow.epidemic.deaths ? world.outsideNow.epidemic.deaths : null;
    if (!proof) continue;
    if (key === 'potato' && world.outside.blight) continue;
    const houses = activeHouseholds(world);
    const holders = houses.filter((h) => h.tech[key]), others = houses.filter((h) => !h.tech[key]);
    if (!holders.length || !others.length || world.year - known.since < 2) continue;
    // The proof has to be there to see: the houses that had it came through better than the rest.
    const mean = (list, f) => list.reduce((sum, h) => sum + f(h), 0) / list.length;
    if (key === 'potato') { if (mean(holders, (h) => h.hunger) < mean(others, (h) => h.hunger) + 0.04) continue; }
    else {
      const dead = (h) => world.people.filter((p) => p.hh === h.id && p.died === world.year && p.how === 'plague').length;
      const rate = (list) => list.reduce((sum, h) => sum + dead(h), 0) / Math.max(1, list.reduce((sum, h) => sum + h.members.length + dead(h), 0));
      if (rate(holders) >= rate(others)) {
        // The child who was treated and died all the same.
        if (rate(holders) > 0 && stream(world, 'trust', world.year).chance(0.5)) refuse(world, stream(world, 'refuse', world.year), key, proof);
        continue;
      }
    }
    known.trusted = true;
    known.proof = note(world, 'technique-trusted', { tech: key, who: holders[0].head, holders: holders.length }, [proof, known.event]);
  }
  // A great fire can take the book with it.
  const fire = world.villageFire && world.villageFire.y === world.year ? world.villageFire : null;
  if (world.ways.writing && fire && fire.n * 2 >= fire.of && fire.n >= 6) {
    const rng = stream(world, 'book', world.year);
    if (rng.chance(0.5)) { note(world, 'way-lost', { way: 'writing', kept: world.year - world.ways.writing.since }, [fire]); delete world.ways.writing; }
  }
}

// By decree: the thing is put into the hands of the best-off house that lacks it.
export function bring(world, key, cause) {
  if (!CRAFTS[key]) throw new Error(`unknown craft: ${key}`);
  const h = activeHouseholds(world).filter((x) => !x.tech[key]).sort((a, b) => b.score - a.score || a.id - b.id)[0];
  if (!h) return;
  if (world.techniques[key]) h.tech[key] = true; else begin(world, key, h, 'decree', [cause]);
}

// How readily a house copies a thing from a neighbour who is doing better, and whether it can.
export function copies(world, rng, h, key) {
  const a = CRAFTS[key];
  // Walls across a slope are no use to a house whose land all lies flat.
  if (key === 'terraces') { let steep = 0; for (const id of h.parcels) for (const i of world.parcels[id].cells) if (!world.floor[i]) steep++; return steep >= 3 && rng.chance(0.5); }
  if (!a) return rng.chance(0.5);                         // the valley's own old ways
  const known = world.techniques[key];
  const cost = priceOf(world, key), school = world.trades && world.trades.school;
  if (!fits(h, key) || (cost && h.coin < cost)) return false;
  if (!rng.chance(known && !known.trusted ? (school ? 0.07 : 0.03) : Math.min(0.9, a.take * (school ? 1.4 : 1)))) return false;
  if (cost) h.coin -= cost;
  return true;
}

// For the page: what is common outside by now, and where the valley stands with each.
export function outsideCensus(world) {
  const houses = activeHouseholds(world);
  const list = [];
  for (const key of CRAFT_KEYS) {
    if (!abroad(world, key)) continue;
    const known = world.techniques[key];
    list.push({ key, kind: 'craft', out: world.outside.times[key], since: known ? known.since : null, holders: known ? houses.filter((h) => h.tech[key]).length : 0,
      refused: refused(world, key) ? world.refused[key] : null, doubted: !!(known && !known.trusted), lost: !known && !!(world.lostTechs && world.lostTechs[key]) });
  }
  for (const key of Object.keys(TIDES)) {
    if (!abroad(world, key)) continue;
    const here = world.ways[key];
    list.push({ key, kind: 'tide', out: world.outside.times[key], since: here ? here.since : null, lost: !here && !!(world.lostTechs && world.lostTechs[key]) });
  }
  list.sort((a, b) => a.out - b.out);
  return { list, houses: houses.length, blight: world.outside.blight > 0, war: !!world.outside.war };
}

