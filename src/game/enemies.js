import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { T } from './tuning.js';
import { PAL } from './palette.js';
import { playSample } from '../core/audio.js';

// Voxel critter: a chunky retro pixel-alien built from cubes, glowing menacing
// red. Original design: a round one-eyed body with two curled horns, a jagged
// crest of back spikes and three dangling tentacles. Rare. Mostly hangs in the
// air, but every couple of seconds it lurches a little closer to the player.
// Shoot it: it bursts into voxels (a direct hit for the combo).
const V = 0.12; // voxel size (m)
const MAX = 4;
const DARK = [0.35, 0.02, 0.04], RED = [1.0, 0.12, 0.1], HOT = [1.0, 0.55, 0.2], EYE = [1.0, 0.95, 0.7], PUPIL = [0.05, 0, 0];

function critterGeometry() {
  const vox = new Map(); // "x,y,z" -> rgb
  const put = (x, y, z, c) => vox.set(`${x},${y},${z}`, c);
  // Body: a squat sphere of voxels, darker underneath.
  for (let x = -3; x <= 3; x++) for (let y = -2; y <= 3; y++) for (let z = -2; z <= 2; z++) {
    if ((x * x) / 11 + ((y - 0.5) * (y - 0.5)) / 7 + (z * z) / 6 <= 1) put(x, y, z, y < 0 ? DARK : RED);
  }
  // Big single eye on the front face, with a slit pupil.
  for (let x = -1; x <= 1; x++) for (let y = 0; y <= 2; y++) put(x, y, 3, EYE);
  put(0, 0, 3, PUPIL); put(0, 1, 3, PUPIL); put(0, 2, 3, PUPIL);
  put(-2, 1, 3, HOT); put(2, 1, 3, HOT); // glowing cheek vents
  // Curled horns: up and out, then hooking forward.
  for (const s of [-1, 1]) {
    put(3 * s, 3, 0, HOT); put(4 * s, 4, 0, HOT); put(4 * s, 5, 0, RED); put(4 * s, 6, 1, RED); put(3 * s, 6, 2, HOT);
  }
  // Back crest: a row of jagged spikes.
  for (let y = 1; y <= 4; y++) put(0, y, -3, y % 2 ? HOT : RED);
  put(0, 5, -2, HOT); put(0, 4, -3, RED);
  // Three tentacles hanging below, kinked.
  const legs = [[-2, 1], [2, 1], [0, -1]];
  for (const [lx, lz] of legs) {
    for (let k = 0; k < 4; k++) put(lx + (k === 2 ? Math.sign(lx || 1) : 0), -3 - k, lz + (k === 3 ? 1 : 0), k === 3 ? HOT : DARK);
  }
  const box = new THREE.BoxGeometry(V, V, V);
  const parts = [];
  for (const [key, c] of vox) {
    const [x, y, z] = key.split(',').map(Number);
    const g = box.clone().translate(x * V, y * V, z * V);
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) col.set(c, i);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  }
  const g = mergeGeometries(parts);
  g.computeBoundingSphere();
  return { geometry: g, voxels: [...vox.entries()] };
}

