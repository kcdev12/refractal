import * as THREE from 'three';
import { T } from './tuning.js';
import { PAL, PALETTES, setPalette } from './palette.js';
import { playSample, playFor, registerSamples } from '../core/audio.js';
import { buildBeach } from '../levels/beach.js';
import { buildDesert } from '../levels/desert.js';
import { buildWarpDeck } from '../levels/warpdeck.js';
import { buildBattle } from '../levels/battle.js';
import { buildMono } from '../levels/mono.js';
import { Tunnel } from '../levels/tunnel.js';
import { StartButton } from '../ui/startbutton.js';

// The level director. Each level lasts about 3 minutes: calm at first, ramping
// to a chaotic finale where the sky clumps up and chain reactions go off on
// their own. Then the sky detonates, and a warp tunnel carries you to the next
// level while the score tallies. Only one level's environment (and its
// textures and ambience) exists at a time. After the last level it loops, harder.
export const LEVELS = [
  { name: 'Alien beach', build: buildBeach, palette: 'beach', music: 'beach', accent: '#ff8a5c',
    allow: { lightning: 1, paint: 1 }, enemiesFrom: -1 },
  { name: 'Warp speed', build: buildWarpDeck, palette: 'warp', music: 'warp', accent: '#7fd4ff',
    allow: { lightning: 1, paint: 1, mandelbrot: 1 }, enemiesFrom: 0.5, boss: true },
  { name: 'Space battle', build: buildBattle, palette: 'battle', music: 'battle', accent: '#ff4a3a',
    allow: { lightning: 1, paint: 1, mandelbrot: 1, blackhole: 0.6 }, enemiesFrom: 0.3 },
  { name: 'Black and white', build: buildMono, palette: 'mono', music: 'mono', accent: '#ffffff',
    allow: { lightning: 1, paint: 1, mandelbrot: 1, blackhole: 1 }, enemiesFrom: 0.15 },
  { name: 'Alien desert', build: buildDesert, palette: 'desert', music: 'desert', accent: '#ffb060',
    allow: { lightning: 1, paint: 1, mandelbrot: 1, blackhole: 1.4 }, enemiesFrom: 0, enemyBoost: 1.3 },
];
const lerp = (a, b, t) => a + (b - a) * t;
const _cam = new THREE.Vector3();

registerSamples({ loop_warp: `${import.meta.env.BASE_URL}audio/loops/warp.ogg` });

export class Director {
  constructor({ scene, game, player, spatial, tally, guns, callout }) {
    Object.assign(this, { scene, game, player, spatial, tally, guns, callout });
    this.tunnel = new Tunnel(scene);
    this.button = new StartButton(scene, game.particles);
    this.env = null;
    this.ambience = [];
    this.onLevel = null; // (level def, index) => void, e.g. music
    this.restart();
  }

  get def() { return LEVELS[this.index % LEVELS.length]; }
  get loop() { return Math.floor(this.index / LEVELS.length); }
  get scale() { return Math.pow(T.level.loopScale, this.loop); }
  get playing() { return this.state === 'play' || this.state === 'clear' || this.state === 'boss'; }
  get ready() { return this.state === 'ready'; }

  restart() {
    if (this.index !== 0) this._teardown(); // back to the beach
    this.index = 0;
    this.tunnel.show(false);
    this.tunnel.setFlash(0);
    this.tally.hide();
    this._enter(0);
  }

  _enter(index) {
    this.index = index;
    if (!this.env) this._build();
    this.env.group.visible = true;
    const g = this.game;
    g.levelBestChain = 0;
    g.clap.charges = 0; // claps are per level
    // Nothing spawns until you shoot the start button on the floor in front of you.
    g.spawning = false;
    g.active = false;
    g.enemies.rate = g.crawlers.rate = 0;
    g.finale = false;
    g.levelIndex = index;
    this.state = 'ready';
    this.t = 0;
    this.button.show(this.player, (x, z) => g.groundY(x, z));
    this.stats = { score: g.score, shots: g.stats.shots, hits: g.stats.hits, combo: 0 };
    this.player.rig.position.set(0, 0, 3);
    this.player.vy = 0;
    this.onLevel?.(this.def, index);
  }

