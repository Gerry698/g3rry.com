// What a grown village adds to a farming one: houses that live by a trade and the buildings that go with them, a
// yearly market, a school, a common store against hunger, terraces on the slopes, and houses that gather away
// from the village into a hamlet with a name of its own. None of it is scheduled: each thing appears when the
// valley has what it needs, and goes again when it has not.
import { stream } from './rng.js';
import { COVER, activeHouseholds, slopeAt } from './world.js';
import { note, recent } from './ledger.js';
import { person, landOf, mouths, giveByname, seatTemper } from './people.js';
import { fell } from './cover.js';
import { work } from './economy.js';
import { floodLine, travel } from './built.js';
import { coinPlace } from './culture.js';

// The nearest free, dry, level cell to a point.
function site(world, near, radius) {
  const { width, height } = world, nx = near % width, ny = (near / width) | 0, line = floodLine(world);
  let best = -1, bestD = 1e9;
  for (let y = Math.max(0, ny - radius); y <= Math.min(height - 1, ny + radius); y++) {
    for (let x = Math.max(0, nx - radius); x <= Math.min(width - 1, nx + radius); x++) {
      const i = y * width + x, c = world.cover[i];
      if (c === COVER.RIVER || c === COVER.OXBOW || c === COVER.MARSH || world.occupied.has(i)) continue;
      if (world.rel[i] < line || slopeAt(world, i) > 45) continue;
      const d = Math.abs(x - nx) + Math.abs(y - ny);
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  return best;
}

function raise(world, kind, cell, extra = {}) {
  const w = { id: world.works.length, kind, cell, built: world.year, alive: true, place: -1, ...extra };
  world.works.push(w); world.occupied.add(cell);
  if (world.parcel[cell] >= 0) {
    const parcel = world.parcels[world.parcel[cell]];
    parcel.cells = parcel.cells.filter((c) => c !== cell);
    world.parcel[cell] = -1;
  }
  if (world.cover[cell] !== COVER.MEADOW && world.cover[cell] !== COVER.BARE) { world.cover[cell] = COVER.MEADOW; world.age[cell] = 0; }
  return w;
}

function shut(world, w) { w.alive = false; w.lostYear = world.year; world.occupied.delete(w.cell); }

// The house with least land to each mouth is the one that turns to a trade.
function takeUp(world, households, craft) {
  const had = households.find((h) => h.craft === craft && craft !== 'weaver');
  if (had) return had;
  const free = households.filter((h) => !h.craft && person(world, h.head) && h.head !== world.headman);
  free.sort((a, b) => landOf(world, a) / mouths(world, a) - landOf(world, b) / mouths(world, b) || a.id - b.id);
  const h = free[0];
  if (!h) return null;
  h.craft = craft; h.craftSince = world.year;
  giveByname(world, person(world, h.head), craft);
  return h;
}

function fee(payers, to, each) {
  for (const h of payers) {
    if (h === to || h.coin <= 0) continue;
    const pay = Math.min(h.coin, each);
    h.coin -= pay; to.coin += pay;
  }
}

export function stepTrades(world) {
  const rng = stream(world, 'trades', world.year);
  const hs = activeHouseholds(world);
  if (!hs.length) return;
  const t = world.trades || (world.trades = { smith: false, school: false, market: false });
  const live = (id) => (id >= 0 && world.households[id].alive ? world.households[id] : null);
  const coin = hs.reduce((sum, h) => sum + Math.max(0, h.coin), 0);
  const sheep = hs.reduce((sum, h) => sum + h.sheep, 0);
  const pay = (amount) => { for (const h of hs) if (h.coin > 0) h.coin -= amount * (h.coin / Math.max(1, coin)); };
  // A trade's house passes from father to son with the house; if it dies out, another takes the trade up.
  const keeper = (w, craft) => {
    let h = live(w.hh);
    if (h && h.craft !== craft) h = null;
    if (!h) { h = takeUp(world, hs, craft); w.hh = h ? h.id : -1; }
    return h;
  };
  const core = world.centre;

  // ---- the smith ----
  const iron = world.techniques.ironShare;
  let smithy = work(world, 'smithy');
  if (smithy) {
    const smith = keeper(smithy, 'smith');
    const users = hs.filter((h) => h.tech.ironShare && h !== smith);
    if (!smith || users.length < 4) {
      smithy.cold = (smithy.cold || 0) + 1;
      if (smithy.cold >= 5) {
        shut(world, smithy);
        if (smith) smith.craft = null;
        note(world, 'trade-ended', { craft: 'smith', who: smith ? smith.head : -1, years: world.year - smithy.built }, [recent(world, 'technique-lost', 6), recent(world, 'epidemic-deaths', 6), recent(world, 'famine', 6)]);
      }
    } else { smithy.cold = 0; fee(users, smith, 3); fell(world, 60); }
  } else if (iron && iron.common && hs.length >= 14 && coin >= 60 && rng.chance(0.12)) {
    const cell = site(world, core, 8);
    const smith = cell >= 0 ? takeUp(world, hs, 'smith') : null;
    if (smith) {
      pay(30); fell(world, 200);
      smithy = raise(world, 'smithy', cell, { hh: smith.id });
      note(world, 'smithy-built', { work: smithy.id, who: smith.head, hh: smith.id, again: !!recent(world, 'trade-ended', 60, (e) => e.craft === 'smith') }, [iron.common, iron.event]);
    }
  }
  t.smith = !!(smithy && smithy.alive && !smithy.cold);

  // ---- weavers: no building, a loom in the house; they sell cloth outside ----
  const spin = world.techniques.spinning;
  let weavers = hs.filter((h) => h.craft === 'weaver');
  if (world.ways.cheapCloth) {
    if (weavers.length) {
      for (const h of weavers) h.craft = null;
      note(world, 'trade-ended', { craft: 'weaver', who: weavers[0].head, n: weavers.length, years: t.weaving ? world.year - t.weaving.y : 0 }, [world.ways.cheapCloth.event]);
      weavers = [];
    }
  } else if (spin && spin.common) {
    const want = Math.min(4, Math.floor(sheep / 100));
    if (weavers.length < want && rng.chance(0.15)) {
      const h = takeUp(world, hs, 'weaver');
      if (h) {
        weavers.push(h);
        if (!t.weaving) t.weaving = note(world, 'weavers', { who: h.head, hh: h.id }, [spin.common, spin.event]);
      }
    } else if (weavers.length > want + 1) weavers.pop().craft = null;
    for (const h of weavers) h.coin += Math.min(120, (sheep * 0.8 * world.access) / weavers.length);
  } else if (weavers.length) for (const h of weavers) h.craft = null;

  // ---- the market ----
  let market = work(world, 'market');
  if (!market && world.outside.road && hs.length >= 20 && coin >= 120 && rng.chance(0.05)) {
    const cell = site(world, core, 10);
    if (cell >= 0) {
      market = raise(world, 'market', cell);
      note(world, 'market-granted', { work: market.id, who: world.headman, houses: hs.length }, [world.outside.roadEvent, recent(world, 'people-count', 40)]);
    }
  } else if (market) {
    market.thin = hs.length < 11 ? (market.thin || 0) + 1 : 0;
    if (market.thin >= 8) { shut(world, market); note(world, 'market-lapsed', { years: world.year - market.built }, [recent(world, 'epidemic-deaths', 12), recent(world, 'famine', 12), recent(world, 'emigration', 12)]); }
  }
  t.market = !!(market && market.alive);

  // ---- the school ----
  const writing = world.ways.writing;
  let school = work(world, 'school');
  if (school) {
    const teacher = keeper(school, 'teacher');
    school.thin = !writing || !teacher || hs.length < 12 ? (school.thin || 0) + 1 : 0;
    if (school.thin >= 6) {
      shut(world, school);
      if (teacher) teacher.craft = null;
      note(world, 'school-closed', { years: world.year - school.built, book: !writing }, [recent(world, 'way-lost', 10), recent(world, 'emigration', 10), recent(world, 'epidemic-deaths', 10)]);
    } else if (teacher) fee(hs, teacher, 2.5);
  } else if (writing && world.year - writing.since >= 15 && hs.length >= 24 && coin >= 160 && rng.chance(0.05)) {
    const cell = site(world, core, 8);
    const teacher = cell >= 0 ? takeUp(world, hs, 'teacher') : null;
    if (teacher) {
      pay(80); fell(world, 300);
      school = raise(world, 'school', cell, { hh: teacher.id });
      note(world, 'school-built', { work: school.id, who: world.headman, teacher: teacher.head, again: !!recent(world, 'school-closed', 80) }, [writing.event]);
    }
  }
  t.school = !!(school && school.alive);

  // ---- the common store ----
  let store = work(world, 'granary');
  const hunger = world.hungerEvent;
  if (store) {
    if (store.given > 0) {
      if (store.given >= 300 && store.fed >= 2 && !recent(world, 'granary-opened', 15)) note(world, 'granary-opened', { kg: Math.round(store.given), houses: store.fed }, [hunger, store.event]);
      store.lastUse = world.year; store.given = 0; store.fed = 0;
    } else if (!hunger) {
      // While the hunger is remembered every house pays in; after two generations without one they stop.
      const idle = world.year - store.lastUse;
      const keeper = live(world.headman >= 0 ? world.people[world.headman].hh : -1);
      const temper = seatTemper(world);
      if (world.outside.price >= 1.25 && store.grain > hs.length * 45 && keeper && rng.chance(temper === 'grim' ? 0.4 : temper === 'glad' ? 0.08 : 0.2)) {
        // Grain is dear outside and the store is full: whoever holds the key sells it.
        keeper.coin += (store.grain * 0.9 / 12) * world.outside.price * world.access;
        store.sold = note(world, 'granary-sold', { who: world.headman, kg: Math.round(store.grain * 0.9) }, [recent(world, 'price-shock', 8)]);
        store.grain *= 0.1; store.trust = (store.trust || 0) + 1;
      } else if ((idle > 45 && rng.chance(0.1)) || (store.trust >= 1 && world.year - store.sold.y <= 6 && rng.chance(0.25))) {
        shut(world, store);
        note(world, 'granary-lapsed', { years: world.year - store.built, idle, sold: !!(store.sold && world.year - store.sold.y <= 6) }, [store.sold || null]);
      } else {
        const room = hs.length * 90;
        for (const h of hs) {
          if (h.grain <= 60) continue;
          const give = Math.min(h.grain * 0.1, (h.gross || 0) * 0.012);
          h.grain -= give; store.grain = Math.min(room, store.grain + give);
        }
      }
    }
    store.grain *= 0.9;                       // mice and damp
  } else if (hunger && hunger.type === 'famine' && (world.yearStats.hungerDead || 0) >= 2 && hs.length >= 8 && rng.chance(seatTemper(world) === 'glad' ? 0.5 : 0.3)) {
    const cell = site(world, core, 8);
    if (cell >= 0) {
      fell(world, 200);
      store = raise(world, 'granary', cell, { grain: 0, lastUse: world.year, given: 0, fed: 0 });
      store.event = note(world, 'granary-built', { work: store.id, who: world.headman, again: !!recent(world, 'granary-lapsed', 300) }, [hunger, recent(world, 'granary-lapsed', 300)]);
    }
  }

  // ---- the pound ----
  // Beasts that stray into a neighbour's corn start most of the valley's quarrels. A village that has had enough
  // walls a small yard and gives one house the keeping of it: a strayed beast is shut in and its owner pays to
  // have it back, which is a matter between him and the pound and not between two neighbours. It is kept only
  // while there are strays to put in it: where every holding is hedged it stands empty and falls in.
  let pound = work(world, 'pound');
  if (pound) {
    const hayward = keeper(pound, 'hayward');
    const taken = world.poundYear || 0;      // beasts shut in since last year, counted where the quarrels are heard
    world.poundYear = 0;
    pound.idle = taken ? 0 : (pound.idle || 0) + 1;
    pound.taken = (pound.taken || 0) + taken;
    if (hayward) hayward.coin += taken * 2;
    if (pound.idle >= 25 || hs.length < 5 || !hayward) {
      const hedged = hs.filter((h) => h.tech.hedges).length;
      close(world, pound, 'hayward', hayward, { idle: pound.idle, taken: pound.taken, hedged: hedged * 2 > hs.length }, [world.techniques.hedges ? world.techniques.hedges.common || world.techniques.hedges.event : null]);
    }
  } else {
    const strays = world.strayDisputes.filter((e) => world.year - e.y <= 10);
    const temper = seatTemper(world);
    if (hs.length >= 10 && strays.length >= 6 && strays.filter((e) => e.sour).length >= 2 && !recent(world, 'trade-ended', 40, (e) => e.craft === 'hayward')
      && rng.chance(temper === 'grim' ? 0.6 : temper === 'quiet' ? 0.15 : 0.35)) {
      const cell = site(world, core, 6);
      const hayward = cell >= 0 ? takeUp(world, hs, 'hayward') : null;
      if (hayward) {
        pound = raise(world, 'pound', cell, { hh: hayward.id, idle: 0, taken: 0 });
        world.poundYear = 0;
        pound.event = note(world, 'pound-built', { work: pound.id, who: world.headman, hayward: hayward.head, hh: hayward.id, n: strays.length }, strays.slice(-3));
      }
    }
  }

  ofTheGround(world, rng, hs, t, keeper, smithy);
  terraces(world, rng, hs);
  hamlets(world, rng);
}

// The nearest cell to the village that passes a test, by the way feet would go.
function nearest(world, test, within) {
  let best = -1, bestD = within;
  for (let i = 0; i < world.size; i++) {
    if (world.reach[i] >= bestD || world.occupied.has(i) || !test(i)) continue;
    bestD = world.reach[i]; best = i;
  }
  return best;
}

function close(world, w, craft, holder, data, causes) {
  shut(world, w);
  if (holder) holder.craft = null;
  note(world, 'trade-ended', { craft, who: holder ? holder.head : -1, years: world.year - w.built, ...data }, causes);
}

// Trades that hang on what the ground of this valley happens to offer: open moor within a walk, standing wood,
// still water, a slope of good stone, a crossing that holds. A valley without the ground never has the trade.
function ofTheGround(world, rng, hs, t, keeper, smithy) {
  const { width } = world;
  let woodNear = 0, water = 0;
  for (let i = 0; i < world.size; i++) {
    const c = world.cover[i];
    if (c === COVER.WOOD) { if (world.reach[i] < 140 && world.timber[i] >= 30) woodNear++; }
    else if (c === COVER.MARSH || c === COVER.OXBOW) water++;
  }
  const sheep = hs.reduce((sum, h) => sum + h.sheep, 0);

  // ---- summer grazing on the moor ----
  // When the flocks have filled the grass near the village year after year, the high moor beyond a day's walk
  // is the answer, where a valley has enough of it.
  const stint = world.rules.stint;
  const pasture = world.pasture || { capacity: 0, sheep: 0 };
  let farMoor = 0;
  for (let i = 0; i < world.size; i++) if (world.cover[i] === COVER.MOOR && world.reach[i] >= 90 && world.reach[i] < 260) farMoor++;
  t.farMoor = farMoor;
  t.crowded = sheep >= 200 && sheep >= pasture.capacity * 0.75 ? (t.crowded || 0) + 1 : 0;
  let hut = work(world, 'shieling');
  if (hut) {
    // The lord fences what is worth fencing. A high cold moor is not, and stays common.
    const fenced = world.ways.enclosure && world.make.high < 0.6 && world.year - world.ways.enclosure.since >= 5;
    hut.thin = sheep < 60 || hs.length < 6 ? (hut.thin || 0) + 1 : 0;
    if (hut.thin >= 10 || (fenced && rng.chance(0.12))) {
      shut(world, hut);
      note(world, 'shieling-left', { years: world.year - hut.built, place: hut.place, fenced: !!fenced && hut.thin < 10 }, [fenced ? world.ways.enclosure.event : null, recent(world, 'flock-lost', 12), recent(world, 'emigration', 8)]);
      hut = null;
    }
  } else if (t.crowded >= 3 && hs.length >= 12 && farMoor >= 1700 && !(world.ways.enclosure && world.make.high < 0.6) && rng.chance(0.15)) {
    // Open moor with room round it, out past where the flocks go from the village.
    const cell = nearest(world, (i) => {
      if (world.cover[i] !== COVER.MOOR || slopeAt(world, i) > 125 || world.reach[i] < 120) return false;      // the moor is all slope: a shelf of it
      const x = i % width, y = (i / width) | 0;
      let open = 0;
      for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < width && ny < world.height && world.cover[ny * width + nx] === COVER.MOOR) open++;
      }
      return open >= 90;
    }, 230);
    if (cell >= 0) {
      const owner = [...hs].sort((a, b) => b.sheep - a.sheep || a.id - b.id)[0];
      hut = raise(world, 'shieling', cell);
      const event = note(world, 'shieling-built', { work: hut.id, who: owner.head, sheep, cell }, [recent(world, 'overgrazing', 20), stint ? stint.event : null]);
      const place = coinPlace(world, 'shieling', cell, rng.pick([['summer', 'stead'], ['sheep', 'hill'], ['high', 'meadow'], ['summer', 'meadow']]), event);
      hut.place = place.id;
      event.form = place.form || null; event.glossZh = place.glossZh || null;
    }
  }
  // How far the flocks can go from the hut: worked out afresh now and then, as paths wear in.
  if (hut && (!world.summerReach || world.summerFrom !== hut.cell || world.year % 6 === 0)) { world.summerReach = travel(world, hut.cell).dist; world.summerFrom = hut.cell; }
  if (!hut) world.summerReach = null;
  t.shieling = !!hut;

  // ---- charcoal for the smith ----
  let kiln = work(world, 'kiln');
  const forge = smithy && smithy.alive && !smithy.cold;
  if (kiln) {
    const collier = keeper(kiln, 'collier');
    if (!collier || !forge || woodNear < 450) {
      kiln.cold = (kiln.cold || 0) + 1;
      if (kiln.cold >= 4) close(world, kiln, 'collier', collier, { wood: woodNear < 450 }, [recent(world, 'wood-exhausted', 12), world.rules.woodBan ? world.rules.woodBan.event : null]);
    } else { kiln.cold = 0; fell(world, 130); collier.coin += 12 + 8 * world.access; }
  } else if (forge && world.year - smithy.built >= 25 && woodNear >= 1700 && hs.length >= 16 && rng.chance(0.1)) {
    const cell = nearest(world, (i) => world.cover[i] === COVER.WOOD && !world.floor[i] && slopeAt(world, i) <= 70 && !(world.rules.woodBan && world.rules.woodBan.cells.has(i)), 120);
    const collier = cell >= 0 ? takeUp(world, hs, 'collier') : null;
    if (collier) {
      kiln = raise(world, 'kiln', cell, { hh: collier.id });
      world.timber[cell] = 0;
      note(world, 'kiln-built', { work: kiln.id, who: collier.head, hh: collier.id, again: !!recent(world, 'trade-ended', 80, (e) => e.craft === 'collier') }, [recent(world, 'smithy-built', 400)]);
    }
  }
  t.collier = !!(kiln && kiln.alive && !kiln.cold);

  // ---- fish from still water ----
  let weir = work(world, 'weir');
  world.fish = 0;
  if (weir) {
    const fisher = keeper(weir, 'fisher');
    if (!fisher || water < 60) {
      weir.cold = (weir.cold || 0) + 1;
      if (weir.cold >= 3) close(world, weir, 'fisher', fisher, { drained: water < 60 }, [water < 60 && world.techniques.drains ? world.techniques.drains.event : null, recent(world, 'clearing', 6, (e) => e.drained > 0), recent(world, 'oxbow-silted', 10)]);
    } else {
      weir.cold = 0;
      const caught = Math.min(1500, water * 1.5);
      fisher.grain += caught * 0.4;
      world.fish = caught * 0.6;            // what the short houses can have of it in a bad year
    }
  } else if (water >= 150 && hs.length >= 9 && world.year >= 20 && (recent(world, 'famine', 15) || recent(world, 'dearth', 8)) && rng.chance(0.25)) {
    const cell = nearest(world, (i) => {
      const c = world.cover[i];
      if (c === COVER.RIVER || c === COVER.OXBOW || c === COVER.MARSH || !world.floor[i]) return false;
      const x = i % width, y = (i / width) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= world.height) continue;
        const n = world.cover[ny * width + nx];
        if (n === COVER.MARSH || n === COVER.OXBOW) return true;
      }
      return false;
    }, 160);
    const fisher = cell >= 0 ? takeUp(world, hs, 'fisher') : null;
    if (fisher) {
      weir = raise(world, 'weir', cell, { hh: fisher.id });
      note(world, 'weir-built', { work: weir.id, who: fisher.head, hh: fisher.id, water, again: !!recent(world, 'trade-ended', 80, (e) => e.craft === 'fisher') }, [recent(world, 'famine', 15), recent(world, 'dearth', 8)]);
    }
  }
  t.fisher = !!(weir && weir.alive && !weir.cold);

  // ---- stone ----
  let quarry = work(world, 'quarry');
  if (quarry) {
    const mason = keeper(quarry, 'mason');
    quarry.thin = !mason || hs.length < 9 ? (quarry.thin || 0) + 1 : 0;
    if (quarry.thin >= 8) close(world, quarry, 'mason', mason, {}, [recent(world, 'emigration', 10), recent(world, 'epidemic-deaths', 10)]);
    else if (mason) mason.coin += 8 + (world.outside.road ? 10 * world.access : 0);
  } else if (world.make.steep >= 1.05 && hs.length >= 16 && hs.filter((h) => h.tech.stone).length * 2 > hs.length && rng.chance(0.06)) {
    const cell = nearest(world, (i) => !world.floor[i] && slopeAt(world, i) >= 60 && world.rel[i] < world.moorLine && world.cover[i] !== COVER.MOOR, 110);
    const mason = cell >= 0 ? takeUp(world, hs, 'mason') : null;
    if (mason) {
      quarry = raise(world, 'quarry', cell, { hh: mason.id });
      world.cover[cell] = COVER.BARE;
      const event = note(world, 'quarry-opened', { work: quarry.id, who: mason.head, hh: mason.id, cell }, [world.techniques.stone ? world.techniques.stone.event : null, recent(world, 'village-fire', 60)]);
      const place = coinPlace(world, 'quarry', cell, rng.pick([['stone', 'scar'], ['white', 'scar'], ['stone', 'hill']]), event);
      quarry.place = place.id;
    }
  }
  t.mason = !!(quarry && quarry.alive);

  // ---- an inn where the road crosses ----
  const bridge = work(world, 'bridge');
  t.bridgeYears = bridge ? (t.bridgeYears || 0) + 1 : 0;
  let inn = work(world, 'inn');
  if (inn) {
    const host = keeper(inn, 'innkeeper');
    inn.thin = !host || !t.market || !bridge ? (inn.thin || 0) + 1 : 0;
    if (inn.thin >= 8) close(world, inn, 'innkeeper', host, { bridge: !bridge, market: !t.market }, [recent(world, 'bridge-lost', 10), recent(world, 'market-lapsed', 10)]);
    else if (host) host.coin += 16 * world.access;
  } else if (world.make.through && t.market && world.outside.road && t.bridgeYears >= 25 && hs.length >= 28 && world.access >= 1.3 && rng.chance(0.06)) {
    const cell = site(world, bridge.cell, 7);
    const host = cell >= 0 ? takeUp(world, hs, 'innkeeper') : null;
    if (host) {
      fell(world, 250);
      inn = raise(world, 'inn', cell, { hh: host.id });
      note(world, 'inn-built', { work: inn.id, who: host.head, hh: host.id, again: !!recent(world, 'trade-ended', 80, (e) => e.craft === 'innkeeper') }, [world.outside.roadEvent, recent(world, 'bridge-built', 400), recent(world, 'market-granted', 400)]);
    }
  }
  t.inn = !!(inn && inn.alive && !inn.thin);
}

