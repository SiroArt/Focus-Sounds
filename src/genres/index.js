// Every file in this folder default-exports an array of genres.
import { GROUPS } from './groups.js';

const files = import.meta.glob(['./*.js', '!./index.js', '!./groups.js'], { eager: true });
export const GENRES = Object.keys(files)
  .sort()
  .flatMap((k) => files[k].default)
  .sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));
