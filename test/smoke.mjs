import { serve, launch, sleep, measure } from './lib.mjs';
const { server, url } = await serve(process.env.DIST ?? 'dist');
const browser = await launch();
const page = await browser.newPage();
page.on('console', (m) => console.log('console:', m.type(), m.text()));
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.goto(url);
await page.waitForSelector('button.play');
await page.click('button.play');
await sleep(2500);
const info = await page.evaluate(async () => {
  const a = window.__app.audio;
  const cap = await a.capture(48000);
  return { status: Array.from(a.status), state: a.ctx.state, sr: a.ctx.sampleRate, l: Array.from(cap.l.slice(0, 48000)), r: Array.from(cap.r.slice(0, 48000)) };
});
console.log(info.state, info.sr, info.status.join(','), measure(info.l, info.r));
await browser.close();
server.close();
