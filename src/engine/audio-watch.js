// Debug-only audio heartbeat. It distinguishes a Web Audio driver stall from a JavaScript stall:
// ctxMs frozen while wallMs advances points at the browser audio output; late ticks point at JS/GC.
const logs = [];
const log = (event) => {
  const entry = { at: Math.round(performance.now()), ...event };
  logs.push(entry);
  if (logs.length > 500) logs.shift();
  console.info('[audio]', JSON.stringify(entry));
};

/** Let other code put a line into the same log (who started or stopped playback, dropped notes). */
export const noteAudioEvent = (event) => log(event);

export function startAudioWatch(getContext, getStats, timers = { setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (id) => clearInterval(id) }) {
  const ctx = getContext();
  if (!ctx) return () => {};
  let lastWall = performance.now();
  let lastCtxTime = ctx.currentTime;
  const onState = () => log({ ev: 'state', state: ctx.state, baseLatency: ctx.baseLatency, outputLatency: ctx.outputLatency });
  ctx.addEventListener('statechange', onState);
  let observer;
  if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
    observer = new PerformanceObserver((list) => list.getEntries().forEach((entry) => log({ ev: 'longtask', ms: Math.round(entry.duration) })));
    observer.observe({ type: 'longtask', buffered: true });
  }
  const handle = timers.setInterval(() => {
    const active = getContext();
    if (!active) return;
    const wall = performance.now();
    log({
      ev: 'tick',
      wallMs: Math.round(wall - lastWall),
      ctxMs: Math.round((active.currentTime - lastCtxTime) * 1000),
      state: active.state,
      baseLatencyMs: (active.baseLatency || 0) * 1000,
      outputLatencyMs: (active.outputLatency || 0) * 1000,
      ...getStats(),
    });
    lastWall = wall;
    lastCtxTime = active.currentTime;
  }, 250);
  log({ ev: 'watch-start', state: ctx.state, baseLatencyMs: (ctx.baseLatency || 0) * 1000, outputLatencyMs: (ctx.outputLatency || 0) * 1000 });
  return () => {
    timers.clearInterval(handle);
    ctx.removeEventListener('statechange', onState);
    observer?.disconnect();
  };
}

export const audioWatchLog = () => logs;
