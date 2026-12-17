// Layer 2, what runs wild: deer and wolves. Counted, never drawn. The deer live off the woods and the open hill;
// the wolves live off the deer and, in a hard winter, off the flocks. People stand in both chains: they eat deer
// when the corn fails, they kill wolves for their sheep's sake and later for the lord's money, and when the last
// wolf is gone the deer have nobody to fear but a keeper who works for someone else.
import { stream } from './rng.js';
import { note, recent } from './ledger.js';
import { person, present, ageOf, leave, addGrudge, membersOf, landOf, mouths, giveByname } from './people.js';

const VENISON = 45;   // kg of grain a deer is worth to a house that has none

// Called at the harvest: houses that are short send someone into the woods. Returns the kilograms brought back;
// who went, and for how many deer, is kept for the reckoning later in the year.
export function venison(world, households, shortTotal, totalNeed) {
  const wild = world.wild;
  if (!wild) return 0;
  wild.hungerTake = 0; wild.poachers = null;
  // Not every lean larder sends a man out with a bow: it takes a year in which the valley as a whole is short.
  if (shortTotal <= totalNeed * 0.05 || wild.deer < 8) return 0;
  const short = households.filter((h) => h.short > 0);
  const deer = Math.min(Math.floor(wild.deer * 0.3), Math.ceil(short.length * 0.6));
  if (deer <= 0) return 0;
  wild.hungerTake = deer;
  wild.poachers = short.map((h) => h.id);
  return deer * VENISON;
}

