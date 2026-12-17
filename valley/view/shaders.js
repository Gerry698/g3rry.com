// GLSL for the picture of the valley: a piece of country lit by a low sun, coming out of the dark.
// Lengths are in cells (25 m). Heights are already exaggerated by the builder before they reach these shaders.
// Two sets of coordinates: where a thing is in the picture ("world"), and where it is in the data. The data is a
// ruled grid; the picture bends it, so that nothing in it runs dead straight.
// Two years are held at once, and uMix says how far the picture has moved from the first to the second.

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
`;

const COMMON = `
uniform sampler2D uFine;      // r height, g canopy, b distance to the river, a lake
uniform sampler2D uFineB;     // the same, a year on
uniform sampler2D uLit;       // worked out once a year: r how much sun reaches the ground, g how open it lies
uniform sampler2D uLitB;
uniform float uMix;           // 0 at the first year, 1 at the second
uniform vec2 uGrid;           // cells across and down in the data
uniform vec2 uMargin;         // country drawn beyond the data, in cells
uniform vec2 uFineSize;
uniform float uFall;          // how much the valley floor drops per cell, west to east
uniform vec3 uSun;            // towards the sun
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uBounceColor;
uniform float uExposure;
uniform float uTime;
uniform vec2 uViewport;
uniform float uShift;
uniform float uFire;          // a fire in the village, dying down
uniform vec3 uEye;
uniform float uReach;         // how far the eye is from what it looks at
uniform float uDry;           // how parched the summer left the ground, 0 to 1
uniform float uLush;          // how wet and green it was instead
uniform float uBlight;        // the potato tops black and fallen, 0 to 1
// The mountain's hour (sky.js): the air's colour, the sky the river shows, and the sky itself.
uniform vec3 uHaze;
uniform vec3 uSkyHigh;
uniform vec3 uSkyLow;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uBelow;
uniform vec3 uGlow;
uniform vec3 uSunDir;         // the sun itself, up or down, for its glow
uniform vec3 uCamRight;       // the camera's axes, and the tangent of half its view top to bottom
uniform vec3 uCamUp;
uniform vec3 uCamBack;
uniform float uTan;
uniform float uWindows;       // the share of the houses with a light in the window at this hour (none by day)

float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
// The same noise with its slope: x the value, y and z how fast it climbs along each axis.
vec3 vnoised(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 w = f * f * (3.0 - 2.0 * f), dw = 6.0 * f * (1.0 - f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  float k1 = b - a, k2 = c - a, k3 = a - b - c + d;
  return vec3(a + k1 * w.x + k2 * w.y + k3 * w.x * w.y, dw * vec2(k1 + k3 * w.y, k2 + k3 * w.x));
}
// Two octaves, for where four would not show.
float fbm2(vec2 p) { return (vnoise(p) * 0.5 + vnoise(p * 2.03 + 11.7) * 0.25) / 0.75; }
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return s / 0.9375;
}
vec3 srgb(float r, float g, float b) { return pow(vec3(r, g, b) / 255.0, vec3(2.2)); }

vec2 toData(vec2 p) { return p + vec2(2.2 * sin(p.y * 0.06 + 0.7), 4.5 * sin(p.x * 0.028 + 1.3) + 1.6 * sin(p.x * 0.071 + 4.0)); }
vec2 toWorld(vec2 u) { vec2 p = u; for (int i = 0; i < 6; i++) p = u - (toData(p) - p); return p; }
float fall(float x) { return (uGrid.x - x) * uFall; }

// A wood is not felled, nor a field broken in, everywhere at once: the change comes over the ground in patches.
// This says how far it has got at one spot.
float ragged(vec2 u) {
  if (uMix <= 0.0) return 0.0;
  if (uMix >= 1.0) return 1.0;
  float n = clamp((vnoise(u * 0.23 + 3.0) * 0.62 + vnoise(u * 0.71 + 9.0) * 0.38 - 0.2) / 0.6, 0.0, 1.0);
  return smoothstep(-0.16, 0.16, uMix * 1.32 - 0.16 - n);
}
vec2 fineUV(vec2 u) { return ((clamp(u, -uMargin, uGrid + uMargin) + uMargin) * 4.0 + 0.5) / uFineSize; }
vec4 fineData(vec2 u) {
  vec2 t = fineUV(u);
  vec4 a = texture(uFine, t);
  if (uMix <= 0.0) return a;
  vec4 b = texture(uFineB, t);
  // The ground itself and the river move evenly; the trees on it go or come patch by patch.
  float crown = mix(a.g, b.g, ragged(u));
  float ground = mix(a.r - a.g * 0.5, b.r - b.g * 0.5, uMix);
  return vec4(ground + crown * 0.5, crown, mix(a.b, b.b, uMix), mix(a.a, b.a, uMix));
}
float heightAt(vec2 p) { return fineData(toData(p)).r + fall(p.x); }
vec2 litAt(vec2 u) {
  vec2 t = fineUV(u);
  vec2 a = texture(uLit, t).rg;
  return uMix <= 0.0 ? a : mix(a, texture(uLitB, t).rg, uMix);
}
// How far a point of the data lies outside the part that is known.
float beyond(vec2 u) { return length(max(max(-u, u - uGrid), 0.0)); }
// The same, negative inside: how far in from the nearest edge of the data.
float edgeway(vec2 u) { float past = beyond(u); return past > 0.0 ? past : -min(min(u.x, u.y), min(uGrid.x - u.x, uGrid.y - u.y)); }
// Where worked land gives way to country nobody has touched: not along the edge of the data, which is a ruled
// line, but along a ragged one that wanders a few cells either side of it.
float wildAt(vec2 u) { return smoothstep(0.0, 4.5, edgeway(u) + 1.2 + (fbm2(u * 0.085 + 33.0) - 0.5) * 9.0 + (vnoise(u * 0.6 + 4.0) - 0.5) * 1.6); }

