// Offline renders of medley joins (genre changes, bridged or not) as WAV, for clickscan.
// usage: DIST=<hooks build> node tools/clickscan/joins.mjs <outDir> <seed> [seed ...]
import http from 'node:http';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';
const [outDir, ...seeds] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const dist = process.env.DIST;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  const p = req.url.split('?')[0];
  try { res.writeHead(200, { 'content-type': types[extname(p) || '.html'] }).end(await readFile(join(dist, p === '/' ? 'index.html' : p))); } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction('window.__test');
for (const s of seeds) {
  const r = await page.evaluate(async (seed) => { const x = await window.__test.transition(Number(seed)); return { label: x.label, wav: x.wav, quiet: x.quiet }; }, s);
  fs.writeFileSync(join(outDir, `join-${s}.wav`), Buffer.from(r.wav, 'base64'));
  console.log(s, r.label, 'quiet', r.quiet);
}
await browser.close(); server.close();
