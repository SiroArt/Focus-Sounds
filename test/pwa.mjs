// The build must show its version bottom right, install a service worker, and start again with the network gone.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';

const root = new URL('..', import.meta.url).pathname;
const dist = join(root, process.env.DIST ?? 'dist');
const version = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  try {
    res.writeHead(200, { 'content-type': types[extname(path) || '.html'] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(await readFile(join(dist, path === '/' ? 'index.html' : path)));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
let failed = 0;
const check = (ok, what) => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`), ok || failed++);
try {
  const page = await browser.newPage();
  await page.goto(url);
  await page.waitForSelector('footer .version');
  const shown = await page.$eval('footer .version', (el) => ({ text: el.textContent, box: el.getBoundingClientRect().toJSON(), win: [innerWidth, innerHeight] }));
  check(shown.text === `v${version}`, `version shown: ${shown.text} (package.json ${version})`);
  check(shown.box.right > shown.win[0] - 40 && shown.box.bottom > shown.win[1] - 40, 'version sits in the bottom right corner');
  const cached = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    await new Promise((r) => (navigator.serviceWorker.controller ? r() : navigator.serviceWorker.addEventListener('controllerchange', r)));
    const keys = await caches.keys();
    const files = keys.length ? (await (await caches.open(keys[0])).keys()).length : 0;
    return { scope: reg.scope, keys, files };
  });
  check(cached.keys.length === 1 && cached.files >= 5, `service worker active, cache ${cached.keys[0]} holds ${cached.files} files`);
  const manifest = await page.evaluate(async () => (await fetch('./manifest.webmanifest')).json());
  check(manifest.display === 'standalone' && manifest.icons.some((i) => i.sizes === '512x512'), 'manifest has standalone display and a 512 px icon');
  await page.setOfflineMode(true);
  server.close();
  const offline = await browser.newPage();
  await offline.goto(url, { waitUntil: 'load' });
  await offline.waitForSelector('footer .version', { timeout: 10000 });
  const ready = await offline.evaluate(() => typeof window.__app === 'object' && document.querySelectorAll('button').length > 5);
  check(ready, 'page starts and shows its controls with the server stopped');
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