const frag = /* glsl */ `
uniform float uTime;
uniform float uMono;
varying vec3 vC; varying vec3 vN; varying vec3 vV; varying float vHit;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), vV));
  float pulse = 0.75 + 0.25 * sin(uTime * 5.0);
  vec3 c = vC * (0.7 + 0.5 * pulse) + vec3(1.0, 0.1, 0.05) * pow(f, 2.0) * 0.9 * pulse; // red rim glow
  c = mix(c, vec3(smoothstep(0.35, 0.75, f) * 1.2), uMono); // level 4: black with a white outline
  gl_FragColor = vec4(mix(c, vec3(1.0), vHit), 1.0);
}`;
const vert = /* glsl */ `
attribute vec3 color;
varying vec3 vC; varying vec3 vN; varying vec3 vV; varying float vHit;
void main() {
  vC = color;
  vHit = instanceColor.x;
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vV = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const _a = new THREE.Vector3();
const _head = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Vector3();

export class Enemies {
  constructor(scene, particles, shards, player) {
    this.particles = particles;
    this.shards = shards;
    this.player = player;
    const { geometry, voxels } = critterGeometry();
    this.voxels = voxels;
    this.material = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uMono: PAL.u.uMono }, vertexShader: vert, fragmentShader: frag });
    this.mesh = new THREE.InstancedMesh(geometry, this.material, MAX);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.list = [];
    this.timer = T.enemies.first;
    this.radius = 0.55;
    this.onReach = null; // (enemy) => void: it got to the player
    this.rate = 1; // spawn-rate multiplier set by the level director (0 = no critters in this level)
  }

  spawn() {
    if (this.list.length >= Math.min(MAX, T.enemies.max)) return null;
    const r = this.player.rig.position;
    const yaw = this.player.yaw + (Math.random() - 0.5) * 2.2;
    const dist = T.enemies.spawnDist * (0.85 + Math.random() * 0.3);
    const e = {
      pos: new THREE.Vector3(r.x - Math.sin(yaw) * dist, r.y + 2 + Math.random() * 4, r.z - Math.cos(yaw) * dist),
      from: new THREE.Vector3(), to: new THREE.Vector3(), hopT: 1, wait: 1 + Math.random(), phase: Math.random() * 6, flash: 0,
    };
    e.from.copy(e.pos); e.to.copy(e.pos);
    this.list.push(e);
    return e;
  }

  raycast(o, d) {
    let best = null, bestT = Infinity;
    for (const e of this.list) {
      _a.subVectors(e.pos, o);
      const t = _a.dot(d);
      if (t < 0 || t > bestT) continue;
      const r = this.radius + t * T.aimAssist;
      if (_a.lengthSq() - t * t < r * r) { best = e; bestT = t; }
    }
    return best ? { e: best, t: bestT } : null;
  }

  // Shot: burst into glowing voxels.
  kill(e, dir) {
    this.list.splice(this.list.indexOf(e), 1);
    playSample('critter', { gain: 0.9, rate: 0.9 + Math.random() * 0.2 });
    for (let i = 0; i < this.voxels.length; i += 3) {
      const [key, col] = this.voxels[i];
      const [x, y, z] = key.split(',').map(Number);
      _a.set(x, y, z).normalize().multiplyScalar(3 + Math.random() * 4).addScaledVector(dir, 2);
      _c.setRGB(col[0], col[1], col[2]);
      this.shards.emit(e.pos.x + x * 0.12, e.pos.y + y * 0.12, e.pos.z + z * 0.12, _a.x, _a.y, _a.z, _c, 0, 0.6 + Math.random() * 0.4, 0.1);
    }
    this.particles.emit(e.pos.x, e.pos.y, e.pos.z, 0, 0, 0, _c.setRGB(1, 0.2, 0.1), 3, 0.25);
  }

  // Ran into a sky wedge (game._wedgeCollide pushed it back out): stop the hop and bounce back a little.
  bumped(e, h, t) {
    e.from.copy(e.pos);
    e.to.copy(e.pos).addScaledVector(h.n, e.fast ? 2 : 0.6); // a ram bounces it well back
    e.hopT = 0.5;
    e.fast = 0;
    if ((e.wedgeT ?? -1e9) + 0.5 < t) { e.wedgeT = t; this.game?.wedges.hit(h.w, e.pos); }
  }

  clear() { this.list.length = 0; this.mesh.count = 0; this.timer = T.enemies.first; }

  update(dt, t) {
    this.material.uniforms.uTime.value = t;
    if (T.enemies.every > 0 && this.rate > 0) {
      this.timer -= dt * this.rate;
      if (this.timer <= 0) {
        this.timer = T.enemies.every * (0.7 + Math.random() * 0.6);
        this.spawn();
      }
    }
    this.player.camera.getWorldPosition(_head);
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      // Lurch: pause, then a quick hop of hopDist toward the player's head.
      const W = this.game?.wedges;
      if (e.wind > 0) {
        // Winding up to ram a sky wedge: backs off a little, shaking and glowing, then charges.
        e.wind -= dt * T.enemySpeed;
        e.pos.addScaledVector(e.windDir, -0.5 * dt);
        e.flash = Math.max(e.flash, 0.55 + 0.45 * Math.sin(t * 40));
        if (e.wind <= 0) {
          e.from.copy(e.pos);
          e.to.copy(e.windAt).addScaledVector(e.windDir, 1.5);
          e.hopT = 0;
          e.fast = 2.6;
        }
      } else if (e.hopT < 1) {
        e.hopT = Math.min(1, e.hopT + (dt * T.enemySpeed * (e.fast || 1)) / 0.35);
        if (e.hopT >= 1) e.fast = 0;
        const k = e.hopT * e.hopT * (3 - 2 * e.hopT);
        e.pos.lerpVectors(e.from, e.to, k);
      } else if ((e.wait -= dt * T.enemySpeed) <= 0) {
        e.wait = T.enemies.hopEvery * (0.7 + Math.random() * 0.6);
        e.from.copy(e.pos);
        const w = W?.list.length ? W.blocking(e.pos, _head, _p) : null;
        if (w && W.rammer(e)) { // a wedge in the way: wind up and ram it
          e.wind = T.wedge.windup;
          e.windAt = (e.windAt || new THREE.Vector3()).copy(_p);
          e.windDir = (e.windDir || new THREE.Vector3()).subVectors(_p, e.pos).normalize();
          e.wait = T.enemies.hopEvery * 0.5;
        } else {
          if (w) W.around(w, e.pos, _a).sub(e.pos); // or look for the gap: head past its edge
          else _a.subVectors(_head, e.pos);
          const dist = w ? _a.length() : e.pos.distanceTo(_head);
          e.to.copy(e.pos).addScaledVector(_a.normalize(), Math.min(T.enemies.hopDist, dist));
          e.hopT = 0;
        }
        if (Math.random() < 0.6) {
          const p = e.pos;
          for (let k = 0; k < 6; k++) this.particles.emit(p.x, p.y - 0.4, p.z, (Math.random() - 0.5), -1 - Math.random(), (Math.random() - 0.5), _c.setRGB(1, 0.15, 0.05), 0.12, 0.6, 0);
        }
      }
      if (e.pos.distanceTo(_head) < T.enemies.reachDist) {
        this.list.splice(i, 1);
        this.onReach?.(e);
        continue;
      }
      // Face the player, bob, squash on hops.
      _a.subVectors(_head, e.pos);
      _q.setFromUnitVectors(_s.set(0, 0, 1), _a.setY(0).normalize());
      const bob = Math.sin(t * 2.4 + e.phase) * 0.06;
      const squash = 1 + 0.18 * Math.sin(e.hopT * Math.PI);
      _s.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
      _a.copy(e.pos).addScaledVector(_up, bob);
      if (e.wind > 0) _a.x += (Math.random() - 0.5) * 0.12, _a.y += (Math.random() - 0.5) * 0.12, _s.multiplyScalar(1.12);
      this.mesh.setMatrixAt(n, _m.compose(_a, _q, _s));
      // Menacing red glow around it (one soft additive particle per frame).
      const glow = 0.5 + 0.2 * Math.sin(t * 5 + e.phase);
      this.particles.emit(_a.x, _a.y, _a.z, 0, 0, 0, _c.setRGB(glow * 1.2, 0.05, 0.03), 3.2, 0.09, 0);
      e.flash = Math.max(0, e.flash - dt * 4);
      this.mesh.setColorAt(n, _c.setRGB(e.flash, 0, 0));
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}
