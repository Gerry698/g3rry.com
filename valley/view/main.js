// The page around the picture: it keeps a few years ready, moves the picture from one to the next, and keeps the
// year, the annals, the names and the figures in step. Nothing here runs the valley; the files are written by
// valley/lab/export.mjs.
import { createScene } from './scene.js';
import { readYear } from './year.js';
import { setSun } from './build.js';
import { lightAt } from './sky.js';
import { createLedger } from './ledger.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
// On the site the page says where its years are and which valley it is (scripts/valley.mjs), and its last year is
// today's; on the lab's own server (valley/lab/serve.mjs) any exported seed can be asked for.
const live = document.body.dataset.data || null;
const seed = live ? Number(document.body.dataset.seed) : Number(params.get('seed') || 11);
const base = `${live || '/data/'}seed-${seed}/`;
// The mountain's hour: the visitor's own clock, or ?hour=0..24. Fixed for the visit, since every year's shadows are
// worked out under it.
const hourAsked = params.get('hour');
const LIGHT = lightAt(new Date(), hourAsked !== null && hourAsked !== '' && Number.isFinite(+hourAsked) ? Math.max(0, Math.min(24, +hourAsked)) : null);
setSun(LIGHT.key);
const notice = (text) => { $('notice').textContent = text; $('notice').hidden = false; };

const SPEEDS = [{ name: '慢', ms: 1500 }, { name: '中', ms: 680 }, { name: '快', ms: 280 }];
const state = { index: null, year: -1, playing: false, names: true, speed: 1 };
let scene = null, ledger = null;

// ---------- years made ready off the page's thread ----------
// Two lanes, each with a worker of its own: one for the year that has been asked for, one for the years likely to
// be asked for next. A year someone is waiting for never stands behind one fetched on the off chance.
const WANTED = 0, AHEAD = 1;
const workers = [null, null];
let asked = 0;
const waiting = new Map();
function makeYear(year, lane) {
  const block = state.index.block || 0;      // how many years to a file; none in data written a file to the year
  if (workers[lane] === null) {
    try {
      const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (message) => {
        const { id, ready, error } = message.data, job = waiting.get(id);
        if (!job) return;
        waiting.delete(id);
        if (error) job.reject(new Error(error)); else job.resolve(ready);
      };
      // Where a worker cannot be started the page does the work itself, a little less smoothly.
      worker.onerror = () => {
        workers[lane] = false;
        for (const [id, job] of waiting) if (job.lane === lane) { waiting.delete(id); readYear(base, job.year, block).then(job.resolve, job.reject); }
      };
      workers[lane] = worker;
    } catch { workers[lane] = false; }
  }
  if (!workers[lane]) return readYear(base, year, block);
  return new Promise((resolve, reject) => { const id = ++asked; waiting.set(id, { year, lane, resolve, reject }); workers[lane].postMessage({ id, base, year, block, sun: LIGHT.key }); });
}

// The years that are on the graphics card, and the one being fetched in each lane (-1: none).
const pool = new Map();
const fetching = [-1, -1];
let clock = 0;
const inRange = (year) => year >= 0 && year <= state.index.last;
const view = { now: null, turn: null, want: null, wantMs: 700, floodOff: 0 };

