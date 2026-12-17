import './style.css';
import { h } from './ui/dom.js';
import { load, save } from './ui/store.js';
import { Audio, PARAM, CMD, loadMeta, workerTimers } from './audio.js';
import { createTimer } from './ui/timer.js';
import { createTabs } from './ui/tabs.js';

const KEYS_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const LAYERS = ['drums', 'bass', 'chords', 'melody', 'extra'];
const LAYER_KEYS = ['q', 'w', 'e', 'r', 't'];
const PAD_ROWS = [
  ['kick', 'Kick'],
  ['snare', 'Snare'],
  ['clap', 'Clap'],
  ['hat', 'Hat'],
  ['openHat', 'Open hat'],
  ['rim', 'Rim'],
  ['tom', 'Tom'],
];
const emptyPad = () => Object.fromEntries(PAD_ROWS.map(([id]) => [id, '.'.repeat(16)]));
const byGroup = (list) => [...new Set(list.map((x) => x.group))].map((g) => [g, list.filter((x) => x.group === g)]);
const randomSeed = () => 1 + Math.floor(Math.random() * 0xfffffe);
const app = document.getElementById('app');

let meta;
try {
  meta = await loadMeta();
} catch (err) {
  app.append(
    h('div.fatal', {}, h('h3', {}, 'Focus Sounds cannot start here'), h('p', {}, 'It needs WebAssembly and audio worklets, and this browser or its policy does not allow them.'), h('p.muted', {}, String(err?.message ?? err))),
  );
  throw err;
}

const STYLES = meta.styles;
const SOUNDS = meta.ambience;
const GROUPS = meta.groups;
const ids = STYLES.map((s) => s.id);
const styleIndex = (id) => ids.indexOf(id);
const state = load({
  genreId: 'lofi',
  medley: false,
  medleyGenres: ids,
  medleyCustom: false,
  energy: 0.45,
  tempo: 1,
  softness: 0.3,
  timerPause: true,
  musicOn: true,
  musicVolume: 0.65,
  ambienceVolume: 0.7,
  ambience: {},
  favorites: [],
  pad: emptyPad(),
  padOn: false,
  light: false,
});
// whatever an older save held: keep only what this version understands
if (!ids.includes(state.genreId)) state.genreId = ids[0];
state.medleyGenres = (Array.isArray(state.medleyGenres) ? state.medleyGenres : []).filter((id) => ids.includes(id));
if (!state.medleyGenres.length) state.medleyGenres = [...ids];
state.pad = { ...emptyPad(), ...(typeof state.pad === 'object' && state.pad ? state.pad : {}) };
state.favorites = (Array.isArray(state.favorites) ? state.favorites : []).filter((f) => f && ids.includes(f.genreId) && Number.isFinite(f.seed));
if (typeof state.ambience !== 'object' || !state.ambience) state.ambience = {};

const audio = new Audio();
let playing = false;
let busy = false;
let pausedByTimer = false;
let muted = new Set();
let persistTimer;
const persist = () => {
  clearTimeout(persistTimer);
  save(state);
};
const persistSoon = () => {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(persist, 250);
};
window.addEventListener('pagehide', persist);

const medleyMask = () => state.medleyGenres.reduce((m, id) => m | (1 << styleIndex(id)), 0) >>> 0;
const mutedMask = () => [...muted].reduce((m, l) => m | (1 << LAYERS.indexOf(l)), 0);

/** Everything the engine needs to know, sent once after it starts. */
function pushAll() {
  audio.set(PARAM.musicVolume, state.musicVolume);
  audio.set(PARAM.ambienceMaster, state.ambienceVolume);
  audio.set(PARAM.energy, state.energy);
  audio.set(PARAM.tempo, state.tempo);
  audio.set(PARAM.softness, state.softness);
  audio.set(PARAM.light, state.light ? 1 : 0);
  audio.set(PARAM.muted, mutedMask());
  audio.set(PARAM.musicOn, state.musicOn ? 1 : 0);
  SOUNDS.forEach((s, i) => audio.set(PARAM.ambience + i, state.ambience[s.id] ?? 0));
  PAD_ROWS.forEach(([id], r) => [...state.pad[id]].forEach((c, i) => c !== '.' && audio.cmd(CMD.pad, r, i, c === 'x' ? 2 : 1)));
  audio.set(PARAM.padOn, state.padOn ? 1 : 0);
  audio.cmd(CMD.medley, state.medley ? 1 : 0, medleyMask());
}

