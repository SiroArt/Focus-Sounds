// Drives the built page in headless Chromium: real clicks and keys, the real worklet, no foreign requests.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { serve, launch, checker, sleep, measure, root } from './lib.mjs';

const { check, done } = checker();
const { server, url } = await serve(process.env.DIST ?? 'dist');
const browser = await launch();
const page = await browser.newPage();
await page.setViewport({ width: 1300, height: 1000 });
const problems = [];
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(`console.${m.type()}: ${m.text().slice(0, 200)}`));
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('request', (r) => !/^(data|blob):/.test(r.url()) && !r.url().startsWith(url) && problems.push(`foreign request ${r.url()}`));

// an old save from V1, with ids and shapes this version does not know, must not break the start
await page.evaluateOnNewDocument(() => {
  if (!localStorage.getItem('focus-sounds.v1'))
    localStorage.setItem('focus-sounds.v1', JSON.stringify({ genreId: 'gone', medleyGenres: ['gone'], pad: 5, favorites: [{ genreId: 'x' }] }));
  if (!localStorage.getItem('focus-sounds.v2') && location.hash === '#junk') localStorage.setItem('focus-sounds.v2', JSON.stringify({ genreId: 'gone', medleyGenres: 'no', pad: 5, ambience: 3, favorites: [{ genreId: 'x' }, null] }));
});
await page.goto(`${url}#junk`);
await page.waitForFunction('window.__app');
check(await page.evaluate(() => document.querySelectorAll('.card').length === 31), '31 style buttons from the engine');
check(await page.evaluate(() => document.querySelectorAll('.slider').length >= 16), 'sliders present');
check(await page.$eval('footer a[href="https://github.com/SiroArt/Focus-Sounds"]', (a) => a.textContent === 'Source'), 'footer links to the source repository');
check(await page.evaluate(() => window.__app.state.genreId === 'lofi'), 'a broken old save falls back to defaults');
await mkdir(join(root, 'test/out'), { recursive: true });
await page.screenshot({ path: join(root, 'test/out/ui-start.png'), fullPage: true });

const text = (sel) => page.$eval(sel, (e) => e.textContent);
const click = async (label) => {
  const ok = await page.evaluate((t) => {
    const b = [...document.querySelectorAll('button, summary')].find((x) => x.firstChild?.textContent === t || x.textContent === t);
    if (!b) return false;
    b.scrollIntoView({ block: 'center' });
    b.setAttribute('data-test', 'target');
    return true;
  }, label);
  if (!ok) throw new Error(`no button "${label}"`);
  await page.click('[data-test=target]');
  await page.evaluate(() => document.querySelector('[data-test=target]')?.removeAttribute('data-test'));
};
const grab = async (ms = 1000) =>
  page.evaluate(async (frames) => {
    const c = await window.__app.audio.capture(frames);
    return { l: Array.from(c.l), r: Array.from(c.r) };
  }, Math.round(48 * ms));
const audible = async (ms = 1000) => {
  const { l, r } = await grab(ms);
  return measure(l, r);
};
const status = () => page.evaluate(() => Array.from(window.__app.audio.status));

// scene: one click starts everything
await click('Block out calls');
await sleep(2500);
check(await page.evaluate(() => window.__app.isPlaying()), 'scene starts playback');
const a1 = await audible(1500);
check(a1.rms > 0.03 && a1.peak < 0.95, `audible, not clipped (rms ${a1.rms.toFixed(3)}, peak ${a1.peak.toFixed(2)})`);
check((await text('h2')) === 'Lo-Fi Focus', 'title shows the style');
check(/\d+ bpm/.test(await text('.meta')) && /seed \d+/.test(await text('.meta')) && /phrase \d+ \/ 8/.test(await text('.meta')), `info chips: ${await text('.meta')}`);
check((await page.$$eval('.bars i', (b) => b.length)) === 8, 'eight bar markers');

// hidden tab: the user works in other windows
const other = await browser.newPage();
await other.bringToFront();
const h0 = await status();
await sleep(6000);
const h1 = await status();
check(h1[15] - h0[15] > 1000, `keeps rendering while the tab is hidden (${h1[15] - h0[15]} blocks in 6 s)`);
check((await audible(1000)).rms > 0.03, 'still audible when hidden');
await other.close();
await page.bringToFront();

