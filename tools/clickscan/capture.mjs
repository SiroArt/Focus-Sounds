// Seeded capture of the real app, plus an offline render of the very same pattern through the same output chain.
// usage: node tools/clickscan/capture.mjs <seed> <seconds> <outDir> [cpuThrottle=1]
// writes: live.wav (4 ch float32: pre-limiter L/R, post-limiter L/R), offline.wav (same layout),
//         starts-live.json, starts-offline.json (every audio source start: [ctx time, kind]), meta.json, console.txt
// needs a build with VITE_TEST_HOOKS=true.
import http from 'node:http';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';

const [seedArg, secondsArg, outDir, throttle = '1'] = process.argv.slice(2);
const seed = Number(seedArg);
const seconds = Number(secondsArg);
fs.mkdirSync(outDir, { recursive: true });
const dist = process.env.DIST ?? new URL('../../dist', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  const p = req.url.split('?')[0];
  try {
    res.writeHead(200, { 'content-type': types[extname(p) || '.html'] }).end(await readFile(join(dist, p === '/' ? 'index.html' : p)));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function wavHeader(channels, rate, frames) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + frames * channels * 4, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(3, 20); h.writeUInt16LE(channels, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * channels * 4, 28); h.writeUInt16LE(channels * 4, 32); h.writeUInt16LE(32, 34);
  h.write('data', 36); h.writeUInt32LE(frames * channels * 4, 40);
  return h;
}

// AUDIO_SINK=<pulse null sink>: really play (headless=new, no mute) into that sink and record it with pw-record, so the
// speaker side can be compared with the in-graph tap. Create it with: pactl load-module module-null-sink sink_name=fs_test
const sinkName = process.env.AUDIO_SINK;
const browser = await puppeteer.launch({
  executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium',
  ...(sinkName && { headless: 'new', env: { ...process.env, PULSE_SINK: sinkName } }),
  args: ['--autoplay-policy=no-user-gesture-required', ...(sinkName ? [] : ['--mute-audio'])],
});
let recorder;
const consoleLines = [];
try {
  const page = await browser.newPage();
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) || /skip|too late|past|fail|stall/i.test(m.text()) ? consoleLines.push(`[${m.type()}] ${m.text().slice(0, 200)}`) : 0);
  page.on('pageerror', (e) => consoleLines.push(`[pageerror] ${e.message}`));
  if (process.env.PATCH) await page.evaluateOnNewDocument(process.env.PATCH);
  await page.evaluateOnNewDocument((seedValue, stateOverride) => {
    let a = seedValue >>> 0;
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    localStorage.setItem('focus-sounds.v1', JSON.stringify({ genreId: 'lofi', medley: true, musicOn: true, ambience: {}, ...JSON.parse(stateOverride) }));
    window.__starts = [];
    if (JSON.parse(stateOverride).__watchSwaps !== false) {
      window.__swaps = [];
      const d = Object.getOwnPropertyDescriptor(ConvolverNode.prototype, 'buffer');
      Object.defineProperty(ConvolverNode.prototype, 'buffer', { ...d, set(v) { window.__swaps.push([Math.round(this.context.currentTime * 1000) / 1000, v?.length ?? null]); return d.set.call(this, v); } });
    }
    const start = AudioScheduledSourceNode.prototype.start;
    AudioScheduledSourceNode.prototype.start = function (when, ...rest) {
      const t = when || this.context.currentTime;
      window.__starts.push([Math.round(t * 1e5) / 1e5, this.constructor.name]);
      return start.call(this, when, ...rest);
    };
  }, seed, process.env.STATE ?? '{}');
  const sink = { live: fs.createWriteStream(join(outDir, 'live.raw')), offline: fs.createWriteStream(join(outDir, 'offline.raw')) };
  await page.exposeFunction('__sink', (which, b64) => sink[which].write(Buffer.from(b64, 'base64')));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction('window.__app && window.__test');
  if (process.env.REPEATS) await page.evaluate((n) => { window.__app.conductor.settings.repeats = n; }, Number(process.env.REPEATS)); // short sections: joins come sooner
  const cdp = await page.createCDPSession();
  if (Number(throttle) !== 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(throttle) });
  await page.evaluate(() => document.body.click());
  if (sinkName) {
    const { spawn } = await import('node:child_process');
    recorder = spawn('pw-record', ['--target', sinkName, '--rate', '48000', '--channels', '2', '--format', 'f32', join(outDir, 'sink.wav')], { stdio: 'ignore' });
    await sleep(500);
  }
  await page.keyboard.press('Space');
  await page.waitForFunction('window.__app.isPlaying()', { timeout: 60000 });
  await sleep(300);
  const meta = await page.evaluate(async () => {
    const player = window.__app.player;
    const ctx = player.audioContextIfReady();
    const src = `class Tap extends AudioWorkletProcessor {
      constructor() { super(); this.n = sampleRate; this.b = [0, 1, 2, 3].map(() => new Float32Array(this.n)); this.i = 0; this.start = currentFrame; }
      process(inputs) {
        const pre = inputs[0], post = inputs[1];
        for (let k = 0; k < 128; k++) {
          this.b[0][this.i] = pre[0]?.[k] ?? 0; this.b[1][this.i] = (pre[1] ?? pre[0])?.[k] ?? 0;
          this.b[2][this.i] = post[0]?.[k] ?? 0; this.b[3][this.i] = (post[1] ?? post[0])?.[k] ?? 0; this.i++;
        }
        if (this.i >= this.n) { this.flush(); }
        return true;
      }
      flush() {
        const out = new Float32Array(this.i * 4);
        for (let k = 0; k < this.i; k++) for (let c = 0; c < 4; c++) out[k * 4 + c] = this.b[c][k];
        this.port.postMessage({ start: this.start, frames: this.i, buf: out.buffer }, [out.buffer]);
        this.start += this.i; this.i = 0;
      }
    }
    registerProcessor('fs-tap4', Tap);`;
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    const node = new AudioWorkletNode(ctx, 'fs-tap4', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
    window.__tapStart = null;
    node.port.onmessage = ({ data }) => {
      if (window.__tapStart === null) window.__tapStart = data.start;
      const bytes = new Uint8Array(data.buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      window.__pending = (window.__pending ?? Promise.resolve()).then(() => window.__sink('live', btoa(bin)));
    };
    const mute = new GainNode(ctx, { gain: 0 });
    node.connect(mute).connect(ctx.destination);
    const { pre, post } = player.tapPoints();
    pre.connect(node, 0, 0);
    post.connect(node, 0, 1);
    window.__tap = node;
    return { sampleRate: ctx.sampleRate, ctxTime: ctx.currentTime, baseLatency: ctx.baseLatency };
  });
  // WATCH=1: once a second log the browser's own playout counters (fallback frames = the audio thread missed a deadline)
  // and when a convolver's impulse response is swapped
  if (process.env.WATCH) await page.evaluate(() => {
    const ctx = window.__app.player.audioContextIfReady();
    window.__watch = { hasStats: Boolean(ctx.playbackStats), swaps: [], stats: [] };
    const d = Object.getOwnPropertyDescriptor(ConvolverNode.prototype, 'buffer');
    Object.defineProperty(ConvolverNode.prototype, 'buffer', { ...d, set(v) { window.__watch.swaps.push([Math.round(ctx.currentTime * 100) / 100, v?.length ?? null]); return d.set.call(this, v); } });
    setInterval(() => {
      const s = ctx.playbackStats?.toJSON?.();
      window.__watch.stats.push({ t: Math.round(ctx.currentTime * 10) / 10, s, cap: ctx.renderCapacity ? 1 : 0 });
    }, 1000);
  });
  await sleep(seconds * 1000);
  if (process.env.WATCH) fs.writeFileSync(join(outDir, 'watch.json'), JSON.stringify(await page.evaluate(() => window.__watch), null, 1));
  const end = await page.evaluate(async () => {
    const stats = window.__app.player.schedulerStats();
    window.__tap.disconnect();
    await window.__pending;
    return { stats, starts: window.__starts, tapStart: window.__tapStart, swaps: window.__swaps };
  });
  // the last partial second stays in the worklet: acceptable, we only compare whole seconds
  await new Promise((r) => sink.live.end(r));
  fs.writeFileSync(join(outDir, 'starts-live.json'), JSON.stringify(end.starts));
  fs.writeFileSync(join(outDir, 'swaps.json'), JSON.stringify(end.swaps ?? []));
  await page.keyboard.press('Space');
  await sleep(500);
  recorder?.kill('SIGINT');
  let cycles = 0;
  let off = { sampleRate: 48000, errors: [] };
  if (!process.env.SKIP_OFFLINE) {
    cycles = Math.max(8, Math.floor(end.stats.currentCycle) - 1);
    await page.evaluate(() => { window.__starts = []; });
    off = await page.evaluate(async (n, rate) => {
      const r = await window.__test.renderLive(n, rate);
      for (const c of r.chunks) await window.__sink('offline', c);
      return { sampleRate: r.sampleRate, channels: r.channels, length: r.length, errors: r.errors };
    }, cycles, meta.sampleRate);
    const offStarts = await page.evaluate(() => window.__starts);
    fs.writeFileSync(join(outDir, 'starts-offline.json'), JSON.stringify(offStarts));
  }
  await new Promise((r) => sink.offline.end(r));
  const toWav = (name, rate) => {
    const raw = fs.readFileSync(join(outDir, `${name}.raw`));
    const frames = raw.length / 16;
    fs.writeFileSync(join(outDir, `${name}.wav`), Buffer.concat([wavHeader(4, rate, frames), raw]));
    fs.unlinkSync(join(outDir, `${name}.raw`));
    return frames;
  };
  const liveFrames = toWav('live', meta.sampleRate);
  const offFrames = process.env.SKIP_OFFLINE ? 0 : toWav('offline', off.sampleRate);
  if (process.env.SKIP_OFFLINE) fs.rmSync(join(outDir, 'offline.raw'), { force: true });
  fs.writeFileSync(join(outDir, 'meta.json'), JSON.stringify({ seed, seconds, throttle, cycles, tapStart: end.tapStart, liveFrames, offFrames, sampleRate: meta.sampleRate, scheduler: end.stats, offlineErrors: off.errors }, null, 1));
  fs.writeFileSync(join(outDir, 'console.txt'), consoleLines.join('\n'));
  console.log(`seed ${seed}: live ${liveFrames} frames, offline ${offFrames} frames, ${cycles} cycles, ${consoleLines.length} console lines`);
} finally {
  await browser.close();
  server.close();
}
