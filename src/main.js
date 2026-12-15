import './ui/style.css';
import { h } from './ui/dom.js';
import { load, save } from './ui/store.js';
import { GENRES } from './genres/index.js';
import { GROUPS } from './genres/groups.js';
import { Conductor } from './engine/conductor.js';
import { Ambience, SOUNDS } from './engine/noise.js';
import { generateInWorker } from './engine/noise-client.js';
import { LAYERS, createPiece, pieceSource, compileSource } from './engine/piece.js';
import { drums } from './engine/compose.js';
import { NAMES } from './engine/theory.js';
import { randomSeed } from './engine/rng.js';
import * as player from './engine/player.js';
import { audioWatchLog, noteAudioEvent, startAudioWatch } from './engine/audio-watch.js';
import { applyAudioProfile, debugSettings, saveDebugSettings } from './engine/debug-settings.js';
import { installDebugPanel } from './ui/debug-panel.js';
import { createTimer } from './ui/timer.js';

if (import.meta.env.DEV || import.meta.env.VITE_TEST_HOOKS === 'true') await import('./test-hooks.js');

const PAD_ROWS = [
  ['kick', 'Kick'],
  ['snare', 'Snare'],
  ['clap', 'Clap'],
  ['hat', 'Hat'],
  ['openHat', 'Open hat'],
  ['rim', 'Rim'],
  ['tom', 'Tom'],
];
const LAYER_KEYS = ['q', 'w', 'e', 'r', 't'];
const emptyPad = () => Object.fromEntries(PAD_ROWS.map(([id]) => [id, '.'.repeat(16)]));
const byGroup = (list) => [...new Set(list.map((x) => x.group))].map((g) => [g, list.filter((x) => x.group === g)]);

const ids = GENRES.map((g) => g.id);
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
if (!ids.includes(state.genreId)) state.genreId = ids[0];
state.medleyGenres = state.medleyGenres.filter((id) => ids.includes(id));
if (!state.medleyGenres.length) state.medleyGenres = [...ids];
state.pad = { ...emptyPad(), ...state.pad };

const conductor = new Conductor(GENRES);
Object.assign(conductor.settings, {
  genreId: state.genreId,
  medley: state.medley,
  medleyGenres: state.medleyGenres,
  energy: state.energy,
  tempo: state.tempo,
  softness: state.softness,
});
player.setSoftness(state.softness);
conductor.reset(randomSeed());
conductor.onPattern = (pattern, piece) => player.preparePattern(pattern, piece.bars).catch((err) => console.warn('Audio preparation failed', err));
conductor.prewarm(conductor.sections[0]);

const ambience = new Ambience(player.audioContext, generateInWorker, player.outputBus, undefined, Number.isFinite(Number(debugSettings.ambienceLimit)) ? Number(debugSettings.ambienceLimit) : 12);
ambience.masterLevel = state.ambienceVolume;
ambience.levels = { ...state.ambience };

let playing = false;
let custom = false; // true while the user's own code is playing
let busy = false;
let pausedByTimer = false;
let customCode = ''; // last code that ran, so resume never picks up half-typed edits
let queued = null; // section the user asked for that has not started yet
let shownSection = conductor.sections[0];
let shownBars = -1;
let shownBar = -2;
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
const debugParam = typeof location === 'object' ? (new URLSearchParams(location.search).get('debug') ?? '').toLowerCase() : '';
if (debugParam.includes('probe') || debugParam.includes('all')) debugSettings.probe = true;
if (debugParam.includes('title') || debugParam.includes('all')) debugSettings.titleChannel = true;
if (debugParam.includes('beacon') || debugParam.includes('all')) debugSettings.beaconUrl ||= 'http://127.0.0.1:8766/';
if (debugParam) saveDebugSettings();
const debugEnabled = debugParam.includes('audio') || debugParam.includes('ui') || debugParam.includes('probe') || debugSettings.probe || debugSettings.titleChannel || Boolean(debugSettings.beaconUrl);
let stopAudioWatch;
function startDebugWatch() {
  if (!debugEnabled || stopAudioWatch || !player.audioContextIfReady()) return;
  stopAudioWatch = startAudioWatch(
    player.audioContextIfReady,
    () => ({ ...player.audioRouteStats(), ...player.reverbCacheStats(), ...player.schedulerStats(), noiseBytes: ambience.cacheBytes }),
    player.workerTimers(),
  );
}

