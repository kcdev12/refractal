import * as THREE from 'three';
import { rand, crystalMaterial, randDir, basis } from './common.js';
import { T } from '../tuning.js';

// Rounder, spiral-faceted like a nautilus shell; deep purple and teal. Drifts
// slowly while spinning. Explodes slowly: 3-4 Mandelbrot leaves unfurl outward
// and pull nearby crystals inward.
function shellGeometry() {
  const N = 30, M = 6, turns = 2.2 * Math.PI * 2;
  const a = 0.08, b = 0.17;
  const rings = [];
  const P = new THREE.Vector3(), Tn = new THREE.Vector3(), Nn = new THREE.Vector3(), Bn = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= N; i++) {
    const th = (i / N) * turns;
    const r = a * Math.exp(b * th);
    P.set(Math.cos(th) * r, Math.sin(th) * r, 0);
    Tn.set(-Math.sin(th), Math.cos(th), 0);
    Nn.crossVectors(Tn, Bn);
    const tube = r * 0.62;
    const ring = [];
    for (let j = 0; j < M; j++) {
      const ph = (j / M) * Math.PI * 2;
      ring.push(new THREE.Vector3().copy(P).addScaledVector(Nn, Math.cos(ph) * tube).addScaledVector(Bn, Math.sin(ph) * tube * 0.8));
    }
    rings.push({ ring, f: i / N });
  }
  const pos = [], col = [];
  const purple = new THREE.Color(0.35, 0.05, 0.6), teal = new THREE.Color(0.05, 0.85, 0.75), c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const A = rings[i].ring, B = rings[i + 1].ring;
    c.copy(purple).lerp(teal, 0.5 + 0.5 * Math.sin(i * 0.9)); // alternating facet bands along the spiral
    for (let j = 0; j < M; j++) {
      const j2 = (j + 1) % M;
      for (const v of [A[j], B[j], B[j2], A[j], B[j2], A[j2]]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const s = 1 / g.boundingSphere.radius;
  g.translate(-g.boundingSphere.center.x, -g.boundingSphere.center.y, -g.boundingSphere.center.z);
  g.scale(s, s, s);
  return g;
}

const frag = /* glsl */ `
uniform float uTime;
varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vI; varying vec3 vVC;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), vV));
  vec3 rim = vec3(0.3, 1.0, 0.9);
  vec3 c = vVC * (0.6 + 0.8 * f) + rim * pow(f, 3.0) * 0.8;
  c += 0.15 * sin(vec3(0.0, 2.0, 4.0) + length(vP) * 14.0 - uTime * 2.0); // slow iridescent sheen
  gl_FragColor = vec4(c * vI.y, 0.92);
}`;

const PURPLE = new THREE.Color(0.55, 0.15, 1.0);
const TEAL = new THREE.Color(0.1, 1.0, 0.85);
const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _view = new THREE.Vector3();

export const mandelbrot = {
  name: 'mandelbrot',
  weight: 1,
  radius: [0.75, 1.05],
  color: new THREE.Color(0.4, 0.3, 0.9),
  geometry: shellGeometry(),
  material: crystalMaterial(frag, { vertexColors: true }),

  init(c) {
    c.color.copy(this.color);
    c.speed *= 0.45; // slow drifter
    c.spinRate = rand(1.2, 2.2) * (Math.random() < 0.5 ? -1 : 1);
    // Spiral axis is local Z; keep it roughly facing the player (who looks toward -Z) so the nautilus reads.
    c.rot.set(rand(-0.4, 0.4), rand(-0.4, 0.4), rand(0, 6.28));
  },

  move(c, dt) {
    c.puff -= dt;
    if (c.puff <= 0) {
      c.puff = rand(0.8, 1.6);
      c.vel.addScaledVector(c.heading, c.speed * (c.target ? 4 : 1.2));
    }
    c.vel.multiplyScalar(Math.max(0, 1 - dt * 0.6));
    c.rot.z += dt * c.spinRate;
  },

  instance(c, t, m, col, q, s) {
    s.setScalar(c.radius);
    m.compose(c.pos, q, s);
    col.setRGB(c.phase, c.pending > 0 ? 1.8 : 1, 0);
  },

  // Leaves unfurl in a rosette facing the player; crystals in range get pulled in, then break.
  explode(fx, c, power) {
    const n = power >= 2.4 ? 4 : 3;
    fx.player.camera.getWorldPosition(_view);
    _view.sub(c.pos);
    // Bigger with power, but never wider than ~1 rad of view: keeps it readable and caps fill cost on Quest.
    const size = Math.min(32, T.leaf.size * power, _view.length() * 1.1);
    _view.normalize();
    basis(_view, _a, _b);
    const off = Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const ang = off + (i / n) * Math.PI * 2;
      _d.copy(_a).multiplyScalar(Math.cos(ang)).addScaledVector(_b, Math.sin(ang));
      fx.leaves.add(c.pos, _d, _view, size, 1.0 + 0.1 * power);
    }
    const R = size * 1.1;
    for (const o of fx.crystals.list) {
      if (o === c || o.pending > 0) continue;
      const d = o.pos.distanceTo(c.pos);
      if (d < R) {
        o.pullTo = o.pullTo || new THREE.Vector3();
        o.pullTo.copy(c.pos);
        o.pullStrength = 6 + power * 2;
        fx.schedule(o, 0.45 + (d / R) * 0.7, power * T.chainKeep);
      }
    }
    // Inward-spiralling motes sell the pull.
    for (let k = 0; k < 40; k++) {
      randDir(_d);
      const r = R * rand(0.6, 1);
      fx.particles.emit(c.pos.x + _d.x * r, c.pos.y + _d.y * r, c.pos.z + _d.z * r,
        -_d.x * r * 0.9, -_d.y * r * 0.9, -_d.z * r * 0.9, k % 2 ? PURPLE : TEAL, 0.12 + power * 0.02, 1.0, 0);
    }
  },
};
