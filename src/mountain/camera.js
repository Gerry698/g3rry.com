import { TAU, lerp, clamp, smoothstep, easeInOut, wrapAngle, add, sub, scale, normalize, cross, mix3 } from './math.js';

// Poses are cylindrical around the summit axis (angle, radius, height) plus a look-at target,
// so travelling between camps turns around the mountain instead of cutting through it.
// Vertical field of view in degrees: wider on portrait screens, where the mountain is framed taller than wide.
// inside: in the chamber of the Heart, a wider lens, so the rock closes round the frame.
export const FOV = { portrait: 58, landscape: 40, inside: { portrait: 82, landscape: 58 } };

export const eyeOf = pose => [Math.cos(pose.angle) * pose.radius, pose.y, Math.sin(pose.angle) * pose.radius];

export function idlePose(time) {
  return { angle: 2.2 + time * TAU / 100, radius: 25, y: 6.4 + Math.sin(time * .19) * .4, target: [0, 5.3, 0] };
}

// Below the cloud deck, across the river from the waterfall, looking up the mountain: where the sky menu takes the
// lens, so the valley's own hour and weather show in full. Framed like a camp, beside the text or above it.
export function valleyPose(layout) {
  const pose = { angle: 1.4, radius: 15, y: 1.85 }, aim = [-.5, 4.2, 3];
  return { ...pose, target: frameAside(eyeOf(pose), aim, layout) };
}

// Down the river, to the Valley (valley.js): above the bank some 12 km from the summit, under the cloud deck, looking
// on down the river to where the valley lies, about 6 km further, its windows lit after dark.
export function downstreamPose(layout, terrain, place) {
  const node = terrain.water.river.find(n => Math.hypot(n.x, n.z) >= 36);
  const eye = [node.x + node.tz * 2.5, node.w + 1.3, node.z - node.tx * 2.5];
  const pose = { angle: Math.atan2(eye[2], eye[0]), radius: Math.hypot(eye[0], eye[2]), y: eye[1] };
  return { ...pose, target: frameAside(eye, [place.x, place.level + .1, place.z], layout, .2, .06) };
}

// The free camera orbits a point on the summit axis: azimuth, elevation and distance, kept within reach. Low enough,
// and far enough out, the lens is under the clouds.
export const ORBIT = { center: 4.6, near: 10, far: 44, low: -.07, high: 1.4 };
export const orbitPose = ({ az, el, dist }) => ({ angle: az, radius: dist * Math.cos(el), y: ORBIT.center + dist * Math.sin(el), target: [0, ORBIT.center, 0] });
export function orbitOf(eye) {
  const dist = Math.hypot(eye[0], eye[1] - ORBIT.center, eye[2]);
  return { az: Math.atan2(eye[2], eye[0]), el: Math.asin(clamp((eye[1] - ORBIT.center) / dist, -1, 1)), dist };
}

// Moves the aim so the subject sits right of centre ('side', text on the left) or in the upper middle ('stack'), by
// fractions of the distance to it.
function frameAside(eye, aim, layout, aside = .16, drop = .12) {
  const forward = normalize(sub(aim, eye)), right = normalize(cross(forward, [0, 1, 0]));
  const distance = Math.hypot(...sub(aim, eye));
  return add(aim, layout === 'side' ? scale(right, -distance * aside) : [0, -distance * drop, 0]);
}