// The sky in a direction, as the mountain has it (src/mountain/shaders.js, skyColor): from the horizon up to the
// zenith in a square-root blend, below the horizon the far land lost in the air, and the glow round the sun, which
// the air near the horizon carries too. sun: how much of the glow is in it. In linear light, before the exposure.
vec3 skyColour(vec3 d, float sun) {
  float e = d.y;
  vec3 c = mix(sqrt(uHorizon), sqrt(uZenith), pow(clamp(e, 0.0, 1.0), 0.45));
  c = mix(c, sqrt(uBelow), smoothstep(0.0, -0.2, e));
  c *= c;
  float s = max(dot(d, normalize(uSunDir)), 0.0);
  float band = exp(-abs(e - 0.015) * 8.0);
  c += uGlow * (pow(s, 5.0) * 0.5 + pow(s, 40.0) * 0.8) * (0.3 + 0.7 * band) * sun;
  c += uGlow * band * 0.1 * (0.35 + 0.65 * s) * sun;
  return c;
}
// The way the eye looks through a pixel.
vec3 rayAt(vec2 pixel) {
  vec2 ndc = (pixel / uViewport) * 2.0 - 1.0;
  ndc.x -= uShift;
  return normalize(-uCamBack + uCamRight * ndc.x * uTan * uViewport.x / uViewport.y + uCamUp * ndc.y * uTan);
}
// What lies beyond everything drawn.
vec3 backdrop(vec2 pixel) { return skyColour(rayAt(pixel), 1.0); }
// The picture thins out into the air some way beyond the data.
float fadeAt(vec2 p, vec2 u) { return smoothstep(3.0, 25.0, beyond(u) + (fbm(p * 0.07 + 90.0) - 0.5) * 10.0); }

