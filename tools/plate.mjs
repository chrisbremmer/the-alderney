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
  if (!url.startsWith('/rooms/') || !fs.existsSync(file)) { r.statusCode = 404; return r.end(); }
  r.setHeader('content-type', types[path.extname(file)] ?? 'application/octet-stream'); fs.createReadStream(file).pipe(r);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const off = { lamp: 0, kitchen: 0, string: 0, grow: 0 };
const shots = [['all', {}], ['tree-only', { lights: { ...off, string: 1 } }], ['blackout', { lights: off }], ['sway-left', { sway: [-0.35, 0.05] }], ['sway-right', { sway: [0.35, -0.05] }]];
try {
  const ok = await withPage(async (page, errors) => {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.ready);
    console.log('layers', (await page.evaluate((i) => window.open3(i), id)).join(', '));
    for (const [name, o] of shots) {
      const ms = await page.evaluate((x) => window.draw(x), o);
      await page.screenshot({ path: path.join(out, `${id}-web-${name}.png`) });
      console.log(name, ms, 'ms a frame');
    }
    errors.forEach((e) => console.log('PAGE ERROR', e));
    return !errors.length;
  }, { width: 1280, height: 800 });
  process.exitCode = ok ? 0 : 1;
} finally { server.close(); }