function wishes() {
  const list = [];
  if (!view.now && view.want === null) return list;
  const at = view.turn ? view.turn.to.year : view.now ? view.now.year : view.want;
  if (view.want !== null) list.push(view.want);
  if (state.playing) list.push(at + 1, at + 2, at + 3);
  else list.push(at + 1, at - 1);
  return list.filter((year) => inRange(year) && !pool.has(year));
}
function feed() {
  // In order of wanting: the year asked for goes to its own lane, the first of the others to the second.
  for (const year of wishes()) {
    if (fetching.includes(year)) continue;
    const lane = year === view.want ? WANTED : AHEAD;
    if (fetching[lane] < 0) fetchYear(year, lane);
  }
}
function fetchYear(year, lane) {
  fetching[lane] = year;
  makeYear(year, lane).then((ready) => {
    pool.set(year, { year: scene.adopt(ready), used: ++clock });
    // Keep only a handful; the two on show are never let go.
    while (pool.size > 7) {
      let oldest = null;
      for (const [key, entry] of pool) {
        if (entry.year === view.now || (view.turn && entry.year === view.turn.to) || key === view.want) continue;
        if (!oldest || entry.used < oldest.entry.used) oldest = { key, entry };
      }
      if (!oldest) break;
      scene.release(oldest.entry.year); pool.delete(oldest.key);
    }
  }, (error) => { console.error(error); if ($('notice').hidden) notice(String(error.message || error)); view.want = null; pause(); }).finally(() => { fetching[lane] = -1; });
}

// ---------- what the page says about the year on show ----------
function tell(year, quiet) {
  if (state.year === year.year) return;
  state.year = year.year;
  $('village').textContent = year.village;
  $('year').textContent = `第 ${year.year} 年${live && year.year === state.index.last ? ' · 今天' : ''}`;
  $('count').textContent = `${year.households} 户 · ${year.pop} 口`;
  markAnnals(year.year, quiet);
  placeNames(year);
  ledger.show(year);
}

const entries = [];
function buildAnnals() {
  const list = $('annals');
  for (const y of state.index.years) {
    if (!y.lines.length) continue;
    const item = document.createElement('li'), label = document.createElement('span'), text = document.createElement('p');
    label.className = 'y'; label.textContent = `第 ${y.year} 年`;
    text.textContent = y.lines.join('');
    item.append(label, text);
    item.addEventListener('click', () => { pause(); go(y.year, 900); });
    list.append(item);
    entries.push({ year: y.year, item });
  }
  const marks = $('marks');
  for (const y of state.index.years) {
    const kind = ['flood', 'famine', 'fire', 'sickness', 'cutoff', 'blight'].find((k) => y.marks[k]);
    if (!kind) continue;
    const tick = document.createElement('i');
    tick.className = kind; tick.style.left = `${(y.year / state.index.last) * 100}%`;
    marks.append(tick);
  }
}
let current = null;
function markAnnals(year, quiet) {
  let at = null;
  for (const entry of entries) {
    entry.item.classList.toggle('later', entry.year > year);
    entry.item.classList.toggle('now', entry.year === year);
    if (entry.year <= year) at = entry;
  }
  if (at && at !== current) {
    current = at;
    const list = $('annals');
    list.scrollTo({ top: at.item.offsetTop - list.clientHeight * 0.3, behavior: quiet || state.playing ? 'auto' : 'smooth' });
  }
}

// ---------- names on the picture ----------
const ORDER = ['village', 'hamlet', 'river', 'bridge', 'shrine', 'shieling', 'stone', 'quarry', 'oxbow', 'wood', 'scar', 'ford', 'field', 'deserted', 'ruin'];
const labels = new Map();
function placeNames(year) {
  const wanted = [...year.places].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.id - a.id).slice(0, 12);
  const keep = new Set(wanted.map((p) => p.id));
  for (const [id, label] of labels) if (!keep.has(id)) { label.node.remove(); labels.delete(id); }
  for (const p of wanted) {
    let label = labels.get(p.id);
    if (!label) {
      const node = document.createElement('div'), name = document.createElement('span'), gloss = document.createElement('span');
      node.className = `place ${p.kind}`; name.className = 'name'; gloss.className = 'gloss';
      node.append(name, gloss); $('labels').append(node);
      label = { node, name, gloss }; labels.set(p.id, label);
    }
    label.place = p; label.name.textContent = p.name; label.gloss.textContent = p.gloss;
  }
}
function moveNames() {
  if (!state.names) return;
  const taken = [];
  const ordered = [...labels.values()].sort((a, b) => ORDER.indexOf(a.place.kind) - ORDER.indexOf(b.place.kind));
  for (const label of ordered) {
    const at = scene.project([label.place.at[0], label.place.at[1] + 0.5, label.place.at[2]]);
    const w = label.node.offsetWidth, h = label.node.offsetHeight;
    let visible = !!at && at.x > 20 && at.y > 60 && at.x < innerWidth - 20 && at.y < innerHeight - 90 && !(at.x < 330 && at.y < 130);   // not over the title
    const box = visible ? [at.x - w / 2 - 6, at.y - h - 4, at.x + w / 2 + 6, at.y + 4] : null;
    if (visible && taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) visible = false;
    if (visible) { taken.push(box); label.node.style.transform = `translate(${Math.round(at.x - w / 2)}px, ${Math.round(at.y - h)}px)`; }
    label.node.style.opacity = visible ? '1' : '0';
  }
}