// the display follows the engine
const s0 = await status();
await sleep(4000);
const s1 = await status();
check(s1[15] > s0[15], 'engine keeps rendering (block counter)');
check(s1[10] === 0, 'no NaN samples');

const sA = await status();
await click('New variation');
await sleep(5800);
const sB = await status();
check(sB[5] !== sA[5] || sB[9] !== sA[9], 'new variation changes the seed');
check((await audible()).rms > 0.03, 'audible after new variation');

// styles: choose one, see it, hear it
await click('Techno').catch(() => {});
await page.evaluate(() => [...document.querySelectorAll('.card')].find((b) => b.querySelector('b').textContent === 'Minimal Techno').click());
await sleep(1200);
check((await text('.meta')).includes('changing to Minimal Techno') || (await text('h2')) === 'Minimal Techno', 'choosing a style announces the change at the bar line');
await sleep(7000);
check((await text('h2')) === 'Minimal Techno', 'style change arrives');
check((await audible()).rms > 0.03, 'techno audible');

// medley, layers, beat pad
await click('Medley: off');
check(await page.evaluate(() => window.__app.state.medley), 'medley on');
check(await page.evaluate(() => [...document.querySelectorAll('.cardwrap input')].some((i) => !i.hidden)), 'medley tick boxes shown');
await click('Medley: on');
await click('Beat pad');
await click('Random beat');
await sleep(1500);
check(await page.evaluate(() => window.__app.state.padOn), 'random beat turns the pad on');
check((await audible()).rms > 0.02, 'audible with the beat pad');
await click('Clear');
check(await page.evaluate(() => !window.__app.state.padOn), 'clearing the pad gives the drums back');
await page.evaluate(() => document.querySelector('.pad .cell').click());
check(await page.evaluate(() => window.__app.state.padOn && window.__app.state.pad.kick[0] === 'x'), 'a pad cell sets the step and switches the pad on');
await click('Clear');

// save, saved pieces replay
await click('Save');
check(await page.evaluate(() => window.__app.state.favorites.length === 1), 'favourite saved');
const fav = await page.evaluate(() => window.__app.state.favorites[0]);
await click('Overworld Adventure').catch(() => page.evaluate(() => [...document.querySelectorAll('.card')].find((b) => b.querySelector('b').textContent === 'Overworld Adventure').click()));
await sleep(8000);
await page.evaluate(() => document.querySelector('.favs .link').click());
await sleep(8000);
const sf = await status();
check(sf[5] === fav.seed && sf[2] === fav.keyPc, `saved piece comes back with its seed and key (seed ${sf[5]}, key ${sf[2]})`);
check((await text('.meta')).includes(`seed ${fav.seed}`), 'seed shown');

// layers
await page.evaluate(() => document.querySelector('[data-key=Q]').click());
check(await page.evaluate(() => !document.querySelector('[data-key=Q]').classList.contains('active')), 'layer button toggles');
await page.evaluate(() => document.querySelector('[data-key=Q]').click());

// pause, resume
await click('Pause');
await sleep(300); // after the fade, before the audio thread is stopped to save power
check((await audible(150)).rms < 0.002, 'pause silences everything');
await sleep(1200);
check(await page.evaluate(() => window.__app.audio.ctx.state === 'suspended'), 'the audio thread rests while paused');
await click('Play');
await sleep(2000);
check((await audible(1000)).rms > 0.03, 'resumes after pause');

// reset leaves ambience alone
await page.evaluate(() => {
  const i = document.querySelector('input[aria-label="Rain"]');
  i.value = 0.4;
  i.dispatchEvent(new Event('input'));
  const e = document.querySelector('input[aria-label="Energy"]');
  e.value = 0.9;
  e.dispatchEvent(new Event('input'));
});
await page.evaluate(() => document.querySelector('button.reset').scrollIntoView({ block: 'center' }));
await page.click('button.reset');
const after = await page.evaluate(() => ({ rain: window.__app.state.ambience.rain, energy: window.__app.state.energy, master: window.__app.state.ambienceVolume }));
check(after.rain === 0.4 && after.master === 0.7, 'reset does not touch noise or nature');
check(after.energy < 0.8, 'reset moves music sliders back');

