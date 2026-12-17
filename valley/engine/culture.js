// Layer 6, culture: the names of places, customs and why they were begun, tales that grow in the
// telling, weather-lore that is kept only while it pays, techniques, and the rules the village makes.
import { stream } from './rng.js';
import { HOUSE_TECHS, copies } from './outside.js';
import { COVER, activeHouseholds, slopeAt } from './world.js';
import { note, recent, allRecent } from './ledger.js';
import { person, present, ageOf, giveByname, grudgeLevel, landOf, seatTemper } from './people.js';
import { word, compound, wear, spell, stepLanguage, GLOSS_ZH } from './language.js';
import { work } from './economy.js';

// ---------------------------------------------------------------------------------------------
// Place names

const ENGLISH = { water: 'water', river: 'river', lake: 'lake', stead: 'stead', bend: 'bend', field: 'field', wood: 'wood',
  mill: 'mill', bridge: 'bridge', ford: 'ford', hill: 'hill', scar: 'scar', clearing: 'clearing', stone: 'stone', house: 'house',
  meadow: 'meadow', way: 'way', summer: 'summer', sheep: 'sheep', high: 'high', white: 'white' };

export function coinPlace(world, kind, cell, parts, cause, extra = {}) {
  const forms = [], words = [], zh = [];
  for (const part of parts) {
    if (typeof part === 'string') { forms.push(word(world, part)); words.push(ENGLISH[part] || part); zh.push(GLOSS_ZH[part] || part); }
    else { const p = world.people[part.person]; forms.push(p.given, 'an'); words.push(`${spell(p.given)}’s`); zh.push(`${spell(p.given)} 之`); }
  }
  let form = compound(forms), unique = false;
  // Two places cannot share a name: the newer one is told apart.
  for (const tag of ['', 'upper', 'lower', 'far', 'little', 'big']) {
    const tryForm = tag ? compound([word(world, tag), form]) : form;
    if (!world.places.some((p) => p.alive && (p.form === tryForm || p.first === tryForm))) { form = tryForm; if (tag) { words.unshift(tag); zh.unshift(GLOSS_ZH[tag] + (/^[A-Za-z]/.test(zh[0]) ? ' ' : '')); } unique = true; break; }
  }
  if (!unique) return { id: -1 };      // every way of telling it apart is taken: it goes unnamed
  const place = { id: world.places.length, kind, cell, form, first: form, gloss: words.join(' '), glossZh: zh.join(''), coined: world.year, alive: true,
    history: [{ y: world.year, form, why: 'coined' }], cause: cause ? cause.id : -1, ...extra };
  world.places.push(place);
  place.event = note(world, 'place-named', { place: place.id, kind, form, gloss: place.gloss, glossZh: place.glossZh, cell }, [cause]).id;
  return place;
}

function headOf(world, hh) { const h = world.households[hh]; return h ? person(world, h.head) : null; }