  // Build this level's environment (hidden until revealed), palette and ambience.
  _build() {
    const def = this.def;
    setPalette(def.palette);
    this.env = def.build(this.scene);
    this.game.skyUniforms = this.env.sky;
    this.game.crystals.allow = def.allow;
    this.game.bulbs.load(); // fractal clouds (small) - Mandelbrot shows up from level 2
    for (const a of this.env.ambience) this.ambience.push(this.spatial.addFixed(a.name, a.pos, a));
    this.env.handles = [...this.ambience]; // levels can animate their emitters (desert wind gusts)
    for (const gun of this.guns) gun.setMono?.(def.palette === 'mono');
  }

  // The start button was shot: the level begins.
  begin() {
    if (this.state !== 'ready') return;
    const g = this.game;
    this.button.burst();
    playSample('upgrade', { gain: 0.9, rate: 1.1 });
    this.state = 'play';
    this.t = 0;
    g.spawning = true;
    g.active = true;
    g.spawnTimer = 0;
    this.stats = { score: g.score, shots: g.stats.shots, hits: g.stats.hits, combo: 0 };
  }

  _teardown() {
    for (const a of this.ambience) this.spatial.removeFixed(a);
    this.ambience.length = 0;
    this.env?.dispose();
    this.env = null;
    this.game.skyUniforms = {};
  }

  update(dt, t) {
    const g = this.game;
    this.player.camera.getWorldPosition(_cam);
    if (this.env) {
      this.env.update(t, dt);
      this.env.follow(this.player.rig.position, this.game.pixelScale);
    }
    this.button.update(dt, t);
    if (g.over) return;
    for (const k in g.combos) this.stats.combo = Math.max(this.stats.combo, g.combos[k].value);

    if (this.state === 'play') {
      this.t += dt;
      const L = T.level, def = this.def, s = this.scale;
      const p = Math.min(1, this.t / L.duration);
      const q = Math.min(1, this.t / L.rampTime);
      const r = q * q * (3 - 2 * q); // ramp fast, then hold at the peak for the rest of the level
      g.aliveTarget = Math.min(T.maxCrystals, lerp(L.calmAlive, L.peakAlive, r) * s);
      g.spawnInterval = lerp(L.calmInterval, L.peakInterval, r) / s;
      g.finale = L.duration - this.t < L.finale;
      const enemiesOn = def.enemiesFrom >= 0 && p >= def.enemiesFrom;
      g.enemies.rate = enemiesOn ? lerp(L.enemyCalm, L.enemyPeak, r) * (def.enemyBoost || 1) * s : 0;
      g.crawlers.rate = g.enemies.rate; // crawlers come in on the same levels as the critters
      if (this.t >= L.duration) {
        if (def.boss && T.boss.enabled) this._startBoss();
        else this._clear();
      }
    } else if (this.state === 'clear') {
      this.t += dt;
      // Level over: the sky detonates while the voice says "Level N clear" ... "Prepare for warp
      // speed"; a beat after that, the warp launches.
      if (!this.saidWarp && this.t >= T.level.clearVoiceGap) {
        this.saidWarp = true;
        if (T.callouts.level) this.callout?.prepareForWarp?.();
      }
      if (this.t >= T.level.clearVoiceGap * 2 + T.level.clearPause && (g.crystals.count === 0 || this.t > 8)) this._startWarp();
    } else if (this.state === 'warp') {
      this._warp(dt);
    }
  }

  // The warp-speed level ends in a boss fight: the critters and crawlers go, a few crystals stay
  // (to keep combos going), and the level only clears once the boss is down.
  _startBoss() {
    const g = this.game;
    this.state = 'boss';
    this.t = 0;
    g.finale = false;
    g.enemies.rate = g.crawlers.rate = 0;
    for (const e of [...g.enemies.list]) g.enemies.kill(e, _cam.set(0, 1, 0));
    for (const e of [...g.crawlers.list]) g.crawlers.kill(e, _cam.set(0, 1, 0));
    g.aliveTarget = T.boss.crystals;
    g.spawnInterval = 0.6;
    g.boss.onDefeated = () => this._clear();
    g.boss.start();
    this.callout?.showText?.('BOSS');
  }

