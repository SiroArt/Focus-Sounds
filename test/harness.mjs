// Headless test of the BUILT site. Usage: node test/harness.mjs [--wav] [genreId...]
import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const root = new URL('..', import.meta.url).pathname;
const dist = join(root, process.env.DIST ?? 'dist');
const out = join(root, 'test/out');
const args = process.argv.slice(2);
const wantWav = args.includes('--wav');
const only = args.filter((a) => !a.startsWith('--'));

async function serve() {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
  const server = http.createServer(async (req, res) => {
    const path = decodeURIComponent(req.url.split('?')[0]);
    try {
      const body = await readFile(join(dist, path === '/' ? 'index.html' : path));
      res.writeHead(200, { 'content-type': types[extname(path) || '.html'] ?? 'application/octet-stream' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

const { server, url } = await serve();
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const page = await browser.newPage();
const problems = [];
const foreign = [];
page.on('console', (m) => ['error'].includes(m.type()) && problems.push(`console: ${m.text()}`));
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('request', (r) => {
  const u = r.url();
  if (!u.startsWith(url) && !u.startsWith('data:') && !u.startsWith('blob:')) foreign.push(u);
});
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction('window.__test');
await mkdir(out, { recursive: true });

const genres = (await page.evaluate(() => window.__test.genres())).filter((g) => !only.length || only.includes(g.id));
console.log('genre          peak   rms    events  label');
for (const g of genres) {
  for (let seed = 1; seed <= 25; seed++) {
    for (const energy of [0, 0.5, 1]) {
      const r = await page.evaluate((id, s, e) => window.__test.check(id, s, { energy: e }), g.id, seed, energy);
      if (r.problems.length) problems.push(`${g.id} seed ${seed} e${energy}: ${r.problems.join(' | ')}`);
    }
  }
  for (const seed of [1, 2, 3]) {
    const wav = wantWav && seed === 1;
    const r = await page.evaluate((id, s, w) => window.__test.render(id, s, { wav: w }), g.id, seed, wav);
    console.log(`${g.id.padEnd(14)} ${r.peak.toFixed(3)}  ${r.rms.toFixed(4)} ${String(r.events).padStart(6)}  ${r.label}`);
    if (r.errors.length) problems.push(`${g.id} render: ${r.errors.join(' | ')}`);
    if (r.rms < 0.075 || r.rms > 0.115) problems.push(`${g.id} seed ${seed}: rms ${r.rms.toFixed(4)} outside 0.075-0.115 (adjust levels or trim)`);
    if (r.peak > 0.95) problems.push(`${g.id} seed ${seed}: peak ${r.peak.toFixed(2)}`);
    if (wav) {
      const file = join(out, `${g.id}.wav`);
      await writeFile(file, Buffer.from(r.wav, 'base64'));
      await mkdir(join(root, 'listening'), { recursive: true });
      await writeFile(join(root, 'listening', `${g.id}.wav`), Buffer.from(r.wav, 'base64'));
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-lavfi', 'showspectrumpic=s=900x400:fscale=log', join(out, `${g.id}.png`)]);
    }
  }
}
const c = await page.evaluate(() => window.__test.conductor(7, 200));
console.log(`conductor: ${c.sections.length} sections, ${c.empty} empty bars, ${c.gaps} gaps`);
if (c.empty || c.gaps) problems.push('conductor: empty bars or gaps');

const tr = await page.evaluate(() => window.__test.transitions(50));
console.log(`medley: ${tr.changes} style changes, ${tr.bridged} bridged, ${tr.bad.length} tempo clashes`);
if (tr.bad.length) problems.push(`tempo clash: ${tr.bad.join(' ; ')}`);
const listening = join(root, 'listening');
if (wantWav) await mkdir(listening, { recursive: true });
for (const seed of [3, 8, 21]) {
  const t = await page.evaluate((s) => window.__test.transition(s), seed);
  console.log(`join rms ${t.before.toFixed(3)} -> ${t.join.toFixed(3)} -> ${t.after.toFixed(3)}  ${t.label}`);
  if (t.errors.length) problems.push(`transition render: ${t.errors.join(' | ')}`);
  if (wantWav) await writeFile(join(listening, `medley-change-${seed}.wav`), Buffer.from(t.wav, 'base64'));
}
console.log(`\nforeign requests: ${foreign.length} ${foreign.slice(0, 5).join(' ')}`);
if (foreign.length) problems.push('page contacted other origins');
console.log(problems.length ? `FAIL\n${[...new Set(problems)].slice(0, 30).join('\n')}` : 'PASS');
await browser.close();
server.close();
process.exit(problems.length ? 1 : 0);
