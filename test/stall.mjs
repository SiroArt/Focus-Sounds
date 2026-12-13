// Repeatable fault injection: the page is stalled on purpose while music plays and styles change, and we count the
// events Strudel drops ("skip query: too late"). Seeded, so every run plays the same music.
// A control run with Strudel's original 0.2 s window proves the test can see the problem.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';

const root = new URL('..', import.meta.url).pathname;
const dist = join(root, process.env.DIST ?? 'dist');
const STALL_MS = 600; // every 5 s: longer than the old 0.2 s window, shorter than the new 1.0 s one
const SECONDS = 28;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  try {
    res.writeHead(200, { 'content-type': types[extname(path) || '.html'] }).end(await readFile(join(dist, path === '/' ? 'index.html' : path)));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// one browser per run: tabs of one browser share focus, and background tabs ignore the key presses
async function run(overlap, { stall = STALL_MS, seed = 7 } = {}) {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
  const page = await browser.newPage();
  await page.evaluateOnNewDocument((overlapSetting, seedValue) => {
    let a = seedValue >>> 0;
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    localStorage.setItem('focus-sounds.v1', JSON.stringify({ genreId: 'lofi', medley: true, musicOn: true, ambience: {} }));
    if (overlapSetting !== null) localStorage.setItem('focus-sounds-debug-settings-v1', JSON.stringify({ schedulerOverlap: overlapSetting }));
    window.__drops = 0;
    const log = console.log.bind(console);
    console.log = (...args) => (/skip query: too late|cannot schedule sounds in the past/.test(String(args[0])) && window.__drops++, log(...args));
    const warn = console.warn.bind(console);
    console.warn = (...args) => (/cannot schedule sounds in the past/.test(String(args[0])) && window.__drops++, warn(...args));
  }, overlap, seed);
  await page.goto(url);
  await page.waitForFunction('window.__app');
  await page.evaluate(() => document.body.click());
  await page.keyboard.press('Space');
  await page.waitForFunction('window.__app.isPlaying()', { timeout: 30000 });
  await sleep(3000); // start-up skips ("still loading") are not what is measured
  const before = await page.evaluate(() => window.__drops);
  await page.evaluate((ms) => setInterval(() => { const t = performance.now(); while (performance.now() - t < ms); }, 5000), stall);
  const start = Date.now();
  let changes = 0;
  while (Date.now() - start < SECONDS * 1000) {
    await sleep(500);
    if ((Date.now() - start) / 1000 > (changes + 1) * 9) (await page.keyboard.press('n'), changes++); // style change every 9 s
  }
  const result = await page.evaluate(() => ({ drops: window.__drops, playing: window.__app.isPlaying(), sections: window.__app.conductor.sections.map((s) => s.piece.genreId).join(',') }));
  await browser.close();
  return { ...result, drops: result.drops - before, changes };
}

const [fixed, control] = await Promise.all([run(null), run(0.1)]);
const problems = [];
const check = (ok, what) => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`), ok || problems.push(what));
check(fixed.playing, 'still playing after the stalls');
check(fixed.drops === 0, `default lookahead survives ${STALL_MS} ms stalls with ${fixed.changes} style changes: dropped events ${fixed.drops}`);
check(control.drops > 0, `control with Strudel's original 0.2 s window does drop events (${control.drops}), so the test can see the problem`);
server.close();
if (problems.length) {
  console.log(`\n${problems.length} problem(s)`);
  process.exit(1);
}
