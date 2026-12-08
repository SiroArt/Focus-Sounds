// Focus timer (work / break) with a soft generated chime.
import { h } from './dom.js';
import { initPlayer, outputBus, workerTimers } from '../engine/player.js';

async function chime() {
  let ctx;
  try {
    await initPlayer();
    ctx = audioContextFromBus();
  } catch {
    return; // audio was unavailable; title, silence and notification still communicate completion
  }
  [659.25, 880, 1108.73].forEach((f, i) => {
    const t = ctx.currentTime + i * 0.18;
    const osc = new OscillatorNode(ctx, { frequency: f });
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
    osc.connect(g).connect(outputBus());
    osc.start(t);
    osc.stop(t + 1.5);
  });
}

const audioContextFromBus = () => {
  const node = outputBus();
  return node?.context;
};

/**
 * onFinish() runs when a phase ends (the caller silences the sound), onStart(phase) when one begins.
 * The chime alone would drown in masking noise, so the silence, title and notification carry it.
 */
export function createTimer({ onFinish, onStart, pauseSound, setPauseSound }) {
  const clock = workerTimers(); // on time even in a hidden, silent tab
  const TITLE = document.title;
  let end = null;
  let left = null; // milliseconds remaining while paused
  let handle = null;
  let phase = 'Focus';
  const display = h('div.clock', {}, '25:00');
  const label = h('p.muted', {}, 'Focus');
  const focusMin = h('input', { type: 'number', min: '1', max: '120', value: '25', 'aria-label': 'Focus minutes' });
  const breakMin = h('input', { type: 'number', min: '1', max: '60', value: '5', 'aria-label': 'Break minutes' });
  const button = h('button', { 'data-key': 'G' }, 'Start timer');
  const reset = h('button', { 'data-key': 'L' }, 'Reset timer');
  const quiet = h('input', { type: 'checkbox', onchange: () => setPauseSound(quiet.checked) });
  quiet.checked = pauseSound;
  const minutes = () => Math.max(1, Number((phase === 'Focus' ? focusMin : breakMin).value) || 1);
  const show = (s) => (display.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);
  const halt = () => {
    if (handle !== null) clock.clearInterval(handle);
    handle = null;
  };

  const finish = async () => {
    halt();
    const done = phase;
    phase = done === 'Focus' ? 'Break' : 'Focus';
    label.textContent = `${done} done`;
    button.textContent = phase === 'Break' ? 'Start break' : 'Start focus';
    document.title = `Time is up · ${TITLE}`;
    if (quiet.checked) await onFinish();
    setTimeout(chime, 700); // after the fade, into silence
    try {
      if (window.Notification?.permission === 'granted') new Notification(`${done} time is up`);
    } catch {
      /* not available here: title, silence and chime remain */
    }
  };
  const tick = () => {
    const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    show(seconds);
    if (!seconds) finish();
  };

  button.onclick = () => {
    if (handle !== null) {
      left = Math.max(0, end - Date.now());
      halt();
      label.textContent = `${phase} (paused)`;
      button.textContent = 'Resume timer';
      return;
    }
    initPlayer().catch(() => {});
    if (window.Notification?.permission === 'default') Notification.requestPermission()?.catch(() => {});
    const resumed = left !== null;
    end = Date.now() + (left ?? minutes() * 60000);
    left = null;
    document.title = TITLE;
    label.textContent = phase;
    handle = clock.setInterval(tick, 500);
    tick();
    button.textContent = 'Pause timer';
    if (!resumed) onStart(phase);
  };
  reset.onclick = () => {
    halt();
    left = null;
    phase = 'Focus';
    document.title = TITLE;
    label.textContent = phase;
    show(minutes() * 60);
    button.textContent = 'Start timer';
  };
  focusMin.oninput = () => handle === null && left === null && show(minutes() * 60);

  const panel = h(
    'section.panel',
    {},
    h('h3', {}, 'Focus timer'),
    display,
    label,
    h('div.row', {}, h('label', {}, 'Focus ', focusMin), h('label', {}, 'Break ', breakMin)),
    h('div.row.under', {}, button, reset),
    h('label.row.under', {}, quiet, 'Pause sound when time is up'),
  );
  /** test hook: let the running phase end in `ms` */
  panel.finishIn = (ms) => handle !== null && (end = Date.now() + ms);
  return panel;
}