// How much of the sun reaches a point: a walk towards the sun over the height field, with a soft edge.
float sunAt(vec2 p, float h) {
  vec2 dir = normalize(uSun.xz);
  float rise = uSun.y / length(uSun.xz);
  float lit = 1.0, t = 0.12;
  for (int i = 0; i < 30; i++) {
    vec2 q = p + dir * t;
    float clear = h + rise * t + 0.015 - heightAt(q);
    lit = min(lit, 9.0 * clear / t + 0.5);
    if (lit <= 0.0) break;
    t += max(0.14, t * 0.16);
  }
  return clamp(lit, 0.0, 1.0);
}
// Slow shadows of high cloud, so the light is never quite still.
float cloudAt(vec2 p) {
  float c = fbm(p * 0.03 + vec2(uTime * 0.012, uTime * 0.004));
  return 1.0 - 0.3 * smoothstep(0.48, 0.72, c);
}
vec3 light(vec3 albedo, vec3 n, float sun, float open) {
  float d = max(dot(n, uSun), 0.0);
  vec3 ambient = mix(uBounceColor, uSkyColor, n.y * 0.5 + 0.5) * open;
  return albedo * (uSunColor * d * sun + ambient);
}
// Air between the eye and the ground: what lies beyond the place looked at is paler and bluer than what lies before
// it, and the more so the more country lies between. Close in there is too little air to see.
vec3 air(vec3 c, vec3 world) {
  float d = length(uEye - world);
  float far = smoothstep(0.55, 1.9, d / uReach) * smoothstep(40.0, 220.0, d);
  return mix(c, uHaze, far * 0.28);
}
vec3 finish(vec3 c) {
  c *= uExposure;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
// Something that stands in one year and not the other rises out of the ground or goes back into it.
float standing(float state) {
  return state > 0.5 ? smoothstep(0.2, 0.9, uMix) : state < -0.5 ? 1.0 - smoothstep(0.1, 0.8, uMix) : 1.0;
}
`;

export const BACK_VS = HEAD + `
in vec2 aCorner;
void main() { gl_Position = vec4(aCorner, 0.0, 1.0); }
`;

export const BACK_FS = HEAD + COMMON + `
out vec4 outColor;
void main() { outColor = vec4(finish(backdrop(gl_FragCoord.xy)) + (hash21(gl_FragCoord.xy) - 0.5) / 255.0, 1.0); }
`;

// The mountain's country round the valley (skyline.js, baked from the mountain's own terrain by valley/lab/skyline.mjs):
// facets shaded flat, as the mountain draws them, under the valley's light, and the mountain's air over them.
export const SKY_VS = HEAD + `
in vec3 aPosition;
in vec3 aColour;              // the mountain's ground colour, stored as its square root
in float aWet;                // how far from the mountain's river, in cells, signed by side
in vec3 aNormal;              // the rings' smooth normals (none for the massif's patch)
uniform mat4 uSkyProj;
out vec3 vWorld;
out vec3 vColour;
out float vWet;
out vec3 vNormal;
void main() {
  vWorld = aPosition; vColour = aColour * aColour; vWet = aWet; vNormal = aNormal;
  gl_Position = uSkyProj * vec4(aPosition, 1.0);
}
`;

export const SKY_FS = HEAD + COMMON + `
in vec3 vWorld;
in vec3 vColour;
in float vWet;
in vec3 vNormal;
out vec4 outColor;
uniform vec2 uFogs;           // the mountain's air: x per cell beyond the first 136, y its low haze per unit of height
uniform float uLevel0;        // the river's level on the mountain, in its units (340 m)
uniform float uOpen;          // how far from the valley's middle its own picture still covers the ground, in cells
uniform float uFlat;          // 1: shade every facet flat, as the mountain does; 0: smooth near, flat only far off
void main() {
  // (All of it is lit, even what lies under the valley: the valley's picture is drawn over it but not where it lies
  // on the map, and from low down the country under its edge shows below and through its fading margin.)
  float from = length(vWorld.xz - vec2(64.0, 32.0));
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (n.y < 0.0) n = -n;
  vec3 albedo = vColour;
  if (uFlat < 0.5) {
    n = normalize(mix(normalize(vNormal), n, smoothstep(400.0, 1400.0, from)));
    // Near the valley the country is seen close enough to want some grain: the ground mottled, the woods (the
    // darkest of it) in crowns.
    float nearby = 1.0 - smoothstep(350.0, 900.0, from);
    if (nearby > 0.0) {
      // The noise turned off the picture's axes, so nothing of its lattice lines up in rows.
      const mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
      vec2 q = turn * vWorld.xz;
      // The woods by their dark colour (grass is about 0.25, wood 0.07): a soft edge, broken a little, never a sharp
      // contour that would follow the mesh's triangles.
      float luma = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
      float wood = smoothstep(0.17, 0.07, luma + (fbm2(q * 0.05 + 7.0) - 0.5) * 0.05);
      // Grain only as fine as a pixel can hold: finer, it would alias into rows of dashes. Tussock and crowns are two
      // noises at fixed scales, mixed: one noise whose scale followed the woods would race across their edges (its
      // coordinate times a changing scale) and draw a band of fine stripes all along them.
      float pixel = length(fwidth(q));
      float grain = 1.0 - smoothstep(0.35, 0.9, pixel * 0.7);
      float tussock = (1.0 - smoothstep(0.35, 0.9, pixel * 0.45)) * (1.0 - wood), crowns = (1.0 - smoothstep(0.35, 0.9, pixel * 1.6)) * wood;
      albedo *= 1.0 + ((fbm2(q * 0.08 + 3.0) - 0.5) * 0.35 + (vnoise(q * 0.7) - 0.5) * 0.12 * (1.0 + wood) * grain) * nearby;
      vec2 slope = vec2(0.0);
      if (tussock > 0.0) slope += vnoised(q * 0.45).yz * 0.08 * tussock;
      if (crowns > 0.0) slope += vnoised(q * 1.6 + 17.0).yz * 0.35 * crowns;
      slope = transpose(turn) * slope;
      n = normalize(n - vec3(slope.x, 0.0, slope.y) * nearby);
    }
  }
  // The river: the mountain's own, a thin line far off.
  float width = mix(1.6, 7.0, smoothstep(150.0, 1500.0, from));
  float water = (1.0 - smoothstep(width * 0.6, width, abs(vWet))) * smoothstep(uOpen * 0.8, uOpen * 1.3, from);
  vec3 colour = light(albedo, n, 1.0, 1.0);
  vec3 ray = vWorld - uEye;
  float d = length(ray);
  vec3 dir = ray / d;
  // Water: a dark body, the sky in it more the flatter the eye looks along it.
  vec3 body = srgb(58.0, 92.0, 100.0) * (uSkyColor * 1.3 + uSunColor * max(uSun.y, 0.0) * 0.35);
  colour = mix(colour, mix(body, mix(uSkyHigh, uSkyLow, 0.6), 0.12 + 0.6 * pow(1.0 - abs(dir.y), 6.0)), water);
  // The mountain's air (src/mountain/shaders.js, atmosphere): thin close in, low haze that thins with height.
  float du = d / 13.6, eyeUp = uLevel0 + uEye.y / 13.6, k = dir.y * 0.75;
  float low = uFogs.y * 2.5 * exp(-eyeUp * 0.75) * (abs(k) > 1e-4 ? (1.0 - exp(-k * du)) / k : du);
  float amount = 1.0 - exp(-max(du - 10.0, 0.0) * uFogs.x * 13.6 - low);
  vec3 toward = normalize(vec3(dir.x, 0.5 * (dir.y + sqrt(dir.y * dir.y + 0.02)), dir.z));
  colour = mix(colour, mix(uHorizon, skyColour(toward, 0.3), 0.65), clamp(amount, 0.0, 1.0));
  colour = air(colour, vWorld);
  outColor = vec4(finish(colour), 1.0);
}
`;

export const TERRAIN_VS = HEAD + COMMON + `
in vec2 aCell;
uniform mat4 uViewProj;
out vec2 vCell;
out vec3 vWorld;
void main() {
  vCell = aCell;
  vWorld = vec3(aCell.x, heightAt(aCell), aCell.y);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}
`;

export const TERRAIN_FS = HEAD + COMMON + `
in vec2 vCell;
in vec3 vWorld;
out vec4 outColor;
uniform sampler2D uCover;     // nearest: r kind (and 128 hedged, 64 terraced, 32 potatoes, 16 beans on the fallow), g b parcel, a share of ploughland resting
uniform sampler2D uNat;       // smooth: r scrub, g moor, b bare, a marsh
uniform sampler2D uNat2;      // smooth: r grass; read exactly: g b the household that holds the cell
uniform sampler2D uOverlay;   // nearness to paths in r (faint) and a (well worn), g yards, b shadows of buildings
uniform sampler2D uCoverB;    // and the same four a year on
uniform sampler2D uNatB;
uniform sampler2D uNat2B;
uniform sampler2D uOverlayB;
uniform float uLevel;

const int MEADOW = 3, ARABLE = 4;   // the builder sends resting ploughland as ARABLE too

struct Cell { int kind; int parcel; int holder; float own; bool field; bool hedged; bool terraced; bool potato; bool legumes; };
Cell cellAt(sampler2D cover, sampler2D whose, ivec2 c) {
  Cell cell;
  if (c.x < 0 || c.y < 0 || c.x >= int(uGrid.x) || c.y >= int(uGrid.y)) { cell.kind = -1; cell.parcel = 0; cell.holder = 0; cell.own = 0.0; cell.field = false; cell.hedged = false; cell.terraced = false; cell.potato = false; cell.legumes = false; return cell; }
  vec4 t = texelFetch(cover, c, 0), w = texelFetch(whose, c, 0);
  cell.holder = int(w.g * 255.0 + 0.5) + int(w.b * 255.0 + 0.5) * 256;
  int raw = int(t.r * 255.0 + 0.5);
  cell.kind = raw & 15;
  cell.hedged = raw > 127;
  cell.terraced = (raw & 64) != 0; cell.potato = (raw & 32) != 0; cell.legumes = (raw & 16) != 0;
  cell.parcel = int(t.g * 255.0 + 0.5) + int(t.b * 255.0 + 0.5) * 256;
  cell.own = t.a;
  cell.field = cell.parcel > 0 && (cell.kind == MEADOW || cell.kind == ARABLE);
  return cell;
}
// Small lumps of the open hill, for the light to catch: the slope of the lumps, which is all the light needs.
// Each size of lump drops out as a pixel grows too big to show it.
vec2 tussock(vec2 u, float foot) {
  return vnoised(u * 1.1).yz * 1.1 + vnoised(u * 2.7 + 3.1).yz * (0.45 * 2.7 * (1.0 - smoothstep(0.08, 0.2, foot)))
       + vnoised(u * 6.1 + 7.7).yz * (0.2 * 6.1 * (1.0 - smoothstep(0.03, 0.08, foot)));
}

// Crowns of trees, a few to a cell, rounded on top (the root of a noise), and their slope.
vec2 leafy(vec2 u) {
  vec3 a = vnoised(u * 2.4 + 9.0), b = vnoised(u * 5.3 + 1.7);
  return a.yz * (2.4 * 0.5 / sqrt(max(a.x, 0.02))) + b.yz * (0.35 * 5.3);
}

// Each cell of the data stands for a patch of ground round a point of its own, not for a square.
vec2 siteOf(ivec2 c) { return vec2(c) + 0.5 + (vec2(hash21(vec2(c) + 0.17), hash21(vec2(c) + 7.31)) - 0.5) * 0.56; }

// What a strip of ploughland carries late in summer: ripe wheat, barley, oats still green, stubble, turned earth.
vec3 cropColour(float k) {
  return k < 0.28 ? srgb(210.0, 180.0, 116.0) : k < 0.5 ? srgb(196.0, 160.0, 98.0) : k < 0.74 ? srgb(140.0, 156.0, 92.0) : k < 0.9 ? srgb(184.0, 160.0, 114.0) : srgb(146.0, 118.0, 88.0);
}
// Ploughland is a few broad strips to a holding, each holding with its own lie; cell.own is the share that rests.
// A holding keeps a colour of its own, and its strips only vary it, so the valley reads as holdings and not as stripes.
// foot is how much ground one pixel covers, in cells: detail finer than that is left out rather than left to flicker.
vec3 fieldColour(Cell cell, vec2 q, float foot, out float seam) {
  float tone = hash21(vec2(float(cell.parcel), 3.7));
  float tone2 = hash21(vec2(float(cell.parcel), 11.3));
  seam = 1.0;
  vec3 c;
  if (cell.kind == MEADOW) c = mix(srgb(122.0, 148.0, 86.0), srgb(106.0, 134.0, 80.0), tone2);
  else {
    float lie = tone2 * 3.1416;
    float along = dot(q, vec2(cos(lie), sin(lie)));
    float s = along * 0.3 + tone * 7.0 + (vnoise(vec2(along * 0.21, tone * 40.0)) - 0.5) * 0.9;
    float strip = floor(s);
    seam = min(fract(s), 1.0 - fract(s)) / 0.3;
    float k = hash21(vec2(strip, float(cell.parcel) * 0.37 + 1.0));
    float rest = hash21(vec2(strip * 1.7 + 4.0, float(cell.parcel) * 0.91));
    // Resting ground is bare or weedy; where beans and clover are sown on it, it is green.
    if (rest < cell.own) c = cell.legumes ? mix(srgb(122.0, 146.0, 90.0), srgb(138.0, 150.0, 100.0), k) : mix(srgb(156.0, 140.0, 108.0), srgb(140.0, 140.0, 100.0), k);
    else if (cell.potato && k >= 0.34 && k < 0.6) {
      float rows = smoothstep(0.3, 0.7, fract(s * 7.0)) * (1.0 - smoothstep(0.02, 0.06, foot));
      c = mix(srgb(98.0, 126.0, 78.0), srgb(88.0, 112.0, 72.0), rows);   // dark rows of tops
      // In a blight the tops go black and lie down in the rows, a strip at a time.
      float fallen = smoothstep(0.35, 0.65, vnoise(q * 0.9 + float(cell.parcel)) * 0.7 + hash21(vec2(strip, 3.0)) * 0.5);
      c = mix(c, mix(srgb(128.0, 114.0, 84.0), srgb(108.0, 98.0, 76.0), rows * 0.7), uBlight * fallen * 0.85);
    }
    else c = mix(cropColour(tone), cropColour(k), 0.55);
  }
  return c * (0.96 + 0.08 * tone);
}

// The open hill: bent grass, bracken on the lower slopes going rusty, heather in drifts, gorse straggling above the
// wood, and rock wherever it is too steep for anything to hold.
vec3 moorColour(vec2 u, vec3 n, float bareGround, float small) {
  vec3 moor = mix(srgb(134.0, 134.0, 88.0), srgb(108.0, 112.0, 76.0), fbm(u * 0.3 + 40.0));
  moor = mix(moor, srgb(140.0, 108.0, 72.0), smoothstep(0.56, 0.74, fbm2(u * 0.35 + 21.0)) * (1.0 - smoothstep(3.0, 5.5, bareGround)) * 0.45);
  moor = mix(moor, srgb(106.0, 92.0, 94.0), smoothstep(0.52, 0.74, fbm(u * 0.26 + 71.0) + (small - 0.5) * 0.12) * 0.32);
  moor = mix(moor, srgb(146.0, 144.0, 102.0), smoothstep(0.55, 0.75, fbm(u * 0.5 + 7.0)) * 0.35);
  moor = mix(moor, srgb(64.0, 88.0, 56.0), smoothstep(0.62, 0.74, fbm(u * 0.42 + 55.0)) * (1.0 - smoothstep(4.0, 7.5, bareGround)) * 0.7);
  float rock = smoothstep(0.86, 0.62, n.y + (vnoise(u * 1.7 + 30.0) - 0.5) * 0.14);
  moor = mix(moor, mix(srgb(132.0, 130.0, 122.0), srgb(104.0, 102.0, 98.0), smoothstep(0.4, 0.7, vnoise(u * 4.1 + 2.0))), rock * 0.75);
  return moor * (0.86 + 0.12 * small);
}
// Water gathers in the hollows and the grass grows rank and dark there; the spurs between are dry and pale.
vec3 lie(vec3 c, float hollow) {
  float h = clamp(hollow * 1.2, -1.0, 1.0);
  c = mix(c, c * vec3(0.84, 0.94, 0.84), max(h, 0.0) * 0.55);
  return mix(c, c * vec3(1.1, 1.07, 0.96), max(-h, 0.0) * 0.45);
}

// Country as nobody has touched it: rough grass and scrub below, moor above.
vec3 untouchedColour(vec2 u, vec3 n, float bareGround, float hollow) {
  float big = fbm(u * 0.9), small = vnoise(u * 3.1);
  vec3 grass = mix(srgb(126.0, 150.0, 88.0), srgb(104.0, 132.0, 78.0), big);
  vec3 scrub = mix(srgb(98.0, 118.0, 72.0), srgb(74.0, 96.0, 58.0), small * 0.6 + big * 0.4);
  vec3 c = mix(mix(scrub, grass, smoothstep(0.45, 0.7, big)), moorColour(u, n, bareGround, small), smoothstep(3.0, 3.9, bareGround + (fbm(u * 0.3 + 12.0) - 0.5) * 0.9));
  return lie(c * (0.94 + 0.12 * vnoise(u * 7.0)), hollow);
}

// The colour of the ground in one year, before paths, trees and light.
vec3 groundColour(sampler2D cover, sampler2D nat, sampler2D nat2, vec2 u, vec2 q, ivec2 base, ivec2 home, vec2 homeSite, vec3 n, float bareGround, float wild, float foot, float rise, float hollow) {
  // Most of what lies round the valley is country nobody has touched; nothing of the data shows there.
  if (wild > 0.999) return untouchedColour(u, n, bareGround, hollow);
  Cell cell = cellAt(cover, nat2, home);
  vec3 albedo;
  if (cell.field) {
    float seam;
    albedo = fieldColour(cell, q, foot, seam);
    float edge = 1e9, hedge = 1e9;
    // Lines between holdings are only looked for where they can still be seen.
    if (foot < 0.14) for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
      ivec2 c = base + ivec2(i, j);
      if (c == home) continue;
      Cell other = cellAt(cover, nat2, c);
      // One household's plots run into each other; a line is drawn only where the land changes hands or ends.
      if (other.field && other.holder == cell.holder) continue;
      vec2 s = siteOf(c);
      float d = dot(0.5 * (homeSite + s) - q, normalize(s - homeSite));
      edge = min(edge, d);
      if (other.holder != cell.holder && other.parcel > 0 && (cell.hedged || other.hedged)) hedge = min(hedge, d);
    }
    albedo *= 0.9 + 0.2 * fbm(u * 1.6 + 9.0);
    // Close to, the furrow between strips and the balk of rough grass where one holding meets another show as lines;
    // from far off they are finer than a pixel and only the colours of the holdings are left.
    float near = 1.0 - smoothstep(0.035, 0.08, foot);
    albedo = mix(albedo, albedo * 0.94, (1.0 - smoothstep(0.02, 0.07 + foot, seam)) * near);
    vec3 balk = mix(albedo, srgb(124.0, 136.0, 88.0), 0.35) * 0.9;
    albedo = mix(albedo, balk, (1.0 - smoothstep(0.008, 0.024 + foot * 0.6, edge)) * near * (cell.kind == MEADOW ? 0.25 : 0.4));
    // Walls of dry stone along the hill, one above another.
    if (cell.terraced) {
      float t = bareGround / 0.16 + (vnoise(q * 0.6 + 3.0) - 0.5) * 0.3, wide = rise / 0.16;
      float steep = 1.0 - smoothstep(0.972, 0.994, n.y);
      // The riser below each step is grown over and lies in its own shade; the wall along its top catches the light.
      float f = fract(t), riser = (1.0 - smoothstep(0.0, 0.22 + wide, f)) * (1.0 - smoothstep(0.3, 0.7, wide));
      float wall = (1.0 - smoothstep(0.0, 0.05 + wide, 1.0 - f)) * (1.0 - smoothstep(0.15, 0.4, wide));
      albedo = mix(albedo, mix(albedo, srgb(112.0, 128.0, 84.0), 0.45) * 0.85, riser * steep * 0.6);
      albedo = mix(albedo, srgb(168.0, 160.0, 140.0), wall * steep * 0.35);
    }
    // A hedge is a broken line of bushes, not a ruled one. From far off it is a darker seam between fields, no more.
    float bushes = smoothstep(0.3, 0.5, vnoise(q * 2.6 + 8.0)) * (0.75 + 0.25 * vnoise(q * 9.0));
    float hedgeLine = (1.0 - smoothstep(0.02 + foot * 0.3, 0.06 + foot * 0.8, hedge)) * bushes;
    albedo = mix(albedo, mix(srgb(62.0, 88.0, 52.0), srgb(84.0, 104.0, 60.0), vnoise(q * 5.0)), hedgeLine * mix(0.85, 0.3, smoothstep(0.03, 0.1, foot)) * (1.0 - smoothstep(0.1, 0.135, foot)));
  } else {
    vec2 w = u + (vec2(fbm(u * 0.33), fbm(u * 0.33 + 17.3)) - 0.5) * 1.7 + (vec2(vnoise(u * 1.9), vnoise(u * 1.9 + 5.1)) - 0.5) * 0.3;
    vec4 a = textureLod(nat, w / uGrid, 0.0), b = textureLod(nat2, w / uGrid, 0.0);
    float big = fbm(u * 0.9), small = vnoise(u * 3.1);
    vec3 grass = mix(srgb(126.0, 150.0, 88.0), srgb(104.0, 132.0, 78.0), big);
    vec3 scrub = mix(srgb(98.0, 118.0, 72.0), srgb(74.0, 96.0, 58.0), small * 0.6 + big * 0.4);
    vec3 moor = moorColour(u, n, bareGround, small);
    vec3 gravel = mix(srgb(200.0, 190.0, 162.0), srgb(180.0, 172.0, 150.0), small);
    vec3 scar = mix(srgb(168.0, 134.0, 100.0), srgb(146.0, 136.0, 124.0), big);
    vec3 bare = mix(gravel, scar, smoothstep(0.35, 0.7, bareGround));
    vec3 marsh = mix(srgb(98.0, 124.0, 90.0), srgb(70.0, 96.0, 90.0), smoothstep(0.45, 0.7, vnoise(u * 2.3)));
    float wScrub = pow(a.r, 5.0), wMoor = pow(a.g, 5.0), wBare = pow(a.b, 5.0), wMarsh = pow(a.a, 5.0), wGrass = pow(b.r, 5.0), wRest = 0.0004;
    albedo = (scrub * (wScrub + wRest) + moor * wMoor + bare * wBare + marsh * wMarsh + grass * wGrass) / (wScrub + wRest + wMoor + wBare + wMarsh + wGrass);
    albedo = lie(albedo * (0.94 + 0.12 * vnoise(u * 7.0)), hollow * (1.0 - wBare));
  }
  // Beyond the data, and in a ragged margin within it, the country is as nobody has touched it.
  if (wild > 0.0) albedo = mix(albedo, untouchedColour(u, n, bareGround, hollow), wild);
  return albedo;
}

