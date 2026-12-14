// Offline renders of every style (several seeds) through the speakers' output chain, written as 4-channel WAVs.
// usage: node tools/clickscan/genres.mjs <outDir> [seeds=3] [bars=16] [genreId ...]   needs VITE_TEST_HOOKS=true build
import http from 'node:http';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';

const [outDir, seedsArg = '3', barsArg = '16', ...rest] = process.argv.slice(2);
const solo = (rest.find((a) => a.startsWith('solo=')) ?? '').slice(5) || null;
const suffix = (rest.find((a) => a.startsWith('suffix=')) ?? '').slice(7);
const tag = (rest.find((a) => a.startsWith('tag=')) ?? '').slice(4);
const only = rest.filter((a) => !a.startsWith('solo=') && !a.startsWith('suffix=') && !a.startsWith('tag='));
fs.mkdirSync(outDir, { recursive: true });
const dist = process.env.DIST ?? new URL('../../dist', import.meta.url).pathname;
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
const wavHeader = (rate, frames) => {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + frames * 16, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(3, 20);
  h.writeUInt16LE(4, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 16, 28); h.writeUInt16LE(16, 32); h.writeUInt16LE(32, 34);
  h.write('data', 36); h.writeUInt32LE(frames * 16, 40);
  return h;
};
const genres = (await page.evaluate(() => window.__test.genres())).map((g) => g.id).filter((id) => !only.length || only.includes(id));
for (const id of genres) {
  for (let seed = 1; seed <= Number(seedsArg); seed++) {
    const r = await page.evaluate(async (g, s, b, so, sf) => {
      // each render closes the audio context it used; the next one builds its own
      const x = await window.__test.renderPiece(g, s, b, 48000, so, sf);
      return x;
    }, id, seed * 11, Number(barsArg), solo, suffix);
    const raw = Buffer.concat(r.chunks.map((c) => Buffer.from(c, 'base64')));
    fs.writeFileSync(join(outDir, `${id}-${seed}${solo ? '-' + solo : ''}${tag ? '-' + tag : ''}.wav`), Buffer.concat([wavHeader(r.sampleRate, raw.length / 16), raw]));
    console.log(`${id} seed ${seed * 11}: ${r.label}${r.errors.length ? ' ERRORS ' + r.errors.join('|') : ''}`);
  }
}
await browser.close();
server.close();
