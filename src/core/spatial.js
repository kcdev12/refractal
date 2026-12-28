import * as THREE from 'three';
import { T } from '../game/tuning.js';
import { audioCtx, sfxBus, getBuffer, registerSamples, audioRunning, unloadSample } from './audio.js';

// Quiet looping 3D sounds (THREE.PositionalAudio, on the same AudioContext as the
// effects). Crystals share a small pool of voices that follow the nearest ones;
// each critter gets its own low menacing pulse that grows louder and quicker as
// it closes in. Fixed emitters (e.g. a shoreline) can be added per level.
const base = import.meta.env.BASE_URL;
const TYPES = ['lightning', 'mandelbrot', 'paint', 'blackhole'];
const TYPE_GAIN = { lightning: 0.55, mandelbrot: 0.7, paint: 0.45, blackhole: 0.8 };
// The newer crystal types reuse an older type's hum for now.
const HUM = (name) => ({ prism: 'lightning', spore: 'paint', gyro: 'mandelbrot' })[name] || name;
registerSamples(Object.fromEntries([...TYPES, 'critter', 'crawler', 'boss', 'serpent'].map((n) => [`loop_${n}`, `${base}audio/loops/${n}.ogg`])));

const CRYSTAL_VOICES = 8; // Quest budget: cheap equal-power panners
const ENEMY_VOICES = 4; // HRTF, so they're easy to locate
const CRAWLER_VOICES = 3; // HRTF too: you need to hear which side one is creeping up on
const REFRESH = 0.15; // s between nearest-crystal reassignments
const FADE = 0.12; // gain time constant (s)

const _cam = new THREE.Vector3();

