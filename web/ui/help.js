import { h } from './dom.js';

export const HELP = [
  ['Space', 'Play / pause'],
  ['1 – 8', 'Scenes (top row)'],
  ['J / K', 'Previous / next music style'],
  ['N', 'New variation'],
  ['M', 'Medley on / off'],
  ['U', 'Music on / off'],
  ['F', 'Save this piece'],
  ['↑ / ↓', 'Music volume'],
  ['← / →', 'Noise and nature volume'],
  ['A / S', 'Less / more energy'],
  ['X / C', 'Slower / faster'],
  ['Q W E R T', 'Drums, bass, chords, melody, extra'],
  ['P / B', 'Beat pad on / off, random beat'],
  ['G', 'Start / pause focus timer'],
  ['L', 'Reset focus timer'],
  ['I / O', 'Less / more softness (tames high notes)'],
  ['0', 'Reset music sliders, layers and drums'],
  ['H', 'This help'],
  ['Esc', 'Close help or leave a field'],
  ['Tab, Enter', 'Reach and press any button'],
];

/** The keyboard help dialog. */
export function buildHelp({ ui }) {
  ui.help = h(
    'dialog',
    {},
    h('h3', {}, 'Keyboard controls'),
    h('table', {}, HELP.map(([k, what]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, what)))),
    h('button', { onclick: () => ui.help.close() }, 'Close'),
  );
  return ui.help;
}
