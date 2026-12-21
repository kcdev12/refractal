import * as THREE from 'three';
import { T } from './tuning.js';
import { Crystals } from './crystals.js';
import { Shards } from './shards.js';
import { Streak } from './streak.js';
import { MAX_LEVEL } from './gun.js';
import { Plume } from '../fx/plume.js';
import { Bolts } from '../fx/bolts.js';
import { Bulbs } from '../fx/bulbs.js';
import { Wells } from '../fx/wells.js';
import { Pickups } from './pickups.js';
import { Enemies } from './enemies.js';
import { playShatter, playSample } from '../core/audio.js';

const _v = new THREE.Vector3();
const _d = new THREE.Vector3();
const _c = new THREE.Color();
const WHITE = new THREE.Color(1, 1, 1);

// Does the ray (o, unit d), forward only, pass within r of point p?
function rayTouches(o, d, p, r) {
  _v.subVectors(p, o);
  const t = _v.dot(d);
  if (t < -r) return false;
  return _v.lengthSq() - Math.max(0, t) ** 2 < r * r;
}

export class Game {
  constructor(scene, particles, player, skyUniforms) {
    this.particles = particles;
    this.player = player;
    this.crystals = new Crystals(scene, particles);
    this.shards = new Shards(scene, particles, { chains: false, max: 300 });
    this.paint = new Shards(scene, particles, {
      geometry: new THREE.IcosahedronGeometry(1, 1), additive: false, gravity: 5, drag: 1.4, trail: 0.6, thin: 0.55, stretch: 0.22, max: 500,
    });
    this.bolts = new Bolts(scene);
    this.bulbs = new Bulbs(scene);
    this.pixelScale = 600; // screen px per metre at 1 m (for point sizes); set each frame by main.js
    this.bulbs.load();
    this.wells = new Wells(scene, particles);
    // What crystal types get to touch when they explode.
    this.fx = {
      particles, player, crystals: this.crystals, shards: this.shards, paint: this.paint,
      bolts: this.bolts, bulbs: this.bulbs, pixelScale: () => this.pixelScale, wells: this.wells, schedule: (c, d, p) => this.schedule(c, d, p),
    };
    // Each gun has its own streak (consecutive direct hits with that gun).
    this.streaks = { right: new Streak(), left: new Streak() };
    this.nextSupernova = { right: T.supernovaStreak, left: T.supernovaStreak };
    // A "chain" is everything one trigger pull sets off; its size is the combo.
    this.chains = new Set();
    this._ctx = null; // the chain whose explosion is running right now
    this.now = 0;
    this.levelBestCombo = 0; // only a new best for the level is announced
    this.bestCombo = 0;
    this.onCombo = null; // (size) => void
    this.pickups = new Pickups(scene, particles, player);
    this.enemies = new Enemies(scene, particles, this.shards, player);
    this.guns = []; // set by main: upgrade levels decide whether gun pickups still spawn
    this.pickupTimer = { gun: T.pickups.gunFirst, heart: T.pickups.heartEvery };
    this.health = T.health.max;
    this.score = 0;
    this.over = false;
    this.onDamage = null; // () => void
    this.onGameOver = null; // () => void
    // A critter reaching you hurts, resets both streaks and strips both guns' power-ups.
    this.enemies.onReach = () => {
      this.damage(T.health.damage);
      for (const g of this.guns) g.setLevel(0);
    };

    this.plume = new Plume(scene, particles, skyUniforms);
    this.skyUniforms = skyUniforms;
    this.wave = 0;
    this.waveTotal = 0; // crystals this wave will send in total
    this.spawned = 0;
    this.spawnQueue = 0; // kept for the sim/test scripts: > 0 while the wave is still sending
    this.spawnTimer = 0;
    this.sinceHit = 0;
    this.lastBreak = new THREE.Vector3(0, 8, -12);
    this.breaksThisFrame = 0;
    this.stats = { shots: 0, hits: 0, chains: 0 };
    this.nextWave();
  }

  // A wave is a long, steady stream: the sky is kept topped up to waveAlive
  // crystals until waveTotal have been sent. Clearing the sky still triggers the plume.
  nextWave() {
    this.wave++;
    this.waveTotal = T.waveTotal + T.waveGrow * (this.wave - 1);
    this.spawned = 0;
    this.spawnQueue = this.waveTotal;
  }

  get remaining() { return this.crystals.count + this.spawnQueue; }

