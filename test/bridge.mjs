// Offline sweep over medley style changes: no near-silent gap longer than 0.25 s around the join.
// Usage: node test/bridge.mjs            known problem seeds plus a few others (~1 min)
//        node test/bridge.mjs first last   every seed in the range (184 seeds take ~17 min)   (needs a build with VITE_TEST_HOOKS=true, like the other tests)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';

const root = new URL('..', import.meta.url).pathname;
const dist = join(root, process.env.DIST ?? 'dist');
const range = process.argv.length > 3;
const seeds = range ? Array.from({ length: Number(process.argv[3]) - Number(process.argv[2]) + 1 }, (_, i) => Number(process.argv[2]) + i) : [74, 111, 160, 194, 82, 17, 18];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  const path = decodeURIComponent(req.url.split('?')[0]);
  try {
    res.writeHead(200, { 'content-type': types[extname(path) || '.html'] ?? 'application/octet-stream' }).end(await readFile(join(dist, path === '/' ? 'index.html' : path)));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction('window.__test');
const bad = [];
let bridged = 0;
for (const seed of seeds) {
  const t = await page.evaluate(async (s) => {
    const r = await window.__test.transition(s);
    return { quiet: r.quiet, label: r.label, ratio: r.join / Math.max(r.before, r.after) };
  }, seed);
  if (t.label.includes('bridged')) bridged++;
  if (t.label.includes('bridged') && (t.ratio > 1.4 || t.ratio < 0.5)) bad.push(`seed ${seed}: join level ${t.ratio.toFixed(2)}x its neighbours  ${t.label}`);
  if (t.quiet >= 0.25) bad.push(`seed ${seed}: ${t.quiet.toFixed(2)} s quiet  ${t.label}`);
}
console.log(`transition sweep (${seeds.length} seeds): ${bridged} bridged, ${bad.length} with a gap >= 0.25 s or a join level off by more than 1.4x`);
bad.forEach((b) => console.log(`  ${b}`));
await browser.close();
server.close();
process.exit(bad.length ? 1 : 0);