// ---------- transport ----------
let started = false;
async function boot() {
  if (started) return audio.start();
  started = true;
  const seed = randomSeed();
  audio.onstatus = onStatus;
  audio.onerror = (err) => message(err.message);
  await audio.start(seed);
  pushAll();
  audio.cmd(CMD.style, styleIndex(state.genreId), randomSeed());
}

async function setPlaying(on) {
  if (busy || on === playing) return;
  busy = true;
  try {
    if (on) {
      pausedByTimer = false;
      await boot();
      audio.set(PARAM.playing, 1);
    } else {
      audio.pause();
    }
    playing = on;
    if (navigator.mediaSession) navigator.mediaSession.playbackState = on ? 'playing' : 'paused';
  } catch (err) {
    started = false;
    audio.ready = null;
    message(`Audio could not start: ${err.message}`);
  } finally {
    busy = false;
    render();
  }
}

function chooseGenre(id) {
  state.genreId = id;
  if (state.medley && !state.medleyCustom) setMedleyGenres(presetFor(id));
  else if (state.medley && !state.medleyGenres.includes(id)) toggleMedleyGenre(id);
  persist();
  audio.cmd(CMD.style, styleIndex(id), randomSeed());
  render();
}
const jump = () => audio.cmd(CMD.variation, randomSeed());

// Sensible default for the medley: the current style's group and its neighbours in the group order.
function presetFor(id) {
  const at = GROUPS.indexOf(STYLES[styleIndex(id)].group);
  return ids.filter((x) => Math.abs(GROUPS.indexOf(STYLES[styleIndex(x)].group) - at) <= 1);
}
function setMedleyGenres(list) {
  const set = new Set(list);
  if (!set.size) return;
  state.medleyGenres = ids.filter((x) => set.has(x));
  audio.cmd(CMD.medley, state.medley ? 1 : 0, medleyMask());
}
function usePreset() {
  state.medleyCustom = false;
  setMedleyGenres(presetFor(state.genreId));
  persist();
  render();
}
function toggleGroup(group) {
  const members = STYLES.filter((g) => g.group === group).map((g) => g.id);
  const all = members.every((id) => state.medleyGenres.includes(id));
  const set = new Set(state.medleyGenres);
  for (const id of members) all ? set.delete(id) : set.add(id);
  if (!set.size) return;
  state.medleyCustom = true;
  setMedleyGenres([...set]);
  persist();
  render();
}
function setMedley(on) {
  state.medley = on;
  if (on && !state.medleyCustom) setMedleyGenres(presetFor(state.genreId));
  audio.cmd(CMD.medley, on ? 1 : 0, medleyMask());
  persist();
  render();
}
function toggleMedleyGenre(id) {
  const set = new Set(state.medleyGenres);
  if (set.has(id)) set.delete(id);
  else set.add(id);
  if (!set.size) set.add(id);
  state.medleyCustom = true;
  setMedleyGenres([...set]);
  persist();
  render();
}

// ---------- scenes (one click set-ups) ----------
const SCENES = [
  { name: 'Block out calls', genreId: 'lofi', ambience: { speech: 0.7, brown: 0.35 }, energy: 0.35, musicOn: true },
  { name: 'Deep work', genreId: 'ambient', ambience: { brown: 0.55 }, energy: 0.3, musicOn: true },
  { name: 'At the sea', genreId: 'ambient', ambience: { ocean: 0.85, wind: 0.2 }, energy: 0.2, musicOn: true },
  { name: 'Rainy desk', genreId: 'lofi', ambience: { rain: 0.7, fire: 0.45 }, energy: 0.4, musicOn: true },
  { name: 'Forest, no music', ambience: { stream: 0.7, birds: 0.6, wind: 0.25 }, musicOn: false },
  { name: 'Night shift', genreId: 'ambient', ambience: { crickets: 0.6, fire: 0.5, brown: 0.3 }, energy: 0.25, musicOn: true },
  { name: 'Momentum', genreId: 'retrowave', ambience: { pink: 0.3 }, energy: 0.7, musicOn: true },
  { name: 'Just noise', ambience: { speech: 0.75, pink: 0.45 }, musicOn: false },
];

