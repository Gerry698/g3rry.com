// The causal ledger. Every event names the events that caused it, filled in by the rule that
// produced it at the moment it happens, never inferred afterwards.

// Which of the six layers an event type belongs to. 'out' is the world beyond the valley.
export const LAYER = {
  // 1 land
  'cold-years': 1, 'flood': 1, 'cutoff': 1, 'landslide': 1, 'drought': 1, 'late-frost': 1, 'harsh-winter': 1,
  'wet-harvest': 1, 'land-lost': 1, 'new-land': 1, 'oxbow-silted': 1,
  // 2 vegetation and wild animals
  'clearing': 2, 'wood-exhausted': 2, 'wildfire': 2, 'overgrazing': 2, 'wolf-winter': 2, 'deer-damage': 2, 'deer-browse': 2, 'deer-gone': 2, 'deer-back': 2, 'last-wolf': 2, 'wolves-back': 2,
  'wood-returned': 2,
  // 3 people
  'founding': 3, 'people-count': 3, 'last-settler': 3, 'death': 3, 'marriage': 3, 'emigration': 3, 'immigration': 3, 'inheritance': 3,
  'household-ended': 3, 'dispute': 3, 'feud': 3, 'reconciliation': 3, 'headman': 3, 'drowned': 3,
  'epidemic-deaths': 3, 'bad-water': 3, 'orphans': 3, 'household-split': 3, 'hunger-deaths': 3, 'incomers-blamed': 3, 'married-in': 3, 'sent-out': 3, 'service-return': 3, 'poaching': 3, 'keeper': 3, 'bank-quarrel': 3, 'headman-removed': 3, 'impounded': 3, 'mere-moved': 3, 'court': 3,
  // 4 livelihood
  'seed-eaten': 4, 'seed-lent': 4, 'seed-store': 4, 'seed-lord': 4, 'unsown': 4,
  'famine': 4, 'dearth': 4, 'debt': 4, 'land-seized': 4, 'good-harvest': 4, 'mill-built': 4, 'trade-cut': 4,
  'flock-lost': 4, 'holdings-small': 4, 'land-engrossed': 4, 'sharecropping': 4, 'trade-ended': 4, 'weavers': 4, 'granary-opened': 4, 'granary-sold': 4,
  // 5 buildings and paths
  'house-lost': 5, 'house-moved': 5, 'bridge-built': 5, 'bridge-lost': 5, 'mill-lost': 5, 'mill-stranded': 5,
  'village-fire': 5, 'shrine-built': 5, 'ruin': 5, 'path-made': 5, 'built-below-stone': 5, 'ford-moved': 5,
  'bell-hung': 5, 'smithy-built': 5, 'market-granted': 5, 'market-lapsed': 5, 'school-built': 5, 'school-closed': 5, 'granary-built': 5,
  'house-taken': 5, 'old-house': 5, 'old-house-lost': 5, 'mill-idle': 5, 'well-dug': 5, 'well-dry': 5, 'well-deepened': 5, 'hamlet-founded': 5, 'hamlet-deserted': 5, 'work-lost': 5,
  'shieling-built': 5, 'shieling-left': 5, 'kiln-built': 5, 'weir-built': 5, 'quarry-opened': 5, 'inn-built': 5, 'centre-moved': 5, 'leat-dug': 5, 'pound-built': 5, 'mere-stones': 5, 'bank-built': 5, 'bank-breached': 5, 'bank-mended': 5, 'bank-moved': 5, 'bank-left': 5, 'built-behind-bank': 5,
  // 6 culture
  'custom-founded': 6, 'custom-renewed': 6, 'custom-lapsed': 6, 'cause-forgotten': 6, 'rule-made': 6, 'rule-dropped': 6,
  'sound-change': 6, 'place-named': 6, 'place-renamed': 6, 'name-worn': 6, 'saying-common': 6,
  'saying-lost': 6, 'technique-adopted': 6, 'technique-lost': 6, 'technique-trusted': 6, 'technique-common': 6, 'technique-refused': 6, 'granary-lapsed': 6, 'way-lost': 6, 'surnames': 6, 'headman-remembered': 6, 'tale-grew': 6,
  'given-name-lost': 6, 'given-name-new': 6, 'stone-seen': 6, 'stone-marked': 6,
  // outside
  'rent-raised': 0, 'rent-eased': 0, 'wolf-bounty': 0, 'game-law': 0, 'tax-change': 0, 'levy': 0, 'epidemic': 0, 'price-shock': 0, 'road': 0, 'clerk': 0, 'strangers': 0, 'decree': 0, 'outside-way': 0, 'blight': 0, 'war': 0, 'peace': 0,
};

export function note(world, type, data = {}, causes = []) {
  if (!(type in LAYER)) throw new Error(`unknown event type ${type}`);
  const ids = [];
  for (const cause of causes) {
    if (cause === null || cause === undefined) continue;
    const id = typeof cause === 'number' ? cause : cause.id;
    if (id >= 0 && !ids.includes(id)) ids.push(id);
  }
  const event = { id: world.events.length, y: world.year, m: world.month, type, causes: ids, ...data };
  world.events.push(event);
  return event;
}

// The most recent event of a type, within a number of years, optionally matching a test.
export function recent(world, type, years = 1, test = null) {
  for (let i = world.events.length - 1; i >= 0; i--) {
    const event = world.events[i];
    if (event.y < world.year - years) break;
    if (event.type === type && (!test || test(event))) return event;
  }
  return null;
}

export function allRecent(world, types, years = 1) {
  const found = [];
  for (let i = world.events.length - 1; i >= 0; i--) {
    const event = world.events[i];
    if (event.y < world.year - years) break;
    if (types.includes(event.type)) found.push(event);
  }
  return found.reverse();
}

// Every layer an event's causes reach back through, and the deepest chain behind it.
export function ancestry(world, event, maxDepth = 8) {
  const layers = new Set();
  const seen = new Set();
  let longest = [];
  const walk = (current, depth, trail) => {
    const layer = LAYER[current.type];
    if (layer) layers.add(layer);
    const here = [...trail, current.id];
    if (here.length > longest.length) longest = here;
    if (depth >= maxDepth) return;
    for (const id of current.causes) {
      if (seen.has(`${id}:${depth}`)) continue;
      seen.add(`${id}:${depth}`);
      walk(world.events[id], depth + 1, here);
    }
  };
  walk(event, 0, []);
  return { layers: [...layers].sort(), path: longest.reverse() };
}
