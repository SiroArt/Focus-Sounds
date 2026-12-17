// Plain data and helpers that several panels share.
export const KEYS_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const LAYERS = ['drums', 'bass', 'chords', 'melody', 'extra'];
export const LAYER_KEYS = ['q', 'w', 'e', 'r', 't'];
export const PAD_ROWS = [
  ['kick', 'Kick'],
  ['snare', 'Snare'],
  ['clap', 'Clap'],
  ['hat', 'Hat'],
  ['openHat', 'Open hat'],
  ['rim', 'Rim'],
  ['tom', 'Tom'],
];
export const emptyPad = () => Object.fromEntries(PAD_ROWS.map(([id]) => [id, '.'.repeat(16)]));
export const byGroup = (list) => [...new Set(list.map((x) => x.group))].map((g) => [g, list.filter((x) => x.group === g)]);