async function applyScene(scene) {
  SOUNDS.forEach((s, i) => {
    const v = scene.ambience[s.id] ?? 0;
    state.ambience[s.id] = v;
    audio.set(PARAM.ambience + i, v);
  });
  if (scene.energy !== undefined) {
    state.energy = scene.energy;
    audio.set(PARAM.energy, state.energy);
  }
  state.musicOn = scene.musicOn;
  audio.set(PARAM.musicOn, state.musicOn ? 1 : 0);
  if (scene.genreId && ids.includes(scene.genreId)) {
    state.genreId = scene.genreId;
    state.medley = false;
    audio.cmd(CMD.medley, 0, medleyMask());
    audio.cmd(CMD.style, styleIndex(scene.genreId), randomSeed());
  }
  state.scene = scene.name;
  persist();
  syncSliders();
  if (!playing) await setPlaying(true);
  render();
}

/** Undo accidental moves on the music side. Noise and nature are left exactly as they are. */
function resetSliders() {
  const scene = SCENES.find((s) => s.name === state.scene);
  state.musicVolume = 0.65;
  state.tempo = 1;
  state.softness = 0.3;
  state.energy = scene?.energy ?? 0.45;
  muted.clear();
  state.padOn = false;
  audio.set(PARAM.musicVolume, state.musicVolume);
  audio.set(PARAM.tempo, state.tempo);
  audio.set(PARAM.softness, state.softness);
  audio.set(PARAM.energy, state.energy);
  audio.set(PARAM.muted, 0);
  audio.set(PARAM.padOn, 0);
  syncSliders();
  persist();
  render();
  message('Sliders reset.');
}

// ---------- the piece that is playing ----------
function now() {
  const s = audio.status;
  if (!started || !s[4]) {
    const i = styleIndex(state.genreId);
    return { idx: i, key: -1, mode: -1, bpm: 0, seed: 0, bars: 8, bar: -1, pending: -1, bridge: false };
  }
  return { idx: s[1], key: s[2], mode: s[3], bpm: s[4] / 100, seed: s[5], bars: s[6], bar: s[0], pending: s[7] === 0xffffffff ? -1 : s[7], bridge: !!s[12] };
}
const modeName = (i) => meta.modes[i] ?? '';

// ---------- favourites ----------
function addFavorite() {
  const p = now();
  if (p.key < 0) return message('Start the music first, then save a piece you like.');
  if (state.favorites.some((f) => f.genreId === ids[p.idx] && f.seed === p.seed && f.keyPc === p.key)) return;
  const label = `${STYLES[p.idx].name} · ${KEYS_NAMES[p.key]} ${modeName(p.mode)} · ${Math.round(p.bpm)} bpm`;
  state.favorites = [{ genreId: ids[p.idx], seed: p.seed, keyPc: p.key, mode: p.mode, bpm: p.bpm, label }, ...state.favorites].slice(0, 40);
  persist();
  render();
}

async function playFavorite(f) {
  if (!ids.includes(f.genreId)) return;
  state.genreId = f.genreId;
  state.musicOn = true;
  setMedley(false);
  if (!playing) await setPlaying(true);
  audio.set(PARAM.musicOn, 1);
  audio.cmd(CMD.piece, styleIndex(f.genreId), f.seed, f.keyPc | (f.mode << 8), Math.round(f.bpm * 100));
  persist();
  render();
}

