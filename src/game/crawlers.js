import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { T } from './tuning.js';
import { PAL } from './palette.js';
import { playSample } from '../core/audio.js';

// Ground crawler: a long, low voxel bug that creeps along the ground toward you. Same retro
// voxel style and menacing red glow as the floating critter, but a different animal: a
// segmented armoured body, a row of three small glowing eyes, hooked mandibles, a ridge of
// back plates and six scuttling legs (animated in the vertex shader). Jump and shoot down to
// get a clean angle; the grenade's ground pulse rolls right over them. Chains don't hurt them.
const V = 0.1; // voxel size (m)
const MAX = 4;
const DARK = [0.3, 0.02, 0.03], RED = [0.95, 0.1, 0.08], HOT = [1.0, 0.5, 0.15], EYE = [1.0, 0.95, 0.6], SHELL = [0.55, 0.04, 0.06];

function crawlerGeometry() {
  const vox = new Map(); // "x,y,z" -> [rgb, leg]
  const put = (x, y, z, c, leg = 0) => vox.set(`${x},${y},${z}`, [c, leg]);
  // Three body segments along z (front = +z): head, thorax, abdomen. Low and wide.
  const seg = (z0, z1, w, h) => {
    for (let z = z0; z <= z1; z++) for (let x = -w; x <= w; x++) for (let y = 0; y <= h; y++) {
      const edge = Math.abs(x) === w || y === h;
      if (Math.abs(x) === w && y === h) continue; // rounded top edges
      put(x, y, z, y === 0 ? DARK : edge ? SHELL : RED);
    }
  };
  seg(-6, -2, 3, 2); // abdomen
  seg(-1, 2, 2, 2); // thorax
  seg(3, 5, 2, 1); // head
  // Back plates: a jagged ridge.
  for (let z = -5; z <= 2; z += 2) { put(0, 3, z, HOT); put(0, 4, z - 1, RED); }
  put(-2, 3, -4, HOT); put(2, 3, -4, HOT);
  // Three eyes across the head, and hooked mandibles.
  put(-1, 1, 6, EYE); put(0, 2, 6, EYE); put(1, 1, 6, EYE);
  for (const s of [-1, 1]) { put(2 * s, 0, 6, HOT); put(2 * s, 0, 7, HOT); put(s, 0, 8, RED); }
  // Six legs: out, up at the knee, then down to the ground. leg id 1..6 (alternating tripod gait).
  const legs = [[-1, 3], [1, 0], [-4, 3]];
  legs.forEach(([z], i) => {
    for (const s of [-1, 1]) {
      const id = 1 + i * 2 + (s > 0 ? 1 : 0);
      const w = i === 2 ? 3 : 2;
      put((w + 1) * s, 1, z, DARK, id); put((w + 2) * s, 2, z, RED, id); put((w + 3) * s, 2, z, RED, id);
      put((w + 4) * s, 1, z, DARK, id); put((w + 4) * s, 0, z, HOT, id);
    }
  });
  const box = new THREE.BoxGeometry(V, V, V);
  const parts = [];
  for (const [key, [c, leg]] of vox) {
    const [x, y, z] = key.split(',').map(Number);
    const g = box.clone().translate(x * V, (y + 0.5) * V, z * V);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3), lg = new Float32Array(n);
    for (let i = 0; i < n; i++) { col.set(c, i * 3); lg[i] = leg; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aLeg', new THREE.BufferAttribute(lg, 1));
    parts.push(g);
  }
  const g = mergeGeometries(parts);
  g.computeBoundingSphere();
  return { geometry: g, voxels: [...vox.entries()] };
}

const vert = /* glsl */ `
attribute vec3 color; attribute float aLeg;
uniform float uTime;
varying vec3 vC; varying vec3 vN; varying vec3 vV; varying float vHit;
void main() {
  vC = color;
  vHit = instanceColor.x;
  vec3 p = position;
  if (aLeg > 0.5) {
    // Tripod gait: legs 1,4,5 swing together, 2,3,6 in opposition. instanceColor.y: phase, .z: stride.
    float odd = mod(aLeg, 2.0), mid = step(2.5, aLeg) * step(aLeg, 4.5);
    float grp = abs(odd - mid) * 3.14159;
    float ph = uTime * 14.0 + instanceColor.y + grp;
    p.z += sin(ph) * 0.07 * instanceColor.z;
    p.y += max(0.0, cos(ph)) * 0.06 * instanceColor.z;
  }
  vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vV = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const frag = /* glsl */ `
