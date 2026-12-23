import * as THREE from 'three';
import { T } from '../game/tuning.js';
import { lensGLSL, lensUniforms } from '../world/sky.js';
import { Kit, disposeTree, rng } from './util.js';

// Level 2: an alien desert at sunset. Two big suns going down over rolling
// dunes; detailed sand (photo grain + normal map, wind ripples, glints); sand
// blowing across the ground around your feet (ground-hugging drift sheets and
// low drifting grains, all animated on the GPU); sparse alien plants, a few
// domed huts nearby, strange spires and structures in the distance. Wind gusts
// all around you. Everything original.
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const CX = 0, CZ = 3; // the player's start: flat sand here, dunes rising beyond
const WIND = new THREE.Vector2(0.94, 0.34).normalize(); // the wind blows along +WIND

// Two setting suns, low over the dunes ahead.
const SUNS = [
  { az: -0.18, el: 0.07, size: 0.085, color: new THREE.Color(1.0, 0.62, 0.32) },
  { az: 0.32, el: 0.14, size: 0.04, color: new THREE.Color(1.0, 0.9, 0.72) },
];
for (const s of SUNS) s.dir = new THREE.Vector3(Math.sin(s.az) * Math.cos(s.el), Math.sin(s.el), -Math.cos(s.az) * Math.cos(s.el)).normalize();
const HAZE = new THREE.Color(0.95, 0.55, 0.32);

function vnoise(x, z) {
  const h = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  return (h(i, j) * (1 - ux) + h(i + 1, j) * ux) * (1 - uz) + (h(i, j + 1) * (1 - ux) + h(i + 1, j + 1) * ux) * uz;
}

// Dunes: crests across the wind, a gentle windward slope and a steep lee face, wandering
// crest lines, and bigger dune seas further out. Flat where you stand.
export function duneHeight(x, z) {
  const r = Math.hypot(x - CX, z - CZ);
  const near = smooth(10, 30, r), far = smooth(30, 160, r);
  const u = x * WIND.x + z * WIND.y, v = -x * WIND.y + z * WIND.x;
  const warp = 7 * Math.sin(v * 0.019) + 4 * Math.sin(v * 0.047 + 1.3) + 6 * vnoise(x * 0.01, z * 0.01);
  const dune = (len) => {
    const ph = (u + warp) / len;
    const s = ph - Math.floor(ph);
    const prof = s < 0.78 ? s / 0.78 : (1 - s) / 0.22;
    return Math.pow(prof, 1.5);
  };
  const small = dune(22) * (0.6 + 0.4 * Math.sin(v * 0.031));
  const big = dune(70) * (0.7 + 0.3 * vnoise(x * 0.004 + 3, z * 0.004));
  return 0.03 * Math.sin(x * 1.3) * Math.sin(z * 1.1) * (1 - near) + near * 3.6 * small + far * (12 * big + 8 * vnoise(x * 0.006, z * 0.006));
}

