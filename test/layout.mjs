// The design's two rules: Space always plays/pauses and never scrolls, and the page never jumps when a tab or a group is chosen.
import { serve, launch, checker, sleep } from './lib.mjs';

const { check, done } = checker();
const { server, url } = await serve(process.env.DIST ?? 'dist');
const browser = await launch();
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 650 });
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));
await page.goto(url);
await page.waitForFunction('window.__app');

// ---- no jump: every main tab and every group chip, the page keeps its height
const metrics = () => page.evaluate(() => ({ h: document.documentElement.scrollHeight, y: scrollY }));
await page.evaluate(() => scrollTo(0, 220));
const base = await metrics();
let worst = 0;
const tabs = await page.$$eval('[role=tablist] [role=tab]', (t) => t.map((x) => x.id));
for (const id of tabs) {
  await page.evaluate((i) => document.getElementById(i).click(), id);
  const m = await metrics();
  worst = Math.max(worst, Math.abs(m.h - base.h), Math.abs(m.y - base.y));
}
check(worst === 0, `no page jump over ${tabs.length} tabs and group chips (largest change ${worst} px)`);
await page.evaluate(() => document.querySelector('[role=tab]').click());

// search results fill the same cell
await page.evaluate(() => {
  const s = document.querySelector('input[type=search]');
  s.value = 'a';
  s.dispatchEvent(new Event('input', { bubbles: true }));
});
const m1 = await metrics();
check(m1.h === base.h, `search results do not change the page height (${m1.h} vs ${base.h})`);
check(await page.evaluate(() => document.querySelectorAll('.card').length === 31), 'the 31 style cards stay in place while searching');
await page.evaluate(() => {
  const s = document.querySelector('input[type=search]');
  s.value = '';
  s.dispatchEvent(new Event('input', { bubbles: true }));
});

// ---- Space: play/pause exactly once, no scrolling, from every kind of focus
await page.evaluate(() => scrollTo(0, 150));
const kinds = {
  button: '.seg button',
  scene: '.vlist button',
  tab: '[role=tab]',
  slider: 'input[type=range]',
  'medley tick': '.cardwrap input',
  summary: 'summary',
  'play button': '.play',
};
let wrong = [];
for (const [name, sel] of Object.entries(kinds)) {
  const ok = await page.evaluate((s) => {
    const el = [...document.querySelectorAll(s)].find((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
    if (!el) return false;
    el.focus();
    return document.activeElement === el;
  }, sel);
  if (!ok) { wrong.push(`${name}: could not focus`); continue; }
  const before = await page.evaluate(() => ({ playing: window.__app.isPlaying(), y: scrollY, ticks: [...document.querySelectorAll('.cardwrap input')].map((i) => i.checked).join(), open: document.querySelector('details')?.open }));
  await page.keyboard.press('Space');
  await sleep(700);
  const after = await page.evaluate(() => ({ playing: window.__app.isPlaying(), y: scrollY, ticks: [...document.querySelectorAll('.cardwrap input')].map((i) => i.checked).join(), open: document.querySelector('details')?.open }));
  if (after.playing === before.playing) wrong.push(`${name}: did not toggle`);
  if (after.y !== before.y) wrong.push(`${name}: page scrolled (${before.y} -> ${after.y})`);
  if (after.ticks !== before.ticks) wrong.push(`${name}: toggled a tick box`);
  if (after.open !== before.open) wrong.push(`${name}: toggled the fold`);
}
check(wrong.length === 0, `Space plays or pauses exactly once from every kind of focus${wrong.length ? ': ' + wrong.join('; ') : ''}`);
// the page itself
await page.evaluate(() => document.activeElement.blur());
const t0 = await page.evaluate(() => ({ playing: window.__app.isPlaying(), y: scrollY }));
await page.keyboard.press('Space');
await sleep(700);
const t1 = await page.evaluate(() => ({ playing: window.__app.isPlaying(), y: scrollY }));
check(t1.playing !== t0.playing && t1.y === t0.y, 'Space with nothing focused toggles and does not scroll');
// the search field keeps its spaces
await page.focus('input[type=search]');
const p0 = await page.evaluate(() => window.__app.isPlaying());
await page.keyboard.type('lo fi');
check((await page.$eval('input[type=search]', (i) => i.value)) === 'lo fi' && (await page.evaluate(() => window.__app.isPlaying())) === p0, 'the search field takes spaces and does not play or pause');
check(problems.length === 0, `no page errors${problems.length ? ': ' + problems.join(' | ') : ''}`);
await browser.close();
server.close();
done();
