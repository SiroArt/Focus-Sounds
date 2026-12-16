// Focus timer (work / break) with a soft generated chime.
import { h } from './dom.js';

/**
 * onFinish() runs when a phase ends (the caller silences the sound), onStart(phase) when one begins.
 * The chime alone would drown in masking noise, so the silence, title and notification carry it.
 */
export function createTimer({ onFinish, onStart, pauseSound, setPauseSound, clock, chime, wake }) {
  const TITLE = document.title;
  let end = null;
  let left = null; // milliseconds remaining while paused
  let handle = null;
  let phase = 'Focus';
  const display = h('div.clock', {}, '25:00');
  const label = h('span.label.muted', {}, 'Focus');
  const progress = h('i', {});
  const focusMin = h('input', { type: 'number', min: '1', max: '120', value: '25', 'aria-label': 'Focus minutes' });
  const breakMin = h('input', { type: 'number', min: '1', max: '60', value: '5', 'aria-label': 'Break minutes' });
  const button = h('button', { 'data-key': 'G' }, 'Start');
  const reset = h('button', { 'data-key': 'L' }, 'Reset');
  const quiet = h('input', { type: 'checkbox', onchange: () => setPauseSound(quiet.checked) });
  quiet.checked = pauseSound;
  let total = 0;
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
    progress.style.width = '0';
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
    if (total) progress.style.width = `${Math.min(100, (100 * (total - seconds)) / total)}%`;
    if (!seconds) finish();
  };

  button.onclick = () => {
    if (handle !== null) {
      left = Math.max(0, end - Date.now());
      halt();
      label.textContent = `${phase} (paused)`;
      button.textContent = 'Resume';
      return;
    }
    wake?.();
    if (window.Notification?.permission === 'default') Notification.requestPermission()?.catch(() => {});
    const resumed = left !== null;
    end = Date.now() + (left ?? minutes() * 60000);
    if (!resumed) total = minutes() * 60;
    left = null;
    document.title = TITLE;
    label.textContent = phase;
    handle = clock.setInterval(tick, 500);
    tick();
    button.textContent = 'Pause';
    if (!resumed) onStart(phase);
  };
  reset.onclick = () => {
    halt();
    left = null;
    phase = 'Focus';
    document.title = TITLE;
    label.textContent = phase;
    show(minutes() * 60);
    progress.style.width = '0';
    button.textContent = 'Start';
  };
  focusMin.oninput = () => handle === null && left === null && show(minutes() * 60);

  const panel = h(
    'div.railtimer',
    {},
    h('div.top', {}, h('h4', { style: 'margin:0' }, 'Timer'), h('span.phase.muted', {}, h('i', {}), label)),
    display,
    h('div.tprog', {}, progress),
    h('div.row', {}, button, reset),
    h(
      'details',
      {},
      h('summary', {}, 'Timer settings'),
      h('div.row', {}, h('label.muted', {}, 'Focus ', focusMin, ' min'), h('label.muted', {}, 'Break ', breakMin, ' min')),
      h('label.row.muted', { style: 'margin-top:10px' }, quiet, ' Pause sound when a phase ends'),
    ),
  );
  /** test hook: let the running phase end in `ms` */
  panel.finishIn = (ms) => handle !== null && (end = Date.now() + ms);
  return panel;
}
