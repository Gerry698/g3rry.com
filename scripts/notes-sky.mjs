// Moonward's star chart of the notes (notes.g3rry.com): one star for every field, as bright as it has explanations,
// and a line wherever one field leads on to another. Built from the notes' published index (build.mjs, notesDigest);
// the page only projects it onto the sky (src/mountain/starmap.js).

// A deterministic spread in [0, 1) per name, so the chart is the same on every build of the same notes.
function seeded(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

// The fields a field's explanations build on, field to field: an explanation's prerequisite in another field is a
// line from that field to its own. Where two fields lead into each other, the stronger way wins; then only the lines
// that no longer path already implies are kept (the notes' own map draws the same reduction).
export function fieldLines(kb) {
  const fieldOf = new Map(kb.articles.map(article => [article.id, article.domain]));
  const weight = new Map();
  for (const article of kb.articles) for (const id of article.prereq || []) {
    const from = fieldOf.get(id);
    if (!from || from === article.domain) continue;
    const key = from + '>' + article.domain;
    weight.set(key, (weight.get(key) || 0) + 1);
  }
  const ways = [...weight].filter(([key, count]) => {
    const [a, b] = key.split('>'), back = weight.get(b + '>' + a) || 0;
    return count > back || (count === back && a < b);
  }).map(([key]) => key.split('>'));
  const next = new Map();
  for (const [a, b] of ways) next.set(a, [...(next.get(a) || []), b]);
  const reaches = (from, to, skip) => {
    const seen = new Set(), stack = [from];
    while (stack.length) {
      const at = stack.pop();
      for (const b of next.get(at) || []) {
        if (at === skip[0] && b === skip[1]) continue;
        if (b === to) return true;
        if (!seen.has(b)) { seen.add(b); stack.push(b); }
      }
    }
    return false;
  };
  return ways.filter(([a, b]) => !reaches(a, b, [a, b]));
}

// Places the stars in a box twice as wide as it is tall, x and y in [0, 1]: a spring layout (lines pull, every star
// pushes every other away, a field keeps loosely to the others of its subject), started from the subjects spread
// round a ring, then nudged apart until no two stars are closer than a minimum.
export function chartNotes(kb) {
  const fields = kb.domains.map(domain => ({
    id: domain.id, name: domain.en, group: domain.group, count: kb.articles.filter(article => article.domain === domain.id).length
  })).filter(field => field.count);
  const index = new Map(fields.map((field, i) => [field.id, i]));
  const lines = fieldLines(kb).filter(([a, b]) => index.has(a) && index.has(b)).map(([a, b]) => [index.get(a), index.get(b)]);
  const groups = kb.groups.filter(group => fields.some(field => field.group === group.id));
  const ring = new Map(groups.map((group, i) => [group.id, i / groups.length * Math.PI * 2]));
  const at = fields.map(field => {
    const random = seeded(field.id), angle = ring.get(field.group) + (random() - .5) * .9, radius = .55 + random() * .35;
    return [Math.cos(angle) * radius * 2, Math.sin(angle) * radius];
  });
  const k = .32, GROUP = .35;
  for (let step = 0, heat = .12; step < 700; step++, heat *= .994) {
    const move = at.map(() => [0, 0]);
    for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) {
      const dx = (at[i][0] - at[j][0]) / 2, dy = at[i][1] - at[j][1], d2 = Math.max(dx * dx + dy * dy, 1e-4), push = k * k / d2;
      move[i][0] += dx * push * 2; move[i][1] += dy * push; move[j][0] -= dx * push * 2; move[j][1] -= dy * push;
    }
    for (const [a, b] of lines) {
      const dx = (at[b][0] - at[a][0]) / 2, dy = at[b][1] - at[a][1], d = Math.hypot(dx, dy), pull = d / k;
      move[a][0] += dx * pull * 2; move[a][1] += dy * pull; move[b][0] -= dx * pull * 2; move[b][1] -= dy * pull;
    }
    for (const group of groups) {
      const members = fields.map((field, i) => field.group === group.id ? i : -1).filter(i => i >= 0);
      const centre = [0, 1].map(c => members.reduce((sum, i) => sum + at[i][c], 0) / members.length);
      for (const i of members) { move[i][0] += (centre[0] - at[i][0]) * GROUP; move[i][1] += (centre[1] - at[i][1]) * GROUP; }
    }
    for (let i = 0; i < at.length; i++) {
      move[i][0] -= at[i][0] * .04; move[i][1] -= at[i][1] * .08;
      const length = Math.hypot(move[i][0] / 2, move[i][1]), limit = Math.min(length, heat);
      if (length > 0) { at[i][0] += move[i][0] / length * limit; at[i][1] += move[i][1] / length * limit; }
    }
  }
  // Into the box, then apart: no two closer than a fifteenth of the height.
  const fit = () => {
    const low = [0, 1].map(c => Math.min(...at.map(p => p[c]))), high = [0, 1].map(c => Math.max(...at.map(p => p[c])));
    for (const p of at) { p[0] = (p[0] - low[0]) / (high[0] - low[0] || 1); p[1] = (p[1] - low[1]) / (high[1] - low[1] || 1); }
  };
  fit();
  for (let round = 0; round < 60; round++) {
    let moved = false;
    for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) {
      const dx = (at[i][0] - at[j][0]) * 2, dy = at[i][1] - at[j][1], d = Math.hypot(dx, dy), least = 1 / 15;
      if (d >= least) continue;
      const shift = (least - d) / 2 / (d || 1e-3);
      at[i][0] += dx * shift / 2; at[i][1] += dy * shift; at[j][0] -= dx * shift / 2; at[j][1] -= dy * shift;
      moved = true;
    }
    fit();
    if (!moved) break;
  }
  const round = value => Math.round(value * 1000) / 1000;
  return {
    stars: fields.map((field, i) => ({ id: field.id, name: field.name, count: field.count, x: round(at[i][0]), y: round(at[i][1]) })),
    lines
  };
}
