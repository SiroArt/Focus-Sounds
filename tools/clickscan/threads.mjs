// CPU use per Chromium thread while a style plays live (share of one core), to see what the audio thread costs.
// usage: DIST=<normal or hooks build> node tools/clickscan/threads.mjs <genreId> [seconds=15] [seed=11]
import http from 'node:http';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';
const [genre, secArg = '15', seed = '11'] = process.argv.slice(2);
const dist = process.env.DIST;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => { const p = req.url.split('?')[0]; try { res.writeHead(200, { 'content-type': types[extname(p) || '.html'] }).end(await readFile(join(dist, p === '/' ? 'index.html' : p))); } catch { res.writeHead(404).end(); } });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const page = await browser.newPage();
await page.evaluateOnNewDocument((sv, g) => {
  let a = sv >>> 0;
  Math.random = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  localStorage.setItem('focus-sounds.v1', JSON.stringify({ genreId: g, medley: false, musicOn: true, ambience: {} }));
}, Number(seed), genre);
if (process.env.PATCH) await page.evaluateOnNewDocument(process.env.PATCH); // experiment: JS run before the app
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction('window.__app');
if (process.env.SOLO) await page.evaluate((so) => { window.__app.conductor.muted = new Set(['drums', 'bass', 'chords', 'melody', 'extra'].filter((l) => l !== so)); }, process.env.SOLO);
await page.evaluate(() => document.body.click());
await page.keyboard.press('Space');
await page.waitForFunction('window.__app.isPlaying()', { timeout: 60000 });
await new Promise((r) => setTimeout(r, 6000)); // let the first bars settle
const root = browser.process().pid;
const ppidOf = (pid) => { try { return Number(fs.readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^.*\) \S /s, '').split(' ')[0]); } catch { return 0; } };
const snap = () => {
  const out = new Map();
  for (const pid of fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d))) {
    let p = Number(pid); let ok = false;
    for (let i = 0; i < 6 && p > 1; i++) { if (p === root) { ok = true; break; } p = ppidOf(p); }
    if (!ok) continue;
    let cmd = ''; try { cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8'); } catch { continue; }
    for (const tid of fs.readdirSync(`/proc/${pid}/task`)) {
      try {
        const st = fs.readFileSync(`/proc/${pid}/task/${tid}/stat`, 'utf8');
        const m = st.match(/^\d+ \((.*)\) \S (.*)$/s); const f = m[2].split(' ');
        out.set(`${pid}/${tid}`, { name: m[1], type: (cmd.match(/--type=([\w-]+)/) ?? [, 'browser'])[1], ticks: Number(f[10]) + Number(f[11]) });
      } catch {}
    }
  }
  return out;
};
const a = snap(); const t0 = Date.now();
await new Promise((r) => setTimeout(r, Number(secArg) * 1000));
const b = snap(); const dt = (Date.now() - t0) / 1000;
const hz = 100;
const rows = [...b].map(([k, v]) => ({ k, ...v, share: ((v.ticks - (a.get(k)?.ticks ?? v.ticks)) / hz) / dt })).filter((r) => r.share > 0.01).sort((x, y) => y.share - x.share);
console.log(`${genre}:`); for (const r of rows.slice(0, 8)) console.log(`  ${(r.share * 100).toFixed(0).padStart(3)}%  ${r.type}  ${r.name}`);
await browser.close(); server.close();
