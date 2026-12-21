import * as THREE from 'three';
import { rand, crystalMaterial, randDir, basis } from './common.js';
import { T } from '../tuning.js';

// Soft teardrop with shifting rainbow swirls. Wobbles and bobs, leaving a faint
// smear. Explodes into smeared paint splashes thrown out to the sides, in its colours.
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
varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vI;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), vV));
  float a = atan(vP.x, vP.z);
  float sw = sin(a * 2.0 + vP.y * 5.0 + uTime * 1.3 + vI.x) + 0.5 * sin(vP.y * 9.0 - a * 3.0 - uTime * 2.1);
  float hue = vI.z + 0.18 * sw; // swirl around this crystal's own hue range
  vec3 c = 0.5 + 0.5 * cos(6.2832 * (hue + vec3(0.0, 0.33, 0.67)));
  c = c * (0.75 + 0.3 * f) + vec3(pow(f, 3.0) * 0.5);
  gl_FragColor = vec4(c * vI.y, 0.95);
}`;

const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _view = new THREE.Vector3();
const _c = new THREE.Color();

function paletteColor(c, out, jitter = 0.18) {
  // Matches the shader: cosine rainbow around the crystal's hue.
  const h = c.hue + (Math.random() * 2 - 1) * jitter;
  return out.setRGB(
    0.5 + 0.5 * Math.cos(6.2832 * h),
    0.5 + 0.5 * Math.cos(6.2832 * (h + 0.33)),
    0.5 + 0.5 * Math.cos(6.2832 * (h + 0.67)),
  );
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

  // Wide, short-range splashes thrown sideways (perpendicular to the view), smeared along their flight.
  explode(fx, c, power) {
    const n = Math.min(64, Math.round(T.splash.count * Math.pow(power, 0.8)));
    const speed = Math.min(18, T.splash.speed + 2.2 * (power - 1));
    const size = Math.min(0.9, T.splash.size * Math.sqrt(power));
    fx.player.camera.getWorldPosition(_view);
    _view.sub(c.pos).normalize();
    basis(_view, _a, _b);
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      _d.copy(_a).multiplyScalar(Math.cos(ang)).addScaledVector(_b, Math.sin(ang));
      _d.addScaledVector(_view, rand(-0.3, 0.15)).normalize();
      const sp = speed * rand(0.55, 1.1);
      fx.paint.emit(c.pos.x, c.pos.y, c.pos.z, _d.x * sp, _d.y * sp, _d.z * sp, paletteColor(c, _c), power, rand(0.5, 0.85), size * rand(0.6, 1.3));
    }
    for (let k = 0; k < 24; k++) {
      randDir(_d);
      const sp = rand(1, 4) * Math.sqrt(power);
      fx.particles.emit(c.pos.x, c.pos.y, c.pos.z, _d.x * sp, _d.y * sp, _d.z * sp, paletteColor(c, _c).multiplyScalar(0.6), c.radius * rand(1, 2.5) * Math.sqrt(power), rand(0.4, 0.8), 2);
    }
  },
};