// ---------- beat pad ----------
function cyclePad(row, step) {
  const g = [...state.pad[row]];
  g[step] = g[step] === '.' ? 'x' : g[step] === 'x' ? 'o' : '.';
  state.pad[row] = g.join('');
  const r = PAD_ROWS.findIndex(([id]) => id === row);
  audio.cmd(CMD.pad, r, step, g[step] === 'x' ? 2 : g[step] === 'o' ? 1 : 0);
  setPadOn(true);
}
function setPadOn(on) {
  // an empty grid must never silence the drums: with nothing in it, the style keeps its own
  if (on && PAD_ROWS.every(([id]) => !/[xo]/.test(state.pad[id]))) on = false;
  state.padOn = on;
  audio.set(PARAM.padOn, on ? 1 : 0);
  persist();
  render();
}
function writePad() {
  PAD_ROWS.forEach(([id], r) => [...state.pad[id]].forEach((c, i) => audio.cmd(CMD.pad, r, i, c === 'x' ? 2 : c === 'o' ? 1 : 0)));
}
function randomPad() {
  const roll = (fn) => Array.from({ length: 16 }, (_, i) => fn(i)).join('');
  const r = (p, c = 'x') => (Math.random() < p ? c : '.');
  state.pad = {
    ...emptyPad(),
    kick: roll((i) => (i === 0 ? 'x' : r(i % 4 === 0 ? 0.55 : 0.12))),
    snare: roll((i) => (i === 4 || i === 12 ? 'x' : r(0.05, 'o'))),
    hat: roll((i) => (i % 2 === 0 ? 'x' : r(0.35, 'o'))),
    openHat: roll((i) => (i % 4 === 2 ? r(0.2) : '.')),
    rim: roll((i) => r(i % 2 ? 0.07 : 0, 'o')),
  };
  writePad();
  setPadOn(true);
}
function clearPad() {
  state.pad = emptyPad();
  writePad();
  setPadOn(false);
}

// ---------- view ----------
const ui = {};
const message = (text) => (ui.status.textContent = text);

