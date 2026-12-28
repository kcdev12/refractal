import * as THREE from 'three';
import { T } from './tuning.js';
import { playSample } from '../core/audio.js';

// Boss (end of the warp-speed level): a big six-armed robot, about three times your height, in
// chunky green 8-bit voxels, but not just blocks: a soft glowing green aura around it, emissive
// visor, chest core, vents and blaster tips. Original design. The top of its head is a glowing red
// weak spot, the only place hits count (T.boss.hp hits to kill). Every so often it bends forward
// and shows you the top of its head; jumping or flying gives a better angle any time. It hovers on
// thrusters, slowly advancing, and fires slow green projectiles at you (1 damage each). Touching it
// hurts (5). Defeat: chained blasts, then a huge explosion, then the level clears.
//
// It has six arms and two legs. Now and then it drops onto four limbs (the legs and its lowest pair
// of arms, which stretch down to the ground) and guns at you with the other four arms and the twin
// shoulder cannons, faster; then it stands up again. Eight guns in all.
//
// One draw call: all voxels in one face-culled geometry; each voxel carries a part id and the
// vertex shader moves it with that part's matrix (legs, torso, head, six arms).
const V = 0.17; // voxel size (m)
const P = { legs: 0, torso: 1, head: 2, arm0: 3 }; // arms 3..8
const HIP_Y = 13, NECK_Y = 24;
const HEAD_TOP = new THREE.Vector3(0, 32 * V, 0); // weak spot centre (head-part local, model space)

const C = {
  dark: [0.04, 0.12, 0.06], deep: [0.07, 0.3, 0.1], mid: [0.16, 0.62, 0.22], light: [0.42, 0.95, 0.42],
  hi: [0.75, 1.0, 0.7], metal: [0.1, 0.16, 0.12], visor: [0.75, 1.0, 0.8], core: [0.55, 1.0, 0.5], red: [1.0, 0.12, 0.08], redhi: [1.0, 0.55, 0.35],
};

