// The Valley (valley/, content/valley.json): one real day is one year there. The build runs it from its founding to
// the day's year with valley/lab/export.mjs (the same history every time: the engine draws only on its seed), puts
// the years at /valley/data/ and the picture at /valley/, and gives the mountain the valley's lit houses of that year
// (valley/lab/mountain.mjs, in the place of src/mountain/valley.js). The visitor's browser only draws.
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';

// The day's year: the valley's year on the day it opened, and one more for every day since, the day turning at
// midnight in the zone of content/valley.json.
export function valleyYear(config, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: config.zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = type => Number(parts.find(item => item.type === type).value);
  const [year, month, day] = config.opened.split('-').map(Number);
  const days = Math.round((Date.UTC(part('year'), part('month') - 1, part('day')) - Date.UTC(year, month - 1, day)) / 86400000);
  return config.openedYear + Math.max(0, days);
}

// Runs the valley up to the day's year, unless the cache already holds that year from the same code.
export async function runValley({ root, digest }) {
  const config = JSON.parse(await readFile(path.join(root, 'content/valley.json'), 'utf8'));
  const year = valleyYear(config), out = path.join(root, '.cache', 'valley');
  const code = [];
  for (const folder of ['valley/engine', 'valley/lab', 'valley/view', 'src/mountain']) {
    for (const file of (await readdir(path.join(root, folder))).filter(file => file.endsWith('.js') || file.endsWith('.mjs')).sort()) {
      code.push(Buffer.from(folder + '/' + file + '\0'), await readFile(path.join(root, folder, file)));
    }
  }
  const stamp = digest(Buffer.concat(code)) + ' ' + config.seed + ' ' + year;
  let held = '';
  try { held = await readFile(path.join(out, 'stamp'), 'utf8'); } catch { /* nothing run yet */ }
  if (held !== stamp) {
    const node = args => execFileSync(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim();
    console.log(node(['valley/lab/export.mjs', '--seed', String(config.seed), '--years', String(year), '--out', out]));
    console.log(node(['valley/lab/mountain.mjs', '--seed', String(config.seed), '--year', String(year), '--data', out, '--to', path.join(out, 'mountain.js')]));
    await writeFile(path.join(out, 'stamp'), stamp);
  }
  return { config, year, data: path.join(out, 'seed-' + config.seed), mountain: path.relative(root, path.join(out, 'mountain.js')) };
}

// The page: valley/view as it is, its files hashed as one folder under /assets/ (relative imports, the worker and
// skyline.bin stay where the modules expect them), with the site's head: policy, description, icon and veil.
export async function buildValley({ root, output, digest, escape, policy, origin, site, veilScript, veilStyles, valley }) {
  const { config } = valley, view = path.join(root, 'valley/view');
  const files = (await readdir(view)).filter(file => /\.(js|css|bin|jpg)$/.test(file)).sort();
  const contents = await Promise.all(files.map(async file => {
    const bytes = await readFile(path.join(view, file));
    return file.endsWith('.css') ? Buffer.concat([bytes, veilStyles]) : bytes;
  }));
  const base = '/assets/valley-' + digest(Buffer.concat(files.flatMap((file, i) => [Buffer.from(file + '\0'), contents[i]]))) + '/';
  for (const [i, file] of files.entries()) await output(base.slice(1) + file, contents[i]);
  const data = '/valley/data/';
  for (const file of (await readdir(valley.data)).sort()) await output(data.slice(1) + 'seed-' + config.seed + '/' + file, await readFile(path.join(valley.data, file)));

  let html = await readFile(path.join(view, 'index.html'), 'utf8');
  const swap = (from, to) => {
    if (!html.includes(from)) throw new Error('valley/view/index.html no longer has ' + from);
    html = html.replace(from, to);
  };
  const title = config.title + ' — ' + site.name, canonical = new URL('/valley/', origin).href;
  const social = files.includes('social.jpg') ? new URL(base + 'social.jpg', origin).href : null;
  swap('<title>' + config.title + '</title>', ['<meta http-equiv="Content-Security-Policy" content="' + policy() + '">',
    '<meta name="referrer" content="strict-origin-when-cross-origin">', '<meta name="theme-color" content="#000000">',
    '<title>' + escape(title) + '</title>', '<meta name="description" content="' + escape(config.description) + '">',
    '<link rel="canonical" href="' + escape(canonical) + '">', '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="' + escape(site.name) + '">', '<meta property="og:title" content="' + escape(title) + '">',
    '<meta property="og:description" content="' + escape(config.description) + '">', '<meta property="og:url" content="' + escape(canonical) + '">',
    ...(social ? ['<meta property="og:image" content="' + escape(social) + '">', '<meta name="twitter:card" content="summary_large_image">'] : []),
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml">'].join('\n  '));
  swap('<link rel="stylesheet" href="view.css">', ['<link rel="stylesheet" href="' + base + 'view.css">', '<script src="' + veilScript + '"></script>',
    ...files.filter(file => file.endsWith('.js') && file !== 'main.js' && file !== 'worker.js').map(file => '<link rel="modulepreload" href="' + base + file + '">')].join('\n  '));
  swap('<script type="module" src="main.js"></script>', '<script type="module" src="' + base + 'main.js"></script>');
  // The page reads its years from here, for the one valley there is; ?seed= is for the lab's own server.
  swap('<body>', '<body data-data="' + data + '" data-seed="' + config.seed + '">');
  await output('valley/index.html', html);
  return { route: '/valley/', year: valley.year };
}
