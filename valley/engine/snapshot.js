// What a picture of the valley needs for one year: the ground, what stands on it, the names and that year's lines.
// Plain data and typed arrays only, so it can be posted from a worker or written to a file.
import { spell } from './language.js';
import { activeHouseholds } from './world.js';

const present = (p) => p.died < 0 && p.left < 0;

export function snapshot(world) {
  const river = new Float32Array(world.river.length * 2);
  for (let k = 0; k < world.river.length; k++) { river[k * 2] = world.river[k].x; river[k * 2 + 1] = world.river[k].y; }
  const parcel = new Int16Array(world.size);
  for (let i = 0; i < world.size; i++) parcel[i] = world.parcel[i];
  // Whose each cell is: the household that holds its parcel, -1 where nobody does.
  const holder = new Int16Array(world.size).fill(-1);
  for (let i = 0; i < world.size; i++) if (parcel[i] >= 0 && world.parcels[parcel[i]]) holder[i] = world.parcels[parcel[i]].hh;
  // How worn each path is, on a scale that keeps the faint ones apart: 0 where nobody walks.
  const path = new Uint8Array(world.size);
  for (let i = 0; i < world.size; i++) if (world.path[i]) path[i] = Math.max(1, Math.min(255, Math.round(Math.sqrt(world.foot[i]) * 2.5)));
  // Parcels whose house plants hedges round its fields.
  // Which households do the things that show on the ground: hedges, terraces, potatoes, beans on the fallow.
  const holds = { hedges: [], terraces: [], potato: [], legumes: [] };
  for (const h of activeHouseholds(world)) for (const key of Object.keys(holds)) if (h.tech[key]) holds[key].push(h.id);
  const year = world.annals.length ? world.annals[world.annals.length - 1] : { lines: [] };
  const marks = {};
  let flood = null;
  for (let k = world.events.length - 1; k >= 0; k--) {
    const e = world.events[k];
    if (e.y < world.year) break;
    if (e.type === 'flood') flood = { stage: e.stage, month: e.month, great: !!e.great };
    else if (e.type === 'famine') marks.famine = true;
    else if (e.type === 'village-fire') marks.fire = true;
    else if (e.type === 'epidemic-deaths' && e.n >= 3) marks.sickness = true;
    else if (e.type === 'cutoff') marks.cutoff = true;
    else if (e.type === 'decree') marks.decree = true;
    else if (e.type === 'blight') marks.blight = true;
  }
  if (flood && flood.stage >= 34) marks.flood = true;
  // The summer as it looked: how far it fell short of rain (hundredths), whether the harvest came in wet, and how
  // warm the growing months ran against the usual; and whether the potatoes are blighted this year.
  const w = world.weather || {};
  const sky = { dry: w.dry || 0, wet: w.wetHarvest ? 1 : 0, growing: Math.round((w.growing || 0) * 10) / 10, blight: world.outside && world.outside.blight > 0 ? 1 : 0 };
  return {
    sky,
    year: world.year, width: world.width, height: world.height,
    rel: world.rel.slice(), cover: world.cover.slice(), timber: world.timber.slice(), path, parcel, holder, river, holds,
    houses: world.houses.filter((h) => h.state !== 'lost' && h.state !== 'trace').map((h) => ({ cell: h.cell, ruin: h.state !== 'standing', stone: !!h.stone, stack: h.state === 'standing' && !!(world.households[h.hh] && world.households[h.hh].tech.chimney) })),
    works: worksOf(world),
    places: world.places.filter((p) => p.alive && p.cell >= 0).map((p) => ({ id: p.id, kind: p.kind === 'hamlet' && p.deserted ? 'deserted' : p.kind, name: spell(p.form), gloss: p.glossZh, cell: p.cell })),
    lines: year.lines.map((l) => l.text),
    pop: world.people.filter(present).length, households: activeHouseholds(world).length,
    flood, marks, dead: !!world.dead,
    village: spell(world.places[world.village].form), villageFirst: spell(world.places[world.village].first),
  };
}

// What stands, and two things that are not works but are there to be seen: piers left in the river after the deck
// has gone, and the cut that brings water to a mill set back from the bank.
function worksOf(world) {
  const list = world.works.filter((w) => w.alive).map((w) => {
    const o = { kind: w.kind, cell: w.cell };
    if (w.stone) o.stone = 1;
    if (w.high) o.high = 1;
    // A boundary stone stands on the edge of its cell that faces the other holding: 1 west, 2 east, 3 up the map, 4 down.
    if (w.kind === 'mere') {
      const p = world.parcel[w.cell], own = p >= 0 ? world.parcels[p].hh : -1;
      const x = w.cell % world.width, y = (w.cell / world.width) | 0;
      const next = [x > 0 ? w.cell - 1 : -1, x < world.width - 1 ? w.cell + 1 : -1, y > 0 ? w.cell - world.width : -1, y < world.height - 1 ? w.cell + world.width : -1];
      const k = next.findIndex((i) => i >= 0 && world.parcel[i] >= 0 && world.parcels[world.parcel[i]].hh >= 0 && world.parcels[world.parcel[i]].hh !== own);
      if (k >= 0) o.side = k + 1;
    }
    return o;
  });
  const ford = list.find((w) => w.kind === 'ford');
  if (world.piers && ford && !list.some((w) => w.kind === 'bridge')) list.push({ kind: 'piers', cell: ford.cell });
  if (world.leat) list.push({ kind: 'leat', cell: world.leat.site, cells: world.leat.cells.slice() });
  // The bank as it stands: the cells that carry it, without the stretch the water has just been through.
  if (world.bank && world.bank.alive) {
    const cells = world.bank.cells.filter((i) => world.bankH[i] > 0);
    // The crest says what the bank keeps out; a year in which the water went through it is marked, since by the
    // time this is taken the gap has been stopped again.
    if (cells.length) list.push({ kind: 'bank', cell: cells[0], cells, crest: world.bank.crest, broke: world.weather && world.weather.bankBreach ? 1 : 0 });
  }
  return list;
}

export function transferables(snap) {
  return [snap.rel.buffer, snap.cover.buffer, snap.timber.buffer, snap.path.buffer, snap.parcel.buffer, snap.holder.buffer, snap.river.buffer];
}
