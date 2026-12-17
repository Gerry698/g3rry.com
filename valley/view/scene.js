// The picture itself. It holds two years at a time on the graphics card and draws the valley somewhere between
// them, so that one year passes into the next instead of replacing it. The arrays for a year come from build.js.
import * as GLSL from './shaders.js';
import { F, FALL, WATER, MX, MY, VERTEX, SUN, lift, toWorld, sizes } from './build.js';

const normalize = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function perspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
}
function multiply(a, b) {
  const out = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return out;
}

function program(gl, vertex, fragment, name) {
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(shader)}`);
    return shader;
  };
  const handle = gl.createProgram();
  gl.attachShader(handle, compile(gl.VERTEX_SHADER, vertex));
  gl.attachShader(handle, compile(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(handle);
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(handle)}`);
  const found = new Map();
  const at = (uniform) => { if (!found.has(uniform)) found.set(uniform, gl.getUniformLocation(handle, uniform)); return found.get(uniform); };
  return {
    handle,
    use() { gl.useProgram(handle); },
    f(uniform, v) { gl.uniform1f(at(uniform), v); },
    i(uniform, v) { gl.uniform1i(at(uniform), v); },
    v2(uniform, v) { gl.uniform2f(at(uniform), v[0], v[1]); },
    v3(uniform, v) { gl.uniform3f(at(uniform), v[0], v[1], v[2]); },
    m4(uniform, v) { gl.uniformMatrix4fv(at(uniform), false, v); },
    attribute(attribute) { return gl.getAttribLocation(handle, attribute); },
  };
}

// Texture units: the first year's six from 0, the second year's six from 6, and two spare for making a year ready.
const PER_YEAR = ['fine', 'cover', 'nat', 'nat2', 'overlay', 'lit'];
const FOV = 0.42;          // the lens, top to bottom, in radians
const SECOND = 6, SPARE = 12;

