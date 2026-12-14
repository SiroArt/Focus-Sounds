// Render cost per style: seconds of CPU per second of audio (offline render, same output chain). Phones are several times slower than a desktop.
// usage: DIST=<hooks build> node tools/clickscan/cost.mjs [seed=11] [bars=8]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';
const [seed = '11', bars = '8'] = process.argv.slice(2);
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
const rows = [];
for (const g of await page.evaluate(() => window.__test.genres())) {
  const r = await page.evaluate((id, s, b) => window.__test.cost(id, s, b), g.id, Number(seed), Number(bars));
  rows.push({ id: g.id, label: r.label, cost: r.cost });
  console.log(`${r.cost.toFixed(3)}  ${g.id}  ${r.label}`);
}
await browser.close(); server.close();
