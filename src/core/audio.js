import { T } from '../game/tuning.js';

// All sounds are real samples (see CREDITS.md), decoded into AudioBuffers once
// the AudioContext exists (first click / Enter VR).
let ctx = null;
let master = null;

export function initAudio() {
  if (ctx) {
    if (ctx.state !== 'running') ctx.resume();
    return;
  }
  ctx = new AudioContext();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 6;
  master = ctx.createGain();
  master.gain.value = T.sfxVolume;
  master.connect(comp).connect(ctx.destination);
  // Music bypasses the effects compressor so explosions don't pump it.
  music = ctx.createGain();
  music.gain.value = T.musicVolume;
  music.connect(ctx.destination);
  loadPending();
}

const ok = () => ctx && ctx.state === 'running';

// ---------- samples ----------
const buffers = new Map(); // name -> AudioBuffer
const pending = new Map(); // name -> url, loaded once the context exists

export function registerSamples(map) {
  for (const [name, url] of Object.entries(map)) pending.set(name, url);
  if (ctx) loadPending();
}

function loadPending() {
  for (const [name, url] of pending) {
    pending.delete(name);
    fetch(url)
      .then((r) => r.arrayBuffer())
      .then((b) => ctx.decodeAudioData(b))
      .then((buf) => {
        buffers.set(name, buf);
      })
      .catch((e) => console.warn('audio load failed', url, e));
  }
}

// Returns the source node (or null if not loaded / audio locked).
export function playSample(name, { gain = 1, rate = 1, when = 0, dest = null, offset = 0, duration } = {}) {
  if (!ok()) return null;
  const buf = buffers.get(name);
  if (!buf) return null;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(g).connect(dest || master);
  src.start(ctx.currentTime + when, offset, duration);
  return src;
}

// Play a sample for a fixed time, fading out at the end (loops if the sample is shorter).
export function playFor(name, seconds, { gain = 1, fade = 0.15 } = {}) {
  if (!ok() || !buffers.has(name)) return null;
  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = buffers.get(name);
  src.loop = true;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(gain, now + 0.03);
  g.gain.setValueAtTime(gain, now + Math.max(0.03, seconds - fade));
  g.gain.linearRampToValueAtTime(0, now + seconds);
  src.connect(g).connect(master);
  src.start(now);
  src.stop(now + seconds + 0.05);
  return src;
}

const base = import.meta.env.BASE_URL;
registerSamples({
  gun: `${base}audio/sfx/gun.mp3`,
  lightning: `${base}audio/sfx/lightning.mp3`,
  mandelbrot: `${base}audio/sfx/mandelbrot.mp3`,
  paint: `${base}audio/sfx/paint.mp3`,
  blackhole: `${base}audio/sfx/blackhole.mp3`,
  pickup: `${base}audio/sfx/pickup.mp3`,
  upgrade: `${base}audio/sfx/upgrade.mp3`,
  beam: `${base}audio/sfx/beam.mp3`,
  critter: `${base}audio/sfx/critter.mp3`,
  hurt: `${base}audio/sfx/hurt.mp3`,
  gameover: `${base}audio/sfx/gameover.mp3`,
  warpin: `${base}audio/sfx/warpin.mp3`,
  boom: `${base}audio/sfx/boom.mp3`,
  style: `${base}audio/sfx/style.mp3`,
  grenade: `${base}audio/sfx/grenade.mp3`,
  shockwave: `${base}audio/sfx/shockwave.mp3`,
  clap: `${base}audio/sfx/clap.mp3`,
  wedgebreak: `${base}audio/sfx/wedgebreak.mp3`,
  wedgeplace: `${base}audio/sfx/wedgeplace.mp3`,
  shieldon: `${base}audio/sfx/shieldon.mp3`,
  shieldhit: `${base}audio/sfx/shieldhit.mp3`,
  victory: `${base}audio/sfx/victory.mp3`,
  stageclear: `${base}audio/sfx/stageclear.mp3`,
  serpentburst: `${base}audio/sfx/serpentburst.mp3`,
  serpentroar: `${base}audio/sfx/serpentroar.mp3`,
  serpenthit: `${base}audio/sfx/serpenthit.mp3`,
  serpentdeath: `${base}audio/sfx/serpentdeath.mp3`,
  bossalarm: `${base}audio/sfx/bossalarm.mp3`,
  bossstep: `${base}audio/sfx/bossstep.mp3`,
  bossshot: `${base}audio/sfx/bossshot.mp3`,
  bosshit: `${base}audio/sfx/bosshit.mp3`,
  bossping: `${base}audio/sfx/bossping.mp3`,
  bossboom: `${base}audio/sfx/bossboom.mp3`,
  clapblast: `${base}audio/sfx/clapblast.mp3`,
  clapbeam: `${base}audio/sfx/clapbeam.mp3`,
  freeze: `${base}audio/sfx/freeze.mp3`,
  nuke: `${base}audio/sfx/nuke.mp3`,
  nukecharge: `${base}audio/sfx/nukecharge.mp3`,
  prism: `${base}audio/sfx/prism.mp3`,
  spore: `${base}audio/sfx/spore.mp3`,
  gyro: `${base}audio/sfx/gyro.mp3`,
});

// Glassy laser crack with a shimmer ring. Tiny pitch variation so rapid fire doesn't sound looped.
export function playShot() {
  playSample('gun', { gain: 0.8, rate: 0.96 + Math.random() * 0.08 });
}

// Each crystal type has its own break sound; it climbs slightly in pitch with combo tier.
let budget = 0;
let budgetTime = 0;
export function playShatter(type, tier, chained = false) {
  if (!ok()) return;
  const t = ctx.currentTime;
  // Cap voices: a big cascade should not start dozens of samples in one frame.
  if (t - budgetTime > 0.05) { budgetTime = t; budget = 0; }
  if (++budget > 3) return;
  const rate = (1 + Math.min(tier, 8) * 0.035) * (0.95 + Math.random() * 0.1);
  playSample(type, { gain: chained ? 0.55 : 1, rate });
}


// ---------- music bus ----------
// Per-level music lives in music.js; it streams into this gain node.
let music = null;
export const musicBus = () => music;

// Called by the settings menu when a volume slider moves.
export function applyVolumes() {
  if (!ctx) return;
  master.gain.setTargetAtTime(T.sfxVolume, ctx.currentTime, 0.05);
  if (music) music.gain.setTargetAtTime(T.musicVolume, ctx.currentTime, 0.05);
}

// For the positional (3D) sounds: the shared context, the effects bus and decoded buffers.
export const audioCtx = () => ctx;
export const sfxBus = () => master;
export const getBuffer = (name) => buffers.get(name);
// Drop a decoded buffer (a level's ambience when the level ends); it can be registered again later.
export function unloadSample(name) { buffers.delete(name); pending.delete(name); }
export const audioRunning = ok;