// ---------- time ----------
let sliding = false;
function go(year, ms = 700) { view.want = Math.max(0, Math.min(state.index.last, Math.round(year))); view.wantMs = Math.max(1, ms); }   // a turn of no length would divide by nothing
function pause() { state.playing = false; $('play').textContent = '▶'; $('play').setAttribute('aria-label', '播放'); }
function play() {
  if ((view.now ? view.now.year : 0) >= state.index.last && !view.turn) go(0, 500);
  state.playing = true; $('play').textContent = '❙❙'; $('play').setAttribute('aria-label', '暂停');
}
// What happens in the year being turned to, as far as the picture shows it: high water, fire.
function events(year, now, ms) {
  const y = state.index.years[year];
  const quick = Math.max(1, 1300 / ms);
  if (y && y.flood && y.flood.stage >= 24) {
    scene.setFlood(y.flood.stage, quick);
    view.floodOff = now + (state.playing ? ms * 0.9 : ms + 3200);
  } else { scene.setFlood(0, quick); view.floodOff = 0; }
  if (y && y.marks.fire) scene.setFire(1);
}
function begin(to, ms, even, now) {
  view.turn = { to, start: now, ms, even };
  scene.setPair(view.now, to); scene.setMix(0);
  events(to.year, now, ms);
}
function turn(now) {
  if (view.floodOff && now > view.floodOff) { scene.setFlood(0, state.playing ? 2 : 1); view.floodOff = 0; }
  if (view.turn) {
    const t = Math.min(1, (now - view.turn.start) / view.turn.ms);
    scene.setMix(view.turn.even ? t : t * t * (3 - 2 * t));
    if (t >= 0.5) tell(view.turn.to, true);
    if (state.playing && !sliding) $('slider').value = String(view.now.year + (view.turn.to.year - view.now.year) * t);
    if (t < 1) return;
    view.now = view.turn.to; view.turn = null;
    scene.setPair(view.now); scene.setMix(0);
    if (!sliding) $('slider').value = String(view.now.year);
  }
  if (view.want === (view.now && view.now.year)) view.want = null;
  // The first year simply appears.
  if (!view.now) {
    const first = view.want !== null && pool.get(view.want);
    if (!first || !first.year.ready) return;
    view.now = first.year; view.want = null; first.used = ++clock;
    scene.setPair(view.now); tell(view.now, true); $('slider').value = String(view.now.year);
    events(view.now.year, now, 700);
    return;
  }
  const next = view.want !== null ? view.want : state.playing ? view.now.year + 1 : null;
  if (next === null) return;
  if (!inRange(next)) { pause(); return; }
  const entry = pool.get(next);
  if (!entry) return;                                    // still being fetched
  if (!entry.year.ready) { if (view.want !== null) scene.hurry(entry.year); return; }   // still being made ready: a year asked for goes first
  entry.used = ++clock;
  const stepping = state.playing && view.want === null;
  begin(entry.year, stepping ? SPEEDS[state.speed].ms : view.wantMs, stepping || view.wantMs < 300, now);
}

