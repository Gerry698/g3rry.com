import { add, sub, scale, normalize, cross, transform } from './math.js';

// Moonward's star chart: the fields of the notes (notes.g3rry.com) as stars in the sky past the summit, as bright as
// they have explanations, with a line wherever one field leads on to another (scripts/notes-sky.mjs lays them out).
// They are drawn over the canvas, as links, at directions fixed against the lens's resting view out there: they sit
// in the empty sky above home, at the end of the trail of stars, and drift with the rest of the sky as the lens does.
// Pointing at one (or focusing it) names it and lights its lines; choosing it opens that field. On a touch screen the
// first tap names it and the second opens it.

const NS = 'http://www.w3.org/2000/svg';
// Where the chart lies in the resting view, as fractions of the screen: beside the words, up and to the right of
// them over home ('side'), or across the top above everything ('stack').
const REGION = { side: { x: [.4, .8], y: [.09, .31] }, stack: { x: [.08, .82], y: [.11, .28] } };

const element = (name, attributes = {}, parent = null) => {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (parent) parent.append(node);
  return node;
};

export function createStarmap(chart, { after, open, home = 'https://notes.g3rry.com/' }) {
  const nav = document.createElement('nav');
  nav.className = 'mountain-chart';
  nav.setAttribute('aria-label', 'The notes, field by field');
  const svg = element('svg', { focusable: 'false' }, nav);
  const defs = element('defs', {}, svg), glow = element('radialGradient', { id: 'chart-glow' }, defs);
  element('stop', { offset: '0', 'stop-color': '#ffe2a8', 'stop-opacity': '.55' }, glow);
  element('stop', { offset: '1', 'stop-color': '#ffe2a8', 'stop-opacity': '0' }, glow);
  const lineLayer = element('g', { class: 'chart-lines' }, svg);
  const starLayer = element('g', { class: 'chart-stars' }, svg);
  const label = element('g', { class: 'chart-label', 'aria-hidden': 'true' }, svg);
  const labelName = element('text', { class: 'chart-name' }, label), labelCount = element('text', { class: 'chart-count' }, label);

  const lines = chart.lines.map(([a, b]) => ({ a, b, node: element('line', {}, lineLayer) }));
  const stars = chart.stars.map((star, i) => {
    const link = element('a', { href: home + '#/d/' + encodeURIComponent(star.id), class: 'chart-star', 'aria-label': star.name + ', ' + star.count + ' explanation' + (star.count === 1 ? '' : 's') }, starLayer);
    // The more a field holds the larger and the brighter its star: about twice across, from two explanations to
    // sixteen, as the magnitudes on a printed chart are, so that the difference is seen without being looked for.
    const weight = Math.sqrt(star.count), size = .7 + weight * .8;
    element('circle', { class: 'star-reach', r: 15 }, link);
    element('circle', { class: 'star-halo', r: (size * 3.4).toFixed(2), fill: 'url(#chart-glow)' }, link);
    element('circle', { class: 'star-core', r: size.toFixed(2), 'fill-opacity': Math.min(1, .62 + weight * .1).toFixed(2) }, link);
    link.style.setProperty('--twinkle', (2.6 + (i * 7 % 11) * .37).toFixed(2) + 's');
    link.style.setProperty('--delay', (-(i * 13 % 17) * .29).toFixed(2) + 's');
    return { ...star, link, size, dir: null, at: [0, 0], seen: false };
  });

  // Naming a star: its label beside it, its lines lit, the rest of the chart dimmed.
  let named = null, touched = null;
  function name(star) {
    named = star;
    nav.classList.toggle('has-named', Boolean(star));
    for (const s of stars) s.link.classList.toggle('is-named', s === star);
    for (const line of lines) line.node.classList.toggle('is-lit', Boolean(star) && (stars[line.a] === star || stars[line.b] === star));
    if (star) {
      labelName.textContent = star.name;
      labelCount.textContent = star.count + ' explanation' + (star.count === 1 ? '' : 's');
    }
    placeLabel();
  }
  function placeLabel() {
    label.classList.toggle('is-shown', Boolean(named && named.seen));
    if (!named) return;
    const [x, y] = named.at, width = nav.clientWidth, left = x > width * .68;
    for (const text of [labelName, labelCount]) {
      text.setAttribute('x', (x + (left ? -1 : 1) * (named.size + 10)).toFixed(1));
      text.setAttribute('text-anchor', left ? 'end' : 'start');
    }
    labelName.setAttribute('y', (y + 4).toFixed(1));
    labelCount.setAttribute('y', (y + 19).toFixed(1));
  }
  for (const star of stars) {
    star.link.addEventListener('pointerenter', event => { if (event.pointerType !== 'touch') name(star); });
    star.link.addEventListener('pointerleave', event => { if (event.pointerType !== 'touch' && named === star) name(null); });
    star.link.addEventListener('focus', () => name(star));
    star.link.addEventListener('blur', () => { if (named === star) name(null); });
    star.link.addEventListener('pointerdown', event => { touched = event.pointerType === 'touch' ? star : null; });
    star.link.addEventListener('click', event => {
      if (event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      // A first tap names the star; the second, on the same one, opens it.
      if (touched === star && named !== star) { name(star); return; }
      open(star.link.getAttribute('href'), event);
    });
  }
  // A tap anywhere else lets go of the named star.
  addEventListener('pointerdown', event => { if (event.pointerType === 'touch' && named && !event.target.closest?.('.chart-star')) name(null); });

  after.after(nav);

  let shown = false, visible = false, opacity = -1, layout = null, basis = null;
  return {
    // rest: the lens's resting pose out there ({ eye, target }), whose view the chart is laid against.
    place(rest, nextLayout, fov, aspect) {
      const forward = normalize(sub(rest.target, rest.eye)), right = normalize(cross(forward, rest.up || [0, 1, 0])), up = cross(right, forward);
      const key = [...forward, ...up, fov, aspect, nextLayout].map(v => typeof v === 'number' ? v.toFixed(4) : v).join();
      if (key === basis && layout === nextLayout) return;
      basis = key; layout = nextLayout;
      const region = REGION[layout] || REGION.side, tall = Math.tan(fov / 2), wide = tall * aspect;
      for (const star of stars) {
        const sx = region.x[0] + star.x * (region.x[1] - region.x[0]), sy = region.y[0] + star.y * (region.y[1] - region.y[0]);
        star.dir = normalize(add(forward, add(scale(right, (sx * 2 - 1) * wide), scale(up, (1 - sy * 2) * tall))));
      }
    },
    // Each frame: where the stars fall for this lens, how far out the chart is (power, 0 to 1: it comes and goes with
    // the flight, turning into view with the sky), and whether its stars can be chosen (at rest at Moonward).
    update(viewProj, eye, box, power, show) {
      if (show !== shown) {
        shown = show;
        nav.classList.toggle('is-shown', show);
        if (!show && named) name(null);
      }
      const out = power > .005;
      if (out !== visible) { visible = out; nav.classList.toggle('is-out', out); }
      if (out && Math.abs(power - opacity) > .004) { opacity = power; nav.style.opacity = power.toFixed(3); }
      if (!out || !stars[0].dir) return;
      for (const star of stars) {
        const p = transform(viewProj, add(eye, scale(star.dir, 100)));
        star.seen = p[3] > 0 && Math.abs(p[0]) < 1.05 && Math.abs(p[1]) < 1.05;
        star.at = [(p[0] * .5 + .5) * box[0], (.5 - p[1] * .5) * box[1]];
        star.link.setAttribute('transform', 'translate(' + star.at[0].toFixed(1) + ' ' + star.at[1].toFixed(1) + ')');
        star.link.classList.toggle('is-away', !star.seen);
      }
      for (const line of lines) {
        const a = stars[line.a], b = stars[line.b];
        // Drawn from the edge of one star's halo to the other's, not through them.
        const d = sub([...b.at, 0], [...a.at, 0]), length = Math.hypot(d[0], d[1]) || 1, gapA = a.size + 4, gapB = b.size + 4;
        line.node.setAttribute('x1', (a.at[0] + d[0] / length * gapA).toFixed(1));
        line.node.setAttribute('y1', (a.at[1] + d[1] / length * gapA).toFixed(1));
        line.node.setAttribute('x2', (b.at[0] - d[0] / length * gapB).toFixed(1));
        line.node.setAttribute('y2', (b.at[1] - d[1] / length * gapB).toFixed(1));
      }
      placeLabel();
    },
    get element() { return nav; }
  };
}
