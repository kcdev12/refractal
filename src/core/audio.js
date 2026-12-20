// All sounds are synthesised with WebAudio: no assets to load, instant start.
let ctx = null;
let master = null;
let noise = null;
const PENTA = [0, 2, 4, 7, 9]; // major pentatonic, so cascades always sound pleasant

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
  master.gain.value = 0.7;
  master.connect(comp).connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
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
      .then((buf) => buffers.set(name, buf))
      .catch((e) => console.warn('audio load failed', url, e));
  }
}

// Returns the source node (or null if not loaded / audio locked).
export function playSample(name, { gain = 1, rate = 1, when = 0, dest = null } = {}) {
  if (!ok()) return null;
  const buf = buffers.get(name);
  if (!buf) return null;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(g).connect(dest || master);
  src.start(ctx.currentTime + when);
  return src;
}

function env(gainNode, t, peak, attack, decay) {
  const g = gainNode.gain;
  g.setValueAtTime(0.0001, t);
  g.exponentialRampToValueAtTime(peak, t + attack);
  g.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function noiseBurst(t, type, freq, q, peak, decay, dest = master) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  env(g, t, peak, 0.001, decay);
  src.connect(f).connect(g).connect(dest);
  src.start(t, Math.random() * 0.5);
  src.stop(t + decay + 0.05);
}

// Sharp, short zap: noise crack + fast pitch drop.
export function playShot() {
  if (!ok()) return;
  const t = ctx.currentTime;
  noiseBurst(t, 'bandpass', 3200, 0.8, 0.6, 0.05);
  const o = ctx.createOscillator();
  o.type = 'square';
  o.frequency.setValueAtTime(1400, t);
  o.frequency.exponentialRampToValueAtTime(110, t + 0.08);
  const g = ctx.createGain();
  env(g, t, 0.18, 0.001, 0.09);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + 0.12);
}

// Glassy pop. Pitch climbs the pentatonic scale with combo.
let shatterBudget = 0;
let budgetTime = 0;
export function playShatter(combo, chained = false) {
  if (!ok()) return;
  const t = ctx.currentTime;
  // Cap voices: a 40-crystal cascade should not spawn 40 x 5 oscillators in one frame.
  if (t - budgetTime > 0.05) { budgetTime = t; shatterBudget = 0; }
  if (++shatterBudget > 3) return;

  const step = Math.min(Math.floor(combo), 19);
  const semis = PENTA[step % 5] + 12 * Math.floor(step / 5);
  const f0 = 520 * Math.pow(2, semis / 12);
  noiseBurst(t, 'highpass', 5000, 0.5, chained ? 0.2 : 0.45, 0.04);
  const partials = [1, 2.76, 5.4];
  const out = ctx.createGain();
  out.gain.value = chained ? 0.5 : 0.9;
  out.connect(master);
  for (let i = 0; i < partials.length; i++) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f0 * partials[i] * (1 + (Math.random() - 0.5) * 0.01);
    const g = ctx.createGain();
    env(g, t, 0.22 / (i + 1), 0.002, 0.35 / (1 + i * 0.6));
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.5);
  }
}

// The big reward: rising whoosh + wide chord.
export function playPlume() {
  if (!ok()) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(150, t);
  f.frequency.exponentialRampToValueAtTime(7000, t + 1.8);
  f.frequency.exponentialRampToValueAtTime(300, t + 6);
  const g = ctx.createGain();
  env(g, t, 0.5, 0.4, 5.5);
  src.connect(f).connect(g).connect(master);
  src.start(t);
  src.stop(t + 6.5);
  const chord = [0, 4, 7, 11, 14, 19];
  for (const s of chord) {
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 130.8 * Math.pow(2, s / 12);
      o.detune.value = det;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(400, t);
      lp.frequency.exponentialRampToValueAtTime(3500, t + 2);
      const og = ctx.createGain();
      env(og, t, 0.05, 0.8, 6);
      o.connect(lp).connect(og).connect(master);
      o.start(t);
      o.stop(t + 7);
    }
  }
}
