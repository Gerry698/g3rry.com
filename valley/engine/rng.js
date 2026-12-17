// Deterministic random streams. Every stream is derived from (seed, tag, keys...) so that one
// subsystem drawing more or fewer numbers never shifts another subsystem's results.
// Only integer mixing and IEEE-exact float operations are used: the same seed gives the same world
// on any platform. (No Math.sin / exp / log / pow anywhere in the engine: those may differ by a bit.)

export function fnv(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function mix(a, b) {
  let h = (a ^ Math.imul(b | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function hashOf(seed, tag, ...keys) {
  let h = mix(seed >>> 0, fnv(tag));
  for (const key of keys) h = mix(h, key | 0);
  return h;
}

export class Rng {
  constructor(state) { this.s = state >>> 0 || 0x1234567; }

  u32() {
    // mulberry32
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  float() { return this.u32() / 4294967296; }
  int(n) { return n <= 0 ? 0 : Math.floor(this.float() * n); }
  range(a, b) { return a + (b - a) * this.float(); }
  chance(p) { return this.float() < p; }
  pick(list) { return list[this.int(list.length)]; }

  // Roughly normal, from four uniforms: mean 0, standard deviation 1.
  gauss() { return (this.float() + this.float() + this.float() + this.float() - 2) * 1.7320508; }

  weighted(weights) {
    let total = 0;
    for (const w of weights) total += w;
    if (total <= 0) return -1;
    let x = this.float() * total;
    for (let i = 0; i < weights.length; i++) { x -= weights[i]; if (x < 0) return i; }
    return weights.length - 1;
  }

  shuffle(list) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
  }
}

export const stream = (world, tag, ...keys) => new Rng(hashOf(world.seed, tag, ...keys));

// Smooth value noise on an integer lattice, in [0, 1). Polynomial interpolation only.
export function noise2(seed, tag, x, y, scale) {
  const fx = x / scale, fy = y / scale;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = fx - x0, ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const base = fnv(tag);
  const at = (i, j) => mix(mix(mix(seed >>> 0, base), i), j) / 4294967296;
  const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
