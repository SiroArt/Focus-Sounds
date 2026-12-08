// Generates one stereo reverb impulse response without touching the page's main thread.
// This matches Superdough's -60 dB decay model and uses an incremental multiplier instead of
// Math.pow for every sample, then transfers the two channel arrays back without copying.
self.onmessage = ({ data }) => {
  const { job, sampleRate, duration, fade } = data;
  const totalFrames = Math.max(1, Math.round(duration * 1.5 * sampleRate));
  const decayFrames = Math.max(1, Math.round(duration * sampleRate));
  const fadeFrames = Math.min(totalFrames, Math.max(0, Math.round(fade * sampleRate)));
  const decayBase = Math.pow(1 / 1000, 1 / decayFrames);
  const channels = [new Float32Array(totalFrames), new Float32Array(totalFrames)];

  for (const channel of channels) {
    let amplitude = 1;
    for (let i = 0; i < totalFrames; i++) {
      channel[i] = (Math.random() * 2 - 1) * amplitude;
      amplitude *= decayBase;
    }
    for (let i = 0; i < fadeFrames; i++) channel[i] *= i / fadeFrames;
  }

  self.postMessage({ job, channels }, [channels[0].buffer, channels[1].buffer]);
};
