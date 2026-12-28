import * as THREE from 'three';
import { T } from './tuning.js';
import { PAL, PALETTES, setPalette } from './palette.js';
import { playSample, playFor, registerSamples } from '../core/audio.js';
import { buildBeach } from '../levels/beach.js';
import { buildDesert } from '../levels/desert.js';
import { buildWarpDeck } from '../levels/warpdeck.js';
import { buildBattle } from '../levels/battle.js';
import { buildMono } from '../levels/mono.js';
import { buildHills } from '../levels/hills.js';
import { buildCity } from '../levels/city.js';
import { Tunnel } from '../levels/tunnel.js';
import { WALK } from '../player/player.js';
import { StartButton } from '../ui/startbutton.js';
import { Banner } from '../ui/banner.js';
import { Board } from '../ui/highscores.js';

// The level director. Each level lasts about 3 minutes: calm at first, ramping
// to a chaotic finale where the sky clumps up and chain reactions go off on
// their own. Then the sky detonates, and a warp tunnel carries you to the next
// level while the score tallies. Only one level's environment (and its
// textures and ambience) exists at a time. After the last level it loops, harder.
export const LEVELS = [
  { name: 'Alien beach', build: buildBeach, palette: 'beach', music: 'beach', accent: '#ff8a5c',
    allow: { lightning: 1, paint: 1 }, enemiesFrom: -1, burrowFrom: 0.6 },
  { name: 'Warp speed', build: buildWarpDeck, palette: 'warp', music: 'warp', accent: '#7fd4ff',
    allow: { lightning: 1, paint: 1, mandelbrot: 1 }, enemiesFrom: 0.5, boss: 'robot' },
  { name: 'Space battle', build: buildBattle, palette: 'battle', music: 'battle', accent: '#ff4a3a',
    allow: { lightning: 1, paint: 1, mandelbrot: 1, blackhole: 0.6 }, enemiesFrom: 0.3 },
  { name: 'City rooftops', build: buildCity, palette: 'city', music: 'battle', accent: '#ff4fc8',
    allow: { lightning: 1, paint: 1, mandelbrot: 1, blackhole: 0.8 }, enemiesFrom: 0.2, boss: 'spider' },
  { name: 'Black and white', build: buildMono, palette: 'mono', music: 'mono', accent: '#ffffff',
    allow: { lightning: 1, paint: 1, mandelbrot: 1, blackhole: 1, prism: 0.9 }, enemiesFrom: 0.15 },
  { name: 'Digital hills', build: buildHills, palette: 'digital', music: 'warp', accent: '#5dff8f',
    allow: { lightning: 1, paint: 1, mandelbrot: 1, blackhole: 1.2, prism: 0.8, spore: 0.9, gyro: 0.9 }, enemiesFrom: 0.1, enemyBoost: 1.15 },
  { name: 'Alien desert', build: buildDesert, palette: 'desert', music: 'desert', accent: '#ffb060',
    allow: { lightning: 1, paint: 1, mandelbrot: 1, blackhole: 1.4, prism: 0.8, spore: 0.8, gyro: 0.8 }, enemiesFrom: 0, enemyBoost: 1.3, boss: 'serpent', burrowFrom: 0.05 },
];
const lerp = (a, b, t) => a + (b - a) * t;
const _cam = new THREE.Vector3();

registerSamples({ loop_warp: `${import.meta.env.BASE_URL}audio/loops/warp.ogg` });

export class Director {
  constructor({ scene, game, player, spatial, tally, guns, callout }) {
    Object.assign(this, { scene, game, player, spatial, tally, guns, callout });
    this.tunnel = new Tunnel(scene);
    this.button = new StartButton(scene, game.particles);
    this.warpButton = new StartButton(scene, game.particles, 'WARP');
    this.banner = new Banner(scene, player.camera, game.particles);
    this.board = new Board(scene);
    this.onVictory = null; // () => void: the game over screen, as a win
    this.env = null;
    this.ambience = [];
    this.onLevel = null; // (level def, index) => void, e.g. music
    this.restart();
  }

  get def() { return LEVELS[this.index % LEVELS.length]; }
  get loop() { return Math.floor(this.index / LEVELS.length); }
  get scale() { return Math.pow(T.level.loopScale, this.loop); }
  get playing() { return this.state === 'play' || this.state === 'clear' || this.state === 'boss'; }
  get ready() { return this.state === 'ready' || this.state === 'stage'; }
  // The pad you can shoot right now (START on arrival, WARP after a stage clear), or null.
  get pad() { return this.state === 'ready' ? this.button : this.state === 'stage' ? this.warpButton : null; }

