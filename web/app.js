import './style.css';
import { h } from './ui/dom.js';
import { load, save } from './ui/store.js';
import { Audio, PARAM, CMD, loadMeta, workerTimers } from './audio.js';
import { createTabs } from './ui/tabs.js';
import { KEYS_NAMES, LAYERS, LAYER_KEYS, PAD_ROWS, emptyPad } from './ui/consts.js';
import { buildPlayback, updatePlayback, renderMix, syncSliders } from './ui/playback.js';
import { buildStyles, updateStyles, onSearch } from './ui/styles.js';
import { buildSounds } from './ui/sounds.js';
import { buildPad, updatePad } from './ui/pad.js';
import { buildSaved, updateSaved } from './ui/saved.js';
import { buildTopbar, updatePlay, updateNow } from './ui/topbar.js';
import { buildHelp } from './ui/help.js';
import { SCENES, buildRail, updateRail } from './ui/rail.js';

const randomSeed = () => 1 + Math.floor(Math.random() * 0xfffffe);
const app = document.getElementById('app');
app.replaceChildren(); // the static intro in index.html is for search engines and no-script readers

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
});
// whatever an older save held: keep only what this version understands
delete state.light; // light mode was removed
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

// 64 bits as two words (low, high): there are more than 32 styles
const medleyMask = () => {
  const w = [0, 0];
  for (const id of state.medleyGenres) {
    const i = styleIndex(id);
    w[i >> 5] |= 1 << (i & 31);
  }
  return [w[0] >>> 0, w[1] >>> 0];
};
const mutedMask = () => [...muted].reduce((m, l) => m | (1 << LAYERS.indexOf(l)), 0);

/** Everything the engine needs to know, sent once after it starts. */
function pushAll() {
  audio.set(PARAM.musicVolume, state.musicVolume);
  audio.set(PARAM.ambienceMaster, state.ambienceVolume);
  audio.set(PARAM.energy, state.energy);
  audio.set(PARAM.tempo, state.tempo);
  audio.set(PARAM.softness, state.softness);
  audio.set(PARAM.muted, mutedMask());
  audio.set(PARAM.musicOn, state.musicOn ? 1 : 0);
  SOUNDS.forEach((s, i) => audio.set(PARAM.ambience + i, state.ambience[s.id] ?? 0));
  PAD_ROWS.forEach(([id], r) => [...state.pad[id]].forEach((c, i) => c !== '.' && audio.cmd(CMD.pad, r, i, c === 'x' ? 2 : 1)));
  audio.set(PARAM.padOn, state.padOn ? 1 : 0);
  audio.cmd(CMD.medley, state.medley ? 1 : 0, ...medleyMask());
}

// ---------- transport ----------
let started = false;
async function boot() {
  if (started) return audio.start();
  started = true;
  const seed = randomSeed();
  audio.onstatus = onStatus;
  audio.onerror = (err) => message(err.message);
  audio.onsystempause = () => setPlaying(false);
  audio.onsystemplay = () => setPlaying(true);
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
  audio.cmd(CMD.medley, state.medley ? 1 : 0, ...medleyMask());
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
  audio.cmd(CMD.medley, on ? 1 : 0, ...medleyMask());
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
    audio.cmd(CMD.medley, 0, ...medleyMask());
    audio.cmd(CMD.style, styleIndex(scene.genreId), randomSeed());
  }
  state.scene = scene.name;
  persist();
  syncSliders(ctx);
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
  syncSliders(ctx);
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

/** What the panel modules in ui/ get to see and call. Panels never import app.js. */
const ctx = {
  ui,
  state,
  audio,
  meta,
  STYLES,
  SOUNDS,
  GROUPS,
  ids,
  muted,
  styleIndex,
  get playing() {
    return playing;
  },
  get busy() {
    return busy;
  },
  get pausedByTimer() {
    return pausedByTimer;
  },
  set pausedByTimer(v) {
    pausedByTimer = v;
  },
  persist,
  persistSoon,
  message,
  now,
  render,
  boot,
  setPlaying,
  applyScene,
  resetSliders,
  jump,
  setMedley,
  addFavorite,
  toggleLayer,
  chooseGenre,
  toggleMedleyGenre,
  toggleGroup,
  usePreset,
  cyclePad,
  setPadOn,
  randomPad,
  clearPad,
  playFavorite,
};

