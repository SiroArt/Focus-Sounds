// A tab widget: tablist, tabs and panels with the roles and keys a screen reader expects.
// All panels sit in one grid cell (see style.css), so the group is as tall as its tallest panel and nothing moves when
// the tab changes.
import { h } from './dom.js';

let uid = 0;
/**
 * items: [{ id, label, badge?, panel }]. Returns the element, with .select(id), .current() and .tabs[id] (the tab buttons).
 */
export function createTabs(items, { chips = false, label = '', onselect } = {}) {
  const base = `tabs${++uid}`;
  let current = items[0].id;
  const tabs = {};
  const panels = {};
  const bar = h('div.tabbar', { role: 'tablist', 'aria-label': label });
  const root = h('div.tabs' + (chips ? '.chips' : ''), {}, bar);
  const apply = () => {
    for (const it of items) {
      const on = it.id === current;
      tabs[it.id].setAttribute('aria-selected', String(on));
      tabs[it.id].tabIndex = on ? 0 : -1;
      panels[it.id].classList.toggle('on', on);
    }
  };
  const select = (id, focus = false) => {
    if (!tabs[id]) return;
    current = id;
    apply();
    if (focus) tabs[id].focus();
    onselect?.(id);
  };
  items.forEach((it, k) => {
    const tab = h('button', { role: 'tab', id: `${base}-t${k}`, 'aria-controls': `${base}-p${k}`, onclick: () => select(it.id) }, it.label, it.badge === undefined ? null : (it.badgeEl = h('em', {}, String(it.badge))));
    tab.addEventListener('keydown', (e) => {
      const at = items.findIndex((x) => x.id === it.id);
      const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: items.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      e.stopPropagation(); // the page's own arrow keys (volume) stay out of it
      select(items[(to + items.length) % items.length].id, true);
    });
    tabs[it.id] = tab;
    bar.append(tab);
    const panel = h('div.tp', { role: 'tabpanel', id: `${base}-p${k}`, 'aria-labelledby': `${base}-t${k}` }, it.panel);
    panels[it.id] = panel;
    root.append(panel);
  });
  apply();
  root.select = select;
  root.current = () => current;
  root.tabs = tabs;
  root.panels = panels;
  root.badge = (id, n) => {
    const it = items.find((x) => x.id === id);
    if (it?.badgeEl) it.badgeEl.textContent = String(n);
  };
  return root;
}
