// Page transitions through black. A classic script in every page's <head>, so it runs before the first paint:
// a page reached through a transition starts black (html.veil-hold, see veil.css) and opens once it is ready, and
// the mountain calls g3veil.leave() to close the current page into black, with an effect drawn from the camp being
// left, before it navigates. The black hides the moment one heavy page is torn down and the next one starts.
(() => {
  const root = document.documentElement;
  root.classList.add('js');
  const KEY = 'g3-veil';
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (x, low = 0, high = 1) => Math.min(high, Math.max(low, x));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const easeInOut = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const rgb = (c, alpha = 1) => 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + alpha + ')';

  // Each effect draws the cover at p: 0 is fully open, 1 is black. Leaving runs p from 0 to 1, arriving from 1 to 0.
  // [leave, arrive] durations in milliseconds.
  const effects = {
    fade: { time: [280, 360], draw() {} },

    // A lens diaphragm: seven blades close around a heptagonal opening that turns as it shrinks.
    iris: {
      time: [760, 900],
      draw(c, w, h, p, scale) {
        const n = 7, cx = w / 2, cy = h / 2, reach = Math.hypot(w, h) / 2 * 1.04;
        const r = reach * (1 - p), turn = -Math.PI / 2 + p * 2 * Math.PI / n * .7;
        const R = r / Math.cos(Math.PI / n), far = reach * 3;
        const vignette = c.createRadialGradient(cx, cy, r * .5, cx, cy, Math.max(1, r));
        vignette.addColorStop(0, 'rgba(0,0,0,0)');
        vignette.addColorStop(1, 'rgba(0,0,0,' + (.45 * smooth(0, .4, p)) + ')');
        c.fillStyle = vignette;
        c.fillRect(0, 0, w, h);
        const corner = k => { const a = turn + (2 * k - 1) * Math.PI / n; return [cx + R * Math.cos(a), cy + R * Math.sin(a)]; };
        for (let k = 0; k < n; k++) {
          // Blade k shows between its own edge's ray and the previous blade's ray, so the overlaps spiral evenly.
          const phi = turn + 2 * k * Math.PI / n, nx = Math.cos(phi), ny = Math.sin(phi);
          const t = [-ny, nx], back = [-Math.sin(phi - 2 * Math.PI / n), Math.cos(phi - 2 * Math.PI / n)];
          const a = corner(k), b = corner(k + 1);
          c.beginPath();
          c.moveTo(a[0], a[1]);
          c.lineTo(b[0], b[1]);
          c.lineTo(b[0] + t[0] * far, b[1] + t[1] * far);
          c.lineTo(a[0] + back[0] * far, a[1] + back[1] * far);
          c.closePath();
          const sheen = c.createLinearGradient(cx + nx * r, cy + ny * r, cx + nx * (r + reach * .9), cy + ny * (r + reach * .9));
          sheen.addColorStop(0, '#36373c');
          sheen.addColorStop(.1, '#1d1e22');
          sheen.addColorStop(1, '#09090b');
          c.fillStyle = sheen;
          c.fill();
          c.lineWidth = scale;
          c.strokeStyle = 'rgba(255,255,255,.2)';
          c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
          const seam = c.createLinearGradient(b[0], b[1], b[0] + t[0] * reach * .7, b[1] + t[1] * reach * .7);
          seam.addColorStop(0, 'rgba(255,255,255,.13)');
          seam.addColorStop(1, 'rgba(255,255,255,0)');
          c.strokeStyle = seam;
          c.beginPath(); c.moveTo(b[0], b[1]); c.lineTo(b[0] + t[0] * reach, b[1] + t[1] * reach); c.stroke();
        }
      }
    },

    // A tent door: the zip runs from the floor to the ridge and the two flaps fold away; leaving zips it shut.
    tent: {
      time: [820, 1000],
      draw(c, w, h, p, scale) {
        const o = 1 - p, open = easeInOut(clamp(o / .85));
        const apex = h * (1.02 - 1.75 * open), spread = w * 1.3 * open;
        const half = y => y <= apex ? 0 : spread * Math.pow((y - apex) / (h - apex), .8);
        const steps = 28, edge = [];
        for (let i = 0; i <= steps; i++) { const y = i / steps * h; edge.push([w / 2 - half(y), y]); }
        const flap = () => {
          c.beginPath();
          c.moveTo(-2, -2);
          edge.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.lineTo(x, y - 2));
          c.lineTo(edge.at(-1)[0], h + 2);
          c.lineTo(-2, h + 2);
          c.closePath();
          // Folds bunch towards the side as the flap is drawn back.
          const width = Math.max(w * .14, w / 2 - half(h * .55));
          const folds = c.createLinearGradient(0, 0, width, 0);
          for (let i = 0; i <= 12; i++) folds.addColorStop(i / 12, i === 12 ? '#4c2a19' : i % 2 ? '#3f2115' : '#28130b');
          c.fillStyle = folds;
          c.fill();
          // Light from outside along the open edge, and the zip's teeth just inside it.
          c.lineJoin = 'round';
          c.beginPath();
          edge.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
          c.strokeStyle = 'rgba(255,170,100,.14)'; c.lineWidth = 9 * scale; c.stroke();
          c.strokeStyle = 'rgba(255,200,150,.6)'; c.lineWidth = scale; c.stroke();
          c.save();
          c.translate(-3 * scale, 0);
          c.setLineDash([2 * scale, 3 * scale]);
          c.strokeStyle = 'rgba(18,8,4,.85)'; c.lineWidth = 2 * scale; c.stroke();
          c.restore();
        };
        flap();
        c.save(); c.translate(w, 0); c.scale(-1, 1); flap(); c.restore();
        // While the door is shut, a thread of light shows through the zip.
        if (o < .12) {
          const glow = c.createLinearGradient(0, 0, 0, h);
          glow.addColorStop(0, 'rgba(255,190,120,0)');
          glow.addColorStop(.6, 'rgba(255,190,120,' + (.5 * (1 - o / .12) * (1 - smooth(.9, 1, p))) + ')');
          glow.addColorStop(1, 'rgba(255,190,120,.1)');
          c.fillStyle = glow;
          c.fillRect(w / 2 - scale, 0, 2 * scale, h);
        }
      }
    },

    // Dusk over a valley: ridge after ridge rises from the foot of the window, each nearer and darker than the last,
    // and night comes down over them. Arriving, the hills sink away and open onto the page.
    ridges: {
      time: [900, 1060],
      draw(c, w, h, p) {
        // Far ridges stand highest and palest, in the haze; each nearer one lower, darker, and rougher. A ridge is a
        // line of straight runs between peaks and saddles, like the mountain's own low facets.
        const layers = 5, hash = (i, k) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
        for (let i = 0; i < layers; i++) {
          const rise = easeInOut(clamp(p * 1.45 - i * .11));
          if (rise <= 0) continue;
          const top = h * (.16 + .15 * i), amp = h * (.06 + .035 * i), runs = 7 + i * 2;
          const base = h + amp * 1.2 + (top - h - amp * 1.2) * rise;
          c.beginPath();
          c.moveTo(-2, h + 2);
          for (let k = 0; k <= runs; k++) c.lineTo(k / runs * w + (k && k < runs ? (hash(i, k + 9) - .5) * w / runs * .6 : 0), base - amp * (k % 2 ? .55 + .45 * hash(i, k) : .1 + .3 * hash(i, k)));
          c.lineTo(w + 2, h + 2);
          c.closePath();
          c.fillStyle = rgb(mix([74, 86, 106], [7, 9, 13], i / (layers - 1)));
          c.fill();
        }
      }
    },

    // The page dissolves into points of light that swell and go dark, outward from where it was touched.
    points: {
      time: [780, 920],
      draw(c, w, h, p, scale, origin) {
        const size = Math.max(w, h) / 30, row = size * .866;
        const ox = origin[0] * w, oy = origin[1] * h;
        const reach = Math.max(Math.hypot(ox, oy), Math.hypot(w - ox, oy), Math.hypot(ox, h - oy), Math.hypot(w - ox, h - oy));
        const buckets = Array.from({ length: 9 }, () => []);
        for (let j = -1; j * row < h + row; j++) {
          const y = j * row;
          for (let x = j % 2 ? -size / 2 : -size; x < w + size; x += size) {
            const q = clamp(p * 1.8 - Math.hypot(x - ox, y - oy) / reach * .8);
            if (q > 0) buckets[Math.round(smooth(.08, .6, q) * 8)].push(x, y, size * .62 * Math.pow(q, 1.3));
          }
        }
        buckets.forEach((dots, i) => {
          if (!dots.length) return;
          c.fillStyle = rgb(mix([255, 207, 125], [0, 0, 0], i / 8));
          c.beginPath();
          for (let k = 0; k < dots.length; k += 3) { c.moveTo(dots[k] + dots[k + 2], dots[k + 1]); c.arc(dots[k], dots[k + 1], dots[k + 2], 0, 2 * Math.PI); }
          c.fill();
        });
      }
    },

    // A geode closing: nine shards of rock, no two alike, draw together round a last gap of gold light.
    geode: {
      time: [860, 980],
      draw(c, w, h, p, scale) {
        const n = 9, cx = w / 2, cy = h / 2, reach = Math.hypot(w, h) / 2 * 1.06, r = reach * (1 - easeInOut(p)), far = reach * 3;
        const chance = k => { const s = Math.sin(k * 127.1 + 3.7) * 43758.5453; return s - Math.floor(s); };
        const corners = Array.from({ length: n }, (_, k) => {
          const a = (k + chance(k) * .55) / n * 2 * Math.PI + p * .6, d = r * (.7 + .55 * chance(k + 20));
          return { a, x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d };
        });
        // The light the stone closes over.
        const light = smooth(.3, .8, p) * (1 - smooth(.9, 1, p));
        if (light > 0) {
          const glow = c.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, r * 1.5 + reach * .1));
          glow.addColorStop(0, 'rgba(255,207,125,' + (.5 * light) + ')');
          glow.addColorStop(1, 'rgba(255,207,125,0)');
          c.fillStyle = glow;
          c.fillRect(0, 0, w, h);
        }
        corners.forEach((a, k) => {
          const b = corners[(k + 1) % n], middle = (a.a + (b.a < a.a ? b.a + 2 * Math.PI : b.a)) / 2;
          c.beginPath();
          c.moveTo(a.x, a.y);
          c.lineTo(b.x, b.y);
          c.lineTo(cx + Math.cos(b.a) * far, cy + Math.sin(b.a) * far);
          c.lineTo(cx + Math.cos(a.a) * far, cy + Math.sin(a.a) * far);
          c.closePath();
          const facet = c.createLinearGradient(cx + Math.cos(middle) * r, cy + Math.sin(middle) * r, cx + Math.cos(middle) * (r + reach * .8), cy + Math.sin(middle) * (r + reach * .8));
          facet.addColorStop(0, k % 2 ? '#30345f' : '#252a4e');
          facet.addColorStop(.22, '#15183a');
          facet.addColorStop(1, '#05060f');
          c.fillStyle = facet;
          c.fill();
          c.lineWidth = 1.5 * scale;
          c.strokeStyle = 'rgba(255,207,125,' + (.6 * smooth(0, .25, p)) + ')';
          c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
          c.lineWidth = scale;
          c.strokeStyle = 'rgba(127,224,216,.14)';
          c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(cx + Math.cos(a.a) * far, cy + Math.sin(a.a) * far); c.stroke();
        });
      }
    },

    // An eclipse: the sky goes dark as the moon's disc slides to the middle of it, a ring of light round its limb,
    // one last bead, then nothing.
    eclipse: {
      time: [950, 1050],
      draw(c, w, h, p, scale) {
        const cx = w / 2, cy = h / 2, radius = Math.min(w, h) * .2, slide = 1 - easeInOut(smooth(0, .72, p));
        const x = cx + slide * w * .62, y = cy - slide * h * .5;
        c.fillStyle = 'rgba(2,3,10,' + smooth(0, .75, p) + ')';
        c.fillRect(0, 0, w, h);
        const ring = smooth(.3, .7, p) * (1 - smooth(.86, 1, p));
        if (ring > 0) {
          const corona = c.createRadialGradient(x, y, radius * .96, x, y, radius * 2.5);
          corona.addColorStop(0, 'rgba(232,240,255,' + (.9 * ring) + ')');
          corona.addColorStop(.1, 'rgba(160,186,255,' + (.42 * ring) + ')');
          corona.addColorStop(1, 'rgba(120,150,255,0)');
          c.fillStyle = corona;
          c.beginPath(); c.arc(x, y, radius * 2.5, 0, 2 * Math.PI); c.fill();
          // The diamond ring: the last of the light, low on the limb the disc came from.
          const bead = (1 - smooth(.62, .86, p)) * ring, bx = x + Math.cos(-.75) * radius, by = y + Math.sin(-.75) * radius;
          const spark = c.createRadialGradient(bx, by, 0, bx, by, radius * .5);
          spark.addColorStop(0, 'rgba(255,244,220,' + bead + ')');
          spark.addColorStop(.25, 'rgba(255,207,125,' + (.5 * bead) + ')');
          spark.addColorStop(1, 'rgba(255,207,125,0)');
          c.fillStyle = spark;
          c.beginPath(); c.arc(bx, by, radius * .5, 0, 2 * Math.PI); c.fill();
        }
        c.fillStyle = '#000';
        c.beginPath(); c.arc(x, y, radius, 0, 2 * Math.PI); c.fill();
        c.lineWidth = scale;
        c.strokeStyle = 'rgba(200,215,255,' + (.25 * ring) + ')';
        c.beginPath(); c.arc(x, y, radius, 0, 2 * Math.PI); c.stroke();
      }
    },

    // A surveyor's eyepiece: the view narrows to a round field with its cross hairs and stadia marks, the scale round
    // the rim turns as the focus is taken, and the field closes to a point.
    reticle: {
      time: [880, 980],
      draw(c, w, h, p, scale) {
        const cx = w / 2, cy = h / 2, reach = Math.hypot(w, h) / 2 * 1.03;
        const narrow = easeInOut(smooth(0, .45, p)), r = reach * (1 - .58 * narrow) * (1 - easeInOut(smooth(.5, 1, p)));
        const ink = smooth(0, .3, p) * (1 - smooth(.88, 1, p));
        c.fillStyle = '#040508';
        c.beginPath();
        c.rect(0, 0, w, h);
        c.arc(cx, cy, Math.max(0, r), 0, 2 * Math.PI, true);
        c.fill('evenodd');
        if (r < 1) return;
        const vignette = c.createRadialGradient(cx, cy, r * .55, cx, cy, r);
        vignette.addColorStop(0, 'rgba(4,5,8,0)');
        vignette.addColorStop(1, 'rgba(4,5,8,' + (.55 * narrow) + ')');
        c.fillStyle = vignette;
        c.beginPath(); c.arc(cx, cy, r, 0, 2 * Math.PI); c.fill();
        c.lineWidth = scale;
        c.strokeStyle = 'rgba(255,207,125,' + (.55 * ink) + ')';
        c.beginPath(); c.arc(cx, cy, r, 0, 2 * Math.PI); c.stroke();
        // The graduated rim: a tick every 5 degrees, longer every 30, turning as the instrument is brought to bear.
        const turn = p * .5;
        c.strokeStyle = 'rgba(247,243,236,' + (.4 * ink) + ')';
        c.beginPath();
        for (let k = 0; k < 72; k++) {
          const a = turn + k / 72 * 2 * Math.PI, long = k % 6 ? .035 : .075;
          c.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
          c.lineTo(cx + Math.cos(a) * r * (1 - long), cy + Math.sin(a) * r * (1 - long));
        }
        c.stroke();
        // Cross hairs, broken at the centre, and the two short stadia hairs above and below it.
        const gap = r * .05, hair = (x0, y0, x1, y1) => { c.moveTo(x0, y0); c.lineTo(x1, y1); };
        c.strokeStyle = 'rgba(247,243,236,' + (.5 * ink) + ')';
        c.beginPath();
        hair(cx - r * .92, cy, cx - gap, cy); hair(cx + gap, cy, cx + r * .92, cy);
        hair(cx, cy - r * .92, cx, cy - gap); hair(cx, cy + gap, cx, cy + r * .92);
        for (const s of [-1, 1]) hair(cx - r * .16, cy + s * r * .22, cx + r * .16, cy + s * r * .22);
        c.stroke();
        c.fillStyle = 'rgba(255,207,125,' + (.8 * ink) + ')';
        c.beginPath(); c.arc(cx, cy, 1.6 * scale, 0, 2 * Math.PI); c.fill();
      }
    },

    // A page turned over: the corner lifts and the fold runs across the window, the back of the sheet passing over
    // it, until the whole page has turned and only the dark under it is left.
    page: {
      time: [900, 1000],
      draw(c, w, h, p, scale) {
        // The fold runs square to d, from the lower right corner (C) towards the upper left.
        const C = [w, h], d = (() => { const x = -w, y = -h * 1.35, l = Math.hypot(x, y); return [x / l, y / l]; })();
        const corners = [[0, 0], [w, 0], [w, h], [0, h]], along = q => (q[0] - C[0]) * d[0] + (q[1] - C[1]) * d[1];
        const s = easeInOut(p) * Math.max(...corners.map(along)) * 1.02;
        // The part already lifted: the window on the corner's side of the fold.
        const lifted = [];
        corners.forEach((q, i) => {
          const next = corners[(i + 1) % 4], a = along(q) - s, b = along(next) - s;
          if (a <= 0) lifted.push(q);
          if ((a < 0) !== (b < 0)) { const t = a / (a - b); lifted.push([q[0] + (next[0] - q[0]) * t, q[1] + (next[1] - q[1]) * t]); }
        });
        if (lifted.length < 3) return;
        const path = (points, fresh = true) => { if (fresh) c.beginPath(); points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); };
        c.fillStyle = '#000';
        path(lifted); c.fill();
        // The sheet's shadow on the page still lying flat, along the fold.
        const foot = [C[0] + d[0] * s, C[1] + d[1] * s], spread = Math.min(w, h) * .09;
        const shade = c.createLinearGradient(foot[0], foot[1], foot[0] + d[0] * spread, foot[1] + d[1] * spread);
        shade.addColorStop(0, 'rgba(0,0,0,.5)');
        shade.addColorStop(1, 'rgba(0,0,0,0)');
        c.save();
        c.beginPath(); c.rect(0, 0, w, h); path(lifted, false); c.clip('evenodd');
        c.fillStyle = shade; c.fillRect(0, 0, w, h);
        c.restore();
        // The back of the sheet: the lifted part mirrored over the fold, dark paper whose rules are mirrored with it.
        const flap = lifted.map(q => { const k = 2 * (s - along(q)); return [q[0] + d[0] * k, q[1] + d[1] * k]; });
        const back = c.createLinearGradient(foot[0], foot[1], foot[0] + d[0] * s, foot[1] + d[1] * s);
        back.addColorStop(0, '#2b3152');
        back.addColorStop(1, '#151a33');
        c.save();
        path(flap); c.fillStyle = back; c.fill(); c.clip();
        const rule = [1 - 2 * d[0] * d[0], -2 * d[0] * d[1]], across = [-rule[1], rule[0]], far = Math.hypot(w, h) * 2, gap = 26 * scale;
        c.strokeStyle = 'rgba(247,243,236,.07)'; c.lineWidth = scale;
        c.beginPath();
        for (let k = -Math.ceil(far / gap); k * gap < far; k++) {
          const o = [foot[0] + across[0] * k * gap, foot[1] + across[1] * k * gap];
          c.moveTo(o[0] - rule[0] * far, o[1] - rule[1] * far); c.lineTo(o[0] + rule[0] * far, o[1] + rule[1] * far);
        }
        c.stroke();
        c.restore();
        c.strokeStyle = 'rgba(255,207,125,.35)'; c.lineWidth = scale;
        path(flap); c.stroke();
      }
    },

    // A letter sealed: the side flaps fold in, the pocket rises, the top flap comes down and a wax seal is pressed.
    envelope: {
      time: [1050, 1050],
      draw(c, w, h, p, scale) {
        const cx = w / 2, cy = h * .52;
        const side = easeInOut(smooth(0, .34, p)), bottom = easeInOut(smooth(.14, .52, p)), flap = easeInOut(smooth(.4, .76, p)), seal = smooth(.7, .84, p);
        const tri = (points, fill, line) => {
          c.beginPath();
          points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
          c.closePath();
          c.fillStyle = fill; c.fill();
          if (line) { c.strokeStyle = line; c.lineWidth = scale; c.stroke(); }
        };
        const slide = (1 - side) * w * .6;
        tri([[-slide - 2, -2], [cx - slide, cy], [-slide - 2, h + 2]], '#0e1534', 'rgba(255,255,255,.06)');
        tri([[w + slide + 2, -2], [cx + slide, cy], [w + slide + 2, h + 2]], '#0e1534', 'rgba(255,255,255,.06)');
        const rise = (1 - bottom) * h * .75;
        tri([[-2, h + 2 + rise], [cx, cy + rise], [w + 2, h + 2 + rise]], '#131b42', 'rgba(255,255,255,.08)');
        // The top flap swings down from behind the top edge; past the middle of its turn its outside faces us.
        const tip = -cy + flap * (2 * cy + h * .05);
        if (tip > 0) tri([[-2, -2], [w + 2, -2], [cx, tip]], mixColor(flap), 'rgba(255,255,255,.1)');
        if (seal > 0) {
          const radius = Math.min(w, h) * .05 * (1 + .25 * Math.sin(seal * Math.PI)), sy = cy + h * .05;
          const wax = c.createRadialGradient(cx - radius * .3, sy - radius * .3, radius * .1, cx, sy, radius);
          wax.addColorStop(0, '#ffe0a3'); wax.addColorStop(.55, '#ffcf7d'); wax.addColorStop(1, '#b8803a');
          c.globalAlpha = seal;
          c.fillStyle = 'rgba(255,207,125,.18)';
          c.beginPath(); c.arc(cx, sy, radius * 2.2, 0, 2 * Math.PI); c.fill();
          c.fillStyle = wax;
          c.beginPath(); c.arc(cx, sy, radius, 0, 2 * Math.PI); c.fill();
          c.strokeStyle = 'rgba(120,70,20,.55)'; c.lineWidth = 1.5 * scale;
          c.beginPath(); c.arc(cx, sy, radius * .62, 0, 2 * Math.PI); c.stroke();
          c.globalAlpha = 1;
        }
        function mixColor(t) { return rgb(mix([28, 38, 86], [16, 23, 54], t)); }
      }
    }
  };

  // One cover canvas at a time, above everything.
  let veil = null;
  function mount(name, origin, blocking) {
    unmount();
    const canvas = document.createElement('canvas');
    canvas.className = 'veil' + (blocking ? ' is-blocking' : '');
    canvas.setAttribute('aria-hidden', 'true');
    (document.body || root).append(canvas);
    veil = { canvas, context: canvas.getContext('2d'), effect: effects[name] || effects.fade, name, origin: origin || [.5, .5], p: 0, run: 0 };
    root.classList.add('veil-active');
    return veil;
  }
  function unmount() {
    if (!veil) return;
    veil.canvas.remove();
    veil = null;
    root.classList.remove('veil-active');
  }
  function paint(p) {
    const { canvas, context: c, effect, origin } = veil;
    const scale = Math.min(2, devicePixelRatio || 1), w = Math.round(innerWidth * scale), h = Math.round(innerHeight * scale);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    veil.p = p;
    c.clearRect(0, 0, w, h);
    if (p > 0) effect.draw(c, w, h, p, scale, origin);
    // Every effect ends in pure black; a plain fade is only this wash.
    const wash = veil.name === 'fade' || effect === effects.fade ? p : smooth(.82, 1, p);
    if (wash > 0) { c.fillStyle = 'rgba(0,0,0,' + wash + ')'; c.fillRect(0, 0, w, h); }
  }
  function play(to, duration) {
    const from = veil.p, run = ++veil.run, start = performance.now();
    return new Promise(resolve => {
      const frame = now => {
        if (!veil || veil.run !== run) return resolve(false);
        const t = clamp((now - start) / duration);
        paint(from + (to - from) * easeInOut(t));
        if (t < 1) requestAnimationFrame(frame); else resolve(true);
      };
      requestAnimationFrame(frame);
    });
  }

  // ---- Arriving: hold the page in black until it is ready, then open --------------------------------------------------
  let arrival = null;
  try {
    const entry = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    sessionStorage.removeItem(KEY);
    const navigation = performance.getEntriesByType?.('navigation')[0];
    if (entry && Date.now() - entry.at < 8000 && entry.to === location.pathname && (!navigation || navigation.type === 'navigate')) arrival = entry;
  } catch {}
  if (arrival) {
    root.classList.add('veil-hold');
    // Pages with their own start-up (the lab, a photograph's page) announce their first frame with "g3:ready".
    const ready = new Promise(resolve => {
      const waitForPage = root.hasAttribute('data-veil-wait');
      setTimeout(resolve, waitForPage ? 3500 : 1800);
      if (waitForPage) addEventListener('g3:ready', resolve, { once: true });
      else {
        const loaded = () => {
          const hero = document.querySelector('img[fetchpriority="high"]');
          Promise.all([document.fonts?.ready, hero?.decode?.().catch(() => {})]).then(resolve);
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', loaded, { once: true }); else loaded();
      }
    });
    ready.then(() => requestAnimationFrame(() => {
      const name = reduced() ? 'fade' : arrival.effect;
      mount(name, arrival.origin, false);
      paint(1);
      root.classList.remove('veil-hold');
      play(0, (effects[name] || effects.fade).time[1]).then(done => { if (done) unmount(); });
    }));
  }

  // ---- Leaving -------------------------------------------------------------------------------------------------------------
  let safety = 0;
  function reopen() {
    clearTimeout(safety);
    if (!veil) return;
    veil.canvas.classList.remove('is-blocking');
    dispatchEvent(new CustomEvent('g3:veil', { detail: 'open' }));
    play(0, veil.effect.time[1]).then(done => { if (done) unmount(); });
  }
  // Back to a page that left through a transition: the browser restored it from its cache still covered.
  addEventListener('pageshow', event => { if (event.persisted && veil && veil.p > 0) reopen(); });

  window.g3veil = {
    // For screenshots and tuning: one still frame of an effect at p, until clear().
    still(name, p, origin) { mount(name, origin, false); paint(p); },
    clear: unmount,
    // effect: a name above; origin: [x, y] in 0..1 of the window, where the points start from.
    leave({ effect = 'fade', href, origin } = {}) {
      const url = new URL(href, location.href);
      if (veil && veil.canvas.classList.contains('is-blocking')) return;
      const name = reduced() ? 'fade' : effect;
      mount(name, origin, true);
      play(1, (effects[name] || effects.fade).time[0]).then(done => {
        if (!done) return;
        dispatchEvent(new CustomEvent('g3:veil', { detail: 'covered' }));
        if (url.origin === location.origin) {
          try { sessionStorage.setItem(KEY, JSON.stringify({ effect: name, origin, to: url.pathname, at: Date.now() })); } catch {}
        }
        location.assign(url.href);
        // A navigation that was cancelled, or is taking very long: give the page back.
        safety = setTimeout(reopen, 12000);
      });
    }
  };
})();