function build() {
  const hero = buildPlayback(ctx);
  buildHelp(ctx);
  ui.tabsMain = createTabs(
    [
      { id: 'styles', label: 'Styles', panel: buildStyles(ctx) },
      { id: 'sounds', label: 'Sounds', panel: buildSounds(ctx) },
      { id: 'pad', label: 'Beat pad', panel: buildPad(ctx) },
      { id: 'saved', label: 'Saved', badge: state.favorites.length, panel: buildSaved(ctx) },
    ],
    { label: 'Music, sounds, beat pad and saved pieces' },
  );
  app.append(
    ui.help,
    buildTopbar(ctx),
    h(
      'div.shell',
      {},
      buildRail(ctx),
      h(
        'main',
        {},
        hero,
        h('section.panel', {}, ui.tabsMain),
      ),
    ),
  );
}

let shownSection = -1;

function render() {
  updatePlay(ctx);
  updatePlayback(ctx);
  updateStyles(ctx);
  updateRail(ctx);
  updatePad(ctx);
  updateSaved(ctx);
  renderMix(ctx);
  updateNow(ctx);
}

// the engine reports about 15 times a second: refresh the display, and the whole view when a new section begins
function onStatus(s) {
  trackPiece();
  if (s[9] !== shownSection) {
    shownSection = s[9];
    render();
  } else updateNow(ctx);
}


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
        onSearch(ctx);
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

// ---------- system media controls (taskbar flyout, lock screen, notification, headset keys) ----------
// There is no audio file, so the page tells the system what is playing and answers its buttons itself.
// Pieces heard so far, newest last: "previous" goes back to one of them (same seed = same music).
const heard = [];
let heardNow = null;
const mediaSession = navigator.mediaSession;
const artwork = location.protocol.startsWith('http') ? [{ src: new URL('icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }] : [];

function trackPiece() {
  if (!started) return;
  const p = now();
  if (p.key < 0) return;
  if (heardNow && heardNow.idx === p.idx && heardNow.seed === p.seed && heardNow.key === p.key) return;
  if (heardNow) heard.push(heardNow);
  if (heard.length > 30) heard.shift();
  heardNow = { idx: p.idx, seed: p.seed, key: p.key, mode: p.mode, bpm: p.bpm };
  if (!mediaSession) return;
  mediaSession.metadata = new MediaMetadata({
    title: STYLES[p.idx].name,
    artist: 'Focus Sounds',
    album: `${KEYS_NAMES[p.key]} ${modeName(p.mode)} · ${Math.round(p.bpm)} bpm`,
    artwork,
  });
}

function previousPiece() {
  if (state.medley) return; // a medley moves on by itself; going back would drop out of it
  const f = heard.pop();
  if (!f) return;
  heardNow = null; // the piece we leave is not put on the list again
  playFavorite({ genreId: ids[f.idx], seed: f.seed, keyPc: f.key, mode: f.mode, bpm: f.bpm });
}

if (mediaSession) {
  const actions = {
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    stop: () => setPlaying(false),
    nexttrack: jump,
    previoustrack: previousPiece,
  };
  for (const [name, fn] of Object.entries(actions)) {
    try {
      mediaSession.setActionHandler(name, fn);
    } catch {
      // an older browser without this action
    }
  }
}

build();
render();
// offline use: keep the whole build in the browser (not for the double-click file, nor for the dev server)
if (__OFFLINE__ && !import.meta.env.DEV && 'serviceWorker' in navigator && location.protocol.startsWith('http'))
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Offline cache not available', err));

window.__app = { audio, state, now, isPlaying: () => playing, ui };
