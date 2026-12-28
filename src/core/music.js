import { T } from '../game/tuning.js';
import { audioCtx, musicBus } from './audio.js';

// Per-level music (real CC0 tracks, see CREDITS.md). Tracks are streamed
// through <audio> elements instead of decoded into AudioBuffers: a decoded
// 3-minute stereo track is ~60 MB, too much to hold several on Quest. Each
// level names a playlist; a track crossfades into the next one (or into a
// fresh copy of itself) before it ends, and a level change crossfades to the
// new playlist during the warp. Only the playing tracks' elements exist.
const base = import.meta.env.BASE_URL;
export const PLAYLISTS = {
  beach: ['beach1', 'beach2', 'beach3'], // several dreamy ambient tracks in rotation
  desert: ['desert'], // warm, sparse
  warp: ['warp'], // driving, spacey
  battle: ['battle'], // orchestral-leaning sci-fi
  mono: ['mono'], // stark, minimal
  city: ['city'], // night synthwave
  hills: ['hills'], // digital, glitchy synthwave
};

class Voice {
  constructor(ctx, name) {
    this.name = name;
    this.el = new Audio();
    this.el.preload = 'auto';
    this.el.src = `${base}audio/music/${name}.ogg`;
    this.node = ctx.createMediaElementSource(this.el);
    this.g = ctx.createGain();
    this.g.gain.value = 0;
    this.node.connect(this.g).connect(musicBus());
    this.ending = false;
  }
  play(fade) {
    const ctx = this.g.context;
    this.el.play().then(() => {
      const now = ctx.currentTime;
      this.g.gain.cancelScheduledValues(now);
      this.g.gain.setValueAtTime(this.g.gain.value, now);
      this.g.gain.linearRampToValueAtTime(1, now + fade);
    }).catch(() => { this.failed = true; });
  }
  fadeOut(fade) {
    this.ending = true;
    const ctx = this.g.context, now = ctx.currentTime;
    this.g.gain.cancelScheduledValues(now);
    this.g.gain.setValueAtTime(this.g.gain.value, now);
    this.g.gain.linearRampToValueAtTime(0, now + fade);
    setTimeout(() => this.dispose(), fade * 1000 + 300);
  }
  dispose() {
    this.el.pause();
    this.el.removeAttribute('src');
    this.el.load(); // releases the stream
    this.node.disconnect();
    this.g.disconnect();
  }
  // Seconds left in the track (Infinity until the length is known).
  get left() { const d = this.el.duration; return Number.isFinite(d) ? d - this.el.currentTime : Infinity; }
}

class Music {
  constructor() {
    this.key = null; // wanted playlist
    this.cur = null;
    this.i = 0;
    this.fade = T.music.xfade;
  }
  // Switch playlist, crossfading over `fade` seconds (no-op if already playing it).
  set(key, fade = T.music.xfade) {
    if (key === this.key) return;
    this.key = key;
    this.i = 0;
    this.fade = fade;
    this.switching = true;
  }
  _next(fade) {
    const ctx = audioCtx();
    const list = PLAYLISTS[this.key] || [];
    if (!list.length) return;
    const old = this.cur;
    this.cur = new Voice(ctx, list[this.i++ % list.length]);
    this.cur.play(fade);
    if (old && !old.ending) old.fadeOut(fade);
  }
  update() {
    const ctx = audioCtx();
    if (!ctx || ctx.state !== 'running' || !musicBus() || !this.key) return;
    if (this.switching || !this.cur) {
      this.switching = false;
      this._next(this.cur ? this.fade : 4); // first start: gentle fade in
    } else if (this.cur.failed) {
      // play() refused or the file failed: drop it and retry in a few seconds.
      if (!this.retryAt) this.retryAt = performance.now() + 3000;
      else if (performance.now() > this.retryAt) { this.retryAt = 0; this.cur.dispose(); this.cur = null; }
    } else if (this.cur.left < T.music.xfade) {
      this._next(T.music.xfade); // next track in the rotation, or loop this one
    }
  }
  get playing() { return !!this.cur && !this.cur.el.paused; }
  get track() { return this.cur?.name; }
}

export const music = new Music();
export const musicPlaying = () => music.playing;
