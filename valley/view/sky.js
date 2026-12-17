// The hour over the valley, the mountain's own. The valley lies below the site's mountain (src/mountain), on the
// mountain's river some 18 km down from the summit, out on the plain short of the far ranges, with its head towards
// the mountain (place.js, worked out by valley/lab/skyline.mjs). So it has the mountain's sky: the same keyframes of
// colour (src/mountain/palettes.js), mixed by the visitor's hour between the same dawn and dusk, with the sun and
// the moon where the mountain's clock puts them (src/mountain/weather.js: hourPalette, heavens, and its day's length). Only the
// hour is shared, not the weather: the valley's summers are its own.
// The keyframes are copied here, not imported, because the valley is a page of its own.
import { PLACE } from './place.js';

const RAW = {
  dawn: {
    key: [70, 7], keyColor: '#ffb58f', keyPower: 2.6, sun: [70, 3], glow: '#ffae86', glowPower: 1.25,
    zenith: '#28397a', horizon: '#f0a990', below: '#6e6a8c', ambSky: '#7181bd', ambGround: '#5b4b56', ambPower: .55,
    exposure: 1.05, saturation: 1, fog: .009, low: .03
  },
  morning: {
    key: [105, 21], keyColor: '#ffe3c2', keyPower: 3.3, sun: [105, 21], glow: '#ffe8cc', glowPower: .7,
    zenith: '#4479be', horizon: '#cfe0ee', below: '#93a6bb', ambSky: '#88aee0', ambGround: '#6c6a5c', ambPower: .5,
    exposure: 1, saturation: 1.02, fog: .0085, low: .026
  },
  noon: {
    key: [160, 50], keyColor: '#fff5e6', keyPower: 3.6, sun: [160, 50], glow: '#ffffff', glowPower: .4,
    zenith: '#2c69bb', horizon: '#b8d7ee', below: '#8da6bd', ambSky: '#86b2e6', ambGround: '#6e6a5a', ambPower: .48,
    exposure: .85, saturation: 1.12, fog: .0085, low: .03
  },
  golden: {
    key: [235, 10], keyColor: '#ffb560', keyPower: 3.4, sun: [235, 8], glow: '#ffb35c', glowPower: 1.35,
    zenith: '#36599a', horizon: '#f5c88a', below: '#8b7b7c', ambSky: '#7d95c8', ambGround: '#6b5244', ambPower: .5,
    exposure: 1, saturation: 1.08, fog: .0078, low: .022
  },
  dusk: {
    key: [258, 3], keyColor: '#ffa06a', keyPower: 1.6, sun: [258, -2], glow: '#ff8650', glowPower: 1.2,
    zenith: '#18224e', horizon: '#e88c5e', below: '#3c3a56', ambSky: '#4666b8', ambGround: '#2c2b3c', ambPower: .75,
    exposure: 1.1, saturation: 1, fog: .009, low: .03
  },
  night: {
    key: [140, 34], keyColor: '#a8bdff', keyPower: 1.05, sun: [320, -25], glow: '#3b4f9e', glowPower: .2,
    zenith: '#03050e', horizon: '#16224a', below: '#0a0e20', ambSky: '#2c3d7a', ambGround: '#0e1020', ambPower: .7,
    exposure: 1.2, saturation: .95, fog: .010, low: .05
  }
};
export const KEYFRAMES = RAW;

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => a.map((x, i) => lerp(x, b[i], t));
const normalize = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return v.map((x) => x / l); };
export const direction = (azimuth, elevation) => {
  const a = azimuth * Math.PI / 180, e = elevation * Math.PI / 180;
  return [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
};
function hexToLinear(hex) {
  const value = parseInt(hex.slice(1), 16);
  return [value >> 16 & 255, value >> 8 & 255, value & 255].map((c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
}
const prepare = (raw) => {
  const out = {};
  for (const [name, value] of Object.entries(raw)) out[name] = typeof value === 'string' ? hexToLinear(value) : Array.isArray(value) ? direction(value[0], value[1]) : value;
  out.keyColor = out.keyColor.map((c) => c * raw.keyPower);
  out.glow = out.glow.map((c) => c * raw.glowPower);
  out.ambSky = out.ambSky.map((c) => c * raw.ambPower);
  out.ambGround = out.ambGround.map((c) => c * raw.ambPower);
  return out;
};
const PALETTES = Object.fromEntries(Object.entries(RAW).map(([name, raw]) => [name, prepare(raw)]));
const COLOURS = ['keyColor', 'glow', 'zenith', 'horizon', 'below', 'ambSky', 'ambGround'];
// Between two hours the colours mix in a square-root space, as the mountain's do.
function mixHours(a, b, t) {
  const out = {};
  for (const name in a) out[name] = Array.isArray(a[name]) ? mix3(a[name], b[name], t) : lerp(a[name], b[name], t);
  for (const name of COLOURS) out[name] = a[name].map((x, c) => lerp(Math.sqrt(x), Math.sqrt(b[name][c]), t) ** 2);
  return out;
}
function hourPalette(hour, { rise, set }) {
  const noon = (rise + set) / 2;
  const keys = [[rise - 1.3, 'night'], [rise - 0.1, 'dawn'], [rise + 0.8, 'dawn'], [rise + 2.8, 'morning'], [noon - 1, 'noon'],
    [noon + 1.5, 'noon'], [set - 1.1, 'golden'], [set + 0.2, 'dusk'], [set + 1.3, 'night']];
  const h = hour < keys[0][0] ? hour + 24 : hour;
  for (let i = 0; i < keys.length - 1; i++) {
    const [h0, a] = keys[i], [h1, b] = keys[i + 1];
    if (h >= h0 && h < h1) return mixHours(PALETTES[a], PALETTES[b], smoothstep(h0, h1, h));
  }
  return mixHours(PALETTES.night, PALETTES.night, 0);
}
// The visitor's season: time zones south of the equator get the months turned half a year (as the mountain does).
const zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } })();
const southern = /^(Australia|Antarctica)\/|^Pacific\/(Auckland|Chatham|Fiji|Noumea)|^America\/(Argentina|Sao_Paulo|Santiago|Montevideo|Asuncion|La_Paz|Lima)|^Africa\/(Johannesburg|Maputo|Harare|Windhoek|Lusaka|Gaborone)|^Indian\/(Mauritius|Reunion)/.test(zone);
function dayOf(date) {
  const day = Math.floor((date - new Date(date.getFullYear(), 0, 1)) / 864e5);
  const summer = Math.cos((day - 172) / 365.25 * TAU) * (southern ? -1 : 1);
  return { rise: 6.5 - summer * 0.7, set: 18.65 + summer * 1.8 };
}
const SOUTH = 164, HIGH = 52, UNDER = 40;
function heavens(hour, { rise, set, high = HIGH }) {
  const turn = (hour - (rise + set) / 2) / 24 * TAU, half = (set - rise) / 48 * TAU;
  const height = Math.max(-1, (Math.cos(turn) - Math.cos(half)) / (1 - Math.cos(half)));
  const sunUp = height > 0 ? Math.asin(Math.sin(high * Math.PI / 180) * height) * 180 / Math.PI : height * UNDER;
  const bearing = SOUTH + turn * 180 / Math.PI, moonUp = Math.min(44, 5 - sunUp * 0.95);
  return { sun: direction(bearing, sunUp), moon: direction(bearing + 180, moonUp), sunUp, moonUp };
}

