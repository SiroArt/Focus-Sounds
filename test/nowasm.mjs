// Where WebAssembly or the JIT is switched off by policy (some managed Edge setups), the page must say so instead of sitting blank.
import puppeteer from 'puppeteer-core';
import { serve, checker, sleep } from './lib.mjs';

const { check, done } = checker();
const { server, url } = await serve('dist');
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--js-flags=--jitless --no-expose-wasm'] });
const page = await browser.newPage();
await page.goto(url);
await sleep(2500);
const shown = await page.evaluate(() => ({ fatal: document.querySelector('.fatal')?.textContent ?? '', body: document.body.innerText.length }));
check(shown.fatal.includes('cannot start here'), `a blocked engine shows a message: "${shown.fatal.slice(0, 90)}..."`);
await browser.close();
server.close();
done();
