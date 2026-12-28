import * as THREE from 'three';
import { T } from './tuning.js';
import { playSample } from '../core/audio.js';

// City boss (end of the rooftops level): a big mechanical spider in chunky voxels, built like a
// classic 8-bit robot master: gunmetal and steel plates, yellow-and-black hazard stripes, pistons
// on its legs, and one big glowing red eye on the front of its head, the only weak spot
// (`spider.hp` eye hits; the armour stops other shots with a spark and a ping). It leaps from
// rooftop to rooftop. It perches a few seconds facing you, then either repositions to another
// roof or pounces at you: it crouches while a red target ring marks where you stand
// (`spider.windup` s), then jumps in a high arc and lands there. If you're still within
// `spider.landRadius` m and not well above it, the landing costs `spider.landDamage` and knocks you
// back, so keep moving from roof to roof and shoot its eye. Touching it costs 5.
// Defeat: chained blasts, a huge explosion and a burst of voxels, then the level clears.
//
// One draw call: all voxels in one face-culled mesh; each voxel carries a part id and the vertex
// shader moves it with that part's matrix (body, 8 upper legs, 8 lower legs).
const V = 0.2;
const NP = 17;
const LU = 12, LL = 13; // upper / lower leg length (voxels)

const C = {
  gun: [0.2, 0.22, 0.27], steel: [0.48, 0.52, 0.6], light: [0.75, 0.8, 0.88], dark: [0.08, 0.09, 0.11],
  yellow: [1.0, 0.78, 0.1], black: [0.05, 0.05, 0.05], red: [1.0, 0.1, 0.06], redhi: [1.0, 0.6, 0.4], glow: [1.0, 0.35, 0.15],
};

