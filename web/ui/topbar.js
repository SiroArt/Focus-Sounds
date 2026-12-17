import { h } from './dom.js';
import { KEYS_NAMES } from './consts.js';

const setText = (node, value) => {
  if (node.textContent !== value) node.textContent = value;
};
let shownChips = '';
let shownBars = -1;
let shownBar = -2;

/** The pinned bar: the title, the key and tempo chips, the phrase line and the Play/Pause button. */
export function buildTopbar(ctx) {
  const { ui } = ctx;
  ui.play = h('button.play', { onclick: () => ctx.setPlaying(!ctx.playing), 'data-key': 'Space' });
  ui.title = h('h2', {});
  ui.sub = h('div.meta', {});
  ui.bars = h('div.bars', {});
  return h(
    'header.topbar',
    {},
    h('div.brand', {}, h('span.logo', {}), h('h1', {}, 'Focus Sounds')),
    h('div.topcol', {}, h('div.nowinfo', {}, ui.title, ui.sub), ui.bars, h('div.nowplay', {}, ui.play)),
  );
}

export function updatePlay({ ui, playing }) {
  ui.play.textContent = playing ? 'Pause' : 'Play';
}

/** Called about 15 times a second: only touches the DOM when something changed. */
export function updateNow(ctx) {
  const { ui, state, STYLES, playing } = ctx;
  const modeName = (i) => ctx.meta.modes[i] ?? '';
  const p = ctx.now();
  const next = playing && p.pending >= 0 ? STYLES[p.pending].name : '';
  setText(ui.title, state.musicOn ? STYLES[p.idx]?.name ?? '' : 'Ambience only');
  const chips = !state.musicOn || p.key < 0 ? [] : [`${KEYS_NAMES[p.key]} ${modeName(p.mode)}`, `${Math.round(p.bpm * state.tempo)} bpm`, `seed ${p.seed}`, `phrase ${Math.max(0, p.bar) + 1} / ${p.bars}`];
  if (state.musicOn && p.key >= 0) {
    if (p.bridge) chips.push('handing over to the next section');
    if (state.padOn) chips.push('drums from your beat pad (P)');
    if (next) chips.push(`changing to ${next}`);
  }
  const chipKey = chips.join('|');
  if (chipKey !== shownChips) {
    shownChips = chipKey;
    ui.sub.replaceChildren(...chips.map((c) => h('span', {}, c)));
  }
  const count = state.musicOn && p.key >= 0 ? p.bars : 0;
  if (shownBars !== count) {
    ui.bars.replaceChildren(...Array.from({ length: count }, () => h('i', {})));
    shownBars = count;
    shownBar = -2;
  }
  const active = playing && state.musicOn && p.key >= 0 ? p.bar : -1;
  if (active !== shownBar) {
    ui.bars.children[shownBar]?.classList.remove('on');
    ui.bars.children[active]?.classList.add('on');
    shownBar = active;
  }
}
