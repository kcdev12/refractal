import * as THREE from 'three';
import { T } from './tuning.js';
import { Crystals } from './crystals.js';
import { Shards } from './shards.js';
import { Combo } from './combo.js';
import { LEVELS as TIERS } from './gun.js';
import { Rays } from '../fx/rays.js';
import { Bolts } from '../fx/bolts.js';
import { Bulbs } from '../fx/bulbs.js';
import { Wells } from '../fx/wells.js';
import { Pickups } from './pickups.js';
import { Enemies } from './enemies.js';
import { Grenades } from './grenades.js';
import { Traps } from './trap.js';
import { Spider } from './spider.js';
import { Crawlers } from './crawlers.js';
import { Burrowers } from './burrowers.js';
import { Clap } from './clap.js';
import { Bombs } from './bombs.js';
import { Boss } from './boss.js';
import { Serpent } from './serpent.js';
import { Shield } from './shield.js';
import { Wedges } from './wedges.js';
import { Shockwaves } from '../fx/shockwave.js';
import { playShatter, playSample } from '../core/audio.js';
import { PAL } from './palette.js';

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
    this.scene = scene;
    this.particles = particles;
    this.player = player;
    this.crystals = new Crystals(scene, particles);
    this.shards = new Shards(scene, particles, { chains: false, max: 300 });
    this.paint = new Shards(scene, particles, {
      geometry: new THREE.IcosahedronGeometry(1, 2), liquid: true, gravity: 6, drag: 1.2, trail: 0.6, stretch: 0.5, max: 500, blastHit: true,
    });
    this.bolts = new Bolts(scene);
    this.seeds = new Shards(scene, particles, { chains: false, max: 200, gravity: 0, drag: 0, trail: 0.6, thin: 0.5 }); // spore seeker seeds
    this.rays = new Rays(scene); // prism rays, gyro rings
    this.bulbs = new Bulbs(scene);
    this.pixelScale = 600; // screen px per metre at 1 m (for point sizes); set each frame by main.js
    this.bulbs.load();
    this.wells = new Wells(scene, particles);
    // What crystal types get to touch when they explode.
    this.fx = {
      particles, player, crystals: this.crystals, shards: this.shards, paint: this.paint,
      bolts: this.bolts, bulbs: this.bulbs, pixelScale: () => this.pixelScale, wells: this.wells, schedule: (c, d, p) => this.schedule(c, d, p),
      blast: (src, R, p, speed) => this.blast(src, R, p, speed), seeds: this.seeds, rays: this.rays,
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
    this.grenades = new Grenades(scene, particles, this);
    this.traps = new Traps(scene, particles, this);
    this.clap = new Clap(scene, particles, this);
    this.bombs = new Bombs(scene, particles, this);
    this.boss = new Boss(scene, particles, this.shards, player, this);
    this.serpent = new Serpent(scene, particles, this.shards, player, this);
    this.spider = new Spider(scene, particles, this.shards, player, this);
    this.shield = new Shield(scene, particles, player);
    this.wedges = new Wedges(scene, particles, this.shards, player, this);
    this.wedges.onCount = () => this.shield.setCount(this.wedges.charges, this.wedges.list.length);
    this.bossBeamCd = 0;
    this.waves = null; // Shockwaves, made once main.js hands over the refraction pass (initWaves)
    this.killWaves = []; // shockwaves that shatter what their front passes
    this.enemies = new Enemies(scene, particles, this.shards, player);
    this.enemies.game = this;
    this.crawlers = new Crawlers(scene, particles, this.shards, player, this);
    this.burrowers = new Burrowers(scene, particles, this.shards, player, this);
    this.guns = []; // set by main: upgrade levels decide whether gun pickups still spawn
    this.pickupTimer = { gun: T.pickups.gunFirst, heart: T.pickups.heartEvery };
    this.health = T.health.max;
    this.score = 0;
    this.stats = { shots: 0, hits: 0, chains: 0, style: 0 };
    this.over = false;
    this.onDamage = null; // () => void
    this.onGameOver = null; // () => void
    // A critter reaching you hurts, resets both combos and strips both guns' power-ups.
    this.enemies.onReach = this.crawlers.onReach = () => {
      this.damage(T.health.damage);
      for (const g of this.guns) g.setLevel(0);
    };
    this.burrowers.onReach = () => this.damage(T.burrow.damage); // a small bite: no combo reset, no power-up loss

    this.skyUniforms = skyUniforms;
    // Spawning is driven by the level director (director.js): it ramps these from calm to chaos.
    this.spawning = false;
    this.active = false; // a level is running (not waiting at the start button, clearing or warping)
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

  initWaves(refraction) {
    this.waves = new Shockwaves(this.scene, refraction);
    this.serpent.useRefraction(refraction);
  }

  // The boss health bar, if a boss is up: { hp, max, label }.
  bossBar() {
    if (this.boss.active) return { hp: this.boss.hp, max: T.boss.hp, label: 'BOSS' };
    if (this.serpent.active) return { hp: this.serpent.hp, max: T.serpent.hp, label: 'SERPENT' };
    if (this.spider.active) return { hp: this.spider.hp, max: T.spider.hp, label: 'SPIDER' };
    return null;
  }

  // A serpent body segment shatters (shot, wave, clap or the chain running along the body): it scores
  // as a chain kill, sets off crystals near it, and the shatter carries on to its neighbours.
  serpentSegmentBreak(s, power, chain, score = true) {
    if (!this.serpent.breakSegment(s)) return;
    const hand = chain?.hand;
    if (chain) { chain.count++; chain.last = this.now; }
    if (score) this.addKill(hand);
    playShatter('mandelbrot', hand ? this.comboOf(hand).tier : 0, true);
    const prev = this._ctx;
    this._ctx = chain;
    this.blast({ pos: s.pos }, T.serpent.blastReach * Math.sqrt(Math.max(0.5, power)), Math.max(power, 1), 14);
    this._ctx = prev;
    this.serpent.scheduleNeighbours(s, power, chain);
  }

  // Ground height under (x, z): the level's own terrain if it has one, else 0.
  groundY(x, z) { return this.director?.env?.ground?.(x, z) ?? 0; }

  // Everything a grenade can hit besides crystals: { pos, radius, kind, ref }.
  targetsForGrenade() {
    const out = this._tg || (this._tg = []);
    out.length = 0;
    for (const e of this.enemies.list) out.push({ pos: e.pos, radius: this.enemies.radius, kind: 'critter', ref: e });
    for (const e of this.crawlers.list) out.push({ pos: this.crawlers.centerOf(e), radius: this.crawlers.radius, kind: 'crawler', ref: e, kill: (d) => this.crawlers.kill(e, d) });
    for (const e of this.burrowers.list) out.push({ pos: this.burrowers.centerOf(e), radius: 0.35, kind: 'burrower', ref: e, kill: (d) => this.burrowers.kill(e, d) });
    const n = out.length;
    this.serpent.targets(out);
    for (let i = n; i < out.length; i++) { const s = out[i].ref; out[i].kill = () => this.serpentSegmentBreak(s, 1.5, this._ctx, false); }
    return out;
  }

  // A grenade round burst: a direct impact counts as a direct hit; then a big shockwave (air) or a
  // low pulse spreading along the ground. Everything its front passes shatters, as chain kills.
  grenadeBurst(g, hit, ground) {
    const G = T.grenade, hand = g.hand, chain = g.chain;
    const prevCtx = this._ctx;
    this._ctx = chain;
    g.direct = false;
    const st = g.style;
    if (hit?.serpent) { // the serpent: the core hurts it, a body segment shatters
      g.direct = true;
      this.stats.hits++;
      this._comboHit(hand, st.gain);
      if (hit.serpent === 'weak') { this.serpent.hit(); this.addKill(hand); } else this.serpentSegmentBreak(hit.serpent, this.comboOf(hand).power, chain);
      hit = null;
    }
    if (hit?.spider) { // the spider: the eye hurts it, the armour just sets the round off
      if (hit.spider === 'weak') { g.direct = true; this.stats.hits++; this._comboHit(hand, st.gain); this.spider.hit(); this.addKill(hand); }
      hit = null;
    }
    if (hit?.boss) { // a round on the boss: the head top hurts it, the armour just sets it off
      if (hit.boss === 'weak') {
        g.direct = true;
        this.stats.hits++;
        this._comboHit(hand, st.gain);
        this.boss.hit();
        this.addKill(hand);
      }
      hit = null;
    }
    if (hit) {
      g.direct = true;
      this.stats.hits++;
      this._comboHit(hand, st.gain);
      if (st.gain > 1) this.onStyle?.(g.pos, st);
      this.player.haptic(1.0, 60, hand);
      if (hit.crystal) this.shatter(hit.crystal, this.comboOf(hand).power, g.vel.clone().normalize(), false, chain);
      else this._killTarget(hit.enemy, g.vel.clone().normalize(), hand);
    }
    this._ctx = prevCtx;
    const power = this.comboOf(hand).power;
    const R = G.radius * (0.75 + 0.25 * power) * (ground ? G.groundScale : 1);
    const pos = g.pos.clone();
    if (ground) pos.y = this.groundY(pos.x, pos.z);
    const w = this.waves?.spawn(pos, R, { time: G.time, ground, amp: G.refract, tint: 0.5 + Math.random() * 0.5 });
    this.killWaves.push({ w, pos, R, ground, power, chain, hand, g, kills: 0, t: 0 });
    playSample('shockwave', { gain: 1, rate: 0.95 + Math.random() * 0.1 });
    const c = _c.copy(PAL.cur.bullet[1]);
    this.particles.emit(pos.x, pos.y, pos.z, 0, 0, 0, WHITE, 2.5, 0.15);
    this.particles.emit(pos.x, pos.y, pos.z, 0, 0, 0, c, 6, 0.35);
    for (let i = 0; i < 24; i++) {
      _d.set(Math.random() - 0.5, ground ? Math.random() * 0.3 : Math.random() - 0.5, Math.random() - 0.5).normalize();
      this.particles.emit(pos.x, pos.y, pos.z, _d.x * 14, _d.y * 14, _d.z * 14, c, 0.25, 0.5, 1);
    }
    for (const hnd of Object.values(this.player.hands)) this.player.haptic(0.6, 120, hnd);
  }

  // A sphere of destruction (the overhead clap): a shockwave from pos out to radius R over time s;
  // everything its front passes shatters as part of chain.
  killSphere(pos, R, time, chain) {
    const hand = chain?.hand || this.player.hands.right;
    const power = Math.max(this.combos.right.power, this.combos.left.power, 2 * T.explosionScale);
    this.waves?.spawn(pos, R, { time, amp: T.grenade.refract * 1.2, tint: 1 });
    this.killWaves.push({ pos: pos.clone(), R, ground: false, power, chain, hand, g: null, kills: 0, t: 0, time });
  }

  // Everything within r of the ray shatters (the clap beam): crystals, critters, crawlers.
  killAlongRay(o, dir, r, chain) {
    const hand = chain?.hand || this.player.hands.right;
    const power = Math.max(this.combos.right.power, this.combos.left.power, 2 * T.explosionScale);
    const prev = this._ctx;
    this._ctx = chain;
    const list = this.crystals.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      if (c.pending > 0 || !rayTouches(o, dir, c.pos, c.radius + r)) continue;
      this.shatter(c, power * T.chainKeep, dir, true, chain);
    }
    if (this.boss.active) for (const s of this.boss.shots) if (rayTouches(o, dir, s.pos, 0.3 + r)) this.boss.popShot(s);
    if (this.spider.active && this.spider.state !== 'dying' && (this.spiderRayCd || 0) <= this.now && rayTouches(o, dir, this.spider.eyeWorld, 0.6 + r)) {
      this.spiderRayCd = this.now + 0.4; // the clap beam: a hit every 0.4 s while it's on the spider
      this.spider.hit();
      this.addKill(hand);
    }
    for (const e of [...this.targetsForGrenade()]) {
      if (!rayTouches(o, dir, e.pos, e.radius + r)) continue;
      this._killTarget(e, dir, hand);
      if (chain) chain.count++;
    }
    this._ctx = prev;
  }

  // A critter / crawler shattered by a grenade, a clap or a wave (chain kills don't hurt them otherwise).
  _killTarget(target, dir, hand) {
    if (target.kind === 'critter') this.enemies.kill(target.ref, dir);
    else target.kill?.(dir);
    this.addKill(hand);
  }

  // Shockwave fronts: everything the front has passed shatters (chain kills of that trigger pull).
  _updateKillWaves(dt) {
    for (let i = this.killWaves.length - 1; i >= 0; i--) {
      const k = this.killWaves[i];
      k.t += dt;
      const f = Math.min(1, k.t / (k.time || T.grenade.time));
      const front = k.R * (1 - Math.pow(1 - f, 2.2));
      if (k.chain) k.chain.last = this.now;
      const inside = (p, r) => {
        _v.subVectors(p, k.pos);
        if (k.ground) {
          if (_v.y > T.grenade.groundHeight + front * 0.22) return false;
          _v.y = 0;
        }
        return _v.length() - r <= front;
      };
      const prev = this._ctx;
      this._ctx = k.chain;
      const list = this.crystals.list;
      for (let j = list.length - 1; j >= 0; j--) {
        const c = list[j];
        if (c.pending > 0 || !inside(c.pos, c.radius)) continue;
        _d.subVectors(c.pos, k.pos).normalize();
        this.shatter(c, k.power * T.chainKeep, _d, true, k.chain);
        k.kills++;
      }
      if (this.boss.active) for (const s of this.boss.shots) if (inside(s.pos, 0.3)) this.boss.popShot(s);
      if (this.spider.active && this.spider.state !== 'dying' && !k.spiderHit && inside(this.spider.eyeWorld, 0.6)) {
        k.spiderHit = true; // one hit per wave
        this.spider.hit();
        this.addKill(k.hand);
      }
      for (const e of [...this.targetsForGrenade()]) {
        if (!inside(e.pos, e.radius)) continue;
        _d.subVectors(e.pos, k.pos).normalize();
        this._killTarget(e, _d, k.hand);
        if (k.chain) k.chain.count++;
        k.kills++;
      }
      this._ctx = prev;
      if (f >= 1) {
        this.killWaves.splice(i, 1);
        // The trigger pull: a hit if the round struck something or the wave broke anything, else a miss.
        if (k.g && !k.g.direct) {
          if (k.kills) { this.stats.hits++; this._comboHit(k.hand, k.g.style.gain); } else this.comboOf(k.hand).miss();
        }
      }
    }
  }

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
    for (const r of [this.crystals.raycast(o, d), this.pickups.raycast(o, d), this.enemies.raycast(o, d), this.crawlers.raycast(o, d), this.boss.raycast(o, d), this.serpent.raycast(o, d), this.spider.raycast(o, d)]) if (r && r.t < t) t = r.t;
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
    let hw = this.crawlers.raycast(origin, dir);
    const hu = this.burrowers.raycast(origin, dir);
    if (hu && (!hw || hu.t < hw.t)) hw = { e: hu.e, t: hu.t, burrower: true };
    const tc = hc ? hc.t : Infinity, tp = hp ? hp.t : Infinity, te = he ? he.t : Infinity, tw = hw ? hw.t : Infinity;
    // Boss: only the red top of its head counts; the armour stops the shot (no hit, no miss).
    // Its green projectiles can be shot down.
    const hb = this.boss.raycast(origin, dir), hs = this.boss.active ? this.boss.raycastShots(origin, dir) : null;
    const tb = hb ? hb.t : Infinity, ts = hs ? hs.t : Infinity;
    if (Math.min(tb, ts) < Math.min(tc, tp, te, tw)) {
      if (ts < tb) { this.boss.popShot(hs.s); return ts; }
      _v.copy(origin).addScaledVector(dir, tb);
      if (hb.weak) {
        this._directHit(hand, 120, _v, chain);
        this.boss.hit();
        this.addKill(hand);
      } else this.boss.ping(_v);
      return tb;
    }
    // Spider: only its big red eye counts; the armour stops the shot.
    const hd = this.spider.raycast(origin, dir), td = hd ? hd.t : Infinity;
    if (td < Math.min(tc, tp, te, tw)) {
      _v.copy(origin).addScaledVector(dir, td);
      if (hd.weak) { this._directHit(hand, 120, _v, chain); this.spider.hit(); this.addKill(hand); } else this.spider.ping(_v);
      return td;
    }
    // Serpent: the core (jaws open) hurts it; a body segment shatters and chains; the skull blocks.
    const hz = this.serpent.raycast(origin, dir), tz = hz ? hz.t : Infinity;
    if (tz < Math.min(tc, tp, te, tw)) {
      _v.copy(origin).addScaledVector(dir, tz);
      if (hz.weak) {
        this._directHit(hand, 120, _v, chain);
        this.serpent.hit();
        this.addKill(hand);
      } else if (hz.seg) {
        this._directHit(hand, 60, _v, chain);
        this.serpentSegmentBreak(hz.seg, this.comboOf(hand).power, chain);
      } else this.boss.ping(_v);
      return tz;
    }
    if (tw < tc && tw <= tp && tw <= te) {
      this._directHit(hand, 80, hw.e.pos, chain);
      if (hw.burrower) this.burrowers.kill(hw.e, dir); else this.crawlers.kill(hw.e, dir);
      this.addKill(hand);
      return tw;
    }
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
    if (this.boss.active) {
      for (const s of this.boss.shots) if (rayTouches(origin, dir, s.pos, 0.3 + radius)) this.boss.popShot(s);
      if (this.bossBeamCd <= 0 && this.boss.state !== 'dying' && rayTouches(origin, dir, this.boss.weakWorld, T.boss.weakRadius + radius)
        && -dir.dot(this.boss.weakNormal) > 0.15) {
        this.bossBeamCd = 0.3; // a beam can't melt it in one sweep
        this._directHit(hand, 120, this.boss.weakWorld, chain);
        this.boss.hit();
        this.addKill(hand);
        n++;
      }
    }
    if (this.spider.active && this.bossBeamCd <= 0 && this.spider.state !== 'dying'
      && rayTouches(origin, dir, this.spider.eyeWorld, T.spider.weakRadius + radius) && -dir.dot(this.spider.eyeNormal) > 0.1) {
      this.bossBeamCd = 0.3;
      this._directHit(hand, 120, this.spider.eyeWorld, chain);
      this.spider.hit();
      this.addKill(hand);
      n++;
    }
    if (this.serpent.active) {
      const S = this.serpent;
      if (this.bossBeamCd <= 0 && S.open > 0.5 && S.state !== 'dying' && rayTouches(origin, dir, S.coreWorld, T.serpent.coreRadius + radius)) {
        this.bossBeamCd = 0.3;
        this._directHit(hand, 120, S.coreWorld, chain);
        S.hit();
        this.addKill(hand);
        n++;
      }
      const segs = [];
      S.targets(segs);
      for (const e of segs) {
        if (!rayTouches(origin, dir, e.pos, e.radius + radius)) continue;
        this._directHit(hand, 30, e.pos, chain);
        this.serpentSegmentBreak(e.ref, this.comboOf(hand).power, chain);
        n++;
      }
    }
    for (const e of [...this.crawlers.list]) {
      if (!rayTouches(origin, dir, this.crawlers.centerOf(e), this.crawlers.radius + radius)) continue;
      this._directHit(hand, 30, e.pos, chain);
      this.crawlers.kill(e, dir);
      this.addKill(hand);
      n++;
    }
    for (const e of [...this.burrowers.list]) {
      if (e.up < 0.5 || !rayTouches(origin, dir, this.burrowers.centerOf(e), this.burrowers.radius + radius)) continue;
      this._directHit(hand, 30, e.pos, chain);
      this.burrowers.kill(e, dir);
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
    if (st.gain > 1) this.stats.style++;
    if (st.gain > 1 && pos && chain && !chain.styled) { chain.styled = true; this.onStyle?.(pos, st); }
    this.sinceHit = 0;
    this.player.haptic(1.0, ms, hand);
  }

  // Lose health. A critter hit (default) also resets both combos; a light hit
  // (crystal touch) only stings.
  damage(n, { light = false } = {}) {
    if (this.over || n <= 0) return;
    n = Math.max(1, Math.round(n * T.damageMult)); // difficulty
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
    this.crawlers.clear();
    this.burrowers.clear();
    for (const w of this.wells.list) w.mesh.visible = false;
    this.wells.list.length = 0;
    this.bulbs.clear();
    this.chains.clear();
    this.grenades.clear();
    this.traps.clear();
    this.clap.clear();
    this.bombs.clear();
    this.boss.clear();
    this.serpent.clear();
    this.spider.clear();
    this.shield.clear();
    this.wedges.clear();
    this.killWaves.length = 0;
    this.waves?.clear();
  }

  // Start over (game over): empty sky, full health, score 0, guns back to single shot, level 1.
  reset() {
    this.crystals.list.length = 0;
    this.pickups.clear();
    this.enemies.clear();
    this.crawlers.clear();
    this.burrowers.clear();
    for (const w of this.wells.list) w.mesh.visible = false;
    this.wells.list.length = 0;
    this.bulbs.clear();
    this.grenades.clear();
    this.traps.clear();
    this.clap.clear();
    this.bombs.clear();
    this.boss.clear();
    this.serpent.clear();
    this.spider.clear();
    this.shield.clear();
    this.wedges.clear();
    this.killWaves.length = 0;
    this.waves?.clear();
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
    this.clap.charges = 0;
    this.stats = { shots: 0, hits: 0, chains: 0, style: 0 };
    for (const g of this.guns) g.setLevel(0);
    this.player.fuel = 1; // a fresh game starts with a full tank
    this.bombs.reset();
    this.onReset?.();
  }

  _updatePickups(dt, t) {
    if (this.over || !this.active) { this.pickups.update(dt, t); return; }
    if (this.health < T.health.max) {
      this.pickupTimer.heart -= dt;
      if (this.pickupTimer.heart <= 0 && !this.pickups.list.some((p) => p.kind === 'heart')) {
        this.pickups.spawn('heart');
        this.pickupTimer.heart = T.pickups.heartEvery * (0.75 + Math.random() * 0.5);
      }
    }
    // Flying fuel: a FUEL pickup now and then while your tank is below 70%.
    this.pickupTimer.fuel = (this.pickupTimer.fuel ?? T.fuel.first) - dt;
    if (T.fuel.enabled && this.pickupTimer.fuel <= 0 && this.player.fuel < 0.7 && !this.pickups.list.some((p) => p.kind === 'fuel')) {
      this.pickups.spawn('fuel');
      this.pickupTimer.fuel = T.fuel.every * (0.75 + Math.random() * 0.5);
    }
    // Bombs: a FREEZE now and then while you have none, a NUKE rarely.
    for (const kind of ['freeze', 'nuke']) {
      const B = T.bomb;
      if (!B.enabled) break;
      this.pickupTimer[kind] = (this.pickupTimer[kind] ?? B[kind + 'First']) - dt;
      if (this.pickupTimer[kind] <= 0 && this.bombs[kind] === 0 && !this.pickups.list.some((p) => p.kind === kind)) {
        this.pickups.spawn(kind);
        this.pickupTimer[kind] = B[kind + 'Every'] * (0.75 + Math.random() * 0.5);
      }
    }
    // Clap power-up: now and then, while you have no claps left.
    this.pickupTimer.clap = (this.pickupTimer.clap ?? T.clap.first) - dt;
    if (this.pickupTimer.clap <= 0 && this.clap.charges === 0 && !this.pickups.list.some((p) => p.kind === 'clap')) {
      this.pickups.spawn('clap');
      this.pickupTimer.clap = T.clap.every * (0.75 + Math.random() * 0.5);
    }
    // Gun drops come in pairs, often. Each is a named tier; they mostly follow the progression.
    this.pickupTimer.gun -= dt;
    if (this.pickupTimer.gun <= 0 && !this.pickups.list.some((p) => p.kind.startsWith('gun'))) {
      const yaw = this.player.yaw + (Math.random() - 0.5) * 1.2;
      const n = Math.max(1, Math.round(T.pickups.pair));
      let shields = 0;
      for (let i = 0; i < n; i++) {
        // the shield power-up comes in the same pairs (at most one per pair)
        const kind = !shields && T.shield.enabled && Math.random() < T.shield.share ? 'shield' : `gun:${this.dropTier()}`;
        if (kind === 'shield') shields++;
        this.pickups.spawn(kind, n > 1 ? (i / (n - 1) - 0.5) * 0.7 : 0, yaw);
      }
      this.pickupTimer.gun = T.pickups.gunEvery * (0.75 + Math.random() * 0.5);
    }
    this.pickups.update(dt, t);
  }

  // Which tier drops next. Base weights per tier (lower tiers common, grenade and beam rare), times a
  // falloff for each step above the next tier your weaker gun needs, so drops follow the
  // progression; tiers neither gun can use are rare (they'd only give bonus points).
  dropTier() {
    const W = T.pickups.weights;
    const lo = Math.min(...this.guns.map((g) => g.level));
    const opts = [];
    for (let i = 1; i < TIERS.length; i++) {
      let w = W[TIERS[i]] ?? 0;
      if (i <= lo) w *= 0.03; // an upgrade for neither gun
      else w *= Math.pow(T.pickups.falloff, Math.max(0, i - (lo + 1)));
      opts.push([TIERS[i], w]);
    }
    let r = Math.random() * opts.reduce((a, o) => a + o[1], 0);
    for (const [k, w] of opts) if ((r -= w) <= 0) return k;
    return opts[0][0];
  }

  // Crystals touching your head or hands sting a little (not a hit: no combo, no
  // score) and get knocked away. Each crystal can only sting once per cooldown.
  // Crystals and enemies can't pass through the sky wedges; a crystal drifting into one bounces off
  // (and wears it down, with a per-crystal cooldown).
  _wedgeCollide(t) {
    const W = this.wedges;
    if (!W.list.length) return;
    // where each was last frame, for the swept test (a fast mover can't jump straight through)
    const last = (o) => {
      if (!o.wedgeLast) { o.wedgeLast = o.pos.clone(); return null; }
      return o.wedgeLast;
    };
    for (const c of this.crystals.list) {
      if (c.pending > 0) continue;
      const h = W.collide(c.pos, c.radius, last(c));
      c.wedgeLast.copy(c.pos);
      if (!h) continue;
      const vn = c.vel.dot(h.n);
      if (vn < 0) c.vel.addScaledVector(h.n, -1.6 * vn);
      const hn = c.heading.dot(h.n);
      if (hn < 0) c.heading.addScaledVector(h.n, -2 * hn).normalize();
      c.target = null; c.visit = null;
      if ((c.wedgeT ?? -1e9) + 0.6 < t) { c.wedgeT = t; W.hit(h.w, c.pos); }
    }
    for (const e of this.enemies.list) {
      const h = W.collide(e.pos, this.enemies.radius, last(e));
      if (h) this.enemies.bumped(e, h, t);
      e.wedgeLast.copy(e.pos);
    }
    for (const e of this.crawlers.list) {
      const h = W.collide(e.pos, 0.5, last(e));
      if (h) this.crawlers.bumped(e, h, t);
      e.wedgeLast.copy(e.pos);
    }
  }

  _checkTouches(t) {
    if (this.over) return;
    const P = this.player, tc = T.touch;
    P.camera.getWorldPosition(_v);
    for (const c of this.crystals.list) {
      if (c.pending > 0 || (c.touchT ?? -1e9) + tc.cooldown > t) continue;
      // A forearm shield in the way stops it: no damage.
      const sh = this.shield.block(c.pos, c.radius);
      if (sh) {
        c.touchT = t;
        _d.subVectors(c.pos, sh.pos).normalize();
        c.vel.addScaledVector(_d, tc.push * 1.4);
        c.visit = null; c.target = null;
        this.shield.hit(sh, c.pos);
        continue;
      }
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

    // A freeze bomb stops everything that moves (crystals, enemies, bosses, their shots); you keep shooting.
    const edt = this.bombs.frozen ? 0 : dt;
    this.crystals.update(edt, t);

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

    if (!this.over) { this.grenades.update(dt, t); this.traps.update(dt, t); this.clap.update(dt, t); this.bombs.update(dt, t); this.boss.update(edt, t); this.serpent.update(edt, t); this.spider.update(edt, t); }
    this.shield.update(dt, t);
    this.bossBeamCd = Math.max(0, this.bossBeamCd - dt);
    this._updateKillWaves(dt);
    if (this.waves) { this.player.camera.getWorldPosition(_v); this.waves.update(dt, _v); }
    this.shards.update(dt, this.crystals, this.onShardHit);
    this.paint.update(dt, this.crystals, this.onShardHit);
    this.bolts.update(dt);
    this.seeds.update(dt, this.crystals, this.onShardHit);
    this.rays.update(dt);
    this.bulbs.update(dt);
    this.wells.update(dt, this.crystals);
    this.player.camera.getWorldPosition(_v);
    this.wells.lens(_v, this.skyUniforms, this.crystals);
    this._updatePickups(dt, t);
    if (!this.over) { this.enemies.update(edt, t); this.crawlers.update(edt, t); this.burrowers.update(edt, t); }
    this.wedges.update(dt, t);
    this._wedgeCollide(t);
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