export function stepWild(world, households, wooded, moor) {
  const rng = stream(world, 'wild', world.year);
  const wild = world.wild || (world.wild = { deer: 60, wolves: 6, press: 0, gone: 0 });
  const sheep = households.reduce((sum, h) => sum + h.sheep, 0);
  // Room for deer: mostly the woods, a little the open hill.
  const room = Math.max(6, wooded / 45 + moor / 150);
  const law = wild.law || null;
  const keeper = law && law.hh >= 0 && world.households[law.hh].alive && world.households[law.hh].craft === 'keeper' ? world.households[law.hh] : null;

  // ---- deer ----
  const hungry = wild.hungerTake || 0;
  if (wild.deer > 0) {
    const full = Math.min(1.2, wild.deer / room);
    // A deer for a wedding or against the winter; far fewer once they are the lord's.
    const usual = households.length * (law ? 0.02 : 0.18) * Math.min(1, full);
    wild.deer += wild.deer * 0.3 * (1 - wild.deer / room) - wild.wolves * 1.4 * full - usual - hungry;
    if (wild.deer < 3) {
      // While there are woods to hold them a few always drift in from the hills beyond.
      if (room >= 9) wild.deer = 3;
      else { wild.deer = 0; wild.deerGone = world.year; note(world, 'deer-gone', {}, [recent(world, 'wood-exhausted', 60), recent(world, 'clearing', 10)]); }
    }
  } else if (room >= 13 && rng.chance(1 / 15)) {
    wild.deer = 4;
    note(world, 'deer-back', { years: world.year - (wild.deerGone || 0) }, [recent(world, 'wood-returned', 60)]);
  }
  wild.deerPressure = wild.deer / room;
  wild.room = room;
  // Too many mouths in the wood: the young trees are eaten as they come up.
  wild.press = wild.deerPressure > 0.95 ? wild.press + 1 : 0;
  if (wild.press >= 4 && !recent(world, 'deer-browse', 80)) {
    note(world, 'deer-browse', { deer: Math.round(wild.deer), wolves: Math.round(wild.wolves), law: !!law }, [recent(world, 'last-wolf', 120), law ? law.event : null, recent(world, 'clearing', 8)]);
  }

  // ---- wolves ----
  wild.wolfEvent = null;
  if (wild.wolves > 0) {
    wild.wolves += wild.wolves * 0.22 * (1 - wild.wolves / Math.max(0.5, wild.deer / 9));
    // Left alone, a pair or two always holds on: their country is wider than one valley.
    if (!wild.bounty) wild.wolves = Math.max(2, wild.wolves);
    if (world.weather.harshWinter && wild.wolves >= 4 && sheep > 15 && rng.chance(0.5)) {
      const want = Math.min(Math.round(wild.wolves * rng.range(1.5, 4)), Math.floor(sheep * 0.3));
      let taken = 0;
      for (const h of households) { const t = Math.min(h.sheep, Math.round((want * h.sheep) / sheep)); h.sheep -= t; taken += t; }
      if (taken >= 4) {
        wild.wolfEvent = note(world, 'wolf-winter', { sheep: taken }, [world.weather.events.harshWinter]);
        const hunt = world.customs.find((c) => c.kind === 'wolf-hunt' && c.alive && c.strength >= 40);
        wild.wolves *= hunt ? 0.45 : 0.75;
        // Where the lord's steward comes to market he hears of it, and puts a price on their heads. Where there is
        // no market but his clerk has been, word reaches him more slowly.
        const market = world.trades && world.trades.market ? recent(world, 'market-granted', 1000) : null;
        const clerk = market ? null : recent(world, 'clerk', 1000);
        if (!wild.bounty && taken >= 10 && (market || clerk) && rng.chance(market ? 0.6 : 0.3)) {
          wild.bounty = { since: world.year, event: note(world, 'wolf-bounty', market ? { sheep: taken } : { sheep: taken, clerk: true }, [wild.wolfEvent, market || clerk]) };
        }
      }
    }
    if (wild.bounty) {
      // Every winter someone goes after the money.
      const killed = Math.max(0.4, wild.wolves * 0.2) * rng.range(0.6, 1.4);
      const hunters = households.filter((h) => membersOf(world, h).some((p) => present(p) && p.sex === 'm' && ageOf(world, p) >= 16 && ageOf(world, p) <= 50));
      const house = hunters.length ? hunters[rng.int(hunters.length)] : null;
      if (house) house.coin += 5 * Math.min(killed, wild.wolves);
      wild.wolves -= killed;
      if (wild.wolves < 0.6) {
        const man = house ? membersOf(world, house).filter((p) => present(p) && p.sex === 'm' && ageOf(world, p) >= 16 && ageOf(world, p) <= 50).sort((a, b) => a.id - b.id)[0] : null;
        wild.wolves = 0; wild.gone = world.year;
        note(world, 'last-wolf', { who: man ? man.id : -1, years: world.year - wild.bounty.since }, [wild.bounty.event, recent(world, 'wolf-winter', 60)]);
      }
    }
  } else {
    // Nobody pays for what is not there; and in time, over the pass or down from the high ground, they come again.
    if (wild.bounty && world.year - wild.gone >= 20) wild.bounty = null;
    if (world.year - wild.gone >= 60 && wild.deer >= 25 && rng.chance(world.make.through ? 1 / 40 : 1 / 80)) {
      wild.wolves = 2.5;
      note(world, 'wolves-back', { years: world.year - wild.gone, deer: Math.round(wild.deer) }, [recent(world, 'last-wolf', 400)]);
    }
  }

  // ---- the lord's deer ----
  if (!law) {
    const clerk = recent(world, 'clerk', 1000), market = recent(world, 'market-granted', 1000);
    if (world.year >= 90 && (clerk || market) && wild.deer >= 30 && households.length >= 10 && rng.chance(1 / 40)) {
      const event = note(world, 'game-law', { deer: Math.round(wild.deer) }, [market || clerk]);
      wild.law = { since: world.year, event, hh: -1 };
    }
  } else if (!keeper) {
    // He needs a man on the spot: a house with little land of its own takes the lord's wage.
    const able = households.filter((h) => !h.craft && h.head !== world.headman && person(world, h.head));
    able.sort((a, b) => landOf(world, a) / mouths(world, a) - landOf(world, b) / mouths(world, b) || a.id - b.id);
    if (able.length) {
      const h = able[0], head = person(world, h.head);
      h.craft = 'keeper'; law.hh = h.id;
      giveByname(world, head, 'keeper');
      note(world, 'keeper', { who: head.id, hh: h.id, first: !law.kept }, [law.event]);
      law.kept = true;
    }
  } else {
    keeper.coin += 6;
    // A hungry year's hunting is poaching now, and sometimes the keeper is in the right part of the wood.
    if (hungry > 0 && wild.poachers && rng.chance(0.3)) {
      const houses = wild.poachers.map((id) => world.households[id]).filter((h) => h.alive && h.id !== keeper.id);
      if (houses.length) {
        const h = houses[rng.int(houses.length)];
        const men = membersOf(world, h).filter((p) => present(p) && p.sex === 'm' && ageOf(world, p) >= 16 && ageOf(world, p) <= 50).sort((a, b) => a.id - b.id);
        const man = men.find((p) => p.id !== h.head) || men[0] || person(world, h.head);
        // The fine is more than a short house has by it; then it is the man himself who answers.
        const pays = h.coin >= 10;
        const event = note(world, 'poaching', { who: man.id, hh: h.id, keeper: keeper.head, deer: hungry, taken: !pays && man.id !== h.head }, [world.hungerEvent, law.event]);
        if (pays) h.coin -= 10;
        else if (man.id !== h.head) { leave(world, man, 'taken'); if (rng.chance(0.7)) world.returns.push({ id: man.id, year: world.year + 2 + rng.int(4) }); }
        addGrudge(world, h.id, keeper.id, 2, event);
      }
    }
  }
  wild.hungerTake = 0; wild.poachers = null;
}
