// usage: DIST=<hooks build> node tools/clickscan/cost1.mjs <genre> [seed] [strip-regex]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';
const [genre, seed = '11', strip = ''] = process.argv.slice(2);
const dist = process.env.DIST;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => { const p = req.url.split('?')[0]; try { res.writeHead(200, { 'content-type': types[extname(p) || '.html'] }).end(await readFile(join(dist, p === '/' ? 'index.html' : p))); } catch { res.writeHead(404).end(); } });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction('window.__test');
for (const solo of [null, 'drums', 'bass', 'chords', 'melody', 'extra']) {
  const r = await page.evaluate((id, s, so, st) => window.__test.cost(id, s, 8, 48000, so, st), genre, Number(seed), solo, strip);
  console.log(`${r.cost.toFixed(3)}  ${solo ?? 'all'}`);
}
await browser.close(); server.close();
