// Run a Blender script through the shared queue:
//   node tools/blender.mjs [--limit seconds] tools/blender/room.py 3B draft
import { spawn } from 'node:child_process';
import path from 'node:path';
import { takeSlot } from './slots.mjs';

const args = process.argv.slice(2);
const limit = args[0] === '--limit' ? +args.splice(0, 2)[1] : 180;
const [script, ...rest] = args;
if (!script || !(limit > 0)) { console.error('Usage: node tools/blender.mjs [--limit seconds] script.py [args]'); process.exit(1); }
const root = path.resolve(import.meta.dirname, '..');
const release = await takeSlot(1800e3);
const p = spawn('nice', ['-n', '8', path.join(root, '.local/Blender.app/Contents/MacOS/Blender'), '-b', '--factory-startup', '-t', '4', '-P', script, '--', ...rest]);
let late = false, tail = '';
const timer = setTimeout(() => { late = true; p.kill('SIGKILL'); }, limit * 1000);
const show = (d) => {
  const lines = (tail + d).split('\n'); tail = lines.pop();
  for (const l of lines) if (!/^\d\d:\d\d[:.]|^Fra:|^Blender |^$|^Info: Saved/.test(l)) console.log(l);
};
p.stdout.on('data', show); p.stderr.on('data', show);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { p.kill('SIGKILL'); release(); process.exit(1); });
p.on('close', (code) => {
  clearTimeout(timer); release();
  if (tail) console.log(tail);
  if (late) console.log(`STOPPED: passed the ${limit}s limit`);
  process.exit(late ? 1 : code ?? 1);
});
