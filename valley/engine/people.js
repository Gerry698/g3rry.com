// Layer 3, people: who is born, who marries whom, who dies of what, who inherits, who leaves,
// and who falls out with whom.
import { stream } from './rng.js';
import { activeHouseholds, neighbours4 } from './world.js';
import { note, recent } from './ledger.js';
import { pickGiven, coinGiven, coinSurname, spell, word } from './language.js';
import { carry } from './outside.js';

export const present = (p) => p.died < 0 && p.left < 0;
export const ageOf = (world, p) => world.year - p.born;
export const person = (world, id) => (id >= 0 ? world.people[id] : null);
export const membersOf = (world, h) => h.members.map((id) => world.people[id]);

const TEMPERS = ['quiet', 'glad', 'grim', 'plain', 'plain', 'plain'];

export function addPerson(world, rng, { sex, born, mother = -1, father = -1, hh, origin = 'valley', givenKey = -1, avoid = null }) {
  const pool = world.language.given[sex];
  let key = givenKey;
  if (key < 0) {
    if (origin === 'foreign' && rng.chance(0.75)) key = coinGiven(world, rng, sex, 'foreign');
    else if (rng.chance(0.025)) key = coinGiven(world, rng, sex, 'valley');
    else {
      key = pickGiven(world, rng, sex);
      for (let tries = 0; avoid && avoid.has(key) && tries < 6; tries++) key = pickGiven(world, rng, sex);
    }
  }
  const entry = pool[key];
  entry.weight += origin === 'foreign' ? 0.4 : 1; entry.bearers += 1;
  const p = {
    id: world.people.length, sex, born, died: -1, left: -1, how: null, mother, father, spouse: -1,
    hh, origin, givenKey: key, given: entry.form, byname: null, bynameGloss: null,
    temper: rng.pick(TEMPERS), lastBirth: -99, craft: null, heirOf: -1,
  };
  world.people.push(p);
  if (hh >= 0) world.households[hh].members.push(p.id);
  return p;
}

export function addHousehold(world, head) {
  const h = {
    id: world.households.length, alive: true, head: head ? head.id : -1, members: [], parcels: [], house: -1,
    grain: 0, sheep: 0, coin: 0, debts: [], craft: null, lore: [], loreStats: {}, coincide: {},
    tech: { threeField: false, hedges: false, stone: false },
    founded: world.year, surname: null, score: 0, hunger: 1, hungryYears: 0, origin: -1,
    stockWood: false, sowLate: false, hardy: false, cleared: 0, lastClearing: -1, noLandYears: 0,
  };
  world.households.push(h);
  return h;
}

export function moveTo(world, p, h) {
  if (p.hh >= 0) {
    const old = world.households[p.hh];
    old.members = old.members.filter((id) => id !== p.id);
  }
  p.hh = h.id;
  if (!h.members.includes(p.id)) h.members.push(p.id);
}

export function displayName(world, p) {
  const given = spell(p.given);
  const h = p.hh >= 0 ? world.households[p.hh] : null;
  if (p.byname) return `${given} ${spell(p.byname)}`;
  if (p.surname) return `${given} ${spell(p.surname)}`;
  if (h && h.surname) return `${given} ${spell(h.surname)}`;
  return given;
}

export function giveByname(world, p, gloss, form = null) {
  p.byname = form || word(world, gloss);
  p.bynameGloss = gloss;
}

// Adult-equivalent mouths and hands.
export function mouths(world, h) {
  let n = 0;
  for (const p of membersOf(world, h)) { const a = ageOf(world, p); n += a < 4 ? 0.4 : a < 13 ? 0.65 : 1; }
  return n;
}
export function hands(world, h) {
  let n = 0;
  for (const p of membersOf(world, h)) {
    const a = ageOf(world, p);
    n += a < 11 ? 0 : a < 16 ? 0.5 : a < 60 ? (p.sex === 'm' ? 1 : 0.8) : a < 72 ? 0.5 : 0.15;
  }
  return n;
}

function baseRisk(age) {
  if (age < 1) return 0.19;
  if (age < 5) return 0.038;
  if (age < 15) return 0.008;
  if (age < 40) return 0.011;
  if (age < 60) return 0.022;
  if (age < 70) return 0.05;
  if (age < 80) return 0.11;
  return 0.25;
}

export function kill(world, p, how, causeEvent = null) {
  if (!present(p)) return null;
  p.died = world.year; p.how = how;
  const h = world.households[p.hh];
  h.members = h.members.filter((id) => id !== p.id);
  const year = world.yearStats;
  year.deaths++; year.by[how] = (year.by[how] || 0) + 1;
  if (h.surname && !p.byname) p.surname = h.surname;
  let event = null;
  if (h.head === p.id || p.id === world.headman || how === 'drowned') {
    event = note(world, how === 'drowned' ? 'drowned' : 'death', { who: p.id, how, age: ageOf(world, p), head: h.head === p.id, hh: h.id }, [causeEvent]);
  }
  if (h.head === p.id) world.pendingSuccession.push({ hh: h.id, dead: p.id, event });
  return event;
}

function ancestors(world, p) {
  const set = new Set();
  for (const parent of [p.mother, p.father]) {
    if (parent < 0) continue;
    set.add(parent);
    const pp = world.people[parent];
    if (pp.mother >= 0) set.add(pp.mother);
    if (pp.father >= 0) set.add(pp.father);
  }
  return set;
}
function tooClose(world, a, b) {
  const A = ancestors(world, a), B = ancestors(world, b);
  for (const id of A) if (B.has(id)) return true;
  return A.has(b.id) || B.has(a.id);
}

// ---------------------------------------------------------------------------------------------

export function stepDeaths(world) {
  const rng = stream(world, 'deaths', world.year);
  const w = world.weather;
  const epidemic = world.outsideNow.epidemic;
  const fuelShort = world.fuel && world.fuel.short;
  let plagueDead = 0, hungerDead = 0, waterDead = 0;
  // In a summer dry enough the river is a few standing pools, and they are what people drink unless there is
  // a well within a walk of the house.
  const foul = w.drought && w.dry >= 20;
  // In the driest summers a shallow well gives out too.
  const wells = [];
  let dryWell = null;
  if (foul) for (const x of world.works) {
    if (!x.alive || x.kind !== 'well') continue;
    if (w.dry > x.reach) { x.failed = world.year; if (!dryWell) dryWell = x; } else wells.push(x);
  }
  const apart = (a, b) => Math.max(Math.abs(a % world.width - b % world.width), Math.abs(((a / world.width) | 0) - ((b / world.width) | 0)));
  const starved = [];
  for (const p of world.people) {
    if (!present(p)) continue;
    const h = world.households[p.hh];
    const age = ageOf(world, p);
    const frail = age < 6 || age > 55;
    let risk = baseRisk(age), how = age < 12 ? 'childhood' : age >= 60 ? 'age' : 'sickness';
    let cause = null;
    if (h.hunger < 0.92) {
      const lack = 1 - h.hunger;
      const extra = risk * lack * (frail ? 7 : 3.5) + lack * (frail ? 0.12 : 0.03);
      if (rng.chance(extra)) { how = 'hunger'; cause = world.hungerEvent; risk = 1; }
    }
    if (risk < 1 && w.harshWinter && frail) {
      const guarded = h.stockWood && !fuelShort;
      const extra = risk * (guarded ? 0.1 : fuelShort ? 0.8 : 0.4) * (h.tech.chimney ? 0.7 : 1);
      if (rng.chance(extra)) { how = 'winter'; cause = w.events.harshWinter; risk = 1; }
    }
    if (risk < 1 && epidemic && rng.chance(epidemic.severity * (frail ? 1.4 : 0.8) * (h.tech.inoculation ? 0.35 : 1))) { how = 'plague'; cause = epidemic.event; risk = 1; }
    if (risk < 1 && foul && frail) {
      const at = h.house >= 0 ? world.houses[h.house].cell : -1;
      const served = at >= 0 && wells.some((x) => apart(at, x.cell) <= 12);
      if (rng.chance(risk * (served ? 0.05 : 0.5))) { how = 'flux'; cause = w.events.drought; risk = 1; }
    }
    if (risk < 1 && !rng.chance(risk)) continue;
    if (how === 'flux') waterDead++;
    if (how === 'plague') plagueDead++;
    if (how === 'hunger') { hungerDead++; starved.push({ hh: h.id, head: h.head, age }); }
    kill(world, p, how, cause);
  }
  if (epidemic && plagueDead > 0) {
    epidemic.deaths = note(world, 'epidemic-deaths', { n: plagueDead }, [epidemic.event]);
  }
  if (dryWell) world.wellDry = note(world, 'well-dry', { work: dryWell.id, deep: dryWell.deep, dead: waterDead, age: world.year - dryWell.built, before: dryWell.deepened }, [w.events.drought]);
  if (waterDead >= 2) note(world, 'bad-water', { n: waterDead, well: wells.length > 0, failed: !!dryWell }, [w.events.drought, dryWell ? world.wellDry : null]);
  world.yearStats.hungerDead = hungerDead;
  // Who the hunger took: how many were small children, how many old, and the house it fell on hardest.
  if (starved.length) {
    const by = new Map();
    for (const s of starved) by.set(s.hh, (by.get(s.hh) || 0) + 1);
    let worst = null;
    for (const [hh, n] of by) if (n >= 2 && (!worst || n > worst.n)) worst = { hh, who: starved.find((s) => s.hh === hh).head, n };
    note(world, 'hunger-deaths', { n: starved.length, young: starved.filter((s) => s.age < 10).length, old: starved.filter((s) => s.age >= 55).length, houses: by.size, worst }, [world.hungerEvent]);
  }
}