// A house that has seen its field go down the hill builds walls across the slope; neighbours with slope land copy it.
function terraces(world, rng, hs) {
  for (let k = world.events.length - 1; k >= 0 && world.events[k].y === world.year; k--) {
    const e = world.events[k];
    if (e.type !== 'landslide') continue;
    const p = world.parcel[e.cell];
    const h = p >= 0 && world.parcels[p].hh >= 0 ? world.households[world.parcels[p].hh] : null;
    if (!h || !h.alive || h.tech.terraces) continue;
    const known = world.techniques.terraces;
    if (!rng.chance(known ? 0.6 : 0.3)) continue;
    h.tech.terraces = true;
    if (!known) {
      const event = note(world, 'technique-adopted', { tech: 'terraces', who: h.head, first: true }, [e]);
      world.techniques.terraces = { known: true, since: world.year, event, spread: null };
    }
  }
}

// Houses standing together well away from the village are a place of their own.
function hamlets(world, rng) {
  const standing = world.houses.filter((x) => x.state === 'standing');
  const far = (a, b) => Math.max(Math.abs(a % world.width - b % world.width), Math.abs(((a / world.width) | 0) - ((b / world.width) | 0)));
  const shrine = work(world, 'shrine');
  const core = shrine ? shrine.cell : world.centre;
  const known = world.places.filter((p) => p.kind === 'hamlet' && p.alive);
  for (const place of known) {
    const n = standing.filter((x) => far(x.cell, place.cell) <= 7).length;
    place.houses = n;
    if (n === 0 && !place.deserted) {
      place.empty = (place.empty || 0) + 1;
      if (place.empty >= 3) {
        place.deserted = world.year;
        note(world, 'hamlet-deserted', { place: place.id, form: place.form, years: world.year - place.coined }, [recent(world, 'household-ended', 4), recent(world, 'emigration', 4), recent(world, 'house-lost', 4), recent(world, 'epidemic-deaths', 6)]);
      }
    } else if (n > 0) { place.empty = 0; if (place.deserted && n >= 2) place.deserted = 0; }
  }
  const nameless = world.trades.nameless || (world.trades.nameless = []);
  const out = standing.filter((x) => far(x.cell, core) >= 16 && !known.some((p) => far(x.cell, p.cell) <= 9) && !nameless.some((c) => far(x.cell, c) <= 9));
  let best = null, bestN = 0;
  for (const a of out) {
    const near = out.filter((b) => far(a.cell, b.cell) <= 5);
    if (near.length > bestN || (near.length === bestN && best && a.built < best.built)) { best = a; bestN = near.length; }
  }
  if (!best || bestN < 4) return;
  const cluster = out.filter((b) => far(best.cell, b.cell) <= 5).sort((a, b) => a.built - b.built || a.id - b.id);
  const first = cluster[0], h = world.households[first.hh];
  const head = h ? person(world, h.head) : null;
  const options = [['far', 'stead'], ['field', 'stead']];
  if (head) options.push([{ person: head.id }, 'stead'], [{ person: head.id }, 'stead']);
  if (world.rel[first.cell] >= 45) options.push(['hill', 'stead'], ['high', 'stead']);
  const [dx] = [first.cell % world.width - core % world.width];
  options.push([dx < 0 ? 'upper' : 'lower', 'stead']);
  const causes = cluster.map((x) => world.households[x.hh]).filter((x) => x && x.origin >= 0).map((x) => world.events[x.origin]).slice(0, 3);
  const event = note(world, 'hamlet-founded', { houses: cluster.length, who: head ? head.id : -1, cell: first.cell }, [...causes, recent(world, 'holdings-small', 25)]);
  const place = coinPlace(world, 'hamlet', first.cell, rng.pick(options), event, { houses: cluster.length });
  event.place = place.id; event.form = place.form || null; event.glossZh = place.glossZh || null;
  if (place.id < 0) nameless.push(first.cell);
}