// ---------- sky ----------
const skyVert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const skyFrag = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir[2];
uniform vec3 uSunCol[2];
uniform float uSunSize[2];
${lensGLSL}
varying vec3 vDir;
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main() {
  vec3 d = normalize(vDir);
  float ring, dark;
  d = lens(d, ring, dark);
  float h = d.y;
  // Dusty sunset: gold at the horizon, dusty rose, then deep violet-blue overhead.
  vec3 col = mix(vec3(1.0, 0.62, 0.3), vec3(0.85, 0.36, 0.3), smoothstep(0.0, 0.12, h));
  col = mix(col, vec3(0.32, 0.14, 0.3), smoothstep(0.1, 0.35, h));
  col = mix(col, vec3(0.05, 0.04, 0.12), smoothstep(0.3, 0.85, h));
  // Brighter toward the suns.
  for (int i = 0; i < 2; i++) {
    float c = max(dot(d, uSunDir[i]), 0.0);
    float r = uSunSize[i];
    float disc = smoothstep(cos(r), cos(r * 0.85), dot(d, uSunDir[i]));
    // Lower edge of the discs dimmed and reddened by the dust near the horizon.
    float ext = smoothstep(-0.01, 0.08, h);
    col += uSunCol[i] * (disc * mix(0.6, 1.4, ext) + pow(c, 300.0 / (r * 40.0)) * 0.7 + pow(c, 8.0) * 0.25 + pow(c, 2.0) * 0.08);
  }
  // Dust band hugging the horizon, and the ground haze below it.
  col = mix(col, vec3(0.95, 0.55, 0.32), exp(-abs(h) * 22.0) * 0.55);
  col = mix(col, vec3(0.6, 0.3, 0.2), smoothstep(0.0, -0.15, h));
  // A few stars coming out overhead.
  vec3 q = floor(d * 380.0);
  float s = step(0.9982, hash(q));
  col += vec3(s * (0.6 + 0.4 * sin(uTime * 2.0 + hash(q + 1.0) * 40.0))) * smoothstep(0.35, 0.8, h);
  col = col * (1.0 - dark) + vec3(1.0, 0.8, 0.6) * ring * 0.35;
  gl_FragColor = vec4(col, 1.0);
}`;

// ---------- sand ----------
const sandVert = /* glsl */ `
varying vec3 vWorld; varying vec3 vN;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const sandFrag = /* glsl */ `
uniform sampler2D uSand, uSandN;
uniform vec3 uSunDir[2];
uniform vec3 uSunCol[2];
uniform vec2 uWind;
varying vec3 vWorld; varying vec3 vN;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 p = vWorld.xz;
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 v = toCam / dist;
  vec2 uv = p / vec2(1.6, 1.07);
  vec3 alb = texture2D(uSand, uv).rgb;
  alb *= 0.8 + 0.35 * texture2D(uSand, p / 29.0).r;   // large-scale mottling
  alb = pow(alb, vec3(1.15)) * vec3(1.06, 0.84, 0.6) * 1.2; // warm ochre desert sand
  vec3 tn = texture2D(uSandN, uv).xyz * 2.0 - 1.0;
  float detail = 1.0 - smoothstep(4.0, 30.0, dist);

  // Wind ripples across the wind, wandering, on every slope that isn't a steep lee face.
  float slopeOk = smoothstep(0.7, 0.92, vN.y);
  float rAmp = slopeOk * (1.0 - smoothstep(3.0, 22.0, dist)) * 0.12;
  vec2 w = uWind;
  float ph = dot(p, w) * 13.0 + 3.5 * sin(dot(p, vec2(-w.y, w.x)) * 0.7) + 3.0 * noise(p * 0.5);
  float slope = cos(ph) + 0.4 * cos(2.0 * ph + 0.9);
  vec3 n = normalize(vN + vec3(w.x, 0.0, w.y) * slope * rAmp + vec3(tn.x, 0.0, -tn.y) * 0.35 * detail);

  vec3 light = vec3(0.24, 0.16, 0.26) * (0.5 + 0.5 * n.y);       // dusky violet sky fill (shadowed lee faces)
  for (int i = 0; i < 2; i++) light += uSunCol[i] * max(dot(n, uSunDir[i]) * 1.1 + 0.02, 0.0) * 1.35;
  vec3 col = alb * light;
  // Glinting grains catching the low suns.
  float g = step(0.985, hash(floor(p * 90.0))) * detail;
  col += uSunCol[0] * g * pow(max(dot(reflect(-v, n), uSunDir[0]), 0.0), 6.0) * 1.5;
  // Haze into the distance.
  col = mix(col, vec3(0.95, 0.55, 0.32), smoothstep(40.0, 260.0, dist) * 0.85);
  gl_FragColor = vec4(col, 1.0);
}`;

// ---------- blowing sand ----------
// Ground-hugging drift sheets: two thin layers of streaming noise just above the sand,
// following the ground, fading out with distance. Animated entirely in the shader.
const driftVert = /* glsl */ `
uniform vec3 uCenter;
attribute float layer;
varying vec2 vP; varying float vL; varying float vR;
void main() {
  vec3 p = position + vec3(uCenter.x, 0.0, uCenter.z);
  vP = p.xz; vL = layer; vR = length(position.xz);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const driftFrag = /* glsl */ `