void main() {
  vec2 p = vCell, u = toData(p);
  float fade = fadeAt(p, u);
  if (fade > 0.995) discard;
  vec4 fine = fineData(u);
  float h = fine.r + fall(p.x);
  float bareGround = fine.r - fine.g * 0.5;
  float e = 0.3;
  float east = heightAt(p + vec2(e, 0.0)), west = heightAt(p - vec2(e, 0.0)), south = heightAt(p + vec2(0.0, e)), north = heightAt(p - vec2(0.0, e));
  vec3 n = normalize(vec3(west - east, 2.0 * e, north - south));
  // How the ground bends here: above nought in a hollow, below it on a spur or a ridge.
  float hollow = (east + west + south + north - 4.0 * h) / (e * e);
  float wild = wildAt(u);

  // Worked land and the paths through it share one gentle wander. Out in the untouched country there is neither.
  vec2 q = u;
  ivec2 base = ivec2(floor(u)), home = base; vec2 homeSite = u;
  if (wild < 0.999) {
    q = u + (vec2(fbm(u * 0.1 + 5.0), fbm(u * 0.1 + 23.0)) - 0.5) * 2.6 + (vec2(vnoise(u * 1.3 + 2.0), vnoise(u * 1.3 + 14.0)) - 0.5) * 0.22;
    base = ivec2(floor(q));
    float nearest = 1e9;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      ivec2 c = base + ivec2(i, j);
      vec2 s = siteOf(c);
      float d = dot(q - s, q - s);
      if (d < nearest) { nearest = d; home = c; homeSite = s; }
    }
  }
  // One year's ground, the next year's, or the ragged line between them.
  float turn = ragged(u);
  float foot = length(fwidth(u)), rise = fwidth(bareGround);
  vec3 albedo = vec3(0.0);
  if (turn < 1.0) albedo = groundColour(uCover, uNat, uNat2, u, q, base, home, homeSite, n, bareGround, wild, foot, rise, hollow);
  if (turn > 0.0) {
    vec3 next = groundColour(uCoverB, uNatB, uNat2B, u, q, base, home, homeSite, n, bareGround, wild, foot, rise, hollow);
    albedo = turn < 1.0 ? mix(albedo, next, turn) : next;
  }

  // Damp ground by the water.
  float bank = 1.0 - smoothstep(0.45, 1.3, fine.b);
  albedo = mix(albedo, albedo * vec3(0.82, 0.9, 0.8), bank * 0.5);

  // Paths and yards are worn into whatever lies there; trees close over them.
  vec4 flat0 = texture(uOverlay, u / uGrid), worn0 = texture(uOverlay, q / uGrid);
  vec4 flat1 = texture(uOverlayB, u / uGrid), worn1 = texture(uOverlayB, q / uGrid);
  vec3 over = mix(flat0, flat1, uMix).rgb * (1.0 - wild);
  vec4 worn = mix(worn0, worn1, uMix);
  float faint = (1.0 - worn.r) * 0.5, plain = (1.0 - worn.a) * 0.5;      // distance to the nearest path of each sort, in cells
  float trodden = max(0.7 * (1.0 - smoothstep(0.045, 0.1, faint)), 1.0 - smoothstep(0.075, 0.15, plain)) * (1.0 - wild);
  float canopy = fine.g;
  float wood = smoothstep(0.06, 0.32, canopy);
  albedo = mix(albedo, srgb(166.0, 156.0, 118.0), smoothstep(0.2, 0.6, over.g) * 0.5);
  albedo = mix(albedo, srgb(190.0, 176.0, 140.0), trodden * 0.75);
  float crown = vnoise(u * 1.7 + 3.0) * 0.55 + vnoise(u * 4.3) * 0.25 + canopy * 0.25;
  vec3 leaves = mix(srgb(34.0, 64.0, 44.0), srgb(84.0, 112.0, 60.0), crown);
  leaves = mix(leaves, srgb(36.0, 66.0, 58.0), smoothstep(1.6, 4.5, fine.r) * 0.6);
  albedo = mix(albedo, leaves, wood * (1.0 - 0.3 * trodden));
  // A dry summer burns grass and hill to straw and ripens the corn early; the woods only dull. A wet or cold one
  // keeps everything dark and green.
  if (uDry > 0.0 || uLush > 0.0) {
    float green = clamp((albedo.g - max(albedo.r, albedo.b)) * 8.0 + 0.25, 0.0, 1.0);
    float l = dot(albedo, vec3(0.3, 0.55, 0.15));
    albedo = mix(albedo, l * vec3(1.32, 1.0, 0.52), uDry * (0.2 + 0.45 * green) * (1.0 - 0.75 * wood));
    albedo = mix(albedo, albedo * vec3(0.84, 0.96, 0.84), uLush * 0.55);
  }

  // Light. The open hill is rougher than the height field can hold: tussock, sheep tracks, outcrops. That roughness
  // is only in how the light falls, and it fades out where a pixel covers more ground than it could show.
  // A wood seen from above is a press of crowns, each catching the sun on one side; that too is only in the light.
  float rough = smoothstep(0.3, 1.4, bareGround) * (1.0 - wood) * (1.0 - smoothstep(0.3, 0.6, foot));
  float crowns = wood * (1.0 - smoothstep(0.06, 0.16, foot));
  vec3 lightN = n;
  if (rough > 0.0) { vec2 g = tussock(u, foot); lightN = normalize(n - vec3(g.x, 0.0, g.y) * 0.075 * rough); }
  if (crowns > 0.0) { vec2 g = leafy(u); lightN = normalize(lightN - vec3(g.x, 0.0, g.y) * 0.16 * crowns); }
  vec2 lit = litAt(u);
  float open = lit.g;
  float sun = lit.r * cloudAt(p) * (1.0 - 0.5 * over.b * (1.0 - wood));
  vec3 colour = light(albedo, lightN, sun, open);
  colour += albedo * uSunColor * wood * sun * pow(max(dot(n, uSun), 0.0), 3.0) * 0.12;
  // A fire among the houses lights the yards round them.
  colour += vec3(2.6, 0.9, 0.2) * uFire * over.g * (0.55 + 0.45 * vnoise(u * 3.0 + vec2(uTime * 5.0, -uTime * 3.0)));
  // After dark the lamps in the windows fall a little way out across the yards.
  colour += vec3(1.0, 0.62, 0.3) * 0.045 * uWindows * over.g;
  // Ground under water looks darker and cooler from above.
  float under = smoothstep(0.0, 0.05, uLevel + fall(p.x) - h) * (1.0 - fine.a * smoothstep(-0.03, -0.012, bareGround));      // not behind a bank
  colour = mix(colour, colour * vec3(0.55, 0.7, 0.75), under);
  colour = air(colour, vWorld);
  // The mountain's country (skyline.js) shows through as the valley's own picture thins out.
  outColor = vec4(finish(colour), 1.0 - fade);
}
`;

export const WATER_VS = HEAD + COMMON + `
in vec2 aCell;
uniform mat4 uViewProj;
uniform float uLevel;
out vec2 vCell;
out vec3 vWorld;
void main() {
  vCell = aCell;
  vWorld = vec3(aCell.x, uLevel + fall(aCell.x), aCell.y);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}
