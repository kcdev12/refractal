import * as THREE from 'three';
import { rand, crystalMaterial, randDir } from './common.js';
import { T } from '../tuning.js';

// Spiky jagged star, electric blue-white. Moves in quick jerky darts that
// throw sparks. Explodes into 3-4 jagged bolts that leap to nearby crystals.
function starGeometry() {
  const ico = new THREE.IcosahedronGeometry(0.55, 0);
  const p = ico.attributes.position;
  const out = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), apex = new THREE.Vector3();
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    apex.copy(a).add(b).add(c).normalize().multiplyScalar(1.15 + rnd() * 0.7); // uneven spikes = jagged
    apex.x += (rnd() - 0.5) * 0.25; apex.z += (rnd() - 0.5) * 0.25;
    for (const [u, v] of [[a, b], [b, c], [c, a]]) out.push(u.x, u.y, u.z, v.x, v.y, v.z, apex.x, apex.y, apex.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  g.computeVertexNormals();
  return g;
}

const frag = /* glsl */ `
uniform float uTime;
uniform float uMono;
varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vI;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), vV));
  float flick = 0.75 + 0.25 * sin(uTime * 47.0 + vI.x * 13.0) * sin(uTime * 23.0 + vP.y * 9.0);
  float tip = smoothstep(0.9, 1.6, length(vP));
  vec3 c = mix(vec3(0.25, 0.5, 1.0), vec3(0.85, 0.95, 1.0), f * f + tip) * flick * vI.y;
  c += vec3(pow(f, 4.0));
  c = mix(c, vec3(smoothstep(0.5, 0.8, f) * 1.3), uMono); // level 4: black with white outline
  gl_FragColor = vec4(c, 0.9);
}`;

const SPARK = new THREE.Color(0.75, 0.9, 1.0);
const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _end = new THREE.Vector3();
const _seg = new THREE.Vector3();

export const lightning = {
  name: 'lightning',
  weight: 1,
  radius: [0.55, 0.85],
  color: new THREE.Color(0.6, 0.85, 1.0),
  geometry: starGeometry(),
  material: crystalMaterial(frag),

  init(c) {
    c.color.copy(this.color);
    c.dart = rand(0.1, 0.5);
  },

  move(c, dt, t, particles) {
    c.dart -= dt;
    if (c.dart <= 0) {
      // Quick jerky dart in a sharply new direction.
      c.dart = rand(0.25, 0.75);
      randDir(_d).addScaledVector(c.heading, 1.2).normalize();
      c.heading.copy(_d);
      c.vel.addScaledVector(_d, rand(4, 7) * (c.target ? 1.5 : 1));
      for (let k = 0; k < 8; k++) {
        randDir(_a);
        particles.emit(c.pos.x, c.pos.y, c.pos.z, _a.x * 5 - _d.x * 2, _a.y * 5 - _d.y * 2, _a.z * 5 - _d.z * 2, SPARK, 0.05, rand(0.15, 0.35), 2, 6);
      }
    }
    c.vel.multiplyScalar(Math.max(0, 1 - dt * 4)); // stops hard between darts
    c.rot.y += dt * 2;
  },

  instance(c, t, m, col, q, s) {
    s.setScalar(c.radius);
    m.compose(c.pos, q, s);
    col.setRGB(c.phase, c.pending > 0 ? 2 : 1, 0);
  },

  // Bolts: 3-4 jagged leaps; each snaps to a crystal roughly in its path, and
  // anything the bolt passes close to is chained. Longer/thicker with power.
  explode(fx, c, power) {
    // Lightning keeps its pre-round-3 size and reach: undo the global explosion scale, apply its own.
    const P = power * T.lightningScale / (T.explosionScale || 1);
    const n = P >= 2.4 ? 4 : 3;
    const L = Math.min(45, T.bolt.length * P);
    const width = Math.min(0.4, T.bolt.width * Math.pow(P, 0.7));
    const reach = T.bolt.reach + 0.15 * P;
    const dirs = [];
    for (let i = 0; i < n; i++) {
      // Spread the bolts around the whole sphere (no two closer than ~70 deg) so the burst is 3D.
      for (let tries = 0; tries < 12; tries++) {
        randDir(_d);
        if (dirs.every((o) => o.dot(_d) < 0.35)) break;
      }
      dirs.push(_d.clone());
      // Snap to the nearest crystal within a 35 degree cone.
      let best = null, bestD = L;
      for (const o of fx.crystals.list) {
        if (o === c || o.pending > 0) continue;
        _a.subVectors(o.pos, c.pos);
        const d = _a.length();
        if (d < bestD && _a.dot(_d) > d * 0.82) { best = o; bestD = d; }
      }
      if (best) _end.copy(best.pos); else _end.copy(c.pos).addScaledVector(_d, L);
      const pts = fx.bolts.add(c.pos, _end, width, 0.32 + 0.04 * P);
      // Side branches.
      for (let k = 0; k < 2; k++) {
        const j = 2 + ((Math.random() * (pts.length - 4)) | 0);
        randDir(_a);
        _b.copy(pts[j]).addScaledVector(_a, L * rand(0.15, 0.3));
        fx.bolts.add(pts[j], _b, width * 0.5, 0.25);
      }
      // Chain anything near the bolt path.
      for (const o of fx.crystals.list) {
        if (o === c || o.pending > 0) continue;
        let along = 0;
        for (let k = 1; k < pts.length; k++) {
          _seg.subVectors(pts[k], pts[k - 1]);
          const len = _seg.length();
          _a.subVectors(o.pos, pts[k - 1]);
          const tt = Math.max(0, Math.min(len, _a.dot(_seg) / len));
          _b.copy(pts[k - 1]).addScaledVector(_seg, tt / len);
          if (_b.distanceTo(o.pos) < o.radius + reach) {
            fx.schedule(o, 0.03 + (along + tt) / 300, power * T.chainKeep);
            break;
          }
          along += len;
        }
      }
    }
    for (let k = 0; k < 30; k++) {
      randDir(_a);
      const sp = rand(4, 12) * Math.sqrt(P);
      fx.particles.emit(c.pos.x, c.pos.y, c.pos.z, _a.x * sp, _a.y * sp, _a.z * sp, SPARK, 0.06, rand(0.2, 0.5), 2, 5);
    }
  },
};
