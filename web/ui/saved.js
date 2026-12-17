import { h } from './dom.js';

/** The Saved tab: the pieces kept with Save (F). */
export function buildSaved({ ui }) {
  ui.favs = h('ul.favs', {});
  return ui.favs;
}

export function updateSaved(ctx) {
  const { ui, state } = ctx;
  ui.favs.replaceChildren(
    ...(state.favorites.length
      ? state.favorites.map((f, i) =>
          h(
            'li',
            {},
            h('button.link', { onclick: () => ctx.playFavorite(f) }, h('b', {}, f.label.split(' · ')[0]), h('span.muted', {}, `${f.label.split(' · ').slice(1).join(' · ')} · #${f.seed}`)),
            h('button.link', { 'aria-label': 'Remove', onclick: () => (state.favorites.splice(i, 1), ctx.persist(), ctx.render()) }, '✕'),
          ),
        )
      : [h('li.muted', {}, 'Press F to save a piece you like.')]),
  );
  ui.tabsMain.badge('saved', state.favorites.length);
}
