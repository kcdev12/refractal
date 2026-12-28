import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rand, crystalMaterial, randDir } from './common.js';
import { T } from '../tuning.js';
import { paintColor, paintLoopGLSL } from '../palette.js';

// Spore: a spiky crystal urchin (a round core bristling with twelve glassy spines) in the palette's
// paint colours, the spine tips glowing. It moves by sputtering: every so often it spits a little
// seed out behind it and lurches forward. Explodes into a burst of seeker seeds: each one flies
// straight at one of the nearest crystals and breaks it when it arrives (more seeds, reaching
// farther, at higher tiers); leftover seeds scatter.
function urchin() {
  const parts = [new THREE.IcosahedronGeometry(0.55, 1)];
  const ico = new THREE.IcosahedronGeometry(1, 0);
  const p = ico.attributes.position, seen = new Set(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const key = v.toArray().map((x) => x.toFixed(2)).join();
    if (seen.has(key)) continue;
    seen.add(key);
    const spine = new THREE.ConeGeometry(0.13, 0.6, 5).translate(0, 0.75, 0);
    spine.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, v));
    parts.push(spine);
  }
  for (const g of parts) { g.deleteAttribute('uv'); }
  const g = mergeGeometries(parts.map((x) => (x.index ? x.toNonIndexed() : x)));
  g.computeVertexNormals();
  return g;
}

const frag = /* glsl */ `
uniform float uTime;
uniform float uMono;
uniform vec3 uPalA, uPalB, uPalC;
varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vI;
${paintLoopGLSL}
void main() {
  float f = 1.0 - abs(dot(normalize(vN), vV));
  float r = length(vP);
  float tip = smoothstep(0.75, 1.3, r);
  vec3 c = paintLoop(vI.z + 0.12 * sin(r * 6.0 - uTime * 2.0)) * (0.55 + 0.4 * f);
  c += paintLoop(vI.z + 0.33) * tip * (1.2 + 0.6 * sin(uTime * 5.0 + vI.x)); // glowing tips
  c = mix(c, vec3(smoothstep(0.5, 0.8, f) * 1.3 + tip * 0.6), uMono);
  gl_FragColor = vec4(c * vI.y, 0.95);
}`;

const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _c = new THREE.Color();

export const spore = {
  name: 'spore',
  weight: 0.8,
  radius: [0.45, 0.65],
  color: new THREE.Color(0.9, 0.6, 1),
  geometry: urchin(),
  material: crystalMaterial(frag),

  init(c) {
    c.hue = Math.random();
    paintColor(c.hue, c.color);
    c.sputter = rand(0.2, 0.8);
  },

  move(c, dt, t, particles) {
    c.vel.multiplyScalar(Math.max(0, 1 - dt * 1.5));
    c.sputter -= dt;
    if (c.sputter <= 0) {
      // spit a seed out the back and lurch forward
      c.sputter = rand(0.35, 0.9);
      c.vel.addScaledVector(c.heading, rand(1.5, 2.8) * (c.target ? 2 : 1));
      particles.emit(c.pos.x - c.heading.x * c.radius, c.pos.y - c.heading.y * c.radius, c.pos.z - c.heading.z * c.radius,
        -c.heading.x * 3, -c.heading.y * 3, -c.heading.z * 3, paintColor(c.hue + 0.33, _c), 0.09, 0.6, 1.5);
    }
    c.rot.y += dt * 0.7;
    c.rot.x += dt * 0.3;
  },

  instance(c, t, m, col, q, s) {
    const puff = 1 + 0.1 * Math.max(0, 1 - c.sputter * 6); // swells as it spits
    s.setScalar(c.radius * puff);
    m.compose(c.pos, q, s);
    col.setRGB(c.phase, c.pending > 0 ? 1.7 : 1, c.hue);
  },

  explode(fx, c, power) {
    const P = Math.max(0.6, power);
    const n = Math.min(16, Math.round(T.spore.seeds * Math.pow(P, 0.6)));
    const reach = Math.min(30, T.spore.reach * Math.sqrt(P));
    const speed = T.spore.speed;
    // the nearest crystals in reach, one seed each
    const near = [];
    for (const o of fx.crystals.list) {
      if (o === c || o.pending > 0) continue;
      const d = o.pos.distanceTo(c.pos);
      if (d < reach) near.push([d, o]);
    }
    near.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < n; i++) {
      const tgt = near[i];
      let life;
      if (tgt) {
        _d.subVectors(tgt[1].pos, c.pos).normalize();
        life = tgt[0] / speed;
        fx.schedule(tgt[1], life, power * T.chainKeep);
      } else { randDir(_d); life = rand(0.4, 0.9); }
      paintColor(c.hue + rand(-0.15, 0.15), _c);
      fx.seeds.emit(c.pos.x, c.pos.y, c.pos.z, _d.x * speed, _d.y * speed, _d.z * speed, _c, 0, life, 0.12);
    }
    for (let k = 0; k < 16; k++) {
      randDir(_a);
      const sp = rand(1, 4) * Math.sqrt(P);
      fx.particles.emit(c.pos.x, c.pos.y, c.pos.z, _a.x * sp, _a.y * sp, _a.z * sp, paintColor(c.hue, _c).multiplyScalar(0.7), c.radius * rand(1, 2), rand(0.3, 0.6), 2);
    }
  },
};