function namePlaces(world, rng, from) {
  for (let k = from; k < world.events.length; k++) {
    const e = world.events[k];
    if (e.type === 'cutoff') {
      const oxbow = world.oxbows[e.oxbow];
      const loss = recent(world, 'land-lost', 1);
      const loser = loss ? person(world, loss.who) : null;
      const parts = loser && rng.chance(0.5) ? [{ person: loser.id }, 'lake'] : rng.chance(0.5) ? ['old', 'water'] : ['lost', 'bend'];
      oxbow.place = coinPlace(world, 'oxbow', e.cell, parts, e).id;
    } else if (e.type === 'mill-stranded') coinPlace(world, 'ruin', e.cell, ['dry', 'mill'], e);
    else if (e.type === 'bridge-lost' && e.how === 'stranded') {
      // The name stays with the timbers left on dry ground; the next bridge, elsewhere, will need one of its own.
      for (const p of world.places) if (p.alive && p.kind === 'bridge') p.alive = false;
      coinPlace(world, 'ruin', e.cell, ['old', 'bridge'], e);
    }
    else if (e.type === 'wildfire' && e.cells >= 30) coinPlace(world, 'wood', e.cell, ['burnt', 'wood'], e);
    else if (e.type === 'landslide' && (e.cells >= 14 || e.buried)) coinPlace(world, 'scar', e.cell, rng.pick([['red', 'scar'], ['scar'], ['white', 'scar'], ['long', 'scar'], ['black', 'scar']]), e);
    else if (e.type === 'clearing' && e.cells >= 8 && e.parcel !== undefined && world.parcels[e.parcel].place < 0 && rng.chance(0.3)) {
      const who = person(world, e.who);
      const parts = who && rng.chance(0.6) ? [{ person: who.id }, 'clearing'] : e.slope ? ['high', 'field'] : ['new', 'field'];
      world.parcels[e.parcel].place = coinPlace(world, 'field', e.cell, parts, e).id;
    } else if (e.type === 'house-lost' && e.how === 'flood' && e.n >= 2 && e.houses) {
      coinPlace(world, 'ruin', world.houses[e.houses[0]].cell, ['drowned', 'stead'], e);
    } else if (e.type === 'household-ended') {
      const h = world.households[e.hh];
      const house = h.house >= 0 ? world.houses[h.house] : null;
      const last = [...world.people].reverse().find((p) => p.hh === h.id && !present(p));
      if (house && last && rng.chance(0.22)) house.place = coinPlace(world, 'ruin', house.cell, [{ person: last.id }, 'stead'], e).id;
    } else if (e.type === 'shrine-built') world.works[e.work].place = coinPlace(world, 'shrine', world.works[e.work].cell, ['holy', 'hill'], e).id;
    else if (e.type === 'bridge-built') {
      // A name belongs to the crossing, not to the timbers: a bridge put back where the last one stood keeps its name.
      const w = world.works[e.work], known = world.places.find((p) => p.alive && p.kind === 'bridge');
      if (known) { known.cell = w.cell; w.place = known.id; }
      else w.place = coinPlace(world, 'bridge', w.cell, e.again ? ['new', 'bridge'] : ['bridge'], e).id;
    }
    else if (e.type === 'drowned' && e.where === 'ford') {
      const ford = work(world, 'ford');
      if (ford && rng.chance(0.6)) ford.place = coinPlace(world, 'ford', ford.cell, [{ person: e.who }, 'ford'], e).id;
    } else if (e.type === 'rule-made' && e.rule === 'wood-ban') coinPlace(world, 'wood', e.cell, ['kept', 'wood'], e);
  }
  // Long names wear down in the mouth.
  for (const place of world.places) {
    if (!place.alive || place.form.length < 11 || !rng.chance(0.012)) continue;
    const next = wear(place.form);
    if (next === place.form) continue;
    note(world, 'name-worn', { place: place.id, before: place.form, after: next }, []);
    place.history.push({ y: world.year, form: next, why: 'worn' });
    place.form = next;
  }
}

// ---------------------------------------------------------------------------------------------
// Tales and customs

function tell(world, kind, event, truth) {
  const tale = { id: world.tales.length, kind, event: event.id, year: world.year, truth, said: truth, strength: 100, alive: true, grew: false };
  world.tales.push(tale);
  return tale;
}

function foundCustom(world, kind, cause, extra = {}) {
  const old = world.customs.find((c) => c.kind === kind && c.alive);
  if (old) {
    // The same thing happening again puts the reason back in people's mouths.
    old.strength = Math.min(100, old.strength + 45);
    if (old.forgotten) {
      note(world, 'custom-renewed', { custom: old.id, kind }, [cause, old.event]);
      old.forgotten = null; old.relearned = world.year;
      if (extra.tale !== undefined) old.tale = extra.tale;
    }
    return null;
  }
  const custom = { id: world.customs.length, kind, founded: world.year, cause: cause.id, alive: true, strength: 100, forgotten: null, lapsed: null, ...extra };
  world.customs.push(custom);
  custom.event = note(world, 'custom-founded', { custom: custom.id, kind, who: world.headman, ...extra }, [cause]);
  return custom;
}