// Each camp is framed from outside the massif, a little ahead along the climb, looking up towards the summit so the
// camp sits low in frame with the mountain above it. Near enough that the camp's scene reads (on a laptop about a fifth
// larger than it was at 8.5 to 6.5 units out); the cost is the very top of the peak, out of frame from the lower camps.
// layout 'side': the camp sits right of centre (text on the left), clear of the route; 'stack': camp in the middle of
// the screen, above the card at its foot. others: the other camps, which a view is marked down for showing under the
// card's text ('side': the lit tents of the camp below, across the words, make both hard to read).
export function stationPose(camp, summit, progress, terrain, layout, others = []) {
  const at = [camp.x, camp.y, camp.z];
  const preferred = camp.summit ? .5 : .22;
  const frame = offset => camp.summit
    ? { pose: { angle: camp.angle + offset, radius: 9, y: camp.y - 2.6 }, aim: [camp.x, camp.y - .9, camp.z] }
    : { pose: { angle: camp.angle + offset, radius: camp.r + lerp(7, 5.4, progress), y: camp.y + .7 + progress * .35 }, aim: mix3(at, [summit.x, summit.y, summit.z], .2) };
  // A shoulder peak can stand right in front of a camp. Try bearings either side of the preferred one
  // and keep the view that needs the least lifting, so the camera looks past the shoulder, not over it.
  let best = null;
  for (const offset of camp.summit ? [.5, .25, .75, 1] : [.22, .4, .05, .6, -.12, .8, -.3, 1]) {
    const view = frame(offset);
    let score = lift(view.pose, at, terrain) + Math.abs(offset - preferred) * 4;
    // The summit's frame is the whole peak, wide enough to need the full shift clear of the text; a camp's scene is small.
    view.pose.target = camp.summit ? frameAside(eyeOf(view.pose), view.aim, layout) : frameAside(eyeOf(view.pose), view.aim, layout, .08, .2);
    if (layout === 'side' && !camp.summit && others.some(other => underText(view.pose, other))) score += 3;
    if (!best || score < best.score) best = { ...view, score };
  }
  return best.pose;
}

// Whether a point shows where a camp's card has its text, on a wide screen: the left of the frame, from the title down
// (in the frame's own halves, on a nominal 16:10 screen; the card is narrower on a wider one).
function underText(pose, point) {
  const eye = eyeOf(pose), forward = normalize(sub(pose.target, eye)), right = normalize(cross(forward, [0, 1, 0])), up = cross(right, forward);
  const to = sub([point.x, point.y, point.z], eye), depth = to[0] * forward[0] + to[1] * forward[1] + to[2] * forward[2];
  if (depth <= 0) return false;
  const tan = Math.tan(FOV.landscape * Math.PI / 360);
  const x = (to[0] * right[0] + to[1] * right[1] + to[2] * right[2]) / depth / (tan * 1.6), y = (to[0] * up[0] + to[1] * up[1] + to[2] * up[2]) / depth / tan;
  return x > -1 && x < -.12 && y > -.8 && y < .45;
}

// Raises and pulls back the pose until nothing stands between the lens and the camp; returns the steps taken.
function lift(pose, at, terrain) {
  for (let attempt = 0; attempt < 14; attempt++) {
    const eye = eyeOf(pose);
    let blocked = terrain.height(eye[0], eye[2]) > eye[1] - .6;
    for (let s = 1; s < 24 && !blocked; s++) {
      const p = mix3(eye, at, s / 24);
      blocked = terrain.height(p[0], p[2]) > p[1] + .05 && s < 22;
    }
    if (!blocked) return attempt;
    pose.y += .45; pose.radius += .55;
  }
  return 14;
}

// Gentle drift while resting so the scene never freezes.
export function sway(pose, time, pointer = [0, 0]) {
  return { ...pose, angle: pose.angle + Math.sin(time * .23) * .012 + pointer[0] * .018, y: pose.y + Math.sin(time * .31) * .05 - pointer[1] * .12 };
}

export function travelTime(from, to) {
  const turn = Math.abs(wrapAngle(to.angle - from.angle));
  return clamp(1.25 + turn * .55 + Math.abs(to.y - from.y) * .04, 1.3, 2.9);
}

// Shortest way round, with a slight outward and upward arc mid-flight.
export function interpolate(from, to, t) {
  const e = easeInOut(t), arc = Math.sin(Math.PI * e);
  const delta = wrapAngle(to.angle - from.angle);
  return {
    angle: from.angle + delta * e,
    radius: lerp(from.radius, to.radius, e) + arc * Math.min(3, Math.abs(delta) * 1.6),
    y: lerp(from.y, to.y, e) + arc * Math.min(1.4, Math.abs(delta) * .7),
    target: mix3(from.target, to.target, easeInOut(clamp(t * 1.08 - .04, 0, 1)))
  };
}

