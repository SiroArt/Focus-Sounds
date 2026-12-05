import { SOUNDS, makeChannels } from './noise.js';

onmessage = ({ data: { job, id, sampleRate } }) => {
  const channels = makeChannels(SOUNDS.find((s) => s.id === id), sampleRate);
  postMessage({ job, channels }, channels.map((c) => c.buffer));
};