function buildModel() {
  const vox = new Map();
  const key = (x, y, z, p) => `${x},${y},${z},${p}`;
  const put = (x, y, z, c, part, glow = 0) => vox.set(key(x, y, z, part), { x, y, z, c, part, glow });
  const box = (x0, x1, y0, y1, z0, z1, c, part, glow = 0) => {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) put(x, y, z, typeof c === 'function' ? c(x, y, z) : c, part, glow);
  };
  // Body (part 0), body-local: thorax at the origin, head in front (+z), abdomen behind.
  box(-5, 5, -2, 3, -4, 5, (x, y, z) => (y === 3 ? (Math.abs(x) < 4 ? C.light : C.steel) : (z === 5 || z === -4) && y < 1 ? C.dark : C.steel), 0);
  box(-4, 4, 4, 4, -3, 4, (x, y, z) => ((x + z) % 3 === 0 ? C.gun : C.steel), 0); // top plate
  for (let x = -4; x <= 4; x++) put(x, 2, 6, ((x + 8) >> 1) % 2 ? C.yellow : C.black, 0); // hazard stripe
  // abdomen: a rounded shell with stripes and vents
  for (let x = -6; x <= 6; x++) for (let y = -3; y <= 5; y++) for (let z = -15; z <= -4; z++) {
    const ex = x / 6.5, ey = (y - 1) / 4.5, ez = (z + 9.5) / 6;
    if (ex * ex + ey * ey + ez * ez > 1) continue;
    const stripe = z % 4 === 0;
    put(x, y, z, stripe ? (((x + 9) >> 1) % 2 ? C.yellow : C.black) : y > 3 ? C.light : C.gun, 0);
  }
  box(-1, 1, 5, 6, -13, -7, C.dark, 0); // dorsal spine
  for (let z = -12; z <= -8; z += 2) put(0, 7, z, C.glow, 0, 1); // spine lights
  // head: a squat helmet with a big red eye and two small ones, mandibles under it
  box(-4, 4, -1, 4, 6, 10, (x, y, z) => (y === 4 ? C.light : C.steel), 0);
  box(-2, 2, 0, 3, 11, 11, (x, y) => (x === 0 && (y === 1 || y === 2) ? C.redhi : C.red), 0, 1); // big eye (weak spot)
  put(-1, 1, 12, C.redhi, 0, 1); put(1, 2, 12, C.redhi, 0, 1); put(0, 1, 12, C.redhi, 0, 1); put(0, 2, 12, C.redhi, 0, 1);
  put(-3, 3, 11, C.glow, 0, 1); put(3, 3, 11, C.glow, 0, 1); // small eyes
  for (const s of [-1, 1]) { box(s * 2, s * 3, -3, -1, 10, 12, C.dark, 0); put(s * 2, -4, 12, C.light, 0); } // mandibles
  box(-1, 1, 5, 7, 8, 9, C.dark, 0); put(0, 8, 8, C.glow, 0, 1); // antenna
  // Legs. Upper leg (parts 1..8) local: from the hip at the origin out along +x.
  // Lower leg (parts 9..16) local: from the knee at the origin down along -y.
  for (let i = 0; i < 8; i++) {
    const up = 1 + i, lo = 9 + i;
    box(0, 1, -1, 1, -1, 1, C.dark, up); // hip joint
    box(2, LU - 1, 0, 1, 0, 0, (x) => (x % 4 === 0 ? C.yellow : C.gun), up); // thin strut
    box(3, LU - 3, -1, -1, 0, 0, C.light, up); // piston rod under it
    box(LU - 1, LU, -1, 1, -1, 1, C.steel, up); // knee
    put(LU, 2, 0, C.glow, up, 1);
    box(0, 0, -LL + 2, -2, 0, 0, (x, y) => (y % 4 === 0 ? C.black : C.steel), lo);
    box(1, 1, -7, -3, 0, 0, C.yellow, lo); // shin guard
    box(-1, 1, -LL, -LL + 1, 0, 0, C.dark, lo); // foot
    put(0, -LL - 1, 0, C.light, lo); // claw tip
  }
  // Face-culled mesh.
  const pos = [], nor = [], col = [], part = [], glow = [];
  const faces = [
    [[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]], [[-1, 0, 0], [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]]],
    [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
    [[0, 0, 1], [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]]], [[0, 0, -1], [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]],
  ];
  for (const v of vox.values()) {
    const { x, y, z } = v;
    for (const [n, q] of faces) {
      if (vox.has(key(x + n[0], y + n[1], z + n[2], v.part))) continue;
      const j = 0.9 + ((x * 7 + y * 13 + z * 5) & 3) * 0.04;
      const quad = q.map(([a, b, c]) => [(x - 0.5 + a) * V, (y - 0.5 + b) * V, (z - 0.5 + c) * V]);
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
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 10);
  return { geometry: g, voxels: [...vox.values()].filter((_, i) => i % 6 === 0) };
}

const vert = /* glsl */ `
attribute vec3 color; attribute float aPart; attribute float aGlow;
uniform mat4 uParts[${NP}];
varying vec3 vC; varying vec3 vN; varying vec3 vV; varying float vGlow; varying float vRed;
void main() {
  mat4 pm = uParts[int(aPart + 0.5)];
  vec4 w = modelMatrix * pm * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * mat3(pm) * normal);
  vV = normalize(cameraPosition - w.xyz);
  vC = color; vGlow = aGlow;
  vRed = step(0.95, color.r) * step(color.g, 0.62) * step(color.b, 0.45) * aGlow;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const frag = /* glsl */ `
