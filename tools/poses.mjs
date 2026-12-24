// Photograph movement as contact sheets in shots/tmp:
//   node tools/poses.mjs                 every pose, six moments from two angles
//   node tools/poses.mjs cook eat        only these
//   node tools/poses.mjs --cells x.json  any list of pictures (see src/poseView.js)
// --person name, --every seconds, --from seconds, --out name
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { build } from 'esbuild';
import { withPage } from './browser.mjs';
import { POSES } from '../src/engine/poses.js';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args.splice(i, 2)[1]; };
const person = opt('person', 'wren'), every = +opt('every', 0), from = +opt('from', 0.8), list = opt('cells'), name = opt('out', 'poses');
const root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'shots/tmp');
fs.mkdirSync(out, { recursive: true });
const { outputFiles } = await build({ entryPoints: [path.join(root, 'src/poseView.js')], bundle: true, write: false, logLevel: 'error' });
const server = http.createServer((q, r) => {
  const url = new URL(q.url, 'http://x').pathname, file = path.join(root, path.normalize(url));
  if (url === '/') { r.setHeader('content-type', 'text/html'); return r.end('<!DOCTYPE html><link rel="icon" href="data:,"><body style="margin:0"><script src="/app.js"></script>'); }
  if (url === '/app.js') { r.setHeader('content-type', 'text/javascript'); return r.end(outputFiles[0].text); }
  if (!/^\/people\//.test(url) || !fs.existsSync(file)) { r.statusCode = 404; return r.end(); }
  fs.createReadStream(file).pipe(r);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));

// A hug needs someone to hug.
const pairs = (pose, t) => (pose === 'hug' ? { options: { pair: 1 }, at: [0, 0.18, 0], other: { pose, t, options: { pair: 1, partner: 1, seed: 3 }, at: [0, -0.18, 0], turn: Math.PI } } : {});

const sheets = [];
if (list) { const { cells, size } = JSON.parse(fs.readFileSync(list, 'utf8')); sheets.push([name, cells, size]); }
else {
  const names = args.length ? args : Object.keys(POSES);
  // Uneven gaps, so a loop of any length would show itself.
  const times = [0, 1.1, 2.9, 6.2, 13.7, 31.4].map((t, i) => from + (every ? i * every : t));
  for (let i = 0; i < names.length; i += 3) {
    const some = names.slice(i, i + 3);
    sheets.push([`${name}-${some.join('-')}`, some.flatMap((pose) => [...times.map((t) => ({ pose, t, view: 'front', ...pairs(pose, t) })), ...times.map((t) => ({ pose, t, view: 'side', ...pairs(pose, t) }))]), { cols: 12, w: 170, h: 270 }]);
  }
}
try {
  const ok = await withPage(async (page, errors) => {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.ready);
    await page.evaluate((n) => window.enter(n), person);
    for (const [n, cells, size] of sheets) {
      const jpg = await page.evaluate(([c, s]) => window.draw(c, s), [cells, size]);
      fs.writeFileSync(path.join(out, `${n}.jpg`), Buffer.from(jpg.split(',')[1], 'base64'));
      console.log(path.join('shots/tmp', `${n}.jpg`));
    }
    errors.forEach((e) => console.log('PAGE ERROR', e));
    return !errors.length;
  }, { width: 800, height: 600, deadline: 85000 });
  process.exitCode = ok ? 0 : 1;
} finally { server.close(); }