// ---- Off the trail (beyond.js) -----------------------------------------------------------------------------------

// Moonward. moon: the chapter's places (beyond.js, spaceMoon). Out there a pose is an eye and a target, as in the Heart.
// At rest the lens is low over the moon's far side, looking back along the way it came: the moon's edge curves across
// the lower part of the frame and home stands a little above it. It drifts a very little along its orbit.
export function spacePose(moon, time, pointer, layout) {
  const { center, radius, toward, up, side, home } = moon;
  const lean = (21 + Math.sin(time * .045) * 1.3 - pointer[1] * .8) * Math.PI / 180, out = radius * 1.3;
  const eye = add(center, add(scale(up, out * Math.cos(lean)), add(scale(toward, out * Math.sin(lean)), scale(side, radius * pointer[0] * -.04))));
  const back = normalize(sub(home.center, eye));
  // Aimed a little under home, so the moon's edge is in the frame; home sits right of centre beside the words, or above them.
  const aim = add(back, add(scale(up, layout === 'side' ? -.085 : -.2), scale(side, layout === 'side' ? .15 : 0)));
  // Up is the moon's own, whatever way it stands from the mountain: its horizon lies level across the frame.
  return { eye, target: add(eye, scale(aim, 100)), up };
}
// A smooth path through points however unevenly they are spaced (here from a few units apart on the mountain to
// hundreds on the way to the moon): centripetal Catmull-Rom, which never loops or overshoots. u runs from 0 at the
// first point to n - 1 at the last.
function spline(points) {
  const n = points.length, ends = [sub(scale(points[0], 2), points[1]), ...points, sub(scale(points[n - 1], 2), points[n - 2])];
  const knot = (a, b) => Math.max(Math.sqrt(Math.hypot(...sub(b, a))), 1e-4);
  return u => {
    const i = clamp(Math.floor(u), 0, n - 2), [p0, p1, p2, p3] = ends.slice(i, i + 4);
    const t1 = knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3), t = lerp(t1, t2, clamp(u - i, 0, 1));
    const at = (a, b, ta, tb) => mix3(a, b, (t - ta) / (tb - ta));
    const a1 = at(p0, p1, 0, t1), a2 = at(p1, p2, t1, t2), a3 = at(p2, p3, t2, t3);
    return at(at(a1, a2, 0, t2), at(a2, a3, t1, t3), t1, t2);
  };
}
// A smooth, never-backward curve through (times, values), still at both ends: how far along the path the lens is at
// each moment, given how far it should be by each of the path's points (monotone cubic, Fritsch-Butland slopes).
function timing(times, values) {
  const n = times.length, slopes = new Array(n).fill(0), h = [], d = [];
  for (let i = 0; i < n - 1; i++) { h.push(times[i + 1] - times[i]); d.push((values[i + 1] - values[i]) / h[i]); }
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) continue;
    const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
    slopes[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
  }
  return t => {
    t = clamp(t, 0, 1);
    let i = 0;
    while (i < n - 2 && t > times[i + 1]) i++;
    const s = (t - times[i]) / h[i], s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * values[i] + (s3 - 2 * s2 + s) * h[i] * slopes[i] + (-2 * s3 + 3 * s2) * values[i + 1] + (s3 - s2) * h[i] * slopes[i + 1];
  };
}
const turnTo = (a, b, w) => { const m = mix3(a, b, w), l = Math.hypot(...m); return l > 1e-5 ? scale(m, 1 / l) : b; };
const facing = pose => normalize(sub(pose.target, pose.eye));
// A direction by its bearing and height over the level ground, and back, for turning the lens with the horizon level.
const bearingOf = v => [Math.atan2(v[2], v[0]), Math.asin(clamp(v[1], -1, 1))];
const headed = (az, el) => [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];
// Speed along a stretch that sets off and arrives gently and holds steady between (x from 0 to 1; the first `a` of it
// gathering, the last `b` slowing): how far along it x is.
function steady(x, a, b) {
  const ramp = (s, w) => { s = clamp(s / w, 0, 1); return w * (s * s * s - s * s * s * s / 2); };
  const gathered = x < a ? ramp(x, a) : x - a / 2, slowed = x > 1 - b ? ramp(x - (1 - b), b) : 0;
  return clamp((gathered - slowed) / (1 - a / 2 - b / 2), 0, 1);
}

