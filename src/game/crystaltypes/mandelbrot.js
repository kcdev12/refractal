import * as THREE from 'three';
import { rand, crystalMaterial, randDir } from './common.js';
import { T } from '../tuning.js';
import { PAL } from '../palette.js';

// Rounder, spiral-faceted like a nautilus shell; deep purple and teal. Drifts
// slowly while spinning. Explodes into a real 3D Mandelbulb (baked point cloud,
// more detailed every few combo) that pulls nearby crystals inward.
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
  const c = new THREE.Color(); // r = mix between the palette's two shell colours
  for (let i = 0; i < N; i++) {
    const A = rings[i].ring, B = rings[i + 1].ring;
    c.setRGB(0.5 + 0.5 * Math.sin(i * 0.9), 0, 0); // alternating facet bands along the spiral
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
uniform float uMono;
uniform vec3 uShellA, uShellB;
varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vI; varying vec3 vVC;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), vV));
  vec3 base = mix(uShellA * 0.8, uShellB * 0.85, vVC.r);
  vec3 c = base * (0.6 + 0.8 * f) + uShellB * pow(f, 3.0) * 0.9;
  c += uShellB * 0.12 * sin(length(vP) * 14.0 - uTime * 2.0); // slow sheen in the shell's own colour
  c = mix(c, vec3(smoothstep(0.5, 0.8, f) * 1.3), uMono); // level 4: black with white outline
  gl_FragColor = vec4(c * vI.y, 0.92);
}`;

const _d = new THREE.Vector3();

export const mandelbrot = {
  name: 'mandelbrot',
  weight: 1,
  radius: [0.75, 1.05],
  color: new THREE.Color(0.4, 0.3, 0.9),
  geometry: shellGeometry(),
  material: crystalMaterial(frag, { vertexColors: true }),

  init(c) {
    c.color.copy(PAL.cur.shell[0]).lerp(PAL.cur.shell[1], 0.4);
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

  // A real Mandelbulb blooms out in every direction (a bigger, more detailed version every
  // few combo); crystals in reach get pulled in, then break.
  explode(fx, c, power, impactDir, combo = 0) {
    // Chained hops shrink, but never below 60% of the base size, so a chain keeps reaching.
    const R = Math.min(20, T.bulb.size * Math.pow(Math.max(0.6, power), 0.6));
    fx.bulbs.add(c.pos, R, fx.bulbs.versionFor(combo), PAL.cur.shell[0], PAL.cur.shell[1], fx.pixelScale());
    // Everything the bloom touches is pulled in and shatters as the bloom front reaches it.
    for (const o of fx.crystals.list) {
      if (o === c || o.pending > 0) continue;
      if (o.pos.distanceTo(c.pos) - o.radius < R) {
        o.pullTo = o.pullTo || new THREE.Vector3();
        o.pullTo.copy(c.pos);
        o.pullStrength = 6 + power * 2;
      }
    }
    fx.blast(c, R, power, R / 0.7);
    // Inward-spiralling motes sell the pull.
    for (let k = 0; k < 40; k++) {
      randDir(_d);
      const r = R * rand(0.6, 1);
      fx.particles.emit(c.pos.x + _d.x * r, c.pos.y + _d.y * r, c.pos.z + _d.z * r,
        -_d.x * r * 0.9, -_d.y * r * 0.9, -_d.z * r * 0.9, PAL.cur.shell[k % 2], 0.12 + power * 0.02, 1.0, 0);
    }
  },
};