export function createScene(canvas, light, W = 128, H = 64) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const { FW, FH, OW, OH } = sizes(W, H);

  const programs = {
    back: program(gl, GLSL.BACK_VS, GLSL.BACK_FS, 'back'),
    terrain: program(gl, GLSL.TERRAIN_VS, GLSL.TERRAIN_FS, 'terrain'),
    water: program(gl, GLSL.WATER_VS, GLSL.WATER_FS, 'water'),
    prop: program(gl, GLSL.PROP_VS, GLSL.PROP_FS, 'prop'),
    smoke: program(gl, GLSL.SMOKE_VS, GLSL.SMOKE_FS, 'smoke'),
    lit: program(gl, GLSL.BACK_VS, GLSL.LIT_FS, 'lit'),
    sky: program(gl, GLSL.SKY_VS, GLSL.SKY_FS, 'sky'),
    // The massif near to, one colour to a facet as the mountain draws it.
    peak: program(gl, GLSL.SKY_VS.replace(/out vec3 vColour/, 'flat out vec3 vColour'), GLSL.SKY_FS.replace(/in vec3 vColour/, 'flat in vec3 vColour'), 'peak'),
  };

  // ---------- the mountain's country round the valley ----------
  // Rings of ground round the valley's middle, worked out from the mountain's terrain by valley/lab/skyline.mjs. Until
  // the file has come, or if it cannot be had, the valley stands in its sky alone.
  let country = null, place = null;
  fetch(new URL('./skyline.bin', import.meta.url)).then((r) => (r.ok ? r.arrayBuffer() : null)).then((bytes) => {
    if (!bytes) return;
    const length = new DataView(bytes).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, length)));
    const { rings, spokes, radii, centre, heightScale, hole, patch } = head, count = rings * spokes, pn = patch.n * patch.n;
    // After the header each array starts on a multiple of four bytes (skyline.mjs).
    let at = 4 + length + ((4 - (length % 4)) % 4);
    const take = (Kind, n) => { const a = new Kind(bytes, at, n); at += a.byteLength + ((4 - (a.byteLength % 4)) % 4); return a; };
    const heights = take(Int16Array, count), wet = take(Int16Array, count), patchHeights = take(Int16Array, pn), colours = take(Uint8Array, count * 3), patchColours = take(Uint8Array, pn * 3);
    // The rings, and one more point in their middle: the first ring is a way out from the valley's centre, and the
    // ground inside it shows from low down below the valley's near edge and through its fading margin.
    const data = new Float32Array((count + 1) * 4), tints = new Uint8Array((count + 1) * 3);
    tints.set(colours);
    for (let k = 0; k < rings; k++) for (let a = 0; a < spokes; a++) {
      const i = k * spokes + a, t = (a / spokes) * Math.PI * 2;
      data[i * 4] = centre[0] + Math.cos(t) * radii[k]; data[i * 4 + 1] = heights[i] / heightScale; data[i * 4 + 2] = centre[1] + Math.sin(t) * radii[k]; data[i * 4 + 3] = wet[i];
    }
    const middle = [0, 0, 0, 0];
    for (let a = 0; a < spokes; a++) { middle[0] += heights[a] / heightScale / spokes; for (let ch = 0; ch < 3; ch++) middle[ch + 1] += colours[a * 3 + ch] / spokes; }
    data.set([centre[0], middle[0], centre[1], 30000], count * 4);       // far from the mountain's river: no water drawn
    tints.set(middle.slice(1).map(Math.round), count * 3);
    // Smooth normals for the rings (the patch is shaded flat): across the ring and along the spoke.
    const normals = new Float32Array((count + 1) * 3);
    normals[count * 3 + 1] = 1;
    const P = (k, a) => { const i = (Math.max(0, Math.min(rings - 1, k)) * spokes + ((a + spokes) % spokes)) * 4; return [data[i], data[i + 1], data[i + 2]]; };
    for (let k = 0; k < rings; k++) for (let a = 0; a < spokes; a++) {
      const u = sub(P(k, a + 1), P(k, a - 1)), v = sub(P(k + 1, a), P(k - 1, a)), n = normalize(cross(u, v)), i = (k * spokes + a) * 3;
      const up = n[1] < 0 ? -1 : 1;
      normals[i] = n[0] * up; normals[i + 1] = n[1] * up; normals[i + 2] = n[2] * up;
    }
    const quads = [];
    for (let a = 0; a < spokes; a++) quads.push(count, a, (a + 1) % spokes);
    for (let k = 0; k < rings - 1; k++) for (let a = 0; a < spokes; a++) {
      const b = (a + 1) % spokes, p = k * spokes + a, q = k * spokes + b, r = p + spokes, s = q + spokes;
      if (wet[p] === hole || wet[q] === hole || wet[r] === hole || wet[s] === hole) continue;       // the massif's own patch is there
      quads.push(p, r, q, q, r, s);
    }
    // The massif's patch, on the mountain's own map turned into the picture's frame.
    const { x: ox, z: oz, unit } = head.place, c = Math.cos(patch.heading), s = Math.sin(patch.heading), pd = new Float32Array(pn * 4);
    for (let j = 0; j < patch.n; j++) for (let k = 0; k < patch.n; k++) {
      const i = j * patch.n + k, dx = -patch.half + k * patch.step - ox, dz = -patch.half + j * patch.step - oz;
      pd[i * 4] = centre[0] + (dx * c + dz * s) * unit; pd[i * 4 + 1] = patchHeights[i] / heightScale; pd[i * 4 + 2] = centre[1] + (-dx * s + dz * c) * unit; pd[i * 4 + 3] = 30000;
    }
    const pOrder = [];
    for (let j = 0; j < patch.n - 1; j++) for (let k = 0; k < patch.n - 1; k++) {
      const p = j * patch.n + k, q = p + 1, r = p + patch.n, t = r + 1;
      pOrder.push(p, r, q, q, r, t);
    }
    const meshOf = (prog, positions, tints, order, turned) => vao(() => {
      buffer(gl.ARRAY_BUFFER, positions); pointer(prog, 'aPosition', 3, 16, 0); pointer(prog, 'aWet', 1, 16, 12);
      buffer(gl.ARRAY_BUFFER, tints);
      const at = prog.attribute('aColour');
      if (at >= 0) { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 3, gl.UNSIGNED_BYTE, true, 3, 0); }
      if (turned) { buffer(gl.ARRAY_BUFFER, turned); pointer(prog, 'aNormal', 3, 12, 0); }
      buffer(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(order));
    });
    country = { mesh: meshOf(programs.sky, data, tints, quads, normals), count: quads.length, patch: meshOf(programs.peak, pd, patchColours, pOrder), patchCount: pOrder.length };
    place = head;
  }).catch(() => {});

  // ---------- fixed geometry ----------
  const buffer = (target, data) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
  const vao = (setup) => { const v = gl.createVertexArray(); gl.bindVertexArray(v); setup(); gl.bindVertexArray(null); return v; };
  const pointer = (prog, attribute, size, stride, offset) => {
    const at = prog.attribute(attribute);
    if (at < 0) return;
    gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride, offset);
  };

  const cells = new Float32Array(FW * FH * 2);
  for (let j = 0; j < FH; j++) for (let k = 0; k < FW; k++) { cells[(j * FW + k) * 2] = k / F - MX; cells[(j * FW + k) * 2 + 1] = j / F - MY; }
  const indices = new Uint32Array((FW - 1) * (FH - 1) * 6);
  for (let j = 0, o = 0; j < FH - 1; j++) for (let k = 0; k < FW - 1; k++) {
    const a = j * FW + k, b = a + 1, c = a + FW, d = c + 1;
    indices[o++] = a; indices[o++] = c; indices[o++] = b; indices[o++] = b; indices[o++] = c; indices[o++] = d;
  }
  const terrain = vao(() => {
    buffer(gl.ARRAY_BUFFER, cells); pointer(programs.terrain, 'aCell', 2, 0, 0);
    buffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  });
  const x0 = -MX, x1 = W + MX, y0 = -MY, y1 = H + MY;
  const water = vao(() => { buffer(gl.ARRAY_BUFFER, new Float32Array([x0, y0, x0, y1, x1, y0, x1, y0, x0, y1, x1, y1])); pointer(programs.water, 'aCell', 2, 0, 0); });
  const back = vao(() => { buffer(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1])); pointer(programs.back, 'aCorner', 2, 0, 0); });

  let propCount = 0, smokeCount = 0;
  const propBuffer = gl.createBuffer(), smokeBuffer = gl.createBuffer();
  const props = vao(() => {
    gl.bindBuffer(gl.ARRAY_BUFFER, propBuffer);
    const stride = VERTEX * 4;
    pointer(programs.prop, 'aPosition', 3, stride, 0); pointer(programs.prop, 'aNormal', 3, stride, 12); pointer(programs.prop, 'aColour', 3, stride, 24); pointer(programs.prop, 'aBase', 1, stride, 36); pointer(programs.prop, 'aState', 1, stride, 40);
  });
  const SMOKE = 7, PUFFS = 3;
  const smoke = vao(() => {
    gl.bindBuffer(gl.ARRAY_BUFFER, smokeBuffer);
    pointer(programs.smoke, 'aOrigin', 3, SMOKE * 4, 0); pointer(programs.smoke, 'aCorner', 2, SMOKE * 4, 12); pointer(programs.smoke, 'aPhase', 1, SMOKE * 4, 20); pointer(programs.smoke, 'aState', 1, SMOKE * 4, 24);
  });

  // ---------- a year on the graphics card ----------
  const spare = [];
  const litTarget = gl.createFramebuffer();
  const newSet = () => {
    const make = (filter, mip) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    gl.activeTexture(gl.TEXTURE0 + SPARE);
    const set = { fine: make(gl.LINEAR), cover: make(gl.NEAREST), nat: make(gl.LINEAR), nat2: make(gl.LINEAR), overlay: make(gl.LINEAR, true), lit: make(gl.LINEAR) };
    gl.bindTexture(gl.TEXTURE_2D, set.lit);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FW, FH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return set;
  };

  // ---------- light ----------
  let size = [1, 1], mix = 0, fire = 0;
  // The camera's axes (set with the camera below), which the sky behind the picture is worked out from.
  let right = [1, 0, 0], above = [0, 1, 0], back3 = [0, 0, 1];
  const camera = { azimuth: -0.3, elevation: 0.68, distance: 215, target: [W / 2, 1.2, H / 2], shift: 0 };
  const lightUniforms = (prog, time) => {
    prog.i('uFine', 0); prog.i('uFineB', SECOND); prog.i('uLit', 5); prog.i('uLitB', SECOND + 5); prog.f('uMix', mix);
    prog.v2('uGrid', [W, H]); prog.v2('uMargin', [MX, MY]); prog.v2('uFineSize', [FW, FH]); prog.f('uFall', FALL);
    // The mountain's hour (sky.js): where the light comes from and its colours, and the sky round the picture.
    prog.v3('uSun', SUN); prog.v3('uSunColor', light.sunColor); prog.f('uReach', camera.distance); prog.v3('uSkyColor', light.sky); prog.v3('uBounceColor', light.bounce);
    prog.v3('uHaze', light.haze); prog.v3('uSkyHigh', light.skyHigh); prog.v3('uSkyLow', light.skyLow);
    prog.v3('uZenith', light.zenith); prog.v3('uHorizon', light.horizon); prog.v3('uBelow', light.below); prog.v3('uGlow', light.glow); prog.v3('uSunDir', light.sun);
    prog.v3('uCamRight', right); prog.v3('uCamUp', above); prog.v3('uCamBack', back3); prog.f('uTan', Math.tan(FOV / 2));
    prog.f('uExposure', light.exposure); prog.f('uTime', time); prog.f('uWindows', light.windows); prog.v2('uViewport', size); prog.f('uShift', camera.shift); prog.f('uFire', fire);
    prog.f('uDry', summer.dry); prog.f('uLush', summer.lush); prog.f('uBlight', summer.blight);
  };
  // The summer of the years shown, from one to the next as the picture moves: how parched, how rank and green, and
  // whether the potato tops have gone black.
  const summer = { dry: 0, lush: 0, blight: 0 };
  const summerOf = (year) => {
    const sky = (year && year.sky) || {};
    const dry = clamp((sky.dry || 0) / 24, 0, 1);
    return { dry: dry * dry * (3 - 2 * dry), lush: Math.max(sky.wet ? 1 : 0, clamp(-(sky.growing || 0) / 1.6, 0, 1) * 0.7), blight: sky.blight ? 1 : 0 };
  };

  // Takes the arrays of one year and puts them on the card. Returns the year as the scene knows it; it can be shown
  // once its shadows are worked out (ready), and is given back with release() when no longer wanted.
  function adopt(ready) {
    const set = spare.pop() || newSet();
    gl.activeTexture(gl.TEXTURE0 + SPARE);
    gl.bindTexture(gl.TEXTURE_2D, set.fine);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, FW, FH, 0, gl.RGBA, gl.FLOAT, ready.fine);
    for (const name of ['cover', 'nat', 'nat2']) { gl.bindTexture(gl.TEXTURE_2D, set[name]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, ready[name]); }
    gl.bindTexture(gl.TEXTURE_2D, set.overlay);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, OW, OH, 0, gl.RGBA, gl.UNSIGNED_BYTE, ready.overlay);
    gl.generateMipmap(gl.TEXTURE_2D);

    const { fine, cover, nat, nat2, overlay, ...rest } = ready;
    const year = { ...rest, set, ready: false };
    baking.push({ year, at: 0 });
    if (!first) work(true);
    return year;
  }
  // Shadows and openness do not change within a year, so they are drawn once into a texture and only read
  // afterwards. That drawing is the heavy part of taking a year in, so it is done a strip at a time, one strip a
  // frame, and never holds a frame up.
  const STRIPS = 10, baking = [];
  function strip(job) {
    const set = job.year.set;
    if (!set) { job.at = STRIPS; return; }
    const from = Math.floor((FH * job.at) / STRIPS), to = Math.floor((FH * (job.at + 1)) / STRIPS);
    gl.bindFramebuffer(gl.FRAMEBUFFER, litTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, set.lit, 0);
    gl.viewport(0, 0, FW, FH); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, from, FW, to - from);
    gl.activeTexture(gl.TEXTURE0 + SPARE); gl.bindTexture(gl.TEXTURE_2D, set.fine);
    gl.activeTexture(gl.TEXTURE0 + SPARE + 1); gl.bindTexture(gl.TEXTURE_2D, set.cover);
    const held = mix; mix = 0;
    programs.lit.use(); lightUniforms(programs.lit, 0);
    programs.lit.i('uFine', SPARE); programs.lit.i('uFineB', SPARE); programs.lit.i('uLit', SPARE + 1); programs.lit.i('uLitB', SPARE + 1);
    gl.bindVertexArray(back); gl.drawArrays(gl.TRIANGLES, 0, 6); gl.bindVertexArray(null);
    mix = held;
    gl.disable(gl.SCISSOR_TEST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (++job.at >= STRIPS) job.year.ready = true;
  }
  function work(all) {
    while (baking.length) {
      const job = baking[0];
      strip(job);
      // A year someone is waiting to see gets two strips a frame; one kept ready on the off chance gets one.
      if (job.urgent && job.at < STRIPS && !all) strip(job);
      if (job.at >= STRIPS) baking.shift();
      if (!all) break;
    }
  }
  // The year that is about to be shown goes to the head of the line, ahead of years made ready just in case.
  function hurry(year) {
    const at = baking.findIndex((job) => job.year === year);
    if (at < 0) return;
    baking[at].urgent = true;
    if (at > 0) baking.unshift(baking.splice(at, 1)[0]);
  }
  function release(year) { if (year && year.set) { spare.push(year.set); year.set = null; } }

  // ---------- the two years shown ----------
  let first = null, second = null;
  function setPair(a, b = a) {
    if (a === first && b === second) return;
    first = a; second = b;
    const inA = new Set(a.parts.map((p) => p.key)), inB = new Set(b.parts.map((p) => p.key));
    const coming = b === a ? [] : b.parts.filter((p) => !inA.has(p.key));
    const have = a.props.length / VERTEX, more = coming.reduce((sum, p) => sum + p.count, 0);
    const out = new Float32Array((have + more) * VERTEX);
    out.set(a.props, 0);
    for (const p of a.parts) if (!inB.has(p.key)) for (let v = p.start; v < p.start + p.count; v++) out[v * VERTEX + 10] = -1;
    let at = have;
    for (const p of coming) {
      out.set(b.props.subarray(p.start * VERTEX, (p.start + p.count) * VERTEX), at * VERTEX);
      for (let v = at; v < at + p.count; v++) out[v * VERTEX + 10] = 1;
      at += p.count;
    }
    propCount = have + more;
    gl.bindBuffer(gl.ARRAY_BUFFER, propBuffer); gl.bufferData(gl.ARRAY_BUFFER, out, gl.DYNAMIC_DRAW);

    const hearths = [...a.chimneys.map((c) => ({ ...c, state: inB.has(c.key) ? 0 : -1 })), ...(b === a ? [] : b.chimneys.filter((c) => !inA.has(c.key)).map((c) => ({ ...c, state: 1 })))];
    const puffs = new Float32Array(hearths.length * PUFFS * 6 * SMOKE);
    const corners = [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]];
    let o = 0;
    for (const c of hearths) for (let k = 0; k < PUFFS; k++) for (const corner of corners) {
      puffs[o++] = c.at[0]; puffs[o++] = c.at[1]; puffs[o++] = c.at[2]; puffs[o++] = corner[0]; puffs[o++] = corner[1]; puffs[o++] = c.seed + k / PUFFS; puffs[o++] = c.state;
    }
    smokeCount = hearths.length * PUFFS * 6;
    gl.bindBuffer(gl.ARRAY_BUFFER, smokeBuffer); gl.bufferData(gl.ARRAY_BUFFER, puffs, gl.DYNAMIC_DRAW);
  }

  // ---------- camera ----------
  const centre = toWorld(W / 2, H / 2 + 1);
  const home = { azimuth: -0.3, elevation: 0.68, distance: 215, target: [centre[0], 1.2, centre[1]] };
  Object.assign(camera, { ...home, target: [...home.target] });
  let viewProj = new Float32Array(16), skyProj = new Float32Array(16), eye = [0, 0, 0];
  const updateCamera = () => {
    const ce = Math.cos(camera.elevation), se = Math.sin(camera.elevation);
    eye = [camera.target[0] + camera.distance * ce * Math.sin(camera.azimuth), camera.target[1] + camera.distance * se, camera.target[2] + camera.distance * ce * Math.cos(camera.azimuth)];
    const up = camera.elevation > 1.5 ? [-Math.sin(camera.azimuth), 0, -Math.cos(camera.azimuth)] : [0, 1, 0];
    const z = normalize(sub(eye, camera.target));
    right = normalize(cross(up, z)); above = cross(z, right); back3 = z;
    const view = [right[0], above[0], z[0], 0, right[1], above[1], z[1], 0, right[2], above[2], z[2], 0, -dot(right, eye), -dot(above, eye), -dot(z, eye), 1];
    const p = perspective(FOV, size[0] / size[1], 2, 1400);
    // Slide the picture sideways so the valley sits in the part of the window the panel leaves free.
    const slide = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, camera.shift, 0, 0, 1];
    viewProj = new Float32Array(multiply(multiply(slide, p), view));
    // The mountain's country has a lens of its own that reaches to the end of the mountain's world.
    skyProj = new Float32Array(multiply(multiply(slide, perspective(FOV, size[0] / size[1], 8, 6000)), view));
  };

  // ---------- drawing ----------
  let level = WATER, levelTarget = WATER, haste = 1, last = 0;
  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * ratio)), h = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    size = [w, h];
  }
  function render(seconds) {
    const dt = clamp(seconds - last, 0, 0.1); last = seconds;
    // The colour follows the summers a little behind, so years run fast blur into one another instead of flickering.
    if (first) {
      const a = summerOf(first), b = summerOf(second), ease = 1 - Math.exp(-dt * 4);
      for (const k of ['dry', 'lush', 'blight']) summer[k] += (a[k] + (b[k] - a[k]) * mix - summer[k]) * ease;
    }
    // In a dry summer the river shrinks back between its gravels.
    const target = levelTarget === WATER ? WATER - 0.014 * summer.dry : levelTarget;
    level += (target - level) * (1 - Math.exp(-dt * haste * (target > level ? 2.2 : 1.1)));
    fire *= Math.exp(-dt * 0.5 * haste);
    if (fire < 0.004) fire = 0;
    const flood = clamp((level - WATER) / 0.1, 0, 1);
    work(false);
    resize(); updateCamera();
    gl.viewport(0, 0, size[0], size[1]);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    programs.back.use(); lightUniforms(programs.back, seconds);
    gl.bindVertexArray(back); gl.drawArrays(gl.TRIANGLES, 0, 6);
    if (country) {
      gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
      for (const [s, mesh, n, flat] of [[programs.sky, country.mesh, country.count, 0], [programs.peak, country.patch, country.patchCount, 1]]) {
        s.use(); lightUniforms(s, seconds); s.m4('uSkyProj', skyProj); s.v3('uEye', eye); s.f('uFlat', flat);
        s.v2('uFogs', [light.fog, light.haze0]); s.f('uLevel0', place.place.level); s.f('uOpen', 100);
        gl.bindVertexArray(mesh); gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, 0);
      }
    }
    if (!first) { gl.bindVertexArray(null); return; }

    PER_YEAR.forEach((name, k) => {
      gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, first.set[name]);
      gl.activeTexture(gl.TEXTURE0 + SECOND + k); gl.bindTexture(gl.TEXTURE_2D, second.set[name]);
    });
    gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
    const start = (prog) => { prog.use(); lightUniforms(prog, seconds); prog.m4('uViewProj', viewProj); prog.v3('uEye', eye); prog.f('uLevel', level); prog.f('uFlood', flood); };
    start(programs.terrain);
    const t = programs.terrain;
    t.i('uCover', 1); t.i('uNat', 2); t.i('uNat2', 3); t.i('uOverlay', 4); t.i('uCoverB', SECOND + 1); t.i('uNatB', SECOND + 2); t.i('uNat2B', SECOND + 3); t.i('uOverlayB', SECOND + 4);
    // The valley's own ground thins out at its edges into the country behind it.
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(terrain); gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_INT, 0);
    gl.disable(gl.BLEND);
    if (propCount) { start(programs.prop); gl.bindVertexArray(props); gl.drawArrays(gl.TRIANGLES, 0, propCount); }
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    start(programs.water); programs.water.f('uRise', Math.max(level - WATER, 0)); gl.bindVertexArray(water); gl.drawArrays(gl.TRIANGLES, 0, 6);
    if (smokeCount) {
      start(programs.smoke); programs.smoke.v3('uRight', right); programs.smoke.v3('uUp', above);
      gl.bindVertexArray(smoke); gl.drawArrays(gl.TRIANGLES, 0, smokeCount);
    }
    gl.depthMask(true); gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  // Where a point of the picture falls on the page, in CSS pixels.
  function project(point) {
    const [x, y, z] = point, m = viewProj;
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0) return null;
    const cx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / cw, cy = (m[1] * x + m[5] * y + m[9] * z + m[13]) / cw;
    return { x: (cx * 0.5 + 0.5) * canvas.clientWidth, y: (0.5 - cy * 0.5) * canvas.clientHeight, depth: cw };
  }

  return {
    camera, home, adopt, hurry, release, setPair, render, project,
    // Where the valley lies on the mountain's map and where the mountain stands from it (null until the file has come).
    get country() { return place; },
    setMix(m) { mix = clamp(m, 0, 1); },
    // The river rises to a flood's height and falls back; haste hurries it when the years are running.
    setFlood(stage, quick = 1) { levelTarget = stage ? lift(stage) : WATER; haste = quick; },
    setFire(amount) { fire = amount; },
    setShift(shift) { camera.shift = shift; },
  };
}