function slider(label, value, oninput, { min = 0, max = 1, step = 0.01, format } = {}) {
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

function build() {
  ui.play = h('button.play', { onclick: () => setPlaying(!playing), 'data-key': 'Space' });
  ui.reset = h('button.reset', { onclick: resetSliders, 'data-key': '0', title: 'Put music sliders and layers back (noise stays as it is)' }, 'Reset');
  ui.title = h('h2', {});
  ui.sub = h('div.meta', {});
  ui.bars = h('div.bars', {});
  ui.status = h('p.muted.status', { role: 'status' });
  ui.next = h('button', { onclick: jump, 'data-key': 'N' }, 'New variation');
  ui.medley = h('button', { onclick: () => setMedley(!state.medley), 'data-key': 'M' });
  ui.music = h('button', {
    'data-key': 'U',
    onclick: () => {
      state.musicOn = !state.musicOn;
      audio.set(PARAM.musicOn, state.musicOn ? 1 : 0);
      persist();
      render();
    },
  });
  ui.fav = h('button', { onclick: addFavorite, 'data-key': 'F' }, 'Save');

  ui.musicVol = slider('Music volume', state.musicVolume, (v) => {
    state.musicVolume = v;
    audio.set(PARAM.musicVolume, v);
    persistSoon();
  });
  ui.energy = slider('Energy', state.energy, (v) => {
    state.energy = v;
    audio.set(PARAM.energy, v);
    persistSoon();
  });
  ui.tempo = slider(
    'Tempo',
    state.tempo,
    (v) => {
      state.tempo = v;
      audio.set(PARAM.tempo, v);
      persistSoon();
    },
    { min: 0.75, max: 1.25 },
  );
  ui.softness = slider('Softness', state.softness, (v) => {
    state.softness = v;
    audio.set(PARAM.softness, v);
    persistSoon();
  });
  ui.softness.title = 'Takes the edge off high notes';

  ui.layers = Object.fromEntries(LAYERS.map((l, i) => [l, h('button', { onclick: () => toggleLayer(l), 'data-key': LAYER_KEYS[i].toUpperCase(), title: l === 'melody' ? 'The tune' : l === 'extra' ? 'Extra sounds: arps, banjo, shimmer' : `Turn the ${l} off or on` }, l === 'melody' ? 'lead' : l)]));

  ui.genres = {};
  ui.groups = {};
  const makeCard = (g) => {
    const include = h('input', { type: 'checkbox', title: 'Include in medley', 'aria-label': `Include ${g.name} in medley`, onchange: () => toggleMedleyGenre(g.id) });
    const card = h('button.card', { onclick: () => chooseGenre(g.id), title: g.blurb }, h('b', {}, g.name), h('small', {}, g.blurb));
    ui.genres[g.id] = { card, include };
    return h('div.cardwrap', {}, card, include);
  };
  ui.groupTabs = createTabs(
    byGroup(STYLES).map(([group, list]) => ({
      id: group,
      label: group,
      badge: list.length,
      panel: [
        h('label.grouptick.muted', {}, (ui.groups[group] = h('input', { type: 'checkbox', onchange: () => toggleGroup(group) })), `Include all ${list.length} styles in Medley`),
        h('div.cards', {}, list.map(makeCard)),
      ],
    })),
    { chips: true, label: 'Style groups' },
  );
  // search: results fill the same grid cell as the groups, so the page never changes height
  ui.hits = h('div.tp.hitsp', {});
  ui.groupTabs.append(ui.hits);
  ui.search = h('input', { type: 'search', placeholder: `Search ${STYLES.length} styles`, 'aria-label': 'Search styles', oninput: onSearch });
  ui.hitButtons = {};
  const stylesPanel = h(
    'div',
    {},
    h(
      'div.stylehead',
      {},
      h('label.search', {}, h('span.muted', {}, 'Find'), ui.search),
      (ui.preset = h('button', { onclick: usePreset, title: "The current style's group and the groups next to it" }, 'Similar to current style')),
    ),
    h('p.muted.hint', {}, 'The tick boxes choose which styles Medley may use. A group box ticks all of its styles.'),
    ui.groupTabs,
  );

  ui.sounds = {};
  const columns = byGroup(SOUNDS).map(([group, list]) =>
    h(
      'div',
      {},
      h('h4', {}, group),
      list.map((s) => {
        const i = SOUNDS.indexOf(s);
        const el = slider(s.name, state.ambience[s.id] ?? 0, (v) => {
          state.ambience[s.id] = v;
          audio.set(PARAM.ambience + i, v);
          persistSoon();
          renderMix();
        });
        if (s.hint) el.title = s.hint;
        ui.sounds[s.id] = el;
        return el;
      }),
    ),
  );
  ui.ambVol = slider('All ambience', state.ambienceVolume, (v) => {
    state.ambienceVolume = v;
    audio.set(PARAM.ambienceMaster, v);
    persistSoon();
  });
  const soundsPanel = h('div.sounds', {}, h('div.soundtop', {}, ui.ambVol), h('div.two', {}, columns), h('p.muted.hint', {}, 'Reset never touches noise or nature.'));

  ui.favs = h('ul.favs', {});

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
        (ui.padCells[id] = Array.from({ length: 16 }, (_, i) => h('button.cell', { onclick: () => cyclePad(id, i), 'aria-label': `${label} step ${i + 1}` }))),
      ),
    ),
  );
  // Light mode: single-oscillator saws and a smaller reverb. Lower quality, much less CPU. A device setting, so Reset never touches it.
  ui.light = h('button', {
    'data-key': 'Z',
    title: 'Lower sound quality, much less CPU. Try it if the music crackles or distorts.',
    onclick: () => {
      state.light = !state.light;
      audio.set(PARAM.light, state.light ? 1 : 0);
      persist();
      render();
    },
  });
  ui.padOn = h('button', { 'data-key': 'P', onclick: () => setPadOn(!state.padOn) });
  const padPanel = h(
    'div',
    {},
    h('div.row', { style: 'margin-bottom:12px' }, ui.padOn, h('button', { onclick: randomPad, 'data-key': 'B' }, 'Random beat'), h('button', { onclick: clearPad }, 'Clear')),
    padGrid,
    h('p.muted.hint', {}, 'Click a step: loud, soft, off. Your beat replaces the drums of whatever is playing.'),
  );

  ui.help = h(
    'dialog',
    {},
    h('h3', {}, 'Keyboard controls'),
    h('table', {}, HELP.map(([k, what]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, what)))),
    h('button', { onclick: () => ui.help.close() }, 'Close'),
  );
  ui.timer = createTimer({
    pauseSound: state.timerPause,
    setPauseSound: (on) => ((state.timerPause = on), persist()),
    clock: workerTimers(),
    chime: () => audio.chime(),
    wake: () => boot().catch(() => {}),
    onFinish: async () => {
      while (busy) await new Promise((r) => setTimeout(r, 100));
      if (!playing) return;
      await setPlaying(false);
      pausedByTimer = true;
    },
    onStart: (phase) => {
      // a break stays quiet; the next focus phase brings the sound back
      if (phase === 'Focus' && pausedByTimer) setPlaying(true);
    },
  });
  ui.scenes = {};
  ui.mix = h('div.mix', {});
  ui.tabsMain = createTabs(
    [
      { id: 'styles', label: 'Styles', panel: stylesPanel },
      { id: 'sounds', label: 'Sounds', panel: soundsPanel },
      { id: 'pad', label: 'Beat pad', panel: padPanel },
      { id: 'saved', label: 'Saved', badge: state.favorites.length, panel: ui.favs },
    ],
    { label: 'Music, sounds, beat pad and saved pieces' },
  );
  app.append(
    ui.help,
    h(
      'header.topbar',
      {},
      h('div.brand', {}, h('span.logo', {}), h('h1', {}, 'Focus Sounds')),
      h('div.topcol', {}, h('div.nowinfo', {}, ui.title, ui.sub), ui.bars, h('div.nowplay', {}, ui.play)),
    ),
    h(
      'div.shell',
      {},
      h(
        'aside.rail',
        {},
        h('h4', { style: 'padding:0 10px' }, 'Scenes'),
        h('nav.vlist', { 'aria-label': 'Scenes' }, SCENES.map((s, i) => (ui.scenes[s.name] = h('button', { onclick: () => applyScene(s), 'data-key': String(i + 1) }, h('span', {}, s.name))))),
        ui.timer,
        h(
          'footer.railfoot',
          {},
          'Press ',
          h('kbd', {}, 'H'),
          ' for keyboard controls.',
          h('br'),
          'Rust engine, running as WebAssembly.',
          h('br'),
          h('a', { href: 'https://github.com/SiroArt/Focus-Sounds' }, 'Source'),
          ' · ',
          h('a', { href: 'https://github.com/SiroArt/Focus-Sounds/blob/main/LICENSE' }, 'AGPL-3.0-or-later'),
          h('span.v.version', { title: `Focus Sounds ${__APP_VERSION__} (build ${__APP_COMMIT__})` }, `v${__APP_VERSION__}`),
        ),
      ),
      h(
        'main',
        {},
        h(
          'section.panel.hero',
          {},
          h('h4.eyebrow2', {}, 'Playback'),
          h('div.controls', {}, h('div.seg', {}, ui.next, ui.fav, ui.medley, ui.music)),
          h('div.slidehead', {}, h('h4', {}, 'Tuning ', h('span.muted', { style: 'text-transform:none;letter-spacing:0;font-weight:400' }, '· sliders and layers')), ui.reset),
          h('div.sliders', {}, ui.musicVol, ui.energy, ui.softness, ui.tempo),
          h('div.seg.layers.tuninglayers', {}, h('span.muted', {}, 'Layers'), Object.values(ui.layers), ui.light),
          ui.mix,
          ui.status,
        ),
        h('section.panel', {}, ui.tabsMain),
      ),
    ),
  );
}