export function stepBirths(world) {
  const rng = stream(world, 'births', world.year);
  for (const mother of [...world.people]) {
    if (!present(mother) || mother.sex !== 'f' || mother.spouse < 0) continue;
    const father = world.people[mother.spouse];
    if (!present(father) || father.hh !== mother.hh) continue;
    const age = ageOf(world, mother);
    if (age < 17 || age > 44 || world.year - mother.lastBirth < 2) continue;
    const h = world.households[mother.hh];
    let p = age < 30 ? 0.36 : age < 38 ? 0.29 : 0.15;
    if (h.hunger < 0.85) p *= 0.55;
    if (!rng.chance(p)) continue;
    mother.lastBirth = world.year;
    const sex = rng.chance(0.51) ? 'm' : 'f';
    // Often a child carries a grandparent's name, but never a name that someone living in the house, or living
    // under the same family name, already answers to.
    const avoid = new Set();
    for (const q of world.people) {
      if (!present(q) || q.sex !== sex) continue;
      if (q.hh === h.id || (h.surname && world.households[q.hh].surname === h.surname)) avoid.add(q.givenKey);
    }
    let givenKey = -1;
    if (rng.chance(0.42)) {
      const elders = [father.father, father.mother, mother.father, mother.mother].filter((id) => id >= 0 && world.people[id].sex === sex && !avoid.has(world.people[id].givenKey));
      if (elders.length) givenKey = world.people[rng.pick(elders)].givenKey;
    }
    addPerson(world, rng, { sex, born: world.year, mother: mother.id, father: father.id, hh: h.id, origin: 'valley', givenKey, avoid });
    world.yearStats.births++;
    if (rng.chance(0.012)) kill(world, mother, 'childbed');
  }
}

export function stepMarriages(world) {
  const rng = stream(world, 'marriage', world.year);
  const impartible = world.rules.inheritance.kind === 'impartible';
  const singleWomen = world.people.filter((p) => present(p) && p.sex === 'f' && p.spouse < 0 && ageOf(world, p) >= 17 && ageOf(world, p) <= 40);
  const widows = world.people.filter((p) => present(p) && p.sex === 'f' && p.spouse >= 0 && !present(world.people[p.spouse]) && ageOf(world, p) <= 40);
  const brides = [...singleWomen, ...widows];
  const men = world.people.filter((p) => present(p) && p.sex === 'm' && ageOf(world, p) >= 21 && ageOf(world, p) <= 50 && (p.spouse < 0 || !present(world.people[p.spouse])));
  men.sort((a, b) => a.born - b.born || a.id - b.id);
  const taken = new Set();
  for (const man of men) {
    const h = world.households[man.hh];
    const head = person(world, h.head);
    const isHead = h.head === man.id;
    // Who may bring a wife home: the head, the heir, and under shared inheritance the other sons too.
    let chance = 0.3;
    if (!isHead) {
      const brothers = membersOf(world, h).filter((q) => q.sex === 'm' && q.father === man.father && q.father >= 0);
      const eldest = brothers.length ? brothers.reduce((a, b) => (a.born <= b.born ? a : b)) : man;
      const heir = eldest.id === man.id || !head || man.father !== head.id;
      if (impartible && !heir) chance = 0.035;
      else if (!heir) chance = ageOf(world, man) >= 24 ? 0.22 : 0.05;
    }
    if (h.hunger < 0.85) chance *= 0.5;
    // No one marries onto a holding that cannot feed another family.
    const room = landOf(world, h) / Math.max(1, mouths(world, h));
    const plenty = world.plenty || 1;
    if (room < 10 / plenty) chance *= 0.2; else if (room < 15 / plenty) chance *= 0.5;
    // Nor into a house that only just gets through the year.
    if (h.score < 1.0) chance *= 0.4; else if (h.score < 1.2) chance *= 0.75;
    if (!rng.chance(chance)) continue;
    const options = brides.filter((w) => !taken.has(w.id) && w.hh !== man.hh && !tooClose(world, man, w)
      && grudgeLevel(world, man.hh, w.hh) < 3 && Math.abs(ageOf(world, w) - ageOf(world, man)) <= 14);
    let bride = null, outsider = false;
    if (options.length) {
      options.sort((a, b) => Math.abs(ageOf(world, a) - ageOf(world, man) + 3) - Math.abs(ageOf(world, b) - ageOf(world, man) + 3) || a.id - b.id);
      bride = options[rng.int(Math.min(3, options.length))];
    } else if (rng.chance(0.3)) {
      outsider = true;
      const foreign = rng.chance(world.outside.road ? 0.5 : 0.25);
      bride = addPerson(world, rng, { sex: 'f', born: world.year - 17 - rng.int(8), hh: man.hh, origin: foreign ? 'foreign' : 'valley' });
      bride.outsider = true;
    }
    if (!bride) continue;
    taken.add(bride.id);
    const from = bride.hh, late = bride.spouse;
    bride.spouse = man.id; man.spouse = bride.id;
    if (!outsider) {
      // A widow brings her young children with her.
      const fromHouse = world.households[from];
      const children = membersOf(world, fromHouse).filter((c) => c.mother === bride.id && ageOf(world, c) < 14);
      moveTo(world, bride, h);
      for (const c of children) moveTo(world, c, h);
      if (fromHouse.head === bride.id) world.pendingSuccession.push({ hh: from, dead: bride.id, event: null });
      easeGrudge(world, man.hh, from, 1.2);
      // The first marriage between an incoming family and an old one is the day they stop being strangers.
      const strangeMan = h.strangeUntil > world.year, strangeBride = fromHouse.strangeUntil > world.year;
      if (strangeMan !== strangeBride && person(world, h.head) && person(world, fromHouse.head)) {
        const theirs = strangeMan ? h : fromHouse, old = strangeMan ? fromHouse : h;
        // A widow who heads her house marries for herself: the family is then known by the husband she buried.
        const widow = fromHouse.head === bride.id;
        note(world, 'married-in', { hh: theirs.id, who: widow && !strangeMan ? late : theirs.head, with: widow && strangeMan ? late : old.head, years: world.year - (theirs.originYear || world.year),
          bride: !strangeMan, widow, groom: man.id }, [theirs.origin]);
        theirs.strangeUntil = world.year;
        if (theirs.shunned !== undefined) theirs.shunned = undefined;
      }
    }
    world.yearStats.marriages++;
  }
}

// ---------------------------------------------------------------------------------------------
// Succession

export function newParcel(world, hh, cells, slope = false) {
  const parcel = { id: world.parcels.length, hh, cells, place: -1, slope, created: world.year };
  world.parcels.push(parcel);
  for (const i of cells) world.parcel[i] = parcel.id;
  if (hh >= 0) world.households[hh].parcels.push(parcel.id);
  return parcel;
}