  // A shot hit the pad.
  padHit() {
    if (this.state === 'ready') this.begin();
    else if (this.state === 'stage') {
      this.warpButton.burst();
      playSample('upgrade', { gain: 0.9, rate: 0.8 });
      this.state = 'warpcall';
      this.t = 0;
      this.callout?.prepareForWarp?.();
    }
  }

  // A fresh game: from the level picked in the level select (T.level.startAt, 1 = the beach); the
  // levels always play on in the same order from there.
  get startIndex() { return Math.max(0, Math.min(LEVELS.length - 1, Math.round(T.level.startAt) - 1)); }

  restart() {
    const start = this.startIndex;
    if (this.index !== start || !this.env) this._teardown();
    this.index = start;
    this.tunnel.show(false);
    this.tunnel.setFlash(0);
    this.tally.hide();
    this.banner.hide();
    this.warpButton.hide();
    this._enter(start);
  }

  _enter(index) {
    this.index = index;
    if (!this.env) this._build();
    this.env.group.visible = true;
    const g = this.game;
    g.levelBestChain = 0;
    g.clap.charges = 0; // claps are per level
    g.shield.clear(); // so are shields
    g.wedges.clear(); // and the sky wedges
    // Nothing spawns until you shoot the start button on the floor in front of you.
    g.spawning = false;
    g.active = false;
    g.enemies.rate = g.crawlers.rate = g.burrowers.rate = 0;
    g.finale = false;
    g.levelIndex = index;
    this.state = 'ready';
    this.t = 0;
    this.player.rig.position.set(0, 0, 3);
    this.player.vy = 0;
    this.player.rig.updateMatrixWorld(true);
    this.button.show(this.player, (x, z) => g.groundY(x, z));
    if (index === 0) this.board.show(this.button.group.position, this.player.camera.getWorldPosition(_cam)); // a fresh game
    else this.board.hide();
    this._resetStats();
    this.onLevel?.(this.def, index);
  }

  // Build this level's environment (hidden until revealed), palette and ambience.
  _build() {
    const def = this.def;
    setPalette(def.palette);
    this.env = def.build(this.scene);
    WALK.radius = this.env.walkRadius ?? 7;
    WALK.floor = this.env.floor ?? null; // rooftops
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
    this.board.hide();
    playSample('upgrade', { gain: 0.9, rate: 1.1 });
    this.state = 'play';
    this.t = 0;
    g.spawning = true;
    g.active = true;
    g.spawnTimer = 0;
    this._resetStats();
    // The START pad launches you high into the air (about 3x a jump), then tells you how to fly.
    if (T.start.launch > 0) {
      this.player._launch(T.start.launch);
      this.player.vy = T.start.launch; // past the normal jump cap
      this.hintT = 0.9;
    }
  }

  _resetStats() {
    const g = this.game;
    this.stats = { score: g.score, shots: g.stats.shots, hits: g.stats.hits, style: g.stats.style, best: { left: 0, right: 0 } };
  }

