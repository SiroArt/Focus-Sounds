// Renders Strudel code snippets through the output chain and writes 4-channel WAVs (for negative controls).
// usage: DIST=/abs node tools/clickscan/code.mjs <outDir> name=<code> [name=<code> ...]
import http from 'node:http';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';
const [outDir, ...jobs] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const dist = process.env.DIST ?? new URL('../../dist', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  const p = req.url.split('?')[0];
  try { res.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream' }).end(await readFile(join(dist, p === '/' ? 'index.html' : p))); } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', args: ['--mute-audio'] });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction('window.__test');
for (const job of jobs) {
  const name = job.slice(0, job.indexOf('='));
  const code = job.slice(job.indexOf('=') + 1);
  const r = await page.evaluate((c) => window.__test.renderCode(c, 10), code);
  const raw = Buffer.concat(r.chunks.map((c) => Buffer.from(c, 'base64')));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + raw.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(3, 20); h.writeUInt16LE(4, 22);
  h.writeUInt32LE(r.sampleRate, 24); h.writeUInt32LE(r.sampleRate * 16, 28); h.writeUInt16LE(16, 32); h.writeUInt16LE(32, 34); h.write('data', 36); h.writeUInt32LE(raw.length, 40);
  fs.writeFileSync(join(outDir, `${name}.wav`), Buffer.concat([h, raw]));
  console.log(name, r.errors.join('|'));
}
await browser.close();
server.close();