export function landOf(world, h) {
  let n = 0;
  for (const id of h.parcels) n += world.parcels[id].cells.length;
  return n;
}

export function giveParcel(world, parcel, to) {
  if (parcel.hh >= 0) {
    const from = world.households[parcel.hh];
    from.parcels = from.parcels.filter((id) => id !== parcel.id);
  }
  parcel.hh = to ? to.id : -1;
  if (to) to.parcels.push(parcel.id);
}

function splitLand(world, h, heirs) {
  const area = heirs.map(() => 0);
  const parcels = h.parcels.map((id) => world.parcels[id]).sort((a, b) => b.cells.length - a.cells.length || a.id - b.id);
  const n = heirs.length;
  for (const parcel of parcels) {
    if (parcel.cells.length >= Math.max(6, 2 * n)) {
      // Cut a field into strips along its length, one for each heir.
      let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
      for (const i of parcel.cells) { const x = i % world.width, y = (i / world.width) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const wide = x1 - x0 >= y1 - y0;
      const sorted = [...parcel.cells].sort((a, b) => {
        const ax = a % world.width, ay = (a / world.width) | 0, bx = b % world.width, by = (b / world.width) | 0;
        return wide ? (ay - by || ax - bx) : (ax - bx || ay - by);
      });
      const each = Math.floor(sorted.length / n);
      for (let k = n - 1; k >= 1; k--) {
        const cells = sorted.splice(sorted.length - each, each);
        const piece = newParcel(world, heirs[k].id, cells, parcel.slope);
        piece.from = parcel.id;
        area[k] += cells.length;
      }
      parcel.cells = sorted;
      for (const i of sorted) world.parcel[i] = parcel.id;
      if (heirs[0].id !== h.id) giveParcel(world, parcel, heirs[0]);
      area[0] += sorted.length;
    } else {
      let least = 0;
      for (let k = 1; k < n; k++) if (area[k] < area[least]) least = k;
      if (heirs[least].id !== parcel.hh) giveParcel(world, parcel, heirs[least]);
      area[least] += parcel.cells.length;
    }
  }
}

function endHousehold(world, h, cause) {
  if (!h.alive) return;
  h.alive = false; h.ended = world.year;
  const rest = membersOf(world, h).filter(present);
  // Whoever is left goes to kin, or failing kin to the largest house.
  if (rest.length) {
    const others = activeHouseholds(world).filter((o) => o.id !== h.id);
    if (others.length) {
      let home = null;
      for (const p of rest) {
        for (const o of others) {
          if (membersOf(world, o).some((q) => q.id === p.mother || q.id === p.father || (q.father >= 0 && q.father === p.father) || (q.mother >= 0 && q.mother === p.mother))) { home = o; break; }
        }
        if (home) break;
      }
      if (!home) home = others.reduce((a, b) => (landOf(world, a) >= landOf(world, b) ? a : b));
      for (const p of rest) moveTo(world, p, home);
      for (const id of [...h.parcels]) giveParcel(world, world.parcels[id], home);
      home.grain += h.grain; home.sheep += h.sheep; home.coin += h.coin;
      if (rest.some((p) => ageOf(world, p) < 14)) note(world, 'orphans', { n: rest.length, to: home.id, from: h.id }, [cause]);
    }
  }
  for (const id of [...h.parcels]) giveParcel(world, world.parcels[id], null);
  note(world, 'household-ended', { hh: h.id, name: h.surname || null }, [cause]);
}

export function stepSuccession(world) {
  const rng = stream(world, 'succession', world.year);
  const pending = world.pendingSuccession;
  world.pendingSuccession = [];
  const done = new Set();
  for (const { hh, dead, event } of pending) {
    const h = world.households[hh];
    if (!h.alive || done.has(hh)) continue;
    done.add(hh);
    const folk = membersOf(world, h).filter(present);
    if (!folk.length) { endHousehold(world, h, event); continue; }
    if (folk.some((p) => p.id === h.head)) continue;
    const gone = world.people[dead];
    const sons = folk.filter((p) => p.sex === 'm' && ageOf(world, p) >= 16 && (p.father === gone.id || p.mother === gone.id))
      .sort((a, b) => a.born - b.born || a.id - b.id);
    const widow = folk.find((p) => p.spouse === gone.id && present(p));
    if (!sons.length) {
      const adults = folk.filter((p) => ageOf(world, p) >= 16).sort((a, b) => (a.sex === b.sex ? a.born - b.born : a.sex === 'm' ? -1 : 1));
      if (widow) h.head = widow.id;
      else if (adults.length) h.head = adults[0].id;
      else endHousehold(world, h, event);
      continue;
    }
    const partible = world.rules.inheritance.kind === 'partible';
    const eldest = sons[0];
    h.head = eldest.id;
    const family = (son) => branchOf(world, h, son);
    if (partible && sons.length >= 2) {
      const heirs = [h];
      for (const son of sons.slice(1)) {
        if (ageOf(world, son) < 18) continue;
        const nh = addHousehold(world, son);
        nh.surname = h.surname; nh.lore = [...h.lore]; nh.tech = { ...h.tech };
        for (const p of family(son)) moveTo(world, p, nh);
        heirs.push(nh);
      }
      if (heirs.length >= 2) {
        const n = heirs.length;
        const inheritance = note(world, 'inheritance', { from: h.id, heirs: n, to: heirs.map((x) => x.id), split: true, land: landOf(world, h) }, [event]);
        const grain = h.grain / n, sheep = Math.floor(h.sheep / n), coin = h.coin / n;
        splitLand(world, h, heirs);
        for (const heir of heirs) { heir.grain = grain; heir.sheep = sheep; heir.coin = coin; heir.origin = inheritance.id; heir.originYear = world.year; }
        world.yearStats.splits++;
      }
      continue;
    }
    // One heir takes all. Married younger brothers must make their own way.
    const leaving = sons.slice(1).filter((son) => son.spouse >= 0 && present(world.people[son.spouse]) && ageOf(world, son) >= 20);
    const inheritance = note(world, 'inheritance', { from: h.id, heirs: 1, split: false, displaced: leaving.length, land: landOf(world, h) }, [event, world.rules.inheritance.event]);
    for (const son of leaving) {
      const nh = addHousehold(world, son);
      nh.surname = h.surname; nh.lore = [...h.lore]; nh.tech = { ...h.tech };
      for (const p of family(son)) moveTo(world, p, nh);
      nh.grain = h.grain * 0.15; h.grain *= 0.85;
      nh.origin = inheritance.id; nh.originYear = world.year; nh.assart = true;
    }
    void rng;
  }
}

// A man's own line within a house: himself, his wife, and everyone under the same roof descended from them, with
// the wives who married in.
export function branchOf(world, h, man) {
  const set = new Set([man.id]);
  const folk = membersOf(world, h).filter(present);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of folk) {
      if (set.has(p.id)) continue;
      const wed = p.spouse >= 0 && set.has(p.spouse) && (world.people[p.spouse].sex === 'm' || p.sex === 'm');
      if (wed || set.has(p.father) || set.has(p.mother)) { set.add(p.id); grew = true; }
    }
  }
  return folk.filter((p) => set.has(p.id));
}