// ---------- camera ----------
function fit() {
  const panel = !$('annals-panel').classList.contains('off') && innerWidth > 820 ? 330 / innerWidth : 0;
  document.body.classList.toggle('wide', panel === 0);
  // With the figures open on the left the picture gives way a little to the right.
  const figures = ledger && ledger.open && innerWidth > 1100 ? 332 / innerWidth : 0;
  scene.setShift(-panel + figures * 0.6);
  const aspect = innerWidth / innerHeight;
  scene.home.distance = Math.max(110, 68 / (Math.tan(0.21) * aspect * (1 - panel)));
}
let glide = null;
// The eye may come down low enough to look along the valley, but never below the tops of its hills.
const lowest = (distance) => Math.max(0.03, Math.asin(Math.min(1, 14 / distance)));
// Up the valley to the mountain: the eye a little way down the valley from its middle and not far above its roofs,
// looking up the river past the valley's head to the massif on the skyline.
function mountainView() {
  const p = scene.country;
  if (!p) return null;
  const c = scene.home.target, dx = p.summit[0] - c[0], dz = p.summit[1] - c[2], l = Math.hypot(dx, dz);
  const distance = 320, ahead = 270;
  return { azimuth: Math.atan2(-dx / l, -dz / l), elevation: lowest(distance), distance, target: [c[0] + (dx / l) * ahead, 12, c[2] + (dz / l) * ahead] };
}
function flyTo(target) {
  const from = { azimuth: scene.camera.azimuth, elevation: scene.camera.elevation, distance: scene.camera.distance, target: [...scene.camera.target] };
  glide = { from, to: target, start: performance.now() };
}
function controls(canvas) {
  const pointers = new Map();
  let pinch = 0;
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }); canvas.classList.add('dragging'); glide = null; });
  const release = (e) => { pointers.delete(e.pointerId); pinch = 0; if (!pointers.size) canvas.classList.remove('dragging'); };
  canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y, c = scene.camera;
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()], gap = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) c.distance = Math.max(40, Math.min(500, (c.distance * pinch) / gap));
      pinch = gap;
    } else if (p.pan) {
      const k = c.distance / innerHeight * 0.9, sin = Math.sin(c.azimuth), cos = Math.cos(c.azimuth);
      c.target[0] = Math.max(0, Math.min(128, c.target[0] - (dx * cos + dy * sin) * k));
      c.target[2] = Math.max(0, Math.min(64, c.target[2] - (-dx * sin + dy * cos) * k));
    } else {
      c.azimuth -= dx * 0.005;
      c.elevation = Math.max(lowest(c.distance), Math.min(1.555, c.elevation + dy * 0.004));
    }
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault(); glide = null;
    const c = scene.camera;
    c.distance = Math.max(40, Math.min(500, c.distance * Math.exp(e.deltaY * 0.0012)));
    c.elevation = Math.max(lowest(c.distance), c.elevation);
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('dblclick', () => flyTo({ ...scene.home }));
}

function frame(now) {
  if (glide) {
    const t = Math.min(1, (now - glide.start) / 900), k = t * t * (3 - 2 * t), c = scene.camera, { from, to } = glide;
    c.azimuth = from.azimuth + (to.azimuth - from.azimuth) * k; c.elevation = from.elevation + (to.elevation - from.elevation) * k;
    c.distance = from.distance + (to.distance - from.distance) * k;
    for (let i = 0; i < 3; i++) c.target[i] = from.target[i] + (to.target[i] - from.target[i]) * k;
    if (t >= 1) glide = null;
  }
  turn(now);
  feed();
  scene.render(now / 1000);
  moveNames();
  if (view.now) ledger.cursor(view.turn ? view.now.year + (view.turn.to.year - view.now.year) * Math.min(1, (now - view.turn.start) / view.turn.ms) : view.now.year);
  requestAnimationFrame(frame);
}

