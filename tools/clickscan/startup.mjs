// What happens in the first seconds after pressing play: main-thread long tasks and the browser's own underrun counter.
// usage: node tools/clickscan/startup.mjs <hooksBuild> <genreId> [cpuThrottle=1] [seconds=12]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';
const [dist, genre, throttle = '1', secs = '12'] = process.argv.slice(2);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (q, r) => {
  const p = q.url.split('?')[0];
  try { r.writeHead(200, { 'content-type': types[extname(p) || '.html'] }).end(await readFile(join(dist, p === '/' ? 'index.html' : p))); } catch { r.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument((g) => {
    localStorage.setItem('focus-sounds.v1', JSON.stringify({ genreId: g, medley: false, musicOn: true, musicVolume: 1, ambience: {} }));
    window.__long = [];
    new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push([Math.round(e.startTime), Math.round(e.duration)]))).observe({ entryTypes: ['longtask'] });
  }, genre);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction('window.__app');
  const cdp = await page.createCDPSession();
  if (Number(throttle) !== 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(throttle) });
  await page.evaluate(() => document.body.click());
  await page.evaluate(() => { window.__t0 = performance.now(); });
  await page.keyboard.press('Space');
  await page.waitForFunction('window.__app.isPlaying()', { timeout: 60000 });
  await page.evaluate(() => {
    const ctx = window.__app.player.audioContextIfReady();
    window.__u = [];
    setInterval(() => { const s = ctx.playbackStats?.toJSON?.(); window.__u.push([Math.round(ctx.currentTime * 100) / 100, s?.underrunEvents, +(s?.underrunDuration ?? 0).toFixed(3)]); }, 100);
  });
  await new Promise((r) => setTimeout(r, Number(secs) * 1000));
  const o = await page.evaluate(() => ({ t0: Math.round(window.__t0), long: window.__long, u: window.__u }));
  const first = o.u.find((x) => x[1] > 0);
  console.log(`${genre} throttle=${throttle}: long tasks after play (start ms rel, dur ms):`, JSON.stringify(o.long.filter((x) => x[0] >= o.t0).map(([s, d]) => [s - o.t0, d])));
  const last = o.u[o.u.length - 1];
  console.log(`  underrun events at end: ${last[1]} (${last[2]} s lost); first at audio time ${first ? first[0] : '-'}`);
} finally { await browser.close(); server.close(); }
