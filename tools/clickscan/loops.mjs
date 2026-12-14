// Writes every ambience loop twice in a row as stereo float WAVs: the loop point sits in the middle.
// usage: DIST=/abs/path node tools/clickscan/loops.mjs <outDir>
import http from 'node:http';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';
const [outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const dist = process.env.DIST ?? new URL('../../dist', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  const p = req.url.split('?')[0];
  try { res.writeHead(200, { 'content-type': types[extname(p) || '.html'] }).end(await readFile(join(dist, p === '/' ? 'index.html' : p))); } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', args: ['--mute-audio'] });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction('window.__test');
const loops = await page.evaluate(() => window.__test.loops(48000));
for (const l of loops) {
  const a = new Float32Array(Buffer.from(l.left, 'base64').buffer.slice(0));
  const b = new Float32Array(Buffer.from(l.right, 'base64').buffer.slice(0));
  const out = Buffer.alloc(a.length * 8);
  for (let i = 0; i < a.length; i++) { out.writeFloatLE(a[i], i * 8); out.writeFloatLE(b[i], i * 8 + 4); }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + out.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(3, 20); h.writeUInt16LE(2, 22);
  h.writeUInt32LE(48000, 24); h.writeUInt32LE(48000 * 8, 28); h.writeUInt16LE(8, 32); h.writeUInt16LE(32, 34); h.write('data', 36); h.writeUInt32LE(out.length, 40);
  fs.writeFileSync(join(outDir, `${l.id}.wav`), Buffer.concat([h, out]));
  console.log(`${l.id} ${l.seconds.toFixed(1)} s loop`);
}
await browser.close();
server.close();
