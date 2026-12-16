// Version shown bottom right, service worker active, offline start, and the upgrade from V1's service worker.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { serve, launch, checker, sleep, root } from './lib.mjs';

const { check, done } = checker();
const version = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version;
const { server, url } = await serve('dist');
const browser = await launch();
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1300, height: 900 });
  await page.goto(url);
  await page.waitForSelector('footer .version');
  const shown = await page.$eval('footer .version', (el) => ({ text: el.textContent, box: el.getBoundingClientRect().toJSON(), win: [innerWidth, innerHeight] }));
  check(shown.text === `v${version}`, `version shown: ${shown.text} (package.json ${version})`);
  check(shown.box.right < 270 && shown.box.bottom > shown.win[1] - 120 && shown.box.bottom <= shown.win[1], 'version sits at the foot of the rail');
  const cached = await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    await new Promise((r) => (navigator.serviceWorker.controller ? r() : navigator.serviceWorker.addEventListener('controllerchange', r)));
    const keys = await caches.keys();
    const names = keys.length ? (await (await caches.open(keys[0])).keys()).map((r) => new URL(r.url).pathname) : [];
    return { keys, names };
  });
  check(cached.keys.length === 1 && cached.names.some((n) => n.endsWith('.wasm')) && cached.names.length >= 6, `service worker active, cache ${cached.keys[0]} holds the engine (${cached.names.length} files)`);
  const manifest = await page.evaluate(async () => (await fetch('./manifest.webmanifest')).json());
  check(manifest.display === 'standalone' && manifest.icons.some((i) => i.sizes === '512x512'), 'manifest has standalone display and a 512 px icon');

  // offline: the server is gone, the page and its engine still start and play
  await page.setOfflineMode(true);
  server.close();
  const offline = await browser.newPage();
  await offline.goto(url, { waitUntil: 'load' });
  await offline.waitForSelector('footer .version', { timeout: 10000 });
  check(await offline.evaluate(() => typeof window.__app === 'object' && document.querySelectorAll('.card').length === 31), 'page starts with all 31 styles with the server stopped');
  await offline.click('button.play');
  await sleep(2000);
  const rms = await offline.evaluate(async () => {
    const c = await window.__app.audio.capture(24000);
    return Math.sqrt(c.l.reduce((s, x) => s + x * x, 0) / c.l.length);
  });
  check(rms > 0.03, `plays offline (rms ${rms.toFixed(3)})`);
} finally {
  await browser.close();
  server.close();
}

// Upgrade: a browser that holds V1 (its service worker, its cache, its saved settings) must load V2 and not stay on V1.
const v1 = process.env.V1_DIST;
if (v1) {
  const old = await serve(v1);
  const port = new URL(old.url).port;
  const b2 = await launch();
  const p = await b2.newPage();
  await p.goto(old.url);
  await p.waitForSelector('footer .version');
  const v1Version = await p.$eval('footer .version', (e) => e.textContent);
  await p.evaluate(async () => {
    await navigator.serviceWorker.ready;
    await new Promise((r) => (navigator.serviceWorker.controller ? r() : navigator.serviceWorker.addEventListener('controllerchange', r)));
  });
  check(v1Version === 'v1.1.1', `V1 page is the old one (${v1Version}) and its service worker controls it`);
  old.server.close();
  // V2 now answers on the same address, as the real site does
  const { createServer } = await import('node:http');
  const next = await serve('dist');
  await new Promise((r) => next.server.close(r));
  await new Promise((r) => next.server.listen(Number(port), '127.0.0.1', r));
  await p.reload({ waitUntil: 'load' });
  await p.waitForFunction((v) => document.querySelector('footer .version')?.textContent === v, { timeout: 15000 }, `v${version}`).catch(() => {});
  const nowVersion = await p.$eval('footer .version', (e) => e.textContent).catch(() => '?');
  check(nowVersion === `v${version}`, `after reload the old browser shows ${nowVersion}`);
  let caches2 = [];
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    caches2 = await p.evaluate(async () => await caches.keys());
    if (caches2.length === 1 && caches2[0].includes(version)) break;
  }
  console.log('caches:', caches2.join(', '), '| workers:', await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => [r.active?.state, r.waiting?.state, r.installing?.state].join('/')).join(' ')));
  check(caches2.length === 1 && caches2[0].includes(version), `old caches deleted, only ${caches2.join(',')} remains`);
  await p.reload({ waitUntil: 'load' });
  await p.waitForSelector('.card', { timeout: 10000 });
  check((await p.evaluate(() => document.querySelectorAll('.card').length)) === 31, 'second visit runs V2 from its cache');
  await b2.close();
  next.server.close();
} else console.log('skip: set V1_DIST to a folder with the V1 build to test the upgrade');
done();
