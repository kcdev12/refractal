import * as THREE from 'three';
import { T } from './tuning.js';
import { Crystals } from './crystals.js';
import { Shards } from './shards.js';
import { Combo } from './combo.js';
import { Plume } from '../fx/plume.js';
import { playShatter } from '../core/audio.js';

const _v = new THREE.Vector3();
const _d = new THREE.Vector3();
const _c = new THREE.Color();
const WHITE = new THREE.Color(1, 1, 1);

export class Game {
  constructor(scene, particles, player, skyUniforms) {
    this.particles = particles;
    this.player = player;
    this.crystals = new Crystals(scene, particles);
    this.shards = new Shards(scene, particles);
    this.combo = new Combo();
    this.plume = new Plume(scene, particles, skyUniforms);
    this.wave = 0;
    this.waveSize = 0;
    this.spawnQueue = 0;
    this.spawnTimer = 0;
    this.spawnInterval = 0.08;
    this.sinceHit = 0;
    this.supernova = false;
    this.lastBreak = new THREE.Vector3(0, 8, -12);
    this.breaksThisFrame = 0;
    this.stats = { shots: 0, hits: 0, chains: 0 };
    this.nextWave();
  }

  nextWave() {
    this.wave++;
    this.waveSize = Math.min(T.maxCrystals, T.waveBase + T.waveGrow * (this.wave - 1));
    this.spawnQueue = this.waveSize;
    this.spawnInterval = 0.08;
    this.supernova = false;
  }

  // Returns the hit distance (for the tracer) or null on a miss.
  shoot(origin, dir, hand) {
    this.stats.shots++;
    const hit = this.crystals.raycast(origin, dir);
    if (!hit) {
      this.combo.miss();
      return null;
    }
    this.stats.hits++;
    this.combo.hit(1);
    this.sinceHit = 0;
    this.player.haptic(1.0, 60, hand);
    this.shatter(hit.c, this.combo.value, dir, false);
    return hit.t;
  }

  // Punching: a controller touching a crystal at speed is a direct hit.
  // Desktop: F punches anything within reach in front of the camera.
  checkPunches() {
    const list = this.crystals.list;
    for (const hand of Object.values(this.player.hands)) {
      if (!this.player.inXR) break;
      if (hand.vel.lengthSq() < T.punchSpeed * T.punchSpeed) continue;
      for (let i = list.length - 1; i >= 0; i--) {
        const c = list[i];
        const r = c.radius + T.punchRadius;
        if (c.pos.distanceToSquared(hand.pos) < r * r) {
          this._punch(c, hand, _d.copy(hand.vel).normalize());
          break;
        }
      }
    }
    if (this.player.desktopPunch) {
      this.player.camera.getWorldPosition(_v);
      this.player.camera.getWorldDirection(_d);
      _v.addScaledVector(_d, 1.0);
      for (const c of list) {
        if (c.pos.distanceTo(_v) < c.radius + 1.2) { this._punch(c, this.player.hands.right, _d); break; }
      }
    }
  }

  _punch(c, hand, dir) {
    this.stats.hits++;
    this.combo.hit(1);
    this.sinceHit = 0;
    this.player.haptic(1.0, 90, hand);
    this.shatter(c, this.combo.value, dir, false);
  }