  _teardown() {
    WALK.floor = null;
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
      if (this.state === 'play' || this.state === 'boss') this.env.tick?.(dt, this.player, g, T);
      this.env.follow(this.player.rig.position, this.game.pixelScale);
    }
    this.button.update(dt, t);
    this.warpButton.update(dt, t);
    this.banner.update(dt);
    if (this.hintT > 0 && (this.hintT -= dt) <= 0) {
      this.banner.show('SPREAD YOUR WINGS', {
        sub: this.player.inXR ? 'arms out straight: glide down slowly   ·   flap: stay up' : 'press Space to flap',
        hold: 4.5, dist: 3.4, follow: true,
      });
    }
    if (g.over) return;
    for (const k in g.combos) this.stats.best[k] = Math.max(this.stats.best[k] || 0, g.combos[k].value);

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
      // sand burrowers: only on sand levels (def.burrowFrom), ramping like the enemies
      g.burrowers.rate = def.burrowFrom != null && p >= def.burrowFrom ? lerp(L.enemyCalm, L.enemyPeak, r) * s : 0;
      if (this.t >= L.duration) {
        if ((def.boss === 'robot' && T.boss.enabled) || (def.boss === 'serpent' && T.serpent.enabled) || (def.boss === 'spider' && T.spider.enabled)) this._startBoss(def.boss);
        else this._clear();
      }
    } else if (this.state === 'clear') {
      this.t += dt;
      // Stage cleared: the banner and the voice while the sky detonates; then the stats and the WARP pad.
      if (this.t >= T.level.statsAt && (g.crystals.count === 0 || this.t > T.level.statsAt + 3)) this._showStats();
    } else if (this.state === 'victory') {
      this.t += dt;
      if (this.t >= T.level.victoryTime) {
        this.state = 'over';
        this._bonus(); // the last stage's clear bonus counts too
        g.over = true;
        this.onVictory?.();
      }
    } else if (this.state === 'stage') {
      this.tally.update(dt); // look around; shoot WARP when you're ready
    } else if (this.state === 'warpcall') {
      this.t += dt;
      this.tally.update(dt);
      // "Prepare for warp speed", a beat, then the warp.
      if (this.t >= T.level.clearVoiceGap + T.level.clearPause) this._startWarp();
    } else if (this.state === 'warp') {
      this._warp(dt);
    }
  }

  // The warp-speed level ends in a boss fight: the critters and crawlers go, a few crystals stay
  // (to keep combos going), and the level only clears once the boss is down.
  _startBoss(which) {
    const g = this.game;
    this.state = 'boss';
    this.t = 0;
    g.finale = false;
    g.enemies.rate = g.crawlers.rate = 0;
    for (const e of [...g.enemies.list]) g.enemies.kill(e, _cam.set(0, 1, 0));
    for (const e of [...g.crawlers.list]) g.crawlers.kill(e, _cam.set(0, 1, 0));
    g.burrowers.rate = 0;
    for (const e of [...g.burrowers.list]) g.burrowers.kill(e, _cam.set(0, 1, 0));
    g.aliveTarget = which === 'serpent' ? T.serpent.crystals : which === 'spider' ? T.spider.crystals : T.boss.crystals;
    g.spawnInterval = 0.6;
    const b = which === 'serpent' ? g.serpent : which === 'spider' ? g.spider : g.boss;
    b.onDefeated = () => this._clear();
    b.start();
    this.callout?.showText?.(which === 'serpent' ? 'CRYSTAL SERPENT' : which === 'spider' ? 'MECH SPIDER' : 'BOSS');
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
    g.burrowers.rate = 0;
    for (const e of [...g.burrowers.list]) g.burrowers.kill(e, _cam.set(0, 1, 0));
    const list = g.crystals.list;
    g.player.camera.getWorldPosition(_cam);
    for (const c of list) {
      c.pending = 0.2 + c.pos.distanceTo(_cam) / 30;
      c.pendingEnergy = 2 * T.explosionScale;
      c.pendingChain = null;
    }
    g.active = false;
    if (this.index === LEVELS.length - 1) { // the desert: that's the game
      this.state = 'victory';
      this.banner.show('VICTORY ACHIEVED', { sub: `ALL ${['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT'][LEVELS.length] || LEVELS.length} LEVELS CLEARED`, hold: T.level.victoryTime - 0.9 });
      playSample('victory', { gain: 1 });
      if (T.callouts.level) this.callout?.say?.('victory');
      return;
    }
    this.banner.show('STAGE CLEARED', { sub: this.def.name.toUpperCase(), hold: T.level.statsAt - 0.6 });
    playSample('stageclear', { gain: 0.9 });
    if (T.callouts.level) this.callout?.say?.('stageCleared');
  }

  // The stage's numbers stand in front of you, the score rolls up with the clear bonus, and a WARP
  // pad lights up on the floor.
  // The clear bonus: chain, accuracy and best combo of the stage, added to the score.
  _bonus() {
    const g = this.game, st = this.stats;
    const shots = g.stats.shots - st.shots, hits = g.stats.hits - st.hits;
    const acc = shots ? Math.round((100 * hits) / shots) : 0;
    const bonus = 50 * g.levelBestChain + 10 * acc + 20 * Math.max(st.best.left, st.best.right);
    const from = g.score;
    g.score += bonus;
    return { acc, bonus, from };
  }

  _showStats() {
    const g = this.game;
    this.state = 'stage';
    const st = this.stats;
    const { acc, bonus, from } = this._bonus();
    const next = LEVELS[(this.index + 1) % LEVELS.length];
    this.tally.show({
      title: 'STAGE CLEARED',
      sub: `Level ${this.index % LEVELS.length + 1}: ${this.def.name}   ·   next: ${next.name}`,
      accent: this.def.accent,
      lines: [
        ['Points this stage', from - st.score],
        ['Best combo', `L ${st.best.left}  ·  R ${st.best.right}`],
        ['Biggest chain reaction', g.levelBestChain],
        ['Accuracy', `${acc}%`],
        ['Style shots', g.stats.style - st.style],
        ['Clear bonus', `+${bonus}`],
      ],
      from, to: g.score,
    }, { world: true });
    this.warpButton.show(this.player, (x, z) => g.groundY(x, z), 2.0);
  }

  _startWarp() {
    const g = this.game;
    this.state = 'warp';
    this.wt = 0;
    this.swapped = this.built = this.revealed = false;
    g.clearSky();
    this.warpButton.hide();
    this.tally.place(false); // the stats ride along with you through the tunnel
    this.tally.finish();
    const next = LEVELS[(this.index + 1) % LEVELS.length];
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
