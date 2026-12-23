import { createTerrain, QUALITY } from './terrain.js';
import { buildScene } from './scene.js';
import { MAX_PENNANTS, MAX_STRATA } from './props.js';
import { createRenderer, warmUp } from './renderer.js';
import { PALETTES } from './palettes.js';
import { perspective, lookAt, multiply, invert, transform, clamp, lerp, easeInOut, smoothstep, mix3, sub, normalize, dot, random, TAU } from './math.js';
import { VALLEY as VALLEY_PLACE } from './valley.js';
import { eyeOf, idlePose, stationPose, valleyPose, downstreamPose, orbitPose, orbitOf, ORBIT, sway, travelTime, interpolate, clampToGround, spacePose, planFlight, SPACE, heartPose, enterHeart, doorPoses, diveIn, diveOut, FOV } from './camera.js';
import { conditions, skyPalette, createStorm } from './weather.js';
import { createSkyMenu, panel } from './sky-menu.js';
import { createGlobe } from './globe.js';
import { HEART } from './beyond.js';
import { createAudio } from './audio.js';
import { createStarmap } from './starmap.js';
import { COMPANY, WARM, joinTrail } from './company.js';

const root = document.documentElement;
// The corner's one sentence about the site (content/mountain.json, "about"). On this page the name, which would only
// link to the page itself, opens it; Escape, the name again or a press anywhere else closes it.
const mark = document.querySelector('.mountain-mark'), about = document.querySelector('#mountain-about');
if (mark && about) {
  about.hidden = false;
  mark.setAttribute('role', 'button');
  mark.setAttribute('aria-controls', 'mountain-about');
  mark.setAttribute('aria-expanded', 'false');
  mark.title = 'About';
  mark.setAttribute('aria-label', mark.textContent.replace(/\.\s*$/, '').trim() + ', about this site');
  const tell = open => { about.classList.toggle('is-open', open); mark.setAttribute('aria-expanded', String(open)); };
  const isOpen = () => about.classList.contains('is-open');
  mark.addEventListener('click', event => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    tell(!isOpen());
  });
  mark.addEventListener('keydown', event => { if (event.key === ' ') { event.preventDefault(); tell(!isOpen()); } });
  addEventListener('keydown', event => { if (event.key === 'Escape' && isOpen()) { tell(false); mark.focus(); } });
  addEventListener('pointerdown', event => { if (isOpen() && !event.target.closest?.('.mountain-who')) tell(false); });
}
const canvas = document.querySelector('#mountain-canvas');
const items = [...document.querySelectorAll('#mountain-route > li')];
// The chapters off the trail: one inside the mountain, one past the summit (beyond.js).
const beyondItems = Object.fromEntries([...document.querySelectorAll('#mountain-beyond > li')].map(item => [item.dataset.beyond, item]));
const ui = Object.fromEntries(['intro', 'begin', 'card', 'card-kicker', 'card-company', 'card-title', 'card-text', 'card-extra', 'card-link', 'card-pending', 'altitude', 'loader', 'nudge', 'sound', 'sound-toggle', 'sound-themes', 'sound-volume', 'freecam']
  .map(id => [id, document.querySelector('#mountain-' + id)]));
// As a desktop wallpaper (wallpaper/host.js) the page has a host. It stands in for what a wallpaper lacks (an address
// with parameters, the site's own origin) and says how it is to run: how often to draw and how finely, and where the
// lens is to be. On the site there is none, and nothing below that asks for it applies.
const host = window.g3host || null;
const params = new URLSearchParams(host ? host.query : location.search);
const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
// (Not under a host: there the flights are what was asked for, and its settings can hold the lens at one view.)
const reduced = { get matches() { return !host && reducedQuery.matches || params.get('motion') === 'reduce'; } };
// The weather where the visitor is (the weather Worker, weather/), asked at once so it is usually in before the
// mountain shows, and again every half hour the page stays open. Without it (or with ?weather=) the valley keeps the
// day's own weather (weather.js).
// A wallpaper is often up before the network is: there a question that finds none is put again until it is answered,
// after half a minute and then ever longer, up to half an hour.
const ask = (path, wait = 30e3) => fetch((host ? host.site : '') + path, { headers: { Accept: 'application/json' }, ...(host && { signal: AbortSignal.timeout(15e3) }) })
  .catch(error => { if (!host) throw error; return new Promise(resolve => setTimeout(resolve, wait)).then(() => ask(path, Math.min(wait * 2, 30 * 60e3))); });
const askSky = () => ask('/api/weather').then(response => response.ok ? response.json() : null).catch(() => null);
const skyHere = params.has('weather') ? null : askSky();
const gl = canvas && items.length ? canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' }) : null;
const meters = y => Math.round(900 + y * 340);
// The moon's mean distance, where the altitude meter ends up on the way there.
const MOON_KM = 384400, altitudeUnit = document.querySelector('#mountain-altitude + span');
// Entering a camp's page closes the mountain into black with the camp's own effect (veil.js).
// The colours a Strata flag can be (the same as on the Strata page), as sRGB.
const STRATA_COLOURS = Object.fromEntries(Object.entries({ red: '#d2513f', orange: '#e08a3c', yellow: '#e6c45a', green: '#5f9a62', blue: '#4f7fc2', white: '#eee9df' })
  .map(([name, hex]) => [name, [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)]));
const VEILS = { photography: 'iris', phantom: 'points', survey: 'reticle', hut: 'page', mailboxes: 'envelope', summit: 'tent', trailhead: 'tent', below: 'geode', above: 'eclipse', down: 'ridges' };
// Sound is off until the visitor turns it on; the choice and the music are remembered (audio.js). The recordings'
// addresses come with the page (the build hashes them).
const sound = createAudio({ sounds: (() => { try { return JSON.parse(document.querySelector('#mountain-sound')?.dataset.sounds || '{}'); } catch { return {}; } })() });

// The loading line climbs as the work is done: modules here, then the scene (built in a worker) and the shaders
// (compiled by the driver in parallel), then the renderer and the first frame. Between steps it keeps creeping towards
// the next one, so it never stands still; the altitude meter counts up with it to the height of the first view.
// When the work is done the line does not jump to the end: it finishes its climb at its own pace, the summit lights,
// and only then is the mountain revealed under it (see `revealed` in draw()).
const loading = (() => {
  const line = ui.loader, start = meters(idlePose(0).y);
  // ?timer: previews that pause animation frames while hidden.
  const nextFrame = params.has('timer') ? callback => setTimeout(() => callback(performance.now()), 30) : requestAnimationFrame;
  let shown = -1, target = 0, ceiling = 0, since = 0, last = 0, frame = 0, finish = null, revealed = !line;
  const tick = now => {
    const dt = Math.min(.1, (now - last) / 1000);
    last = now;
    if (finish) {
      const t = Math.min(1, (now - finish.start) / finish.duration);
      shown = t < 1 ? finish.from + (1 - finish.from) * (1 - Math.pow(1 - t, 3)) : 1;
    } else {
      const goal = target + (ceiling - target) * (1 - Math.exp(-(now - since) / 2600));
      shown += (goal - shown) * (1 - Math.exp(-dt / .42));
    }
    line.style.setProperty('--ridge', shown.toFixed(4));
    if (ui.altitude) ui.altitude.textContent = Math.round(shown * start).toLocaleString('en-US');
    if (shown < 1) { frame = nextFrame(tick); return; }
    revealed = true;
    line.classList.add('is-done');
    setTimeout(() => line.classList.add('is-gone'), 2600);
  };
  const begin = () => {
    // The first call takes over from the CSS creep that ran before this module loaded.
    shown = parseFloat(getComputedStyle(line).getPropertyValue('--ridge')) || 0;
    line.style.animation = 'none';
    last = performance.now();
    frame = nextFrame(tick);
  };
  return {
    get active() { return !revealed; },
    get revealed() { return revealed; },
    reach(value, next = value) {
      if (!line || finish) return;
      if (shown < 0) begin();
      target = Math.max(target, value); ceiling = Math.max(ceiling, next); since = performance.now();
    },
    done() {
      if (!line || finish) return;
      if (shown < 0) begin();
      // The rest of the climb takes 0.6–1.2 s whatever is left, so a fast load still reads as a stroke, not a snap.
      finish = { from: shown, start: performance.now(), duration: reduced.matches ? 200 : clamp((1 - shown) * 1500, 600, 1200) };
    },
    stop() { cancelAnimationFrame(frame); clearTimeout(frame); revealed = true; line?.classList.add('is-gone'); }
  };
})();

// Let the page paint its text first, then build the mountain (a few hundred milliseconds of work).
let started = false;
const kick = () => { if (!started) { started = true; start().catch(fallBack); } };
if (gl) { loading.reach(.24, .4); requestAnimationFrame(() => setTimeout(kick, 30)); setTimeout(kick, 500); }
// Without WebGL2 the page keeps its plain camp list, over a still picture of the mountain.
else fallBack();

function fallBack(error) {
  if (error) console.error(error);
  loading.stop();
  root.classList.remove('mountain-live');
  root.classList.add('mountain-static');
}

function sceneInWorker(request) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.addEventListener('message', event => { worker.terminate(); resolve(event.data); });
    worker.addEventListener('error', event => { worker.terminate(); reject(event.error || new Error(event.message)); });
    worker.postMessage(request);
  });
}