  shatter(c, energy, impactDir, chained) {
    this.crystals.remove(c);
    this.lastBreak.copy(c.pos);
    if (chained) this.stats.chains++;
    this.breaksThisFrame++;
    playShatter(this.combo.value, chained);
    if (chained && this.breaksThisFrame === 1) this.player.haptic(Math.min(1, 0.25 + this.combo.value * 0.03), 25);

    const n = T.shardCount(energy);
    const speed = T.shardSpeed(energy);
    const life = T.shardLife(energy);
    const size = 0.12 + Math.min(energy, 20) * 0.006;
    const p = c.pos;
    for (let i = 0; i < n; i++) {
      // Random direction on a sphere, nudged along the impact so it feels like it was punched.
      _d.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
      _d.addScaledVector(impactDir, 0.5).normalize();
      const sp = speed * (0.6 + Math.random() * 0.6);
      _c.copy(c.color).offsetHSL((Math.random() - 0.5) * 0.12, 0, 0);
      this.shards.emit(p.x, p.y, p.z, _d.x * sp, _d.y * sp, _d.z * sp, _c, energy, life * (0.7 + Math.random() * 0.5), size);
    }

    // Flash + sparks: the "pop".
    this.particles.emit(p.x, p.y, p.z, 0, 0, 0, WHITE, c.radius * 5, 0.14);
    this.particles.emit(p.x, p.y, p.z, 0, 0, 0, c.color, c.radius * 9, 0.3);
    const sparks = chained ? 14 : 26;
    for (let i = 0; i < sparks; i++) {
      _d.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
      const sp = 3 + Math.random() * 6 + energy * 0.3;
      _c.copy(c.color).lerp(WHITE, Math.random() * 0.6);
      this.particles.emit(p.x, p.y, p.z, _d.x * sp, _d.y * sp, _d.z * sp, _c, 0.06 + Math.random() * 0.08, 0.3 + Math.random() * 0.4, 3);
    }

    // High combo: a blast that takes nearby crystals with it after a beat.
    const R = T.blastRadius(energy);
    if (R > 0) {
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        this.particles.emit(p.x, p.y, p.z, Math.cos(a) * R * 3, (Math.random() - 0.5) * 2, Math.sin(a) * R * 3, c.color, 0.2, 0.33, 0);
      }
      for (const o of this.crystals.list) {
        if (o.pending > 0) continue;
        const d = o.pos.distanceTo(p);
        if (d < R + o.radius) {
          o.pending = 0.06 + (d / R) * 0.14;
          o.pendingEnergy = energy * T.chainEnergyKeep;
        }
      }
    }
  }

  onShardHit = (c, shardIndex) => {
    this.combo.hit(T.chainComboGain);
    this.sinceHit = 0;
    const e = Math.max(this.shards.energy[shardIndex] * T.chainEnergyKeep, this.combo.value);
    this.shards.getVel(shardIndex, _v).normalize();
    this.shatter(c, e, _v, true);
  };

  update(dt, t) {
    this.breaksThisFrame = 0;
    this.sinceHit += dt;
    this.combo.update(dt);

    // Spawning: wave entry, and a slow refill if the player stalls.
    if (!this.plume.active) {
      if (this.spawnQueue > 0) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this.spawnTimer = this.spawnInterval;
          if (this.crystals.spawn(true)) this.spawnQueue--;
          else this.spawnQueue = 0;
        }
      } else if (this.crystals.count < this.waveSize * 0.4 && this.sinceHit > 5) {
        this.spawnQueue = this.waveSize - this.crystals.count;
        this.spawnInterval = 0.6;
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
          this.combo.hit(T.chainComboGain);
          _v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
          this.shatter(c, Math.max(c.pendingEnergy, this.combo.value), _v, true);
        }
      }
    }

    this.shards.update(dt, this.crystals, this.onShardHit);

    // Enough combo detonates everything left, rippling out from the last break.
    if (!this.supernova && this.combo.value >= T.supernovaCombo && list.length) {
      this.supernova = true;
      for (const c of list) {
        c.pending = 0.1 + c.pos.distanceTo(this.lastBreak) / 35;
        c.pendingEnergy = this.combo.value;
      }
    }

    // Sky cleared: reward plume, then the next wave.
    if (!this.plume.active && this.spawnQueue === 0 && list.length === 0 && this.wave > 0 && !this.waitingWave) {
      this.plume.start(this.lastBreak);
      this.player.haptic(1.0, 500);
      this.waitingWave = true;
    }
    this.plume.update(dt, t);
    if (this.waitingWave && !this.plume.active) {
      this.waitingWave = false;
      this.nextWave();
    }
  }
}
