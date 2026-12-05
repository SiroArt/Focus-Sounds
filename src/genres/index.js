// Every file in this folder default-exports an array of genres.
const files = import.meta.glob(['./*.js', '!./index.js'], { eager: true });
const ORDER = ['Focus', 'Electronic', 'Classical', 'Retro', 'Game'];
export const GENRES = Object.keys(files)
  .sort()
  .flatMap((k) => files[k].default)
  .sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group));
