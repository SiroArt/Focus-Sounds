// Focus timer (work / break) with a soft generated chime.
import { h } from './dom.js';
import { audioContext } from '../engine/player.js';

function chime() {
  const ctx = audioContext();
  [659.25, 880, 1108.73].forEach((f, i) => {
    const t = ctx.currentTime + i * 0.18;
    const osc = new OscillatorNode(ctx, { frequency: f });
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 1.5);
  });
}

export function createTimer() {
  let end = null;
  let phase = 'Focus';
  let handle = null;
  const display = h('div.clock', {}, '25:00');
  const label = h('p.muted', {}, 'Focus');
  const focusMin = h('input', { type: 'number', min: '1', max: '120', value: '25', 'aria-label': 'Focus minutes' });
  const breakMin = h('input', { type: 'number', min: '1', max: '60', value: '5', 'aria-label': 'Break minutes' });
  const button = h('button', { 'data-key': 'G' }, 'Start timer');
  const minutes = () => Math.max(1, Number((phase === 'Focus' ? focusMin : breakMin).value) || 1);
  const show = (s) => (display.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);

  const tick = () => {
    const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    show(left);
    if (left) return;
    chime();
    phase = phase === 'Focus' ? 'Break' : 'Focus';
    label.textContent = phase;
    end = Date.now() + minutes() * 60000;
  };

  button.onclick = () => {
    if (handle) {
      clearInterval(handle);
      handle = null;
      phase = 'Focus';
      label.textContent = phase;
      show(minutes() * 60);
      button.textContent = 'Start timer';
      return;
    }
    audioContext().resume();
    end = Date.now() + minutes() * 60000;
    handle = setInterval(tick, 500);
    tick();
    button.textContent = 'Stop timer';
  };
  focusMin.oninput = () => !handle && show(minutes() * 60);

  return h(
    'section.panel',
    {},
    h('h3', {}, 'Focus timer'),
    display,
    label,
    h('div.row', {}, h('label', {}, 'Focus ', focusMin), h('label', {}, 'Break ', breakMin)),
    h('div.row.under', {}, button),
  );
}
