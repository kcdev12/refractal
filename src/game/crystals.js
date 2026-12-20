import * as THREE from 'three';
import { T } from './tuning.js';

const STRANDS = 3;
const SEGS = 6;

const vert = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying vec3 vCol;
void main() {
  vCol = instanceColor;
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vV = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const frag = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying vec3 vCol;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), vV));
  vec3 c = vCol * (0.35 + 1.5 * f * f) + vec3(pow(f, 5.0) * 0.6);
  gl_FragColor = vec4(c, 0.6 + 0.4 * f);
}`;

const rand = (a, b) => a + Math.random() * (b - a);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _u = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const WHITE = new THREE.Color(1, 1, 1);

export class Crystals {
  constructor(scene, particles) {
    this.particles = particles;
    this.list = []; // alive crystals
    const max = T.maxCrystals;

    const geo = new THREE.OctahedronGeometry(1, 0);
    this.body = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag,
      depthWrite: false, transparent: true,
    }), max);
    this.body.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.body.frustumCulled = false;
    this.body.count = 0;

    // Bright inner core, opaque, gives the glow something solid to sit on.
    this.core = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial(), max);
    this.core.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.core.frustumCulled = false;
    this.core.count = 0;
    this.body.renderOrder = 2;

    // Flagellum strands: one LineSegments buffer for every crystal.
    const nv = max * STRANDS * SEGS * 2;
    this.strandPos = new Float32Array(nv * 3);
    this.strandCol = new Float32Array(nv * 3);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.strandPos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('color', new THREE.BufferAttribute(this.strandCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.strands = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({
      vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    this.strands.frustumCulled = false;

    scene.add(this.body, this.core, this.strands);
  }

  get count() { return this.list.length; }

  spawn(fromFar = true) {
    if (this.list.length >= T.maxCrystals) return null;
    const b = T.box;
    const target = new THREE.Vector3(rand(b.minX, b.maxX), rand(b.minY, b.maxY), rand(b.minZ, b.maxZ));
    const pos = target.clone();
    if (fromFar) pos.set(target.x * 1.6, target.y + rand(5, 15), rand(-70, -50)); // drift in from the horizon
    const hue = Math.random();
    const c = {
      pos,
      vel: new THREE.Vector3(),
      heading: new THREE.Vector3(rand(-1, 1), rand(-0.3, 0.3), rand(-1, 1)).normalize(),
      target: fromFar ? target : null,
      radius: rand(T.crystalRadius[0], T.crystalRadius[1]),
      speed: rand(T.crystalSpeed[0], T.crystalSpeed[1]),
      color: new THREE.Color().setHSL(hue, 1.0, 0.5),
      spin: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)),
      rot: new THREE.Vector3(rand(0, 6), rand(0, 6), rand(0, 6)),
      phase: rand(0, 100),
      puff: rand(0.2, 1.2),
      pending: -1, // > 0 while scheduled to shatter (blast / supernova delay)
      pendingEnergy: 0,
    };
    this.list.push(c);
    return c;
  }

  // Nearest crystal hit by a ray, with distance-scaled aim assist. Returns {c, t} or null.
  raycast(o, d) {
    let best = null, bestT = Infinity;
    for (const c of this.list) {
      _a.subVectors(c.pos, o);
      const t = _a.dot(d);
      if (t < 0 || t > bestT) continue;
      const r = c.radius * 1.2 + t * T.aimAssist;
      const d2 = _a.lengthSq() - t * t;
      if (d2 < r * r) { best = c; bestT = t; }
    }
    return best ? { c: best, t: bestT } : null;
  }

  remove(c) {
    const i = this.list.indexOf(c);
    if (i >= 0) {
      this.list[i] = this.list[this.list.length - 1];
      this.list.pop();
    }
  }

  update(dt, t) {
    const b = T.box;
    for (const c of this.list) {
      // Steering: wander heading, stay in the box, and fly to the target when entering.
      if (c.target) {
        _a.subVectors(c.target, c.pos);
        if (_a.lengthSq() < 4) c.target = null;
        else c.heading.lerp(_a.normalize(), Math.min(1, dt * 2));
      } else {
        c.heading.x += (Math.random() - 0.5) * dt * 1.5;
        c.heading.y += (Math.random() - 0.5) * dt * 0.8;
        c.heading.z += (Math.random() - 0.5) * dt * 1.5;
        if (c.pos.x < b.minX) c.heading.x += dt * 2;
        if (c.pos.x > b.maxX) c.heading.x -= dt * 2;
        if (c.pos.y < b.minY) c.heading.y += dt * 2;
        if (c.pos.y > b.maxY) c.heading.y -= dt * 2;
        if (c.pos.z < b.minZ) c.heading.z += dt * 2;
        if (c.pos.z > b.maxZ) c.heading.z -= dt * 2;
      }
      c.heading.normalize();

      // Propulsion: sputter out little crystal bits that kick it forward.
      c.puff -= dt;
      if (c.puff <= 0) {
        c.puff = rand(0.35, 1.1);
        const kick = c.speed * (c.target ? 3.5 : 1.6);
        c.vel.addScaledVector(c.heading, kick);
        for (let k = 0; k < 5; k++) {
          this.particles.emit(c.pos.x - c.heading.x * c.radius, c.pos.y - c.heading.y * c.radius, c.pos.z - c.heading.z * c.radius,
            -c.heading.x * 2.5 + rand(-0.6, 0.6), -c.heading.y * 2.5 + rand(-0.6, 0.6), -c.heading.z * 2.5 + rand(-0.6, 0.6),
            c.color, 0.09, rand(0.4, 0.8), 2.5);
        }
      }
      c.vel.multiplyScalar(Math.max(0, 1 - dt * 1.2)); // glide and slow down between puffs
      c.pos.addScaledVector(c.vel, dt);
      c.rot.addScaledVector(c.spin, dt * (0.6 + c.vel.length() * 0.4));
    }
    this._writeInstances(t);
  }

  _writeInstances(t) {
    const n = this.list.length;
    for (let i = 0; i < n; i++) {
      const c = this.list[i];
      const flick = c.pending > 0 ? 2.2 : 1; // flare up just before a delayed shatter
      _q.setFromEuler(_e.set(c.rot.x, c.rot.y, c.rot.z));
      _s.set(c.radius, c.radius * 1.7, c.radius);
      _m.compose(c.pos, _q, _s);
      this.body.setMatrixAt(i, _m);
      _c.copy(c.color).multiplyScalar(flick);
      this.body.setColorAt(i, _c);
      _s.multiplyScalar(0.38);
      _m.compose(c.pos, _q, _s);
      this.core.setMatrixAt(i, _m);
      _c.copy(c.color).lerp(WHITE, 0.6);
      this.core.setColorAt(i, _c);
      this._writeStrands(i, c, t);
    }
    this.body.count = this.core.count = n;
    this.body.instanceMatrix.needsUpdate = this.core.instanceMatrix.needsUpdate = true;
    this.body.instanceColor.needsUpdate = this.core.instanceColor.needsUpdate = true;
    const g = this.strands.geometry;
    g.setDrawRange(0, n * STRANDS * SEGS * 2);
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }

  // Strands trail behind the direction of travel and undulate like flagella.
  _writeStrands(i, c, t) {
    const back = _a.copy(c.vel).lengthSq() > 0.01 ? _a.normalize().negate() : _a.copy(c.heading).negate();
    const side = _b.crossVectors(back, UP);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize();
    const up2 = _u.crossVectors(side, back);
    const seg = c.radius * 0.55;
    let v = i * STRANDS * SEGS * 2;
    for (let s = 0; s < STRANDS; s++) {
      const ang = (s / STRANDS) * Math.PI * 2 + c.phase;
      const ox = Math.cos(ang) * c.radius * 0.35, oy = Math.sin(ang) * c.radius * 0.35;
      let px = c.pos.x + back.x * c.radius * 0.8 + side.x * ox + up2.x * oy;
      let py = c.pos.y + back.y * c.radius * 0.8 + side.y * ox + up2.y * oy;
      let pz = c.pos.z + back.z * c.radius * 0.8 + side.z * ox + up2.z * oy;
      for (let k = 0; k < SEGS; k++) {
        const w = Math.sin(t * 7 + c.phase + s * 2 - k * 0.9) * 0.35 * (k + 1) / SEGS;
        const w2 = Math.cos(t * 5 + c.phase + s - k * 0.7) * 0.25 * (k + 1) / SEGS;
        const nx = px + (back.x + side.x * w + up2.x * w2) * seg;
        const ny = py + (back.y + side.y * w + up2.y * w2) * seg;
        const nz = pz + (back.z + side.z * w + up2.z * w2) * seg;
        const f0 = 1 - k / SEGS, f1 = 1 - (k + 1) / SEGS;
        this._vert(v++, px, py, pz, c.color, f0 * 0.9);
        this._vert(v++, nx, ny, nz, c.color, f1 * 0.9);
        px = nx; py = ny; pz = nz;
      }
    }
  }

  _vert(v, x, y, z, col, f) {
    const v3 = v * 3;
    this.strandPos[v3] = x; this.strandPos[v3 + 1] = y; this.strandPos[v3 + 2] = z;
    this.strandCol[v3] = col.r * f; this.strandCol[v3 + 1] = col.g * f; this.strandCol[v3 + 2] = col.b * f;
  }
}