function onSearch() {
  const q = ui.search.value.trim().toLowerCase();
  ui.groupTabs.classList.toggle('searching', q !== '');
  ui.hits.replaceChildren();
  ui.hitButtons = {};
  if (!q) return;
  const found = STYLES.filter((g) => `${g.name} ${g.blurb} ${g.group}`.toLowerCase().includes(q));
  ui.hits.append(
    found.length
      ? h(
          'div.cards',
          {},
          found.map((g) => (ui.hitButtons[g.id] = h('button.hit', { onclick: () => chooseGenre(g.id), title: g.blurb }, h('b', {}, g.name), h('small', {}, `${g.group} · ${g.blurb}`)))),
        )
      : h('p.muted.nohits', {}, 'No style matches.'),
  );
  render();
}

/** The noise and nature that are on, as chips; a link to the place to change them. */
function renderMix() {
  const on = SOUNDS.filter((s) => (state.ambience[s.id] ?? 0) > 0.004);
  ui.mix.replaceChildren(
    h('span.muted', {}, 'Mix'),
    ...(on.length ? on.map((s) => h('span.chip', {}, s.name, h('b', {}, `${Math.round(state.ambience[s.id] * 100)}%`))) : [h('span.none', {}, 'No noise or nature')]),
    h('button.go', { onclick: () => ui.tabsMain.select('sounds', true) }, 'Edit in Sounds'),
  );
}

