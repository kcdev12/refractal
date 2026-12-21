import * as THREE from 'three';
import { rand, crystalMaterial, randDir } from './common.js';
import { T } from '../tuning.js';
import { paintColor, paintLoopGLSL } from '../palette.js';

// Soft teardrop with swirls of the level palette's paint colours. Wobbles and bobs, leaving a faint
// smear. Explodes into globs and droplets of liquid paint flying out in every direction, in its colours.
function teardrop() {
  const pts = [];
  for (let i = 0; i <= 14; i++) {
    const t = (i / 14) * Math.PI;
    pts.push(new THREE.Vector2(Math.sin(t) * Math.pow(Math.sin(t / 2), 1.6) * 0.75, Math.cos(t) * 1.0));
  }
  const g = new THREE.LatheGeometry(pts, 14);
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
  float a = atan(vP.x, vP.z);
  float sw = sin(a * 2.0 + vP.y * 5.0 + uTime * 1.3 + vI.x) + 0.5 * sin(vP.y * 9.0 - a * 3.0 - uTime * 2.1);
  float hue = vI.z + 0.18 * sw; // swirl around this crystal's own hue range
  vec3 c = paintLoop(hue);
  c = c * (0.75 + 0.3 * f) + vec3(pow(f, 3.0) * 0.5);
  c = mix(c, vec3(smoothstep(0.5, 0.8, f) * 1.3), uMono); // level 4: black with white outline
  gl_FragColor = vec4(c * vI.y, 0.95);
}`;

const _d = new THREE.Vector3();
const _view = new THREE.Vector3();
const _c = new THREE.Color();

function paletteColor(c, out, jitter = 0.18) {
  // Matches the shader: the palette loop around the crystal's own spot on it.
  return paintColor(c.hue + (Math.random() * 2 - 1) * jitter, out);
}

export const paint = {
  name: 'paint',
  weight: 1,
  radius: [0.6, 0.9],
  color: new THREE.Color(1, 0.5, 0.8),
  geometry: teardrop(),
  material: crystalMaterial(frag),

  init(c) {
    c.hue = Math.random();
    paletteColor(c, c.color, 0);
    c.smear = 0;
  },

  move(c, dt, t, particles) {
    // Bob and wobble along the heading.
    c.vel.lerp(_d.copy(c.heading).multiplyScalar(c.speed * (c.target ? 3 : 0.9)), Math.min(1, dt * 1.5));
    c.vel.y += Math.cos(t * 2.2 + c.phase) * 1.2 * dt;
    c.vel.x += Math.sin(t * 3.1 + c.phase) * 0.8 * dt;
    c.rot.z = Math.sin(t * 2.5 + c.phase) * 0.35;
    c.rot.x = Math.cos(t * 1.9 + c.phase) * 0.25;
    c.smear -= dt;
    if (c.smear <= 0) {
      c.smear = 0.07;
      particles.emit(c.pos.x, c.pos.y - c.radius * 0.3, c.pos.z, 0, -0.1, 0, paletteColor(c, _c).multiplyScalar(0.22), c.radius * 1.5, 0.9);
    }
  },

  instance(c, t, m, col, q, s) {
    const sq = 1 + 0.12 * Math.sin(t * 4 + c.phase); // squash and stretch
    s.set(c.radius / Math.sqrt(sq), c.radius * sq, c.radius / Math.sqrt(sq));
    m.compose(c.pos, q, s);
    col.setRGB(c.phase, c.pending > 0 ? 1.6 : 1, c.hue);
  },

  // Short-range splashes thrown out in every direction in 3D (a little bias away
  // from the player so they don't all fly into your face), smeared along their flight.
  // Liquid paint bursts out in every direction: a few big wobbling globs, lots of fast
  // droplets that stretch into smears, and a mist. Every crystal within reach breaks when the
  // splash gets to it (and any glob that hits one breaks it too), carrying the chain on.
  explode(fx, c, power) {
    const P = Math.max(0.6, power);
    const reach = Math.min(9, T.splash.reach * Math.sqrt(P));
    const speed = Math.min(18, T.splash.speed + 2.2 * (P - 1));
    const size = Math.min(0.9, T.splash.size * Math.sqrt(P));
    const n = Math.min(70, Math.round(T.splash.count * Math.pow(P, 0.8)));
    for (let i = 0; i < n; i++) {
      randDir(_d); // full sphere: truly 3D
      const glob = i % 4 === 0;
      const sp = speed * (glob ? rand(0.4, 0.7) : rand(0.8, 1.3));
      const sz = size * (glob ? rand(0.9, 1.4) : rand(0.3, 0.6));
      fx.paint.emit(c.pos.x, c.pos.y, c.pos.z, _d.x * sp, _d.y * sp, _d.z * sp, paletteColor(c, _c), power, glob ? rand(0.8, 1.1) : rand(0.5, 0.8), sz);
    }
    for (let k = 0; k < 20; k++) {
      randDir(_d);
      const sp = rand(1, 4) * Math.sqrt(P);
      fx.particles.emit(c.pos.x, c.pos.y, c.pos.z, _d.x * sp, _d.y * sp, _d.z * sp, paletteColor(c, _c).multiplyScalar(0.6), c.radius * rand(1, 2.5) * Math.sqrt(P), rand(0.4, 0.8), 2);
    }
    fx.blast(c, reach, power, speed * 0.8);
  },
};
