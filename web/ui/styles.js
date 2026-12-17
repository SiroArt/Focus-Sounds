import { h } from './dom.js';
import { createTabs } from './tabs.js';
import { byGroup } from './consts.js';

/** The Styles tab: search, the group chips and the style cards with their medley tick boxes. */
export function buildStyles(ctx) {
  const { ui, STYLES } = ctx;
  ui.genres = {};
  ui.groups = {};
  const makeCard = (g) => {
    const include = h('input', { type: 'checkbox', title: 'Include in medley', 'aria-label': `Include ${g.name} in medley`, onchange: () => ctx.toggleMedleyGenre(g.id) });
    const card = h('button.card', { onclick: () => ctx.chooseGenre(g.id), title: g.blurb }, h('b', {}, g.name), h('small', {}, g.blurb));
    ui.genres[g.id] = { card, include };
    return h('div.cardwrap', {}, card, include);
  };
  ui.groupTabs = createTabs(
    byGroup(STYLES).map(([group, list]) => ({
      id: group,
      label: group,
      badge: list.length,
      panel: [
        h('label.grouptick.muted', {}, (ui.groups[group] = h('input', { type: 'checkbox', onchange: () => ctx.toggleGroup(group) })), `Include all ${list.length} styles in Medley`),
        h('div.cards', {}, list.map(makeCard)),
      ],
    })),
    { chips: true, label: 'Style groups' },
  );
  // search: results fill the same grid cell as the groups, so the page never changes height
  ui.hits = h('div.tp.hitsp', {});
  ui.groupTabs.append(ui.hits);
  ui.search = h('input', { type: 'search', placeholder: `Search ${STYLES.length} styles`, 'aria-label': 'Search styles', oninput: () => onSearch(ctx) });
  ui.hitButtons = {};
  return h(
    'div',
    {},
    h(
      'div.stylehead',
      {},
      h('label.search', {}, h('span.muted', {}, 'Find'), ui.search),
      (ui.preset = h('button', { onclick: ctx.usePreset, title: "The current style's group and the groups next to it" }, 'Similar to current style')),
    ),
    h('p.muted.hint', {}, 'The tick boxes choose which styles Medley may use. A group box ticks all of its styles.'),
    ui.groupTabs,
  );
}

export function onSearch(ctx) {
  const { ui, STYLES } = ctx;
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
          found.map((g) => (ui.hitButtons[g.id] = h('button.hit', { onclick: () => ctx.chooseGenre(g.id), title: g.blurb }, h('b', {}, g.name), h('small', {}, `${g.group} · ${g.blurb}`)))),
        )
      : h('p.muted.nohits', {}, 'No style matches.'),
  );
  ctx.render();
}

export function updateStyles(ctx) {
  const { ui, state, STYLES, ids } = ctx;
  const p = ctx.now();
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
}
