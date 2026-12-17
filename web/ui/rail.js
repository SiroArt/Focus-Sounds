import { h } from './dom.js';
import { createTimer } from './timer.js';
import { workerTimers } from '../audio.js';

// one click set-ups
export const SCENES = [
  { name: 'Block out calls', genreId: 'lofi', ambience: { speech: 0.7, brown: 0.35 }, energy: 0.35, musicOn: true },
  { name: 'Deep work', genreId: 'ambient', ambience: { brown: 0.55 }, energy: 0.3, musicOn: true },
  { name: 'At the sea', genreId: 'ambient', ambience: { ocean: 0.85, wind: 0.2 }, energy: 0.2, musicOn: true },
  { name: 'Rainy desk', genreId: 'lofi', ambience: { rain: 0.7, fire: 0.45 }, energy: 0.4, musicOn: true },
  { name: 'Forest, no music', ambience: { stream: 0.7, birds: 0.6, wind: 0.25 }, musicOn: false },
  { name: 'Night shift', genreId: 'ambient', ambience: { crickets: 0.6, fire: 0.5, brown: 0.3 }, energy: 0.25, musicOn: true },
  { name: 'Momentum', genreId: 'retrowave', ambience: { pink: 0.3 }, energy: 0.7, musicOn: true },
  { name: 'Just noise', ambience: { speech: 0.75, pink: 0.45 }, musicOn: false },
];

/** The left rail: scenes, the focus timer and the footer. */
export function buildRail(ctx) {
  const { ui, state, audio } = ctx;
  ui.scenes = {};
  ui.timer = createTimer({
    pauseSound: state.timerPause,
    setPauseSound: (on) => ((state.timerPause = on), ctx.persist()),
    clock: workerTimers(),
    chime: () => audio.chime(),
    wake: () => ctx.boot().catch(() => {}),
    onFinish: async () => {
      while (ctx.busy) await new Promise((r) => setTimeout(r, 100));
      if (!ctx.playing) return;
      await ctx.setPlaying(false);
      ctx.pausedByTimer = true;
    },
    onStart: (phase) => {
      // a break stays quiet; the next focus phase brings the sound back
      if (phase === 'Focus' && ctx.pausedByTimer) ctx.setPlaying(true);
    },
  });
  return h(
    'aside.rail',
    {},
    h('h4', { style: 'padding:0 10px' }, 'Scenes'),
    h('nav.vlist', { 'aria-label': 'Scenes' }, SCENES.map((s, i) => (ui.scenes[s.name] = h('button', { onclick: () => ctx.applyScene(s), 'data-key': String(i + 1) }, h('span', {}, s.name))))),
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
  );
}

export function updateRail({ ui, state }) {
  for (const [name, btn] of Object.entries(ui.scenes)) btn.classList.toggle('active', state.scene === name);
}
