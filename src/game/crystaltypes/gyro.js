import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rand, crystalMaterial, randDir } from './common.js';
import { T } from '../tuning.js';
import { PAL, gradient } from '../palette.js';

// Gyro: three nested crystal rings at right angles around a small white-hot core, in the palette's
// two shell colours, spinning fast on several axes like a gyroscope. It flies in loops. Explodes
// into three flat rings of light that expand out along its three ring planes (so the burst slices
// the sky in 3D); every crystal a ring sweeps through breaks as the ring reaches it. Bigger rings
// at higher tiers.
function rings() {
  const a = new THREE.TorusGeometry(0.85, 0.07, 6, 36);
  const b = new THREE.TorusGeometry(0.68, 0.07, 6, 30).rotateX(Math.PI / 2);
  const c = new THREE.TorusGeometry(0.52, 0.07, 6, 26).rotateY(Math.PI / 2);
  const core = new THREE.IcosahedronGeometry(0.22, 1);
  const parts = [a, b, c, core];
  for (const g of parts) g.deleteAttribute('uv');
  const g = mergeGeometries(parts.map((x) => (x.index ? x.toNonIndexed() : x)));
  g.computeVertexNormals();
  return g;
}

const frag = /* glsl */ `
uniform float uTime;
uniform float uMono;
uniform vec3 uShellA, uShellB;
varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vI;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), vV));
  float r = length(vP);
  float core = 1.0 - smoothstep(0.24, 0.3, r);
  float band = 0.5 + 0.5 * sin(atan(vP.y, vP.x) * 6.0 + atan(vP.z, vP.x) * 4.0 - uTime * 6.0 + vI.x);
  vec3 c = mix(uShellA, uShellB, band) * (0.6 + 0.6 * f) + vec3(pow(f, 3.0) * 0.6);
  c = mix(c, vec3(1.3, 1.25, 1.15), core);
  c = mix(c, vec3(smoothstep(0.45, 0.8, f) * 1.3 + core), uMono);
  gl_FragColor = vec4(c * vI.y, 0.95);
}`;

const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _c = new THREE.Color();
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const AXES = [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)]; // ring normals (local)
const WHITE = new THREE.Color(1, 1, 1);
const GREY = new THREE.Color(0.6, 0.6, 0.6);

export const gyro = {
  name: 'gyro',
  weight: 0.8,
  radius: [0.55, 0.8],
  color: new THREE.Color(0.7, 0.8, 1),
  geometry: rings(),
  material: crystalMaterial(frag),

  init(c) {
    c.color.copy(PAL.cur.shell[Math.random() < 0.5 ? 0 : 1]);
    c.loop = randDir(new THREE.Vector3());
    c.loopRate = rand(0.8, 1.5) * (Math.random() < 0.5 ? -1 : 1);
  },

  move(c, dt) {
    if (!c.target) c.heading.applyAxisAngle(c.loop, c.loopRate * dt); // flies in loops
    c.vel.lerp(_d.copy(c.heading).multiplyScalar(c.speed * (c.target ? 3 : 1.4)), Math.min(1, dt * 2));
    c.rot.x += dt * 3.1;
    c.rot.y += dt * 4.3;
    c.rot.z += dt * 1.7;
  },

  instance(c, t, m, col, q, s) {
    s.setScalar(c.radius);
    m.compose(c.pos, q, s);
    col.setRGB(c.phase, c.pending > 0 ? 1.8 : 1, 0);
  },

  explode(fx, c, power) {
    const P = Math.max(0.6, power);
    const R = Math.min(35, T.gyro.radius * Math.sqrt(P));
    const time = T.gyro.time;
    const thick = T.gyro.thick * Math.sqrt(P);
    _q.setFromEuler(_e.set(c.rot.x, c.rot.y, c.rot.z));
    gradient(PAL.cur.bullet, Math.min(1, P / 6), _c).lerp(c.color, 0.4);
    for (const ax of AXES) {
      _d.copy(ax).applyQuaternion(_q);
      fx.rays.ring(c.pos, _d, R, time, _c);
      fx.rays.ring(c.pos, _d, R * 0.97, time, GREY);
      for (const o of fx.crystals.list) {
        if (o === c || o.pending > 0) continue;
        _a.subVectors(o.pos, c.pos);
        const h = _a.dot(_d);
        if (Math.abs(h) > o.radius + thick) continue;
        const r = Math.sqrt(Math.max(0, _a.lengthSq() - h * h));
        if (r - o.radius > R) continue;
        // the ring's radius eases out (1 - (1-k)^2): when does it get to r?
        const k = 1 - Math.sqrt(Math.max(0, 1 - Math.min(1, r / R)));
        fx.schedule(o, 0.02 + k * time, power * T.chainKeep);
      }
    }
    for (let k = 0; k < 24; k++) {
      randDir(_a);
      const sp = rand(3, 8) * Math.sqrt(P);
      fx.particles.emit(c.pos.x, c.pos.y, c.pos.z, _a.x * sp, _a.y * sp, _a.z * sp, k % 2 ? _c : WHITE, 0.07, rand(0.2, 0.5), 2);
    }
  },
};