// Moonward's flight, planned once as it sets off. ground: the view on the mountain it leaves from (out) or comes home
// to (back), an eye and a target; moon: the chapter's places (beyond.js, spaceMoon), whose `toward` runs from the
// summit to the moon.
// The sky is the seam: the mountain goes out by the bottom of the frame and comes back in by it, and in between the
// moon is the one thing in the frame. Nothing fades, and the lens never turns fast: it turns about one axis at a time,
// at a steady rate, and never rolls.
//   Out: the lens lifts straight off and tips up to the moon, which stands high ahead; the mountain and the horizon
//   sink out under the frame and it goes for the moon. On the way it bears off round the moon's sunlit side, turning
//   with it at one steady rate, the moon's horizon level, and climbs over the moon as it comes round, so the moon
//   grows and sinks to the foot of the frame; it arrives over the far side already looking home.
//   Back: the same flight the other way. It comes back round the moon and falls away from it, watching it shrink
//   into the sky; then it lowers its eyes, and the ranges and the mountain come up into the frame from below.
// The returned function gives the pose at t (0 to 1 of the flight's time): an eye, a target and which way is up
// (out there, the moon's own up), with `rush`, how hard it is going (the lens widens with it). It is handed the live
// rest pose (spacePose), which the flight ends on, or sets off from, exactly. `duration` is the seconds it takes
// (longer when the view on the mountain faces well away from the moon, so the lens has time to turn), and flown(t)
// how far along the flight out it is at t (back, that runs from 1 down to 0): the page keys the sky to it.
const FLIGHT = { out: 8.4, back: 7.8 };  // seconds, at the least
// Of the flight out: when the lens has left the ground behind and the sky has turned to the sky out there (SPACE);
// while it tips up from the ground view to the moon (TIP); where the path off the mountain gives over to the one
// round the moon (ROUND).
export const SPACE = [.156, .39];
const TIP = [.016, .23], ROUND = [.3, .42];
const TURN = 46;  // degrees a second: as fast as the lens tips between the ground view and the moon
export function planFlight(ground, moon, terrain, back = false) {
  const { center, toward, up, side, home } = moon, summit = home.summit;
  const level = normalize([toward[0], 0, toward[2]]), top = add(summit, [0, .3, 0]);
  const clear = (p, lift) => [p[0], Math.max(p[1], terrain.height(p[0], p[2]) + lift), p[2]];
  // Directions out there go by the moon's own frame: round its up from `toward` (psi), and down from level (theta).
  const dirOf = (psi, theta) => add(scale(add(scale(toward, Math.cos(psi)), scale(side, Math.sin(psi))), Math.cos(theta)), scale(up, -Math.sin(theta)));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const anglesOf = d => [Math.atan2(dot(d, side), dot(d, toward)), -Math.asin(clamp(dot(d, up), -1, 1))];

  // Off the ground: straight up first (a low moon is flown to from higher, so the ranges are under the frame before
  // it sets out), then away along the line to the moon.
  const lift = clear(add(ground.eye, add(scale(level, 1.2), [0, 7, 0])), 2);
  const climb = add(top, add(scale(toward, 64), [0, 30 * (1 - toward[1]), 0]));
  const points = [ground.eye, lift, climb, add(top, scale(toward, 200))], times = [0, .133, .312, .52];
  const path = spline(points), last = points.length - 1;
  // Lengths along the path, to move by distance rather than by the spline's own parameter.
  const STEPS = 48, lengths = [0];
  let previous = path(0);
  for (let k = 1; k <= last * STEPS; k++) { const p = path(k / STEPS); lengths.push(lengths[k - 1] + Math.hypot(...sub(p, previous))); previous = p; }
  const total = lengths.at(-1), along = timing(times, points.map((_, k) => lengths[k * STEPS]));
  const placeAt = s => {
    s = clamp(s, 0, total);
    let low = 0, high = lengths.length - 1;
    while (high - low > 1) { const mid = (low + high) >> 1; if (lengths[mid] < s) low = mid; else high = mid; }
    const f = (s - lengths[low]) / Math.max(lengths[high] - lengths[low], 1e-6);
    return path((low + f) / STEPS);
  };
  // From ROUND on the lens is placed by the moon: how far from it, and where round and over it.
  const eyeA = placeAt(along(ROUND[0])), fromA = sub(center, eyeA), farA = Math.hypot(...fromA), [psiA, thetaA] = anglesOf(scale(fromA, 1 / farA));

  // The ground view's own direction, and how far the lens has to turn between it and the moon. Turning that far in
  // the time it is given could be fast (a camp on another side of the mountain): the flight's first part is then
  // drawn out, up to two and a half times, and the whole flight is that much longer.
  const groundLook = facing(ground), [groundAz, groundEl] = bearingOf(groundLook), [moonAz, moonEl] = bearingOf(toward);
  const swing = Math.hypot(wrapAngle(moonAz - groundAz) * Math.cos((moonEl + groundEl) / 2), moonEl - groundEl) * 180 / Math.PI;
  const least = FLIGHT[back ? 'back' : 'out'], slow = clamp(swing * 1.5 / TURN / ((TIP[1] - TIP[0]) * least), 1, 2.5);
  // Seconds into the flight out at which it is u of the way along: `slow` times as long over the first part.
  const eased = u => { const x = clamp((u - .2) / .1, 0, 1); return u < .3 ? .1 * (x * x * x - x * x * x * x / 2) : u - .25; };
  const seconds = u => least * (slow * u - (slow - 1) * eased(u)), duration = seconds(1);
  const flown = t => {
    const at = clamp(back ? 1 - t : t, 0, 1) * duration;
    let low = 0, high = 1;
    for (let k = 0; k < 26; k++) { const mid = (low + high) / 2; if (seconds(mid) < at) low = mid; else high = mid; }
    return (low + high) / 2;
  };

  const track = (t, live) => {
    const u = flown(t), x = clamp((u - ROUND[0]) / (1 - ROUND[0]), 0, 1);
    // Where it ends: the rest pose as it is now (it drifts), by the moon's frame.
    const fromRest = sub(center, live.eye), farRest = Math.hypot(...fromRest), [psiRest, thetaRest] = anglesOf(scale(fromRest, 1 / farRest));
    const [psiHome, thetaHome] = anglesOf(facing(live));
    // Round the moon at a steady rate; in towards it quickly at first and ever more slowly; up over it as it comes
    // round, which is what lowers the moon in the frame.
    const over = smoothstep(.44, 1, u), round = psiRest < psiA ? psiRest + TAU : psiRest;
    const psi = lerp(psiA, round, steady(x, .22, .26)), theta = lerp(thetaA, thetaRest, over), far = farRest + (farA - farRest) * (1 - x) ** 1.8;
    let eye = u >= ROUND[0] ? sub(center, scale(dirOf(psi, theta), far)) : null;
    if (u < ROUND[1]) eye = eye ? mix3(placeAt(along(u)), eye, smoothstep(ROUND[0], ROUND[1], u)) : placeAt(along(u));
    if (u < ROUND[0]) eye = clear(eye, smoothstep(0, .05, u));
    // The moon in the middle of the frame, until the lens climbs over it: it goes on looking out level, so the moon
    // sinks in the frame, and round, the last of the way, to where home is.
    const [psiMoon, thetaMoon] = anglesOf(normalize(sub(center, eye)));
    let look = dirOf(psiMoon + wrapAngle(psiHome - psiRest) * smoothstep(.6, 1, u), thetaMoon - (thetaRest - thetaHome) * over);
    // It tips up to that from the ground view (or down to the ground view, coming home) with the horizon level.
    const w = smoothstep(TIP[0], TIP[1], u);
    if (w < 1) {
      const [az, el] = bearingOf(look);
      look = headed(groundAz + wrapAngle(az - groundAz) * w, lerp(groundEl, el, w));
    }
    // Up is the ground's up on the mountain and the moon's out there. Looking along the line between the two they are
    // the same thing, so one gives way to the other after the lens has tipped up to the moon and before it bears off
    // round it, and the frame does not roll.
    const upward = normalize(mix3([0, 1, 0], up, smoothstep(TIP[1], ROUND[0], u)));
    const rush = .7 * Math.sin(Math.PI * smoothstep(.14, .62, u)) ** 2;
    return { eye, target: add(eye, scale(look, 100)), up: upward, rush };
  };
  return Object.assign(track, { duration, flown });
}