  // Time's up: stop spawning and set off everything still in the sky.
  _clear() {
    const g = this.game;
    this.state = 'clear';
    this.t = 0;
    g.spawning = false;
    g.finale = false;
    g.enemies.rate = g.crawlers.rate = 0;
    for (const e of [...g.enemies.list]) g.enemies.kill(e, _cam.set(0, 1, 0));
    for (const e of [...g.crawlers.list]) g.crawlers.kill(e, _cam.set(0, 1, 0));
    const list = g.crystals.list;
    g.player.camera.getWorldPosition(_cam);
    for (const c of list) {
      c.pending = 0.2 + c.pos.distanceTo(_cam) / 30;
      c.pendingEnergy = 2 * T.explosionScale;
      c.pendingChain = null;
    }
    this.saidWarp = false;
    if (T.callouts.level) this.callout?.levelClear?.(this.index + 1);
    else this.callout?.showText?.('LEVEL CLEAR');
    g.active = false;
  }

  _startWarp() {
    const g = this.game;
    this.state = 'warp';
    this.wt = 0;
    this.swapped = this.built = this.revealed = false;
    g.clearSky();
    // Score tally: the level's numbers, then a clear bonus rolled into the total.
    const st = this.stats;
    const shots = g.stats.shots - st.shots, hits = g.stats.hits - st.hits;
    const acc = shots ? Math.round((100 * hits) / shots) : 0;
    const bonus = 50 * g.levelBestChain + 10 * acc + 20 * st.combo;
    const from = g.score;
    g.score += bonus;
    const next = LEVELS[(this.index + 1) % LEVELS.length];
    this.tally.show({
      title: `${this.def.name.toUpperCase()} CLEAR`,
      accent: this.def.accent,
      lines: [
        ['Level score', g.score - bonus - st.score],
        ['Biggest chain reaction', g.levelBestChain],
        ['Best combo', st.combo],
        ['Accuracy', `${acc}%`],
        ['Clear bonus', `+${bonus}`],
        ['Next', next.name],
      ],
      from, to: g.score,
    });
    const pal = PALETTES[next.palette];
    this.tunnel.show(false, [pal.shell[0], pal.shell[1], pal.bullet[0]]);
    playSample('warpin', { gain: 0.9 });
    this.warpSnd = playFor('loop_warp', T.level.warp, { gain: 0.7, fade: 1.5 });
    this.onWarp?.(next);
  }

  // Warp timeline: flash in, tear down the old level, hyperspace (build the next
  // one hidden), flash out, reveal and start.
  _warp(dt) {
    const W = T.level.warp;
    this.wt += dt;
    const w = this.wt;
    let flash = 0;
    if (w < 0.45) flash = w / 0.45;
    else if (w < 1.0) flash = 1 - (w - 0.45) / 0.55;
    if (w >= W - 1.0 && w < W - 0.5) flash = (w - (W - 1.0)) / 0.5;
    else if (w >= W - 0.5) flash = 1 - (w - (W - 0.5)) / 0.5;
    this.tunnel.setFlash(Math.max(0, Math.min(1, flash)));
    if (!this.swapped && w >= 0.45) {
      this.swapped = true;
      this._teardown();
      this.tunnel.show(true);
    }
    if (!this.built && w >= W * 0.5) {
      this.built = true;
      this.index++;
      this._build();
      this.env.group.visible = false;
    }
    if (!this.revealed && w >= W - 0.5) {
      this.revealed = true;
      this.tunnel.show(false);
      this.tally.hide();
      this._enter(this.index);
      this.state = 'warp'; // keep the flash-out running
    }
    const speed = Math.min(1, Math.max(0, (w - 0.4) / 1.5)) * Math.min(1, Math.max(0, (W - 0.6 - w) / 1.2));
    this.tunnel.update(dt, _cam, speed);
    this.tally.update(dt);
    if (w >= W) {
      this.tunnel.setFlash(0);
      this.state = 'ready'; // look around; shoot the start button to begin
    }
  }
}
