import * as THREE from 'three';
import { T } from '../game/tuning.js';
import { registerSamples, playSample } from '../core/audio.js';

// Tempest-2000-style tier callout: big "5 COMBO" text flies at the player,
// drags a trail of ghosts behind it, and burns away with a noise dissolve
// before it gets close enough to block the view. Plus a dreamy voice clip.
const FLY = 0.75; // seconds of flight
const GHOSTS = 6;
const GHOST_LAG = 0.035;

const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const frag = /* glsl */ `
uniform sampler2D uMap;
uniform float uDissolve;
uniform float uAlpha;
uniform vec3 uTint;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec4 t = texture2D(uMap, vUv);
  float n = noise(vUv * vec2(24.0, 6.0));
  float edge = n - uDissolve;
  if (edge < 0.0) discard;
  vec3 c = t.rgb * uTint + vec3(1.0, 0.6, 1.0) * smoothstep(0.08, 0.0, edge) * t.a * 2.0; // hot burning edge
  gl_FragColor = vec4(c * t.a * uAlpha, 1.0);
}`;

function makeTexture(text) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic 900 170px system-ui, sans-serif';
  g.shadowColor = '#ff2bd6';
  g.shadowBlur = 30;
  g.lineWidth = 10;
  g.strokeStyle = '#ff4ff0';
  g.strokeText(text, 512, 132);
  const grd = g.createLinearGradient(0, 40, 0, 220);
  grd.addColorStop(0, '#ffffff');
  grd.addColorStop(0.5, '#9ffcff');
  grd.addColorStop(1, '#ffe25a');
  g.fillStyle = grd;
  g.fillText(text, 512, 132);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const _head = new THREE.Vector3();
const _fwd = new THREE.Vector3();

export class Callout {
  constructor(scene, camera) {
    this.camera = camera;
    this.textures = new Map(T.tiers.map((n) => [n, makeTexture(`${n} COMBO`)]));
    registerSamples(Object.fromEntries(T.tiers.map((n) => [`voice${n}`, `audio/voice/combo_${n}.mp3`])));
    const geo = new THREE.PlaneGeometry(4, 1);
    this.meshes = [];
    for (let i = 0; i <= GHOSTS; i++) {
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: { uMap: { value: null }, uDissolve: { value: 0 }, uAlpha: { value: 1 }, uTint: { value: new THREE.Color() } },
        vertexShader: vert, fragmentShader: frag,
        blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
      }));
      m.visible = false;
      m.renderOrder = 20 - i;
      m.frustumCulled = false;
      scene.add(m);
      this.meshes.push(m);
    }
    // Quiet tier pulse (combo 3): a faint ring that expands around the view.
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1, 64),
      new THREE.MeshBasicMaterial({ color: 0x9ffcff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }),
    );
    this.ring.visible = false;
    this.ring.renderOrder = 21;
    this.ring.frustumCulled = false;
    scene.add(this.ring);
    this.ringT = -1;
    this.t = -1;
    this.from = new THREE.Vector3();
    this.to = new THREE.Vector3();
  }

  show(threshold) {
    if (threshold < 5 && !T.calloutAt3) return this.pulse();
    const tex = this.textures.get(threshold);
    if (!tex) return;
    playSample(`voice${threshold}`, { gain: 0.9 });
    this.camera.getWorldPosition(_head);
    this.camera.getWorldDirection(_fwd);
    _fwd.y = Math.max(-0.2, Math.min(0.4, _fwd.y));
    _fwd.normalize();
    this.from.copy(_head).addScaledVector(_fwd, 16).add(_v(0, 2.5, 0));
    this.to.copy(_head).addScaledVector(_fwd, 2.2).add(_v(0, 0.55, 0)); // ends above the eye line
    this.t = 0;
    this.meshes.forEach((m, i) => {
      m.material.uniforms.uMap.value = tex;
      m.material.uniforms.uTint.value.setHSL((threshold * 0.07 + i * 0.06) % 1, 0.6, 0.75);
    });
  }

  pulse() {
    playSample('tier', { gain: 0.35 });
    this.ringT = 0;
  }

  _updateRing(dt) {
    if (this.ringT < 0) return;
    this.ringT += dt;
    const f = this.ringT / 0.6;
    if (f >= 1) { this.ring.visible = false; this.ringT = -1; return; }
    this.camera.getWorldPosition(_head);
    this.camera.getWorldDirection(_fwd);
    this.ring.position.copy(_head).addScaledVector(_fwd, 3);
    this.ring.lookAt(_head);
    this.ring.scale.setScalar(0.4 + f * 1.6);
    this.ring.material.opacity = 0.35 * (1 - f) * (1 - f);
    this.ring.visible = true;
  }

  update(dt) {
    this._updateRing(dt);
    if (this.t < 0) return;
    this.t += dt;
    this.camera.getWorldPosition(_head);
    let any = false;
    for (let i = 0; i <= GHOSTS; i++) {
      const m = this.meshes[i];
      const lt = this.t - i * GHOST_LAG;
      if (lt < 0 || lt > FLY) { m.visible = false; continue; }
      any = true;
      const f = lt / FLY;
      const e = f * f; // accelerate toward the player
      m.position.lerpVectors(this.from, this.to, e);
      m.scale.setScalar(0.8 + e * 0.6);
      m.lookAt(_head);
      m.visible = true;
      const u = m.material.uniforms;
      u.uDissolve.value = THREE.MathUtils.smoothstep(f, 0.45, 1.0) * 1.05;
      u.uAlpha.value = i === 0 ? 1 : 0.55 * Math.pow(0.7, i);
    }
    if (!any && this.t > FLY) this.t = -1;
  }
}

const _tmp = new THREE.Vector3();
function _v(x, y, z) { return _tmp.set(x, y, z); }