`;

export const WATER_FS = HEAD + COMMON + `
in vec2 vCell;
in vec3 vWorld;
out vec4 outColor;
uniform float uLevel;
uniform float uFlood;
uniform float uRise;          // how far the river stands above its ordinary level
void main() {
  vec2 u = toData(vCell);
  vec4 fine = fineData(u);
  float depth = uLevel - fine.r;
  // Behind a bank that holds, the river's rise does not show; the river itself and its own bed are never behind one.
  float open = 1.0 - fine.a * uFlood * smoothstep(-0.03, -0.012, fine.r);      // a pool behind the bank keeps its water
  if (depth <= 0.0 || open <= 0.01) discard;
  float fade = fadeAt(vCell, u);
  // In a flood the river keeps its current in its own bed; over the fields it is a still sheet, shallow, with the sky in
  // it and the drowned ground showing through.
  float over = uRise > 0.0 ? smoothstep(-0.004, 0.012, uRise - depth) : 0.0;
  vec2 flow = vec2(uTime * 0.22 * (1.0 + uFlood * 0.8) * (1.0 - 0.85 * over), 0.0);
  float n1 = vnoise(u * 2.6 - flow), n2 = vnoise(u * 5.3 + vec2(5.2, 1.3) - flow * 1.6);
  float ripple = mix(1.0, 0.25, over);
  vec3 n = normalize(vec3(((n1 - 0.5) * 0.14 + (n2 - 0.5) * 0.08) * ripple, 1.0, (n2 - 0.5) * 0.14 * ripple));
  vec3 v = normalize(uEye - vWorld);
  float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 body = mix(srgb(124.0, 164.0, 150.0), srgb(52.0, 100.0, 114.0), smoothstep(0.0, 0.06, depth));
  // Silt: the current is the colour of the hills it has carried off, in slow drifting clouds; it spills out over the
  // fields beside the bed and clears further off, where the sheet lies still.
  float murk = vnoise(u * 0.8 - flow * 0.5) * 0.6 + vnoise(u * 2.1 + 7.0 - flow * 0.8) * 0.4;
  vec3 silt = mix(srgb(140.0, 120.0, 88.0), srgb(112.0, 98.0, 76.0), smoothstep(0.35, 0.75, murk));
  float spill = (1.0 - smoothstep(0.0, 0.035, uRise - depth + (murk - 0.5) * 0.03)) * over;
  vec3 sheet = mix(srgb(138.0, 136.0, 112.0), silt, spill * 0.8);
  body = mix(body, mix(silt, sheet, over), uFlood * mix(0.78, 0.6, over));
  float sun = litAt(u).r * cloudAt(vCell);
  vec3 colour = body * (uSunColor * max(uSun.y, 0.0) * sun * 1.1 + uSkyColor * 1.3);
  vec3 sky = mix(uSkyHigh, uSkyLow, pow(1.0 - max(v.y, 0.0), 3.0));
  colour = mix(colour, sky, fresnel * mix(0.7, 0.8, over) + 0.08);
  float glint = pow(max(dot(reflect(-v, n), uSun), 0.0), mix(140.0, 400.0, over)) * sun;
  colour += uSunColor * glint * mix(0.9, 1.4, over);
  // A thin pale line of drift where the sheet ends on the ground.
  colour = mix(colour, srgb(196.0, 186.0, 160.0), uFlood * over * (1.0 - smoothstep(0.0015, 0.005, depth)) * 0.5);
  colour = air(colour, vWorld);
  float alpha = smoothstep(0.0, 0.012, depth) * mix(0.55, 0.92, smoothstep(0.0, 0.06, depth));
  alpha *= mix(1.0, mix(0.55, 0.8, smoothstep(0.0, 0.05, depth)), over);
  outColor = vec4(finish(colour), alpha * (1.0 - fade) * open);
}
`;

export const PROP_VS = HEAD + COMMON + `
in vec3 aPosition;
in vec3 aNormal;
in vec3 aColour;
in float aState;              // 0 stands in both years, 1 only in the second, -1 only in the first
in float aBase;               // the ground the building stands on, raised by 1000 on a dwelling (build.js LAMP)
uniform mat4 uViewProj;
out vec3 vWorld;
out vec3 vNormal;
out vec3 vColour;
out float vUp;                // height above that ground
out float vLamp;              // 1 on a dwelling, where a window can be lit
void main() {
  vWorld = vec3(aPosition.x, aPosition.y + fall(aPosition.x) - (1.0 - standing(aState)) * 0.95, aPosition.z);
  vNormal = aNormal;
  vColour = aColour;
  vLamp = step(500.0, aBase);
  vUp = aPosition.y - (aBase - vLamp * 1000.0);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}
