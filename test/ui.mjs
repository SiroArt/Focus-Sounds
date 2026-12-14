// Drives the built UI in headless Chromium: real clicks, real audio graph, hidden tab, no other origins.
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';

const root = new URL('..', import.meta.url).pathname;
const dist = join(root, process.env.DIST ?? 'dist');
const out = join(root, 'test/out');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  try {
    const body = await readFile(join(dist, path === '/' ? 'index.html' : path));
    res.writeHead(200, { 'content-type': types[extname(path) || '.html'] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', args: ['--mute-audio'] });
const page = await browser.newPage();
await page.setViewport({ width: 1200, height: 1000 });
const problems = [];
const check = (ok, what) => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`), ok || problems.push(what));
page.on('console', (m) => ['error', 'warn'].includes(m.type()) && problems.push(`console.${m.type()}: ${m.text().slice(0, 200)}`));
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('request', (r) => {
  if (!/^(data|blob):/.test(r.url()) && !r.url().startsWith(url)) problems.push(`foreign request ${r.url()}`);
});
await page.goto(url);
await page.waitForFunction('window.__app');
check(
  await page.$eval('footer a[href="https://github.com/SiroArt/Focus-Sounds"]', (a) => a.textContent === 'Source code on GitHub'),
  'footer links to the source repository',
);
await mkdir(out, { recursive: true });
await page.screenshot({ path: join(out, 'ui-start.png'), fullPage: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const click = async (text) => {
  const found = await page.evaluate((t) => {
    const b = [...document.querySelectorAll('button, summary')].find((x) => x.textContent.includes(t));
    b?.scrollIntoView({ block: 'center' });
    b?.setAttribute('data-test', 'target');
    return !!b;
  }, text);
  if (!found) throw new Error(`no button "${text}"`);
  await page.click('[data-test=target]');
  await page.evaluate(() => document.querySelector('[data-test=target]')?.removeAttribute('data-test'));
};
// loudness at the speakers, tapped from the music analyser
const level = () =>
  page.evaluate(() => {
    const a = window.__app.player.getAnalyser();
    if (!a) return 0;
    const d = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(d);
    return Math.max(...d.map(Math.abs));
  });
const peakOver = async (ms) => {
  let p = 0;
  for (let t = 0; t < ms; t += 100) {
    p = Math.max(p, await level());
    await sleep(100);
  }
  return p;
};
const cycle = () => page.evaluate(() => window.__app.player.currentCycle());

await click('Block out calls');
await sleep(2500);
check(await page.evaluate(() => window.__app.isPlaying()), 'scene starts playback');
check((await peakOver(3000)) > 0.02, 'music is audible');
check(await page.evaluate(() => window.__app.ambience.active.size === 2), 'two ambience loops running');
check(await page.evaluate(() => { const s = window.__app.player.reverbCacheStats(); return s.entries > 0 && s.workerUsed; }), 'reverb impulse responses use the worker-backed cache');
await page.evaluate(() => {
  window.__longTasks = [];
  try {
    new PerformanceObserver((list) => window.__longTasks.push(...list.getEntries().map((entry) => entry.duration))).observe({ type: 'longtask', buffered: true });
  } catch {}
});
await sleep(10000);
check(await page.evaluate(() => window.__longTasks.every((duration) => duration < 200)), 'steady playback avoids long main-thread tasks');

// background tab: bring another page to the front
const other = await browser.newPage();
await other.bringToFront();
const c0 = await cycle();
await sleep(6000);
const c1 = await cycle();
check(c1 - c0 > 1.5, `keeps scheduling when hidden (${c0.toFixed(2)} -> ${c1.toFixed(2)} cycles)`);
check((await peakOver(2000)) > 0.02, 'still audible when hidden');
await other.close();
await page.bringToFront();

await click('New variation');
await sleep(4500);
check((await peakOver(2000)) > 0.02, 'audible after new variation');
await click('Medley: off');
await click('Random beat').catch(async () => (await click('Beat pad'), await click('Random beat')));
await sleep(4000);
check((await peakOver(2000)) > 0.02, 'audible with beat pad and medley');
await click('Strudel code');
await click('Load current piece');
await click('Run my code');
await sleep(3000);
const msg = await page.$eval('textarea + p', (e) => e.textContent);
check(msg === 'Playing your code.', `code editor: ${msg}`);
check((await peakOver(3000)) > 0.02, 'own code audible');
await click('Back to autopilot');
await click('Save');
check(await page.evaluate(() => window.__app.state.favorites.length === 1), 'favourite saved');
await click('Start timer');
await sleep(1500);
await page.screenshot({ path: join(out, 'ui-playing.png'), fullPage: true });
await click('Pause');
await sleep(1500);
check((await peakOver(1000)) < 0.01, 'pause silences the music');
await click('Play');
await sleep(3000);
check((await peakOver(3000)) > 0.02, 'resumes after pause');

// every genre in the live scheduler
const all = await page.evaluate(() => window.__test.genres().map((g) => g.id));
const ids = all.sort(() => Math.random() - 0.5).slice(0, 6);
for (const id of ids) {
  await page.evaluate((i) => window.__app.conductor.byId[i] && [...document.querySelectorAll('.card')].find((b) => b.textContent === window.__app.conductor.byId[i].name).click(), id);
  await sleep(4500);
  check((await peakOver(2500)) > 0.015, `live: ${id}`);
}

// keyboard only
await page.evaluate(() => document.activeElement.blur());
const snap = () => page.evaluate(() => ({ playing: window.__app.isPlaying(), medley: window.__app.state.medley, genre: window.__app.state.genreId, vol: window.__app.state.musicVolume, energy: window.__app.state.energy, help: document.querySelector('dialog').open }));
const press = async (k) => (await page.keyboard.press(k), await sleep(400), snap());
let before = await snap();
check((await press('Space')).playing !== before.playing, 'key: space toggles playback');
await press('Space');
before = await snap();
check((await press('KeyM')).medley !== before.medley, 'key: M toggles medley');
await press('KeyM');
check((await press('KeyK')).genre !== before.genre, 'key: K changes style');
check((await press('ArrowDown')).vol < before.vol, 'key: arrow lowers volume');
check((await press('KeyS')).energy > before.energy, 'key: S raises energy');
check((await press('KeyH')).help, 'key: H opens help');
check(!(await press('Escape')).help, 'key: Esc closes help');
await press('Digit2');
check((await snap()).genre === 'ambient', 'key: 2 picks the second scene');

// regressions: state transitions
const domClick = (text) => page.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent === t).click(), text);
if (!(await snap()).playing) await domClick('Play');
await page.$eval('textarea', (t) => (t.value = 'silence'));
await domClick('Run my code');
await sleep(2000);
await domClick('Back to autopilot');
await sleep(6000);
check((await peakOver(3000)) > 0.015, 'autopilot replaces own code');
await domClick('Pause');
await page.$eval('input[aria-label="All ambience"]', (i) => ((i.value = 0), i.dispatchEvent(new Event('input'))));
await domClick('Play');
await sleep(800);
check(await page.evaluate(() => window.__app.ambience.master.gain.value < 0.01), 'ambience volume changed while paused is kept');
await sleep(4000);
const picked = await page.evaluate(() => {
  const { conductor, state } = window.__app;
  const name = conductor.byId[state.genreId === 'lofi' ? 'ambient' : 'lofi'].name;
  [...document.querySelectorAll('.card')].find((c) => c.textContent === name).click();
  const buttons = () => [...document.querySelectorAll('button')];
  buttons().find((b) => b.textContent === 'Pause').click();
  return name;
});
await domClick('Play');
await sleep(800);
check((await page.$eval('h2', (e) => e.textContent)) === picked, 'choice survives a quick pause');
const bpm = Number((await page.$eval('p.sub', (e) => e.textContent)).match(/(\d+) bpm/)[1]);
await page.$eval('input[aria-label="Tempo"]', (i) => ((i.value = 1.25), i.dispatchEvent(new Event('input'))));
await domClick('Load current piece');
const cps = Number((await page.$eval('textarea', (t) => t.value)).match(/setcps\(([\d.]+)\)/)[1]);
check(Math.abs(cps * 240 - bpm * 1.25) < 2 || Math.abs(cps * 180 - bpm * 1.25) < 2, `loaded code keeps the tempo setting (${cps} cps, ${bpm} bpm)`);

// "All ambience" at 0 must stop the loops, not just silence them
const stopped = await page.evaluate(async () => {
  const { ambience } = window.__app;
  ambience.start(); // independent of whatever the earlier steps left playing
  ambience.setMaster(0.7); // earlier steps may have left it at 0
  const was = ambience.masterLevel;
  ambience.setLevel('rain', 0.5);
  await new Promise((r) => setTimeout(r, 1500));
  const running = ambience.active.size;
  ambience.setMaster(0);
  const atZero = ambience.active.size;
  ambience.setMaster(was);
  await new Promise((r) => setTimeout(r, 500));
  return { running, atZero, back: ambience.active.size };
});
check(stopped.running > 0 && stopped.atZero === 0 && stopped.back === stopped.running, `ambience loops stop at 0: ${JSON.stringify(stopped)}`);

// beat pad: its drums replace the style's, and clearing it brings the style's back
const padState = () => page.evaluate(() => ({ on: window.__app.state.padOn, override: !!window.__app.conductor.drumOverride }));
const pressButton = (text) => page.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent === t).click(), text);
await pressButton('Random beat');
const used = await padState();
await pressButton('Clear');
const cleared = await padState();
check(used.on && used.override && !cleared.on && !cleared.override, 'clearing the beat pad gives the drums back');
await page.evaluate(() => document.querySelector('.cell').click());
await page.evaluate(() => (document.querySelector('.cell').click(), document.querySelector('.cell').click()));
const emptied = await padState();
check(!emptied.on && !emptied.override, 'switching every step off does not silence the drums');

// timer: pause holds the time, reset returns to the set minutes
const clockText = () => page.$eval('.clock', (e) => e.textContent);
const pressKey = async (k) => (await page.evaluate(() => document.activeElement.blur()), await page.keyboard.press(k));
await pressKey('KeyL');
await pressKey('KeyG');
await sleep(2200);
await pressKey('KeyG');
const held = await clockText();
await sleep(1500);
check(held !== '25:00' && (await clockText()) === held, `timer pauses (${held})`);
await pressKey('KeyG');
await sleep(1600);
check((await clockText()) < held, 'timer resumes');
await pressKey('KeyL');
check((await clockText()) === '25:00', 'timer reset');

// timer end: sound stops, title changes, break is offered, focus brings the sound back
if (!(await page.evaluate(() => window.__app.isPlaying()))) await pressKey('Space');
await sleep(800);
await pressKey('KeyG');
await page.evaluate(() => document.querySelector('.clock').closest('section').finishIn(1200));
await sleep(3000);
const ended = await page.evaluate(() => ({
  playing: window.__app.isPlaying(),
  loops: window.__app.ambience.active.size,
  title: document.title,
  clock: document.querySelector('.clock').textContent,
  button: document.querySelector('[data-key=G]').textContent,
}));
check(!ended.playing && ended.loops === 0 && ended.title.startsWith('Time is up') && ended.clock === '00:00' && ended.button === 'Start break', `timer end silences and tells: ${JSON.stringify(ended)}`);
await pressKey('KeyG'); // break: stays quiet
await sleep(800);
check(!(await page.evaluate(() => window.__app.isPlaying())) && (await page.title()) === 'Focus Sounds', 'break runs quietly');
await page.evaluate(() => document.querySelector('.clock').closest('section').finishIn(500));
await sleep(2000);
await pressKey('KeyG'); // focus again
await sleep(1500);
check(await page.evaluate(() => window.__app.isPlaying()), 'next focus brings the sound back');
await pressKey('KeyL');

// Drums (Q) goes off while the beat pad plays and comes back as it was
for (const wasOn of [true, false]) {
  const r = await page.evaluate(async (on) => {
    const { conductor, state } = window.__app;
    const button = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent === t);
    conductor.muted.delete('drums');
    if (!on) conductor.muted.add('drums');
    button('Random beat').click();
    const during = button('drums').classList.contains('active');
    const padHeard = !conductor.arrangement(conductor.sections[0], 3).muted.has('drums');
    button('Clear').click();
    return { during, padHeard, after: !conductor.muted.has('drums'), pad: state.padOn };
  }, wasOn);
  check(!r.during && r.padHeard && r.after === wasOn && !r.pad, `beat pad and Drums button (Q ${wasOn ? 'on' : 'off'} before)`);
}
await page.evaluate(() => window.__app.conductor.muted.delete('drums'));

// softness takes energy out of the high end
const highs = async (value) => {
  await page.evaluate((v) => {
    const input = document.querySelector('input[aria-label="Softness"]');
    input.value = v;
    input.dispatchEvent(new Event('input'));
  }, value);
  await sleep(1500);
  return page.evaluate(async () => {
    const a = window.__app.player.getAnalyser();
    const d = new Float32Array(a.frequencyBinCount);
    const from = Math.round((4000 / a.context.sampleRate) * a.fftSize);
    let sum = 0;
    let n = 0;
    for (let i = 0; i < 60; i++) {
      a.getFloatFrequencyData(d);
      for (let k = from; k < d.length / 2; k++, n++) sum += 10 ** (Math.max(-140, d[k]) / 10);
      await new Promise((r) => setTimeout(r, 100));
    }
    return 10 * Math.log10(sum / n);
  });
};
await page.evaluate(() => [...document.querySelectorAll('.card')].find((b) => b.textContent === 'Retrowave').click());
if (!(await page.evaluate(() => window.__app.isPlaying()))) await click('Play');
await sleep(9000);
const bright = await highs(0);
const soft = await highs(1);
check(bright - soft > 6, `softness lowers highs by ${(bright - soft).toFixed(1)} dB`);

// reset button
await page.evaluate(() => {
  const input = document.querySelector('input[aria-label="All ambience"]');
  input.value = 0.2;
  input.dispatchEvent(new Event('input'));
});
const noiseBefore = await page.evaluate(() => JSON.stringify([window.__app.state.ambienceVolume, window.__app.state.ambience]));
await page.evaluate(() => {
  const input = document.querySelector('input[aria-label="Tempo"]');
  input.value = 1.25;
  input.dispatchEvent(new Event('input'));
});
await click('Reset');
check(await page.evaluate(() => window.__app.state.tempo === 1 && window.__app.state.musicVolume === 0.65), 'reset puts sliders back');
check(noiseBefore === (await page.evaluate(() => JSON.stringify([window.__app.state.ambienceVolume, window.__app.state.ambience]))), 'reset leaves noise and nature alone');

// worst case for masking: every ambience slider at the top, music on
const loud = await page.evaluate(async () => {
  const { ambience, player } = window.__app;
  const tap = new AnalyserNode(player.audioContext(), { fftSize: 32768 });
  player.outputBus().connect(tap);
  const saved = { ...ambience.levels };
  const master = ambience.masterLevel;
  ambience.setMaster(1);
  for (const id of ['speech', 'pink', 'brown', 'white', 'fan', 'ocean', 'rain', 'stream', 'wind', 'birds', 'fire', 'crickets']) ambience.setLevel(id, 1);
  await new Promise((r) => setTimeout(r, 5000));
  const d = new Float32Array(tap.fftSize);
  let peak = 0;
  let clipped = 0;
  let total = 0;
  for (let i = 0; i < 12; i++) {
    tap.getFloatTimeDomainData(d);
    for (const v of d) {
      peak = Math.max(peak, Math.abs(v));
      if (Math.abs(v) > 1) clipped++;
      total++;
    }
    await new Promise((r) => setTimeout(r, 700));
  }
  for (const id of Object.keys(ambience.levels)) ambience.setLevel(id, saved[id] ?? 0);
  ambience.setMaster(master);
  return { peak, share: clipped / total };
});
check(loud.share < 0.0005, `everything at maximum: peak ${loud.peak.toFixed(2)}, clipped samples ${(loud.share * 100).toFixed(3)}%`);

await page.setViewport({ width: 390, height: 800 });
await sleep(300);
check(await page.evaluate(() => document.documentElement.scrollWidth <= 391), 'no sideways scroll on a phone');
await page.screenshot({ path: join(out, 'ui-phone.png') });
await page.reload();
await page.waitForFunction('window.__app');
check(await page.evaluate(() => window.__app.state.favorites.length === 1), 'settings survive reload');

console.log(problems.length ? `FAIL\n${[...new Set(problems)].slice(0, 25).join('\n')}` : 'PASS');
await browser.close();
server.close();
process.exit(problems.length ? 1 : 0);
