import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { T } from './tuning.js';
import { playSample } from '../core/audio.js';

// Sand burrowers: small, sneaky sand-coloured voxel bugs on the sand levels. They tunnel toward you
// under the sand (you can't see them, but you can see the ridge of pale, turned sand they leave
// running at you), and every few seconds one pops up for a moment in a spray of sand: that's when you
// can shoot it (a combo hit). A grenade's ground pulse, a shockwave, a connect or a nuke gets them even
// underground. One reaching you while you're on the ground bites (T.burrow.damage, small; no combo
// reset, no power-up loss), dives and backs off, then comes again.
// Draws: bodies (one instanced voxel mesh, only the ones above the sand), tracks (one instanced mesh).
const V = 0.05; // voxel size (m): a ~30 cm bug
const MAX = 8;
const TRACKS = 360;
const SAND = [0.78, 0.6, 0.38], DUN = [0.55, 0.38, 0.22], DARK = [0.3, 0.18, 0.1], EYE = [1, 0.75, 0.2], CLAW = [0.9, 0.45, 0.2];

function bugGeometry() {
  const vox = new Map();
  const put = (x, y, z, c) => vox.set(`${x},${y},${z}`, c);
  // flat, rounded shell (front = +z)
  for (let z = -3; z <= 3; z++) for (let x = -2; x <= 2; x++) for (let y = 0; y <= 1; y++) {
    if (Math.abs(x) === 2 && (Math.abs(z) === 3 || y === 1)) continue;
    put(x, y, z, y === 0 ? DARK : (x + z) % 2 ? SAND : DUN);
  }
  for (let z = -2; z <= 2; z += 2) put(0, 2, z, DUN); // a low ridge
  put(-1, 1, 4, EYE); put(1, 1, 4, EYE); // two small amber eyes
  for (const s of [-1, 1]) { put(2 * s, 0, 4, CLAW); put(2 * s, 0, 5, CLAW); put(s, 0, 6, CLAW); } // pincers
  for (const z of [-2, 0, 2]) for (const s of [-1, 1]) put(3 * s, 0, z, DARK); // stubby legs
  const box = new THREE.BoxGeometry(V, V, V);
  const parts = [];
  for (const [key, c] of vox) {
    const [x, y, z] = key.split(',').map(Number);
    const g = box.clone().translate(x * V, (y + 0.5) * V, z * V);
    const n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set(c, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  }
  return { geometry: mergeGeometries(parts), voxels: [...vox.entries()] };
}

const _a = new THREE.Vector3();
const _head = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

export class Burrowers {
  constructor(scene, particles, shards, player, game) {
    Object.assign(this, { particles, shards, player, game });
    const { geometry, voxels } = bugGeometry();
    this.voxels = voxels;
    this.mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true }), MAX);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    // tracks: a ridge of pale, freshly turned sand (lighter than the ground around it), fading by shrinking
    const dimple = new THREE.CircleGeometry(1, 10).rotateX(-Math.PI / 2);
    this.tracks = new THREE.InstancedMesh(dimple, new THREE.MeshBasicMaterial({
      color: 0xe0a868, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), TRACKS);
    this.tracks.count = 0;
    this.tracks.frustumCulled = false;
    this.trail = []; // { x, y, z, yaw, t }
    scene.add(this.mesh, this.tracks);
    this.list = [];
    this.radius = 0.22;
    this.rate = 0; // set by the director on sand levels
    this.timer = T.burrow.first;
    this.onReach = null; // (bug) => void
  }

  spawn() {
    if (this.list.length >= Math.min(MAX, T.burrow.max)) return null;
    const r = this.player.rig.position;
    const env = this.game.director?.env;
    const dist = Math.min(T.burrow.spawnDist, (env?.crawlRadius ?? Infinity) * 0.9) * (0.8 + Math.random() * 0.2);
    const a = Math.random() * Math.PI * 2;
    const pos = new THREE.Vector3(r.x + Math.cos(a) * dist, 0, r.z + Math.sin(a) * dist);
    pos.y = this.game.groundY(pos.x, pos.z);
    const e = { pos, heading: a + Math.PI, weave: Math.random() * 6, up: 0, upT: 0, popIn: this._nextPop(), back: 0, lastTrack: pos.clone(), center: new THREE.Vector3() };
    this.list.push(e);
    return e;
  }

  _nextPop() { return T.burrow.popEvery * (0.6 + Math.random() * 0.8); }

  centerOf(e) { return e.center.copy(e.pos).add(_a.set(0, 0.06, 0)); }

  // Only a bug that is up out of the sand can be shot.
  raycast(o, d) {
    let best = null, bestT = Infinity;
    for (const e of this.list) {
      if (e.up < 0.5) continue;
      _a.subVectors(this.centerOf(e), o);
      const t = _a.dot(d);
      if (t < 0 || t > bestT) continue;
      const r = this.radius + t * T.aimAssist;
      if (_a.lengthSq() - t * t < r * r) { best = e; bestT = t; }
    }
    return best ? { e: best, t: bestT } : null;
  }

  kill(e, dir) {
    const i = this.list.indexOf(e);
    if (i < 0) return;
    this.list.splice(i, 1);
    playSample('critter', { gain: 0.6, rate: 1.4 + Math.random() * 0.2 });
    this._spray(e.pos, 14);
    const cos = Math.cos(e.heading), sin = Math.sin(e.heading);
    for (let k = 0; k < this.voxels.length; k += 2) {
      const [key, col] = this.voxels[k];
      const [x, y, z] = key.split(',').map(Number);
      const wx = x * cos + z * sin, wz = -x * sin + z * cos;
      _a.set(wx, y + 3, wz).normalize().multiplyScalar(1.5 + Math.random() * 2.5).addScaledVector(dir, 1.5);
      this.shards.emit(e.pos.x + wx * V, e.pos.y + y * V, e.pos.z + wz * V, _a.x, _a.y, _a.z, _c.setRGB(col[0], col[1], col[2]), 0, 0.5 + Math.random() * 0.3, 0.05);
    }
  }

  _spray(p, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 0.6 + Math.random() * 1.4;
      this.particles.emit(p.x, p.y + 0.05, p.z, Math.cos(a) * s, 1.5 + Math.random() * 2, Math.sin(a) * s, _c.setRGB(0.75, 0.58, 0.36), 0.08 + Math.random() * 0.06, 0.6, 1);
    }
  }

  clear() {
    this.list.length = 0;
    this.trail.length = 0;
    this.mesh.count = this.tracks.count = 0;
    this.timer = T.burrow.first;
  }

  update(dt, t) {
    const B = T.burrow;
    if (B.enabled && B.every > 0 && this.rate > 0) {
      this.timer -= dt * this.rate;
      if (this.timer <= 0) { this.timer = B.every * (0.7 + Math.random() * 0.6); this.spawn(); }
    }
    const P = this.player;
    P.camera.getWorldPosition(_head);
    const grounded = !P.airborne;
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      _a.set(_head.x - e.pos.x, 0, _head.z - e.pos.z);
      const d = _a.length();
      // tunnel toward you, weaving; after a bite, back off for a while
      let want = Math.atan2(_a.x, _a.z) + Math.sin(t * 1.3 + e.weave) * 0.5;
      let speed = B.speed * T.enemySpeed;
      if (e.back > 0) { e.back -= dt; want += Math.PI; }
      if (e.up > 0.5) speed *= 0.25; // slows down while it's out
      let dh = Math.atan2(Math.sin(want - e.heading), Math.cos(want - e.heading));
      e.heading += Math.max(-3 * dt, Math.min(3 * dt, dh));
      if (dt > 0) {
        e.pos.x += Math.sin(e.heading) * speed * dt;
        e.pos.z += Math.cos(e.heading) * speed * dt;
        e.pos.y = this.game.groundY(e.pos.x, e.pos.z);
      }
      // pop up now and then for popTime s
      e.popIn -= dt;
      if (e.popIn <= 0 && e.upT <= 0) {
        e.upT = B.popTime;
        playSample('serpentburst', { gain: 0.25, rate: 2.2 + Math.random() * 0.4 });
        this._spray(e.pos, 10);
      }
      if (e.upT > 0) {
        e.upT -= dt;
        if (e.upT <= 0) { e.popIn = this._nextPop(); this._spray(e.pos, 5); }
      }
      e.up += ((e.upT > 0 ? 1 : 0) - e.up) * Math.min(1, dt * 10);
      // bite
      if (grounded && e.back <= 0 && d < B.reachDist) {
        e.back = B.retreat;
        e.upT = 0.5;
        this._spray(e.pos, 12);
        this.onReach?.(e);
      }
      // track: a dimple every 0.22 m while underground
      if (e.up < 0.5 && e.pos.distanceToSquared(e.lastTrack) > 0.05) {
        e.lastTrack.copy(e.pos);
        this.trail.push({ x: e.pos.x, y: e.pos.y + 0.03, z: e.pos.z, yaw: e.heading, t });
        if (this.trail.length > TRACKS) this.trail.shift();
        if (Math.random() < 0.3) this.particles.emit(e.pos.x, e.pos.y + 0.03, e.pos.z, 0, 0.4, 0, _c.setRGB(0.7, 0.52, 0.32), 0.07, 0.4, 1);
      }
      if (e.up > 0.05) {
        _q.setFromAxisAngle(_up, e.heading);
        _p.copy(e.pos);
        _p.y += (e.up - 1) * 0.14 + Math.sin(t * 30 + e.weave) * 0.006 * e.up;
        this.mesh.setMatrixAt(n++, _m.compose(_p, _q, _s.set(1, 1, 1)));
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    // tracks shrink away over T.burrow.trackLife s
    let k = 0;
    while (this.trail.length && t - this.trail[0].t > B.trackLife) this.trail.shift();
    for (const s of this.trail) {
      const f = 1 - (t - s.t) / B.trackLife;
      _q.setFromAxisAngle(_up, s.yaw);
      this.tracks.setMatrixAt(k++, _m.compose(_p.set(s.x, s.y, s.z), _q, _s.set(0.09 * f + 0.03, 1, 0.14 * f + 0.04)));
    }
    this.tracks.count = k;
    this.tracks.instanceMatrix.needsUpdate = true;
  }
}