// ---------- transport ----------
async function startMusic() {
  if (!state.musicOn) return player.stop();
  if (custom) return runCode(customCode);
  queued = null;
  conductor.restart(shownSection);
  conductor.preparePatterns();
  conductor.prewarm(conductor.sections[0]);
  await player.play(conductor.pattern());
  if (!state.musicOn) player.stop();
}

async function setPlaying(on) {
  // diagnostics only: who asked? (key, button, mediaSession, timer ...)
  if (debugEnabled && on !== playing) noteAudioEvent({ ev: 'setPlaying', on, busy, caller: (new Error().stack ?? '').split('\n').slice(2, 4).map((l) => l.trim().slice(0, 90)).join(' < ') });
  if (busy || on === playing) return;
  busy = true;
  try {
    if (on) {
      pausedByTimer = false;
      await player.initPlayer();
      player.setMusicVolume(state.musicVolume);
      ambience.start();
      await startMusic();
      conductor.preparePatterns();
      conductor.prewarm(shownSection);
      startDebugWatch();
    } else {
      // paused before the requested change reached its bar line: resume with the new choice
      if (queued && player.currentCycle() < queued.start) shownSection = queued;
      queued = null;
      player.stop();
      ambience.stop();
    }
    playing = on;
    if (navigator.mediaSession) navigator.mediaSession.playbackState = on ? 'playing' : 'paused';
  } catch (err) {
    message(`Audio could not start: ${err.message}`);
  } finally {
    busy = false;
    render();
  }
}

/** Switch to a new section from the next bar (or immediately prepare it when stopped). */
function jump(opts = {}) {
  const wasCustom = custom;
  custom = false;
  if (playing && player.isPlaying()) {
    // not before what the scheduler has already sent, or the new section loses its downbeat
    // one extra bar, so the old music fades out (see Conductor.blend) instead of being cut
    conductor.replaceFrom(Math.max(player.currentCycle() + 0.1, player.scheduledUntil()) + 1, opts);
    queued = conductor.sections[conductor.sections.length - 1];
    if (wasCustom) player.play(conductor.pattern()); // the scheduler still holds the user's code
  } else {
    const genre = conductor.byId[opts.genreId ?? conductor.settings.genreId];
    const piece = opts.piece ?? createPiece(genre, opts.seed ?? randomSeed(), { energy: state.energy });
    conductor.restart({ piece, length: piece.bars * 4, streak: 1 });
    shownSection = conductor.sections[0];
    if (playing) startMusic();
  }
  conductor.prewarm(conductor.sections[conductor.sections.length - 1]);
  render();
}

function chooseGenre(id) {
  state.genreId = conductor.settings.genreId = id;
  if (state.medley && !state.medleyCustom) setMedleyGenres(presetFor(id));
  else if (state.medley && !state.medleyGenres.includes(id)) toggleMedleyGenre(id);
  persist();
  jump({ genreId: id });
}

// Sensible default for the medley: the current style's group and its neighbours in the group order.
function presetFor(id) {
  const g = GENRES.find((x) => x.id === id)?.group;
  const at = GROUPS.indexOf(g);
  return ids.filter((x) => Math.abs(GROUPS.indexOf(GENRES.find((y) => y.id === x).group) - at) <= 1);
}

function setMedleyGenres(list) {
  const set = new Set(list);
  if (!set.size) return;
  state.medleyGenres = conductor.settings.medleyGenres = ids.filter((x) => set.has(x));
}

function usePreset() {
  state.medleyCustom = false;
  setMedleyGenres(presetFor(state.genreId));
  persist();
  render();
}

function toggleGroup(group) {
  const members = GENRES.filter((g) => g.group === group).map((g) => g.id);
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
  state.medley = conductor.settings.medley = on;
  if (on && !state.medleyCustom) setMedleyGenres(presetFor(state.genreId));
  conductor.invalidate();
  conductor.prewarm(shownSection);
  persist();
  render();
}

