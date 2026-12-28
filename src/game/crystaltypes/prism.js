import * as THREE from 'three';
import { rand, crystalMaterial, randDir } from './common.js';
import { T } from '../tuning.js';
import { PAL, gradient } from '../palette.js';

// Prism: a clear, faceted glass spindle (a long six-sided double point) with a palette-coloured
// dispersion shimmer inside and bright edges. Tumbles slowly end over end; now and then a glint
// of light runs along it. Explodes into six straight light rays fired along its own three axes
// (both ways, so the burst is fully 3D); every crystal a ray passes through breaks as the ray
// reaches it. Longer, thicker rays at higher tiers.
function spindle() {
  const pts = [new THREE.Vector2(0, -1.25), new THREE.Vector2(0.42, -0.35), new THREE.Vector2(0.42, 0.35), new THREE.Vector2(0, 1.25)];
  const g = new THREE.LatheGeometry(pts, 6).toNonIndexed();
  g.computeVertexNormals(); // flat facets (non-indexed)
  return g;
}

const frag = /* glsl */ `
uniform float uTime;
uniform float uMono;
uniform vec3 uPalA, uPalB, uPalC;
varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vI;
void main() {
  vec3 n = normalize(vN);
  float f = 1.0 - abs(dot(n, vV));
  // dispersion: bands of the palette's three colours running through the glass with the view angle
  float b = fract(dot(n, vV) * 2.2 + vP.y * 0.6 + uTime * 0.25 + vI.x);
  vec3 disp = b < 0.333 ? mix(uPalA, uPalB, b * 3.0) : b < 0.666 ? mix(uPalB, uPalC, b * 3.0 - 1.0) : mix(uPalC, uPalA, b * 3.0 - 2.0);
  float glint = pow(max(0.0, sin(vP.y * 2.5 - uTime * 3.0 + vI.x * 7.0)), 24.0); // light running along it
  vec3 c = disp * (0.7 + 0.6 * f) + vec3(1.0) * (pow(f, 2.0) * 0.9 + glint * 0.9);
  c = mix(c, vec3(smoothstep(0.45, 0.8, f) * 1.3), uMono);
  gl_FragColor = vec4(c * vI.y, 0.85 + 0.15 * f);
}`;

const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _c = new THREE.Color();
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const WHITE = new THREE.Color(1, 1, 1);

export const prism = {
  name: 'prism',
  weight: 0.8,
  radius: [0.5, 0.75],
  color: new THREE.Color(0.85, 0.95, 1),
  geometry: spindle(),
  material: crystalMaterial(frag),

  init(c) {
    gradient(PAL.cur.bullet, Math.random(), c.color).lerp(WHITE, 0.4);
    c.spin = new THREE.Vector3(rand(-0.6, 0.6), rand(-0.6, 0.6), rand(-0.6, 0.6));
  },

  move(c, dt) {
    c.vel.lerp(_d.copy(c.heading).multiplyScalar(c.speed * (c.target ? 3 : 0.7)), Math.min(1, dt));
    c.rot.addScaledVector(c.spin, dt); // slow tumble
  },

  instance(c, t, m, col, q, s) {
    s.set(c.radius * 0.8, c.radius, c.radius * 0.8);
    m.compose(c.pos, q, s);
    col.setRGB(c.phase, c.pending > 0 ? 1.8 : 1, 0);
  },

  explode(fx, c, power) {
    const P = Math.max(0.6, power);
    const L = Math.min(45, T.prism.length * Math.sqrt(P));
    const width = Math.min(0.5, T.prism.width * Math.pow(P, 0.5));
    _q.setFromEuler(_e.set(c.rot.x, c.rot.y, c.rot.z));
    gradient(PAL.cur.bullet, Math.min(1, P / 6), _c);
    for (const ax of AXES) for (const sgn of [-1, 1]) {
      _d.copy(ax).applyQuaternion(_q).multiplyScalar(sgn);
      fx.rays.beam(c.pos, _d, L, width, _c);
      fx.rays.beam(c.pos, _d, L, width * 0.3, WHITE);
      // everything the ray passes through breaks as the ray gets there
      for (const o of fx.crystals.list) {
        if (o === c || o.pending > 0) continue;
        _a.subVectors(o.pos, c.pos);
        const along = _a.dot(_d);
        if (along < 0 || along > L) continue;
        if (_a.lengthSq() - along * along < (o.radius + width + T.prism.reach) ** 2) fx.schedule(o, 0.02 + along / 160, power * T.chainKeep);
      }
    }
    for (let k = 0; k < 24; k++) {
      randDir(_a);
      const sp = rand(3, 9) * Math.sqrt(P);
      fx.particles.emit(c.pos.x, c.pos.y, c.pos.z, _a.x * sp, _a.y * sp, _a.z * sp, k % 2 ? _c : WHITE, 0.07, rand(0.2, 0.5), 2);
    }
  },
};
