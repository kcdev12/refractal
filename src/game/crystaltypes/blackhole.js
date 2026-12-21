import * as THREE from 'three';
import { rand, crystalMaterial } from './common.js';
import { T } from '../tuning.js';

// Black hole: drawn as a camera-facing billboard with a fake gravitationally
// lensed look (no ray marching): a black shadow with a thin photon ring; the
// accretion disk seen nearly edge-on as a bright band crossing in front; the
// far side of the disk bent up over the top of the shadow and, thinner, wrapped
// under the bottom; the side turning toward you Doppler-brightened. It also
// lenses the sky behind it (see fx/wells.js). Rarer than the other types.
// Shooting it opens a gravity well that pulls nearby crystals in and bunches
// them up (it destroys nothing). Counts as a streak hit like any direct hit.
export const BH_QUAD = 2.0; // billboard half-size in crystal radii (the shadow is ~0.3 of it)

const vert = /* glsl */ `
varying vec2 vQ;
varying vec3 vI;
void main() {
  vI = instanceColor;               // x: phase, y: brightness (pending flash), z: roll
  vQ = position.xy;
  mat4 m = modelMatrix * instanceMatrix;
  float s = length(m[0].xyz) * ${BH_QUAD.toFixed(2)};
  vec4 v = viewMatrix * vec4(m[3].xyz, 1.0);
  float c = cos(vI.z), n = sin(vI.z);
  v.xy += mat2(c, n, -n, c) * position.xy * s;  // per-crystal roll of the whole picture
  gl_Position = projectionMatrix * v;
}`;

export const lensedHoleFrag = /* glsl */ `
uniform float uTime;
uniform float uMono;
varying vec2 vQ;
varying vec3 vI;
// Disk colour at normalised radius k (0 inner, hot .. 1 outer, cool) and angle a.
vec3 disk(float k, float a, float dop) {
  k = clamp(k, 0.0, 1.0);
  float swirl = 0.55 + 0.45 * sin(a * 5.0 + 9.0 * log(k + 0.25) - uTime * 3.0 + vI.x);
  float streak = 0.7 + 0.3 * sin(a * 23.0 - uTime * 6.0 + k * 31.0 + vI.x * 3.0);
  float hot = 1.0 - k;
  vec3 c = mix(vec3(0.9, 0.25, 0.05), vec3(1.0, 0.85, 0.6), hot * hot) * (0.25 + 1.7 * hot * hot);
  c *= swirl * streak * mix(0.4, 1.8, dop) * 2.2;           // Doppler beaming
  c = mix(c, vec3(0.8, 0.88, 1.0) * length(c), dop * dop * 0.3);  // ... and a blue shift
  return c;
}
void main() {
  vec2 q = vQ;
  float r = length(q);
  if (r > 1.0) discard;
  const float RS = 0.3;                                  // shadow radius
  float th = atan(q.y, q.x);
  float dop = 0.5 - 0.5 * clamp(q.x / max(r, 0.3), -1.0, 1.0); // left side comes toward you
  vec3 e = vec3(0.0);

  // Photon ring hugging the shadow.
  e += vec3(1.0, 0.8, 0.55) * exp(-pow((r - RS * 1.05) / 0.01, 2.0)) * (0.8 + dop);

  // Far side of the disk, lensed up over the top (wide) ...
  float up = max(0.0, sin(th)), dn = max(0.0, -sin(th));
  float w1 = 0.05 + 0.3 * pow(up, 1.2);
  float k1 = (r - RS * 1.1) / w1;
  e += disk(k1, th, dop) * smoothstep(0.0, 0.08, k1) * (1.0 - smoothstep(0.75, 1.0, k1));
  // ... and wrapped under the bottom (thin, fainter).
  float w2 = 0.02 + 0.06 * pow(dn, 2.0);
  float k2 = (r - RS * 1.06) / w2;
  e += 0.55 * disk(k2, -th, dop) * smoothstep(0.0, 0.1, k2) * (1.0 - smoothstep(0.7, 1.0, k2));

  // Direct image of the disk: a thin ellipse band (nearly edge-on).
  vec2 dp = vec2(q.x, q.y / 0.2);
  float rd = length(dp);
  float kd = (rd - 0.4) / 0.6;
  float band = smoothstep(0.0, 0.05, kd) * (1.0 - smoothstep(0.75, 1.0, kd));
  float front = step(q.y, 0.0);                          // near half passes in front of the shadow
  float shadow = 1.0 - smoothstep(RS - 0.012, RS + 0.004, r);
  vec3 de = disk(kd, atan(dp.y, dp.x), dop) * band;
  e = e * (1.0 - shadow) + de * mix(1.0 - shadow, 1.0, front);

  // Faint warm glow around it all.
  e += vec3(1.0, 0.45, 0.15) * 0.06 * exp(-(r - RS) * 5.0) * (1.0 - shadow);
  e *= vI.y * (1.0 - smoothstep(0.85, 1.0, r));
  // Premultiplied: the shadow blots out what's behind, the glow adds light.
  e = mix(e, vec3(dot(e, vec3(0.33))), uMono); // level 4: white light on black
  gl_FragColor = vec4(e, shadow);
}`;

export const blackhole = {
  name: 'blackhole',
  get weight() { return T.blackhole.weight; },
  radius: [0.85, 1.15],
  color: new THREE.Color(1.0, 0.5, 0.15),
  geometry: new THREE.PlaneGeometry(2, 2),
  material: crystalMaterial(lensedHoleFrag, {
    vertexShader: vert,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }),
  noFracture: true, // no glass shards: it isn't glass

  init(c) {
    c.color.copy(this.color);
    c.speed *= 0.35; // heavy, slow
    c.roll = rand(-0.35, 0.35); // tilt of the disk on screen
  },

  move(c, dt) {
    c.vel.addScaledVector(c.heading, c.speed * dt * 0.6);
    c.vel.multiplyScalar(Math.max(0, 1 - dt * 0.5));
  },

  instance(c, t, m, col, q, s) {
    s.setScalar(c.radius);
    m.compose(c.pos, q, s);
    col.setRGB(c.phase, c.pending > 0 ? 1.6 : 1, c.roll);
  },

  explode(fx, c, power) {
    fx.wells.add(c.pos, power);
  },
};
