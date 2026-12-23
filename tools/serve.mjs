// Serve the game locally: node tools/serve.mjs [port] [dev]
// "dev" uses the stand-in story in src/dev instead of the real one.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const types = { '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.js': 'text/javascript', '.bin': 'application/octet-stream' };
export async function serve({ port = 0, story = 'src/dev/story.json', entry = 'src/dev/index.js' } = {}) {
  const { outputFiles } = await build({ entryPoints: [path.join(root, entry)], bundle: true, write: false, logLevel: 'error', format: 'iife', loader: { '.css': 'text' } });
  const page = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>The Alderney</title><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><link rel="icon" href="data:,"></head><body><script src="/app.js"></script></body></html>';
  const server = http.createServer((q, r) => {
    const url = decodeURIComponent(new URL(q.url, 'http://x').pathname), file = url === '/story.json' ? path.join(root, story) : path.join(root, path.normalize(url));
    if (url === '/') { r.setHeader('content-type', 'text/html'); return r.end(page); }
    if (url === '/app.js') { r.setHeader('content-type', 'text/javascript'); return r.end(outputFiles[0].text); }
    if ((url !== '/story.json' && !/^\/(rooms|people)\//.test(url)) || !fs.existsSync(file)) { r.statusCode = 404; return r.end(); }
    r.setHeader('content-type', types[path.extname(file)] ?? 'application/octet-stream'); fs.createReadStream(file).pipe(r);
  });
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close(), bytes: outputFiles[0].text.length };
}
if (process.argv[1] === import.meta.filename) { const s = await serve({ port: +(process.argv[2] ?? 8123), story: process.argv[3] === 'dev' ? undefined : 'private/story.json' }); console.log(s.url); }
