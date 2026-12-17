// Checks that must hold for any seed: the same seed gives the same history, and the world's
// books agree with each other at every step.
//   node valley/lab/check.mjs [seeds=1,2,3] [years=300]
import { found, stepYear, fingerprint } from '../engine/sim.js';
import { COVER, activeHouseholds } from '../engine/world.js';
import { present } from '../engine/people.js';

function invariants(world) {
  const problems = [];
  const bad = (text) => { if (problems.length < 5) problems.push(`year ${world.year}: ${text}`); };
  // Every cell of every parcel points back at that parcel, and no cell is in two.
  const seen = new Int32Array(world.size).fill(-1);
  for (const parcel of world.parcels) {
    for (const i of parcel.cells) {
      if (world.parcel[i] !== parcel.id) bad(`cell ${i} is listed in parcel ${parcel.id} but marked ${world.parcel[i]}`);
      if (seen[i] >= 0) bad(`cell ${i} is in parcels ${seen[i]} and ${parcel.id}`);
      seen[i] = parcel.id;
      if (world.cover[i] === COVER.RIVER) bad(`parcel ${parcel.id} holds river cell ${i}`);
    }
    if (parcel.hh >= 0 && !world.households[parcel.hh].parcels.includes(parcel.id)) bad(`parcel ${parcel.id} names a house that does not list it`);
  }
  for (let i = 0; i < world.size; i++) if (world.parcel[i] >= 0 && seen[i] !== world.parcel[i]) bad(`cell ${i} marked for parcel ${world.parcel[i]} which does not list it`);
  // People and households.
  for (const h of activeHouseholds(world)) {
    for (const id of h.members) {
      const p = world.people[id];
      if (!present(p)) bad(`house ${h.id} lists ${id}, who is dead or gone`);
      if (p.hh !== h.id) bad(`house ${h.id} lists ${id}, who belongs to ${p.hh}`);
    }
    if (!h.members.includes(h.head)) bad(`house ${h.id} is headed by ${h.head}, who is not in it`);
    for (const key of ['grain', 'coin', 'sheep']) if (!(h[key] === h[key]) || h[key] < -1e-6) bad(`house ${h.id} has ${key} = ${h[key]}`);
    if (!(h.score === h.score)) bad(`house ${h.id} has no score`);
  }
  for (const p of world.people) if (present(p) && (p.hh < 0 || !world.households[p.hh].alive)) bad(`person ${p.id} lives in no living house`);
  // The ledger: causes come before effects.
  for (const e of world.events.slice(-200)) for (const id of e.causes) if (id >= e.id) bad(`event ${e.id} is caused by a later event ${id}`);
  // The river runs from one end of the valley to the other.
  if (world.river[0].x > 1 || world.river[world.river.length - 1].x < world.width - 2) bad('the river does not span the valley');
  for (const p of world.river) if (!(p.x === p.x && p.y === p.y)) bad('the river has a point that is not a number');
  return problems;
}

const seeds = (process.argv[2] || '1,2,3').split(',').map(Number);
const years = Number(process.argv[3] || 300);
let failed = false;
for (const seed of seeds) {
  const a = found(seed), b = found(seed);
  const problems = [];
  let same = true;
  for (let y = 0; y < years; y++) {
    const alive = stepYear(a); stepYear(b);
    if (y % 10 === 9 || !alive) {
      if (fingerprint(a) !== fingerprint(b)) { same = false; problems.push(`year ${a.year}: two runs of the same seed differ`); break; }
      problems.push(...invariants(a));
    }
    if (!alive || problems.length >= 5) break;
  }
  const ok = same && !problems.length;
  if (!ok) failed = true;
  console.log(`seed ${seed}: ${ok ? 'ok' : 'FAILED'} after ${a.year} years, ${a.events.length} events, fingerprint ${fingerprint(a)}`);
  for (const p of problems.slice(0, 8)) console.log(`  ${p}`);
}
process.exit(failed ? 1 : 0);