function toggleMedleyGenre(id) {
  const set = new Set(state.medleyGenres);
  if (set.has(id)) set.delete(id);
  else set.add(id);
  if (!set.size) set.add(id);
  state.medleyCustom = true;
  state.medleyGenres = conductor.settings.medleyGenres = ids.filter((x) => set.has(x));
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
  for (const s of SOUNDS) {
    const v = scene.ambience[s.id] ?? 0;
    ambience.setLevel(s.id, v);
    state.ambience[s.id] = v;
  }
  if (scene.energy !== undefined) state.energy = conductor.settings.energy = scene.energy;
  state.musicOn = scene.musicOn;
  if (scene.genreId && ids.includes(scene.genreId)) {
    state.genreId = conductor.settings.genreId = scene.genreId;
    state.medley = conductor.settings.medley = false;
    jump({ genreId: scene.genreId });
  }
  state.scene = scene.name;
  persist();
  syncSliders();
  if (!playing) await setPlaying(true);
  else if (!state.musicOn) player.stop();
  else if (!player.isPlaying()) await startMusic();
  render();
}

/** Undo accidental moves on the music side. Noise and nature are left exactly as they are. */
function resetSliders() {
  const scene = SCENES.find((s) => s.name === state.scene);
  state.musicVolume = 0.65;
  state.tempo = conductor.settings.tempo = 1;
  state.softness = conductor.settings.softness = 0.3;
  player.setSoftness(0.3);
  state.energy = conductor.settings.energy = scene?.energy ?? 0.45;
  conductor.muted.clear();
  state.padOn = false;
  applyPad();
  conductor.retune();
  conductor.prewarm(shownSection);
  if (playing) player.setMusicVolume(state.musicVolume);
  syncSliders();
  persist();
  render();
  message('Sliders reset.');
}

// ---------- favourites ----------
function addFavorite() {
  const p = shownSection.piece;
  if (state.favorites.some((f) => f.genreId === p.genreId && f.seed === p.seed && f.keyPc === p.keyPc)) return;
  const { genreId, seed, keyPc, mode, bpm, energy, label } = p;
  state.favorites = [{ genreId, seed, keyPc, mode, bpm, energy, label }, ...state.favorites].slice(0, 40);
  persist();
  render();
}

function playFavorite(f) {
  if (!ids.includes(f.genreId)) return;
  const piece = createPiece(conductor.byId[f.genreId], f.seed, f);
  state.genreId = conductor.settings.genreId = f.genreId;
  setMedley(false);
  state.musicOn = true;
  jump({ piece, seed: f.seed, genreId: f.genreId });
  persist();
  render();
}

// ---------- beat pad ----------
function padCode() {
  const parts = PAD_ROWS.map(([id]) => drums[id](state.pad[id])).filter(Boolean);
  return parts.length ? `stack(${parts.join(', ')})` : null;
}
function applyPad() {
  // an empty grid must never silence the drums: switch the pad off and give the style its own back
  const code = padCode();
  if (!code) state.padOn = false;
  conductor.drumOverride = state.padOn ? code : null;
  conductor.invalidate();
  conductor.prewarm(shownSection);
  persist();
}
function cyclePad(row, step) {
  const g = [...state.pad[row]];
  g[step] = g[step] === '.' ? 'x' : g[step] === 'x' ? 'o' : '.';
  state.pad[row] = g.join('');
  state.padOn = true;
  applyPad();
  render();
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
  state.padOn = true;
  applyPad();
  render();
}

// ---------- code editor ----------
async function runCode(source = ui.code.value) {
  try {
    const pattern = compileSource(source);
    pattern.queryArc(0, 1); // surface errors now rather than inside the scheduler
    await player.initPlayer();
    player.setMusicVolume(state.musicVolume);
    custom = true;
    customCode = source;
    state.musicOn = true;
    await player.play(pattern);
    startDebugWatch();
    if (!playing) {
      ambience.start();
      playing = true;
      if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
    }
    ui.codeMsg.textContent = 'Playing your code.';
  } catch (err) {
    ui.codeMsg.textContent = `Error: ${err.message}`;
  }
  render();
}

