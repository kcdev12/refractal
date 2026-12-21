import * as THREE from 'three';
import { T } from '../game/tuning.js';

// Gravity well opened by shooting a black hole. Pulls crystals in range toward
// its centre and damps their motion so they bunch up into a tight cluster
// (ready for one shot to set them all off). Destroys nothing. Radius and pull
// grow with the explosion power (combo tier).
const MAX = 6;
export const LENSES = 6; // sky lens slots (sky.js)
const _a = new THREE.Vector3();
const _d = new THREE.Vector3();
const ORANGE = new THREE.Color(1, 0.55, 0.15);
const MAGENTA = new THREE.Color(0.55, 0.35, 1.0);

// Space-warp overlay: a camera-facing disc of ripples falling inward, a dark
// core and an Einstein ring. Premultiplied, so the core darkens what's behind it.
// The sky behind a well is really lensed (sky shader, see lens() below).
const vert = /* glsl */ `
varying vec2 vQ;
void main() {
  vQ = position.xy;
  vec4 v = viewMatrix * vec4(modelMatrix[3].xyz, 1.0);
  v.xy += position.xy * length(modelMatrix[0].xyz);
  gl_Position = projectionMatrix * v;
}`;
const frag = /* glsl */ `
uniform float uT, uS;
varying vec2 vQ;
void main() {
  float r = length(vQ);
  if (r > 1.0) discard;
  float a = atan(vQ.y, vQ.x);
  float ripple = sin(r * 34.0 / (0.4 + r) + uT * 9.0 + sin(a * 3.0 + uT * 2.0) * 0.6); // waves falling inward
  float env = (1.0 - smoothstep(0.55, 1.0, r)) * uS;
  vec3 e = vec3(0.55, 0.45, 1.0) * max(0.0, ripple) * 0.25 * env * smoothstep(0.08, 0.3, r);
  e += vec3(1.0, 0.7, 0.4) * exp(-pow((r - 0.2) / 0.02, 2.0)) * 0.9 * uS;   // Einstein ring
  float core = (1.0 - smoothstep(0.08, 0.2, r)) * 0.85 * uS;
  gl_FragColor = vec4(e, core);
}`;

export class Wells {
  constructor(scene, particles) {
    this.particles = particles;
    this.list = [];
    const geo = new THREE.PlaneGeometry(2, 2);
    this.pool = [];
    for (let i = 0; i < MAX; i++) {
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: { uT: { value: 0 }, uS: { value: 0 } }, vertexShader: vert, fragmentShader: frag,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        depthWrite: false, transparent: true,
      }));
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.pool.push(m);
    }
  }

  add(pos, power) {
    const B = T.blackhole;
    if (this.list.length >= MAX) this.list.shift().mesh.visible = false;
    const mesh = this.pool.find((m) => !m.visible) || this.pool[0];
    mesh.visible = true;
    this.list.push({
      pos: pos.clone(), mesh, t: 0, str: 0,
      life: B.life,
      radius: B.radius + B.radiusPerPower * (power - 1),
      pull: B.pull + B.pullPerPower * (power - 1),
    });
  }

  // Sky lensing: hand the sky shader up to LENSES lenses (wells first, then the nearest
  // black hole crystals) as a direction from the camera and an angular Einstein radius.
  lens(cam, sky, crystals) {
    if (!sky.uLensDir) return;
    let n = 0;
    const put = (pos, size) => {
      if (n >= LENSES) return;
      _a.subVectors(pos, cam);
      const d = _a.length();
      if (d < 0.5) return;
      sky.uLensDir.value[n].copy(_a).divideScalar(d);
      sky.uLensE.value[n] = Math.atan(size / d);
      n++;
    };
    for (const w of this.list) put(w.pos, w.radius * 0.22 * w.str);
    for (const c of crystals.list) if (c.type.name === 'blackhole') put(c.pos, c.radius * 0.45);
    for (let i = n; i < LENSES; i++) sky.uLensE.value[i] = 0;
  }

  update(dt, crystals) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const w = this.list[i];
      w.t += dt;
      const f = w.t / w.life;
      if (f >= 1) { w.mesh.visible = false; this.list.splice(i, 1); continue; }
      const env = Math.min(1, w.t * 4) * (1 - f * f); // snap open, ease out
      const R = w.radius;
      let pulled = 0;
      for (const c of crystals.list) {
        _a.subVectors(w.pos, c.pos);
        const d = _a.length();
        if (d > R || d < 1e-3) continue;
        pulled++;
        _a.divideScalar(d);
        const fall = 1 - d / R;
        const core = 1.2 + c.radius; // don't collapse onto one point: bunch around the core
        const k = d > core ? w.pull * (0.35 + fall) * env : -w.pull * 0.5;
        c.vel.addScaledVector(_a, k * dt);
        c.vel.multiplyScalar(Math.max(0, 1 - dt * 2.5 * env)); // damping = they settle into a cluster
        c.target = null; // stop flying to their old spot
      }
      // The warp grows stronger the more it is pulling in (and fades with the well).
      const target = env * (0.35 + 0.65 * Math.min(1, pulled / 6)) * Math.min(1, 0.3 + w.t / (w.life * 0.4));
      w.str += (target - w.str) * Math.min(1, dt * 3);
      const m = w.mesh;
      m.position.copy(w.pos);
      m.scale.setScalar(R * (0.45 + 0.25 * w.str));
      m.material.uniforms.uT.value = w.t;
      m.material.uniforms.uS.value = w.str;
      const n = Math.round(4 * env);
      for (let k = 0; k < n; k++) {
        const ang = Math.random() * Math.PI * 2, rr = R * (0.5 + Math.random() * 0.5);
        _d.set(Math.cos(ang), (Math.random() - 0.5) * 0.4, Math.sin(ang));
        const x = w.pos.x + _d.x * rr, y = w.pos.y + _d.y * rr, z = w.pos.z + _d.z * rr;
        // inward + tangential = spiral
        const sp = rr * 0.9;
        this.particles.emit(x, y, z, (-_d.x - _d.z * 0.8) * sp, -_d.y * sp, (-_d.z + _d.x * 0.8) * sp,
          k % 2 ? ORANGE : MAGENTA, 0.14, 0.9, 0.6);
      }
    }
  }
}
