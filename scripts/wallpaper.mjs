// Puts the built home page (dist/, from build.mjs) together as a Wallpaper Engine web wallpaper: a folder that opens from
// disk, with no address of the site's in it but the live weather's and the flags' (src/wallpaper/host.js).
//   npm run wallpaper                  into wallpaper/ here: the files to import into Wallpaper Engine's editor
//   npm run wallpaper -- <folder>      into a project the editor has made (projects/myprojects/<name>/), settings too
// The project file is the editor's to make, and an item goes on the Workshop only through its form (Workshop > Share
// Wallpaper on Workshop): anything else gets the Steam account banned. So this never makes a project.json and uploads
// nothing; in one that is there it fills in the settings and, until the first upload, the form.
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { project } from '../src/wallpaper/project.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist'), source = path.join(root, 'src', 'wallpaper');
const out = path.resolve(process.argv[2] || path.join(root, 'wallpaper'));

// Only a wallpaper of this script's is written over, and in it only the script's own files: the rest is the editor's.
const present = await readdir(out).catch(() => []);
if (present.length && !present.includes('host.js')) throw new Error(out + ' holds something else.');
const projectFile = path.join(out, 'project.json');
const before = present.includes('project.json') ? JSON.parse((await readFile(projectFile, 'utf8')).replace(/^\uFEFF/, '')) : null;
for (const name of ['index.html', 'host.js', 'clock.js', 'host.css', 'mountain', 'sound', 'LICENSES.txt']) await rm(path.join(out, name), { recursive: true, force: true });
await mkdir(out, { recursive: true });

let html = await readFile(path.join(dist, 'index.html'), 'utf8');
const change = (pattern, to) => {
  const next = html.replace(pattern, to);
  if (next === html) throw new Error('The home page no longer has ' + pattern);
  html = next;
};
const folder = /"\/assets\/(mountain-[0-9a-f]+)\/main\.js"/.exec(html)[1];
const shape = /data-shape="(\/assets\/[^"]+)"/.exec(html)[1];
const sounds = JSON.parse(/data-sounds="([^"]*)"/.exec(html)[1].replaceAll('&quot;', '"'));
await cp(path.join(dist, 'assets', folder), path.join(out, 'mountain'), { recursive: true });
await cp(path.join(dist, shape), path.join(out, 'mountain', 'phantom.json'));
for (const [name, url] of Object.entries(sounds)) await cp(path.join(dist, url), path.join(out, 'sound', name + path.extname(url)));
for (const name of ['host.js', 'clock.js', 'host.css']) await cp(path.join(source, name), path.join(out, name));