/** Put what is actually playing into the editor: tempo and beat-pad drums included. */
function loadCode() {
  const p = shownSection.piece;
  const layers = conductor.drumOverride ? { ...p.layers, drums: conductor.drumOverride } : p.layers;
  const muted = new Set(conductor.muted);
  if (conductor.drumOverride) muted.delete('drums');
  ui.code.value = pieceSource({ ...p, layers }, muted, state.tempo);
}

// ---------- view ----------
const ui = {};
const message = (text) => (ui.status.textContent = text);

function slider(label, value, oninput, { min = 0, max = 1, step = 0.01, format } = {}) {
  const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': label });
  input.value = value;
  const out = h('output', {});
  const show = () => (out.textContent = format ? format(+input.value) : `${Math.round(+input.value * 100)}%`);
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
  ui.sub = h('p.sub', {});
  ui.bars = h('div.bars', {});
  ui.status = h('p.status', { role: 'status' });
  ui.next = h('button', { onclick: () => jump(), 'data-key': 'N' }, 'New variation');
  ui.medley = h('button', { onclick: () => setMedley(!state.medley), 'data-key': 'M' });
  ui.music = h('button', {
    'data-key': 'U',
    onclick: () => {
      state.musicOn = !state.musicOn;
      persist();
      if (playing) state.musicOn ? startMusic() : player.stop();
      render();
    },
  });
  ui.fav = h('button', { onclick: addFavorite, 'data-key': 'F' }, 'Save');

  ui.musicVol = slider('Music volume', state.musicVolume, (v) => {
    state.musicVolume = v;
    if (playing) player.setMusicVolume(v);
    persistSoon();
  });
  let retuneTimer;
  ui.energy = slider('Energy', state.energy, (v) => {
    state.energy = conductor.settings.energy = v;
    clearTimeout(retuneTimer);
    retuneTimer = setTimeout(() => (conductor.retune(), conductor.prewarm(shownSection), persist(), render()), 150);
  });
  let tempoTimer;
  ui.tempo = slider(
    'Tempo',
    state.tempo,
    (v) => {
      state.tempo = conductor.settings.tempo = v;
      clearTimeout(tempoTimer);
      tempoTimer = setTimeout(() => (conductor.invalidate(), conductor.prewarm(shownSection)), 150);
      persistSoon();
    },
    { min: 0.75, max: 1.25 },
  );

  ui.softness = slider('Softness', state.softness, (v) => {
    state.softness = conductor.settings.softness = v;
    player.setSoftness(v);
    persistSoon();
  });
  ui.softness.title = 'Takes the edge off high notes';

  ui.layers = Object.fromEntries(
    LAYERS.map((l) => [
      l,
      h(
        'button',
        { onclick: () => toggleLayer(l), 'data-key': LAYER_KEYS[LAYERS.indexOf(l)].toUpperCase() },
        l,
      ),
    ]),
  );

  ui.genres = {};
  ui.groups = {};
  const genreList = byGroup(GENRES).map(([group, list]) =>
    h(
      'div.group',
      {},
      h(
        'h4',
        {},
        (ui.groups[group] = h('input', { type: 'checkbox', title: 'Include the whole group in the medley', onchange: () => toggleGroup(group) })),
        group,
      ),
      h(
        'div.cards',
        {},
        list.map((g) => {
          const include = h('input', { type: 'checkbox', title: 'Include in medley', onchange: () => toggleMedleyGenre(g.id) });
          const card = h('button.card', { onclick: () => chooseGenre(g.id), title: g.blurb }, g.name);
          ui.genres[g.id] = { card, include };
          return h('div.cardwrap', {}, card, include);
        }),
      ),
    ),
  );

  ui.sounds = {};
  const mixer = byGroup(SOUNDS).map(([group, list]) =>
    h(
      'div',
      {},
      h('h4', {}, group),
      list.map((s) => {
        const el = slider(s.name, state.ambience[s.id] ?? 0, (v) => {
          state.ambience[s.id] = v;
          ambience.setLevel(s.id, v);
          persistSoon();
        });
        if (s.hint) el.title = s.hint;
        ui.sounds[s.id] = el;
        return el;
      }),
    ),
  );
  ui.ambVol = slider('All ambience', state.ambienceVolume, (v) => {
    state.ambienceVolume = v;
    ambience.setMaster(v); // also while paused
    persistSoon();
  });

  ui.favs = h('ul.favs', {});

  ui.padCells = {};
  const padGrid = h(
    'div.pad',
    {},
    PAD_ROWS.map(([id, label]) =>
      h(
        'div.padrow',
        {},
        h('span', {}, label),
        (ui.padCells[id] = Array.from({ length: 16 }, (_, i) =>
          h('button.cell', { onclick: () => cyclePad(id, i), 'aria-label': `${label} step ${i + 1}` }),
        )),
      ),
    ),
  );
  // Light mode: single-oscillator saws and shorter rooms. Lower quality, much less CPU. A device setting, so Reset never touches it.
  ui.light = h('button', {
    'data-key': 'Z',
    title: 'Lower sound quality, much less CPU. Try it if the music crackles or distorts.',
    onclick: () => {
      applyAudioProfile(debugSettings.resolvedAudioProfile === 'light' ? 'auto' : 'light');
      conductor.invalidate();
      conductor.prewarm(shownSection);
      render();
    },
  });
  ui.padOn = h('button', {
    'data-key': 'P',
    onclick: () => {
      state.padOn = !state.padOn;
      applyPad();
      render();
    },
  });

  ui.code = h('textarea', { rows: 14, spellcheck: 'false', 'aria-label': 'Strudel code' });
  ui.codeMsg = h('p.status', {}, 'Load the current piece, change anything, press Run.');
  const codeBox = (ui.codeBox = h(
    'details.panel',
    {},
    h('summary', {}, 'Strudel code (V)'),
    h(
      'div.row',
      {},
      h('button', { onclick: loadCode }, 'Load current piece'),
      h('button', { onclick: () => runCode() }, 'Run my code'),
      h('button', { onclick: () => (jump({ genreId: state.genreId }), (ui.codeMsg.textContent = 'Back on autopilot.')) }, 'Back to autopilot'),
      h('button', { onclick: () => navigator.clipboard?.writeText(ui.code.value) }, 'Copy'),
    ),
    ui.code,
    ui.codeMsg,
  ));

  ui.help = h(
    'dialog',
    {},
    h('h3', {}, 'Keyboard controls'),
    h('table', {}, HELP.map(([k, what]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, what)))),
    h('button', { onclick: () => ui.help.close() }, 'Close'),
  );
  document.getElementById('app').append(
    ui.help,
    h(
      'header',
      {},
      h('h1', {}, 'Focus Sounds'),
      h('p', {}, 'Music and noise made live on this computer. No streams, no audio files.'),
    ),
    h('section.scenes', {}, SCENES.map((s, i) => h('button', { onclick: () => applyScene(s), 'data-key': String(i + 1) }, s.name))),
    h(
      'section.panel.now',
      {},
      h('div.nowtop', {}, ui.play, ui.reset, h('div', {}, ui.title, ui.sub)),
      ui.bars,
      h('div.row', {}, ui.next, ui.medley, ui.music, ui.fav),
      h('div.sliders', {}, ui.musicVol, ui.softness, ui.energy, ui.tempo),
      h('div.row', {}, h('span.muted', {}, 'Layers'), Object.values(ui.layers), ui.light),
      ui.status,
    ),
    h(
      'div.tools',
      {},
        h(
          'details.panel',
          {},
          h('summary', {}, 'Beat pad'),
          h(
            'div.row',
            {},
            ui.padOn,
            h('button', { onclick: randomPad, 'data-key': 'B' }, 'Random beat'),
            h(
              'button',
              {
                onclick: () => {
                  state.pad = emptyPad();
                  state.padOn = false;
                  applyPad();
                  render();
                },
              },
              'Clear',
            ),
          ),
          padGrid,
          h('p.muted', {}, 'Click a step: loud, soft, off. Your beat replaces the drums of whatever is playing.'),
        ),
        codeBox,
    ),
    h(
      'main',
      {},
      h(
        'div.left',
        {},
        h('section.panel', {}, h('h3', {}, 'Music'), h('p.muted', {}, 'With Medley on, the tick boxes choose which styles it uses; a group box ticks all of its styles.'), (ui.preset = h('button', { onclick: usePreset, title: "The current style's group and the groups next to it" }, 'Similar to current style')), genreList),
      ),
      h(
        'div.right',
        {},
        h('section.panel', {}, h('h3', {}, 'Noise & nature'), ui.ambVol, mixer),
        (ui.timer = createTimer({
          pauseSound: state.timerPause,
          setPauseSound: (on) => ((state.timerPause = on), persist()),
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
        })),
        h('section.panel', {}, h('h3', {}, 'Saved pieces'), ui.favs),
      ),
    ),
    h(
      'footer',
      {},
      'Press H for all keyboard controls. Built with ',
      h('a', { href: 'https://strudel.cc/' }, 'Strudel'),
      '. ',
      h('a', { href: 'https://github.com/SiroArt/Focus-Sounds' }, 'Source code on GitHub'),
      ' · ',
      h('a', { href: 'https://github.com/SiroArt/Focus-Sounds/blob/main/LICENSE' }, 'AGPL-3.0-or-later'),
      '.',
      h('span.version', { title: `Focus Sounds ${__APP_VERSION__} (build ${__APP_COMMIT__})` }, `v${__APP_VERSION__}`),
    ),
  );
}

