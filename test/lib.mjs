import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';

export const root = new URL('..', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };

export async function serve(dir = 'dist') {
  const base = join(root, dir);
  const server = http.createServer(async (req, res) => {
    const path = decodeURIComponent(req.url.split('?')[0]);
    try {
      const body = await readFile(join(base, path === '/' ? 'index.html' : path));
      res.writeHead(200, { 'content-type': types[extname(path) || '.html'] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

export const launch = () =>
  puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/chromium', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', '--no-sandbox'] });

export function checker() {
  let failed = 0;
  const check = (ok, what) => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`), ok || failed++);
  return { check, done: () => (console.log(failed ? `FAIL (${failed})` : 'PASS'), process.exit(failed ? 1 : 0)) };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** peak, rms and longest silent stretch (seconds) of a captured stereo block */
export const measure = (l, r, sr = 48000) => {
  let peak = 0, sum = 0, run = 0, longest = 0;
  for (let i = 0; i < l.length; i++) {
    const a = Math.abs(l[i]), b = Math.abs(r[i]);
    peak = Math.max(peak, a, b);
    sum += l[i] * l[i] + r[i] * r[i];
    if (Math.max(a, b) < 1e-4) longest = Math.max(longest, ++run);
    else run = 0;
  }
  return { peak, rms: Math.sqrt(sum / (2 * l.length)), silence: longest / sr };
};
