import * as THREE from 'three';
import { T } from '../game/tuning.js';

// Mandelbrot explosion: a real 3D Mandelbulb, precomputed offline as point
// clouds (tools/make_fractals.mjs -> public/fractals/bulbN.bin, simple -> detailed).
// A burst blooms the cloud outward from the centre (points are stored sorted
// by radius), slowly turns, glows and fades. All motion is in the vertex
// shader: no fractal math at runtime, one draw call per live burst.
const base = import.meta.env.BASE_URL;
export const BULB_VERSIONS = 5;
const MAX = 6; // live bursts at once (Quest budget); the oldest is recycled

const vert = /* glsl */ `
attribute float shade;
attribute float ao;
attribute vec3 nrm;
uniform float uT, uLife, uScale, uSize, uPix;
varying float vShade, vA, vAo, vLit;
void main() {
  vec3 p = position;                       // -1..1 (the bulb's +-1.2 box)
  float r = length(p) / 1.2;               // ~0 centre .. 1 tips
  float k = clamp((uT - r * 0.55) / 0.45, 0.0, 1.0);
  float grow = 1.0 - pow(1.0 - k, 3.0);    // ease-out bloom, centre first
  float a = uT * 0.5;                      // slow turn
  mat2 turn = mat2(cos(a), -sin(a), sin(a), cos(a));
  p.xz = turn * p.xz;
  vec3 n = nrm;
  n.xz = turn * n.xz;
  n = normalize(mat3(modelMatrix) * n);
  vLit = 0.5 + 0.5 * dot(n, normalize(vec3(0.3, 0.8, 0.5)));  // wrapped Lambert from above
  p *= grow * (1.0 + 0.12 * uT / uLife);   // then a gentle outward drift
  vec4 mv = modelViewMatrix * vec4(p * uScale, 1.0);
  gl_Position = projectionMatrix * mv;
  float fade = 1.0 - smoothstep(uLife * 0.55, uLife, uT);
  vA = fade * smoothstep(0.0, 0.1, k);
  vShade = shade;
  vAo = ao;
  gl_PointSize = clamp(uSize * uScale * uPix / -mv.z * (0.4 + 0.6 * fade), 1.0, 20.0); // beads shrink away
  if (vA < 0.02) gl_PointSize = 0.0;
}`;
const frag = /* glsl */ `
uniform vec3 uA, uB;
uniform float uGlow;
varying float vShade, vA, vAo, vLit;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float d = dot(q, q) * 4.0;
  if (d > 1.0) discard;
  // Solid glowing beads (depth-tested, so the front surface hides the back and the shape reads).
  // Colour from the orbit trap, light from the baked occlusion: crevices dark, lobes bright.
  vec3 c = mix(uA, uB, smoothstep(0.3, 0.7, vShade));
  float light = (0.25 + 0.75 * vAo) * vLit * vLit * 1.8;
  c = c * (0.05 + light) + vec3(0.9, 1.0, 1.0) * pow(vLit, 8.0) * vAo * 0.5; // highlights on the lobes
  c *= (1.0 - 0.35 * d) * uGlow * vA;
  gl_FragColor = vec4(c, 1.0);
}`;

export class Bulbs {
  constructor(scene) {
    this.scene = scene;
    this.geos = new Array(BULB_VERSIONS).fill(null);
    this.list = [];
    this.pool = [];
    for (let i = 0; i < MAX; i++) {
      const pts = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
        uniforms: {
          uT: { value: 0 }, uLife: { value: 2 }, uScale: { value: 1 }, uSize: { value: 0.05 }, uPix: { value: 600 },
          uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() }, uGlow: { value: 1 },
        },
        vertexShader: vert, fragmentShader: frag,
      }));
      pts.visible = false;
      pts.renderOrder = 6;
      scene.add(pts);
      this.pool.push({ pts, t: 0, life: 1 });
    }
    this.loaded = false;
  }

  // Fetch the baked clouds (small: ~210 KB total). Called when a level with Mandelbrot crystals starts.
  load() {
    if (this.loaded) return;
    this.loaded = true;
    for (let v = 0; v < BULB_VERSIONS; v++) {
      fetch(`${base}fractals/bulb${v}.bin`).then((r) => r.arrayBuffer()).then((buf) => {
        const ib = new THREE.InterleavedBuffer(new Int16Array(buf), 8);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0, true));
        g.setAttribute('shade', new THREE.InterleavedBufferAttribute(ib, 1, 3, true));
        g.setAttribute('ao', new THREE.InterleavedBufferAttribute(ib, 1, 4, true));
        g.setAttribute('nrm', new THREE.InterleavedBufferAttribute(ib, 3, 5, true));
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.8);
        this.geos[v] = g;
      }).catch((e) => console.warn('fractal load failed', v, e));
    }
  }

  // Version for a streak: the next, bigger, more detailed bulb every T.bulb.stepEvery streak.
  versionFor(streak) {
    let v = Math.min(BULB_VERSIONS - 1, Math.floor(streak / T.bulb.stepEvery));
    while (v > 0 && !this.geos[v]) v--; // still loading: use what's there
    return v;
  }

  // Burst at pos with radius (m). colA/colB: the palette ends. Returns false if not loaded.
  add(pos, radius, version, colA, colB, pixelScale) {
    const geo = this.geos[version];
    if (!geo) return false;
    let b = this.pool.find((x) => !x.pts.visible);
    if (!b) { b = this.list.shift(); }
    else this.pool.splice(this.pool.indexOf(b), 1);
    const p = b.pts, u = p.material.uniforms;
    p.geometry = geo;
    p.position.copy(pos);
    p.quaternion.setFromEuler(new THREE.Euler(Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3));
    p.scale.setScalar(1);
    b.t = 0;
    b.life = T.bulb.life * (1 + version * 0.12); // bigger versions linger a little longer
    u.uLife.value = b.life;
    u.uScale.value = radius / 1.2;
    u.uSize.value = T.bulb.point * (1.25 - version * 0.1); // denser clouds get finer points
    u.uPix.value = pixelScale;
    u.uA.value.copy(colA);
    u.uB.value.copy(colB);
    u.uGlow.value = 1.35;
    p.visible = true;
    this.list.push(b);
    return true;
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      b.t += dt;
      b.pts.material.uniforms.uT.value = b.t;
      if (b.t >= b.life) {
        b.pts.visible = false;
        this.list.splice(i, 1);
        this.pool.push(b);
      }
    }
  }

  clear() {
    for (const b of this.list) { b.pts.visible = false; this.pool.push(b); }
    this.list.length = 0;
  }
}