// The hunger stone. In a dry summer that ends in hunger somebody cuts the year into a rock the low water has bared
// in the river bed, at the water's edge. A later summer shows a cut only when the river falls that far again, and
// then the whole village knows what kind of winter is coming before the harvest is in. Cuts do not grow in the
// telling the way tales do. When the river moves off, the stone is left in the shingle and nobody looks for it.
export function lowWater(world) {
  const w = world.weather;
  world.stoneSeen = null;
  const custom = world.customs.find((c) => c.kind === 'hunger-stone' && c.alive);
  if (!custom) return;
  // The rock stays where it is; the river shifts about it. While the water is within a stone's throw the rock
  // is still in the bed or on its edge.
  let wet = false;
  const sx = custom.cell % world.width, sy = (custom.cell / world.width) | 0;
  for (let dy = -2; dy <= 2 && !wet; dy++) for (let dx = -2; dx <= 2; dx++) {
    const x = sx + dx, y = sy + dy;
    if (x >= 0 && y >= 0 && x < world.width && y < world.height && world.cover[y * world.width + x] === COVER.RIVER) { wet = true; break; }
  }
  if (!wet) {
    custom.alive = false;
    custom.lapsed = note(world, 'custom-lapsed', { custom: custom.id, kind: custom.kind, age: world.year - custom.founded, how: 'river', marks: custom.marks.length }, [custom.event]);
    return;
  }
  if (!w.drought) return;
  const shown = custom.marks.filter((m) => m.dry <= w.dry);
  if (!shown.length) return;
  custom.strength = Math.min(100, custom.strength + 30);
  world.stoneSeen = note(world, 'stone-seen', { custom: custom.id, marks: shown.map((m) => m.y), of: custom.marks.length, last: world.year - custom.lastSeen, known: !custom.forgotten, hungry: false },
    [w.events.drought, custom.event]);
  custom.lastSeen = world.year;
}

function hungerMark(world, rng, e) {
  const w = world.weather;
  const old = world.customs.find((c) => c.kind === 'hunger-stone' && c.alive);
  if (old) {
    // In a lesser drought the old cuts are under water and nobody wades out to add one.
    if (!world.stoneSeen) return;
    old.marks.push({ y: world.year, dry: w.dry });
    old.strength = Math.min(100, old.strength + 45);
    if (old.forgotten) { note(world, 'custom-renewed', { custom: old.id, kind: old.kind }, [e, old.event]); old.forgotten = null; old.relearned = world.year; }
    note(world, 'stone-marked', { custom: old.id, n: old.marks.length, lowest: old.marks.every((m) => m.dry <= w.dry), last: old.marks[old.marks.length - 2].y }, [e, w.events.drought, world.stoneSeen]);
    return;
  }
  // Only a summer that lays the bed bare leaves a rock to cut.
  if (w.dry < 12 || !rng.chance(e.type === 'famine' ? 0.85 : 0.5)) return;
  // The rock is in the river by the village.
  const cx = world.centre % world.width, cy = (world.centre / world.width) | 0;
  let best = -1, bestD = 1e9;
  for (let i = 0; i < world.size; i++) {
    if (world.cover[i] !== COVER.RIVER) continue;
    const d = Math.abs(i % world.width - cx) + Math.abs(((i / world.width) | 0) - cy);
    if (d < bestD) { bestD = d; best = i; }
  }
  if (best < 0) return;
  const made = foundCustom(world, 'hunger-stone', e, { cell: best, dry: w.dry });
  if (!made) return;
  made.marks = [{ y: world.year, dry: w.dry }];
  made.lastSeen = world.year;
  made.place = coinPlace(world, 'stone', best, ['hunger', 'stone'], made.event).id;
}

// What the village makes of the steward's judgments. Where the facts were plain nobody draws a lesson. Otherwise:
// a second judgment for the house with more land within living memory, and none the other way, and the village
// agrees to keep its quarrels at home, before the headman and the old men. Each judgment of the same kind after
// that confirms it; one found for the smaller house shakes it.
function courtSeen(world, rng, e) {
  const own = world.customs.find((c) => c.kind === 'own-law' && c.alive);
  if (!e.bigger) { if (own) own.strength = Math.max(0, own.strength - 20); return; }
  if (own) { foundCustom(world, 'own-law', e); return; }
  const cases = allRecent(world, ['court'], 60).filter((c) => !c.plain);
  if (cases.length >= 2 && cases.every((c) => c.bigger) && person(world, world.headman) && rng.chance(0.7)) foundCustom(world, 'own-law', e, { cases: cases.length, since: Math.max(1, world.year - cases[0].y) });
}