function syncSliders() {
  for (const s of SOUNDS) ui.sounds[s.id].set(state.ambience[s.id] ?? 0);
  ui.energy.set(state.energy);
  ui.musicVol.set(state.musicVolume);
  ui.tempo.set(state.tempo);
  ui.softness.set(state.softness);
  ui.ambVol.set(state.ambienceVolume);
  renderMix();
}

const setText = (node, value) => {
  if (node.textContent !== value) node.textContent = value;
};
let shownChips = '';
let shownBars = -1;
let shownBar = -2;
let shownSection = -1;

function renderNow() {
  const p = now();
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

function render() {
  ui.play.textContent = playing ? 'Pause' : 'Play';
  ui.medley.textContent = state.medley ? 'Medley: on' : 'Medley: off';
  ui.medley.classList.toggle('active', state.medley);
  ui.music.textContent = state.musicOn ? 'Music: on' : 'Music: off';
  ui.music.classList.toggle('active', state.musicOn);
  const p = now();
  const layerMask = STYLES[p.idx]?.layers ?? 31;
  LAYERS.forEach((l, i) => ui.layers[l].classList.toggle('active', !muted.has(l) && !!(layerMask & (1 << i)) && !(l === 'drums' && state.padOn)));
  const currentId = ids[p.pending >= 0 ? p.pending : p.idx];
  for (const [id, { card, include }] of Object.entries(ui.genres)) {
    const cur = id === currentId && state.musicOn;
    card.classList.toggle('active', cur);
    card.classList.toggle('current', cur);
    include.checked = state.medleyGenres.includes(id);
  }
  for (const [id, hit] of Object.entries(ui.hitButtons ?? {})) hit.classList.toggle('current', id === currentId && state.musicOn);
  for (const [group, box] of Object.entries(ui.groups)) {
    const on = STYLES.filter((g) => g.group === group).map((g) => state.medleyGenres.includes(g.id));
    box.checked = on.every(Boolean);
    box.indeterminate = !box.checked && on.some(Boolean);
  }
  ui.preset.hidden = !state.medley;
  for (const [name, btn] of Object.entries(ui.scenes)) btn.classList.toggle('active', state.scene === name);
  for (const [id] of PAD_ROWS) ui.padCells[id].forEach((cell, i) => (cell.dataset.v = state.pad[id][i]));
  ui.light.textContent = state.light ? 'Light mode: on' : 'Light mode: off';
  ui.light.classList.toggle('active', state.light);
  ui.padOn.textContent = state.padOn ? 'My drums: on' : 'My drums: off';
  ui.padOn.classList.toggle('active', state.padOn);
  ui.favs.replaceChildren(
    ...(state.favorites.length
      ? state.favorites.map((f, i) =>
          h(
            'li',
            {},
            h('button.link', { onclick: () => playFavorite(f) }, h('b', {}, f.label.split(' · ')[0]), h('span.muted', {}, `${f.label.split(' · ').slice(1).join(' · ')} · #${f.seed}`)),
            h('button.link', { 'aria-label': 'Remove', onclick: () => (state.favorites.splice(i, 1), persist(), render()) }, '✕'),
          ),
        )
      : [h('li.muted', {}, 'Press F to save a piece you like.')]),
  );
  ui.tabsMain.badge('saved', state.favorites.length);
  renderMix();
  renderNow();
}

// the engine reports about 15 times a second: refresh the display, and the whole view when a new section begins
function onStatus(s) {
  if (s[9] !== shownSection) {
    shownSection = s[9];
    render();
  } else renderNow();
}

const HELP = [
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
  ['Z', 'Light mode on / off (lower quality, less CPU)'],
  ['0', 'Reset music sliders, layers and drums'],
  ['H', 'This help'],
  ['Esc', 'Close help or leave a field'],
  ['Tab, Enter', 'Reach and press any button'],
];

function toggleLayer(layer) {
  if (layer === 'drums' && state.padOn) return message('Your beat pad is playing the drums. Press P to go back.');
  muted.has(layer) ? muted.delete(layer) : muted.add(layer);
  audio.set(PARAM.muted, mutedMask());
  render();
}

/** Move a slider from the keyboard, running the same handler as the mouse. */
function nudge(control, delta) {
  const input = control.input;
  input.value = Number(input.value) + delta;
  input.dispatchEvent(new Event('input'));
}

function stepStyle(direction) {
  const p = now();
  const i = state.medley ? (p.pending >= 0 ? p.pending : p.idx) : styleIndex(state.genreId);
  chooseGenre(ids[(i + direction + ids.length) % ids.length]);
}

const click = (selector) => document.querySelector(selector)?.click();

const KEYS = {
  n: jump,
  m: () => setMedley(!state.medley),
  f: addFavorite,
  u: () => ui.music.click(),
  j: () => stepStyle(-1),
  k: () => stepStyle(1),
  a: () => nudge(ui.energy, -0.1),
  s: () => nudge(ui.energy, 0.1),
  x: () => nudge(ui.tempo, -0.05),
  c: () => nudge(ui.tempo, 0.05),
  p: () => ui.padOn.click(),
  b: randomPad,
  g: () => click('[data-key=G]'),
  l: () => click('[data-key=L]'),
  z: () => ui.light.click(),
  i: () => nudge(ui.softness, -0.1),
  o: () => nudge(ui.softness, 0.1),
  0: resetSliders,
  h: () => (ui.help.open ? ui.help.close() : ui.help.showModal()),
  arrowup: () => nudge(ui.musicVol, 0.05),
  arrowdown: () => nudge(ui.musicVol, -0.05),
  arrowright: () => nudge(ui.ambVol, 0.05),
  arrowleft: () => nudge(ui.ambVol, -0.05),
  ...Object.fromEntries(LAYERS.map((l, i) => [LAYER_KEYS[i], () => toggleLayer(l)])),
  ...Object.fromEntries(SCENES.map((scene, i) => [String(i + 1), () => applyScene(scene)])),
};

const TEXT_FIELD = 'input[type=text], input[type=number], input[type=search], textarea';
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const key = e.key.toLowerCase();
  const target = e.target;
  if (target.matches(TEXT_FIELD)) {
    if (key === 'escape') {
      if (target === ui.search && target.value) {
        target.value = '';
        onSearch();
      }
      target.blur();
    } else if (key === 'enter' && target === ui.search) Object.values(ui.hitButtons)[0]?.click();
    return;
  }
  // a focused slider keeps its own arrow keys
  if (target.matches('input[type=range]') && key.startsWith('arrow')) return;
  if (key === 'escape') return target.blur?.();
  if (ui.help.open && key !== 'h') return;
  if (key === ' ') {
    // Space is always play/pause: on a button, a tab, a tick box, a slider or the page itself, and it never scrolls
    e.preventDefault();
    if (!e.repeat) setPlaying(!playing);
  } else if (KEYS[key] || key === '?') {
    e.preventDefault();
    (KEYS[key] ?? KEYS.h)();
  }
});
// Firefox presses a focused button on the release of Space: keep it from doing that
document.addEventListener('keyup', (e) => {
  if (e.key === ' ' && !e.target.matches(TEXT_FIELD)) e.preventDefault();
});
// a tick box or a fold that was clicked gives up the focus, so that Space is not taken by it afterwards
document.addEventListener('click', (e) => {
  const t = e.target;
  if (t instanceof Element && t.matches('input[type=checkbox], summary')) setTimeout(() => t.blur());
});

if (navigator.mediaSession) {
  navigator.mediaSession.setActionHandler('play', () => setPlaying(true));
  navigator.mediaSession.setActionHandler('pause', () => setPlaying(false));
  navigator.mediaSession.setActionHandler('nexttrack', jump);
}

build();
render();
// offline use: keep the whole build in the browser (not for the double-click file, nor for the dev server)
if (__OFFLINE__ && !import.meta.env.DEV && 'serviceWorker' in navigator && location.protocol.startsWith('http'))
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Offline cache not available', err));

window.__app = { audio, state, now, isPlaying: () => playing, ui };
