// Fetch the CC0 Poly Haven assets a manifest names into .local/assets (not committed).
//   node tools/assets.mjs assets/3B.json
// Safe to re-run: finished files are checked and skipped.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'), store = path.join(root, '.local/assets');
const CAP = 5e9, PARALLEL = 8, agent = { 'User-Agent': 'asset-catalog-reader/1.0' };
const manifest = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const md5 = (f) => createHash('md5').update(fs.readFileSync(f)).digest('hex');
const used = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).reduce((n, e) => n + fs.statSync(path.join(e.parentPath, e.name)).size, 0) : 0);

async function pool(items, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (queue.length) await fn(queue.shift()); }));
}
const wanted = Object.entries(manifest).flatMap(([type, sizes]) => Object.entries(sizes).flatMap(([res, ids]) => ids.map((id) => ({ type, res, id }))));
const files = [], problems = [];
await pool(wanted, async ({ type, res, id }) => {
  try {
    const r = await fetch(`https://api.polyhaven.com/files/${id}`, { headers: agent, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json(), main = type === 'hdris' ? j.hdri?.[res]?.hdr : j.gltf?.[res]?.gltf;
    if (!main) throw new Error(`no ${res} version`);
    const dir = path.join(store, type, id);
    const add = (rel, f) => {
      const to = path.resolve(dir, rel);
      if (!to.startsWith(dir + path.sep)) throw new Error(`unsafe path ${rel}`);
      if (new URL(f.url).hostname !== 'dl.polyhaven.org') throw new Error(`unexpected host in ${f.url}`);
      files.push({ to, ...f });
    };
    add(path.basename(new URL(main.url).pathname), main);
    for (const [rel, f] of Object.entries(main.include ?? {})) add(rel, f);
  } catch (e) { problems.push(`${id}: ${e.message}`); }
});
const todo = files.filter((f) => !(fs.existsSync(f.to) && fs.statSync(f.to).size === f.size && md5(f.to) === f.md5));
const bytes = todo.reduce((n, f) => n + f.size, 0);
console.log(`${wanted.length} assets, ${files.length} files, ${(bytes / 1e6).toFixed(0)} MB to fetch`);
if (used(store) + bytes > CAP) { console.error('This would pass the 5 GB cap. Nothing fetched.'); process.exit(1); }
await pool(todo, async (f) => {
  try {
    const r = await fetch(f.url, { headers: agent, signal: AbortSignal.timeout(90000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = Buffer.from(await r.arrayBuffer());
    if (createHash('md5').update(data).digest('hex') !== f.md5) throw new Error('checksum mismatch');
    fs.mkdirSync(path.dirname(f.to), { recursive: true });
    // Several builders may fetch the same asset at once, so each file appears whole or not at all
    const part = `${f.to}.${process.pid}.part`; fs.writeFileSync(part, data); fs.renameSync(part, f.to);
  } catch (e) { problems.push(`${path.basename(f.to)}: ${e.message}`); }
});
console.log(problems.length ? `PROBLEMS\n${problems.join('\n')}` : 'All files present and verified', `(${(used(store) / 1e6).toFixed(0)} MB stored)`);
process.exit(problems.length ? 1 : 0);