function stepTalesAndCustoms(world, rng, from) {
  for (let k = from; k < world.events.length; k++) {
    const e = world.events[k];
    if (e.type === 'court' && !e.plain) courtSeen(world, rng, e);
    if ((e.type === 'famine' || e.type === 'dearth') && world.weather.drought && e.causes.includes(world.weather.events.drought.id)) hungerMark(world, rng, e);
    if (e.type === 'flood' && (e.great || world.weather.housesLost)) {
      const tale = tell(world, 'flood', e, e.stage);
      if (world.weather.housesLost && world.weather.housesLost.n >= 2 && rng.chance(0.75)) {
        // A stone is set where the water stopped.
        const cx = world.centre % world.width, cy = (world.centre / world.width) | 0;
        let best = -1, bestD = 1e9;
        for (let i = 0; i < world.size; i++) {
          if (Math.abs(world.rel[i] - e.stage) > 2 || world.cover[i] === COVER.RIVER || world.occupied.has(i)) continue;
          const d = Math.abs(i % world.width - cx) + Math.abs(((i / world.width) | 0) - cy);
          if (d < bestD) { bestD = d; best = i; }
        }
        const made = foundCustom(world, 'flood-stone', world.weather.housesLost, { stage: e.stage, tale: tale.id });
        if (made && best >= 0) {
          const stone = { id: world.works.length, kind: 'stone', cell: best, built: world.year, alive: true, place: -1 };
          world.works.push(stone);
          stone.place = coinPlace(world, 'stone', best, ['flood', 'stone'], made.event).id;
        }
      }
    } else if (e.type === 'famine') { tell(world, 'famine', e, e.lack); if (rng.chance(0.5)) foundCustom(world, 'first-loaf', e); }
    else if (e.type === 'village-fire' && e.n >= 3) { tell(world, 'fire', e, e.n); if (rng.chance(0.75)) foundCustom(world, 'cold-hearth', e); }
    else if (e.type === 'epidemic-deaths' && e.n >= 4) { tell(world, 'plague', e, e.n); if (rng.chance(0.6)) foundCustom(world, 'procession', e); }
    else if (e.type === 'wolf-winter') { tell(world, 'wolves', e, e.sheep); if (rng.chance(0.5)) foundCustom(world, 'wolf-hunt', e); }
    else if (e.type === 'landslide' && e.buried) tell(world, 'slide', e, e.cells);
    // A headman who left things standing is talked of, and his years in the seat grow in the telling.
    else if (e.type === 'headman-remembered') tell(world, 'headman', e, e.years);
    // A bank is no use unless it is mended: from the year it is raised every house owes it a day each spring.
    else if (e.type === 'bank-built' || e.type === 'bank-mended') foundCustom(world, 'bank-day', e, world.customs.some((c) => c.kind === 'bank-day') ? { again: 1 } : {});
  }
  for (const tale of world.tales) {
    if (!tale.alive) continue;
    const kept = world.customs.some((c) => c.alive && c.tale === tale.id);
    tale.strength -= kept ? 0.55 : 1.5 + rng.float() * 0.6;
    if (tale.strength < 8) { tale.alive = false; continue; }
    // What stands in the book is read out as it was written; it does not grow.
    const written = world.ways.writing && tale.year >= world.ways.writing.since;
    if (world.year - tale.year > 15 && !written && rng.chance(tale.kind === 'headman' ? 0.12 : 0.05)) {
      tale.said *= 1 + rng.float() * 0.22;
      if (!tale.grew && tale.said > tale.truth * 1.4) {
        tale.grew = true;
        note(world, 'tale-grew', { tale: tale.id, kind: tale.kind, truth: Math.round(tale.truth), said: Math.round(tale.said), of: tale.year }, [tale.event]);
      }
    }
  }
  let memory = 0;
  for (const tale of world.tales) if (tale.alive && tale.kind === 'flood') memory = Math.max(memory, tale.said * Math.min(1, tale.strength / 55));
  world.floodMemory = memory;

  for (const custom of world.customs) {
    if (!custom.alive) continue;
    custom.strength -= (0.55 + rng.float() * 0.5) * (custom.forgotten ? 2.4 : 1);
    const age = world.year - (custom.relearned || custom.founded);
    const tale = custom.tale !== undefined ? world.tales[custom.tale] : world.tales.find((t) => t.event === custom.cause);
    const inBook = world.ways.writing && (custom.relearned || custom.founded) >= world.ways.writing.since;
    if (!custom.forgotten && !inBook && age > 45 && (!tale || tale.strength < 35) && rng.chance(0.12)) {
      custom.forgotten = note(world, 'cause-forgotten', { custom: custom.id, kind: custom.kind, age, again: !!custom.relearned }, [custom.event]);
    }
    if (custom.strength < 25) {
      custom.alive = false;
      const pressure = custom.kind === 'flood-stone' ? recent(world, 'holdings-small', 20) : null;
      custom.lapsed = note(world, 'custom-lapsed', { custom: custom.id, kind: custom.kind, age }, [custom.forgotten, pressure]);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Weather-lore

const GUARDS = { lateFrost: 'sowLate', drought: 'hardy', harshWinter: 'stockWood' };
export const SIGNALS = ['coldMarch', 'drySpring', 'earlySnow', 'berries', 'geese'];

function findSaying(world, signal, action, causeEvent) {
  let saying = world.lore.find((s) => s.signal === signal && s.action === action);
  if (!saying) {
    saying = { id: world.lore.length, signal, action, born: world.year, cause: causeEvent ? causeEvent.id : -1, common: false, lost: false, peak: 0, holders: 0 };
    world.lore.push(saying);
  }
  return saying;
}

function stepLore(world, rng) {
  const w = world.weather;
  const happened = { lateFrost: w.events.lateFrost, drought: w.events.drought, harshWinter: w.events.harshWinter };
  const households = activeHouseholds(world);
  for (const h of households) {
    // Noticing: a sign and a misfortune in the same year, twice, makes a saying.
    for (const signal of SIGNALS) {
      if (!w.signals[signal]) continue;
      for (const calamity of Object.keys(GUARDS)) {
        if (!happened[calamity] || !rng.chance(0.3)) continue;
        const k = `${signal}>${calamity}`;
        h.coincide[k] = (h.coincide[k] || 0) + 1;
        if (h.coincide[k] >= 2) {
          const saying = findSaying(world, signal, GUARDS[calamity], happened[calamity]);
          if (!h.lore.includes(saying.id)) h.lore.push(saying.id);
        }
      }
    }
    // Testing: a saying that keeps crying wolf is dropped.
    for (const id of [...h.lore]) {
      const saying = world.lore[id];
      if (!w.signals[saying.signal]) continue;
      const stat = h.loreStats[id] || (h.loreStats[id] = { used: 0, hits: 0 });
      stat.used++;
      const calamity = Object.keys(GUARDS).find((c) => GUARDS[c] === saying.action);
      if (happened[calamity]) stat.hits++;
      if (stat.used >= 4 && stat.hits / stat.used < 0.2 && rng.chance(0.5)) { h.lore = h.lore.filter((x) => x !== id); delete h.loreStats[id]; }
    }
  }
  // Copying: households watch whoever is doing better.
  for (const h of households) {
    if (!rng.chance(0.14)) continue;
    const better = households.filter((o) => o.id !== h.id && o.score > h.score + 0.04 && grudgeLevel(world, o.id, h.id) < 3);
    if (!better.length) continue;
    const model = rng.pick(better);
    const fresh = model.lore.filter((id) => !h.lore.includes(id));
    if (fresh.length && rng.chance(0.6)) h.lore.push(rng.pick(fresh));
    else {
      const odd = h.lore.filter((id) => !model.lore.includes(id) && (!h.loreStats[id] || h.loreStats[id].hits === 0));
      if (odd.length && rng.chance(0.25)) { const drop = rng.pick(odd); h.lore = h.lore.filter((x) => x !== drop); }
    }
    // Techniques travel the same way.
    for (const tech of HOUSE_TECHS) {
      if (!h.tech[tech] && model.tech[tech] && copies(world, rng, h, tech)) {
        h.tech[tech] = true;
        const known = world.techniques[tech];
        if (known && !known.spread) {
          known.spread = note(world, 'technique-adopted', { tech, who: h.head, from: model.head }, [known.event]);
        }
      }
    }
  }
  for (const saying of world.lore) {
    saying.holders = households.filter((h) => h.lore.includes(saying.id)).length;
    saying.peak = Math.max(saying.peak, saying.holders);
    if (!saying.common && saying.holders >= 4 && saying.holders * 2 >= households.length) {
      saying.common = true; saying.lost = false;
      note(world, 'saying-common', { saying: saying.id, signal: saying.signal, action: saying.action, holders: saying.holders }, [saying.cause]);
    }
    if (saying.common && saying.holders === 0 && !saying.lost) {
      saying.lost = true; saying.common = false;
      note(world, 'saying-lost', { saying: saying.id, signal: saying.signal, action: saying.action }, [recent(world, 'epidemic-deaths', 5), recent(world, 'famine', 5)]);
    }
  }
}

function stepTechniques(world, rng) {
  const households = activeHouseholds(world);
  for (const tech of HOUSE_TECHS) {
    const holders = households.filter((h) => h.tech[tech]);
    const known = world.techniques[tech];
    if (holders.length && !known) {
      const bringer = holders[0];
      const origin = bringer.origin >= 0 ? world.events[bringer.origin] : null;
      world.techniques[tech] = { known: true, since: world.year, event: origin && origin.type === 'immigration' ? origin : null, spread: null };
    } else if (!holders.length && known && known.known) {
      known.known = false;
      (world.lostTechs || (world.lostTechs = {}))[tech] = world.year;
      if (known.spread || known.trusted !== undefined) note(world, 'technique-lost', { tech, spread: !!known.spread, kept: world.year - known.since }, [recent(world, 'epidemic-deaths', 6), recent(world, 'famine', 6), recent(world, 'emigration', 6), recent(world, 'household-ended', 2)]);
      delete world.techniques[tech];
    } else if (known && known.known && known.trusted !== undefined && !known.common && households.length >= 4 && holders.length * 2 > households.length) {
      // The day it stops being one house's oddity.
      known.common = note(world, 'technique-common', { tech, years: world.year - known.since, holders: holders.length, of: households.length }, [known.event, known.proof || null]);
    }
  }
  // Hedges after one quarrel too many about straying sheep.
  world.strayDisputes = world.strayDisputes.filter((e) => world.year - e.y <= 20);
  if (world.strayDisputes.length >= 3 && !world.techniques.hedges && rng.chance(0.3)) {
    const e = world.strayDisputes[world.strayDisputes.length - 1];
    const h = world.households[e.a];
    if (h.alive) {
      h.tech.hedges = true;
      const event = note(world, 'technique-adopted', { tech: 'hedges', who: h.head, first: true }, world.strayDisputes.slice(-3));
      world.techniques.hedges = { known: true, since: world.year, event, spread: null };
    }
  }
  // Stone walls after a fire. Where the valley sides are steep the stone lies to hand, and one burnt house is lesson enough.
  if (world.villageFire && world.villageFire.y === world.year && world.villageFire.n >= (world.make.steep >= 1.05 ? 1 : 3) && !world.techniques.stone && rng.chance(0.5)) {
    const h = world.households.find((x) => x.alive && x.head === world.villageFire.who) || households[0];
    if (h) {
      h.tech.stone = true;
      const event = note(world, 'technique-adopted', { tech: 'stone', who: h.head, first: true }, [world.villageFire]);
      world.techniques.stone = { known: true, since: world.year, event, spread: null };
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Rules

function stepRules(world, rng) {
  const rules = world.rules;
  const households = activeHouseholds(world);
  const small = recent(world, 'holdings-small', 10);
  const hungry = recent(world, 'famine', 6) || recent(world, 'dearth', 4);
  // Who inherits.
  if (rules.inheritance.kind === 'partible' && small && hungry && world.year - rules.inheritance.since >= 15 && rng.chance(0.3)) {
    const event = note(world, 'rule-made', { rule: 'impartible', who: world.headman }, [small, hungry]);
    rules.inheritance = { kind: 'impartible', event, since: world.year };
  } else if (rules.inheritance.kind === 'impartible' && world.year - rules.inheritance.since >= 25) {
    const leavers = allRecent(world, ['emigration'], 20);
    const gone = leavers.reduce((sum, e) => sum + e.n, 0);
    const pop = world.people.filter(present).length;
    const empty = world.parcels.filter((p) => p.hh < 0 && p.cells.length >= 4).length;
    if ((gone > pop * 0.3 || empty >= 3) && rng.chance(0.15)) {
      const event = note(world, 'rule-dropped', { rule: 'impartible', who: world.headman }, [...leavers.slice(-2), recent(world, 'household-ended', 10)]);
      rules.inheritance = { kind: 'partible', event, since: world.year };
    }
  }
  // How many sheep each house may put on the common.
  // A hard headman lays a rule down at the first sign of trouble; a silent one lets it run on.
  const temper = seatTemper(world);
  const firm = temper === 'grim' ? 0.9 : temper === 'quiet' ? 0.25 : 0.6;
  if (!rules.stint && world.pasture && world.pasture.over && rng.chance(firm)) {
    rules.stint = { event: note(world, 'rule-made', { rule: 'stint', who: world.headman }, [world.pasture.over, ...world.strayDisputes.slice(-1)]), since: world.year, slack: 0 };
  } else if (rules.stint) {
    rules.stint.slack = world.pasture && world.pasture.sheep < world.pasture.capacity * 0.45 ? rules.stint.slack + 1 : 0;
    if (rules.stint.slack >= 30 && rng.chance(0.1)) { note(world, 'rule-dropped', { rule: 'stint', who: world.headman }, [rules.stint.event]); rules.stint = null; }
  }
  // The wood above the village.
  const slide = recent(world, 'landslide', 1, (e) => e.causes.some((id) => world.events[id].type === 'clearing'));
  const fuel = world.fuel && world.fuel.event && world.fuel.event.y === world.year ? world.fuel.event : null;
  if (!rules.woodBan && (slide || fuel) && rng.chance(firm)) {
    const cells = new Set();
    let first = -1;
    for (let i = 0; i < world.size; i++) {
      if (world.floor[i] || world.cover[i] !== COVER.WOOD || world.reach[i] > 85 || slopeAt(world, i) < 55) continue;
      cells.add(i); if (first < 0 || world.reach[i] < world.reach[first]) first = i;
    }
    if (cells.size >= 10) {
      const event = note(world, 'rule-made', { rule: 'wood-ban', who: world.headman, cells: cells.size, cell: first }, [slide, fuel]);
      rules.woodBan = { cells, event, since: world.year };
    }
  } else if (rules.woodBan && world.year - rules.woodBan.since >= 30 && small && hungry && rng.chance(0.25)) {
    note(world, 'rule-dropped', { rule: 'wood-ban', who: world.headman }, [small, hungry]);
    rules.woodBan = null;
  }
  // Whose is the ground the river leaves.
  if (!rules.alluvion && world.newLandDisputes.length && rng.chance(0.6)) {
    rules.alluvion = { event: note(world, 'rule-made', { rule: 'alluvion', who: world.headman }, world.newLandDisputes.slice(-2)), since: world.year };
  }
  // The lord's clerk writes every house down under one name, and the names stick.
  if (world.outsideNow.clerk && !rules.surnames) {
    for (const h of households) {
      const head = person(world, h.head);
      if (!head) continue;
      if (!head.byname) nameAdult(world, rng, head);
      h.surname = head.byname;
    }
    rules.surnames = { event: note(world, 'surnames', { houses: households.length }, [world.outsideNow.clerk]), since: world.year };
  }
  if (rules.surnames) {
    for (const h of households) {
      if (h.surname) continue;
      const head = person(world, h.head);
      if (!head) continue;
      if (!head.byname) nameAdult(world, rng, head);
      h.surname = head.byname;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Bynames

function nameAdult(world, rng, p) {
  const h = world.households[p.hh];
  const house = h && h.house >= 0 ? world.houses[h.house] : null;
  // Nobody is given a name that someone of the same given name already answers to.
  const taken = new Set();
  for (const q of world.people) if (q.id !== p.id && present(q) && q.given === p.given && q.byname) taken.add(q.byname);
  const set = (gloss) => {
    const form = word(world, gloss);
    if (taken.has(form)) return false;
    giveByname(world, p, gloss); return true;
  };
  const father = person(world, p.father);
  const afterFather = () => {
    if (!father) return false;
    const form = compound([father.given, 'in']);
    if (taken.has(form)) return false;
    p.byname = form; p.bynameGloss = `child of ${spell(father.given)}`; return true;
  };
  if (h && h.craft === 'miller' && h.head === p.id && set('miller')) return;
  const options = [];
  if (house) {
    const hx = house.cell % world.width, hy = (house.cell / world.width) | 0;
    for (const w of world.works) {
      if (!w.alive || !['ford', 'bridge', 'mill', 'shrine'].includes(w.kind)) continue;
      if (Math.abs(w.cell % world.width - hx) + Math.abs(((w.cell / world.width) | 0) - hy) <= 4) options.push(w.kind === 'shrine' ? 'holy' : w.kind);
    }
    // High and low are told against the other houses, not against the river.
    const standing = world.houses.filter((x) => x.state === 'standing');
    const higher = standing.filter((x) => x.rel > house.rel).length, lower = standing.filter((x) => x.rel < house.rel).length;
    if (standing.length >= 6 && higher === 0) options.push('hill');
    if (standing.length >= 6 && lower === 0) options.push('low');
    if (world.cover[house.cell + 1] === COVER.WOOD || world.cover[house.cell - 1] === COVER.WOOD) options.push('wood');
    const cx = world.centre % world.width;
    if (Math.abs(hx - cx) >= 12) options.push('far');
  }
  if (p.temper !== 'plain') options.push(p.temper);
  if (p.origin === 'foreign' && p.mother < 0) options.push('stranger', 'stranger');
  if (h && h.head === p.id && h.sheep >= 30 && activeHouseholds(world).every((o) => o.sheep <= h.sheep)) options.push('shepherd');
  if (p.sex === 'f' && h && h.head === p.id) options.push('widow');
  // What a person looks like is settled by who they are, not by the year they are named in.
  const looks = ['red', 'black', 'fair', 'dark', 'tall', 'little', 'big', 'long', 'lame', 'loud', 'lefthand', 'lucky', 'white'];
  const mark = (Math.imul(p.id + 1 + world.seed, 0x9e3779b1) >>> 9);
  if (mark % 5 < 2) options.push(looks[(mark >>> 3) % looks.length]);
  if (rng.chance(0.3) && afterFather()) return;
  rng.shuffle(options);
  for (const gloss of options) if (set(gloss)) return;
  if (afterFather()) return;
  for (const gloss of rng.shuffle([...looks])) if (set(gloss)) return;
  giveByname(world, p, rng.pick(['quiet', 'glad', 'far']));
}

function stepBynames(world, rng) {
  if (world.rules.surnames) return;
  for (const p of world.people) {
    if (!present(p) || p.byname) continue;
    const age = ageOf(world, p);
    if (age < 16) continue;
    const h = world.households[p.hh];
    if (h.head === p.id || rng.chance(0.4)) nameAdult(world, rng, p);
  }
}

export function stepCulture(world, from) {
  const rng = stream(world, 'culture', world.year);
  stepTalesAndCustoms(world, rng, from);
  stepLore(world, rng);
  stepTechniques(world, rng);
  stepRules(world, rng);
  stepBynames(world, rng);
  namePlaces(world, rng, from);
  stepLanguage(world);
  void landOf;
}
