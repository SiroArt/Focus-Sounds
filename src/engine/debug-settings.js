// Runtime settings for the on-device diagnostic build. They are intentionally separate from the
// user's normal Focus Sounds state so experiments never accidentally become defaults.
const KEY = 'focus-sounds-debug-settings-v1';

const defaults = {
  audioProfile: 'auto', // auto | full | balanced | mobile
  resolvedAudioProfile: 'full', // runtime-only
  audioMode: 'auto', // auto | hint250 | playback | msad | rate44100
  reverbMode: 'full', // full | short | off
  synthMode: 'full', // full | light | simple | silent
  ambienceLimit: 12,
  schedulerLatency: 0.1,
  schedulerOverlap: 0.9, // seconds Strudel plans ahead on top of its 0.1 s tick. A busy page can stall for about this long (+0.2 s) before notes are dropped; changes you make are heard that much later. Takes effect after restart
  limiter: true,
  probe: false,
  titleChannel: false,
  beaconUrl: '',
};

const profiles = {
  full: { reverbMode: 'full', synthMode: 'full', schedulerLatency: 0.1, ambienceLimit: 12 },
  balanced: { reverbMode: 'short', synthMode: 'full', schedulerLatency: 0.25, ambienceLimit: 8 },
  light: { reverbMode: 'short', synthMode: 'light', schedulerLatency: 0.1, ambienceLimit: 12 }, // user toggle: single-oscillator saws, short rooms
  mobile: { reverbMode: 'off', synthMode: 'simple', schedulerLatency: 0.5, ambienceLimit: 4 },
};

const isAndroidFirefox = typeof navigator === 'object' && /Android/i.test(navigator.userAgent) && /Firefox/i.test(navigator.userAgent);

function readStorage() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}

function readUrl() {
  if (typeof location !== 'object') return {};
  const q = new URLSearchParams(location.search);
  const out = {};
  for (const key of Object.keys(defaults)) {
    const value = q.get(key) ?? q.get(`audio-${key}`);
    if (value === null) continue;
    if (key === 'limiter' || key === 'probe' || key === 'titleChannel') out[key] = value !== 'false' && value !== '0';
    else out[key] = value;
  }
  if (out.audioMode === '1') out.audioMode = 'msad';
  if (out.beaconUrl === '1') out.beaconUrl = 'http://127.0.0.1:8766/';
  return out;
}

function normalize(value) {
  if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)) return Number(value);
  return value;
}

function requestedProfile(value) {
  const name = typeof value === 'string' ? value.toLowerCase() : 'auto';
  return name === 'auto' || name === 'full' || name === 'balanced' || name === 'light' || name === 'mobile' ? name : 'auto';
}

function resolveProfile(value) {
  const name = requestedProfile(value);
  return name === 'auto' ? (isAndroidFirefox ? 'mobile' : 'full') : name;
}

const stored = Object.fromEntries(Object.entries(readStorage()).map(([key, value]) => [key, normalize(value)]));
const url = Object.fromEntries(Object.entries(readUrl()).map(([key, value]) => [key, normalize(value)]));
const explicitAudioMode = Object.hasOwn(stored, 'audioMode') || Object.hasOwn(url, 'audioMode');

export const debugSettings = { ...defaults, ...stored, ...url };

export function applyAudioProfile(profile = debugSettings.audioProfile, { save = true } = {}) {
  const name = requestedProfile(profile);
  const resolved = resolveProfile(name);
  Object.assign(debugSettings, profiles[resolved]);
  debugSettings.audioProfile = name;
  debugSettings.resolvedAudioProfile = resolved;
  if (resolved === 'mobile' && !explicitAudioMode) debugSettings.audioMode = 'hint250';
  if (save) saveDebugSettings();
  return resolved;
}

applyAudioProfile(debugSettings.audioProfile, { save: false });

export function saveDebugSettings() {
  try {
    const { resolvedAudioProfile, ...persisted } = debugSettings;
    localStorage.setItem(KEY, JSON.stringify(persisted));
  } catch {
    /* private mode or storage full; the page remains usable */
  }
}

export function resetDebugSettings() {
  Object.assign(debugSettings, defaults);
  applyAudioProfile('auto');
}
