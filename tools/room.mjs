// Photograph one apartment:
//   node tools/room.mjs 3B [outDir]
// Shots come from src/apartments/shots/<id>.json, or a sensible default set.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { withPage } from './browser.mjs';

const [id, out = 'shots/tmp'] = process.argv.slice(2);
if (!id) { console.error('Usage: node tools/room.mjs <apartment> [outDir]'); process.exit(1); }
const root = path.resolve(import.meta.dirname, '..');
const custom = path.join(root, 'src/apartments/shots', `${id}.json`);
const spec = fs.existsSync(custom) ? JSON.parse(fs.readFileSync(custom, 'utf8')) : { people: [], shots: [{ name: 'front' }, { name: 'left', view: 'left' }, { name: 'right', view: 'right' }] };
fs.mkdirSync(out, { recursive: true });
const { outputFiles } = await build({ entryPoints: [path.join(root, 'src/roomView.js')], bundle: true, write: false, logLevel: 'error' });
const ok = await withPage(async (page, errors) => {
  await page.setContent('<!DOCTYPE html><style>body{margin:0;overflow:hidden}canvas{display:block}</style>');
  await page.addScriptTag({ content: outputFiles[0].text });
  await page.waitForFunction(() => window.ready);
  console.log(id, JSON.stringify(await page.evaluate(([i, p]) => window.room.open(i, p), [id, spec.people])));
  for (const s of spec.shots) {
    const ms = await page.evaluate((o) => window.room.draw(o), s);
    const file = path.join(out, `${id}-${s.name}.png`);
    await page.screenshot({ path: file });
    console.log(`${file}  ${ms} ms`);
  }
  errors.forEach((e) => console.log('PAGE ERROR', e));
  return !errors.length;
}, { width: 1280, height: 800 });
process.exit(ok ? 0 : 1);
