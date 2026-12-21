import * as THREE from 'three';
import { T } from '../game/tuning.js';

// Gravity well opened by shooting a black hole. Pulls crystals in range toward
// its centre and damps their motion so they bunch up into a tight cluster
// (ready for one shot to set them all off). Destroys nothing. Radius and pull
// grow with the explosion power (combo tier).
const MAX = 6;
const _a = new THREE.Vector3();
const _d = new THREE.Vector3();
const ORANGE = new THREE.Color(1, 0.55, 0.15);
const MAGENTA = new THREE.Color(0.9, 0.2, 0.8);

const vert = /* glsl */ `
varying vec3 vN; varying vec3 vV;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const frag = /* glsl */ `
uniform float uAlpha;
varying vec3 vN; varying vec3 vV;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), vV));
  vec3 c = mix(vec3(1.0, 0.5, 0.15), vec3(0.8, 0.2, 1.0), f) * pow(f, 2.5) * 1.6;
  gl_FragColor = vec4(c * uAlpha, 1.0);
}`;

export class Wells {
  constructor(scene, particles) {
    this.particles = particles;
    this.list = [];
    const geo = new THREE.IcosahedronGeometry(1, 3);
    this.pool = [];
    for (let i = 0; i < MAX; i++) {
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: { uAlpha: { value: 0 } }, vertexShader: vert, fragmentShader: frag,
        blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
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
      pos: pos.clone(), mesh, t: 0,
      life: B.life,
      radius: B.radius + B.radiusPerPower * (power - 1),
      pull: B.pull + B.pullPerPower * (power - 1),
    });
  }

  update(dt, crystals) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const w = this.list[i];
      w.t += dt;
      const f = w.t / w.life;
      if (f >= 1) { w.mesh.visible = false; this.list.splice(i, 1); continue; }
      const env = Math.min(1, w.t * 4) * (1 - f * f); // snap open, ease out
      const R = w.radius;
      for (const c of crystals.list) {
        _a.subVectors(w.pos, c.pos);
        const d = _a.length();
        if (d > R || d < 1e-3) continue;
        _a.divideScalar(d);
        const fall = 1 - d / R;
        const core = 1.2 + c.radius; // don't collapse onto one point: bunch around the core
        const k = d > core ? w.pull * (0.35 + fall) * env : -w.pull * 0.5;
        c.vel.addScaledVector(_a, k * dt);
        c.vel.multiplyScalar(Math.max(0, 1 - dt * 2.5 * env)); // damping = they settle into a cluster
        c.target = null; // stop flying to their old spot
      }
      // Visual: a hot lens shell that pulses, plus motes spiralling in.
      const m = w.mesh;
      m.position.copy(w.pos);
      m.scale.setScalar((0.8 + 0.15 * Math.sin(w.t * 9)) * (1 + R * 0.06) * env);
      m.material.uniforms.uAlpha.value = env;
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