  _spawnOne() {
    const c = this.crystals.spawn(true);
    if (!c) return;
    this.spawned++;
    this.spawnQueue = this.waveTotal - this.spawned;
    // Some crystals come down to visit the player; touching one stings.
    if (Math.random() < T.visitorChance) {
      const r = this.player.rig.position;
      c.visit = new THREE.Vector3(r.x + (Math.random() - 0.5) * 3, 1.3 + Math.random() * 0.6, r.z - 0.8 - Math.random() * 1.2);
      c.hold = T.visitorHold;
    }
  }

  streakOf(hand) { return this.streaks[hand.name]; }

  // Start a trigger pull: everything it sets off belongs to this chain.
  beginShot(hand) {
    const chain = { hand, count: 0, last: this.now };
    this.chains.add(chain);
    return chain;
  }

  // One trigger pull with a single ray (sims / tests). Returns the hit distance or null on a miss.
  shoot(origin, dir, hand) {
    this.stats.shots++;
    const t = this.shootRay(origin, dir, hand, this.beginShot(hand));
    if (t === null) this.streakOf(hand).miss();
    return t;
  }

  // One ray (a bullet or pellet): hits the nearest crystal, critter or pickup. A hit is a
  // direct hit (that gun's streak +1). Returns the hit distance or null. Misses are judged per
  // trigger pull by the caller (a pull is a miss only if none of its pellets hit).
  shootRay(origin, dir, hand, chain) {
    const hc = this.crystals.raycast(origin, dir);
    const hp = this.pickups.raycast(origin, dir);
    const he = this.enemies.raycast(origin, dir);
    const tc = hc ? hc.t : Infinity, tp = hp ? hp.t : Infinity, te = he ? he.t : Infinity;
    if (te < tc && te <= tp) {
      this._directHit(hand, 80);
      this.enemies.kill(he.e, dir);
      this.addKill(hand);
      return te;
    }
    if (tp < tc) {
      this._directHit(hand, 60);
      this.pickups.collect(hp.p, hand);
      this.addKill(hand);
      return tp;
    }
    if (!hc) return null;
    this._directHit(hand, 60);
    this.shatter(hc.c, this.streakOf(hand).power, dir, false, chain);
    return hc.t;
  }

