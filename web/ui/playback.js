import { h } from './dom.js';
import { slider } from './slider.js';
import { LAYERS, LAYER_KEYS } from './consts.js';
import { PARAM } from '../audio.js';

/** The top panel: playback buttons, the four music sliders, the layers, Reset, the noise/nature mix and the status line. */
export function buildPlayback(ctx) {
  const { ui, state, audio } = ctx;
  ui.reset = h('button.reset', { onclick: ctx.resetSliders, 'data-key': '0', title: 'Put music sliders and layers back (noise stays as it is)' }, 'Reset');
  ui.status = h('p.muted.status', { role: 'status' });
  ui.next = h('button', { onclick: ctx.jump, 'data-key': 'N' }, 'New variation');
  ui.medley = h('button', { onclick: () => ctx.setMedley(!state.medley), 'data-key': 'M' });
  ui.music = h('button', {
    'data-key': 'U',
    onclick: () => {
      state.musicOn = !state.musicOn;
      audio.set(PARAM.musicOn, state.musicOn ? 1 : 0);
      ctx.persist();
      ctx.render();
    },
  });
  ui.fav = h('button', { onclick: ctx.addFavorite, 'data-key': 'F' }, 'Save');

  ui.musicVol = slider('Music volume', state.musicVolume, (v) => {
    state.musicVolume = v;
    audio.set(PARAM.musicVolume, v);
    ctx.persistSoon();
  });
  ui.energy = slider('Energy', state.energy, (v) => {
    state.energy = v;
    audio.set(PARAM.energy, v);
    ctx.persistSoon();
  });
  ui.tempo = slider(
    'Tempo',
    state.tempo,
    (v) => {
      state.tempo = v;
      audio.set(PARAM.tempo, v);
      ctx.persistSoon();
    },
    { min: 0.75, max: 1.25 },
  );
  ui.softness = slider('Softness', state.softness, (v) => {
    state.softness = v;
    audio.set(PARAM.softness, v);
    ctx.persistSoon();
  });
  ui.softness.title = 'Takes the edge off high notes';

  ui.layers = Object.fromEntries(LAYERS.map((l, i) => [l, h('button', { onclick: () => ctx.toggleLayer(l), 'data-key': LAYER_KEYS[i].toUpperCase(), title: l === 'melody' ? 'The tune' : l === 'extra' ? 'Extra sounds: arps, banjo, shimmer' : `Turn the ${l} off or on` }, l === 'melody' ? 'lead' : l)]));
  ui.mix = h('div.mix', {});

  return h(
    'section.panel.hero',
    {},
    h('h4.eyebrow2', {}, 'Playback'),
    h('div.controls', {}, h('div.seg', {}, ui.next, ui.fav, ui.medley, ui.music)),
    h('div.slidehead', {}, h('h4', {}, 'Tuning ', h('span.muted', { style: 'text-transform:none;letter-spacing:0;font-weight:400' }, '· sliders and layers')), ui.reset),
    h('div.sliders', {}, ui.musicVol, ui.energy, ui.softness, ui.tempo),
    h('div.seg.layers.tuninglayers', {}, h('span.muted', {}, 'Layers'), Object.values(ui.layers)),
    ui.mix,
    ui.status,
  );
}

export function updatePlayback(ctx) {
  const { ui, state, STYLES, muted } = ctx;
  ui.medley.textContent = state.medley ? 'Medley: on' : 'Medley: off';
  ui.medley.classList.toggle('active', state.medley);
  ui.music.textContent = state.musicOn ? 'Music: on' : 'Music: off';
  ui.music.classList.toggle('active', state.musicOn);
  const p = ctx.now();
  const layerMask = STYLES[p.idx]?.layers ?? 31;
  LAYERS.forEach((l, i) => ui.layers[l].classList.toggle('active', !muted.has(l) && !!(layerMask & (1 << i)) && !(l === 'drums' && state.padOn)));
}

/** The noise and nature that are on, as chips; a link to the place to change them. */
export function renderMix({ ui, state, SOUNDS }) {
  const on = SOUNDS.filter((s) => (state.ambience[s.id] ?? 0) > 0.004);
  ui.mix.replaceChildren(
    h('span.muted', {}, 'Mix'),
    ...(on.length ? on.map((s) => h('span.chip', {}, s.name, h('b', {}, `${Math.round(state.ambience[s.id] * 100)}%`))) : [h('span.none', {}, 'No noise or nature')]),
    h('button.go', { onclick: () => ui.tabsMain.select('sounds', true) }, 'Edit in Sounds'),
  );
}

/** After the state changed from code (a scene, Reset): move every slider to match. */
export function syncSliders(ctx) {
  const { ui, state, SOUNDS } = ctx;
  for (const s of SOUNDS) ui.sounds[s.id].set(state.ambience[s.id] ?? 0);
  ui.energy.set(state.energy);
  ui.musicVol.set(state.musicVolume);
  ui.tempo.set(state.tempo);
  ui.softness.set(state.softness);
  ui.ambVol.set(state.ambienceVolume);
  renderMix(ctx);
}
