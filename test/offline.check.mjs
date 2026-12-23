// Open the single-file copy straight from disk, with no server, and make sure it plays.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { withPage } from '../tools/browser.mjs';
const file = pathToFileURL(path.resolve(import.meta.dirname, '../dist-offline/The Alderney.html')).href;
const ok = await withPage(async (page, errors) => {
  await page.goto(file); await page.waitForSelector('#title:not([disabled])', { timeout: 30000 }); await page.waitForTimeout(800);
  await page.screenshot({ path: path.resolve(import.meta.dirname, '../shots/tmp/offline.png') });
  const real = errors.filter((e) => !/404/.test(e)); real.forEach((e) => console.log('PAGE ERROR', e)); return !real.length;
}, { deadline: 60000 });
console.log(ok ? 'offline copy opens and draws' : 'offline copy FAILED'); process.exitCode = ok ? 0 : 1;
