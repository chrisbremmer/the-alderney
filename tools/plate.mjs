// Photograph a rendered room in the browser: node tools/plate.mjs 3B
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { build } from 'esbuild';
import { withPage } from './browser.mjs';

const id = process.argv[2] ?? '3B', root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'shots/tmp');
const { outputFiles } = await build({ entryPoints: [path.join(root, 'src/plateView.js')], bundle: true, write: false, logLevel: 'error' });
const types = { '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png' };
const server = http.createServer((q, r) => {
  const url = new URL(q.url, 'http://x').pathname, file = path.join(root, path.normalize(url));
  if (url === '/') { r.setHeader('content-type', 'text/html'); return r.end('<!DOCTYPE html><link rel="icon" href="data:,"><style>body{margin:0;overflow:hidden}canvas{display:block}</style><script src="/app.js"></script>'.replace('<script', '<body><script')); }
  if (url === '/app.js') { r.setHeader('content-type', 'text/javascript'); return r.end(outputFiles[0].text); }
  if (!/^\/(rooms|people)\//.test(url) || !fs.existsSync(file)) { r.statusCode = 404; return r.end(); }
  r.setHeader('content-type', types[path.extname(file)] ?? 'application/octet-stream'); fs.createReadStream(file).pipe(r);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const off = { lamp: 0, kitchen: 0, string: 0, grow: 0 };
const sofa = { at: [-1.06, 3.6, 0.045], turn: 0.06 }, wren = (o) => ({ people: { wren: { ...sofa, ...o } } });
const only = process.argv[3];
const near = [390, 330, 320, 200];
const shots = [
  ['read', wren({ pose: 'read', t: 3 })], ['read-near', { ...wren({ pose: 'read', t: 3 }), zoom: near }],
  ['stand', wren({ pose: 'stand', at: [0.35, 2.6, 0], turn: 0.3 })], ['walk', wren({ pose: 'walk', t: 0.3, at: [0.5, 2.2, 0], turn: 1.4 })],
  ...[0, 1, 2, 3, 4].map((test) => [`test${test}`, { ...wren({ pose: 'read', t: 3 }), zoom: [470, 410, 80, 50], test }]),
  ['blackout', { ...wren({ pose: 'read', t: 3 }), lights: off }], ['empty', {}],
];
try {
  const ok = await withPage(async (page, errors) => {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.ready);
    console.log('layers', (await page.evaluate((i) => window.open3(i), id)).join(', '));
    console.log('bones', (await page.evaluate(() => window.enter('wren'))).length);
    for (const [name, o] of shots.filter(([n]) => (only ? n.startsWith(only) : !n.startsWith('test')))) {
      const ms = await page.evaluate((x) => window.draw(x), o);
      await page.screenshot({ path: path.join(out, `${id}-web-${name}.png`) });
      console.log(name, ms, 'ms a frame');
    }
    errors.forEach((e) => console.log('PAGE ERROR', e));
    return !errors.length;
  }, { width: 1280, height: 800 });
  process.exitCode = ok ? 0 : 1;
} finally { server.close(); }
