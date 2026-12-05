// Generates ambience loops off the main thread, so switching a sound on never stutters the music.
// "inline" keeps the worker inside the page, which the double-click single-file build needs.
import NoiseWorker from './noise.worker.js?worker&inline';

let worker;
let jobs = 0;
const waiting = new Map();

export function generateInWorker(id, sampleRate) {
  return new Promise((resolve, reject) => {
    if (!worker) {
      worker = new NoiseWorker();
      worker.onmessage = ({ data }) => (waiting.get(data.job)?.resolve(data.channels), waiting.delete(data.job));
      worker.onerror = () => (waiting.forEach((w) => w.reject(new Error('noise worker failed'))), waiting.clear());
    }
    waiting.set(++jobs, { resolve, reject });
    worker.postMessage({ job: jobs, id, sampleRate });
  });
}
