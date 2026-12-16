// Offline renders of the app's seeded conductor with one layer at a time (and none muted), through the output chain.
// usage: DIST=<hooks build> node tools/clickscan/layers.mjs <seed> <cycles> <outDir>
import http from 'node:http';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';
const [seedArg, cyclesArg, outDir] = process.argv.slice(2);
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
await page.evaluateOnNewDocument((seedValue, process_genre) => {
  let a = seedValue >>> 0;
  Math.random = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  localStorage.setItem('focus-sounds.v1', JSON.stringify({ genreId: process_genre, medley: false, musicOn: true, ambience: {} }));
}, Number(seedArg), process.env.GENRE ?? 'lofi');
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction('window.__app && window.__test');
await page.evaluate(() => document.body.click());
await page.keyboard.press('Space');
await page.waitForFunction('window.__app.isPlaying()', { timeout: 60000 });
const hdr = (rate, frames) => { const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + frames * 16, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(3, 20); h.writeUInt16LE(4, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 16, 28); h.writeUInt16LE(16, 32); h.writeUInt16LE(32, 34); h.write('data', 36); h.writeUInt32LE(frames * 16, 40); return h; };
const info = await page.evaluate(() => ({ label: window.__app.conductor.sections[0].piece.label, layers: Object.keys(window.__app.conductor.sections[0].piece.layers), cps: window.__app.conductor.sections[0].piece.cps }));
console.log(JSON.stringify(info));
for (const solo of [null, ...info.layers]) {
  const r = await page.evaluate(async (so, n) => {
    const c = window.__app.conductor; const saved = c.muted; c.muted = new Set(so ? Object.keys(c.sections[0].piece.layers).filter((l) => l !== so) : []);
    c.cache?.clear?.();
    try { const x = await window.__test.renderLive(n, 48000); return x; } finally { c.muted = saved; }
  }, solo, Number(cyclesArg));
  const raw = Buffer.concat(r.chunks.map((c) => Buffer.from(c, 'base64')));
  fs.writeFileSync(join(outDir, `${solo ?? 'all'}.wav`), Buffer.concat([hdr(r.sampleRate, raw.length / 16), raw]));
  console.log(solo ?? 'all', raw.length / 16, r.errors.join('|'));
}
await browser.close(); server.close();