export class Spatial {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.listener = null;
    this.crystalVoices = [];
    this.enemyVoices = [];
    this.crawlerVoices = [];
    this.bossVoice = null;
    this.serpentVoice = null;
    this.fixed = [];
    this.timer = 0;
  }

  // Lazily wire up once the AudioContext exists (first click / Enter VR).
  _init() {
    const ctx = audioCtx();
    if (!ctx || !audioRunning()) return false;
    THREE.AudioContext.setContext(ctx);
    this.listener = new THREE.AudioListener();
    this.listener.gain.disconnect();
    this.listener.gain.connect(sfxBus()); // effects volume + compressor apply
    this.camera.add(this.listener);
    const voice = (hrtf) => {
      const a = new THREE.PositionalAudio(this.listener);
      a.panner.panningModel = hrtf ? 'HRTF' : 'equalpower';
      a.setDistanceModel('inverse');
      a.setLoop(true);
      a.gain.gain.value = 0;
      this.scene.add(a);
      return { a, c: null, type: null, on: false, off: 0 };
    };
    for (let i = 0; i < CRYSTAL_VOICES; i++) {
      const v = voice(false);
      v.a.setRefDistance(2);
      v.a.setRolloffFactor(1.4);
      this.crystalVoices.push(v);
    }
    for (let i = 0; i < ENEMY_VOICES; i++) {
      const v = voice(true);
      v.a.setRefDistance(3);
      v.a.setRolloffFactor(1);
      this.enemyVoices.push(v);
    }
    this.serpentVoice = voice(true); // the serpent rumbling under the sand where it will surface
    this.serpentVoice.a.setRefDistance(5);
    this.serpentVoice.a.setRolloffFactor(0.7);
    this.bossVoice = voice(true);
    this.bossVoice.a.setRefDistance(6);
    this.bossVoice.a.setRolloffFactor(0.8);
    for (let i = 0; i < CRAWLER_VOICES; i++) {
      const v = voice(true);
      v.a.setRefDistance(2);
      v.a.setRolloffFactor(1.2);
      this.crawlerVoices.push(v);
    }
    return true;
  }

  _start(v, name) {
    const buf = getBuffer(`loop_${name}`);
    if (!buf) return false;
    if (v.type !== name) {
      if (v.a.isPlaying) v.a.stop();
      v.a.setBuffer(buf);
      v.type = name;
    }
    if (!v.a.isPlaying) {
      v.a.offset = Math.random() * buf.duration * 0.9; // don't let voices of one type phase together
      v.a.play();
    }
    v.on = true;
    return true;
  }

  _gain(v, g) {
    v.a.gain.gain.setTargetAtTime(g, v.a.context.currentTime, FADE);
  }

  _release(v) {
    if (!v.on) return;
    v.on = false;
    v.c = null;
    v.off = 0.6; // stop the source once it has faded
    this._gain(v, 0);
  }

  // A fixed looping emitter (level ambience). Returns a handle for removeFixed().
  // Its loop (public/audio/loops/<name>.ogg) is fetched now and dropped again by removeFixed.
  addFixed(name, pos, { gain = 1, ref = 6, rolloff = 1 } = {}) {
    if (!getBuffer(`loop_${name}`)) registerSamples({ [`loop_${name}`]: `${base}audio/loops/${name}.ogg` });
    const f = { name, pos: pos.clone(), gain, ref, rolloff, v: null };
    this.fixed.push(f);
    return f;
  }

  removeFixed(f) {
    const i = this.fixed.indexOf(f);
    if (i < 0) return;
    this.fixed.splice(i, 1);
    if (f.v) { if (f.v.a.isPlaying) f.v.a.stop(); this.scene.remove(f.v.a); f.v.a.disconnect(); }
    if (!this.fixed.some((x) => x.name === f.name)) unloadSample(`loop_${f.name}`);
  }

  update(dt, game) {
    if (!this.listener && !this._init()) return;
    const quiet = game.over;

    // Fixed emitters (made on demand, once their buffer has loaded).
    for (const f of this.fixed) {
      if (!f.v) {
        if (!getBuffer(`loop_${f.name}`)) continue;
        const a = new THREE.PositionalAudio(this.listener);
        a.setDistanceModel('inverse');
        a.setRefDistance(f.ref);
        a.setRolloffFactor(f.rolloff);
        a.setLoop(true);
        a.position.copy(f.pos);
        a.gain.gain.value = 0;
        this.scene.add(a);
        f.v = { a, type: null, on: false };
        this._start(f.v, f.name);
      }
      this._gain(f.v, f.gain * T.spatial.ambience);
    }

    // Crystals: every REFRESH s, give the voices to the nearest crystals in range.
    for (const v of this.crystalVoices) {
      if (v.off > 0 && (v.off -= dt) <= 0 && !v.on && v.a.isPlaying) v.a.stop();
    }
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = REFRESH;
      this.camera.getWorldPosition(_cam);
      const range2 = T.spatial.range * T.spatial.range;
      const near = [];
      if (!quiet && T.spatial.crystals > 0) {
        for (const c of game.crystals.list) {
          const d = c.pos.distanceToSquared(_cam);
          if (d < range2 && c.pending <= 0) near.push([d, c]);
        }
        near.sort((a, b) => a[0] - b[0]);
        near.length = Math.min(near.length, CRYSTAL_VOICES);
      }
      const want = new Set(near.map((n) => n[1]));
      for (const v of this.crystalVoices) if (v.c && !want.has(v.c)) this._release(v);
      const held = new Set(this.crystalVoices.map((v) => v.c));
      for (const [, c] of near) {
        if (held.has(c)) continue;
        // Prefer a free voice already loaded with this type (no buffer swap).
        const free = this.crystalVoices.filter((v) => !v.on);
        const hum = HUM(c.type.name);
        const v = free.find((x) => x.type === hum) || free.find((x) => !x.a.isPlaying) || free[0];
        if (!v || !this._start(v, hum)) continue;
        v.c = c;
        v.off = 0;
      }
      for (const v of this.crystalVoices) if (v.on) this._gain(v, TYPE_GAIN[v.type] * T.spatial.crystals);
    }
    for (const v of this.crystalVoices) if (v.c) v.a.position.copy(v.c.pos);

    // Critters: the pulse speeds up and swells as one closes in.
    const list = quiet ? [] : game.enemies.list;
    for (let i = 0; i < this.enemyVoices.length; i++) {
      const v = this.enemyVoices[i], e = list[i];
      if (!e || T.spatial.critters <= 0) { this._release(v); continue; }
      if (!v.on && !this._start(v, 'critter')) continue;
      v.a.position.copy(e.pos);
      this.camera.getWorldPosition(_cam);
      const close = 1 - Math.min(1, e.pos.distanceTo(_cam) / T.enemies.spawnDist);
      v.a.setPlaybackRate(0.85 + 0.55 * close);
      this._gain(v, T.spatial.critters * (0.5 + 1.0 * close));
    }
    for (const v of this.enemyVoices) {
      if (v.off > 0 && (v.off -= dt) <= 0 && !v.on && v.a.isPlaying) v.a.stop();
    }

    // The boss: a heavy servo grind from where it stands.
    const bv = this.bossVoice;
    if (!quiet && game.boss.active && T.spatial.critters > 0) {
      if (bv.on || this._start(bv, 'boss')) {
        bv.a.position.copy(game.boss.pos).setY(game.boss.pos.y + 2.5);
        this._gain(bv, T.spatial.critters * 1.2);
      }
    } else this._release(bv);
    if (bv.off > 0 && (bv.off -= dt) <= 0 && !bv.on && bv.a.isPlaying) bv.a.stop();

    // The serpent: a deep rumble under the sand where it is about to surface.
    const sv = this.serpentVoice, S = game.serpent;
    if (!quiet && S.active && S.soundGain > 0.02 && T.spatial.critters > 0) {
      if (sv.on || this._start(sv, 'serpent')) {
        sv.a.position.copy(S.soundPos);
        this._gain(sv, T.spatial.critters * 1.6 * S.soundGain);
      }
    } else this._release(sv);
    if (sv.off > 0 && (sv.off -= dt) <= 0 && !sv.on && sv.a.isPlaying) sv.a.stop();

    // Crawlers: a creeping, skittering patter low on the ground, quicker as one closes in.
    const crawl = quiet ? [] : game.crawlers.list;
    for (let i = 0; i < this.crawlerVoices.length; i++) {
      const v = this.crawlerVoices[i], e = crawl[i];
      if (!e || T.spatial.crawlers <= 0) { this._release(v); continue; }
      if (!v.on && !this._start(v, 'crawler')) continue;
      v.a.position.copy(e.pos);
      this.camera.getWorldPosition(_cam);
      const close = 1 - Math.min(1, e.pos.distanceTo(_cam) / T.crawlers.spawnDist);
      v.a.setPlaybackRate(0.9 + 0.3 * close);
      this._gain(v, T.spatial.crawlers * (0.6 + 0.8 * close));
    }
    for (const v of this.crawlerVoices) {
      if (v.off > 0 && (v.off -= dt) <= 0 && !v.on && v.a.isPlaying) v.a.stop();
    }
  }
}
