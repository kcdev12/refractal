import * as THREE from 'three';
import { T } from './tuning.js';
import { Crystals } from './crystals.js';
import { Shards } from './shards.js';
import { Combo } from './combo.js';
const DIRECT = ['scatter', 'beam', 'grenade']; // weapons that can drop directly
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
const NEUTRAL = { gain: 1, kind: null, air: false };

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
      geometry: new THREE.IcosahedronGeometry(1, 2), liquid: true, gravity: 6, drag: 1.2, trail: 0.6, stretch: 0.5, max: 500, blastHit: true,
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
      blast: (src, R, p, speed) => this.blast(src, R, p, speed),
    };
    // Each gun has its own combo (consecutive direct hits with that gun).
    this.combos = { right: new Combo(), left: new Combo() };
    // Style of the current trigger pull per gun (style.js): how much each direct hit adds to the combo.
    this.shotStyle = { right: NEUTRAL, left: NEUTRAL };
    this.onStyle = null; // (pos, style) => void: the first style/air hit of a trigger pull
    this.nextSupernova = { right: T.supernovaCombo, left: T.supernovaCombo };
    // A "chain" (chain reaction) is everything one trigger pull sets off.
    this.chains = new Set();
    this._ctx = null; // the chain whose explosion is running right now
    this.now = 0;
    this.levelBestChain = 0; // biggest chain reaction this level (tally)
    this.bestChain = 0;
    this.onChain = null; // (tier 5..100, size) => void: a chain reaction of chainMin+ crystals settled
    this.onComboTier = null; // (combo, hand) => void: a gun's combo reached a callout tier
    this.pickups = new Pickups(scene, particles, player);
    this.enemies = new Enemies(scene, particles, this.shards, player);
    this.guns = []; // set by main: upgrade levels decide whether gun pickups still spawn
    this.pickupTimer = { gun: T.pickups.gunFirst, heart: T.pickups.heartEvery };
    this.health = T.health.max;
    this.score = 0;
    this.stats = { shots: 0, hits: 0, chains: 0 };
    this.over = false;
    this.onDamage = null; // () => void
    this.onGameOver = null; // () => void
    // A critter reaching you hurts, resets both combos and strips both guns' power-ups.
    this.enemies.onReach = () => {
      this.damage(T.health.damage);
      for (const g of this.guns) g.setLevel(0);
    };

    this.skyUniforms = skyUniforms;
    // Spawning is driven by the level director (director.js): it ramps these from calm to chaos.
    this.spawning = false;
    this.aliveTarget = 10; // the sky is kept topped up to this many crystals
    this.spawnInterval = 1; // s between top-up spawns
    this.finale = false; // last stretch of a level: clustered spawns and sparks setting off chains
    this.sparkTimer = 0;
    this.spawnTimer = 0;
    this.onReset = null; // the director restarts at level 1
    this.sinceHit = 0;
    this.lastBreak = new THREE.Vector3(0, 8, -12);
    this.breaksThisFrame = 0;
  }

  _spawnOne() {
    // Finale: half the crystals pop in right next to an existing one, so the sky clumps up and chains run wild.
    const list = this.crystals.list;
    const near = this.finale && list.length && Math.random() < 0.5 ? list[Math.floor(Math.random() * list.length)] : null;
    const c = this.crystals.spawn(!near);
    if (!c) return;
    if (near) { c.pos.copy(near.pos).add(_v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(1.8 + Math.random() * 1.5)); return; }
    // Some crystals come down to visit the player; touching one stings.
    if (Math.random() < T.visitorChance) {
      const r = this.player.rig.position;
      const a = Math.random() * Math.PI * 2, d = 0.9 + Math.random() * 1.2; // any side, behind too
      c.visit = new THREE.Vector3(r.x + Math.cos(a) * d, 1.3 + Math.random() * 0.6, r.z + Math.sin(a) * d);
      c.hold = T.visitorHold;
    }
  }

  comboOf(hand) { return this.combos[hand.name]; }

  // The style of this gun's trigger pull (main.js sets it before the pull's rays).
  setStyle(hand, st) { this.shotStyle[hand.name] = st || NEUTRAL; }

  // Start a trigger pull: everything it sets off belongs to this chain.
  beginShot(hand) {
    const chain = { hand, count: 0, last: this.now };
    this.chains.add(chain);
    return chain;
  }

  // What an aim ray would hit first (no side effects): its distance, or null. For the sights.
  peek(o, d) {
    let t = Infinity;
    for (const r of [this.crystals.raycast(o, d), this.pickups.raycast(o, d), this.enemies.raycast(o, d)]) if (r && r.t < t) t = r.t;
    return t < Infinity ? t : null;
  }

  // One trigger pull with a single ray (sims / tests). Returns the hit distance or null on a miss.
  shoot(origin, dir, hand) {
    this.stats.shots++;
    this.setStyle(hand, null);
    const t = this.shootRay(origin, dir, hand, this.beginShot(hand));
    if (t === null) this.comboOf(hand).miss();
    return t;
  }

  // One ray (a bullet or pellet): hits the nearest crystal, critter or pickup. A hit is a
  // direct hit (that gun's combo +1). Returns the hit distance or null. Misses are judged per
  // trigger pull by the caller (a pull is a miss only if none of its pellets hit).
  shootRay(origin, dir, hand, chain) {
    const hc = this.crystals.raycast(origin, dir);
    const hp = this.pickups.raycast(origin, dir);
    const he = this.enemies.raycast(origin, dir);
    const tc = hc ? hc.t : Infinity, tp = hp ? hp.t : Infinity, te = he ? he.t : Infinity;
    if (te < tc && te <= tp) {
      this._directHit(hand, 80, he.e.pos, chain);
      this.enemies.kill(he.e, dir);
      this.addKill(hand);
      return te;
    }
    if (tp < tc) {
      this._directHit(hand, 60, hp.p.pos, chain);
      this.pickups.collect(hp.p, hand);
      this.addKill(hand);
      return tp;
    }
    if (!hc) return null;
    this._directHit(hand, 60, hc.c.pos, chain);
    this.shatter(hc.c, this.comboOf(hand).power, dir, false, chain);
    return hc.t;
  }

  // Beam: everything within radius of the ray this frame is a direct hit. Returns the hit count.
  beamSweep(origin, dir, radius, hand, chain) {
    let n = 0;
    const list = this.crystals.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      if (!rayTouches(origin, dir, c.pos, c.radius + radius)) continue;
      this._directHit(hand, 30, c.pos, chain);
      this.shatter(c, this.comboOf(hand).power, dir, false, chain);
      n++;
    }
    for (const e of [...this.enemies.list]) {
      if (!rayTouches(origin, dir, e.pos, this.enemies.radius + radius)) continue;
      this._directHit(hand, 30, e.pos, chain);
      this.enemies.kill(e, dir);
      this.addKill(hand);
      n++;
    }
    for (const p of [...this.pickups.list]) {
      if (p.state === 'fly' || !rayTouches(origin, dir, p.pos, p.def.radius + radius)) continue;
      this._directHit(hand, 30, p.pos, chain);
      this.pickups.collect(p, hand);
      this.addKill(hand);
      n++;
    }
    return n;
  }

  // Every kill (crystal, chain, black hole, critter, pickup) scores that gun's current combo, at least 1.
  addKill(hand) { this.score += Math.max(1, hand ? this.comboOf(hand).value : 0); }

  // A direct gun hit: the combo grows by this pull's style gain (1, 2 for style, x2 in the air).
  _directHit(hand, ms, pos, chain) {
    this.stats.hits++;
    const st = this.shotStyle[hand.name];
    this._comboHit(hand, st.gain);
    if (st.gain > 1 && pos && chain && !chain.styled) { chain.styled = true; this.onStyle?.(pos, st); }
    this.sinceHit = 0;
    this.player.haptic(1.0, ms, hand);
  }

  // Lose health. A critter hit (default) also resets both combos; a light hit
  // (crystal touch) only stings.
  damage(n, { light = false } = {}) {
    if (this.over || n <= 0) return;
    this.health = Math.max(0, this.health - n);
    if (!light) for (const k in this.combos) this.combos[k].reset();
    for (const hand of Object.values(this.player.hands)) this.player.haptic(light ? 0.5 : 1.0, light ? 80 : 300, hand);
    playSample('hurt', { gain: light ? 0.35 : 1, rate: light ? 1.5 : 1 });
    this.onDamage?.(light);
    if (this.health <= 0) {
      this.over = true;
      this.onGameOver?.();
    }
  }

  heal(n) { this.health = Math.min(T.health.max, this.health + n); }

  // Empty the sky between levels: crystals, wells, fractal bursts, pickups, critters.
  clearSky() {
    this.crystals.list.length = 0;
    this.pickups.clear();
    this.enemies.clear();
    for (const w of this.wells.list) w.mesh.visible = false;
    this.wells.list.length = 0;
    this.bulbs.clear();
    this.chains.clear();
  }

  // Start over (game over): empty sky, full health, score 0, guns back to single shot, level 1.
  reset() {
    this.crystals.list.length = 0;
    this.pickups.clear();
    this.enemies.clear();
    for (const w of this.wells.list) w.mesh.visible = false;
    this.wells.list.length = 0;
    this.bulbs.clear();
    for (const k in this.combos) { this.combos[k].reset(); this.combos[k].best = 0; }
    this.chains.clear();
    this.levelBestChain = this.bestChain = 0;
    this.health = T.health.max;
    this.score = 0;
    this.over = false;
    this.detonating = false;
    this.finale = false;
    this.nextSupernova = { right: T.supernovaCombo, left: T.supernovaCombo };
    this.pickupTimer = { gun: T.pickups.gunFirst, heart: T.pickups.heartEvery };
    this.stats = { shots: 0, hits: 0, chains: 0 };
    for (const g of this.guns) g.setLevel(0);
    this.onReset?.();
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
    // Gun drops: one at a time, often. Some are a top weapon straight away (no working up through
    // double and triple first); the rest are a one-step upgrade. Either one refills the ammo.
    this.pickupTimer.gun -= dt;
    if (this.pickupTimer.gun <= 0 && !this.pickups.list.some((p) => p.kind.startsWith('gun'))) {
      const direct = DIRECT.filter((w) => this.pickups.has(`gun:${w}`));
      const kind = direct.length && Math.random() < T.pickups.direct ? `gun:${direct[Math.floor(Math.random() * direct.length)]}` : 'gun';
      this.pickups.spawn(kind);
      this.pickupTimer.gun = T.pickups.gunEvery * (0.75 + Math.random() * 0.5);
    }
    this.pickups.update(dt, t);
  }

  // Crystals touching your head or hands sting a little (not a hit: no combo, no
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
  // chain: the trigger pull this break belongs to (its size is the chain reaction).
  shatter(c, power, impactDir, chained, chain = null) {
    this.crystals.remove(c);
    this.lastBreak.copy(c.pos);
    this.breaksThisFrame++;
    const hand = chain?.hand;
    if (chain) { chain.count++; chain.last = this.now; }
    if (chained) {
      this.stats.chains++;
      if (T.chainCountsCombo && hand) this._comboHit(hand);
    }
    this.addKill(hand);
    playShatter(c.type.name, hand ? this.comboOf(hand).tier : 0, chained);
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
    c.type.explode(this.fx, c, power, impactDir, hand ? this.comboOf(hand).value : 0);
    this._ctx = this.paint.curTag = prev;
  }

  // A blast (Mandelbulb bloom, paint splash): every crystal the blast reaches (its edge inside
  // R of the centre) shatters when the blast front gets there (front speed m/s) and carries the
  // chain on. Blast hops don't fizzle at minChainPower; they keep going (each hop weaker and
  // smaller) down to blastMinPower.
  blast(src, R, power, speed) {
    const p = power * T.chainKeep;
    if (p < T.blastMinPower) return 0;
    let n = 0;
    for (const o of this.crystals.list) {
      if (o === src || o.pending > 0) continue;
      const d = o.pos.distanceTo(src.pos);
      if (d - o.radius < R) { this.schedule(o, 0.05 + Math.max(0, d - o.radius) / speed, p, true); n++; }
    }
    return n;
  }

  // Queue a chained break (bolts, pulls, blasts) after a short delay.
  schedule(c, delay, power, force = false) {
    if (c.pending > 0 || (!force && power < T.minChainPower)) return;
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

  // A chain reaction is finished once nothing of it has broken for a moment. Every one of
  // at least chainMin crystals is announced at the highest tier it reached (5, 10, ... 100).
  _settleChains() {
    for (const ch of this.chains) {
      if (this.now - ch.last < T.chainSettle) continue;
      this.chains.delete(ch);
      this.bestChain = Math.max(this.bestChain, ch.count);
      this.levelBestChain = Math.max(this.levelBestChain, ch.count);
      if (ch.count >= Math.max(5, T.chainMin)) this.onChain?.(Math.min(100, Math.floor(ch.count / 5) * 5), ch.count);
    }
  }

  // A direct hit with a gun: its combo +gain, with a callout at 5, 10, 15, 20, then every 10
  // (a style hit can jump past a tier: the highest one crossed is called).
  _comboHit(hand, gain = 1) {
    const cb = this.comboOf(hand);
    const prev = cb.value;
    cb.hit(gain);
    for (let n = cb.value; n > prev; n--) {
      if (n === 5 || n === 10 || n === 15 || (n >= 20 && n % 10 === 0)) { this.onComboTier?.(n, hand); break; }
    }
  }

  update(dt, t) {
    this.breaksThisFrame = 0;
    this.sinceHit += dt;
    this.now = t;
    for (const k in this.combos) this.combos[k].update(dt);

    // Spawning: keep the sky topped up to the director's target.
    if (!this.over && !this.detonating && this.spawning) {
      this.spawnTimer -= dt;
      const want = this.crystals.count < Math.min(T.maxCrystals, this.aliveTarget);
      if (this.spawnTimer <= 0 && want) {
        this.spawnTimer = this.spawnInterval;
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

    // Every supernovaCombo (20, 40, 60...) on one gun detonates the whole sky,
    // rippling out from the last break; it all counts as that shot's chain.
    for (const hand of Object.values(this.player.hands)) {
      const st = this.comboOf(hand);
      // After a miss halves the combo, the next detonation is the next multiple above it.
      if (st.value < this.nextSupernova[hand.name] - T.supernovaCombo) this.nextSupernova[hand.name] = (Math.floor(st.value / T.supernovaCombo) + 1) * T.supernovaCombo;
      if (st.value >= this.nextSupernova[hand.name] && list.length) {
        this.nextSupernova[hand.name] += T.supernovaCombo;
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

    // Sky cleared (a supernova or a cascade): spawning resumes.
    if (list.length === 0) this.detonating = false;

    // Finale: the sky itself sets off chain reactions here and there.
    if (this.finale && !this.over && list.length) {
      this.sparkTimer -= dt;
      if (this.sparkTimer <= 0) {
        this.sparkTimer = T.level.sparkEvery * (0.5 + Math.random());
        const c = list[Math.floor(Math.random() * list.length)];
        if (c.pending <= 0) this.shatter(c, T.level.sparkPower * T.explosionScale, _v.set(0, -1, 0), true, null);
      }
    }
  }
}