uniform float uTime, uGust, uAmt;
uniform vec2 uWind;
uniform sampler2D uNoise;
varying vec2 vP; varying float vL; varying float vR;
void main() {
  vec2 w = uWind, c = vec2(-w.y, w.x);
  float sp = (5.0 + 4.0 * uGust) * uAmt;
  vec2 q = vec2(dot(vP, w), dot(vP, c));
  // Long streaks along the wind, scrolling fast, broken up by slower large clouds.
  float a = texture2D(uNoise, vec2(q.x * 0.05 - uTime * sp * 0.05, q.y * 0.6) + vL * 0.37).r;
  float b = texture2D(uNoise, vec2(q.x * 0.012 - uTime * sp * 0.008, q.y * 0.05) + vL * 0.71).r;
  float s = smoothstep(0.45, 0.9, a) * smoothstep(0.25, 0.75, b);
  float fade = 1.0 - smoothstep(6.0, 16.0, vR);
  float alpha = s * fade * (0.35 + 0.45 * uGust) * (vL > 0.5 ? 0.55 : 1.0) * min(1.0, uAmt);
  gl_FragColor = vec4(vec3(1.0, 0.72, 0.45) * 0.95, alpha);
}`;
// Low drifting grains bouncing along: points that wrap around the player, GPU-animated.
const grainVert = /* glsl */ `
uniform float uTime, uGust, uPix, uAmt;
uniform vec3 uCenter;
uniform vec2 uWind;
attribute vec4 seed;
varying float vA;
const float BOX = 26.0;
void main() {
  float sp = (4.0 + 5.0 * uGust) * (0.6 + 0.8 * seed.w) * uAmt;
  vec3 p = vec3(seed.x * BOX, 0.0, seed.y * BOX);
  p.xz += uWind * uTime * sp;
  p.xz += vec2(sin(uTime * 1.7 + seed.z * 30.0), cos(uTime * 1.3 + seed.x * 20.0)) * 0.3;
  p.xz = mod(p.xz - uCenter.xz + BOX * 0.5, BOX) - BOX * 0.5;   // wrap around the player
  float hop = abs(sin(uTime * (2.0 + seed.w * 3.0) + seed.z * 40.0));
  p.y = 0.03 + seed.z * 0.5 * hop * hop + 0.05 * seed.w;
  vec2 rel = p.xz;
  p.xz += uCenter.xz;
  vA = (1.0 - smoothstep(7.0, 12.0, length(rel))) * (0.45 + 0.4 * uGust);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uPix * 0.018 / -mv.z, 1.0, 6.0);
}`;
const grainFrag = /* glsl */ `
varying float vA;
void main() {
  float r = length(gl_PointCoord - 0.5);
  if (r > 0.5) discard;
  gl_FragColor = vec4(vec3(1.0, 0.78, 0.5), vA * (1.0 - r * 2.0));
}`;

function noiseTexture() {
  const N = 128, data = new Uint8Array(N * N * 4);
  // Tileable value noise, two octaves.
  const g = (x, y, f) => {
    const h = (i, j) => { const s = Math.sin(((i % f) + f) % f * 127.1 + (((j % f) + f) % f) * 311.7) * 43758.5453; return s - Math.floor(s); };
    const xf = x * f / N, yf = y * f / N, i = Math.floor(xf), j = Math.floor(yf), fx = xf - i, fy = yf - j;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    return (h(i, j) * (1 - ux) + h(i + 1, j) * ux) * (1 - uy) + (h(i, j + 1) * (1 - ux) + h(i + 1, j + 1) * ux) * uy;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = 0.65 * g(x, y, 8) + 0.35 * g(x, y, 32);
    data.set([v * 255, v * 255, v * 255, 255], (y * N + x) * 4);
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// Fade baked vertex colours into the dust haze with distance from the player's start.
function haze(geo, near, far, amt = 0.85) {
  const p = geo.attributes.position, c = geo.attributes.color, col = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const d = Math.hypot(p.getX(i) - CX, p.getZ(i) - CZ);
    col.setRGB(c.getX(i), c.getY(i), c.getZ(i)).lerp(HAZE, smooth(near, far, d) * amt);
    c.setXYZ(i, col.r, col.g, col.b);
  }
  return geo;
}

// Kit lit by the two suns (warm key from ahead, a dusky violet fill from behind).
const kit = () => new Kit({ key: SUNS[0].dir.clone().add(new THREE.Vector3(0, 0.35, 0)), fill: new THREE.Vector3(0.2, 0.4, 1), fillCol: new THREE.Color(0.35, 0.22, 0.4), ambient: 0.28 });

// Domed huts: a low wall ring, an adobe dome with a band, a dark doorway with a lit
// arch, round windows glowing warm, a vent cap and a thin mast with a light.
function huts(r) {
  const k = kit();
  const SPOTS = [[-11, -8], [13, -4], [-15, 13], [9, 19]];
  for (const [x, z] of SPOTS) {
    const y = duneHeight(x, z) - 0.2, rad = 2.2 + r() * 1.4, face = Math.atan2(CX - x, CZ - z);
    const wall = 0xb88a5e, dome = 0xd6b083, trim = 0x8c5a3a;
    k.cyl(rad, rad * 1.04, 1.0, 14, [x, y + 0.5, z], wall);
    k.geo(new THREE.SphereGeometry(rad, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), dome, [x, y + 1.0, z]);
    k.cyl(rad * 1.02, rad * 1.02, 0.18, 14, [x, y + 1.1, z], trim);
    k.cyl(rad * 0.25, rad * 0.3, 0.35, 8, [x, y + 1 + rad * 0.98, z], trim);
    const dx = Math.sin(face), dz = Math.cos(face);
    k.box(0.9, 1.5, 0.5, [x + dx * rad, y + 0.85, z + dz * rad], 0x1a1010, [0, face, 0]);
    k.box(1.1, 0.12, 0.55, [x + dx * rad * 1.01, y + 1.66, z + dz * rad * 1.01], 0xffb060, [0, face, 0], true);
    for (const off of [-0.9, 0.9]) {
      const a = face + off;
      k.cyl(0.18, 0.18, 0.12, 8, [x + Math.sin(a) * rad * 0.93, y + 1.5, z + Math.cos(a) * rad * 0.93], 0xffc070, 'x', true);
    }
    k.box(0.05, 2.2 + r(), 0.05, [x + rad * 0.5, y + 2.3 + rad * 0.5, z - rad * 0.3], 0x5a4a40);
    k.box(0.12, 0.12, 0.12, [x + rad * 0.5, y + 3.5 + rad * 0.5, z - rad * 0.3], 0xff6040, undefined, true);
  }
  return k.build();
}

// Sparse alien plants: bulb succulents with spines, whip fronds, glowing pod stalks; and rocks.
function plants(r) {
  const k = kit();
  for (let i = 0; i < 34; i++) {
    const a = r() * Math.PI * 2, d = 6 + r() * 38;
    const x = CX + Math.sin(a) * d, z = CZ + Math.cos(a) * d, y = duneHeight(x, z);
    const kind = r();
    if (kind < 0.35) { // bulb succulent: a few swollen lobes with spines
      const n = 2 + Math.floor(r() * 3);
      for (let j = 0; j < n; j++) {
        const s = 0.25 + r() * 0.35, ox = (r() - 0.5) * 0.6, oz = (r() - 0.5) * 0.6;
        k.geo(new THREE.SphereGeometry(1, 8, 6), 0x3f7a6a, [x + ox, y + s * 0.9, z + oz], [0, r() * 3, 0], [s * 0.8, s * 1.3, s * 0.8]);
        for (let q = 0; q < 4; q++) {
          const b = r() * 6.28;
          k.geo(new THREE.ConeGeometry(0.03, s * 0.8, 4), 0xd8c8a0, [x + ox + Math.cos(b) * s * 0.7, y + s * 1.1, z + oz + Math.sin(b) * s * 0.7], [Math.sin(b) * 0.9, 0, -Math.cos(b) * 0.9]);
        }
      }
      k.geo(new THREE.SphereGeometry(0.1, 6, 4), 0xff5070, [x, y + 0.9 + r() * 0.4, z], undefined, undefined, true);
    } else if (kind < 0.65) { // whip fronds: thin curving tapered blades from a crown
      const n = 4 + Math.floor(r() * 4), hgt = 1.2 + r() * 1.8;
      for (let j = 0; j < n; j++) {
        const b = (j / n) * 6.28 + r(), lean = 0.3 + r() * 0.5;
        let px = x, py = y, pz = z, rad = 0.06;
        for (let s = 0; s < 4; s++) {
          const len = hgt / 4, tilt = lean * (s + 1) * 0.4;
          const nx = px + Math.cos(b) * Math.sin(tilt) * len, ny = py + Math.cos(tilt) * len, nz = pz + Math.sin(b) * Math.sin(tilt) * len;
          k.geo(new THREE.CylinderGeometry(rad * 0.7, rad, len, 4), s < 2 ? 0x6a4a6e : 0x9a6a8a, [(px + nx) / 2, (py + ny) / 2, (pz + nz) / 2], [Math.sin(b) * tilt, 0, -Math.cos(b) * tilt]);
          px = nx; py = ny; pz = nz; rad *= 0.7;
        }
      }
    } else if (kind < 0.85) { // pod stalks: tall stems topped with glowing pods
      const n = 1 + Math.floor(r() * 3);
      for (let j = 0; j < n; j++) {
        const hgt = 1 + r() * 2.2, ox = (r() - 0.5) * 0.8, oz = (r() - 0.5) * 0.8;
        k.cyl(0.03, 0.06, hgt, 5, [x + ox, y + hgt / 2, z + oz], 0x4a5a40);
        k.geo(new THREE.SphereGeometry(0.16, 8, 6), 0x80fff0, [x + ox, y + hgt + 0.1, z + oz], undefined, [1, 1.5, 1], true);
      }
    } else { // rock
      const s = 0.4 + r() * 1.4;
      k.geo(new THREE.DodecahedronGeometry(1, 0), 0x8a5a40, [x, y + s * 0.3, z], [r() * 3, r() * 3, r() * 3], [s, s * 0.6, s * 0.9]);
    }
  }
  return k.build();
}

// Distant structures: clusters of needle spires, a broken ring standing on edge, a stepped
// mesa citadel with domes, leaning obelisks and a tall arch. All hazed into the dust.
function distant(r) {
  const k = kit();
  const at = (a, d) => [CX + Math.sin(a) * d, CZ - Math.cos(a) * d];
  const stone = [0x9a6a4a, 0x8a5a44, 0xa8785a], pale = 0xc8a080;
  // Needle spire clusters.
  for (let c = 0; c < 6; c++) {
    const [x, z] = at(-2.4 + c * 0.95 + r() * 0.3, 160 + r() * 120);
    const base = duneHeight(x, z) - 2;
    for (let i = 0; i < 4 + Math.floor(r() * 4); i++) {
      const h = 25 + r() * 70, w = 2 + r() * 4, ox = (r() - 0.5) * 30, oz = (r() - 0.5) * 30;
      k.geo(new THREE.CylinderGeometry(0.2, w, h, 5), stone[i % 3], [x + ox, base + h / 2, z + oz], [(r() - 0.5) * 0.15, r() * 3, (r() - 0.5) * 0.15]);
      k.cyl(w * 0.6, w * 0.6, 1.2, 5, [x + ox, base + h * (0.3 + r() * 0.3), z + oz], pale);
    }
  }
  // A broken ring standing on edge.
  {
    const [x, z] = at(0.55, 240);
    k.geo(new THREE.TorusGeometry(45, 4, 6, 28, Math.PI * 1.55), pale, [x, duneHeight(x, z) + 30, z], [0, 0.4, 0.3]);
  }
  // Mesa citadel: stepped platforms with domes and a central tower.
  {
    const [x, z] = at(-0.7, 280), y = duneHeight(x, z) - 4;
    let w = 90, h = 0;
    for (let i = 0; i < 3; i++) {
      const sh = 10 + r() * 6;
      k.box(w, sh, w * 0.6, [x, y + h + sh / 2, z], stone[i]);
      h += sh; w *= 0.7;
    }
    for (let i = 0; i < 4; i++) k.geo(new THREE.SphereGeometry(6 + r() * 5, 10, 5, 0, 6.28, 0, Math.PI / 2), pale, [x + (i - 1.5) * 14, y + h, z + (r() - 0.5) * 10]);
    k.cyl(2, 5, 60, 6, [x, y + h + 30, z], pale);
    k.geo(new THREE.ConeGeometry(3.5, 12, 6), stone[0], [x, y + h + 66, z]);
  }
  // Leaning obelisks and a tall arch.
  for (let i = 0; i < 5; i++) {
    const [x, z] = at(1.2 + i * 0.6 + r() * 0.2, 110 + r() * 80);
    const h = 20 + r() * 25;
    k.box(4, h, 4, [x, duneHeight(x, z) + h / 2 - 3, z], stone[i % 3], [(r() - 0.5) * 0.4, r() * 3, (r() - 0.5) * 0.4]);
  }
  {
    const [x, z] = at(2.6, 190), y = duneHeight(x, z);
    k.geo(new THREE.TorusGeometry(26, 3, 5, 18, Math.PI), stone[1], [x, y - 2, z], [0, 0.8, 0]);
  }
  return haze(k.build(), 60, 320, 0.8);
}

export function buildDesert(scene) {
  const group = new THREE.Group();
  const R = rng(17);

  // Sky.
  const skyU = {
    uTime: { value: 0 },
    uSunDir: { value: SUNS.map((s) => s.dir) },
    uSunCol: { value: SUNS.map((s) => s.color) },
    uSunSize: { value: SUNS.map((s) => s.size) },
    ...lensUniforms(),
  };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false }));
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  group.add(sky);

  // Dunes: a radial mesh, dense near you and coarse far away (cheap, but detailed underfoot).
  const RINGS = 84, SEG = 96;
  const pos = [], idx = [];
  pos.push(CX, duneHeight(CX, CZ), CZ);
  for (let i = 1; i <= RINGS; i++) {
    const rad = 0.55 * (Math.pow(1.083, i) - 1);
    for (let j = 0; j < SEG; j++) {
      const a = (j / SEG) * Math.PI * 2, x = CX + Math.cos(a) * rad, z = CZ + Math.sin(a) * rad;
      pos.push(x, duneHeight(x, z), z);
    }
  }
  for (let j = 0; j < SEG; j++) idx.push(0, 1 + ((j + 1) % SEG), 1 + j);
  for (let i = 1; i < RINGS; i++) for (let j = 0; j < SEG; j++) {
    const a = 1 + (i - 1) * SEG + j, b = 1 + (i - 1) * SEG + ((j + 1) % SEG), c = a + SEG, d = b + SEG;
    idx.push(a, b, d, a, d, c);
  }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  dg.setIndex(idx);
  dg.computeVertexNormals();
  const loader = new THREE.TextureLoader();
  const tex = (f) => { const t = loader.load(`${import.meta.env.BASE_URL}textures/${f}`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
  const sand = new THREE.Mesh(dg, new THREE.ShaderMaterial({
    uniforms: { uSand: { value: tex('sand.jpg') }, uSandN: { value: tex('sand_n.jpg') }, uSunDir: skyU.uSunDir, uSunCol: skyU.uSunCol, uWind: { value: WIND } },
    vertexShader: sandVert, fragmentShader: sandFrag,
  }));
  group.add(sand);

  const vc = new THREE.MeshBasicMaterial({ vertexColors: true });
  group.add(new THREE.Mesh(huts(R), vc), new THREE.Mesh(plants(R), vc), new THREE.Mesh(distant(R), vc));

  // Blowing sand.
  const amt = { value: T.desert.wind }; // wind strength: sand speed and amount, wind volume
  const gust = { value: 0.5 }, center = { value: new THREE.Vector3(CX, 0, CZ) }, time = skyU.uTime;
  const noise = noiseTexture();
  const drift = new THREE.BufferGeometry();
  { // two thin sheets (a disc of radius 16 m, following the ground) at 4 cm and 22 cm
    const p = [], l = [], ix = [];
    const RR = 14, SS = 40;
    for (let layer = 0; layer < 2; layer++) {
      const base = p.length / 3;
      p.push(0, 0, 0); l.push(layer);
      for (let i = 1; i <= RR; i++) {
        const rad = 16 * Math.pow(i / RR, 1.6);
        for (let j = 0; j < SS; j++) { const a = (j / SS) * Math.PI * 2; p.push(Math.cos(a) * rad, 0, Math.sin(a) * rad); l.push(layer); }
      }
      for (let j = 0; j < SS; j++) ix.push(base, base + 1 + ((j + 1) % SS), base + 1 + j);
      for (let i = 1; i < RR; i++) for (let j = 0; j < SS; j++) {
        const a = base + 1 + (i - 1) * SS + j, b = base + 1 + (i - 1) * SS + ((j + 1) % SS);
        ix.push(a, b, b + SS, a, b + SS, a + SS);
      }
    }
    drift.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    drift.setAttribute('layer', new THREE.Float32BufferAttribute(l, 1));
    drift.setIndex(ix);
  }
  const driftMesh = new THREE.Mesh(drift, new THREE.ShaderMaterial({
    uniforms: { uTime: time, uGust: gust, uAmt: amt, uWind: { value: WIND }, uNoise: { value: noise }, uCenter: center },
    vertexShader: driftVert, fragmentShader: driftFrag, transparent: true, depthWrite: false,
  }));
  driftMesh.frustumCulled = false;
  driftMesh.renderOrder = 1;
  group.add(driftMesh);
  const driftPos = drift.attributes.position;
  const lastDrift = new THREE.Vector2(1e9, 1e9);
  const fitDrift = (cx, cz) => { // drape the sheets over the sand around you
    if (Math.hypot(cx - lastDrift.x, cz - lastDrift.y) < 0.5) return;
    lastDrift.set(cx, cz);
    const L = drift.attributes.layer;
    for (let i = 0; i < driftPos.count; i++) {
      const x = driftPos.getX(i), z = driftPos.getZ(i);
      driftPos.setY(i, duneHeight(x + cx, z + cz) + (L.getX(i) > 0.5 ? 0.22 : 0.04));
    }
    driftPos.needsUpdate = true;
  };

  const GRAINS = 900;
  const gg = new THREE.BufferGeometry();
  const seeds = new Float32Array(GRAINS * 4);
  for (let i = 0; i < GRAINS * 4; i++) seeds[i] = R();
  gg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(GRAINS * 3), 3));
  gg.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 4));
  const grainMat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uGust: gust, uAmt: amt, uWind: { value: WIND }, uCenter: center, uPix: { value: 800 } },
    vertexShader: grainVert, fragmentShader: grainFrag, transparent: true, depthWrite: false,
  });
  const grains = new THREE.Points(gg, grainMat);
  grains.frustumCulled = false;
  grains.renderOrder = 1;
  group.add(grains);

  scene.add(group);
  // Wind all around you: two steady beds and two gustier ones, in four directions.
  const ambience = [
    { name: 'wind', pos: new THREE.Vector3(CX - 8, 1.5, CZ - 6), gain: 0.7, ref: 6, rolloff: 0.6 },
    { name: 'wind', pos: new THREE.Vector3(CX + 8, 1.5, CZ + 6), gain: 0.7, ref: 6, rolloff: 0.6 },
    { name: 'gust', pos: new THREE.Vector3(CX + 9, 2, CZ - 7), gain: 0.6, ref: 6, rolloff: 0.6 },
    { name: 'gust', pos: new THREE.Vector3(CX - 9, 2, CZ + 7), gain: 0.6, ref: 6, rolloff: 0.6 },
  ];
  const env = {
    group,
    sky: skyU,
    ground: duneHeight, // crawlers and grenades follow the dunes
    ambience,
    handles: null, // the director fills in the spatial emitters (same order as ambience)
    update(t) {
      time.value = t;
      // Gusts: slow swells with sharper peaks; the sand streams harder and the gust beds swell.
      const gv = 0.5 + 0.5 * Math.sin(t * 0.21) * Math.sin(t * 0.077 + 1.1) + 0.25 * Math.max(0, Math.sin(t * 0.53 + 2));
      gust.value = Math.min(1, Math.max(0, gv));
      amt.value = T.desert.wind;
      gg.setDrawRange(0, Math.round(GRAINS * Math.min(1, T.desert.wind))); // fewer grains blowing
      if (env.handles) env.handles.forEach((h, i) => {
        const g = ambience[i].gain * T.desert.wind;
        h.gain = ambience[i].name === 'gust' ? g * (0.25 + 0.9 * gust.value * (0.7 + 0.3 * Math.sin(t * 0.9 + i))) : g * (0.75 + 0.25 * gust.value);
      });
    },
    follow(p, pixelScale) {
      sky.position.set(p.x, 0, p.z);
      center.value.set(p.x, 0, p.z);
      fitDrift(p.x, p.z);
      if (pixelScale) grainMat.uniforms.uPix.value = pixelScale;
    },
    dispose() { noise.dispose(); disposeTree(group); },
  };
  return env;
}