function syncSliders() {
  for (const s of SOUNDS) ui.sounds[s.id].set(state.ambience[s.id] ?? 0);
  ui.energy.set(state.energy);
  ui.musicVol.set(state.musicVolume);
  ui.tempo.set(state.tempo);
  ui.softness.set(state.softness);
  ui.ambVol.set(state.ambienceVolume);
}

/** The section the user asked for, while the old one is still fading out. */
const upcoming = () => (playing && !custom && queued && queued.start > player.currentCycle() ? queued : null);

const setDisplayedText = (node, value) => {
  if (node.textContent !== value) node.textContent = value;
};

function renderNow() {
  const p = shownSection.piece;
  const next = upcoming();
  setDisplayedText(ui.title, custom ? 'Your own code' : state.musicOn ? p.genreName : 'Ambience only');
  setDisplayedText(
    ui.sub,
    custom || !state.musicOn
      ? ''
      : `${NAMES[p.keyPc].toUpperCase()} ${p.mode} · ${Math.round(p.bpm * state.tempo)} bpm · seed ${p.seed}${state.padOn ? ' · drums from your beat pad (P)' : ''}${next ? ` · changing to ${next.piece.genreName}` : ''}`,
  );
  const cycle = Math.floor(player.currentCycle());
  const local = playing && state.musicOn && !custom ? cycle - shownSection.start : -1;
  const count = custom || !state.musicOn ? 0 : p.bars;
  if (shownBars !== count) {
    ui.bars.replaceChildren(...Array.from({ length: count }, () => h('i', {})));
    shownBars = count;
    shownBar = -2;
  }
  const active = local >= 0 ? local % p.bars : -1;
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
  for (const l of LAYERS) ui.layers[l].classList.toggle('active', !conductor.muted.has(l) && !!shownSection.piece.layers[l] && !(l === 'drums' && state.padOn));
  const currentId = (upcoming() ?? shownSection).piece.genreId;
  for (const [id, { card, include }] of Object.entries(ui.genres)) {
    card.classList.toggle('active', id === currentId && state.musicOn && !custom);
    include.checked = state.medleyGenres.includes(id);
    include.hidden = !state.medley;
  }
  for (const [group, box] of Object.entries(ui.groups)) {
    const on = GENRES.filter((g) => g.group === group).map((g) => state.medleyGenres.includes(g.id));
    box.checked = on.every(Boolean);
    box.indeterminate = !box.checked && on.some(Boolean);
    box.hidden = !state.medley;
  }
  ui.preset.hidden = !state.medley;
  for (const [id] of PAD_ROWS) {
    ui.padCells[id].forEach((cell, i) => (cell.dataset.v = state.pad[id][i]));
  }
  ui.light.textContent = debugSettings.resolvedAudioProfile === 'light' ? 'Light mode: on' : 'Light mode: off';
  ui.light.classList.toggle('active', debugSettings.resolvedAudioProfile === 'light');
  ui.padOn.textContent = state.padOn ? 'My drums: on' : 'My drums: off';
  ui.padOn.classList.toggle('active', state.padOn);
  ui.favs.replaceChildren(
    ...(state.favorites.length
      ? state.favorites.map((f, i) =>
          h(
            'li',
            {},
            h('button.link', { onclick: () => playFavorite(f) }, `${f.label} · #${f.seed}`),
            h(
              'button.link',
              {
                'aria-label': 'Remove',
                onclick: () => {
                  state.favorites.splice(i, 1);
                  persist();
                  render();
                },
              },
              '✕',
            ),
          ),
        )
      : [h('li.muted', {}, 'Press F to save a piece you like.')]),
  );
  renderNow();
}