  // Beam: everything within radius of the ray this frame is a direct hit. Returns the hit count.
  beamSweep(origin, dir, radius, hand, chain) {
    let n = 0;
    const list = this.crystals.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      if (!rayTouches(origin, dir, c.pos, c.radius + radius)) continue;
      this._directHit(hand, 30);
      this.shatter(c, this.streakOf(hand).power, dir, false, chain);
      n++;
    }
    for (const e of [...this.enemies.list]) {
      if (!rayTouches(origin, dir, e.pos, this.enemies.radius + radius)) continue;
      this._directHit(hand, 30);
      this.enemies.kill(e, dir);
      this.addKill(hand);
      n++;
    }
    for (const p of [...this.pickups.list]) {
      if (p.state === 'fly' || !rayTouches(origin, dir, p.pos, p.def.radius + radius)) continue;
      this._directHit(hand, 30);
      this.pickups.collect(p, hand);
      this.addKill(hand);
      n++;
    }
    return n;
  }

  // Every kill (crystal, chain, black hole, critter, pickup) scores that gun's current streak, at least 1.
  addKill(hand) { this.score += Math.max(1, hand ? this.streakOf(hand).value : 0); }

  _directHit(hand, ms) {
    this.stats.hits++;
    this.streakOf(hand).hit();
    this.sinceHit = 0;
    this.player.haptic(1.0, ms, hand);
  }

  // Lose health. A critter hit (default) also resets both streaks; a light hit
  // (crystal touch) only stings.
  damage(n, { light = false } = {}) {
    if (this.over || n <= 0) return;
    this.health = Math.max(0, this.health - n);
    if (!light) for (const k in this.streaks) this.streaks[k].miss();
    for (const hand of Object.values(this.player.hands)) this.player.haptic(light ? 0.5 : 1.0, light ? 80 : 300, hand);
    playSample('hurt', { gain: light ? 0.35 : 1, rate: light ? 1.5 : 1 });
    this.onDamage?.(light);
    if (this.health <= 0) {
      this.over = true;
      this.onGameOver?.();
    }
  }

  heal(n) { this.health = Math.min(T.health.max, this.health + n); }

  // Start over: empty sky, full health, wave 1, guns back to single shot.
  reset() {
    this.crystals.list.length = 0;
    this.pickups.clear();
    this.enemies.clear();
    for (const w of this.wells.list) w.mesh.visible = false;
    this.wells.list.length = 0;
    this.bulbs.clear();
    for (const k in this.streaks) { this.streaks[k].miss(); this.streaks[k].best = 0; }
    this.chains.clear();
    this.levelBestCombo = this.bestCombo = 0;
    this.health = T.health.max;
    this.score = 0;
    this.over = false;
    this.detonating = this.waitingWave = this.brokeSincePlume = false;
    this.nextSupernova = { right: T.supernovaStreak, left: T.supernovaStreak };
    this.pickupTimer = { gun: T.pickups.gunFirst, heart: T.pickups.heartEvery };
    this.stats = { shots: 0, hits: 0, chains: 0 };
    for (const g of this.guns) g.setLevel(0);
    this.wave = 0;
    this.nextWave();
  }

  _updatePickups(dt, t) {
    if (this.over) { this.pickups.update(dt, t); return; }
    if (this.health < T.health.max) {
      this.pickupTimer.heart -= dt;
      if (this.pickupTimer.heart <= 0 && !this.pickups.list.some((p) => p.kind === 'heart')) {
        this.pickups.spawn('heart');
        this.pickupTimer.heart = T.pickups.heartEvery * (0.75 + Math.random() * 0.5);
      }
    }
    if (this.guns.some((g) => g.level < MAX_LEVEL)) {
      this.pickupTimer.gun -= dt;
      if (this.pickupTimer.gun <= 0 && !this.pickups.list.some((p) => p.kind === 'gun')) {
        this.pickups.spawn('gun');
        this.pickupTimer.gun = T.pickups.gunEvery * (0.75 + Math.random() * 0.5);
      }
    }
    this.pickups.update(dt, t);
  }

  // Crystals touching your head or hands sting a little (not a hit: no streak, no
  // score) and get knocked away. Each crystal can only sting once per cooldown.
  _checkTouches(t) {
    if (this.over) return;
    const P = this.player, tc = T.touch;
    P.camera.getWorldPosition(_v);
    for (const c of this.crystals.list) {
      if (c.pending > 0 || (c.touchT ?? -1e9) + tc.cooldown > t) continue;
      let from = null;
      let r = c.radius + tc.headRadius;
      if (c.pos.distanceToSquared(_v) < r * r) from = _v;
      else if (P.inXR) {
        r = c.radius + tc.handRadius;
        for (const h of Object.values(P.hands)) if (c.pos.distanceToSquared(h.pos) < r * r) { from = h.pos; break; }
      }
      if (!from) continue;
      c.touchT = t;
      _d.subVectors(c.pos, from).normalize();
      c.vel.addScaledVector(_d, tc.push);
      c.visit = null; c.target = null;
      this.damage(tc.damage, { light: true });
    }
  }

  // Break a crystal. power = explosion strength (tier multiplier for direct
  // hits, decayed for chains). Each type has its own explosion.
  // chain: the trigger pull this break belongs to (its size is the combo).
  shatter(c, power, impactDir, chained, chain = null) {
    this.crystals.remove(c);
    this.brokeSincePlume = true;
    this.lastBreak.copy(c.pos);
    this.breaksThisFrame++;
    const hand = chain?.hand;
    if (chain) { chain.count++; chain.last = this.now; }
    if (chained) {
      this.stats.chains++;
      if (T.chainCountsStreak && hand) this.streakOf(hand).hit();
    }
    this.addKill(hand);
    playShatter(c.type.name, hand ? this.streakOf(hand).tier : 0, chained);
    if (chained && this.breaksThisFrame === 1) this.player.haptic(Math.min(1, 0.2 + power * 0.08), 25);

    // Shared fracture: a few glass shards (decorative, they don't chain) + flash.
    const p = c.pos;
    const n = c.type.noFracture ? 0 : Math.min(14, Math.round(5 + power * 1.5));
    for (let i = 0; i < n; i++) {
      _d.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
      _d.addScaledVector(impactDir, 0.5).normalize();
      const sp = 3 + Math.random() * 3 * Math.sqrt(power);
      _c.copy(c.color).lerp(WHITE, Math.random() * 0.4);
      this.shards.emit(p.x, p.y, p.z, _d.x * sp, _d.y * sp, _d.z * sp, _c, 0, 0.5 + Math.random() * 0.3, 0.1 + 0.02 * power);
    }
    this.particles.emit(p.x, p.y, p.z, 0, 0, 0, WHITE, c.radius * 4 * Math.sqrt(power), 0.12);
    this.particles.emit(p.x, p.y, p.z, 0, 0, 0, c.color, c.radius * 8 * Math.sqrt(power), 0.3);

    // Anything this explosion sets off (scheduled breaks, paint blobs) joins the same chain.
    const prev = this._ctx;
    this._ctx = this.paint.curTag = chain;
    c.type.explode(this.fx, c, power, impactDir, hand ? this.streakOf(hand).value : 0);
    this._ctx = this.paint.curTag = prev;
  }

  // Queue a chained break (bolts, pulls, blasts) after a short delay.
  schedule(c, delay, power) {
    if (c.pending > 0 || power < T.minChainPower) return;
    c.pending = delay;
    c.pendingEnergy = power;
    c.pendingChain = this._ctx;
    if (this._ctx) this._ctx.last = Math.max(this._ctx.last, this.now + delay);
  }

  // Paint blob hits: power decays each hop; the break joins the blob's chain.
  onShardHit = (c, shardIndex) => {
    this.sinceHit = 0;
    const p = this.paint.energy[shardIndex] * T.chainKeep;
    this.paint.getVel(shardIndex, _v).normalize();
    this.shatter(c, p, _v, true, this.paint.tag[shardIndex]);
  };

  // A chain is finished once nothing of it has broken for a moment. Its size is the
  // combo; only a new best for the level (and at least comboMin) gets announced.
  _settleChains() {
    for (const ch of this.chains) {
      if (this.now - ch.last < T.comboSettle) continue;
      this.chains.delete(ch);
      this.bestCombo = Math.max(this.bestCombo, ch.count);
      if (ch.count >= T.comboMin && ch.count > this.levelBestCombo) {
        this.levelBestCombo = ch.count;
        this.onCombo?.(ch.count);
      }
    }
  }

  update(dt, t) {
    this.breaksThisFrame = 0;
    this.sinceHit += dt;
    this.now = t;
    for (const k in this.streaks) this.streaks[k].update(dt);

    // Spawning: keep the sky topped up while the wave still has crystals to send.
    if (!this.over && !this.plume.active && !this.detonating && this.spawnQueue > 0) {
      this.spawnTimer -= dt;
      const want = this.crystals.count < T.waveAlive;
      if (this.spawnTimer <= 0 && want) {
        this.spawnTimer = this.spawned < T.waveAlive ? 0.12 : T.spawnInterval; // fast fill at wave start
        this._spawnOne();
      }
    }

    this.crystals.update(dt, t);

    // Delayed shatters from blasts and supernova.
    const list = this.crystals.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      if (c.pending > 0) {
        c.pending -= dt;
        if (c.pending <= 0) {
          _v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
          this.shatter(c, c.pendingEnergy, _v, true, c.pendingChain);
        }
      }
    }

    this.shards.update(dt, this.crystals, this.onShardHit);
    this.paint.update(dt, this.crystals, this.onShardHit);
    this.bolts.update(dt);
    this.bulbs.update(dt);
    this.wells.update(dt, this.crystals);
    this.player.camera.getWorldPosition(_v);
    this.wells.lens(_v, this.skyUniforms, this.crystals);
    this._updatePickups(dt, t);
    if (!this.over) this.enemies.update(dt, t);
    this._checkTouches(t);

    // Every supernovaStreak (20, 40, 60...) on one gun detonates the whole sky,
    // rippling out from the last break; it all counts as that shot's chain.
    for (const hand of Object.values(this.player.hands)) {
      const st = this.streakOf(hand);
      if (st.value === 0) this.nextSupernova[hand.name] = T.supernovaStreak;
      if (st.value >= this.nextSupernova[hand.name] && list.length) {
        this.nextSupernova[hand.name] += T.supernovaStreak;
        this.detonating = true; // hold spawning so the sky really clears
        let chain = null;
        for (const ch of this.chains) if (ch.hand === hand) chain = ch; // the newest shot of that gun
        for (const c of list) {
          c.pending = 0.1 + c.pos.distanceTo(this.lastBreak) / 35;
          c.pendingEnergy = st.power;
          c.pendingChain = chain;
        }
        if (chain) chain.last = this.now + 1.5;
      }
    }
    this._settleChains();

    // Sky cleared: reward plume, then the next wave.
    // Sky cleared (by a supernova, a cascade or the end of the wave): reward plume.
    // Spawning pauses during the plume; if the wave is used up, the next one starts after.
    if (!this.plume.active && list.length === 0 && this.brokeSincePlume && !this.waitingWave) {
      this.detonating = false;
      this.brokeSincePlume = false;
      this.plume.start(this.lastBreak);
      this.player.haptic(1.0, 500);
      this.waitingWave = true;
    }
    this.plume.update(dt, t);
    if (this.waitingWave && !this.plume.active) {
      this.waitingWave = false;
      if (this.spawnQueue <= 0) this.nextWave();
    }
  }
}