function buildModel() {
  const vox = new Map(); // key -> { c, part, glow }
  const key = (x, y, z) => `${x},${y},${z}`;
  const put = (x, y, z, c, part, glow = 0) => vox.set(key(x, y, z), { c, part, glow });
  const box = (x0, x1, y0, y1, z0, z1, c, part, glow = 0) => {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) put(x, y, z, typeof c === 'function' ? c(x, y, z) : c, part, glow);
  };
  // Legs: thick pillars with knee plates and wide feet (hover thrusters underneath).
  for (const s of [-1, 1]) {
    const xa = s < 0 ? -5 : 2, xb = s < 0 ? -2 : 5;
    box(xa, xb, 0, 1, -2, 3, C.dark, P.legs);
    box(xa, xb, 2, 12, -2, 1, (x, y) => (y % 4 === 0 ? C.deep : C.mid), P.legs);
    box(xa, xb, 6, 7, 2, 2, C.light, P.legs); // knee plates
    put(s * 3.5 | 0, 4, 2, C.hi, P.legs, 0.6);
  }
  box(-5, 5, 12, 13, -2, 1, C.deep, P.legs); // hips
  // Torso: a chunky chest with a glowing core, vents and shoulder blocks.
  box(-6, 6, 14, 23, -3, 3, (x, y, z) => (z === 3 && (y === 15 || y === 22) ? C.light : (x + y) % 5 === 0 && Math.abs(x) > 3 ? C.deep : C.mid), P.torso);
  box(-2, 2, 17, 20, 4, 4, C.core, P.torso, 1.0); // core
  box(-1, 1, 18, 19, 5, 5, C.hi, P.torso, 1.0);
  for (const s of [-1, 1]) {
    for (let y = 15; y <= 21; y += 2) put(s * 5, y, 4, C.light, P.torso, 0.7); // vents
    box(s < 0 ? -8 : 7, s < 0 ? -7 : 8, 20, 23, -2, 2, C.light, P.torso); // shoulder pads
    put(s * 8, 23, 0, C.hi, P.torso, 0.8);
    // shoulder cannon: a long twin barrel over each shoulder pad
    box(s < 0 ? -8 : 7, s < 0 ? -7 : 8, 24, 25, -2, 1, C.deep, P.torso);
    for (const bx of s < 0 ? [-8, -7] : [7, 8]) { box(bx, bx, 25, 25, 2, 6, C.metal, P.torso); put(bx, 25, 7, C.core, P.torso, 1.0); }
  }
  box(-1, 1, 24, 24, -1, 1, C.metal, P.head); // neck
  // Head: blocky helm with a glowing visor and side fins; the red weak spot on top.
  box(-3, 3, 25, 30, -3, 3, (x, y, z) => (y === 30 ? C.light : C.mid), P.head);
  box(-2, 2, 27, 28, 4, 4, C.visor, P.head, 1.0);
  put(-1, 28, 5, C.hi, P.head, 1.0); put(1, 28, 5, C.hi, P.head, 1.0);
  for (const s of [-1, 1]) { box(s * 4, s * 4, 26, 29, -1, 1, C.deep, P.head); put(s * 5, 29, 0, C.hi, P.head, 0.8); }
  box(-1, 1, 31, 31, -1, 1, (x, y, z) => (x === 0 && z === 0 ? C.redhi : C.red), P.head, 1.0); // small red weak spot
  put(0, 32, 0, C.redhi, P.head, 1.0);
  // Six arms: three per side (upper, mid, low): out from the shoulder, down, then forward to a blaster.
  const shoulders = [];
  [22, 19, 16].forEach((ys, i) => {
    for (const s of [-1, 1]) {
      const part = P.arm0 + i * 2 + (s > 0 ? 1 : 0);
      const x0 = s * 9, x1 = s * 10;
      const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
      box(lo, hi, ys - 1, ys, -1, 0, C.deep, part); // shoulder joint
      box(lo, hi, ys - 5, ys - 2, -1, 0, C.mid, part); // upper arm (down)
      box(lo, hi, ys - 6, ys - 5, 1, 5, (x, y, z) => (z === 3 ? C.light : C.mid), part); // forearm (forward)
      box(lo, hi, ys - 6, ys - 5, 6, 6, C.core, part, 1.0); // blaster tip
      shoulders.push({ part, pivot: new THREE.Vector3(s * 9.5 * V, (ys - 0.5) * V, -0.5 * V), tip: new THREE.Vector3(s * 9.5 * V, (ys - 5.5) * V, 7 * V) });
    }
  });
  // Face-culled mesh: a face only where the neighbour is empty or belongs to another part.
  const pos = [], nor = [], col = [], part = [], glow = [];
  const faces = [
    [[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]], [[-1, 0, 0], [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]]],
    [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
    [[0, 0, 1], [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]]], [[0, 0, -1], [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]],
  ];
  for (const [k, v] of vox) {
    const [x, y, z] = k.split(',').map(Number);
    for (const [n, q] of faces) {
      const nb = vox.get(key(x + n[0], y + n[1], z + n[2]));
      if (nb && nb.part === v.part) continue;
      // A little per-face shading jitter so the flat colours read as 8-bit pixels.
      const j = 0.92 + ((x * 7 + y * 13 + z * 5) % 5) * 0.03;
      const quad = q.map(([a, b, c]) => [(x - 0.5 + a) * V, (y + b) * V, (z - 0.5 + c) * V]);
      for (const idx of [0, 1, 2, 0, 2, 3]) {
        pos.push(...quad[idx]); nor.push(...n);
        col.push(v.c[0] * j, v.c[1] * j, v.c[2] * j); part.push(v.part); glow.push(v.glow);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 3, 0), 7);
  const cannons = [-1, 1].map((s) => new THREE.Vector3(s * 7.5 * V, 25.5 * V, 7.5 * V)); // torso-local muzzles
  return { geometry: g, shoulders, cannons, voxels: [...vox.entries()] };
}