// The head: what a page on the web needs goes, and the host comes in before everything else.
change(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '<script src="host.js"></script><script src="clock.js"></script>');
change(/\s*<(?:meta (?:property="og:|name="(?:twitter:|description|referrer))|link rel="(?:canonical|icon)")[^>]*>/g, '');
change(/\s*<script src="\/assets\/veil-[^>]*><\/script>/, '');
change(/\s*<link rel="preload"[^>]*as="font"[^>]*>/g, '');
change(/(<link rel="stylesheet"[^>]*>)/, '$1\n  <link rel="stylesheet" href="host.css">');
change(/<title>[^<]*<\/title>/, '<title>The Mountain</title>');
// The way to this wallpaper.
change(/\s*<a class="mountain-desktop"[^>]*>[\s\S]*?<\/a>/, '');
// The camps: their names stay; the prints, links and chart that lead into the site go.
change(/<(div|ul) class="camp-extra[^>]*>[\s\S]*?<\/\1>(?=<\/li>)/g, '');
change(/ data-chart="[^"]*"/g, '');
// No wheel reaches a wallpaper, and a drag may not: buttons for both, at the ends of the line of stops and in the free
// camera's panel (host.js answers them).
const arrow = (attributes, label, path) => `<button type="button" ${attributes} aria-label="${label}"><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="${path}"/></svg></button>`;
change(/(<nav class="mountain-route"[^>]*>)([\s\S]*?)(<\/nav>)/, (_, open, stops, close) => open + arrow('class="route-step is-up" data-step="1"', 'Next stop up', 'M3 10.5 8 5.5l5 5') + stops + arrow('class="route-step is-down" data-step="-1"', 'Next stop down', 'M3 5.5l5 5 5-5') + close);
// The whole mountain has no mark on the site, where the wheel and Escape lead back to it: here it is a stop like the others.
change(/(<ul class="mountain-beyond"[^>]*>)/, '$1\n        <li class="beyond-whole" data-beyond="whole"><a href="#"><span class="camp-number"></span><span class="camp-title">The mountain</span></a></li>');
change(/(<p class="freecam-hint"[^>]*>[^<]*<\/p>)/, '$1\n      <div class="freecam-keys">' + [
  ['.07 0 1', 'Turn left', 'M10.5 3 5.5 8l5 5'], ['-.07 0 1', 'Turn right', 'M5.5 3l5 5-5 5'], ['0 .07 1', 'Higher', 'M3 10.5 8 5.5l5 5'], ['0 -.07 1', 'Lower', 'M3 5.5l5 5 5-5'],
  ['0 0 .8', 'Nearer', 'M8 3v10M3 8h10'], ['0 0 1.25', 'Farther', 'M3 8h10']
].map(([by, label, path]) => arrow(`data-orbit="${by}"`, label, path)).join('') + '</div>');
change(shape, 'mountain/phantom.json');
change(/data-sounds="[^"]*"/, 'data-sounds="' + JSON.stringify(Object.fromEntries(Object.entries(sounds).map(([name, url]) => [name, 'sound/' + name + path.extname(url)]))).replaceAll('"', '&quot;') + '"');
change(new RegExp('/assets/' + folder + '/', 'g'), 'mountain/');
if (/[";]\/assets\//.test(html)) throw new Error('An address of the site is left: ' + /[";]\/assets\/[^"&]*/.exec(html)[0]);
await writeFile(path.join(out, 'index.html'), html);

// What others made that is in the folder, and on what terms: the recordings, then the two fonts.
const fonts = await Promise.all(['cormorant-garamond', 'jetbrains-mono'].map(name => readFile(path.join(root, 'node_modules', '@fontsource', name, 'LICENSE'), 'utf8')));
const credits = (await readFile(path.join(root, 'content', 'sound', 'CREDITS.md'), 'utf8')).replace(/^The build hashes[^\n]*\n/m, '');
await writeFile(path.join(out, 'LICENSES.txt'), [credits.trim(), '# The fonts', ...fonts.map(text => text.trim()), ''].join('\n\n'));

const plain = text => text.replaceAll('&amp;', '&').replaceAll('&#39;', "'").replaceAll('&quot;', '"');
const stops = [...html.matchAll(/<li id="([^"]+)"[^>]*data-kicker="([^"]*)"[^>]*>.*?class="camp-title">([^<]*)</g)].map(([, id, kicker, title]) => ({ id, label: plain(kicker + ' · ' + title) }));
console.log(stops.length + ' stops, ' + Object.keys(sounds).length + ' recordings: ' + out);
if (before) {
  const { form, properties, localization } = project(stops);
  // Once it is on the Workshop, what the form says is changed in the form.
  if (!before.workshopid) Object.assign(before, form);
  // The colour Wallpaper Engine's own windows take from the wallpaper, black until one is chosen: the site's ink, #101a24.
  const scheme = before.general?.properties?.schemecolor;
  if (scheme?.value === '0 0 0') scheme.value = '0.06275 0.10196 0.14118';
  before.general = { ...before.general, properties: { ...before.general?.properties, ...properties }, localization };
  await writeFile(projectFile, JSON.stringify(before, null, '\t'));
  console.log('Settings written into its project.json. Close the project in the editor before this, and open it again after.');
} else console.log('To import: Wallpaper Engine > Wallpaper Editor, drag index.html onto Create Wallpaper; then run this again on the project folder it made.');