// noise and nature: each one audible on its own, nothing else playing
check((await page.evaluate(() => Object.keys(window.__app.ui.sounds).length)) === 12, '12 noise and nature sliders');
await page.evaluate(() => document.querySelector('[data-key=U]').click()); // music off
const names = await page.evaluate(() => [...document.querySelectorAll('.sounds h4 ~ label.slider input')].map((i) => i.getAttribute('aria-label')));
for (const [k, name] of names.entries()) {
  await page.evaluate((nm) => {
    for (const i of document.querySelectorAll('.sounds label.slider input')) {
      const lab = i.getAttribute('aria-label');
      if (lab === 'All ambience') continue;
      i.value = lab === nm ? 0.8 : 0;
      i.dispatchEvent(new Event('input'));
    }
  }, name);
  await sleep(1800);
  const m = await audible(2500);
  check(m.rms > 0.004 && m.peak < 0.95 && Number.isFinite(m.rms), `${name}: rms ${m.rms.toFixed(3)} peak ${m.peak.toFixed(2)}`);
}
await page.evaluate(() => {
  for (const i of document.querySelectorAll('.sounds label.slider input')) if (i.getAttribute('aria-label') !== 'All ambience') ((i.value = 0), i.dispatchEvent(new Event('input')));
});
await sleep(1500);
check((await audible(800)).rms < 0.002, 'all sliders at zero: silence');
await page.evaluate(() => document.querySelector('[data-key=U]').click()); // music on

// keyboard only
await page.evaluate(() => document.activeElement.blur());
const snap = () => page.evaluate(() => ({ playing: window.__app.isPlaying(), medley: window.__app.state.medley, genre: window.__app.state.genreId, vol: window.__app.state.musicVolume, energy: window.__app.state.energy, amb: window.__app.state.ambienceVolume, help: document.querySelector('dialog').open }));
const press = async (k) => (await page.keyboard.press(k), await sleep(300), snap());
let before = await snap();
check((await press('Space')).playing !== before.playing, 'key: space toggles playback');
await press('Space');
before = await snap();
check((await press('KeyM')).medley !== before.medley, 'key: M toggles medley');
await press('KeyM');
check((await press('KeyK')).genre !== before.genre, 'key: K changes style');
check((await press('ArrowDown')).vol < before.vol, 'key: arrow lowers volume');
check((await press('ArrowRight')).amb > before.amb - 0.0001, 'key: right arrow raises ambience');
check((await press('KeyS')).energy > before.energy - 0.0001, 'key: S raises energy');
check((await press('KeyH')).help, 'key: H opens help');
check(!(await press('Escape')).help, 'key: Esc closes help');
await press('Digit2');
check((await snap()).genre === 'ambient', 'key: 2 picks the second scene');
await press('KeyZ');
check(await page.evaluate(() => window.__app.state.light), 'key: Z switches light mode on');
await sleep(1500);
check((await audible()).rms > 0.02, 'audible in light mode');
await press('KeyZ');

// timer
await sleep(500);
await click('Start');
await page.evaluate(() => window.__app.ui.timer.finishIn(1500));
await sleep(4000);
check(!(await page.evaluate(() => window.__app.isPlaying())), 'timer end pauses the sound');
check((await page.title()).startsWith('Time is up'), 'timer end shows in the title');
await click('Start break');
await page.evaluate(() => window.__app.ui.timer.finishIn(1200));
await sleep(3500);
await click('Start focus');
await sleep(2000);
check(await page.evaluate(() => window.__app.isPlaying()), 'next focus phase brings the sound back');

await page.screenshot({ path: join(root, 'test/out/ui-playing.png'), fullPage: true });
check(problems.length === 0, `no console errors, no foreign requests${problems.length ? ': ' + problems.join(' | ') : ''}`);
await browser.close();
server.close();
done();
