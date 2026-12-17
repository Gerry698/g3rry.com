// A plain debugging map: one SVG of the valley as it stands. Not the site's map; only for checking.
import { COVER } from '../engine/world.js';

const COLOURS = {
  [COVER.RIVER]: '#3f7fb5', [COVER.OXBOW]: '#6fa3c9', [COVER.MARSH]: '#8fae9a', [COVER.MEADOW]: '#b9cf8a',
  [COVER.ARABLE]: '#d9c36a', [COVER.FALLOW]: '#c9b98f', [COVER.SCRUB]: '#8aa864', [COVER.WOOD]: '#4f7a4a',
  [COVER.BARE]: '#b7a58c', [COVER.MOOR]: '#9a8f7a',
};

export function drawSvg(world, scale = 8) {
  const { width, height } = world;
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="0 0 ${width} ${height}">`];
  parts.push(`<rect width="${width}" height="${height}" fill="#ddd"/>`);
  for (let y = 0; y < height; y++) {
    let run = 0, colour = null;
    for (let x = 0; x <= width; x++) {
      const i = y * width + x;
      let c = null;
      if (x < width) {
        c = COLOURS[world.cover[i]];
        if (world.cover[i] === COVER.WOOD && !world.floor[i]) c = world.rel[i] > 300 ? '#3d6340' : '#456f45';
      }
      if (c !== colour) {
        if (colour) parts.push(`<rect x="${x - run}" y="${y}" width="${run}" height="1.02" fill="${colour}"/>`);
        colour = c; run = 0;
      }
      run++;
    }
  }
  // Parcel edges.
  const edges = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, p = world.parcel[i];
    if (x + 1 < width && world.parcel[i + 1] !== p && (p >= 0 || world.parcel[i + 1] >= 0)) edges.push(`M${x + 1} ${y}v1`);
    if (y + 1 < height && world.parcel[i + width] !== p && (p >= 0 || world.parcel[i + width] >= 0)) edges.push(`M${x} ${y + 1}h1`);
  }
  parts.push(`<path d="${edges.join('')}" stroke="#5b4a2a" stroke-width="0.08" fill="none" opacity="0.7"/>`);
  // Paths.
  for (let i = 0; i < world.size; i++) {
    if (!world.path[i]) continue;
    const x = i % width, y = (i / width) | 0;
    parts.push(`<rect x="${x + 0.3}" y="${y + 0.3}" width="0.4" height="0.4" fill="#fff6dc"/>`);
  }
  // River centreline.
  parts.push(`<polyline points="${world.river.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')}" fill="none" stroke="#2c6aa3" stroke-width="0.45" stroke-linejoin="round"/>`);
  // Works and houses.
  for (const work of world.works) {
    if (!work.alive) continue;
    const x = work.cell % width, y = (work.cell / width) | 0;
    const colour = { bridge: '#222', mill: '#7a3b1d', shrine: '#fff', stone: '#888', ford: '#39c' }[work.kind] || '#000';
    parts.push(`<rect x="${x + 0.1}" y="${y + 0.1}" width="0.8" height="0.8" fill="${colour}" stroke="#000" stroke-width="0.08"/>`);
  }
  for (const house of world.houses) {
    const x = house.cell % width, y = (house.cell / width) | 0;
    if (house.state === 'standing') parts.push(`<rect x="${x + 0.2}" y="${y + 0.2}" width="0.6" height="0.6" fill="#b5302a"/>`);
    else parts.push(`<rect x="${x + 0.3}" y="${y + 0.3}" width="0.4" height="0.4" fill="none" stroke="#6b2a26" stroke-width="0.1"/>`);
  }
  parts.push('</svg>');
  return parts.join('\n');
}