uniform float uTime; uniform float uMono;
varying vec3 vC; varying vec3 vN; varying vec3 vV; varying float vHit;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), vV));
  float pulse = 0.7 + 0.3 * sin(uTime * 3.0);
  vec3 c = vC * (0.75 + 0.45 * pulse) + vec3(1.0, 0.08, 0.04) * pow(f, 2.0) * 0.9 * pulse; // red rim glow
  c = mix(c, vec3(smoothstep(0.35, 0.75, f) * 1.2), uMono);
  gl_FragColor = vec4(mix(c, vec3(1.0), vHit), 1.0);
}`;

const _a = new THREE.Vector3();
const _head = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);
const _s = new THREE.Vector3(1, 1, 1);
const _p = new THREE.Vector3();
const _g = new THREE.Vector3();

export class Crawlers {
  constructor(scene, particles, shards, player, game) {
    Object.assign(this, { particles, shards, player, game });
    const { geometry, voxels } = crawlerGeometry();
    this.voxels = voxels;
    this.material = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uMono: PAL.u.uMono }, vertexShader: vert, fragmentShader: frag });
    this.mesh = new THREE.InstancedMesh(geometry, this.material, MAX);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.list = [];
    this.radius = 0.5;
    this.timer = T.crawlers.first;
    this.rate = 0; // set by the level director (same levels as the critters)
    this.onReach = null; // (crawler) => void
  }

  spawn() {
    if (this.list.length >= Math.min(MAX, T.crawlers.max)) return null;
    const r = this.player.rig.position;
    const env = this.game.director?.env;
    const dist = Math.min(T.crawlers.spawnDist, env?.crawlRadius ?? Infinity) * (0.85 + Math.random() * 0.15);
    const a = Math.random() * Math.PI * 2; // from any side
    const pos = new THREE.Vector3(r.x + Math.cos(a) * dist, 0, r.z + Math.sin(a) * dist);
    pos.y = this.game.groundY(pos.x, pos.z);
    const e = { pos, heading: a + Math.PI, phase: Math.random() * 6, weave: Math.random() * 6, flash: 0, center: new THREE.Vector3() };
    this.list.push(e);
    return e;
  }

  // Hit centre (a little above the ground).
  centerOf(e) { return e.center.copy(e.pos).add(_a.set(0, 0.25, 0)); }

  raycast(o, d) {
    let best = null, bestT = Infinity;
    for (const e of this.list) {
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
    playSample('critter', { gain: 0.9, rate: 0.7 + Math.random() * 0.1 });
    const cos = Math.cos(e.heading), sin = Math.sin(e.heading);
    for (let k = 0; k < this.voxels.length; k += 3) {
      const [key, [col]] = this.voxels[k];
      const [x, y, z] = key.split(',').map(Number);
      const wx = x * cos + z * sin, wz = -x * sin + z * cos; // local -> world (yaw)
      _a.set(wx, y + 2, wz).normalize().multiplyScalar(2.5 + Math.random() * 4).addScaledVector(dir, 2);
      _c.setRGB(col[0], col[1], col[2]);
      this.shards.emit(e.pos.x + wx * V, e.pos.y + y * V, e.pos.z + wz * V, _a.x, _a.y, _a.z, _c, 0, 0.6 + Math.random() * 0.4, 0.09);
    }
    this.particles.emit(e.pos.x, e.pos.y + 0.3, e.pos.z, 0, 0, 0, _c.setRGB(1, 0.2, 0.1), 3, 0.25);
  }

  clear() { this.list.length = 0; this.mesh.count = 0; this.timer = T.crawlers.first; }

  // Ran into a sky wedge: turn away and register the hit.
  bumped(e, h, t) {
    e.heading = Math.atan2(h.n.x, h.n.z) + (Math.random() - 0.5);
    e.charge = 0;
    e.pos.x += h.n.x * 0.8; e.pos.z += h.n.z * 0.8; // knocked back
    if ((e.wedgeT ?? -1e9) + 0.5 < t) { e.wedgeT = t; this.game.wedges.hit(h.w, e.pos); }
  }

  update(dt, t) {
    const C = T.crawlers;
    this.material.uniforms.uTime.value = t;
    if (C.every > 0 && this.rate > 0) {
      this.timer -= dt * this.rate;
      if (this.timer <= 0) { this.timer = C.every * (0.7 + Math.random() * 0.6); this.spawn(); }
    }
    const P = this.player;
    P.camera.getWorldPosition(_head);
    const grounded = P.rig.position.y < 0.6; // you're on the ground (not floating above them)
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      _a.set(_head.x - e.pos.x, 0, _head.z - e.pos.z);
      const d = _a.length();
      // Creep toward you, weaving a little; when you're up in the air they circle underneath.
      let want = Math.atan2(_a.x, _a.z) + Math.sin(t * 0.9 + e.weave) * 0.35;
      let speed = C.speed * T.enemySpeed * (0.8 + 0.4 * Math.max(0, Math.sin(t * 2.2 + e.phase))); // stop-start skitter
      if (!grounded && d < 2.5) { want += Math.PI / 2; speed *= 0.6; }
      // A sky wedge in the way: about half wind up (back off, shaking and glowing) and ram it, again and
      // again; the rest scuttle round to its nearer edge looking for the gap.
      const W = this.game.wedges;
      if (e.charge > 0) {
        e.charge -= dt;
        want = Math.atan2(e.windAt.x - e.pos.x, e.windAt.z - e.pos.z);
        speed = C.speed * T.enemySpeed * 3.2;
      } else if (e.wind > 0) {
        e.wind -= dt * T.enemySpeed;
        speed = -0.35;
        want = Math.atan2(e.windAt.x - e.pos.x, e.windAt.z - e.pos.z); // turns to face it while backing off
        e.heading += Math.atan2(Math.sin(want - e.heading), Math.cos(want - e.heading)) * Math.min(1, dt * 6);
        e.flash = Math.max(e.flash, 0.55 + 0.45 * Math.sin(t * 40));
        if (e.wind <= 0) e.charge = 1.6;
      } else if (W.list.length) {
        _g.set(_head.x, e.pos.y, _head.z);
        const w = W.blocking(e.pos, _g, _p);
        if (w && W.rammer(e)) {
          if (e.pos.distanceTo(_p) < 3) { e.wind = T.wedge.windup; e.windAt = (e.windAt || new THREE.Vector3()).copy(_p); }
        } else if (w) {
          W.around(w, e.pos, _p);
          want = Math.atan2(_p.x - e.pos.x, _p.z - e.pos.z);
        }
      }
      let dh = want - e.heading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      e.heading += Math.max(-2.5 * dt, Math.min(2.5 * dt, dh));
      e.pos.x += Math.sin(e.heading) * speed * dt;
      e.pos.z += Math.cos(e.heading) * speed * dt;
      e.pos.y = this.game.groundY(e.pos.x, e.pos.z);
      if (grounded && d < C.reachDist) {
        this.list.splice(i, 1);
        this.onReach?.(e);
        continue;
      }
      _q.setFromAxisAngle(_up, e.heading);
      _p.copy(e.pos);
      if (e.wind > 0) _p.x += (Math.random() - 0.5) * 0.08, _p.z += (Math.random() - 0.5) * 0.08;
      this.mesh.setMatrixAt(n, _m.compose(_p, _q, _s));
      e.flash = Math.max(0, e.flash - dt * 4);
      this.mesh.setColorAt(n, _c.setRGB(e.flash, e.phase, speed / C.speed));
      // A low red glow and a little dust kicked up.
      if ((n + Math.floor(t * 30)) % 2 === 0) this.particles.emit(e.pos.x, e.pos.y + 0.25, e.pos.z, 0, 0, 0, _c.setRGB(0.9, 0.05, 0.03), 2.0, 0.1, 0);
      if (Math.random() < dt * 6) this.particles.emit(e.pos.x, e.pos.y + 0.05, e.pos.z, (Math.random() - 0.5) * 0.6, 0.3, (Math.random() - 0.5) * 0.6, _c.setRGB(0.5, 0.25, 0.15), 0.12, 0.5, 1);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}