async function start() {
  // The copy (content/mountain.json) is written for a mouse; under a finger a scroll is a swipe and a click a tap.
  const touch = matchMedia('(pointer: coarse)').matches;
  const worded = text => touch ? text.replace(/\bScroll\b/g, 'Swipe').replace(/\bscroll\b/g, 'swipe').replace(/\bclick\b/g, 'tap') : text;
  const tier = QUALITY[params.get('quality')] ? params.get('quality') : touch || Math.min(screen.width, screen.height) < 700 ? 'low' : 'high';
  const quality = QUALITY[tier];
  const request = {
    tier, camps: items.map(item => ({ model: item.dataset.model || null, prints: item.dataset.prints ? item.dataset.prints.split(',') : null })),
    beyond: { below: beyondItems.below ? { eras: beyondItems.below.dataset.eras === undefined ? 4 : +beyondItems.below.dataset.eras } : null, above: beyondItems.above ? {} : null }
  };
  // The driver compiles the shaders on its own threads while the worker builds the scene.
  const warm = warmUp(gl).catch(() => {});
  let scene;
  try { scene = params.has('inline') ? buildScene(request) : await sceneInWorker(request); }
  catch { scene = buildScene(request); }
  loading.reach(.72, .84);
  await warm;
  loading.reach(.86, .95);
  const { camps, trail } = scene;
  const terrain = createTerrain();
  terrain.setLedges(scene.ledges);
  // The renderer adds the deck's puffs to the scene's clouds: a second one (below, `lost`) starts from the scene's own.
  if (host) scene.backdrop = host.backdrop;
  const puffs = scene.clouds, build = () => { scene.clouds = puffs; return createRenderer(gl, scene, quality); };
  let renderer = build();
  // Below the cloud deck: the visitor's local hour and the day's weather (weather.js; ?weather= and ?hour= override).
  const weather = conditions(params, reduced);
  // A wallpaper is up all day on every desk that has it: once an hour there, so that the free forecast lasts for all.
  const skyEvery = (host ? 60 : 30) * 60e3;
  let asking = skyHere, askedAt = performance.now();
  const refreshSky = () => {
    if (asking) return;
    askedAt = performance.now();
    asking = askSky().then(data => { asking = null; if (data) weather.here(data); });
  };
  skyHere?.then(() => { asking = null; });
  if (skyHere) {
    skyHere.then(data => weather.here(data));
    setInterval(refreshSky, skyEvery);
  }
  // Lightning, when the valley has a storm: the renderer draws it, the ears hear it after it.
  const storm = createStorm(terrain);
  // Other climbers resting at the camps (company.js): where their lights stand, along the lip of each ledge on the
  // side of the view, in front of the camp's own scene and clear of it, the first in the middle and the rest out to
  // either side (all round the flag at the summit), and how many show at each, easing towards the count heard.
  // A camp someone has left within the hour keeps an ember where the first light stood (embers: 1 just left, 0 cold;
  // left: when, by this clock). Not the visitor's own leavings (mine, kept for the tab so a reload knows them too).
  const company = {
    spots: new Float32Array(camps.length * COMPANY * 3), amounts: new Float32Array(camps.length), heard: new Array(camps.length).fill(0),
    embers: new Float32Array(camps.length), left: new Array(camps.length).fill(0), mine: new Array(camps.length).fill(0)
  };
  try { JSON.parse(sessionStorage.getItem('mountain-left') || '[]').forEach((time, i) => { if (i < camps.length && Number.isFinite(time)) company.mine[i] = time; }); } catch { /* no memory of it */ }
  const warmAt = (i, now = Date.now()) => company.left[i] && Math.abs(company.left[i] - company.mine[i]) > 6000 ? clamp(1 - (now - company.left[i]) / (WARM * 1000), 0, 1) : 0;
  camps.forEach((camp, i) => {
    for (let k = 0; k < COMPANY; k++) {
      const angle = camp.summit ? camp.angle + (k + .5) / COMPANY * TAU : camp.angle + (k % 2 ? -1 : 1) * (.2 + (k >> 1) * .36);
      const reach = camp.summit ? .3 : .46 - (k >> 1) * .015, x = camp.x + Math.cos(angle) * reach, z = camp.z + Math.sin(angle) * reach;
      company.spots.set([x, terrain.height(x, z) + .1, z], (i * COMPANY + k) * 3);
    }
  });
  let restingAt = null, companyHeld = false;
  const climbers = joinTrail((here, warm) => {
    if (companyHeld) return;
    company.heard = camps.map((_, i) => Math.max(0, (here[i] | 0) - (i === restingAt ? 1 : 0)));
    company.left = camps.map((_, i) => Number.isFinite(warm[i]) ? Date.now() - warm[i] * 1000 : 0);
    tellCompany();
  });
  // The visitor's own going from a camp (on to another, or with the page) is theirs: it leaves no ember for them.
  const leaving = () => {
    if (restingAt === null) return;
    company.mine[restingAt] = Date.now();
    try { sessionStorage.setItem('mountain-left', JSON.stringify(company.mine)); } catch { /* not kept */ }
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) leaving(); });
  addEventListener('pagehide', leaving);
  loading.reach(.95, .99);
  root.classList.add('mountain-live');

  // The Phantom camp's mark and the guestbook's notes arrive on their own time; the scene starts without them.
  let sparkShape = null;
  const shapeUrl = items.find(item => item.dataset.shape)?.dataset.shape;
  if (shapeUrl) fetch(shapeUrl).then(response => response.json()).then(points => { sparkShape = new Float32Array(points); renderer.setSparkShape(sparkShape); }).catch(() => {});
  let pennants = 0, latestNote = null;
  if (items.some(item => item.dataset.model === 'summit')) ask('/api/guestbook')
    .then(response => response.ok ? response.json() : Promise.reject(new Error(response.status)))
    .then(notes => {
      pennants = Math.min(MAX_PENNANTS, notes.entries.length + (notes.next ? MAX_PENNANTS : 0));
      latestNote = notes.pinned?.[0] || notes.entries[0] || null;
      if (isCamp(state.index) && items[state.index].dataset.model === 'summit') showCard(state.index);
    }).catch(() => {});
  // The flags planted by those who finished Strata (the hunt; hunt/, GET /api/hunt/flags): the newest MAX_STRATA stand
  // on the summit, each in its planter's colour (props.js, propVertex). None until someone has finished.
  const strata = { count: 0, colors: new Float32Array(MAX_STRATA * 3) };
  const plantFlags = list => {
    const newest = list.slice(-MAX_STRATA);
    newest.forEach((flag, i) => strata.colors.set(STRATA_COLOURS[flag.colour] || STRATA_COLOURS.white, i * 3));
    strata.count = newest.length;
  };
  if (items.some(item => item.dataset.model === 'summit')) ask('/api/hunt/flags')
    .then(response => response.ok ? response.json() : Promise.reject(new Error(response.status)))
    .then(data => plantFlags(Array.isArray(data.flags) ? data.flags : [])).catch(() => {});

  // Stops, in the order the wheel walks them: the Heart (below the trail), the opening orbit, the camps from the
  // trailhead to the summit, then Moonward (past it). The places off the trail (the Heart, Moonward, the Valley down
  // the river) exist only if the page lists them.
  const IDLE = -1, BELOW = scene.chamber && scene.cave ? -2 : NaN, ABOVE = scene.above ? items.length : NaN;
  const lowest = BELOW === -2 ? BELOW : IDLE, highest = ABOVE === items.length ? ABOVE : items.length - 1;
  // The sky menu's station below the clouds: a place like a camp, but not one the wheel walks to.
  const VALLEY = -3;
  // Down the river to the Valley (valley.js), if the page lists it: a chapter off the trail that the wheel does not
  // walk to either; the route board, its marker and a #link go there.
  const DOWN = beyondItems.down ? -4 : NaN;
  const isCamp = index => index >= 0 && index < items.length;
  const record = (item, more) => {
    const link = item.querySelector('a');
    return {
      item, id: item.id, link, kicker: item.dataset.kicker || '', title: link.querySelector('.camp-title')?.textContent || '', text: item.querySelector('p')?.textContent || '',
      href: link.hasAttribute('data-pending') ? null : link.getAttribute('href'), pending: item.dataset.pendingText || null, board: item.hasAttribute('data-board'),
      mark: link.querySelector('.camp-number')?.textContent || '', ...more
    };
  };
  const data = items.map(item => record(item, { model: item.dataset.model || null }));
  const chapters = new Map();
  if (BELOW === -2) chapters.set(BELOW, record(beyondItems.below, { model: 'below' }));
  if (ABOVE === items.length) chapters.set(ABOVE, record(beyondItems.above, { model: 'above' }));
  if (DOWN === -4) chapters.set(DOWN, record(beyondItems.down, { model: 'down' }));
  const stop = index => isCamp(index) ? data[index] : chapters.get(index) || null;
  const stops = [...data.map((entry, index) => [index, entry]), ...chapters];
  // Moonward's sky can hold the notes as a chart of stars (starmap.js); choosing one turns the page to it.
  let starmap = null;
  if (!host && chapters.has(ABOVE) && beyondItems.above.dataset.chart) {
    try {
      starmap = createStarmap(JSON.parse(beyondItems.above.dataset.chart), {
        // In the page after the card, so the keys reach the card's words and link before the stars.
        after: ui.card || document.querySelector('.mountain-stage'),
        open(href, event) {
          const origin = event && event.clientX ? [event.clientX / innerWidth, event.clientY / innerHeight] : [.5, .5];
          if (window.g3veil) window.g3veil.leave({ effect: 'page', href, origin });
          else location.href = href;
        }
      });
    } catch (error) { console.error(error); }
  }
  const indexOfHash = () => { const found = stops.find(([, entry]) => '#' + entry.id === location.hash); return found ? found[0] : null; };
  // How far up the trail a stop counts as (lit dots, the climber, the valley's weather): the Heart as the opening
  // view, Moonward as the summit.
  const progressOf = index => index === ABOVE ? items.length - 1 : isCamp(index) ? index : -1;
  const name = index => index === BELOW ? 'heart' : index === ABOVE ? 'moonward' : index === VALLEY ? 'valley' : index === DOWN ? 'downstream' : isCamp(index) ? 'camp' : 'idle';
  // How far the Valley lies from the summit, for its card and the route board.
  const downKm = Math.round(Math.hypot(VALLEY_PLACE.x, VALLEY_PLACE.z) * 340 / 1000) + ' km';

  let layout = innerWidth >= innerHeight * .9 ? 'side' : 'stack';
  const summit = camps.at(-1), door = scene.cave ? doorPoses(scene.cave) : null;
  let stations, valley, downstream;
  const frameStations = () => {
    stations = camps.map((camp, i) => stationPose(camp, summit, i / Math.max(1, camps.length - 2), terrain, layout, camps.filter(other => other !== camp && !other.summit)));
    valley = valleyPose(layout);
    downstream = downstreamPose(layout, terrain, VALLEY_PLACE);
  };
  frameStations();
  // One clock lights the whole mountain (weather.js, skyPalette): the hour, and how thin the air is at this height,
  // none below Camp II and all of it at the summit.
  const thinAt = progress => smoothstep(1, Math.max(2, camps.length - 1), progress);
  // Moonward's places, out past the air (beyond.js): the lens flies there and back, it is not a station on the mountain.
  const groundView = pose => pose.eye ? pose : { eye: clampToGround(eyeOf(pose), terrain), target: pose.target };
  // The opening orbit starts from rest once the mountain is revealed and reaches full speed over 2.5 s, so it hardly
  // drifts from the traced outline while that fades. `lag` is how far the orbit's own time trails the clock.
  // A host slows the walks round the mountain and round the Heart (`pace`, a part of the site's own speed): what looks
  // calm on a page is dizzy behind a desktop all day. Of a time to come, `turned` tells how far they will be by then.
  let orbitSpeed = 0, lag = 0;
  const still = time => reduced.matches ? 0 : time;
  const turned = time => clock - lag + (time - clock) * (host ? host.pace : 1);
  const poseAt = (index, time) => index === BELOW ? heartPose(HEART.at, HEART.orbit, still(host ? turned(time) : time), pointer, layout)
    : index === ABOVE ? spacePose(renderer.beyond.away, still(time), pointer, layout)
    : index === VALLEY ? sway(valley, still(time), pointer)
    : index === DOWN ? sway(downstream, still(time), pointer)
    : index === IDLE ? idlePose(still(turned(time))) : sway(stations[index], still(time), pointer);

  // inside: the lens is in the chamber of the Heart. sky: how near the moon has come (1 at Moonward).
  const state = { index: IDLE, travel: null, started: false, progress: -1, arrived: 0, inside: false, sky: 0, aimed: false, bearing: null };
  let lens = null;  // the frame's eye and axes, for the debug API
  let hush = 0;     // how far the daylight stands back for the Phantom's mark (0 to .45; draw())
  let charted = 0;  // how far out the chart of the notes is (0 to 1; draw())
  const phantomIndex = items.findIndex(item => item.dataset.model === 'phantom');
  let pointer = [0, 0], pointerTarget = [0, 0], pointerPower = 0, form = 0, current = null, clock = 0, ahead = 1, focus = null, clearing = 0, fadeIn = params.has('debug') ? 1 : 0, debugPose = null, debugPalette = null, debugHide = null;
  // The chapters off the trail are called before they are entered (see step()); these ease in and out with the call.
  const calls = { [BELOW]: 0, [ABOVE]: 0 };
  let nudge = null, nudgeTimer = 0;
  // The free camera while it is on, and the sky menu (both below); a stop to go on to once the lens is back outdoors.
  let free = null, sky = null, onward = null;

  const heading = () => state.travel ? state.travel.to : state.index;
  function go(index) {
    if (index !== VALLEY && index !== DOWN) index = clamp(index, lowest, highest);
    // The passage through the rock, in or out of the Heart, is not interrupted; nor is the flight to the moon or back.
    if (!Number.isFinite(index)) return;
    if (state.travel?.through || state.travel?.space) {
      // On a desktop a click then would look like one that is not taken: it is kept for the landing, and marked now.
      if (host) { waiting = null; onward = index === state.travel.to ? null : index; markRoute(index); }
      return;
    }
    // Between the Heart and the moon the way leads through the open air: out to the opening view first, then on.
    onward = null;
    if ((index === ABOVE && state.inside) || (index === BELOW && state.index === ABOVE)) { onward = index; index = IDLE; }
    const leaving = Boolean(free);
    if (leaving) leaveFree();
    if (index !== VALLEY) closeSky();
    sky?.dismissCue();
    const target = heading();
    if (index === target && !leaving) return;
    hideNudge();
    const from = current || poseAt(state.index, clock);
    const through = index === BELOW ? 'in' : state.inside ? 'out' : null;
    const space = index === ABOVE ? 'out' : state.index === ABOVE && !state.travel ? 'back' : null;
    // The moon is a long flight; the Heart is a dive, a moment of rock, and an arrival.
    let duration = reduced.matches ? (through || space ? 1.1 : .7) : through ? 4.4 : space ? 0 : travelTime(from, poseAt(index, clock + 2));
    // The flight to the moon is planned as it sets off: where the moon is to be (aimFrom), and the path there or back.
    let track = null;
    if (space === 'out') { const aim = aimFrom(from); renderer.beyond.aim(aim.direction); state.aimed = aim.aimed; state.bearing = aim.direction; }
    if (space && !reduced.matches) {
      // Coming home it is planned to the view as it will be on arrival, which the flight's own length decides.
      const plan = seconds => planFlight(groundView(space === 'out' ? from : poseAt(index, clock + seconds)), renderer.beyond.away, terrain, space === 'back');
      track = plan(8);
      if (space === 'back') track = plan(track.duration);
      duration = track.duration;
    }
    state.travel = { from, to: index, fromProgress: state.progress, fromSky: state.sky, start: clock, duration, progress: 0, cut: reduced.matches, through, space, track };
    state.started = true;
    showCard(null);
    root.classList.toggle('mountain-climbing', stop(index) !== null);
    // On the way between the Heart and the moon a host's line shows where it leads, not the open air between.
    markRoute(host && onward !== null ? onward : index);
    tellSound();
  }
  // Where the moon is to be for the flight out. The one in the sky, if it is up and anywhere the lens can turn to as
  // it lifts off (within 100° of the way from the lens over the summit): the moon in view is the moon it goes to,
  // wherever it stands, and it never moves. Otherwise (behind the lens, or under the horizon by day) the flight has
  // its own, high ahead and out of the frame until the lens tips up to it; the one in the sky, out of sight behind,
  // fades.
  function aimFrom(pose) {
    const eye = pose.eye || eyeOf(pose);
    let ahead = [summit.x - eye[0], 0, summit.z - eye[2]];
    if (Math.hypot(ahead[0], ahead[2]) < 1) { const target = pose.target; ahead = [target[0] - eye[0], 0, target[2] - eye[2]]; }
    ahead = normalize(ahead);
    const sky = skyPalette(weather.now(), 1), m = sky.moonDir, flat = normalize([m[0], 0, m[2]]);
    if (sky.moon > .3 && m[1] > .02 && dot(flat, ahead) > Math.cos(100 * Math.PI / 180)) {
      // Nearly overhead it is flown to a little lower on the same bearing (the lens is looking ahead then, not up).
      const high = 70 * Math.PI / 180;
      return { direction: m[1] > Math.sin(high) ? [flat[0] * Math.cos(high), Math.sin(high), flat[2] * Math.cos(high)] : m, aimed: true };
    }
    // High ahead, over the top of the frame as the lens sets off, so it is there in the sky when the lens tips up;
    // and not where the sun is, by day: on the first bearing round from straight ahead that is well clear of it.
    const rise = 60 * Math.PI / 180;
    for (const turn of [0, 60, -60, 120, -120]) {
      const a = Math.atan2(ahead[2], ahead[0]) + turn * Math.PI / 180, direction = [Math.cos(a) * Math.cos(rise), Math.sin(rise), Math.sin(a) * Math.cos(rise)];
      if (turn === -120 || sky.sunDisc < .05 || dot(direction, sky.sun) < Math.cos(50 * Math.PI / 180)) return { direction, aimed: false };
    }
  }
  // One stop per gesture. The trail's own stops follow each other at once; a chapter off the trail asks for the step
  // twice: the first only calls it (a line of text, a sound, its marker, a glow where it is), the second goes.
  function step(direction) {
    const at = heading(), next = at + direction;
    // A host's line of stops takes in the Valley too, and has no words to call a chapter with: every step goes.
    if (host && at !== VALLEY) {
      const line = [DOWN, BELOW, IDLE, ...items.keys(), ABOVE].filter(Number.isFinite), to = line[line.indexOf(onward ?? at) + direction];
      if (to !== undefined) go(to);
      return;
    }
    // From the valley, under the sky menu, a step up the page leaves for the opening view.
    if (at === VALLEY) { if (direction > 0) go(IDLE); return; }
    // Down the river, a step on climbs back to the trailhead, a step back to the opening view.
    if (at === DOWN) { go(direction > 0 ? 0 : IDLE); return; }
    if (!(next >= lowest && next <= highest)) return;
    if (next === ABOVE || next === BELOW) {
      if (state.travel) return;
      if (!(nudge && nudge.to === next && performance.now() < nudge.until)) { call(next); return; }
    }
    go(next);
  }
  function call(index) {
    nudge = { to: index, until: performance.now() + 4500 };
    const entry = stop(index);
    if (ui.nudge) {
      ui.nudge.textContent = 'Off the trail ' + (index === ABOVE ? '↑' : '↓') + ' ' + entry.title + ' — once more to go';
      ui.nudge.hidden = false;
      ui.nudge.classList.remove('is-shown');
      requestAnimationFrame(() => ui.nudge.classList.add('is-shown'));
    }
    entry.item.classList.add('is-called');
    clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(hideNudge, 4500);
  }
  function hideNudge() {
    clearTimeout(nudgeTimer);
    if (!nudge) return;
    stop(nudge.to)?.item.classList.remove('is-called');
    nudge = null;
    if (ui.nudge) { ui.nudge.classList.remove('is-shown'); ui.nudge.hidden = true; }
  }

  // The sky menu (sky-menu.js). Opened on the trail it takes the lens down through the clouds to the valley, across the
  // river from the waterfall, where the hour and the weather show in full; Done climbs back to where it was (out of the
  // Heart and back into it, if that is where it was opened). Opened from the free camera, the lens stays where it is.
  let skyReturn = IDLE;
  // Asked for in a flight that is not interrupted, a host has it when the lens lands (arrive()).
  let waiting = null;
  function later(act) {
    if (!host || !(state.travel?.through || state.travel?.space)) return false;
    waiting = act;
    onward = null;
    return true;
  }
  function openSky() {
    if (sky.open || later(openSky) || state.travel?.through || state.travel?.space) return;
    skyReturn = heading();
    if (free) freeView.hide();
    sky.show();
    root.classList.add('mountain-sky-open');
    if (!free) go(VALLEY);
  }
  function closeSky() {
    if (!sky?.open) return;
    sky.hide();
    root.classList.remove('mountain-sky-open');
    if (free) freeView.show();
  }
  function doneSky() {
    const back = free ? null : skyReturn;
    closeSky();
    if (back !== null && heading() === VALLEY) go(back === VALLEY ? IDLE : back);
  }

  // The free camera: drag the scene or the globe to orbit, wheel or pinch to zoom (arrows and +/− too). It starts from
  // wherever the lens is, turns towards the mountain's axis, and lets the climb's palette go to the opening one.
  const freeView = panel(ui.freecam);
  const globeCanvas = document.querySelector('#freecam-globe');
  const globe = createGlobe(globeCanvas, camps);
  const readouts = Object.fromEntries(['bearing', 'elevation', 'range'].map(name => [name, document.querySelector('#freecam-' + name)]));
  document.querySelector('#freecam-hint').textContent = touch ? 'Drag to orbit · pinch to zoom' : 'Drag to orbit · scroll to zoom';
  function enterFree() {
    // Not from inside the mountain or on the way through its rock: the lens has to be out under the sky first.
    if (free || later(enterFree) || state.inside || state.sky > 0 || state.travel?.through) return;
    closeSky();
    hideNudge();
    const from = current || poseAt(state.index, clock);
    const orbit = orbitOf(clampToGround(eyeOf(from), terrain));
    free = {
      ...orbit, spin: [0, 0], start: clock,
      goal: { az: orbit.az, el: clamp(orbit.el, ORBIT.low, ORBIT.high), dist: clamp(orbit.dist, ORBIT.near, ORBIT.far) },
      from: { target: from.target, progress: state.progress }
    };
    state.travel = null;
    state.index = IDLE;
    state.started = true;
    showCard(null);
    markRoute(IDLE);
    history.replaceState(null, '', location.pathname + location.search);
    root.classList.remove('mountain-climbing');
    root.classList.add('mountain-free');
    sky.dismissCue();
    freeView.show();
    tellSound();
  }
  function leaveFree() {
    if (!free) return;
    free = null;
    root.classList.remove('mountain-free');
    freeView.hide();
  }
  function turn(dx, dy, span) {
    free.goal.az += dx / span * Math.PI;
    free.goal.el = clamp(free.goal.el + dy / span * Math.PI * .5, ORBIT.low, ORBIT.high);
  }
  const zoom = factor => { free.goal.dist = clamp(free.goal.dist * factor, ORBIT.near, ORBIT.far); };
  // The lens eases after its goal; a fling keeps turning it for a moment.
  function orbitStep(dt) {
    const goal = free.goal;
    if (!grips.size && (free.spin[0] || free.spin[1])) {
      goal.az += free.spin[0] * dt;
      goal.el = clamp(goal.el + free.spin[1] * dt, ORBIT.low, ORBIT.high);
      free.spin = free.spin.map(v => Math.abs(v) < .01 ? 0 : v * Math.exp(-dt * 3));
    }
    const k = 1 - Math.exp(-dt * 10);
    for (const name of ['az', 'el', 'dist']) free[name] += (goal[name] - free[name]) * k;
  }
  // One finger (or the mouse) turns, two pinch. The scene and the globe both take a drag; a full drag across the
  // scene's height turns half way round, across the globe likewise.
  const grips = new Map();
  let fling = [0, 0], flingTime = 0, pinch = 0;
  function grip(element, span) {
    element.addEventListener('pointerdown', event => {
      if (!free || event.button > 0) return;
      element.setPointerCapture(event.pointerId);
      grips.set(event.pointerId, [event.clientX, event.clientY]);
      free.spin = [0, 0];
      fling = [0, 0];
      flingTime = performance.now();
      pinch = 0;
      root.classList.add('mountain-grabbing');
    });
    element.addEventListener('pointermove', event => {
      if (!free || !grips.has(event.pointerId)) return;
      const [x, y] = grips.get(event.pointerId);
      grips.set(event.pointerId, [event.clientX, event.clientY]);
      if (grips.size > 1) {
        const [a, b] = [...grips.values()], distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) zoom(pinch / distance);
        pinch = distance;
        return;
      }
      const dx = event.clientX - x, dy = event.clientY - y, now = performance.now(), dt = Math.max(8, now - flingTime) / 1000, s = span();
      turn(dx, dy, s);
      fling = [lerp(fling[0], dx / s * Math.PI / dt, .5), lerp(fling[1], dy / s * Math.PI * .5 / dt, .5)];
      flingTime = now;
    });
    const release = event => {
      if (!grips.delete(event.pointerId)) return;
      pinch = 0;
      if (grips.size) return;
      root.classList.remove('mountain-grabbing');
      // Capped, so a flick on the small globe does not send the view half way round.
      if (free && !reduced.matches && performance.now() - flingTime < 80) free.spin = [clamp(fling[0], -2, 2), clamp(fling[1], -.8, .8)];
    };
    element.addEventListener('pointerup', release);
    element.addEventListener('pointercancel', release);
  }
  grip(canvas, () => canvas.clientHeight);
  grip(globeCanvas, () => globeCanvas.clientWidth);
  let shownReadouts = '';
  function readOrbit() {
    const degrees = radians => radians * 180 / Math.PI;
    const elevation = Math.round(degrees(free.el));
    const values = {
      bearing: (Math.round(degrees(free.az)) % 360 + 360) % 360 + '°',
      elevation: (elevation < 0 ? '−' : '+') + Math.abs(elevation) + '°',
      range: (free.dist * .34).toFixed(1) + ' km'
    };
    const text = Object.values(values).join();
    if (text === shownReadouts) return;
    shownReadouts = text;
    for (const [name, value] of Object.entries(values)) readouts[name].textContent = value;
  }
  document.querySelector('#freecam-sky').addEventListener('click', openSky);
  document.querySelector('#freecam-exit').addEventListener('click', () => go(IDLE));
  sky = createSkyMenu({ weather, reduced, onToggle: () => sky.open ? doneSky() : openSky(), onFree: enterFree, onDone: doneSky });

  function arrive(index) {
    const entry = stop(index);
    state.index = index;
    state.travel = null;
    state.arrived = clock;
    state.inside = index === BELOW;
    state.sky = index === ABOVE ? 1 : 0;
    // The pose the next way sets off from is the stop's own: the flight home ends as an eye and a target, and a dive
    // into the Heart straight on from it (Moonward to the Heart) needs the opening view's own form.
    current = poseAt(index, clock);
    showCard(index);
    if (!host) history.replaceState(null, '', entry ? '#' + entry.id : location.pathname + location.search);
    if (entry) prefetch(entry.href);
    tellSound();
    if (waiting) { const act = waiting; waiting = null; act(); }
    else if (onward !== null) { const next = onward; onward = null; go(next); }
  }

  // A camp reached is a camp likely entered: fetch its page ahead, so the black after the transition is brief.
  const prefetched = new Set();
  function prefetch(href) {
    if (host || !href || prefetched.has(href)) return;
    const url = new URL(href, location.href);
    if (url.origin !== location.origin) return;
    prefetched.add(href);
    document.head.append(Object.assign(document.createElement('link'), { rel: 'prefetch', href: url.pathname }));
  }

  // Leaving for a camp's page: the transition covers the window, then navigates.
  const modified = event => event && (event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
  function enter(index, href, event) {
    if (host) return;
    const origin = event && event.clientX ? [event.clientX / innerWidth, event.clientY / innerHeight] : [.5, .5];
    const effect = VEILS[stop(index)?.model] || 'tent';
    // The Valley keeps the mountain's hour: one set by hand in the sky menu goes down the river with the visitor.
    if (index === DOWN) {
      const sky = weather.now(), url = new URL(href, location.href);
      if (sky.manual && Number.isFinite(sky.hour)) url.searchParams.set('hour', sky.hour.toFixed(2));
      href = url.origin === location.origin ? url.pathname + url.search + url.hash : url.href;
    }
    if (window.g3veil) window.g3veil.leave({ effect, href, origin });
    else location.href = href;
  }
  ui['card-link']?.addEventListener('click', event => {
    const entry = stop(state.index);
    if (modified(event) || !entry?.href || state.travel) return;
    event.preventDefault();
    enter(state.index, entry.href, event);
  });
  // The Photography card's prints, and the ways straight in that other cards list, open their pages through the lens.
  // (The route board's own links fly to a stop instead, and have already said so.)
  ui['card-extra']?.addEventListener('click', event => {
    const link = event.target.closest?.('a[href]');
    if (!link || event.defaultPrevented || modified(event) || !isCamp(state.index)) return;
    event.preventDefault();
    enter(state.index, link.getAttribute('href'), event);
  });

  // The card's line about other climbers resting at this camp now (company.js); none when there are none.
  let climbersJoined = false;
  function tellCompany() {
    const line = ui['card-company'];
    if (!line) return;
    const others = restingAt === null ? 0 : company.heard[restingAt], warm = restingAt === null || others ? 0 : warmAt(restingAt);
    line.hidden = !others && !warm;
    line.classList.toggle('is-ember', !others && warm > 0);
    if (others) line.lastChild.textContent = others === 1 ? 'One other climber is resting here' : others + ' other climbers are resting here';
    else if (warm) line.lastChild.textContent = warm > 5 / 6 ? 'Someone was resting here a few minutes ago' : 'Someone rested here within the hour';
  }
  let carded = null;
  function showCard(index) {
    if (!ui.card) return;
    ui.intro && ui.intro.classList.toggle('is-hidden', index !== IDLE && state.started);
    const entry = index === null ? null : stop(index);
    carded = entry;
    if (!entry) { ui.card.classList.remove('is-visible'); return; }
    // Out at the moon the height is the moon's distance.
    ui['card-kicker'].textContent = entry.kicker + ' · ' + (index === ABOVE ? MOON_KM.toLocaleString('en-US') + ' km' : index === DOWN ? downKm : meters(isCamp(index) ? camps[index].y : HEART.at[1]).toLocaleString('en-US') + ' m');
    ui['card-title'].textContent = entry.title;
    ui['card-text'].textContent = worded(entry.text);
    // Camps can carry more than a line of text: the Photography prints, the latest note in the summit register.
    const extra = entry.item.querySelector('.camp-extra');
    ui['card-extra'].replaceChildren(...(extra ? [extra.cloneNode(true)] : []));
    if (entry.model === 'summit' && latestNote) {
      const quote = document.createElement('blockquote'), body = document.createElement('p'), by = document.createElement('cite');
      quote.className = 'camp-extra camp-note';
      body.textContent = latestNote.message;
      by.textContent = latestNote.name + (latestNote.owner ? ' · site owner' : '');
      quote.append(body, by);
      ui['card-extra'].append(quote);
    }
    // A route board (the trailhead's) lists every other stop with its height; a click flies there.
    if (entry.board) ui['card-extra'].append(routeBoard(index));
    // Out at the moon the chart's stars are the doors, one to each field; the way in to the notes as a whole is
    // their camp's (so the two do not offer the same thing twice). Without a chart the chapter keeps its own link.
    ui['card-link'].hidden = !entry.href || (index === ABOVE && Boolean(starmap));
    ui['card-pending'].hidden = Boolean(entry.href) || entry.board;
    ui['card-pending'].textContent = entry.pending || 'Trail under construction';
    if (entry.href) ui['card-link'].href = entry.href;
    ui.card.hidden = false;
    // (Unless the lens has left again before the frame comes: a card shown then would ride along over the journey.)
    requestAnimationFrame(() => { if (carded === entry) ui.card.classList.add('is-visible'); });
  }

  function routeBoard(from) {
    const list = document.createElement('ol');
    list.className = 'camp-extra camp-links camp-board';
    for (const [i, entry] of [...stops.filter(([i]) => isCamp(i) && i !== from), ...[BELOW, ABOVE, DOWN].filter(i => chapters.has(i)).map(i => [i, chapters.get(i)])]) {
      const row = document.createElement('li'), link = document.createElement('a'), mark = document.createElement('span'), title = document.createElement('span'), height = document.createElement('span');
      link.href = '#' + entry.id;
      mark.className = 'board-mark'; mark.textContent = entry.mark;
      title.className = 'link-title'; title.textContent = entry.title;
      height.className = 'link-text';
      height.textContent = i === ABOVE ? MOON_KM.toLocaleString('en-US') + ' km' : i === DOWN ? downKm : meters(isCamp(i) ? camps[i].y : HEART.at[1]).toLocaleString('en-US') + ' m';
      link.append(mark, title, height);
      link.addEventListener('click', event => { if (modified(event)) return; event.preventDefault(); go(i); });
      row.append(link);
      list.append(row);
    }
    return list;
  }

  function markRoute(index) {
    for (const [i, entry] of stops) {
      if (i === index) entry.link.setAttribute('aria-current', 'step');
      else entry.link.removeAttribute('aria-current');
      entry.item.classList.toggle('is-passed', isCamp(i) && i < index);
    }
    root.classList.toggle('mountain-off-trail', chapters.has(index));
    host?.mark(index === IDLE);
  }

  // Input: one camp per wheel gesture; a pause of 180 ms starts a new gesture. With the free camera the wheel zooms;
  // over the sky menu it does nothing.
  let wheelTotal = 0, wheelLast = 0, wheelLocked = false;
  addEventListener('wheel', event => {
    if (event.ctrlKey) return;
    event.preventDefault();
    const amount = event.deltaY * (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 800 : 1);
    if (free) { zoom(Math.exp(clamp(amount, -200, 200) * .0015)); return; }
    if (event.target.closest?.('.mountain-almanac, .sound-volume')) return;
    sky.dismissCue();
    const now = performance.now(), gap = now - wheelLast;
    wheelLast = now;
    if (gap > 180) { wheelTotal = 0; wheelLocked = false; }
    if (wheelLocked) return;
    wheelTotal += amount;
    if (Math.abs(wheelTotal) > 45) { step(Math.sign(wheelTotal)); wheelLocked = true; }
  }, { passive: false });

  // On the trail a swipe climbs or descends, a tap on a camp (or the door, or the moon) goes there and a tap elsewhere
  // climbs on, except under the sky menu, which a stray tap should not close. The free camera has its own drag (above).
  let press = null;
  canvas.addEventListener('pointerdown', event => { sky.dismissCue(); press = free ? null : { x: event.clientX, y: event.clientY, time: performance.now() }; });
  canvas.addEventListener('pointerup', event => {
    if (!press || free) return;
    const dx = event.clientX - press.x, dy = event.clientY - press.y;
    press = null;
    if (host) { dragged = Math.hypot(dx, dy) > 12; return; }
    if (Math.abs(dy) > 40 && Math.abs(dy) > Math.abs(dx)) { step(dy < 0 ? 1 : -1); return; }
    if (Math.hypot(dx, dy) > 12) return;
    // In the chamber a touch on the pool is a drop of water.
    if (state.inside) { if (!state.travel) touchPool(event.clientX, event.clientY); return; }
    if (sky.open) return;
    const hit = pick(event.clientX, event.clientY);
    if (hit !== null) go(hit);
    else if (heading() < items.length - 1) step(1);
  });
  // On a desktop most clicks are not meant for the mountain: only a lantern, the door or the moon answers, and the one
  // the lens rests at sends it back out to the opening view. It goes by the click alone, as the press before it may
  // never have reached the page.
  let dragged = false;
  if (host) canvas.addEventListener('click', event => {
    const drag = dragged;
    dragged = false;
    if (drag || free) return;
    if (state.inside) { if (!state.travel) touchPool(event.clientX, event.clientY); return; }
    if (sky.open) return;
    const hit = pick(event.clientX, event.clientY);
    if (hit !== null) go(hit === heading() ? IDLE : hit);
  });
  let pointerSeen = -Infinity;
  canvas.addEventListener('pointermove', event => {
    pointerTarget = [event.clientX / canvas.clientWidth * 2 - 1, event.clientY / canvas.clientHeight * 2 - 1];
    pointerSeen = performance.now();
  });
  addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    // The sky menu's dial and lists keep their own keys (it closes on Escape itself).
    if (event.target.closest?.('.mountain-almanac, .sound-volume')) return;
    sky.dismissCue();
    const onLink = event.target instanceof HTMLAnchorElement || event.target instanceof HTMLButtonElement;
    if ((event.key === 'm' || event.key === 'M') && !onLink) { setSound(!sound.enabled); return; }
    if (free) {
      const turns = { ArrowLeft: [.2, 0], ArrowRight: [-.2, 0], ArrowUp: [0, .1], ArrowDown: [0, -.1] };
      if (event.key in turns) {
        event.preventDefault();
        free.goal.az += turns[event.key][0];
        free.goal.el = clamp(free.goal.el + turns[event.key][1], ORBIT.low, ORBIT.high);
      } else if (event.key === '+' || event.key === '=') zoom(.85);
      else if (event.key === '-' || event.key === '_') zoom(1 / .85);
      else if (event.key === 'Escape' || event.key === 'Home') go(IDLE);
      return;
    }
    if (event.key === 'Escape' && sky.open) { doneSky(); return; }
    const keys = { ArrowDown: 1, ArrowRight: 1, PageDown: 1, ArrowUp: -1, ArrowLeft: -1, PageUp: -1 };
    if (event.key in keys) { event.preventDefault(); step(keys[event.key]); }
    else if (event.key === ' ' && !onLink) { event.preventDefault(); step(event.shiftKey ? -1 : 1); }
    else if (event.key === 'Home') { event.preventDefault(); go(IDLE); }
    else if (event.key === 'End') { event.preventDefault(); go(items.length - 1); }
    else if (event.key === 'Escape') go(IDLE);
    else if (event.key === 'Enter' && !onLink && !state.travel && stop(state.index)?.href) enter(state.index, stop(state.index).href);
  });
  ui.begin?.addEventListener('click', () => go(0));
  if (ui.begin?.firstChild?.nodeType === 3) ui.begin.firstChild.textContent = worded(ui.begin.firstChild.textContent);
  // A typed or pasted #camp link climbs (or descends) to that camp.
  addEventListener('hashchange', () => { const index = indexOfHash(); if (index !== null) go(index); });
  for (const [i, entry] of stops) entry.link.addEventListener('click', event => {
    if (i === state.index && !state.travel && entry.href && modified(event)) return;
    event.preventDefault();
    if (host) { go(i === heading() ? IDLE : i); return; }
    if (i === state.index && !state.travel && entry.href) enter(i, entry.href, event); else go(i);
  });

  // Sound: the switch, the piano with the air or the air alone, and the volume.
  function setSound(on) {
    sound.setEnabled(on);
    showSound();
    if (on) tellSound();
  }
  function showSound() {
    if (!ui.sound) return;
    ui['sound-toggle'].setAttribute('aria-pressed', String(sound.enabled));
    ui['sound-toggle'].querySelector('.sound-label').textContent = sound.enabled ? 'Sound on' : 'Sound off';
    ui['sound-themes'].hidden = !sound.enabled;
    if (ui['sound-volume']) {
      ui['sound-volume'].hidden = !sound.enabled;
      const slider = ui['sound-volume'].querySelector('input');
      slider.value = String(sound.volume);
      slider.style.setProperty('--level', Math.round(sound.volume * 100) + '%');
    }
    root.classList.toggle('mountain-sound-on', sound.enabled);
    for (const button of ui['sound-themes'].querySelectorAll('[data-theme]')) button.setAttribute('aria-checked', String(button.dataset.theme === sound.theme));
  }
  if (ui.sound && sound.supported) {
    ui.sound.hidden = false;
    ui['sound-toggle'].addEventListener('click', () => setSound(!sound.enabled));
    ui['sound-themes'].addEventListener('click', event => {
      const button = event.target.closest?.('[data-theme]');
      if (!button) return;
      sound.setTheme(button.dataset.theme);
      showSound();
    });
    ui['sound-volume']?.querySelector('input').addEventListener('input', event => {
      sound.setVolume(+event.target.value);
      event.target.style.setProperty('--level', Math.round(sound.volume * 100) + '%');
    });
    showSound();
  }
  // What the music and the air should be doing, whenever the stop changes.
  function tellSound() {
    const index = heading(), entry = stop(index);
    sound.scene({ stop: name(index), camp: isCamp(index) ? index : -1, camps: items.length, travelling: Boolean(state.travel) });
  }

  // Position along the trail for a progress value measured in camps.
  function trailAt(s) {
    let low = 0, high = trail.length - 1;
    if (s <= trail[0][3]) return trail[0].slice(0, 3).map((v, i) => i === 1 ? v + .06 : v);
    if (s >= trail[high][3]) return trail[high].slice(0, 3).map((v, i) => i === 1 ? v + .06 : v);
    while (high - low > 1) { const mid = (low + high) >> 1; if (trail[mid][3] < s) low = mid; else high = mid; }
    const t = (s - trail[low][3]) / (trail[high][3] - trail[low][3] || 1);
    return [0, 1, 2].map(i => lerp(trail[low][i], trail[high][i], t) + (i === 1 ? .06 : 0));
  }

  // What a click on the mountain lands on: a camp's lantern, the door of the Heart, or the moon.
  let projected = [];
  function pick(x, y) {
    let best = null, distance = Infinity;
    for (const p of projected) { const d = Math.hypot(p.x - x, p.y - y) - p.reach; if (p.seen && d < 0 && d < distance) { distance = d; best = p.index; } }
    return best;
  }
  // A touch in the chamber: where the line of sight meets the pool, a drop falls.
  let viewProjInverse = null, lastTouch = -Infinity;
  function touchPool(x, y) {
    if (!viewProjInverse || clock - lastTouch < .35) return;
    const clip = [x / canvas.clientWidth * 2 - 1, 1 - y / canvas.clientHeight * 2];
    const near = transform(viewProjInverse, [clip[0], clip[1], -1]), far = transform(viewProjInverse, [clip[0], clip[1], 1]);
    const t = (HEART.water - near[1]) / (far[1] - near[1]);
    if (!(t > 0 && t < 1)) return;
    const at = mix3(near, far, t);
    if (Math.hypot(at[0] - HEART.at[0], at[2] - HEART.at[2]) > 3.6) return;
    lastTouch = clock;
    drop(at[0], at[2], 1, true);
  }
  // A drop the visitor made is heard; the pool's own, falling now and then, only seen.
  function drop(x, z, strength, heard = false) {
    renderer.beyond.drip(x, z, clock - epoch, strength);
    if (heard) sound.play('drip', { pan: panOf([x, HEART.water, z]), strength });
  }

  // Rendering
  let scaleFactor = 1, frameTimes = [], last = performance.now(), cueArmed = false, hold = 0, heldMetres = 0;
  let patience = 1, onTime = 0;
  // The graphics driver can take the drawing away (an update, a reset). A page on the web is opened again; a wallpaper
  // is up for weeks and may not reload: there the renderer is built anew once the driver is back, where the lens stood.
  let lost = false;
  if (host) {
    canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); lost = true; });
    canvas.addEventListener('webglcontextrestored', () => {
      renderer = build();
      if (state.bearing) renderer.beyond.aim(state.bearing);
      if (sparkShape) renderer.setSparkShape(sparkShape);
      lost = false;
      resize();
    });
  }
  // A canvas given another size is empty until it is drawn again, so the size is changed only as a frame begins: done
  // after one, the screen would go black until the next.
  let stale = false;
  const resize = () => { stale = true; };
  function fit() {
    stale = false;
    // A host can hold the frame to a number of lines (its shorter side), whatever the screen's own.
    const finest = host?.lines ? host.lines / Math.max(1, Math.min(canvas.clientWidth, canvas.clientHeight)) : Infinity;
    const dpr = Math.min(host ? 1 : devicePixelRatio || 1, quality.dpr, finest) * scaleFactor;
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr)), height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    renderer.resize(width, height);
    const next = innerWidth >= innerHeight * .9 ? 'side' : 'stack';
    if (next !== layout) { layout = next; frameStations(); }
  }
  new ResizeObserver(resize).observe(canvas);
  fit();

  // Things that happen on their own time: drops from the chamber's roof, shooting stars past the summit.
  const chance = random(97);
  let nextDrop = 3, meteor = null, nextMeteor = 4, cameraRight = [1, 0, 0], cameraEye = [0, 0, 0], lastHeard = -1;
  // The shaders have their time in 32 bits: after a day or two of it rain and water would go in visible steps. Under a
  // host the picture may stay up for weeks, so its time starts again from zero whenever nobody can see the jump: in the
  // dark of the way through the rock, or coming back from a pause; and where neither happens for a day, in a short dip
  // of its own.
  const HOUR = 3600;
  let epoch = 0, dip = 0;
  const renew = after => { if (clock - epoch > after) epoch = clock; };
  function ageing(delta, travel, fade) {
    dip = clamp(dip + (host && !travel && clock - epoch > 24 * HOUR ? delta : -delta) / 1.2, 0, 1);
    if (host && (dip === 1 || travel?.through && fade < .02)) renew(3 * HOUR);
    return fade * (1 - easeInOut(dip));
  }
  const panOf = at => clamp(dot(normalize(sub(at, cameraEye)), cameraRight) * 1.2, -1, 1);

  function draw(now) {
    const delta = Math.min(.1, (now - last) / 1000);
    last = now;
    if (stale) fit();
    // Until the loading line has reached the summit the frame stays black and the opening orbit waits at its start,
    // so the mountain then appears exactly under the outline that was traced for that view.
    if (loading.revealed || state.index !== IDLE || state.travel) {
      clock += delta;
      lag += delta * (1 - orbitSpeed * (host ? host.pace : 1));
      orbitSpeed = Math.min(1, orbitSpeed + delta / 2.5);
    }
    if (loading.revealed) fadeIn = Math.min(1, fadeIn + delta / 1.6);
    pointer = pointer.map((v, i) => lerp(v, pointerTarget[i], Math.min(1, delta * 2)));

    let pose, palette, fade = easeInOut(fadeIn), inside = state.inside;
    const travel = state.travel;
    if (free) {
      orbitStep(delta);
      const e = easeInOut(clamp((clock - free.start) / 1.4, 0, 1));
      pose = orbitPose(free);
      pose.target = mix3(free.from.target, pose.target, e);
      state.progress = lerp(free.from.progress, -1, e);
    } else if (travel) {
      const t = travel.progress = Math.min(1, (clock - travel.start) / travel.duration);
      const e = easeInOut(t);
      state.progress = lerp(travel.fromProgress, progressOf(travel.to), e);
      // On the flight the sky turns to the sky out there once the lens has tipped up and the ground is out of the
      // frame, and back, flying home (the same flight the other way), before the ground comes into it again.
      travel.flown = travel.track ? travel.track.flown(t) : travel.space === 'out' ? t : 1 - t;
      state.sky = travel.track ? smoothstep(SPACE[0], SPACE[1], travel.flown) : lerp(travel.fromSky, travel.to === ABOVE ? 1 : 0, e);
      if (travel.through) inside = (travel.through === 'in') === (t >= .5);
      if (travel.cut) {
        pose = t < .5 ? travel.from : poseAt(travel.to, clock);
        fade *= Math.abs(1 - t * 2);
      } else if (travel.through === 'in') {
        // The dive to the door, black as the lens crosses the threshold, then the chamber opens.
        pose = t < .5 ? diveIn(travel.from, door, t / .5) : enterHeart(poseAt(BELOW, clock), HEART.at, (t - .5) / .5);
        fade *= t < .5 ? 1 - smoothstep(.36, .5, t) : smoothstep(.5, .7, t);
      } else if (travel.through === 'out') {
        pose = t < .5 ? enterHeart(poseAt(BELOW, clock), HEART.at, 1 - t / .5) : diveOut(door, poseAt(travel.to, travel.start + travel.duration), (t - .5) / .5);
        fade *= t < .5 ? 1 - smoothstep(.3, .5, t) : smoothstep(.5, .66, t);
      } else if (travel.space) {
        // Up, out and round the moon; or back the same way (camera.js, planFlight).
        pose = travel.track(t, poseAt(ABOVE, clock));
      } else pose = interpolate(travel.from, poseAt(travel.to, travel.start + travel.duration), t);
      if (t >= 1) arrive(travel.to);
    } else {
      pose = poseAt(state.index, clock);
      state.progress = progressOf(state.index);
    }
    fade = ageing(delta, travel, fade);
    // The light: the Heart is lit by itself (its grade changes while the frame is black); everything else by the hour,
    // the same above the clouds as below, with the air thinning towards the summit and gone on the way to the moon.
    const heaven = weather.now();
    // The chart of the notes (starmap.js) belongs to the sky out at the moon: it comes out as the lens swings round to
    // rest there, turning into view with the sky, and goes as the lens leaves.
    charted = !starmap || free || debugPose ? 0 : travel?.space ? smoothstep(.72, .98, travel.flown) : state.index === ABOVE && !travel ? 1 : 0;
    if (inside) palette = PALETTES.core;
    else {
      palette = skyPalette(heaven, Math.max(thinAt(state.progress), state.sky));
      // Out at the moon no hour of the mountain's applies: the stars are at their deepest and the grade is its own.
      // Where the chart of the notes is out (charted, below), the sky's own stars stand back for it: the fine field
      // and the galaxy's band most of all, so the chart's stars are the bright ones.
      const s = state.sky;
      Object.assign(palette, { deep: s * (1 - .8 * charted), exposure: lerp(palette.exposure, 1.12, s), saturation: lerp(palette.saturation, 1, s), tint: mix3(palette.tint, [.93, .95, 1], s), stars: lerp(palette.stars, 1, s) * (1 - .5 * charted) });
    }
    // By day the Phantom's points are light on lit snow: while they hold the mark the daylight stands back for them
    // (hush; the points are not dimmed with it), as it does on its own at night.
    hush = inside ? 0 : .45 * form * palette.sunDisc * (1 - state.sky);
    if (hush > 0) palette.exposure *= 1 - hush;
    if (debugPose) pose = debugPose;
    if (debugPalette) palette = debugPalette;
    current = pose;

    const eye = pose.eye || clampToGround(eyeOf(pose), terrain);
    const aspect = canvas.width / canvas.height;
    // On the flight to the moon and back the lens opens a little wider while it is at speed.
    const rush = travel?.track && !debugPose ? pose.rush || 0 : 0;
    const fov = ((inside ? FOV.inside : FOV)[aspect < 1 ? 'portrait' : 'landscape']) * (1 + .16 * rush) * Math.PI / 180;
    const projection = perspective(fov, aspect, renderer.near, renderer.far);
    const view = lookAt(eye, pose.target, pose.up);
    lens = { eye, forward: [-view[2], -view[6], -view[10]], up: [view[1], view[5], view[9]], fov };
    const viewProj = multiply(projection, view);
    viewProjInverse = invert(viewProj);
    cameraEye = eye;
    cameraRight = [view[0], view[4], view[8]];
    const at = heading();
    const settled = state.travel || !isCamp(state.index) ? 0 : smoothstep(0, .8, clock - state.arrived);
    const here = isCamp(state.index) ? camps[state.index] : camps[0];
    // The climber and the dots still ahead fade out once a camp is reached (or the valley, under the sky menu) and come
    // back when the climb resumes.
    const moving = state.travel ? (state.travel.to === VALLEY ? 0 : 1) : state.index === IDLE ? 1 : 0;
    ahead = lerp(ahead, moving, Math.min(1, delta * (moving ? 4 : 1.6)));
    // Clouds part along the line of sight to the camp being approached or visited (the summit from Moonward, the door
    // on the way to the Heart).
    const sight = isCamp(at) ? [camps[at].x, camps[at].y + .2, camps[at].z] : at === ABOVE ? [summit.x, summit.y + .2, summit.z] : at === BELOW ? scene.cave.glow
      : at === DOWN ? [VALLEY_PLACE.x, VALLEY_PLACE.level + .3, VALLEY_PLACE.z] : null;
    if (sight) focus = focus ? mix3(focus, sight, Math.min(1, delta * 2.5)) : sight;
    clearing = lerp(clearing, sight ? 1 : 0, Math.min(1, delta * 1.5));
    // The Phantom's points gather into the mark while its camp is visited, and shy away from a moving pointer.
    form = lerp(form, state.index === phantomIndex && !state.travel ? 1 : 0, Math.min(1, delta * (form < .5 ? .9 : 1.6)));
    pointerPower = lerp(pointerPower, performance.now() - pointerSeen < 1200 ? 1 : 0, Math.min(1, delta * 3));
    // A chapter that has been called glows where it is, until the call lapses or is answered.
    const called = nudge && now < nudge.until ? nudge.to : at;
    for (const side of [BELOW, ABOVE]) if (Number.isFinite(side)) calls[side] = lerp(calls[side], called === side && !inside ? 1 : 0, Math.min(1, delta * 2.2));

    if (inside && !state.travel && !reduced.matches && clock > nextDrop && renderer.beyond.drops?.length) {
      const drops = renderer.beyond.drops, k = Math.floor(chance() * drops.length / 3) * 3;
      drop(drops[k], drops[k + 1], .55 + chance() * .45);
      nextDrop = clock + 2.2 + chance() * 4.5;
    }
    // Shooting stars, now and then, in the deep sky of Moonward.
    if (meteor && clock > meteor.start + meteor.life) meteor = null;
    if (!meteor && state.sky > .85 && !reduced.matches && clock > nextMeteor) {
      // Somewhere in the upper half of the view, falling across it.
      const forward = normalize(sub(pose.target, eye)), up = [view[1], view[5], view[9]];
      const from = normalize([0, 1, 2].map(i => forward[i] + cameraRight[i] * (chance() - .5) * .9 + up[i] * (.1 + chance() * .28)));
      const fall = normalize([0, 1, 2].map(i => cameraRight[i] * (chance() < .5 ? -1 : 1) * (.5 + chance() * .5) - up[i] * (.25 + chance() * .5)));
      meteor = { start: clock, life: .7 + chance() * .5, from, fall, reach: .16 + chance() * .14 };
      nextMeteor = clock + 5 + chance() * 8;
    }
    let streak = null;
    if (meteor) {
      const t = (clock - meteor.start) / meteor.life, head = normalize([0, 1, 2].map(i => meteor.from[i] + meteor.fall[i] * meteor.reach * t));
      streak = { head, tail: normalize([0, 1, 2].map(i => head[i] - meteor.fall[i] * meteor.reach * .45 * Math.min(1, t * 3))), power: Math.sin(Math.PI * Math.min(1, t)) ** .6 };
    }

    const markers = {
      progress: state.progress, settled, pillar: [here.x, here.y, here.z, settled], climber: trailAt(state.progress), climberPower: smoothstep(-.4, 0, state.progress) * ahead * (1 - state.sky),
      ahead, focus: [...(focus || [0, 0, 0]), clearing], pennants, strata, form, spark: 1 / (1 - hush), pointer: [pointerTarget[0], -pointerTarget[1], reduced.matches ? 0 : pointerPower]
    };
    // The moon in the sky stays where the hour has it, unless the flight goes to one of its own (aimFrom: the one in
    // the sky is behind the lens, or under the horizon). Then that one goes where the lens cannot see it, behind it,
    // and the flight's own takes its place high ahead while it is still over the top of the frame; coming home the
    // two change back at the end, when the lens has lowered its eyes from the flight's own.
    // phase: how far the light on it has turned from the full moon seen from the mountain to the sun out there.
    const flight = travel?.track ? travel.flown : state.sky;
    const own = travel?.track && !state.aimed;
    const stay = !own ? 1 : 1 - smoothstep(.008, .075, flight);
    const beyond = { inside, charted, sky: state.sky, skyCall: calls[ABOVE] || 0, coreCall: calls[BELOW] || 0, meteor: streak, calm: reduced.matches, stay, phase: smoothstep(.4, .8, flight) };
    // A strike of lightning, and its thunder after it, by as long as the sound takes to come from there.
    const strike = storm.tick(clock, heaven);
    if (strike && !inside) {
      const far = Math.hypot(strike.at[0] - eye[0], strike.at[1] - eye[1], strike.at[2] - eye[2]);
      sound.play('thunder', { near: 1 - smoothstep(3, 38, far), pan: clamp(dot(normalize(sub(strike.at, eye)), cameraRight) * 1.3, -1, 1), delay: .15 + far * .085 });
    }
    const lightning = { strike: storm.strike, flash: inside ? 0 : storm.flash(clock, reduced.matches) };
    // Other climbers: the camp this visitor rests at (none while on the move, in the free view or off the trail), told
    // once the mountain is in; their lanterns ease towards the counts heard.
    if (!climbersJoined && loading.revealed && !params.has('clean') && !host) { climbersJoined = true; climbers.start(); }
    const resting = !state.travel && !free && isCamp(state.index) ? state.index : null;
    if (resting !== restingAt) { leaving(); restingAt = resting; climbers.at(resting); tellCompany(); }
    for (let i = 0; i < camps.length; i++) {
      company.amounts[i] = lerp(company.amounts[i], Math.min(COMPANY, company.heard[i]), Math.min(1, delta * .9));
      company.embers[i] = lerp(company.embers[i], warmAt(i), Math.min(1, delta * .9));
    }
    renderer.render({ eye, view, viewProj, invViewProj: viewProjInverse, fov, time: clock - epoch, palette, fade, markers, beyond, weather: heaven, storm: lightning, company, hide: debugHide, canvasWidth: canvas.width, canvasHeight: canvas.height });

    // The canvas may reach under the browser's bars, so screen positions are measured on its own box.
    const box = [canvas.clientWidth, canvas.clientHeight];
    const onScreen = (point, index, reach) => {
      const p = transform(viewProj, point);
      return { index, reach, x: (p[0] * .5 + .5) * box[0], y: (.5 - p[1] * .5) * box[1], seen: p[3] > 0 && Math.abs(p[0]) < 1.1 && Math.abs(p[1]) < 1.1 };
    };
    projected = inside ? [] : camps.map((camp, i) => onScreen([camp.x, camp.y + .25, camp.z], i, 34));
    if (!inside && BELOW === -2 && at !== BELOW) projected.push(onScreen(scene.cave.glow, BELOW, 30));
    if (!inside && DOWN === -4 && at !== DOWN) projected.push(onScreen([VALLEY_PLACE.x, VALLEY_PLACE.level + .1, VALLEY_PLACE.z], DOWN, 26));
    if (!inside && ABOVE === items.length && at !== ABOVE && palette.moon > .5) {
      const moon = renderer.beyond.moonState({ palette, eye, beyond });
      projected.push(onScreen(moon.center, ABOVE, Math.max(26, moon.size / (fov / 2) * box[1] / 2)));
    }
    if (starmap) {
      // Laid against the resting view out there (no drift, no pointer), and out only while the lens is at rest there.
      const shown = state.index === ABOVE && !state.travel && !free && !debugPose;
      if (charted > 0) starmap.place(spacePose(renderer.beyond.away, 0, [0, 0], layout), layout, FOV[aspect < 1 ? 'portrait' : 'landscape'] * Math.PI / 180, aspect);
      starmap.update(viewProj, eye, box, charted, shown);
    }
    if (ui.altitude && !loading.active) {
      // The meter reads the lens, except at rest at a stop, where it settles on the stop's own height (the card's), so
      // the summit register does not read lower than the summit while the lens frames it from below. On the way to the
      // moon the metres run out: the count goes on in kilometres to the moon's distance.
      const held = state.travel || free ? null : isCamp(state.index) ? meters(camps[state.index].y) : state.index === BELOW ? meters(HEART.at[1]) : null;
      if (held !== null) heldMetres = held;
      hold = lerp(hold, held === null ? 0 : 1, Math.min(1, delta * 2.5));
      const metres = lerp(lerp(meters(eye[1]), heldMetres, hold), MOON_KM * 1000, state.sky ** 3), far = metres >= 1e5, unit = far ? 'km' : 'm';
      ui.altitude.textContent = Math.round(far ? metres / 1000 : metres).toLocaleString('en-US');
      if (altitudeUnit && altitudeUnit.textContent !== unit) altitudeUnit.textContent = unit;
    }
    tint(renderer.edgeColor());
    sky.tick(now);
    if (free && freeView.open) { globe(free); readOrbit(); }
    // On the first visits, once the mountain is in and the opening words have settled, the sky readout explains itself.
    if (!cueArmed && loading.revealed && fadeIn >= 1) {
      cueArmed = true;
      if (state.index === IDLE && !state.travel && !free && !params.has('clean') && !host) sky.cueLater(reduced.matches ? 800 : 2600);
    }

    // The air for the ears: where the lens is, and what stands near it (a few times a second is plenty). The valley's
    // weather is whatever the sky menu has made it, so rain chosen there is rain heard here.
    if (sound.enabled && clock - lastHeard > .12) {
      lastHeard = clock;
      const valleySky = heaven, presence = 1 - smoothstep(1, camps.length - 1, state.progress);
      // The sound never stops the picture: whatever goes wrong in it stays in it.
      try {
        if (eye.every(Number.isFinite)) sound.listener({
          eye, right: cameraRight, inside, height: eye[1], sky: state.sky, moving: travel ? Math.sin(Math.PI * travel.progress) : 0,
          fall: scene.water.foot, weather: valleySky.kind, intensity: valleySky.intensity * presence, ground: groundHeard(eye)
        });
      } catch (error) { console.error(error); }
    }

    // Adaptive resolution: step down when frames run long, recover slowly.
    if (!params.has('timer')) frameTimes.push(delta);
    if (frameTimes.length === 45) {
      const average = frameTimes.reduce((a, b) => a + b) / frameTimes.length;
      frameTimes = [];
      const next = host?.fps ? steadier(average * Math.min(60, host.fps)) : average > .024 ? Math.max(.5, scaleFactor * .8) : average < .0135 ? Math.min(1, scaleFactor * 1.06) : scaleFactor;
      if (Math.abs(next - scaleFactor) > .01) { scaleFactor = next; resize(); }
    }
    host?.tick(delta);
  }
  // The same under a host's frame limit, where a frame on time says nothing of how much room is left: late is how long
  // the frames take against how long they may (a sixtieth of a second at least: the screen itself may be no faster than
  // that, whatever the limit). The way back up is tried after a while on time, a longer one each time it does not hold,
  // so a card shared with a game is not tried again every few seconds.
  function steadier(late) {
    if (late > 1.35) { patience = Math.min(40, patience * 2); onTime = 0; return Math.max(.5, scaleFactor * .8); }
    if (scaleFactor === 1 || late > 1.12 || ++onTime < patience) return scaleFactor;
    onTime = 0;
    return Math.min(1, scaleFactor * 1.06);
  }
  // The ground's own sounds (the waterfall, the fire, the valley's rain and thunder) are not heard on the upper half of
  // the climb: on the trail they fade out from 30 % of the way up to just past half way (Camp II to Camp III with five
  // camps), in the free camera with height, and out at the moon.
  const span = camps.length - 1, middle = camps[Math.round(span / 2)];
  const groundHeard = eye => (1 - state.sky) * (free ? 1 - smoothstep(middle.y - .2, middle.y + 1.2, eye[1]) : 1 - smoothstep(.3 * span, .625 * span, state.progress));
  // The browser's own colour around the page (the status bar, the strip under a toolbar, overscroll) follows the sky
  // at the top of the frame, so the mountain reads edge to edge even where the browser paints a flat colour.
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  let tinted = [-9, -9, -9];
  function tint(color) {
    if (!color || color.every((v, i) => Math.abs(v - tinted[i]) < 3)) return;
    tinted = color;
    const hex = '#' + color.map(v => v.toString(16).padStart(2, '0')).join('');
    root.style.setProperty('--tint', hex);
    themeMeta?.setAttribute('content', hex);
  }

  let frames = 0, paused = false;
  // High-refresh screens would otherwise redraw up to 240 times a second; ~80 is plenty for a slow orbit.
  let lastDrawn = -Infinity, nextDue = 0, failed = '';
  // Under a host's limit frames are due at even steps, so a rate that does not divide the screen's still averages out.
  const isDue = now => {
    if (!host?.fps) return now - lastDrawn >= 12;
    const every = 1000 / host.fps;
    if (now < nextDue - 1) return false;
    nextDue = Math.max(nextDue + every, now);
    return true;
  };
  // A frame that throws must not end the loop (the page would freeze where it was); it is reported once.
  const frame = now => {
    if (paused) return;
    schedule(frame);
    if (!lost && isDue(now)) {
      lastDrawn = now;
      try { draw(now); } catch (error) { if (String(error) !== failed) { failed = String(error); console.error(error); } }
      frames++;
      if (frames === 1) loading.done();
    }
  };
  // Once a transition has covered the window, the mountain stops drawing and leaves the machine to the next page;
  // coming back (from the browser's page cache) picks up where it left off. The sound goes quiet with it.
  const resume = () => { if (!paused) return; paused = false; last = performance.now(); sound.hush(false); schedule(frame); };
  addEventListener('g3:veil', event => { if (event.detail === 'covered') { paused = true; sound.hush(true); } else resume(); });
  addEventListener('pageshow', event => { if (event.persisted) resume(); });
  document.addEventListener('visibilitychange', () => sound.hush(document.hidden || paused));
  // ?timer drives frames from a timer, for previews that pause animation frames while hidden.
  const schedule = params.has('timer') ? callback => setTimeout(() => callback(performance.now()), 30) : callback => requestAnimationFrame(callback);

  // Opened at a stop: the page starts there, already inside or already aloft.
  function place(index) {
    state.index = index; state.progress = progressOf(index); state.started = true; state.travel = null;
    state.inside = index === BELOW; state.sky = index === ABOVE ? 1 : 0; state.arrived = clock;
    root.classList.toggle('mountain-climbing', stop(index) !== null);
    markRoute(index); showCard(index);
    if (index !== IDLE) prefetch(stop(index).href);
    tellSound();
  }
  // What a host has in hand: the stops, the lens, the sky and the sound.
  if (host) host.ready({
    stops: stops.map(([index, entry]) => ({ index, id: entry.id, camp: isCamp(index) })), overview: IDLE,
    get at() { return heading(); },
    // Under way, under the sky menu or in the visitor's own hands: not to be sent anywhere now.
    get busy() { return Boolean(state.travel || waiting || onward !== null || sky.open || free || loading.active); },
    get free() { return Boolean(free); },
    get menu() { return sky.open; },
    go, step, resize, closeMenu: doneSky,
    // The free camera without a drag or a wheel: round, up or down by a part of a turn, nearer or farther by a factor.
    orbit(az, el, factor) { if (free) { turn(az, el, 1); zoom(factor); } },
    // Back from a pause, in which the hourly question was not put: put it now if it is due.
    resume() { renew(HOUR); if (performance.now() - askedAt >= skyEvery) refreshSky(); },
    weather: (kind, intensity) => weather.set(kind, intensity, true), hour: value => weather.setHour(value),
    sound, setSound
  });
  const initial = host ? host.first() : indexOfHash();
  if (initial !== null) place(initial);
  else tellSound();
  if (ui.begin) ui.begin.hidden = false;
  schedule(frame);

  if (params.has('clean')) root.classList.add('mountain-clean');
  if (params.has('timer')) root.classList.add('mountain-still');
  if (params.has('debug')) window.mountain = {
    terrain, camps, stations, data, PALETTES, go, step, sound, scene, get renderer() { return renderer; }, BELOW, ABOVE,
    pose(angle, radius, y, target = [0, 4.3, 0]) { debugPose = angle === undefined ? null : { angle: angle * Math.PI / 180, radius, y, target }; },
    // A free lens anywhere: look(eye, target), or look() to let go.
    look(eye, target) { debugPose = eye ? { eye, target } : null; return this.settle(); },
    time(name) { debugPalette = name ? PALETTES[name] : null; },
    // Weather below the deck: weather('rain', .8) or weather() for the day's own; hour(22.5) or hour() for the clock.
    weather(kind, intensity) { weather.set(kind, intensity); return this.settle(); },
    // Other climbers as if the Worker had said so, held until company(): company({ 2: 3, 6: 1 }) (others only).
    // company() hands the lanterns back to the Worker. warm: camps left so many seconds ago, company({}, { 4: 600 }).
    company(here, warm = {}) {
      companyHeld = Boolean(here);
      company.heard = camps.map((_, i) => Math.max(0, here?.[i] | 0));
      company.left = camps.map((_, i) => Number.isFinite(warm[i]) ? Date.now() - warm[i] * 1000 : 0);
      tellCompany();
      return this.settle();
    },
    // As if the weather Worker had answered: here({ kind: 'snow', intensity: .6, rise: 7.5, set: 16.8, zone }).
    here(data) { weather.here(data); return this.settle(); },
    // In a storm: lightning at the next frame (strike(.8) holds its flash at .8, for a still).
    strike(hold, at) { storm.soon(hold, at); },
    hour(value) { weather.setHour(value); return this.settle(); },
    get sky() { return weather.now(); },
    get palette() { return skyPalette(weather.now(), Math.max(thinAt(state.progress), state.sky)); },
    // The sky menu and the free camera: menu() opens the menu, menu(false) is Done; orbit(az, el, dist) in degrees
    // and world units turns the free camera on at once at that point, orbit() leaves it for the trail.
    menu(open = true) { if (open) openSky(); else doneSky(); return this.settle(); },
    orbit(az, el, dist) {
      if (az === undefined) { go(IDLE); return this.settle(); }
      enterFree();
      const at = { az: az * Math.PI / 180, el: el * Math.PI / 180, dist };
      Object.assign(free, at, { start: clock - 2 });
      Object.assign(free.goal, at);
      return this.settle();
    },
    get current() { return current; },
    // The last frame's eye, forward and up (to measure how fast a journey turns the lens).
    get lens() { return lens; },
    // Jumps the journey under way to t (0 to 1) of its time, for stills of it.
    seek(t) { if (state.travel) state.travel.start = clock - t * state.travel.duration; return this.settle(); },
    get state() { return { ...state, travel: state.travel && { to: state.travel.to, progress: state.travel.progress, duration: state.travel.duration, flown: state.travel.flown } }; },
    // Average milliseconds per frame with the GPU forced to finish each one.
    bench(count = 40) {
      const pixel = new Uint8Array(4), start = performance.now();
      for (let i = 0; i < count; i++) { draw(performance.now()); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); }
      return { ms: +((performance.now() - start) / count).toFixed(2), size: [canvas.width, canvas.height] };
    },
    // Draws a frame and pins it as an image over the page: screenshots of a hidden preview can lag the canvas.
    snap() {
      draw(performance.now());
      let image = document.querySelector('#mountain-snap');
      if (!image) {
        image = Object.assign(document.createElement('img'), { id: 'mountain-snap', alt: '' });
        image.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none';
        canvas.after(image);
      }
      image.src = canvas.toDataURL('image/jpeg', .9);
      return new Promise(resolve => { image.onload = () => resolve('snapped'); });
    },
    unsnap() { document.querySelector('#mountain-snap')?.remove(); },
    hide(...names) { debugHide = new Set(names); return this.settle(); },
    // Stands in for the guestbook API, which the local preview does not have.
    notes(count, note = null) { pennants = Math.min(MAX_PENNANTS, count); latestNote = note; },
    // Strata flags on the summit as if planted: strata(['red', 'blue', 'white']).
    strata(colours = []) { plantFlags(colours.map(colour => ({ colour }))); return this.settle(); },
    pointer(x, y) { pointerTarget = [x, y]; pointerSeen = performance.now(); pointerPower = 1; },
    station(i) { place(i); ahead = 0; clearing = 1; focus = null; form = i === phantomIndex ? 1 : 0; debugPose = isCamp(i) ? stations[i] : null; debugPalette = null; state.arrived = clock - 2; return this.settle(); },
    // The chapters off the trail, at once: chapter('heart'), chapter('moonward'), chapter('valley').
    chapter(which) { debugPose = null; debugPalette = null; place(which === 'heart' ? BELOW : which === 'valley' ? DOWN : ABOVE); ahead = 0; return this.settle(); },
    // Resolves once two fresh frames have been drawn, so screenshots never catch a stale pose.
    settle() { const start = frames; return new Promise(resolve => { const check = () => frames >= start + 2 ? resolve(frames) : setTimeout(check, 16); check(); }); },
    get quality() { return { tier, ...quality, samples: renderer.samples, float: renderer.float, scaleFactor }; }
  };
}