// The Heart, from inside: a slow walk round it, from a little above, looking down past it into the pool that mirrors it.
// Poses in the chamber are an eye and a target (the lens is nowhere near the summit axis's ground).
export function heartPose(heart, orbit, time, pointer, layout) {
  const a = 4.05 + time * TAU / 170 + pointer[0] * .05;
  const eye = [heart[0] + Math.cos(a) * orbit, heart[1] + .5 + Math.sin(time * .31) * .04 - pointer[1] * .1, heart[2] + Math.sin(a) * orbit];
  const forward = normalize(sub(heart, eye)), right = normalize(cross(forward, [0, 1, 0]));
  return { eye, target: layout === 'side' ? add(heart, add(scale(right, -.6), [0, -.5, 0])) : add(heart, [0, -.75, 0]) };
}
// Coming in (t from 0 to 1) the lens starts back against the wall, a little high, and settles into the walk.
export function enterHeart(pose, heart, t) {
  const e = 1 - Math.pow(1 - clamp(t, 0, 1), 3), out = normalize([pose.eye[0] - heart[0], 0, pose.eye[2] - heart[2]]);
  return { eye: add(pose.eye, add(scale(out, .62 * (1 - e)), [0, .4 * (1 - e), 0])), target: mix3(heart, pose.target, e) };
}