`;

export const PROP_FS = HEAD + COMMON + `
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColour;
in float vUp;
in float vLamp;
out vec4 outColor;
void main() {
  float sun = max(litAt(toData(vWorld.xz)).r, 0.25) * cloudAt(vWorld.xz);
  vec3 albedo = pow(vColour, vec3(2.2));
  vec3 colour = light(albedo, normalize(vNormal), sun, 0.9);
  colour += albedo * vec3(2.2, 0.8, 0.2) * uFire * (0.6 + 0.4 * vnoise(vWorld.xz * 4.0 + uTime * 6.0));
  // After dark a lamp in the window: a house is lit while the hour's share of lit houses is above its own mark
  // (the mountain's farms go dark the same way). Small panes low in the walls, a couple to a side.
  if (uWindows > 0.0 && vLamp > 0.5) {
    vec3 nn = normalize(vNormal);
    float mark = hash21(floor(vWorld.xz * 0.8) + 0.37) * 0.95;
    float on = smoothstep(mark, mark + 0.04, uWindows) * (1.0 - smoothstep(0.25, 0.4, abs(nn.y)));
    if (on > 0.0) {
      float along = dot(vWorld.xz, vec2(-nn.z, nn.x)) * 4.0;
      float pane = smoothstep(0.36, 0.41, fract(along)) * (1.0 - smoothstep(0.6, 0.65, fract(along))) * smoothstep(0.055, 0.07, vUp) * (1.0 - smoothstep(0.13, 0.145, vUp));
      colour += vec3(1.6, 0.95, 0.42) * pane * on * (0.7 + 0.3 * hash21(floor(vec2(along, 3.0))));
    }
  }
  outColor = vec4(finish(air(colour, vWorld)), 1.0);
}
`;

// Smoke from the hearths: a few soft puffs over each roof, drifting off down the wind.
export const SMOKE_VS = HEAD + COMMON + `
in vec3 aOrigin;
in vec2 aCorner;
in float aPhase;
in float aState;
uniform mat4 uViewProj;
uniform vec3 uRight;
uniform vec3 uUp;
out vec2 vCorner;
out float vAlpha;
void main() {
  float t = fract(uTime * 0.085 + aPhase);
  vec3 at = aOrigin + vec3(0.0, fall(aOrigin.x), 0.0);
  at += vec3(0.0, t * (0.95 + uFire), 0.0) + vec3(0.9, 0.0, 0.3) * t * t * 1.5;
  at += vec3(sin(uTime * 0.7 + aPhase * 40.0), 0.0, cos(uTime * 0.5 + aPhase * 31.0)) * 0.06 * t;
  float size = (0.08 + 0.34 * t) * (1.0 + 1.6 * uFire);
  at += (uRight * aCorner.x + uUp * aCorner.y) * size;
  vCorner = aCorner;
  vAlpha = standing(aState) * smoothstep(0.0, 0.1, t) * pow(1.0 - t, 1.3) * (0.62 + 0.3 * uFire);
  gl_Position = uViewProj * vec4(at, 1.0);
}
`;

export const SMOKE_FS = HEAD + COMMON + `
in vec2 vCorner;
in float vAlpha;
out vec4 outColor;
void main() {
  float a = vAlpha * smoothstep(1.0, 0.15, length(vCorner));
  if (a < 0.004) discard;
  vec3 body = mix(vec3(0.8, 0.79, 0.76), vec3(0.2, 0.16, 0.14), uFire * 0.75);
  vec3 colour = body * (uSkyColor * 1.6 + uSunColor * 0.42) + vec3(1.6, 0.5, 0.1) * uFire * 0.25;
  outColor = vec4(finish(colour), a);
}
`;

// Sun and openness for every fine point of one year, drawn into a texture when that year is first needed.
export const LIT_FS = HEAD + COMMON + `
out vec4 outColor;
void main() {
  vec2 u = (gl_FragCoord.xy - 0.5) / 4.0 - uMargin;
  vec2 p = toWorld(u);
  float h = heightAt(p);
  float open = 1.0;
  for (int i = 0; i < 6; i++) {
    float angle = float(i) * 1.047 + 0.4;
    float radius = i < 3 ? 0.7 : 1.9;
    float other = heightAt(p + vec2(cos(angle), sin(angle)) * radius);
    open -= clamp((other - h) / radius, 0.0, 1.0) * 0.16;
  }
  outColor = vec4(sunAt(p, h), clamp(open, 0.35, 1.0), 0.0, 1.0);
}
`;
