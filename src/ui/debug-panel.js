// On-device diagnostic panel. It changes runtime settings, measures audio-driver cadence, and
// exports the resulting evidence without requiring a desktop browser tool.
import { h } from './dom.js';
import { applyAudioProfile, debugSettings, resetDebugSettings, saveDebugSettings } from '../engine/debug-settings.js';
import { startProbeCapture } from '../engine/audio-probe.js';

export function installDebugPanel({ player, ambience, conductor, isPlaying, setPlaying, getAudioLogs, getShownSection }) {
  const controls = [];
  const addControl = (label, input) => {
    controls.push(h('label.debug', {}, label, input));
    return input;
  };
  // Strudel reports notes it could not schedule only on the console; count them so a phone run can show them
  const drops = { queries: 0, late: 0 };
  for (const method of ['log', 'warn']) {
    const original = console[method].bind(console);
    console[method] = (...args) => {
      const text = String(args[0]);
      if (/skip query: too late/.test(text)) drops.queries++;
      else if (/cannot schedule sounds in the past/.test(text)) drops.late++;
      original(...args);
    };
  }
  const status = h('pre.debug-log', { 'aria-live': 'polite' }, 'Audio diagnostics are ready. Start playback to collect data.');
  let appliedMode = player.currentAudioMode();

  const select = (name, values, current, onChange) => {
    const element = h('select', { name, onchange: (event) => onChange(event.target.value) });
    for (const value of values) element.append(h('option', { value, selected: String(value) === String(current) }, value));
    return element;
  };
  const check = (name, current, onChange) => h('input', { type: 'checkbox', name, checked: Boolean(current), onchange: (e) => onChange(e.target.checked) });

  addControl('Quality profile', select('audioProfile', ['auto', 'full', 'light', 'balanced', 'mobile'], debugSettings.audioProfile, (v) => {
    applyAudioProfile(v);
    location.reload();
  }));
  addControl('Audio mode', select('audioMode', ['auto', 'playback', 'hint250', 'msad', 'rate44100'], debugSettings.audioMode, (v) => set({ audioMode: v })));
  addControl('Reverb', select('reverbMode', ['full', 'short', 'off'], debugSettings.reverbMode, (v) => set({ reverbMode: v }, true)));
  addControl('Synths', select('synthMode', ['full', 'light', 'simple', 'silent'], debugSettings.synthMode, (v) => set({ synthMode: v }, true)));
  addControl('Ambience limit', select('ambienceLimit', [12, 8, 4, 2, 0], debugSettings.ambienceLimit, (v) => set({ ambienceLimit: Number(v) })));
  addControl('Scheduler latency', select('schedulerLatency', [0.1, 0.25, 0.5, 1], debugSettings.schedulerLatency, (v) => set({ schedulerLatency: Number(v) })));
  addControl('Scheduler lookahead (restart)', select('schedulerOverlap', [0.1, 0.3, 0.5, 0.9, 1.4], debugSettings.schedulerOverlap, (v) => set({ schedulerOverlap: Number(v) })));
  addControl('Limiter', check('limiter', debugSettings.limiter, (v) => set({ limiter: v }, true)));
  addControl('Audio probe', check('probe', debugSettings.probe, (v) => set({ probe: v }, true)));
  addControl('Title telemetry', check('titleChannel', debugSettings.titleChannel, (v) => set({ titleChannel: v })));
  const beacon = h('input', { type: 'url', value: debugSettings.beaconUrl, placeholder: 'http://127.0.0.1:8766/', onchange: (e) => set({ beaconUrl: e.target.value }) });
  addControl('Collector URL', beacon);

  const applyButton = h('button', { onclick: () => apply(true) }, 'Apply / restart audio');
  const dumpButton = h('button', { onclick: () => dump(5).catch((error) => set({ status: error.message })) }, 'Dump 5 s WAV');
  const copyButton = h('button', { onclick: () => copyDiagnostics() }, 'Copy diagnostics');
  const resetButton = h('button', { onclick: () => { resetDebugSettings(); location.reload(); } }, 'Reset');

  const panel = h(
    'details.panel.debug-panel',
    {},
    h('summary', {}, 'Phone diagnostics'),
    h('div.debug-grid', {}, controls),
    h('div.row', {}, applyButton, dumpButton, copyButton, resetButton),
    status,
  );
  document.getElementById('app').append(panel);

  function set(patch, live = false) {
    Object.assign(debugSettings, patch);
    saveDebugSettings();
    if (live) apply(false).catch((error) => report(`Apply failed: ${error.message}`));
  }

  async function apply(restart) {
    ambience.maxActive = Number.isFinite(Number(debugSettings.ambienceLimit)) ? Number(debugSettings.ambienceLimit) : 12;
    player.applyLimiter();
    player.setSchedulerLatency(Number(debugSettings.schedulerLatency) || 0.1);
    if (debugSettings.probe && !player.probeNodeHandle()) await player.enableProbe();
    if (!debugSettings.probe && player.probeNodeHandle()) player.disableProbe();
    if (!restart || !player.audioContextIfReady()) {
      report('Settings applied. Audio mode changes take effect on the next Play.');
      return;
    }
    if (player.currentAudioMode() === appliedMode && !patchedGraphSinceRestart) {
      report('Settings applied live.');
      return;
    }
    patchedGraphSinceRestart = false;
    const wasPlaying = isPlaying();
    if (wasPlaying) await setPlaying(false);
    ambience.dispose();
    player.disposePlayer();
    conductor.invalidate();
    if (getShownSection()) conductor.prewarm(getShownSection());
    if (wasPlaying) await setPlaying(true);
    appliedMode = player.currentAudioMode();
    report(`Audio restarted: ${appliedMode}`);
  }
  let patchedGraphSinceRestart = false;

  function report(message) {
    status.textContent = `${new Date().toLocaleTimeString()} · ${message}`;
  }

  async function dump(seconds) {
    if (!player.probeNodeHandle()) await player.enableProbe();
    report(`Capturing ${seconds} s from the audio graph…`);
    const blob = await startProbeCapture(player.probeNodeHandle(), seconds);
    const url = URL.createObjectURL(blob);
    const link = h('a', { href: url, download: `focus-sounds-in-graph-${Date.now()}.wav` }, 'Download capture');
    status.replaceChildren(link, document.createTextNode(' Ready.'));
    setTimeout(() => link.click(), 100);
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function snapshot() {
    const ctx = player.audioContextIfReady();
    const logs = getAudioLogs?.() ?? [];
    return {
      at: new Date().toISOString(),
      audio: player.audioRouteStats(),
      context: ctx && {
        sampleRate: ctx.sampleRate,
        state: ctx.state,
        currentTime: ctx.currentTime,
        baseLatencyMs: (ctx.baseLatency || 0) * 1000,
        outputLatencyMs: (ctx.outputLatency || 0) * 1000,
      },
      probe: player.probeNodeHandle()?.probeState?.latest ?? null,
      scheduler: player.schedulerStats(),
      drops: { ...drops },
      overlap: debugSettings.schedulerOverlap,
      reverb: player.reverbCacheStats(),
      noise: { cacheBytes: ambience.cacheBytes, active: ambience.active.size, limit: ambience.maxActive },
      watchTail: logs.filter((l) => l.ev !== 'tick').slice(-8),
    };
  }

  async function copyDiagnostics() {
    const text = JSON.stringify(snapshot(), null, 2);
    await navigator.clipboard?.writeText(text);
    report(`Copied ${text.length} characters.`);
  }

  setInterval(() => {
    const s = snapshot();
    const p = s.probe ?? {};
    status.textContent = [
      `audio ${s.audio.mode}/${s.audio.route} ${s.context?.state ?? 'stopped'} @${s.context?.sampleRate ?? 0}Hz`,
      `probe gap8=${p.gap8 ?? 0} gap27=${p.gap27 ?? 0} skips=${p.skips ?? 0} restarts=${p.restarts ?? 0} maxGap=${Math.round(p.maxGap ?? 0)}ms`,
      `lookahead cycles=${((s.scheduler.scheduledUntil || 0) - (s.scheduler.currentCycle || 0)).toFixed(2)} cps=${(s.scheduler.cps || 0).toFixed(3)} latency=${s.scheduler.latency ?? 0}s`,
      `memory reverb=${Math.round(s.reverb.bytes / 1048576)}MB noise=${Math.round(s.noise.cacheBytes / 1048576)}MB active=${s.noise.active}/${s.noise.limit}`,
    ].join('\n');
    if (debugSettings.titleChannel) {
      document.title = `FS g${p.gap8 ?? 0} s${p.skips ?? 0} r${p.restarts ?? 0} la${((s.scheduler.scheduledUntil || 0) - (s.scheduler.currentCycle || 0)).toFixed(2)} ${s.context?.state ?? 'off'}`;
    }
    if (debugSettings.beaconUrl) {
      fetch(debugSettings.beaconUrl, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'content-type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify(s),
        keepalive: true,
      }).catch(() => {});
    }
  }, 1000);

  apply(false).catch((error) => report(`Initial setup failed: ${error.message}`));
  return panel;
}