// follow the conductor: update the display when a new section starts
setInterval(() => {
  if (!playing || !player.isPlaying() || custom) return;
  conductor.prepare(Math.floor(player.currentCycle()));
  const section = conductor.sectionAt(Math.floor(player.currentCycle()));
  if (section !== shownSection) {
    shownSection = section;
    render();
  } else renderNow();
}, 200);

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
  ['V', 'Show / hide Strudel code'],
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
  conductor.muted.has(layer) ? conductor.muted.delete(layer) : conductor.muted.add(layer);
  render();
}

/** Move a slider from the keyboard, running the same handler as the mouse. */
function nudge(control, delta) {
  const input = control.input;
  input.value = Number(input.value) + delta;
  input.dispatchEvent(new Event('input'));
}

function stepStyle(direction) {
  const i = ids.indexOf(state.medley ? (upcoming() ?? shownSection).piece.genreId : state.genreId);
  chooseGenre(ids[(i + direction + ids.length) % ids.length]);
}

const click = (selector) => document.querySelector(selector)?.click();

const KEYS = {
  n: () => jump(),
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
  v: () => (ui.codeBox.open = !ui.codeBox.open),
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

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const key = e.key.toLowerCase();
  const target = e.target;
  if (target.matches('textarea, input[type=text], input[type=number]')) {
    if (key === 'escape') target.blur();
    return;
  }
  // a focused slider keeps its own arrow keys
  if (target.matches('input[type=range]') && key.startsWith('arrow')) return;
  if (key === 'escape') return target.blur?.();
  if (ui.help.open && key !== 'h') return;
  if (key === ' ') {
    if (target.matches('summary, input[type=checkbox]')) return;
    e.preventDefault(); // Space is always play/pause, also while a button has focus
    if (!e.repeat) setPlaying(!playing);
  } else if (KEYS[key] || key === '?') {
    e.preventDefault();
    (KEYS[key] ?? KEYS.h)();
  }
});

if (navigator.mediaSession) {
  navigator.mediaSession.setActionHandler('play', () => setPlaying(true));
  navigator.mediaSession.setActionHandler('pause', () => setPlaying(false));
  navigator.mediaSession.setActionHandler('nexttrack', () => jump());
}

build();
applyPad();
render();
if (debugEnabled) {
  installDebugPanel({
    player,
    ambience,
    conductor,
    isPlaying: () => playing,
    setPlaying,
    getAudioLogs: audioWatchLog,
    getShownSection: () => shownSection,
  });
}
// offline use: keep the whole build in the browser (not for the double-click file, nor for the dev server)
if (__OFFLINE__ && !import.meta.env.DEV && 'serviceWorker' in navigator && location.protocol.startsWith('http'))
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Offline cache not available', err));

window.__app = { conductor, state, player, ambience, isPlaying: () => playing, audioLogs: audioWatchLog };