async function start() {
  const canvas = $('scene');
  try { scene = createScene(canvas, LIGHT); } catch (error) { notice(`渲染初始化失败：\n${error.message}`); throw error; }
  if (!scene) { notice('这个浏览器不支持 WebGL2，山谷画不出来。'); return; }
  const response = await fetch(`${base}index.json`);
  if (!response.ok) { notice(live ? '山谷的年份没有取到，请稍后再来。' : `没有找到种子 ${seed} 的数据。先运行：node valley/lab/export.mjs --seed ${seed}`); return; }
  state.index = await response.json();
  $('slider').max = String(state.index.last);
  ledger = createLedger($('ledger'), state.index, (year) => { pause(); go(year, 900); });
  $('ledger').addEventListener('closed', () => { $('toggle-ledger').setAttribute('aria-pressed', 'false'); fit(); });
  buildAnnals();
  fit();
  Object.assign(scene.camera, { ...scene.home, target: [...scene.home.target], shift: scene.camera.shift });
  controls(canvas);
  const slider = $('slider');
  slider.addEventListener('pointerdown', () => { sliding = true; });
  addEventListener('pointerup', () => { sliding = false; });
  slider.addEventListener('input', (e) => { pause(); go(Number(e.target.value), 200); });
  $('play').addEventListener('click', () => (state.playing ? pause() : play()));
  const speed = $('speed'), showSpeed = () => { speed.textContent = `${SPEEDS[state.speed].name}速`; };
  speed.addEventListener('click', () => { state.speed = (state.speed + 1) % SPEEDS.length; showSpeed(); });
  showSpeed();
  $('view-home').addEventListener('click', () => flyTo({ ...scene.home }));
  $('view-top').addEventListener('click', () => flyTo({ ...scene.home, azimuth: 0, elevation: 1.555, distance: scene.home.distance * 0.92 }));
  $('view-mountain').addEventListener('click', () => { const pose = mountainView(); if (pose) flyTo(pose); });
  // Back up to the mountain, to its view down the river, through the site's own veil where the page has it (veil.js).
  $('to-mountain').addEventListener('click', (event) => {
    if (!window.g3veil || event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    window.g3veil.leave({ effect: 'ridges', href: $('to-mountain').getAttribute('href'), origin: [event.clientX / innerWidth, event.clientY / innerHeight] });
  });
  $('toggle-names').addEventListener('click', (e) => { state.names = !state.names; e.currentTarget.setAttribute('aria-pressed', String(state.names)); $('labels').classList.toggle('off', !state.names); });
  $('toggle-annals').addEventListener('click', (e) => { const off = $('annals-panel').classList.toggle('off'); e.currentTarget.setAttribute('aria-pressed', String(!off)); fit(); flyTo({ ...scene.home }); });
  $('toggle-ledger').addEventListener('click', (e) => { e.currentTarget.setAttribute('aria-pressed', String(ledger.toggle())); fit(); });
  $('toggle-ledger').setAttribute('aria-pressed', String(ledger.open));
  addEventListener('resize', fit);
  addEventListener('keydown', (e) => {
    const at = view.want !== null ? view.want : view.turn ? view.turn.to.year : view.now ? view.now.year : 0;
    if (e.key === ' ') { e.preventDefault(); state.playing ? pause() : play(); }
    else if (e.key === 'ArrowRight') { pause(); go(at + (e.shiftKey ? 10 : 1), 600); }
    else if (e.key === 'ArrowLeft') { pause(); go(at - (e.shiftKey ? 10 : 1), 600); }
  });
  // Today's year (the last there is), or the one asked for with ?year=.
  go(params.has('year') && Number.isFinite(+params.get('year')) ? +params.get('year') : state.index.last);
  requestAnimationFrame(frame);
  window.valley = { state, scene, view, pool, go, play, pause, step: (now) => { turn(now); feed(); } };
}

start().catch((error) => { console.error(error); if ($('notice').hidden) notice(String(error.message || error)); });
