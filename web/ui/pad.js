import { h } from './dom.js';
import { PAD_ROWS } from './consts.js';

/** The Beat pad tab: seven rows of sixteen steps. */
export function buildPad(ctx) {
  const { ui, state } = ctx;
  ui.padCells = {};
  const padGrid = h(
    'div.pad',
    {},
    h('div.padrow.head', {}, h('span', {}), Array.from({ length: 16 }, (_, i) => h('span.c', {}, i % 4 === 0 ? String(i / 4 + 1) : ''))),
    PAD_ROWS.map(([id, label]) =>
      h(
        'div.padrow',
        {},
        h('span', {}, label),
        (ui.padCells[id] = Array.from({ length: 16 }, (_, i) => h('button.cell', { onclick: () => ctx.cyclePad(id, i), 'aria-label': `${label} step ${i + 1}` }))),
      ),
    ),
  );
  ui.padOn = h('button', { 'data-key': 'P', onclick: () => ctx.setPadOn(!state.padOn) });
  return h(
    'div',
    {},
    h('div.row', { style: 'margin-bottom:12px' }, ui.padOn, h('button', { onclick: ctx.randomPad, 'data-key': 'B' }, 'Random beat'), h('button', { onclick: ctx.clearPad }, 'Clear')),
    padGrid,
    h('p.muted.hint', {}, 'Click a step: loud, soft, off. Your beat replaces the drums of whatever is playing.'),
  );
}

export function updatePad({ ui, state }) {
  for (const [id] of PAD_ROWS) ui.padCells[id].forEach((cell, i) => (cell.dataset.v = state.pad[id][i]));
  ui.padOn.textContent = state.padOn ? 'My drums: on' : 'My drums: off';
  ui.padOn.classList.toggle('active', state.padOn);
}
