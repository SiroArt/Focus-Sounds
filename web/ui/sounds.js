import { h } from './dom.js';
import { slider } from './slider.js';
import { byGroup } from './consts.js';
import { PARAM } from '../audio.js';
import { renderMix } from './playback.js';

/** The Sounds tab: the master ambience slider and one slider per noise and nature sound. */
export function buildSounds(ctx) {
  const { ui, state, audio, SOUNDS } = ctx;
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
          ctx.persistSoon();
          renderMix(ctx);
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
    ctx.persistSoon();
  });
  return h('div.sounds', {}, h('div.soundtop', {}, ui.ambVol), h('div.two', {}, columns), h('p.muted.hint', {}, 'Reset never touches noise or nature.'));
}
