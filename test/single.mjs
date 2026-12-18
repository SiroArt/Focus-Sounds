// The double-click build: opened from file://, with no server, it must start and make sound.
import { launch, checker, sleep, measure, root } from './lib.mjs';
import { statSync } from 'node:fs';

const { check, done } = checker();
const file = `file://${root}dist-single/index.html`;
check(statSync(`${root}dist-single/index.html`).size > 150000, 'dist-single/index.html carries the engine');
const browser = await launch();
const page = await browser.newPage();
const problems = [];
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(`console.${m.type()}: ${m.text().slice(0, 200)}`));
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('request', (r) => !/^(data|blob|file):/.test(r.url()) && problems.push(`foreign request ${r.url()}`));
await page.goto(file);
await page.waitForFunction('window.__app', { timeout: 15000 });
check(await page.evaluate(() => document.querySelectorAll('.card').length === 33), '33 styles listed from file://');
await page.click('button.play');
await sleep(2500);
const cap = await page.evaluate(async () => {
  const c = await window.__app.audio.capture(48000);
  return { l: Array.from(c.l), r: Array.from(c.r), state: window.__app.audio.ctx.state };
});
const m = measure(cap.l, cap.r);
check(cap.state === 'running' && m.rms > 0.03 && m.peak < 0.95, `plays from file:// (rms ${m.rms.toFixed(3)}, peak ${m.peak.toFixed(2)})`);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.firstChild?.textContent === 'Rain')?.click());
check(problems.length === 0, `no errors${problems.length ? ': ' + problems.join(' | ') : ''}`);
await browser.close();
done();
