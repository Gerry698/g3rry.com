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
await rm(path.join(out, 'mountain', 'social.jpg'), { force: true });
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
// The camps: their names stay; the prints, links and chart that lead into the site go.
change(/<(div|ul) class="camp-extra[^>]*>[\s\S]*?<\/\1>(?=<\/li>)/g, '');
change(/ data-chart="[^"]*"/g, '');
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
  before.general = { ...before.general, properties: { ...before.general?.properties, ...properties }, localization };
  await writeFile(projectFile, JSON.stringify(before, null, '\t'));
  console.log('Settings written into its project.json. Close the project in the editor before this, and open it again after.');
} else console.log('To import: Wallpaper Engine > Wallpaper Editor, drag index.html onto Create Wallpaper; then run this again on the project folder it made.');