// The share of windows lit at a local hour, as the mountain has it for its farms (weather.js, windows): all of them
// through the evening, a third in the small hours, more again for early risers, none by day.
function windows(hour, { rise, set }) {
  const dark = Math.max(1 - smoothstep(rise - 1, rise + 0.3, hour), smoothstep(set - 0.2, set + 0.9, hour));
  const t = (hour + 12) % 24;
  return dark * (1 - 0.65 * smoothstep(11, 13.5, t) + 0.35 * smoothstep(17, 18.5, t));
}

// A direction on the mountain's map as the valley's picture has it: its x down the river, its z across (the same
// turn as skyline.mjs puts the ground through).
export function toValley([x, y, z]) {
  const a = PLACE.axis * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return [x * c + z * s, y, -x * s + z * c];
}

// The picture was first tuned under one light, the mountain's morning; every other hour is drawn as that one changed
// by as much as the mountain's own colours change between morning and that hour.
const TUNED = { sun: [3.45, 2.9, 2.1], sky: [0.2, 0.28, 0.44], bounce: [0.17, 0.14, 0.11], exposure: 0.74, haze: [0.3, 0.35, 0.45] };
const M = PALETTES.morning;
const like = (tuned, now, then) => tuned.map((v, c) => v * now[c] / then[c]);
const SKY = M.exposure / TUNED.exposure;

// The light at an hour (local clock hours, 0 to 24; the visitor's own unless given): which way the light comes from
// (the sun, or the moon at night) in the picture's frame, its colours, the sky's, and where the sun stands.
export function lightAt(date = new Date(), hour = null) {
  const light = dayOf(date);
  const h = hour === null ? date.getHours() + date.getMinutes() / 60 : hour;
  const p = hourPalette(h, light), at = heavens(h, light);
  const day = smoothstep(-7, -2, at.sunUp);
  let key = normalize(mix3(at.moon, at.sun, day));
  key = normalize([key[0], Math.max(key[1], 0.07), key[2]]);
  return {
    hour: h, day, sunUp: at.sunUp,
    key: toValley(key), sun: toValley(at.sun),
    sunColor: like(TUNED.sun, p.keyColor, M.keyColor),
    sky: like(TUNED.sky, p.ambSky, M.ambSky),
    bounce: like(TUNED.bounce, p.ambGround, M.ambGround),
    exposure: TUNED.exposure * p.exposure / M.exposure,
    haze: like(TUNED.haze, p.horizon, M.horizon),
    // What the river shows of the sky, overhead and low down.
    skyHigh: like([0.3, 0.4, 0.55], p.zenith, M.zenith), skyLow: like([0.85, 0.78, 0.66], p.horizon, M.horizon),
    // The sky itself, for what lies beyond the country drawn, scaled so the picture's exposure shows it as the
    // mountain's does; and how thick the air is, per cell, beyond the first few hundred.
    zenith: p.zenith.map((v) => v * SKY), horizon: p.horizon.map((v) => v * SKY), below: p.below.map((v) => v * SKY), glow: p.glow.map((v) => v * SKY),
    fog: p.fog / PLACE.unit, haze0: p.low,
    windows: windows(h, light)
  };
}
