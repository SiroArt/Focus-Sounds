import { h } from './dom.js';

/** A labelled range input with a live value; `.set(v)` moves it from code. The track fill follows the thumb (style.css reads --v). */
export function slider(label, value, oninput, { min = 0, max = 1, step = 0.01, format } = {}) {
  const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': label });
  input.value = value;
  const out = h('output', {});
  const show = () => {
    out.textContent = format ? format(+input.value) : `${Math.round(+input.value * 100)}%`;
    // the track fill follows the thumb (style.css reads --v)
    input.style.setProperty('--v', `${((+input.value - min) / (max - min)) * 100}%`);
  };
  input.addEventListener('input', () => {
    oninput(+input.value);
    show();
  });
  show();
  const el = h('label.slider', {}, h('span', {}, label), input, out);
  el.set = (v) => {
    input.value = v;
    show();
  };
  el.input = input;
  return el;
}