const vert = /* glsl */ `
attribute vec3 color; attribute float aPart; attribute float aGlow;
uniform mat4 uParts[9];
varying vec3 vC; varying vec3 vN; varying vec3 vV; varying float vGlow; varying float vRed;
void main() {
  mat4 pm = uParts[int(aPart + 0.5)];
  vec4 w = modelMatrix * pm * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * mat3(pm) * normal);
  vV = normalize(cameraPosition - w.xyz);
  vC = color; vGlow = aGlow;
  vRed = step(0.9, color.r) * step(color.g, 0.6); // the weak spot
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const frag = /* glsl */ `
uniform float uTime; uniform float uHit; uniform float uWeak;
varying vec3 vC; varying vec3 vN; varying vec3 vV; varying float vGlow; varying float vRed;
void main() {
  vec3 n = normalize(vN);
  float key = max(0.0, dot(n, normalize(vec3(0.3, 0.8, 0.5))));
  float rim = pow(1.0 - abs(dot(n, vV)), 2.0);
  vec3 c = vC * (0.35 + 0.75 * key);
  c += vC * vGlow * (0.9 + 0.3 * sin(uTime * 4.0)); // emissive highlights
  c += vec3(0.25, 1.0, 0.35) * rim * 0.55; // soft green edge glow
  c = mix(c, vec3(1.0, 0.25, 0.15) * (1.3 + 0.7 * sin(uTime * 9.0)) + vec3(uWeak), vRed); // pulsing weak spot
  gl_FragColor = vec4(mix(c, vec3(1.0), uHit), 1.0);
}`;

function auraTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(90,255,120,0.55)');
  grd.addColorStop(0.45, 'rgba(40,200,80,0.22)');
  grd.addColorStop(1, 'rgba(0,80,20,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

const MAXP = 32;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _n = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _head = new THREE.Vector3();
const _col = new THREE.Color();
const GREEN = new THREE.Color(0.3, 1, 0.4);
const GREEN2 = new THREE.Color(0.6, 1, 0.55);

export class Boss {
  constructor(scene, particles, shards, player, game) {
    Object.assign(this, { scene, particles, shards, player, game });
    const { geometry, shoulders, cannons, voxels } = buildModel();
    this.shoulders = shoulders;
    this.cannons = cannons;
    this.voxels = voxels;
    this.parts = Array.from({ length: 9 }, () => new THREE.Matrix4());
    this.material = new THREE.ShaderMaterial({
      uniforms: { uParts: { value: this.parts }, uTime: { value: 0 }, uHit: { value: 0 }, uWeak: { value: 0 } },
      vertexShader: vert, fragmentShader: frag,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.aura.visible = false;
    scene.add(this.aura);
    // Green projectiles: a bright core and a soft glow (two instanced draws).
    const sphere = new THREE.IcosahedronGeometry(1, 1);
    this.shots = [];
    this.shotCore = new THREE.InstancedMesh(sphere, new THREE.MeshBasicMaterial({ color: 0xd8ffd8 }), MAXP);
    this.shotGlow = new THREE.InstancedMesh(sphere, new THREE.MeshBasicMaterial({ color: 0x30ff50, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.45 }), MAXP);
    for (const m of [this.shotCore, this.shotGlow]) { m.count = 0; m.frustumCulled = false; scene.add(m); }
    this.active = false;
    this.state = 'off';
    this.onDefeated = null; // () => void, after the big explosion
    this.weakWorld = new THREE.Vector3();
    this.weakNormal = new THREE.Vector3();
    this.sound = null; // positional servo hum handle (spatial)
  }

  get pos() { return this.mesh.position; }

  // Warp in ahead of the player.
  start() {
    const r = this.player.rig.position;
    this.mesh.position.set(r.x, 0.25, r.z - T.boss.startDist);
    this.hp = T.boss.hp;
    this.active = true;
    this.state = 'in';
    this.t = 0;
    this.bend = 0;
    this.bendT = T.boss.bendEvery * 0.6;
    this.crawl = 0; // 0 = upright on two legs, 1 = down on four (two legs + the lowest pair of arms)
    this.crawlWant = 0;
    this.modeT = T.boss.modeEvery * 0.7;
    this.fireT = 2.5;
    this.touchT = 0;
    this.hitFlash = 0;
    this.stepT = 0;
    this.shots.length = 0;
    this.mesh.visible = this.aura.visible = true;
    playSample('bossalarm', { gain: 0.8 });
    const p = this.mesh.position;
    this.particles.emit(p.x, p.y + 3, p.z, 0, 0, 0, GREEN2, 14, 0.5);
  }

  clear() {
    this.active = false;
    this.state = 'off';
    this.mesh.visible = this.aura.visible = false;
    this.shots.length = 0;
    this.shotCore.count = this.shotGlow.count = 0;
  }

  // Pose: torso bends forward about the hips; the head sits on the torso; arms swing at the shoulders.
  _pose(t) {
    const [legs, torso, head] = this.parts;
    const sway = Math.sin(t * 1.6) * 0.04;
    legs.makeRotationX(sway * 0.5);
    _a.set(0, HIP_Y * V, 0);
    const pitch = this.bend * T.boss.bendAngle + this.crawl * 0.55 + sway;
    torso.makeTranslation(_a.x, _a.y, _a.z).multiply(_m.makeRotationX(pitch)).multiply(_m2.makeTranslation(-_a.x, -_a.y, -_a.z));
    _a.set(0, NECK_Y * V, 0);
    head.copy(torso).multiply(_m.makeTranslation(_a.x, _a.y, _a.z)).multiply(_m2.makeRotationY(Math.sin(t * 0.7) * 0.25 * (1 - this.bend))).multiply(_m.makeTranslation(-_a.x, -_a.y, -_a.z));
    this.mesh.updateMatrixWorld();
    this.shoulders.forEach((s, i) => {
      const side = i % 2 ? 1 : -1, row = Math.floor(i / 2);
      let swing = Math.sin(t * 2.2 + row * 1.3 + side) * 0.35 - (this.aimArm === i ? 0.6 * this.armKick : 0);
      let out = side * (0.15 + 0.12 * Math.sin(t * 1.3 + i));
      let k = 1;
      if (row === 2 && this.crawl > 0.01) {
        // Walking on these: the forearm points straight down to the ground and stretches to reach it,
        // stepping in turn.
        const step = Math.sin(t * 3.2 + side * 1.6) * 0.18;
        const down = Math.PI / 2 - pitch + step;
        swing = THREE.MathUtils.lerp(swing, down, this.crawl);
        out = THREE.MathUtils.lerp(out, side * 0.22, this.crawl);
        _b.copy(s.pivot).applyMatrix4(_m.multiplyMatrices(this.mesh.matrixWorld, torso));
        const reach = (_b.y - this.mesh.position.y + 0.25 - Math.max(0, Math.sin(t * 3.2 + side * 1.6)) * 0.3) / (7.5 * V);
        k = THREE.MathUtils.lerp(1, Math.max(1, reach), this.crawl);
      } else if (row < 2 && this.crawl > 0.01) {
        swing = THREE.MathUtils.lerp(swing, -pitch * 0.9 + Math.sin(t * 2.6 + i) * 0.12, this.crawl); // gunning forward
      }
      this.parts[3 + i].copy(torso).multiply(_m.makeTranslation(s.pivot.x, s.pivot.y, s.pivot.z))
        .multiply(_m2.makeRotationFromEuler(new THREE.Euler(swing - this.bend * 0.6, 0, out)))
        .multiply(_m2.makeScale(1, 1, k))
        .multiply(_m.makeTranslation(-s.pivot.x, -s.pivot.y, -s.pivot.z));
    });
    this.mesh.updateMatrixWorld();
    // Weak spot: the top of the head in the world, and which way it faces.
    _m.multiplyMatrices(this.mesh.matrixWorld, head);
    this.weakWorld.copy(HEAD_TOP).applyMatrix4(_m);
    this.weakNormal.set(0, 1, 0).transformDirection(_m);
  }

  // Bullet test. Returns { t, weak } (weak = hit the red top of the head), or null.
  raycast(o, d) {
    if (!this.active || this.state === 'dying') return null;
    let best = null;
    // Weak spot: a sphere around the head top, only from the side it faces.
    _a.subVectors(this.weakWorld, o);
    let t = _a.dot(d);
    const rw = T.boss.weakRadius + Math.max(0, t) * T.aimAssist * 0.5;
    if (t > 0 && _a.lengthSq() - t * t < rw * rw && -d.dot(this.weakNormal) > 0.15) best = { t: t - 0.2, weak: true };
    // Body: a few spheres (torso, head, hips, legs) block bullets.
    for (const s of this._spheres()) {
      _a.subVectors(s.c, o);
      t = _a.dot(d);
      if (t < 0 || (best && t >= best.t)) continue;
      if (_a.lengthSq() - t * t < s.r * s.r) best = { t: t - s.r * 0.7, weak: false };
    }
    return best;
  }

  _spheres() {
    const out = this._sp || (this._sp = [0, 1, 2, 3, 4].map(() => ({ c: new THREE.Vector3(), r: 0 })));
    const w = this.mesh.matrixWorld;
    const set = (i, part, x, y, z, r) => { out[i].c.set(x, y, z).applyMatrix4(_m.multiplyMatrices(w, this.parts[part])); out[i].r = r; };
    set(0, P.torso, 0, 19 * V, 0, 1.15);
    set(1, P.head, 0, 27.5 * V, 0, 0.62);
    set(2, P.legs, 0, 12 * V, 0, 0.95);
    set(3, P.legs, -3.5 * V, 5 * V, 0, 0.5);
    set(4, P.legs, 3.5 * V, 5 * V, 0, 0.5);
    return out;
  }

  // A grenade segment: 'weak' if it lands on the head top, 'body' if it hits the robot, else null.
  segmentHit(a, b) {
    if (!this.active || this.state === 'dying') return null;
    _b.subVectors(b, a);
    const len = _b.length();
    if (len < 1e-6) return null;
    _b.divideScalar(len);
    const r = this.raycast(a, _b);
    return r && r.t <= len + 0.3 ? (r.weak ? 'weak' : 'body') : null;
  }

  // A hit on the weak spot.
  hit() {
    if (this.state === 'dying') return;
    this.hp = Math.max(0, this.hp - 1);
    this.hitFlash = 1;
    playSample('bosshit', { gain: 1, rate: 0.9 + Math.random() * 0.2 });
    const p = this.weakWorld;
    for (let i = 0; i < 20; i++) {
      _a.set(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(4 + Math.random() * 4);
      this.particles.emit(p.x, p.y, p.z, _a.x, _a.y, _a.z, i % 2 ? _col.setRGB(1, 0.3, 0.15) : GREEN2, 0.18, 0.5, 4);
    }
    if (this.hp <= 0) this._die();
  }

  // A shot that hit the armour: a spark and a ping, no damage.
  ping(p) {
    playSample('bossping', { gain: 0.5, rate: 0.9 + Math.random() * 0.3 });
    for (let i = 0; i < 6; i++) this.particles.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4, GREEN2, 0.08, 0.3, 4);
  }

  _die() {
    this.state = 'dying';
    this.t = 0;
    this.blasts = 0;
    for (const s of this.shots) s.life = 0;
  }

  // The finale: chained blasts across the body, then one huge explosion and a burst of voxels.
  _dying(dt) {
    this.t += dt;
    const p = this.mesh.position;
    const D = T.boss.deathTime;
    const want = Math.floor((this.t / D) * 9);
    while (this.blasts < Math.min(9, want)) {
      this.blasts++;
      _a.set((Math.random() - 0.5) * 3, 1 + Math.random() * 4.5, (Math.random() - 0.5) * 2).add(p);
      this.particles.emit(_a.x, _a.y, _a.z, 0, 0, 0, _col.setRGB(1, 0.9, 0.6), 3.5, 0.25);
      this.particles.emit(_a.x, _a.y, _a.z, 0, 0, 0, GREEN, 6, 0.4);
      playSample('boom', { gain: 0.7, rate: 0.8 + Math.random() * 0.4 });
      this.hitFlash = 1;
    }
    this.mesh.position.x += (Math.random() - 0.5) * 0.08; // shudders
    if (this.t >= D) {
      // The big one.
      playSample('bossboom', { gain: 1 });
      this.particles.emit(p.x, p.y + 3, p.z, 0, 0, 0, _col.setRGB(1, 1, 0.9), 22, 0.35);
      this.particles.emit(p.x, p.y + 3, p.z, 0, 0, 0, GREEN, 34, 0.9);
      for (let i = 0; i < 90; i++) {
        _a.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar(10 + Math.random() * 18);
        this.particles.emit(p.x, p.y + 3, p.z, _a.x, _a.y, _a.z, i % 3 ? GREEN2 : _col.setRGB(1, 0.85, 0.5), 0.5, 1.2, 2);
      }
      const w = this.mesh.matrixWorld;
      for (let i = 0; i < this.voxels.length; i += 5) {
        const [k, v] = this.voxels[i];
        const [x, y, z] = k.split(',').map(Number);
        _a.set(x * V, y * V, z * V).applyMatrix4(_m.multiplyMatrices(w, this.parts[v.part]));
        _b.subVectors(_a, p).setY(_a.y - p.y - 2).normalize().multiplyScalar(5 + Math.random() * 12);
        _col.setRGB(v.c[0], v.c[1], v.c[2]);
        this.shards.emit(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _col, 0, 1.0 + Math.random() * 0.8, 0.22);
      }
      for (const h of Object.values(this.player.hands)) this.player.haptic(1, 500, h);
      this.clear();
      this.onDefeated?.();
    }
  }

  update(dt, t) {
    if (!this.active) return;
    this.material.uniforms.uTime.value = t;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 5);
    this.material.uniforms.uHit.value = this.hitFlash * 0.6;
    this.armKick = Math.max(0, (this.armKick || 0) - dt * 3);
    const B = T.boss, p = this.mesh.position, P2 = this.player;
    P2.camera.getWorldPosition(_head);
    if (this.state === 'dying') { this._pose(t); this._dying(dt); this._updateShots(dt); this._aura(t); return; }
    this.t += dt;
    // Face the player and slowly advance (hovering), stopping a few metres short.
    _a.set(_head.x - p.x, 0, _head.z - p.z);
    const dist = _a.length();
    this.mesh.rotation.y = Math.atan2(_a.x, _a.z);
    if (dist > B.stopDist && this.bend < 0.2) {
      p.addScaledVector(_a.normalize(), Math.min(dist - B.stopDist, B.speed * T.enemySpeed * dt));
      if ((this.stepT -= dt) <= 0) { this.stepT = 1.5; playSample('bossstep', { gain: 0.45, rate: 0.9 + Math.random() * 0.15 }); }
    }
    p.y = 0.25 + Math.sin(t * 1.4) * 0.08;
    // Now and then it drops onto four limbs (two legs and its lowest pair of arms) and guns at you
    // with the other four arms and the shoulder cannons, then stands up again.
    if ((this.modeT -= dt) <= 0) {
      this.crawlWant = this.crawlWant ? 0 : 1;
      this.modeT = (this.crawlWant ? B.crawlTime : B.modeEvery) * (0.8 + Math.random() * 0.4);
      playSample('bossstep', { gain: 0.7, rate: 0.6 });
    }
    this.crawl += (this.crawlWant - this.crawl) * Math.min(1, dt * 1.8);
    // Bend forward now and then (upright only), showing the weak spot.
    this.bendT -= dt;
    let want = 0;
    if (this.bendT <= 0 && this.crawl < 0.2) {
      const k = -this.bendT;
      if (k < B.bendHold + 1.6) want = 1;
      else this.bendT = B.bendEvery * (0.8 + Math.random() * 0.4);
      if (k < dt * 1.5) playSample('bossstep', { gain: 0.6, rate: 0.7 });
    }
    this.bend += (want - this.bend) * Math.min(1, dt * 2.2);
    this._pose(t);
    // Fire green projectiles from the blaster tips (not while bent over).
    if (this.state === 'in' && this.bend < 0.3 && (this.fireT -= dt) <= 0) {
      const four = this.crawl > 0.5; // on four limbs: faster volleys from the four free arms plus the cannons
      this.fireT = B.fireEvery * (four ? 0.55 : 1) * (0.7 + Math.random() * 0.6);
      for (let k = 0; k < B.volley + (four ? 1 : 0); k++) this._fire(four ? Math.floor(Math.random() * 4) : Math.floor(Math.random() * 6));
      if (Math.random() < (four ? 0.8 : 0.4)) this._fire(6 + (Math.random() < 0.5 ? 0 : 1)); // a shoulder cannon
    }
    // Touching it hurts.
    this.touchT = Math.max(0, this.touchT - dt);
    if (this.touchT <= 0) {
      for (const s of this._spheres()) {
        if (s.c.distanceTo(_head) < s.r + 0.35) {
          this.touchT = 1;
          this.game.damage(B.touchDamage, { light: true });
          _a.subVectors(_head, p).setY(0).normalize();
          P2.rig.position.addScaledVector(_a, 0.8); // knocked back
          break;
        }
      }
    }
    this._updateShots(dt);
    this._aura(t);
  }

  _aura(t) {
    const p = this.mesh.position;
    this.aura.position.set(p.x, p.y + 3, p.z);
    this.aura.scale.setScalar(9 + Math.sin(t * 2.3) * 0.6);
    this.aura.material.opacity = 0.75 + 0.25 * Math.sin(t * 3.1);
    if (Math.random() < 0.6) {
      _a.set((Math.random() - 0.5) * 4, Math.random() * 5.5, (Math.random() - 0.5) * 2.5).add(p);
      this.particles.emit(_a.x, _a.y, _a.z, 0, 0.6 + Math.random(), 0, GREEN, 0.15, 1.2, 0);
    }
  }

  _fire(arm) {
    if (this.shots.length >= MAXP) return;
    const tip = arm >= 6
      ? this.cannons[arm - 6].clone().applyMatrix4(_m.multiplyMatrices(this.mesh.matrixWorld, this.parts[P.torso]))
      : this.shoulders[arm].tip.clone().applyMatrix4(_m.multiplyMatrices(this.mesh.matrixWorld, this.parts[3 + arm]));
    this.player.camera.getWorldPosition(_head);
    _a.subVectors(_head, tip).add(_b.set((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.5, 0)).normalize().multiplyScalar(T.boss.shotSpeed);
    this.shots.push({ pos: tip, vel: _a.clone(), life: 9 });
    this.aimArm = arm;
    this.armKick = 1;
    playSample('bossshot', { gain: 0.5, rate: 0.85 + Math.random() * 0.3 });
    this.particles.emit(tip.x, tip.y, tip.z, 0, 0, 0, GREEN2, 1.2, 0.15);
  }

  // Shooting a projectile pops it (no combo either way).
  raycastShots(o, d) {
    let best = null, bestT = Infinity;
    for (const s of this.shots) {
      _a.subVectors(s.pos, o);
      const t = _a.dot(d);
      if (t < 0 || t > bestT) continue;
      const r = 0.3 + t * T.aimAssist;
      if (_a.lengthSq() - t * t < r * r) { best = s; bestT = t; }
    }
    return best ? { s: best, t: bestT } : null;
  }

  popShot(s) {
    s.life = 0;
    this.particles.emit(s.pos.x, s.pos.y, s.pos.z, 0, 0, 0, GREEN2, 1.0, 0.2);
  }

  // Everything within r of a point/ray is popped (clap, shockwaves).
  popNear(p, r) { for (const s of this.shots) if (s.pos.distanceTo(p) < r) this.popShot(s); }

  _updateShots(dt) {
    this.player.camera.getWorldPosition(_head);
    let n = 0;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.life -= dt;
      s.pos.addScaledVector(s.vel, dt);
      if (s.life <= 0 || s.pos.y < -2) { this.shots.splice(i, 1); continue; }
      const wh = this.game.wedges.collide(s.pos, 0.2); // so does a sky wedge
      if (wh) { this.shots.splice(i, 1); this.game.wedges.hit(wh.w, s.pos); continue; }
      const sh = this.game.shield.block(s.pos, 0.15); // a forearm shield stops it
      if (sh) { this.shots.splice(i, 1); this.game.shield.hit(sh, s.pos); continue; }
      if (s.pos.distanceTo(_head) < T.boss.shotHitRadius) {
        this.shots.splice(i, 1);
        this.game.damage(T.boss.shotDamage, { light: true });
        continue;
      }
      const k = 1 + 0.25 * Math.sin(s.life * 25);
      this.shotCore.setMatrixAt(n, _m.makeScale(0.11, 0.11, 0.11).setPosition(s.pos));
      this.shotGlow.setMatrixAt(n, _m.makeScale(0.28 * k, 0.28 * k, 0.28 * k).setPosition(s.pos));
      if (Math.random() < 0.5) this.particles.emit(s.pos.x, s.pos.y, s.pos.z, 0, 0, 0, GREEN, 0.25, 0.25, 0);
      n++;
    }
    this.shotCore.count = this.shotGlow.count = n;
    this.shotCore.instanceMatrix.needsUpdate = this.shotGlow.instanceMatrix.needsUpdate = true;
  }
}
