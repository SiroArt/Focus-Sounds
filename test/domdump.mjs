// Refactor guard (not part of `npm test`): dumps the page's DOM after a fixed set of actions, with the random bits pinned.
// node test/domdump.mjs > out.html   (after `npm run build`); the dump before and after a refactor must be identical.
import { serve, launch, sleep } from './lib.mjs';

const { server, url } = await serve(process.env.DIST ?? 'dist');
const browser = await launch();
const out = [];
for (const [width, height] of [[1366, 650], [700, 900]]) {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  await page.evaluateOnNewDocument(() => {
    let s = 12345;
    Math.random = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  });
  await page.goto(url);
  await page.waitForFunction('window.__app');
  const dump = async (label) => {
    const html = await page.evaluate(() => document.getElementById('app').outerHTML.replace(/(title="Focus Sounds [^"]*")/g, 'title="VERSION"'));
    out.push(`<!-- ${width}x${height} ${label} -->\n${html.replace(/></g, '>\n<')}`);
  };
  const click = (sel) => page.evaluate((s) => document.querySelector(s).click(), sel);
  const key = async (k) => (await page.keyboard.press(k), sleep(60));
  await dump('start');
  for (const id of await page.$$eval('[role=tablist] [role=tab]', (t) => t.map((x) => x.id))) {
    await click(`#${id}`);
    await dump(`tab ${id}`);
  }
  await page.type('input[type=search]', 'jazz');
  await sleep(100);
  await dump('search jazz');
  await page.evaluate(() => { const s = document.querySelector('input[type=search]'); s.value = ''; s.dispatchEvent(new Event('input')); });
  await click('.cardwrap input');
  await dump('first medley tick');
  for (const k of ['m', 'q', 'r', 'b', 'p', 'ArrowDown', 'a', 'x', 'i', '0']) {
    await key(k);
    await dump(`key ${k}`);
  }
  await click('.card');
  await dump('pick first card');
  await page.close();
}
console.log(out.join('\n'));
await browser.close();
server.close();
