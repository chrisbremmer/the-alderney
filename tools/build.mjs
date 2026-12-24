// Package the game: node tools/build.mjs [story.json]
//   dist/                      the published version, with its files beside it
//   dist-offline/The Alderney.html   one file that needs no server or network
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { personal } from './makers.mjs';

const root = path.resolve(import.meta.dirname, '..'), p = (...x) => path.join(root, ...x), storyFile = path.resolve(root, process.argv[2] ?? 'private/play.json');
const story = JSON.parse(fs.readFileSync(storyFile, 'utf8'));
// The published story must not carry its own answer.
const leaks = ['solution', 'clues', 'suspects', 'reveal', 'eliminatedBy', 'proof'].filter((k) => new RegExp(`"${k}"\\s*:`).test(JSON.stringify(story)));
if (leaks.length) throw new Error(`The story still contains: ${leaks.join(', ')}`);

const files = ['story.json'], take = (dir, names) => { for (const n of names) { const f = `${dir}/${n}`; if (!fs.existsSync(p(f))) throw new Error(`Missing ${f}`); files.push(f); } };
const layers = (dir, extra = []) => take(dir, ['room.json', 'depth.png', ...Object.keys(JSON.parse(fs.readFileSync(p(dir, 'room.json'), 'utf8')).layers).map((n) => `${n}.webp`), ...(JSON.parse(fs.readFileSync(p(dir, 'room.json'), 'utf8')).albedo ? ['albedo.webp'] : []), ...extra]);
layers('rooms/street'); if (fs.existsSync(p('rooms/street-tall/room.json'))) layers('rooms/street-tall');
for (const id of new Set(story.apartments.map((a) => a.plate ?? a.id))) for (const d of [`rooms/${id}`, `rooms/${id}/far`]) layers(d, ['lamps.json', 'reach.bin']);
for (const n of new Set(Object.entries(story.people).map(([k, v]) => v.model ?? k))) take('people', ['', '-far'].flatMap((x) => [`${n}${x}.json`, `${n}${x}.bin`]));

// "Who built this?" keeps its records and pictures in private/ until they ship
if (fs.existsSync(p('private/makers.json'))) {
  const made = fs.readFileSync(p('private/makers.json'), 'utf8'); if (personal(made).length) throw new Error('private/makers.json holds something personal');
  files.push('makers.json', ...JSON.parse(made).rooms.flatMap((r) => [r.first?.src, r.last?.src]).filter(Boolean));
}

const bundle = async (entry) => (await build({ entryPoints: [p(entry)], bundle: true, minify: true, write: false, format: 'iife', loader: { '.css': 'text' }, logLevel: 'error' })).outputFiles[0].text.replaceAll('</script', '<\\/script');
const page = (js, data = '') => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>The Alderney</title>
<meta name="claude:search" content="The Alderney: an interactive Christmas Eve mystery. Watch a lit apartment building from across a snowy street, run the night backwards and forwards, lean into any window, and work out who took the violin during a ninety-second power cut.">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#05070c"><style>html,body{margin:0;background:#05070c}</style></head>
<body>${data}<script>${js}</script></body></html>`;

for (const d of ['dist', 'dist-offline']) { fs.rmSync(p(d), { recursive: true, force: true }); fs.mkdirSync(p(d), { recursive: true }); }
const read = (f) => (/^people.*bin$/.test(f) ? gzipSync(fs.readFileSync(p(f)), { level: 9 }) : f === 'story.json' ? Buffer.from(JSON.stringify(story)) : fs.readFileSync(p(f.startsWith('makers') ? `private/${f}` : f)));
let bytes = 0;
for (const f of files) { const b = read(f); bytes += b.length; fs.mkdirSync(path.dirname(p('dist', f)), { recursive: true }); fs.writeFileSync(p('dist', f), b); }
fs.writeFileSync(p('dist/index.html'), page(await bundle('src/index.js')));
fs.writeFileSync(p('dist-offline/The Alderney.html'), page(await bundle('src/offline.js'), files.map((f) => `<script type="text/plain" data-file="${f}">${read(f).toString('base64')}</script>`).join('')));
console.log(files.length + 1, 'files,', (bytes / 1e6).toFixed(1), 'MB to publish; offline copy', (fs.statSync(p('dist-offline/The Alderney.html')).size / 1e6).toFixed(1), 'MB');
if (files.length + 1 > 256) console.log('WARNING: more than 256 files, publish in two parts');
