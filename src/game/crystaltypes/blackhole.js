import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rand, crystalMaterial } from './common.js';
import { T } from '../tuning.js';

// Black hole: a pitch-black sphere with a bright photon ring, wrapped in a
// tilted, swirling orange accretion disk. Rarer than the other types.
// Shooting it opens a gravity well that pulls nearby crystals in and bunches
// them up (it destroys nothing). Counts as a combo hit like any direct hit.
function geometry() {
  const sphere = new THREE.IcosahedronGeometry(0.5, 2);
  const disk = new THREE.RingGeometry(0.62, 1.0, 40, 1).rotateX(-Math.PI / 2);
  const flag = (g, v) => g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(g.attributes.position.count * 3).fill(v), 3));
  flag(sphere, 0);
  flag(disk, 1);
  disk.deleteAttribute('uv');
  sphere.deleteAttribute('uv');
  const flat = (x) => (x.index ? x.toNonIndexed() : x);
  const g = mergeGeometries([flat(sphere), flat(disk)]);
  g.computeBoundingSphere();
  return g;
}

const frag = /* glsl */ `
uniform float uTime;
varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vI; varying vec3 vVC;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  if (vVC.r < 0.5) {
    // Event horizon: black, with a thin hot photon ring at the silhouette.
    float f = 1.0 - abs(dot(normalize(vN), vV));
    vec3 c = vec3(1.0, 0.75, 0.45) * pow(f, 6.0) * 2.5;
    gl_FragColor = vec4(c * vI.y, 1.0);
    return;
  }
  // Accretion disk: hot inner edge, spiral streaks swirling around.
  float r = length(vP.xz);
  float k = (r - 0.62) / 0.38; // 0 inner .. 1 outer
  float a = atan(vP.z, vP.x);
  float swirl = 0.5 + 0.5 * sin(a * 3.0 + 10.0 * log(r) - uTime * 4.0 + vI.x);
  float streak = 0.6 + 0.4 * sin(a * 11.0 - uTime * 7.0 + r * 30.0);
  vec3 hot = mix(vec3(1.0, 0.95, 0.8), vec3(1.0, 0.45, 0.1), smoothstep(0.0, 0.5, k));
  vec3 c = mix(hot, vec3(0.7, 0.05, 0.4), smoothstep(0.4, 1.0, k)) * (0.6 + 0.7 * swirl * streak);
  // Dithered fade at the outer edge (opaque material: no sorting issues).
  if (hash(gl_FragCoord.xy) > 1.0 - smoothstep(0.55, 1.0, k)) discard;
  gl_FragColor = vec4(c * vI.y * 1.3, 1.0);
}`;

export const blackhole = {
  name: 'blackhole',
  get weight() { return T.blackhole.weight; },
  radius: [0.85, 1.15],
  color: new THREE.Color(1.0, 0.5, 0.15),
  geometry: geometry(),
  material: crystalMaterial(frag, { vertexColors: true, transparent: false, depthWrite: true, side: THREE.DoubleSide }),
  noFracture: true, // no glass shards: it isn't glass

  init(c) {
    c.color.copy(this.color);
    c.speed *= 0.35; // heavy, slow
    c.rot.set(rand(0.3, 0.7) * (Math.random() < 0.5 ? -1 : 1), rand(0, 6.28), rand(-0.3, 0.3)); // tilted disk
    c.spinRate = rand(0.6, 1.0);
  },

  move(c, dt) {
    c.vel.addScaledVector(c.heading, c.speed * dt * 0.6);
    c.vel.multiplyScalar(Math.max(0, 1 - dt * 0.5));
    c.rot.y += dt * c.spinRate;
  },

  instance(c, t, m, col, q, s) {
    s.setScalar(c.radius);
    m.compose(c.pos, q, s);
    col.setRGB(c.phase, c.pending > 0 ? 1.6 : 1, 0);
  },

  explode(fx, c, power) {
    fx.wells.add(c.pos, power);
  },
};