// The door of the Heart, from outside: `door` is the lens on its threshold looking in, `approach` stands back across
// the pool, square to it. cave: { x, y, z, out } (beyond.js, placeCave).
const poseAt = (eye, target) => ({ angle: Math.atan2(eye[2], eye[0]), radius: Math.hypot(eye[0], eye[2]), y: eye[1], target });
export function doorPoses(cave) {
  const at = (ahead, up) => [cave.x + cave.out[0] * ahead, cave.y + up, cave.z + cave.out[2] * ahead];
  return { approach: poseAt(at(2.5, .72), at(0, .3)), door: poseAt(at(.42, .33), at(-1.2, .3)) };
}
const between = (a, b, e) => ({ angle: a.angle + wrapAngle(b.angle - a.angle) * e, radius: lerp(a.radius, b.radius, e), y: lerp(a.y, b.y, e), target: mix3(a.target, b.target, e) });
// Going in: round the mountain to the approach, a breath, then straight at the door, faster and faster.
export function diveIn(from, { approach, door }, t) {
  return t < .64 ? interpolate(from, approach, t / .64) : between(approach, door, ((t - .64) / .36) ** 2);
}
// Coming out: back from the door, slowing, then away to wherever the climb goes on.
export function diveOut({ approach, door }, to, t) {
  return t < .36 ? between(door, approach, 1 - (1 - t / .36) ** 2) : interpolate(approach, to, (t - .36) / .64);
}

export function clampToGround(eye, terrain) {
  const ground = terrain.height(eye[0], eye[2]) + .7;
  return eye[1] < ground ? [eye[0], ground, eye[2]] : eye;
}