// Part of a house's land goes with those who leave it: whole fields first, then a strip off the next one.
function shareLand(world, h, nh, fraction) {
  let want = Math.round(landOf(world, h) * fraction);
  const parcels = h.parcels.map((id) => world.parcels[id]).sort((a, b) => a.cells.length - b.cells.length || a.id - b.id);
  let got = 0;
  for (const parcel of parcels) {
    if (want < 2) break;
    if (parcel.cells.length <= want) { giveParcel(world, parcel, nh); want -= parcel.cells.length; got += parcel.cells.length; continue; }
    if (want < 3 || parcel.cells.length - want < 3) continue;
    let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
    for (const i of parcel.cells) { const x = i % world.width, y = (i / world.width) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const wide = x1 - x0 >= y1 - y0;
    const sorted = [...parcel.cells].sort((a, b) => {
      const ax = a % world.width, ay = (a / world.width) | 0, bx = b % world.width, by = (b / world.width) | 0;
      return wide ? (ay - by || ax - bx) : (ax - bx || ay - by);
    });
    const cells = sorted.splice(sorted.length - want, want);
    const piece = newParcel(world, nh.id, cells, parcel.slope);
    piece.from = parcel.id;
    parcel.cells = sorted;
    got += cells.length; want = 0;
  }
  return got;
}

// A house does not hold every line of a family for ever. A married man who is neither its head nor the head's own
// son (a brother, a nephew, a cousin) takes his wife and children and sets up on his own once the house is full;
// in a very full house the head's younger married sons go too. Where land is shared out he takes his part of it;
// where one heir takes all he takes his tools and a little grain.
export function stepFission(world) {
  const rng = stream(world, 'fission', world.year);
  const partible = world.rules.inheritance.kind === 'partible';
  for (const h of activeHouseholds(world)) {
    const folk = membersOf(world, h).filter(present);
    if (folk.length < 7) continue;
    const head = person(world, h.head);
    if (!head) continue;
    const married = folk.filter((p) => p.sex === 'm' && p.id !== head.id && ageOf(world, p) >= 20 && p.spouse >= 0 && present(world.people[p.spouse]) && world.people[p.spouse].hh === h.id);
    const descends = (p) => { for (let q = p, k = 0; q && k < 6; k++) { if (q.father === head.id || q.mother === head.id) return true; q = q.father >= 0 ? world.people[q.father] : null; } return false; };
    const side = married.filter((p) => !descends(p));
    const sons = married.filter((p) => p.father === head.id).sort((a, b) => a.born - b.born || a.id - b.id).slice(1);
    let who = null;
    if (side.length && rng.chance(folk.length >= 10 ? 0.5 : 0.25)) who = side.sort((a, b) => a.born - b.born || a.id - b.id)[0];
    else if (sons.length && folk.length >= 12 && rng.chance(0.2)) who = sons[0];
    if (!who) continue;
    const branch = branchOf(world, h, who);
    if (branch.length >= folk.length || branch.some((p) => p.id === head.id)) continue;
    const men = (list) => Math.max(1, list.filter((p) => p.sex === 'm' && ageOf(world, p) >= 16).length);
    const fraction = Math.min(0.5, men(branch) / men(folk));
    const nh = addHousehold(world, who);
    nh.surname = h.surname; nh.lore = [...h.lore]; nh.tech = { ...h.tech };
    for (const p of branch) moveTo(world, p, nh);
    const part = partible ? fraction : fraction * 0.2;
    const land = partible ? shareLand(world, h, nh, fraction) : 0;
    nh.grain = h.grain * part; h.grain -= nh.grain;
    nh.sheep = Math.floor(h.sheep * part); h.sheep -= nh.sheep;
    nh.coin = h.coin * part; h.coin -= nh.coin;
    nh.assart = land < 8;
    const event = note(world, 'household-split', { from: h.id, to: nh.id, who: who.id, head: head.id, n: branch.length, land, son: who.father === head.id }, [partible ? null : world.rules.inheritance.event, recent(world, 'holdings-small', 15)]);
    nh.origin = event.id; nh.originYear = world.year;
    world.yearStats.splits++;
  }
}

// ---------------------------------------------------------------------------------------------
// Coming and going

export function leave(world, p, why) {
  if (!present(p)) return;
  p.left = world.year; p.how = why;
  const h = world.households[p.hh];
  h.members = h.members.filter((id) => id !== p.id);
  if (h.head === p.id) world.pendingSuccession.push({ hh: h.id, dead: p.id, event: null });
}

export function householdLeaves(world, h, causes) {
  const folk = membersOf(world, h).filter(present);
  const head = person(world, h.head);
  const event = note(world, 'emigration', { n: folk.length, hh: h.id, who: head ? head.id : -1, whole: true }, causes);
  for (const p of folk) { p.left = world.year; p.how = 'left'; }
  h.members = [];
  h.alive = false; h.ended = world.year;
  for (const id of [...h.parcels]) giveParcel(world, world.parcels[id], null);
  world.yearStats.left += folk.length;
  return event;
}

export function stepMigration(world) {
  const rng = stream(world, 'migration', world.year);
  const impartible = world.rules.inheritance.kind === 'impartible';
  // In a hungry year a house that cannot feed everyone sends a half-grown child out of the valley to work for
  // strangers: one mouth fewer. Some come back grown, with what they saw; some are not heard of again.
  if (world.hungerEvent) {
    const draw = stream(world, 'service', world.year);
    const sent = [];
    for (const h of activeHouseholds(world)) {
      if (!(h.hunger < 0.9)) continue;
      const young = membersOf(world, h).filter((p) => present(p) && p.id !== h.head && ageOf(world, p) >= 10 && ageOf(world, p) <= 15).sort((a, b) => a.born - b.born || a.id - b.id);
      if (young.length && draw.chance(0.45)) sent.push({ p: young[0], h });
    }
    if (sent.length) {
      const first = sent[0];
      const event = note(world, 'sent-out', { n: sent.length, who: first.p.id, from: first.h.head, age: ageOf(world, first.p), girl: first.p.sex === 'f' }, [world.hungerEvent]);
      for (const { p } of sent) {
        leave(world, p, 'service');
        if (draw.chance(0.55)) world.returns.push({ id: p.id, year: world.year + 5 + draw.int(6), service: event.id });
      }
      world.yearStats.left += sent.length;
    }
  }
  // Young people with no prospect go.
  const gone = [];
  for (const p of world.people) {
    if (!present(p) || p.spouse >= 0) continue;
    const age = ageOf(world, p);
    if (age < 17 || age > 32) continue;
    const h = world.households[p.hh];
    if (h.head === p.id) continue;
    const perMouth = landOf(world, h) / Math.max(1, mouths(world, h));
    let chance = 0.012 + (world.ways.townWork ? 0.03 : 0) + (world.ways.rail ? 0.02 : 0) + (world.ways.townWork && world.trades && world.trades.school ? 0.012 : 0);
    // Too little land to stay on: reckoned by what the land gives now, not what it gave the first settlers.
    const plenty = world.plenty || 1;
    if (perMouth < 10 / plenty) chance += 0.14; else if (perMouth < 15 / plenty) chance += 0.06;
    if (h.score < 1.0) chance += 0.07; else if (h.score < 1.2) chance += 0.025;
    if (h.hunger < 0.9) chance += 0.08;
    if (impartible && p.sex === 'm') {
      const head = person(world, h.head);
      const heir = membersOf(world, h).filter((q) => q.sex === 'm' && q.father === p.father && q.father >= 0).every((q) => q.born >= p.born);
      if (head && !heir) chance += 0.07;
    }
    if (rng.chance(chance)) gone.push(p);
  }
  if (gone.length) {
    for (const p of gone) {
      leave(world, p, 'left');
      // Some of those who went to the town come back, with a little money and what they saw there.
      if (world.ways.townWork && rng.chance(0.2)) world.returns.push({ id: p.id, year: world.year + 4 + rng.int(7), town: true });
    }
    world.yearStats.left += gone.length;
    if (gone.length >= 2) {
      const why = [world.hungerEvent, impartible ? world.rules.inheritance.event : null, recent(world, 'holdings-small', 20), world.ways.townWork ? world.ways.townWork.event : null];
      note(world, 'emigration', { n: gone.length, who: gone[0].id, whole: false, town: !!world.ways.townWork }, why);
    }
  }
  // A family the village has turned its back on does not stay long.
  for (const h of activeHouseholds(world)) {
    if (h.shunned === undefined || world.year - h.shunned < 1 || world.year - h.shunned > 5) continue;
    if (rng.chance(0.3) && activeHouseholds(world).length > 3) householdLeaves(world, h, [h.shunnedEvent, h.origin]);
  }
  // Whole households that have nothing left go too.
  for (const h of activeHouseholds(world)) {
    if (h.hunger < 0.8) h.hungryYears++; else h.hungryYears = Math.max(0, h.hungryYears - 1);
    const landless = landOf(world, h) < 6;
    if (landless) h.noLandYears++; else h.noLandYears = 0;
    if (h.craft) continue;
    if ((h.hungryYears >= 2 && landless) || h.noLandYears >= 3 || h.hungryYears >= 4) {
      if (rng.chance(0.6) && activeHouseholds(world).length > 3) {
        householdLeaves(world, h, [h.seizure, world.hungerEvent, h.origin >= 0 && world.year - (h.originYear || 0) < 12 ? h.origin : null]);
      }
    }
  }
}

// A family comes to the valley for a reason, and the reason decides what they bring and how long they stay
// strangers: `war` (they ran from the fighting outside, with nothing), `kin` (the son of a man who left the valley
// a generation ago comes back to his father's place), `land` (ground lies ownerless), `road` (they came up the road).
export function arrive(world, rng, causes, foreign, via = 'road') {
  let why = via, father = null;
  const war = world.outside.war;
  if (war && rng.chance(0.6)) { why = 'war'; foreign = true; causes = [...causes, war]; }
  else {
    const gone = world.people.filter((p) => p.sex === 'm' && p.how === 'left' && p.left >= 0 && p.died < 0 && world.year - p.left >= 24 && world.year - p.left <= 50 && p.left - p.born >= 15 && !p.sonBack);
    if (gone.length && rng.chance(0.12)) { why = 'kin'; foreign = false; father = gone[rng.int(gone.length)]; father.sonBack = true; }
  }
  const origin = foreign ? 'foreign' : 'valley';
  const h = addHousehold(world, null);
  // A son born outside is younger than his father's leaving.
  const man = addPerson(world, rng, { sex: 'm', born: father ? world.year - 22 - rng.int(Math.max(1, Math.min(14, world.year - father.left - 22))) : world.year - 22 - rng.int(14), hh: h.id, origin });
  const wife = addPerson(world, rng, { sex: 'f', born: world.year - 19 - rng.int(12), hh: h.id, origin });
  man.spouse = wife.id; wife.spouse = man.id; h.head = man.id;
  const kids = rng.int(4);
  for (let k = 0; k < kids; k++) addPerson(world, rng, { sex: rng.chance(0.5) ? 'm' : 'f', born: world.year - 1 - rng.int(9), mother: wife.id, father: man.id, hh: h.id, origin });
  h.grain = mouths(world, h) * 260; h.sheep = 2 + rng.int(5); h.coin = 10 + rng.int(25);
  // Those who ran from a war come with half a winter's food and no beasts.
  if (why === 'war') { h.grain = mouths(world, h) * 130; h.sheep = 0; h.coin = rng.int(6); }
  h.incomer = true;
  // How long the valley goes on calling them strangers, unless a marriage ends it sooner.
  h.strangeUntil = world.year + (why === 'kin' ? 8 : why === 'land' ? 20 : 30);
  if (father) {
    man.father = father.id;
    const called = father.byname || father.surname || (father.hh >= 0 ? world.households[father.hh].surname : null);
    if (called) { man.byname = called; if (world.rules.surnames) h.surname = called; }
  } else if (foreign) { man.byname = coinSurname(world, rng); man.bynameGloss = 'outside'; }
  const tech = world.techniques;
  if (rng.chance(world.outside.road ? 0.6 : 0.35)) h.tech.threeField = true;
  // Why the ground they take is empty, where that is what brought them.
  const after = why !== 'land' ? null : causes.some((c) => c && c.type === 'epidemic-deaths') ? 'plague' : causes.some((c) => c && c.type === 'famine') ? 'famine' : causes.some((c) => c && c.type === 'household-ended') ? 'ended' : null;
  const ended = after === 'ended' ? causes.find((c) => c && c.type === 'household-ended') : null;
  const event = note(world, 'immigration', { hh: h.id, who: man.id, foreign, n: 2 + kids, why, after, kin: father ? father.id : -1, away: father ? world.year - father.left : 0,
    of: ended ? world.households[ended.hh].head : -1, ago: ended ? world.year - ended.y : 0,
    threeField: h.tech.threeField && !(tech.threeField && tech.threeField.known) }, causes);
  h.origin = event.id; h.originYear = world.year;
  if (foreign) carry(world, h, 'strangers', event);
  world.yearStats.arrived += 2 + kids;
  return { h, event };
}

// ---------------------------------------------------------------------------------------------
// Grudges, disputes, feuds

const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
export function grudgeLevel(world, a, b) { const g = world.grudges.get(key(a, b)); return g ? g.level : 0; }
export function addGrudge(world, a, b, amount, cause) {
  if (a === b) return null;
  const k = key(a, b);
  const g = world.grudges.get(k) || { a: Math.min(a, b), b: Math.max(a, b), level: 0, causes: [], feud: null };
  g.level += amount;
  if (cause) g.causes.push(cause.id);
  world.grudges.set(k, g);
  return g;
}
function easeGrudge(world, a, b, amount) {
  const g = world.grudges.get(key(a, b));
  if (g) g.level = Math.max(0, g.level - amount);
}

export function neighbourPairs(world) {
  const pairs = new Map();
  const out = [0, 0, 0, 0];
  for (const parcel of world.parcels) {
    if (parcel.hh < 0) continue;
    for (const i of parcel.cells) {
      const n = neighbours4(world, i, out);
      for (let k = 0; k < n; k++) {
        const q = world.parcel[out[k]];
        if (q < 0 || q === parcel.id) continue;
        const other = world.parcels[q].hh;
        if (other < 0 || other === parcel.hh) continue;
        const kk = key(parcel.hh, other);
        pairs.set(kk, (pairs.get(kk) || 0) + 1);
      }
    }
  }
  return pairs;
}

export function stepSociety(world) {
  const rng = stream(world, 'society', world.year);
  const households = activeHouseholds(world);
  const alive = new Set(households.map((h) => h.id));
  const calm = world.customs.some((c) => c.alive && c.strength >= 40 && (c.kind === 'first-loaf' || c.kind === 'procession'));
  // The steward's court is there to go to once the lord keeps a clerk in reach, and the village may have agreed
  // not to go to it.
  const clerk = clerkOf(world);
  const ownLaw = world.customs.some((c) => c.alive && c.kind === 'own-law' && c.strength >= 40);
  const disputes = [];
  // Lines that have been walked and marked with stones are not argued over while the stones stand.
  // The stones belong to the ground: they hold for whoever has the land on either side of them now.
  const meres = new Set();
  for (const w of world.works) {
    if (!w.alive || w.kind !== 'mere') continue;
    const sides = sidesOf(world, w.cell);
    if (sides) meres.add(key(sides[0], sides[1]));
  }
  // Brothers who have just divided a holding argue about the line between them.
  for (const h of households) {
    if (h.origin < 0 || world.year - (h.originYear || 0) > 12) continue;
    const origin = world.events[h.origin];
    if (origin.type !== 'inheritance' || !origin.split) continue;
    for (const other of origin.to) {
      if (other <= h.id || !alive.has(other) || meres.has(key(h.id, other))) continue;
      if (rng.chance(0.03)) disputes.push({ kind: 'boundary', a: h.id, b: other, causes: [origin] });
    }
  }
  // New ground left by the river, with a claimant on either side.
  for (const claim of world.newLandClaims) {
    if (alive.has(claim.a) && alive.has(claim.b)) disputes.push({ kind: 'new-land', a: claim.a, b: claim.b, causes: [claim.event], cells: claim.cells });
  }
  world.newLandClaims = [];
  // Straying beasts.
  const pairs = neighbourPairs(world);
  for (const [k, shared] of pairs) {
    const [a, b] = k.split('|').map(Number);
    const ha = world.households[a], hb = world.households[b];
    if (!ha.alive || !hb.alive) continue;
    const beasts = Math.max(ha.sheep, hb.sheep);
    const hedged = ha.tech.hedges && hb.tech.hedges;
    if (beasts > 6 && !hedged && rng.chance(0.00022 * Math.min(30, beasts) * Math.min(3, shared / 6))) {
      disputes.push({ kind: 'strays', a, b, causes: [world.pasture && world.pasture.over] });
    }
    // Along a line nobody has marked, a plough takes a furrow more each year until the neighbour notices.
    // Against a family nobody knows yet the plough is bolder, on however short a line, and it is theirs to complain.
    const newA = ha.strangeUntil > world.year, newB = hb.strangeUntil > world.year, bold = newA !== newB;
    if (shared >= (bold ? 2 : 4) && !meres.has(k) && rng.chance(0.00013 * (bold ? 6 : 1) * Math.min(3, shared / 6))) {
      disputes.push(newB && bold ? { kind: 'boundary', a: b, b: a, causes: [], creep: true } : { kind: 'boundary', a, b, causes: [], creep: true });
    }
  }
  // Where there is a pound most strays end there and not in a quarrel: the owner of the bigger flock pays to
  // have his beasts back. A house fined twice in ten years takes it as a thing done to it by the pound's keeper.
  const pound = world.works.find((w) => w.alive && w.kind === 'pound' && w.hh >= 0 && world.households[w.hh].alive);
  const heard = [];
  for (const d of disputes) {
    if (d.kind !== 'strays' || !pound || !rng.chance(0.5)) { heard.push(d); continue; }
    const ha = world.households[d.a], hb = world.households[d.b];
    const owner = ha.sheep >= hb.sheep ? ha : hb;
    if (owner.coin > 0) owner.coin -= Math.min(owner.coin, 2);
    world.poundYear = (world.poundYear || 0) + 1;
    owner.pounded = (owner.pounded || []).filter((y) => world.year - y <= 10);
    owner.pounded.push(world.year);
    if (owner.pounded.length >= 2 && owner.id !== pound.hh) {
      const event = note(world, 'impounded', { hh: owner.id, who: owner.head, hayward: world.households[pound.hh].head, times: owner.pounded.length }, [pound.event]);
      const g = addGrudge(world, owner.id, pound.hh, 2.2, event);
      const keeper = world.households[pound.hh];
      if (g.level >= 4 && !g.feud && person(world, owner.head) && person(world, keeper.head)) g.feud = note(world, 'feud', { a: owner.id, b: keeper.id, who: [owner.head, keeper.head], pound: true }, g.causes.slice(-3));
      owner.pounded = [];
    }
  }
  for (const d of heard.slice(0, 3)) {
    const ha = world.households[d.a], hb = world.households[d.b];
    const pa = person(world, ha.head), pb = person(world, hb.head);
    if (!pa || !pb) continue;
    const grim = (pa.temper === 'grim' ? 1 : 0) + (pb.temper === 'grim' ? 1 : 0);
    // A quiet headman talks a quarrel down before it sets; a grim one takes a side.
    const seat = seatTemper(world);
    const sour = rng.chance(0.3 + 0.2 * grim - (calm ? 0.15 : 0) + (seat === 'quiet' ? -0.1 : seat === 'grim' ? 0.06 : 0) + Math.min(0.3, grudgeLevel(world, d.a, d.b) * 0.1));
    const event = note(world, 'dispute', d.creep ? { kind: d.kind, a: d.a, b: d.b, who: [pa.id, pb.id], sour, creep: true } : { kind: d.kind, a: d.a, b: d.b, who: [pa.id, pb.id], sour }, d.causes);
    const g = addGrudge(world, d.a, d.b, sour ? 2.2 : 0.7, event);
    world.yearStats.disputes++;
    if (d.kind === 'strays') world.strayDisputes.push(event);
    if (d.kind === 'new-land') world.newLandDisputes.push(event);
    // A line argued over twice, or once bitterly, is walked with the headman and marked with stones, which
    // takes some of the heat out of it before the two houses stop speaking.
    const sued = sour && clerk && !g.feud && (d.kind === 'boundary' || d.kind === 'new-land') && suit(world, rng, d, event, g, clerk, seat, ownLaw, meres);
    if (d.kind === 'boundary' && !g.feud && !sued) {
      const rows = world.boundaryRows || (world.boundaryRows = new Map());
      const k = key(d.a, d.b), before = rows.get(k) || 0;
      rows.set(k, before + 1);
      // A quiet headman is the likeliest to walk a line with both houses; a grim one would sooner name a winner.
      // A village that keeps its quarrels at home expects him to.
      if ((sour || before >= 1) && person(world, world.headman) && !meres.has(k) && rng.chance((seat === 'quiet' ? 0.85 : seat === 'grim' ? 0.4 : 0.6) + (ownLaw ? 0.15 : 0))) setMeres(world, d, event, g, before >= 1);
    }
    if (g.level >= 4 && !g.feud) {
      g.feud = note(world, 'feud', { a: d.a, b: d.b, who: [pa.id, pb.id] }, g.causes.slice(-3));
    }
  }
  // Stones stand for as long as the ground is worked and anyone can say whose they are: three generations.
  // Now and then the poorer neighbour, if he is a hard man, shifts one in the night.
  const lines = new Set();
  for (const w of world.works) {
    if (!w.alive || w.kind !== 'mere') continue;
    // Ground that lies ownerless for a while keeps its stones; ground the river or a house has taken does not.
    if (world.year - w.built > 90 || world.parcel[w.cell] < 0) { w.alive = false; continue; }
    const sides = sidesOf(world, w.cell);
    if (!sides || lines.has(w.event) || w.built === world.year) continue;
    lines.add(w.event);
    const ha = world.households[sides[0]], hb = world.households[sides[1]];
    if (!alive.has(ha.id) || !alive.has(hb.id)) continue;
    const poor = landOf(world, ha) <= landOf(world, hb) ? ha : hb, rich = poor === ha ? hb : ha;
    const mover = person(world, poor.head), other = person(world, rich.head);
    // Once is enough for a line: after that everyone watches it.
    const moved = world.meresMoved || (world.meresMoved = new Set());
    if (!mover || !other || mover.temper !== 'grim' || moved.has(w.event) || !rng.chance(0.02)) continue;
    moved.add(w.event);
    const event = note(world, 'mere-moved', { a: poor.id, b: rich.id, who: [mover.id, other.id], steps: 2 + rng.int(4), cell: w.cell }, [w.event]);
    const g = addGrudge(world, poor.id, rich.id, 3, event);
    // With a steward to go to, the neighbour need not bear it. Nobody doubts who did it, and a man who moves
    // stones in the night does not pay a fine: the steward's men set the stone back and take two of his sheep.
    if (clerk && poor.sheep >= 2 && rich.coin >= COURT_FEE && rng.chance(ownLaw ? 0.06 : 0.4)) {
      rich.coin -= COURT_FEE; poor.sheep -= 2; rich.sheep += 1;
      const judged = note(world, 'court', { matter: 'stone', a: rich.id, b: poor.id, who: [other.id, mover.id], plaintiff: other.id, paid: false, bigger: true, plain: true, against: ownLaw }, [event, clerk]);
      g.level += 0.6; g.causes.push(judged.id);
    }
    if (g.level >= 4 && !g.feud) g.feud = note(world, 'feud', { a: poor.id, b: rich.id, who: [mover.id, other.id] }, g.causes.slice(-3));
  }
  stepCourt(world, households, alive, clerk, ownLaw);
  // A sickness that comes within two years of a family of strangers is laid at their door. Nobody does anything:
  // nobody speaks to them either. A grim headman says it aloud; a quiet one will not hear it said.
  const sick = world.outsideNow.epidemic && world.outsideNow.epidemic.deaths;
  if (sick && sick.n >= 3) {
    const newcomers = households.filter((h) => h.incomer && h.strangeUntil > world.year && world.year - (h.originYear || 0) <= 2 && h.shunned === undefined && h.origin >= 0 && world.events[h.origin].why !== 'kin' && person(world, h.head));
    const temper = seatTemper(world);
    if (newcomers.length && rng.chance((temper === 'grim' ? 0.7 : temper === 'quiet' ? 0.2 : 0.45) - (calm ? 0.15 : 0))) {
      const h = newcomers.reduce((a, b) => ((b.originYear || 0) > (a.originYear || 0) ? b : a));
      const event = note(world, 'incomers-blamed', { hh: h.id, who: h.head, dead: sick.n, years: world.year - (h.originYear || world.year) }, [sick, h.origin]);
      h.shunned = world.year; h.shunnedEvent = event.id;
      const others = households.filter((o) => o.id !== h.id).sort((a, b) => landOf(world, b) - landOf(world, a) || a.id - b.id).slice(0, 3);
      for (const o of others) addGrudge(world, h.id, o.id, 1.6, event);
    }
  }
  // Time, shared trouble and new heads of house wear grudges down.
  for (const [k, g] of [...world.grudges]) {
    g.level *= 0.975;
    if (world.weather.flood && world.weather.flood.great && g.feud && rng.chance(0.35)) {
      g.level -= 2.5;
      if (g.level < 2 && alive.has(g.a) && alive.has(g.b)) {
        note(world, 'reconciliation', { a: g.a, b: g.b, how: 'flood', who: [world.households[g.a].head, world.households[g.b].head] }, [g.feud, world.weather.flood]);
        g.feud = null;
      }
    }
    if (g.feud && g.level < 1.5) {
      if (alive.has(g.a) && alive.has(g.b)) note(world, 'reconciliation', { a: g.a, b: g.b, how: 'time', who: [world.households[g.a].head, world.households[g.b].head] }, [g.feud]);
      g.feud = null;
    }
    if (g.level < 0.3 && !g.feud) world.grudges.delete(k);
    if (!alive.has(g.a) || !alive.has(g.b)) world.grudges.delete(k);
  }
  stepSeat(world, households);
}

// ---------------------------------------------------------------------------------------------
// How quarrels are ended: stones on the line, and the steward's court
// ---------------------------------------------------------------------------------------------

// Whose ground a stone stands on, and whose lies next to it: the two houses it keeps apart today.
function sidesOf(world, cell) {
  const p = world.parcel[cell];
  const own = p >= 0 ? world.parcels[p].hh : -1;
  if (own < 0) return null;
  const out = [0, 0, 0, 0], n = neighbours4(world, cell, out);
  for (let k = 0; k < n; k++) {
    const q = world.parcel[out[k]];
    const other = q >= 0 ? world.parcels[q].hh : -1;
    if (other >= 0 && other !== own) return [own, other];
  }
  return null;
}

// Up to three stones along the line where two holdings touch, set on the first house's side of it.
function setMeres(world, d, dispute, grudge, again, court = false) {
  const A = world.households[d.a], B = world.households[d.b];
  const mine = new Set(B.parcels);
  const edge = [], out = [0, 0, 0, 0];
  for (const id of A.parcels) {
    for (const i of world.parcels[id].cells) {
      const n = neighbours4(world, i, out);
      for (let k = 0; k < n; k++) if (world.parcel[out[k]] >= 0 && mine.has(world.parcel[out[k]])) { edge.push(i); break; }
    }
  }
  if (!edge.length) return;
  edge.sort((x, y) => x - y);
  const picks = edge.length <= 3 ? edge : [edge[0], edge[edge.length >> 1], edge[edge.length - 1]];
  const pair = key(d.a, d.b);
  // The headman cannot be the witness to his own line: then the oldest man of another house is.
  const party = world.headman === A.head || world.headman === B.head;
  const event = note(world, 'mere-stones', court ? { a: d.a, b: d.b, who: [A.head, B.head], by: -1, cell: picks[0], n: picks.length, cells: edge.length, again, court: true }
    : { a: d.a, b: d.b, who: [A.head, B.head], by: party ? -1 : world.headman, cell: picks[0], n: picks.length, cells: edge.length, again }, [dispute]);
  for (const cell of picks) world.works.push({ id: world.works.length, kind: 'mere', cell, built: world.year, alive: true, place: -1, pair, a: d.a, b: d.b, event: event.id });
  if (court) return event;
  grudge.level = Math.max(0, grudge.level - 1.5);
  // A line settled at home is what the village's own law is for.
  const own = world.customs.find((c) => c.alive && c.kind === 'own-law');
  if (own) own.strength = Math.min(100, own.strength + 10);
  return event;
}

// The clerk's coming, once seen, is kept: stepSociety runs every year from the first, so a look at the last
// year is enough to catch it.
function clerkOf(world) {
  if (!(world.clerkEvent >= 0)) { const seen = recent(world, 'clerk', 1); world.clerkEvent = seen ? seen.id : -1; }
  return world.clerkEvent >= 0 ? world.events[world.clerkEvent] : null;
}

// What it costs to be heard, and what the house found against is made to pay: the price of two sheep.
const COURT_FEE = 4, COURT_FINE = 12;

// A quarrel over a line that has turned sour, taken to the steward by the house that does not trust the village
// to judge it: a family still called strangers, a man whose neighbour is the headman himself, or one who has
// heard a hard headman name the winner already. The steward has the ground measured and finds for one house.
// He tends to find for the one with more land, whoever came to him.
function suit(world, rng, d, dispute, g, clerk, seat, ownLaw, meres) {
  const ha = world.households[d.a], hb = world.households[d.b];
  const bigger = landOf(world, ha) >= landOf(world, hb) ? ha : hb, smaller = bigger === ha ? hb : ha;
  // The one who says the furrow is his brings it; between brothers, or over new ground, the one with less.
  const plaintiff = d.creep ? ha : smaller, defendant = plaintiff === ha ? hb : ha;
  const strange = plaintiff.strangeUntil > world.year;
  const over = world.headman === defendant.head ? 'party' : seat === 'grim' && world.headman !== plaintiff.head ? 'grim' : '';
  let p = 0.16 + (strange ? 0.3 : 0) + (over === 'party' ? 0.35 : over === 'grim' ? 0.12 : 0) - (seat === 'quiet' ? 0.05 : 0);
  if (ownLaw) p *= 0.15;
  if (!rng.chance(p) || plaintiff.coin < COURT_FEE) return false;
  const winner = rng.chance(0.65) ? bigger : smaller, loser = winner === ha ? hb : ha;
  const paid = loser.coin >= COURT_FINE + (loser === plaintiff ? COURT_FEE : 0) && person(world, loser.head).temper !== 'grim';
  if (!paid && loser.sheep < 2) return false;
  plaintiff.coin -= COURT_FEE;
  const event = note(world, 'court', { matter: 'line', a: winner.id, b: loser.id, who: [winner.head, loser.head], plaintiff: plaintiff.head, paid, bigger: winner === bigger, strange, over, against: ownLaw }, [dispute, clerk]);
  if (paid) { loser.coin -= COURT_FINE; winner.coin += COURT_FINE * 0.75; g.level = Math.max(0, g.level - 1.2); }
  else { loser.sheep -= 2; winner.sheep += 1; g.level += 1.5; g.causes.push(event.id); }
  g.court = world.year;
  // The steward's man sets the stones himself, and nobody argues with where.
  if (d.kind === 'boundary' && !meres.has(key(d.a, d.b))) setMeres(world, d, event, g, false, true);
  return true;
}

// A feud that has run for years can be taken before the steward too. He finds for one house and fines the
// other; a fine that is paid ends the matter, one that cannot be paid makes it worse.
function stepCourt(world, households, alive, clerk, ownLaw) {
  if (!clerk) return;
  const rng = stream(world, 'court', world.year);
  for (const g of world.grudges.values()) {
    if (!g.feud || world.year - g.feud.y < 10 || !alive.has(g.a) || !alive.has(g.b) || (g.court && world.year - g.court < 20)) continue;
    if (!rng.chance(ownLaw ? 0.015 : 0.05)) continue;
    const ha = world.households[g.a], hb = world.households[g.b];
    if (!person(world, ha.head) || !person(world, hb.head)) continue;
    const bigger = landOf(world, ha) >= landOf(world, hb) ? ha : hb, smaller = bigger === ha ? hb : ha;
    const winner = rng.chance(0.65) ? bigger : smaller, loser = winner === ha ? hb : ha;
    // The fine is the price of two sheep. A hard man will not pay it, and a house without the coin cannot:
    // then the steward's men take the sheep themselves.
    const fine = 12;
    const paid = loser.coin >= fine && person(world, loser.head).temper !== 'grim';
    if (!paid && loser.sheep < 2) continue;
    g.court = world.year;
    const feud = world.events[g.feud.id];
    const event = note(world, 'court', { matter: 'feud', a: winner.id, b: loser.id, who: [winner.head, loser.head], paid, bigger: winner === bigger, years: world.year - feud.y, against: ownLaw }, [feud, clerk]);
    if (paid) {
      loser.coin -= fine; winner.coin += fine * 0.75;       // the steward keeps his quarter
      g.level = Math.min(g.level, 1);
      note(world, 'reconciliation', { a: g.a, b: g.b, how: 'court', who: [ha.head, hb.head] }, [feud, event]);
      g.feud = null;
    } else {
      loser.sheep -= 2; winner.sheep += 1;
      g.level += 1.5;
      g.causes.push(event.id);
    }
    return;                                                  // one case a year
  }
}

// ---------------------------------------------------------------------------------------------
// The headman's seat
// ---------------------------------------------------------------------------------------------
// The valley has one headman at a time. He is usually the man with the most land, but not always: a
// well-remembered headman's son is preferred, a man at odds with half the village is passed over, and
// two houses of the same weight contend for it. A term ends by death, by an old man stepping aside,
// or by the village ceasing to listen to him. What he is like (his own temper, drawn at birth) colours
// what is done while he sits: see `seatTemper` and its callers.

// What a headman is known to have done, read off the ledger at the end of his term.
const DEEDS = ['bridge-built', 'bank-built', 'bank-mended', 'granary-built', 'shrine-built', 'bell-hung', 'market-granted', 'school-built', 'rule-made', 'granary-sold'];

export function seatTemper(world) {
  const p = person(world, world.headman);
  return p && present(p) ? p.temper : 'plain';
}

// How much ill will stands between a house and the rest.
function troubleOf(world, hh) {
  let sum = 0;
  for (const g of world.grudges.values()) if (g.a === hh || g.b === hh) sum += g.level;
  return sum;
}

function stepSeat(world, households) {
  const rng = stream(world, 'seat', world.year);
  const landRank = (hh) => households.filter((o) => landOf(world, o) > landOf(world, world.households[hh])).length;
  let current = person(world, world.headman);
  let seat = world.seat || null;
  let end = null, removal = null;
  // A man who has stood aside for his years does not take the seat again.
  // Nobody is led by a man the valley still calls a stranger.
  const fit = (p) => p && present(p) && p.sex === 'm' && ageOf(world, p) >= 25 && !p.aside && !(world.households[p.hh].strangeUntil > world.year);
  if (current && present(current) && seat && seat.who === current.id) {
    if (!households.some((h) => h.head !== current.id && fit(person(world, h.head)))) return;   // nobody else to turn to
    const years = world.year - seat.since;
    // Hunger seldom follows a sale closely (the store is sold when it is full), so the memory has to be long.
    const famine = world.hungerEvent || null;
    const sold = famine ? recent(world, 'granary-sold', 30, (e) => e.who === current.id) : null;
    const breach = world.weather.bankBreach && world.weather.bankBreach.how === 'neglect' ? world.weather.bankBreach : null;
    // His house has to have lost ground, not merely been overtaken: a quarter of what it held when he sat down.
    const held = landOf(world, world.households[current.hh]);
    const sunk = households.length >= 9 && years >= 6 && held * 4 <= (seat.land || 0) * 3 && landRank(current.hh) >= Math.ceil(households.length / 3);
    seat.sunk = sunk ? (seat.sunk || 0) + 1 : 0;
    let why = null, causes = [];
    if (sold && rng.chance(0.8)) { why = 'granary'; causes = [famine, sold]; }
    else if (breach && years >= 3 && rng.chance(0.6)) { why = 'breach'; causes = [breach]; }
    else if (seat.sunk >= 4 && rng.chance(0.25)) { why = 'land'; causes = [recent(world, 'land-seized', 12, (e) => e.from === current.hh), recent(world, 'land-lost', 12, (e) => e.who === current.id)]; }
    if (why) {
      removal = note(world, 'headman-removed', { who: current.id, why, years, dead: world.yearStats.hungerDead || 0 }, causes);
      // A house that has been turned out is not turned to again while people remember why.
      world.seatBar = { hh: current.hh, until: world.year + (why === 'granary' ? 25 : 12) };
      end = 'removed';
    } else if (ageOf(world, current) >= 70 && years >= 3 && rng.chance(0.08)) end = 'aside';
  } else if (!current || !present(current)) end = 'died';
  if (!end) {
    if (current && !seat) world.seat = { who: current.id, since: world.year, by: 'land', line: 1, land: landOf(world, world.households[current.hh]) };
    return;
  }

  const before = world.headman;
  const old = person(world, before);
  const heads = households.map((h) => person(world, h.head)).filter((p) => fit(p) && p.id !== before);
  if (!heads.length) return;
  if (end === 'aside') old.aside = true;
  const land = (p) => landOf(world, world.households[p.hh]);
  heads.sort((a, b) => land(b) - land(a) || a.born - b.born || a.id - b.id);
  const barred = world.seatBar && world.year < world.seatBar.until ? world.seatBar.hh : -1;
  const open = heads.filter((p) => p.hh !== barred);
  const field = open.length ? open : heads;
  const top = field[0], second = field[1] || null;

  // What the last man leaves behind him.
  const term = seat && old ? world.year - seat.since : 0;
  const did = [];
  if (seat && old) for (const e of world.events) if (e.y >= seat.since && e.who === before && DEEDS.includes(e.type) && !did.includes(e.type)) did.push(e.type);
  const works = did.filter((t) => t !== 'granary-sold' && t !== 'rule-made').length;
  const good = end !== 'removed' && term >= 10 && works >= 1 && !did.includes('granary-sold');

  let chosen = top, by = 'land', rival = -1, over = -1;
  const heir = old ? field.find((p) => p.father === before || (p.hh === old.hh && end !== 'removed')) : null;
  if (heir && good && land(heir) * 2 >= land(top)) { chosen = heir; by = 'heir'; }
  else if (second && households.length >= 8 && land(second) * 10 >= land(top) * 6 && troubleOf(world, top.hh) >= 5 && troubleOf(world, second.hh) < 2.5) { chosen = second; by = 'passed'; over = top.id; }
  else if (second && households.length >= 8 && second.hh !== top.hh && land(second) * 100 >= land(top) * 88 && (!old || (top.hh !== old.hh && top.father !== before))) {
    const ta = troubleOf(world, top.hh), tb = troubleOf(world, second.hh);
    chosen = tb < ta - 0.5 || (Math.abs(ta - tb) <= 0.5 && second.born < top.born) ? second : top;
    rival = chosen === top ? second.id : top.id; by = 'contest';
  }
  // Whom the man passed over is at odds with: the annals say "several houses" only when it is so.
  let foes = 0, foe = -1;
  if (by === 'passed') {
    let worst = 0;
    for (const g of world.grudges.values()) {
      if ((g.a !== top.hh && g.b !== top.hh) || g.level < 1) continue;
      foes++;
      if (g.level > worst) { worst = g.level; foe = world.households[g.a === top.hh ? g.b : g.a].head; }
    }
  }
  const kin = !!old && (chosen.father === before || chosen.hh === old.hh);
  const line = kin && seat ? (seat.line || 1) + 1 : 1;
  world.headman = chosen.id;
  const death = end === 'died' && before >= 0 ? recent(world, 'death', 2, (e) => e.who === before) : null;
  let event = null;
  if (before >= 0) {
    event = note(world, 'headman', { who: chosen.id, after: before, by, end, term, did, son: chosen.father === before, kin, line, rival, over, foes, foe, age: old && end === 'aside' ? ageOf(world, old) : 0 }, [death, removal]);
    if (by === 'contest') addGrudge(world, chosen.hh, world.people[rival].hh, 2, event);
    if (by === 'passed') addGrudge(world, world.people[over].hh, chosen.hh, 1.5, event);
    // A long term with things to show for it is talked of afterwards.
    if (end !== 'removed' && term >= 20 && works >= 2 && !did.includes('granary-sold')) {
      world.seatRemembered = note(world, 'headman-remembered', { who: before, years: term, did }, [event]);
    }
  }
  world.seat = { who: chosen.id, since: world.year, by, line, event, land: land(chosen) };
  if (!chosen.byname) giveByname(world, chosen, 'headman');
}