uniform float uTime; uniform float uHit;
varying vec3 vC; varying vec3 vN; varying vec3 vV; varying float vGlow; varying float vRed;
void main() {
  vec3 n = normalize(vN);
  float key = max(0.0, dot(n, normalize(vec3(0.3, 0.8, 0.5))));
  float spec = pow(max(0.0, dot(reflect(-vV, n), normalize(vec3(0.3, 0.8, 0.5)))), 12.0);
  float rim = pow(1.0 - abs(dot(n, vV)), 2.5);
  vec3 c = vC * (0.3 + 0.8 * key) + vec3(0.5) * spec * (1.0 - vGlow) + vec3(0.6, 0.7, 1.0) * rim * 0.25;
  c += vC * vGlow * (0.9 + 0.3 * sin(uTime * 5.0));
  c = mix(c, vec3(1.0, 0.2, 0.1) * (1.4 + 0.6 * sin(uTime * 10.0)), vRed); // the pulsing eye
  gl_FragColor = vec4(mix(c, vec3(1.0), uHit), 1.0);
}`;

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4();
const _head = new THREE.Vector3(), _col = new THREE.Color(), _q = new THREE.Quaternion();
const RED = new THREE.Color(1, 0.25, 0.1), WHITE = new THREE.Color(1, 0.95, 0.85), STEEL = new THREE.Color(0.6, 0.7, 0.9);
// Leg directions (angle from sideways toward the front) and hip positions (voxels, body-local).
const LEGA = [0.95, 0.35, -0.3, -0.9];
const HIPZ = [4, 1.5, -1, -3.5];
const EYE = new THREE.Vector3(0, 1.5 * V, 12 * V); // weak spot, body-local
const EYEN = new THREE.Vector3(0, 0, 1);

export class Spider {
  constructor(scene, particles, shards, player, game) {
    Object.assign(this, { scene, particles, shards, player, game });
    const { geometry, voxels } = buildModel();
    this.voxels = voxels;
    this.parts = Array.from({ length: NP }, () => new THREE.Matrix4());
    this.material = new THREE.ShaderMaterial({ uniforms: { uParts: { value: this.parts }, uTime: { value: 0 }, uHit: { value: 0 } }, vertexShader: vert, fragmentShader: frag });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.scale.setScalar(1.25);
    scene.add(this.mesh);
    // The target ring where it's about to land.
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff2a10, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.visible = false;
    scene.add(this.ring);
    this.active = false;
    this.state = 'off';
    this.onDefeated = null;
    this.feet = new THREE.Vector3(); // ground point under it
    this.from = new THREE.Vector3();
    this.to = new THREE.Vector3();
    this.eyeWorld = new THREE.Vector3();
    this.eyeNormal = new THREE.Vector3();
    this.yaw = 0;
  }

  get roofs() { return this.game.director?.env?.roofs || []; }

  start() {
    const S = T.spider;
    this.hp = S.hp;
    this.active = true;
    this.hitFlash = 0;
    this.touchT = 0;
    this.crouch = 0;
    this.tuck = 0;
    this.mesh.visible = true;
    // It drops in from the sky onto a roof near you.
    this._pickRoof(this.to, false);
    this.from.copy(this.to).add(_a.set(0, 40, 0));
    this.feet.copy(this.from);
    this._jump(this.to, false, 1.4);
    this.state = 'jump';
    playSample('bossalarm', { gain: 0.8, rate: 0.85 });
  }

  clear() {
    this.active = false;
    this.state = 'off';
    this.mesh.visible = false;
    this.ring.visible = false;
  }

  // A roof near you (not yours unless `mine`), as a landing point.
  _pickRoof(out, mine) {
    const P = this.player.rig.position, list = this.roofs;
    const here = list.find((r) => Math.abs(P.x - r.x) <= r.w / 2 && Math.abs(P.z - r.z) <= r.d / 2);
    const opts = list.filter((r) => r !== here && Math.hypot(r.x - P.x, r.z - P.z) < 24 && Math.hypot(r.x - this.feet.x, r.z - this.feet.z) > 4);
    const r = (mine && here) || opts[Math.floor(Math.random() * opts.length)] || list[0];
    if (!r) { out.set(P.x, 0, P.z - 10); return out; }
    out.set(r.x + (Math.random() - 0.5) * (r.w - 5), r.h, r.z + (Math.random() - 0.5) * (r.d - 5));
    return out;
  }

  _jump(to, attack, time = T.spider.jumpTime) {
    this.from.copy(this.feet);
    this.to.copy(to);
    this.attack = attack;
    this.jt = 0;
    this.jTime = time;
    this.state = 'jump';
    playSample('grenade', { gain: 0.9, rate: 0.55 });
    playSample('bossstep', { gain: 0.6, rate: 1.3 });
  }

  _land() {
    const S = T.spider;
    this.state = 'perch';
    this.t = S.perchTime * (0.7 + Math.random() * 0.6);
    this.tuck = -0.6; // legs splay on impact
    this.ring.visible = false;
    playSample('bossstep', { gain: 1, rate: 0.6 });
    playSample('boom', { gain: 0.8, rate: 0.6 });
    const p = this.feet;
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, s = 5 + Math.random() * 6;
      this.particles.emit(p.x, p.y + 0.2, p.z, Math.cos(a) * s, 0.5 + Math.random() * 2, Math.sin(a) * s, i % 2 ? STEEL : WHITE, 0.25, 0.6, 2);
    }
    // Landing on you hurts (unless you're well above it).
    const P = this.player.rig.position;
    const dh = Math.hypot(P.x - p.x, P.z - p.z);
    if (dh < S.landRadius && P.y - p.y < 2.5 && P.y - p.y > -2) {
      this.game.damage(S.landDamage);
      _a.set(P.x - p.x, 0, P.z - p.z);
      if (_a.lengthSq() < 1e-4) _a.set(0, 0, 1);
      this.player.rig.position.addScaledVector(_a.normalize(), 1.6);
      this.player.vy = Math.max(this.player.vy, 3.5);
      this.player.airborne = true;
      for (const h of Object.values(this.player.hands)) this.player.haptic(1, 300, h);
    }
    for (const h of Object.values(this.player.hands)) this.player.haptic(0.5, 120, h);
  }

  _pose(t) {
    const p = this.mesh.position, B = this.parts[0];
    const th = 0.35 + this.tuck * 0.9 + this.crouch * 0.4; // upper leg lift
    const splay = 0.45 - this.tuck * 0.6 + this.crouch * 0.25;
    const height = LL * V * Math.cos(splay) - LU * V * Math.sin(th); // body over the feet for this leg pose
    const bob = this.state === 'perch' ? Math.sin(t * 3) * 0.04 : 0;
    p.copy(this.feet);
    p.y += (height + bob) * this.mesh.scale.x;
    this.mesh.rotation.y = this.yaw;
    B.identity();
    for (let i = 0; i < 8; i++) {
      const s = i < 4 ? 1 : -1, j = i % 4;
      const gait = this.state === 'perch' ? Math.max(0, Math.sin(t * 6 + j * 1.6 + (s > 0 ? 0 : Math.PI))) * this.walk * 0.35 : 0;
      const a = LEGA[j] * 0.9;
      // upper leg: from the hip, turned out to its side (local +x -> outward), tilted up by th
      const yaw = s > 0 ? -a : Math.PI + a;
      const up = this.parts[1 + i].makeTranslation(s * 5 * V, 0, HIPZ[j] * V)
        .multiply(_m.makeRotationY(yaw)).multiply(_m2.makeRotationZ(th + gait));
      this.parts[9 + i].copy(up).multiply(_m.makeTranslation(LU * V, 0, 0)).multiply(_m2.makeRotationZ(-(th + gait) + splay + gait * 0.5));
    }
    this.mesh.updateMatrixWorld();
    this.eyeWorld.copy(EYE).applyMatrix4(this.mesh.matrixWorld);
    this.eyeNormal.copy(EYEN).transformDirection(this.mesh.matrixWorld);
  }

  _spheres() {
    const out = this._sp || (this._sp = [0, 1, 2].map(() => ({ c: new THREE.Vector3(), r: 0 })));
    const w = this.mesh.matrixWorld, k = this.mesh.scale.x;
    out[0].c.set(0, 0.2, 0).applyMatrix4(w); out[0].r = 1.25 * k;
    out[1].c.set(0, 0.2, -1.9).applyMatrix4(w); out[1].r = 1.35 * k;
    out[2].c.set(0, 0.3, 1.6).applyMatrix4(w); out[2].r = 0.95 * k;
    return out;
  }

  raycast(o, d) {
    if (!this.active || this.state === 'dying') return null;
    let best = null;
    _a.subVectors(this.eyeWorld, o);
    let t = _a.dot(d);
    const rw = T.spider.weakRadius + Math.max(0, t) * T.aimAssist * 0.5;
    if (t > 0 && _a.lengthSq() - t * t < rw * rw && -d.dot(this.eyeNormal) > 0.1) best = { t: t - 0.2, weak: true };
    for (const s of this._spheres()) {
      _a.subVectors(s.c, o);
      t = _a.dot(d);
      if (t < 0 || (best && t >= best.t)) continue;
      if (_a.lengthSq() - t * t < s.r * s.r) best = { t: t - s.r * 0.7, weak: false };
    }
    return best;
  }

  segmentHit(a, b) {
    if (!this.active || this.state === 'dying') return null;
    _b.subVectors(b, a);
    const len = _b.length();
    if (len < 1e-6) return null;
    _b.divideScalar(len);
    const r = this.raycast(a, _b);
    return r && r.t <= len + 0.3 ? (r.weak ? 'weak' : 'body') : null;
  }

  hit() {
    if (this.state === 'dying') return;
    this.hp = Math.max(0, this.hp - 1);
    this.hitFlash = 1;
    playSample('bosshit', { gain: 1, rate: 1.0 + Math.random() * 0.2 });
    const p = this.eyeWorld;
    for (let i = 0; i < 18; i++) {
      _a.set(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(4 + Math.random() * 4);
      this.particles.emit(p.x, p.y, p.z, _a.x, _a.y, _a.z, i % 2 ? RED : WHITE, 0.18, 0.5, 4);
    }
    if (this.hp <= 0) { this.state = 'dying'; this.t = 0; this.blasts = 0; this.ring.visible = false; }
  }

  ping(p) {
    playSample('bossping', { gain: 0.5, rate: 0.8 + Math.random() * 0.3 });
    for (let i = 0; i < 6; i++) this.particles.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4, WHITE, 0.08, 0.3, 4);
  }

  update(dt, t) {
    if (!this.active) return;
    const S = T.spider;
    this.material.uniforms.uTime.value = t;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 5);
    this.material.uniforms.uHit.value = this.hitFlash * 0.6;
    const P = this.player;
    P.camera.getWorldPosition(_head);
    if (this.state === 'dying') { this._pose(t); this._dying(dt); return; }
    // face you (smoothly)
    const want = Math.atan2(_head.x - this.feet.x, _head.z - this.feet.z);
    let dy = want - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const turn = Math.min(Math.abs(dy), dt * (this.state === 'jump' ? 4 : 2.2)) * Math.sign(dy);
    this.yaw += turn;
    this.walk = Math.min(1, Math.abs(dy) * 2);
    this.tuck += ((this.state === 'jump' ? 0.8 : 0) - this.tuck) * Math.min(1, dt * 6);
    if (this.state === 'perch') {
      this.crouch += (0 - this.crouch) * Math.min(1, dt * 4);
      if ((this.t -= dt) <= 0) {
        if (Math.random() < S.pounce) { // pounce at you: crouch while the ring marks your spot
          this.state = 'crouch';
          this.t = S.windup;
          this.to.set(P.rig.position.x, P.rig.position.y, P.rig.position.z);
          playSample('bossstep', { gain: 0.7, rate: 1.5 });
        } else this._jump(this._pickRoof(_b, false), false);
      }
    } else if (this.state === 'crouch') {
      this.crouch += (1 - this.crouch) * Math.min(1, dt * 6);
      // the ring follows you for the first half of the windup, then locks
      if (this.t > S.windup * 0.5) this.to.set(P.rig.position.x, P.rig.position.y, P.rig.position.z);
      this.ring.visible = true;
      this.ring.position.set(this.to.x, this.to.y + 0.06, this.to.z);
      this.ring.scale.setScalar(S.landRadius * (1 + 0.08 * Math.sin(t * 18)));
      if ((this.t -= dt) <= 0) this._jump(_b.copy(this.to), true);
    } else if (this.state === 'jump') {
      this.crouch += (0 - this.crouch) * Math.min(1, dt * 8);
      this.jt += dt;
      const f = Math.min(1, this.jt / (this.jTime * (1 / T.enemySpeed)));
      const apex = Math.max(this.from.y, this.to.y) + (this.from.y > this.to.y + 20 ? 0 : S.jumpHeight);
      this.feet.lerpVectors(this.from, this.to, f);
      // a parabola through from (f=0), apex (mid), to (f=1)
      const y0 = this.from.y, y1 = this.to.y;
      this.feet.y = (1 - f) * (1 - f) * y0 + 2 * f * (1 - f) * (2 * apex - (y0 + y1) / 2) + f * f * y1;
      if (this.attack) { this.ring.visible = true; this.ring.position.set(this.to.x, this.to.y + 0.06, this.to.z); }
      if (f >= 1) this._land();
    }
    this._pose(t);
    // touching it hurts
    this.touchT = Math.max(0, this.touchT - dt);
    if (this.touchT <= 0) for (const s of this._spheres()) {
      if (s.c.distanceTo(_head) < s.r + 0.35) {
        this.touchT = 1;
        this.game.damage(S.touchDamage, { light: true });
        _a.subVectors(_head, s.c).setY(0).normalize();
        P.rig.position.addScaledVector(_a, 0.8);
        break;
      }
    }
  }

  _dying(dt) {
    this.t += dt;
    const p = this.mesh.position, D = T.spider.deathTime;
    const want = Math.floor((this.t / D) * 9);
    while (this.blasts < Math.min(9, want)) {
      this.blasts++;
      _a.set((Math.random() - 0.5) * 3, (Math.random() - 0.3) * 1.5, (Math.random() - 0.5) * 4).add(p);
      this.particles.emit(_a.x, _a.y, _a.z, 0, 0, 0, WHITE, 3.5, 0.25);
      this.particles.emit(_a.x, _a.y, _a.z, 0, 0, 0, RED, 6, 0.4);
      playSample('boom', { gain: 0.7, rate: 0.8 + Math.random() * 0.4 });
      this.hitFlash = 1;
    }
    this.mesh.position.x += (Math.random() - 0.5) * 0.08;
    if (this.t >= D) {
      playSample('bossboom', { gain: 1 });
      this.particles.emit(p.x, p.y + 1, p.z, 0, 0, 0, WHITE, 22, 0.35);
      this.particles.emit(p.x, p.y + 1, p.z, 0, 0, 0, RED, 30, 0.9);
      for (let i = 0; i < 80; i++) {
        _a.set(Math.random() - 0.5, Math.random() - 0.2, Math.random() - 0.5).normalize().multiplyScalar(10 + Math.random() * 16);
        this.particles.emit(p.x, p.y + 1, p.z, _a.x, _a.y, _a.z, i % 3 ? STEEL : RED, 0.5, 1.2, 2);
      }
      const w = this.mesh.matrixWorld;
      for (const v of this.voxels) {
        _a.set(v.x * V, v.y * V, v.z * V).applyMatrix4(_m.multiplyMatrices(w, this.parts[v.part]));
        _b.subVectors(_a, p).setY(_a.y - p.y + 1.5).normalize().multiplyScalar(5 + Math.random() * 12);
        _col.setRGB(v.c[0], v.c[1], v.c[2]);
        this.shards.emit(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _col, 0, 1.0 + Math.random() * 0.8, 0.24);
      }
      for (const h of Object.values(this.player.hands)) this.player.haptic(1, 500, h);
      this.clear();
      this.onDefeated?.();
    }
  }
}
