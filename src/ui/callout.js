import * as THREE from 'three';
import { registerSamples, playSample } from '../core/audio.js';

// Voice sprite (scripts/make_voice.sh): fixed 3 s slots, "N combo" for each COMBO_CALLS entry,
// then "N chain reaction" for each CHAIN_CALLS entry.
export const COMBO_CALLS = [5, 10, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200];
export const CHAIN_CALLS = Array.from({ length: 20 }, (_, i) => (i + 1) * 5);
// Then the spoken lines (scripts/make_voice.sh has the same order).
const LINE_SLOT = COMBO_CALLS.length + CHAIN_CALLS.length;
export const LINES = { stageCleared: LINE_SLOT, prepareForWarp: LINE_SLOT + 1, victory: LINE_SLOT + 2, gameOver: LINE_SLOT + 3, newHighScore: LINE_SLOT + 4 };
const SLOT = 3;

// Tempest-2000-style combo callout: big "COMBO 7" text flies at the player,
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
  g.strokeText(text, 512, 132, 980);
  const grd = g.createLinearGradient(0, 40, 0, 220);
  grd.addColorStop(0, '#ffffff');
  grd.addColorStop(0.5, '#9ffcff');
  grd.addColorStop(1, '#ffe25a');
  g.fillStyle = grd;
  g.fillText(text, 512, 132, 980); // long lines squeeze to fit
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const _head = new THREE.Vector3();
const _fwd = new THREE.Vector3();

export class Callout {
  constructor(scene, camera) {
    this.camera = camera;
    this.textures = new Map(); // made on demand, cached
    this.tint = new THREE.Color(0.75, 0.95, 1);
    registerSamples({ callouts: `${import.meta.env.BASE_URL}audio/voice/callouts.ogg` });
    this.queue = [];
    this.voiceT = 0;
    this.chain = new ChainText(scene);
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
    this.t = -1;
    this.from = new THREE.Vector3();
    this.to = new THREE.Vector3();
  }

  // A gun's combo hit a callout tier: "5 COMBO" flies in, with the voice.
  showCombo(n) {
    const i = COMBO_CALLS.indexOf(n);
    if (i >= 0) this._say(i, n);
    this.showText(`${n} COMBO`);
  }

  // One shot's chain reaction reached tier n (5, 10, ... 100).
  showChain(n) {
    const i = CHAIN_CALLS.indexOf(n);
    if (i >= 0) this._say(COMBO_CALLS.length + i, 1000 + n);
    this.chain.show(n, this.camera);
  }

  // A spoken line ("Stage cleared", "Prepare for warp speed"...): it cuts the queue, unless `after`
  // (then it waits for the line in front of it).
  say(line, { gap = 2.2, after = false } = {}) {
    if (!after) this.queue.length = 0;
    this.queue.push({ slot: LINES[line], rank: 1e6 - this.queue.length, gap });
  }
  prepareForWarp() {
    this.say('prepareForWarp');
    this.showText('PREPARE FOR WARP SPEED');
  }

  // Voices never talk over each other: one plays, the next waits (the queue keeps the two biggest).
  _say(slot, rank) {
    this.queue.push({ slot, rank });
    this.queue.sort((x, y) => y.rank - x.rank);
    this.queue.length = Math.min(this.queue.length, 2);
  }
  _voice(dt) {
    this.voiceT -= dt;
    if (this.voiceT > 0 || !this.queue.length) return;
    const v = this.queue.shift();
    if (playSample('callouts', { gain: 0.9, offset: v.slot * SLOT, duration: SLOT })) this.voiceT = v.gap || 1.9;
  }

  // Any flying text (no voice), e.g. "LEVEL CLEAR".
  showText(text) {
    let tex = this.textures.get(text);
    if (!tex) this.textures.set(text, (tex = makeTexture(text)));
    this.camera.getWorldPosition(_head);
    this.camera.getWorldDirection(_fwd);
    _fwd.y = Math.max(-0.2, Math.min(0.4, _fwd.y));
    _fwd.normalize();
    this.from.copy(_head).addScaledVector(_fwd, 16).add(_v(0, 2.5, 0));
    this.to.copy(_head).addScaledVector(_fwd, 2.2).add(_v(0, 0.55, 0)); // ends above the eye line
    this.t = 0;
    this.meshes.forEach((m, i) => {
      m.material.uniforms.uMap.value = tex;
      m.material.uniforms.uTint.value.copy(this.tint).multiplyScalar(Math.pow(0.85, i));
    });
  }

  update(dt) {
    this._voice(dt);
    this.chain.update(dt, this.camera);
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

// ---------- chain reaction text ----------
// "CHAIN REACTION" + the tier number flies onto the screen high above the eye line,
// hangs for a moment, then sinks and dissolves. Bigger chains: bigger text, and the
// colour heats up from cool blue (5) through magenta and orange to white-gold (100).
const HEAT = [[0, '#4aa8ff'], [0.3, '#a060ff'], [0.55, '#ff4f8a'], [0.78, '#ff9a3a'], [1, '#fff4c8']];
function heat(f) {
  const c = new THREE.Color(), a = new THREE.Color(), b = new THREE.Color();
  for (let i = 1; i < HEAT.length; i++) {
    if (f <= HEAT[i][0]) {
      const k = (f - HEAT[i - 1][0]) / (HEAT[i][0] - HEAT[i - 1][0]);
      return c.copy(a.set(HEAT[i - 1][1])).lerp(b.set(HEAT[i][1]), k);
    }
  }
  return c.set(HEAT[HEAT.length - 1][1]);
}
function chainTexture(n) {
  const f = (n - 5) / 95, col = heat(f), glow = heat(Math.min(1, f + 0.2));
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 320;
  const g = c.getContext('2d');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = '#' + glow.getHexString();
  g.shadowBlur = 24 + f * 30;
  g.fillStyle = '#' + col.getHexString();
  g.font = 'italic 900 190px system-ui, sans-serif';
  g.fillText(`${n}`, 512, 115);
  g.font = 'italic 800 92px system-ui, sans-serif';
  g.fillText('CHAIN REACTION', 512, 245);
  if (f > 0.6) { // white-hot core on the big ones
    g.shadowBlur = 0;
    g.globalAlpha = (f - 0.6) * 1.5;
    g.fillStyle = '#ffffff';
    g.font = 'italic 900 190px system-ui, sans-serif';
    g.fillText(`${n}`, 512, 115);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const CH_IN = 0.45, CH_HOLD = 0.7, CH_OUT = 0.9;
class ChainText {
  constructor(scene) {
    this.textures = new Map();
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1), new THREE.ShaderMaterial({
      uniforms: { uMap: { value: null }, uDissolve: { value: 0 }, uAlpha: { value: 1 }, uTint: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: vert, fragmentShader: frag,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
    }));
    this.mesh.visible = false;
    this.mesh.renderOrder = 22;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.t = -1;
    this.from = new THREE.Vector3();
    this.to = new THREE.Vector3();
    this.size = 1;
  }
  show(n, camera) {
    let tex = this.textures.get(n);
    if (!tex) this.textures.set(n, (tex = chainTexture(n)));
    this.mesh.material.uniforms.uMap.value = tex;
    camera.getWorldPosition(_head);
    camera.getWorldDirection(_fwd);
    _fwd.y = 0;
    if (_fwd.lengthSq() < 1e-4) _fwd.set(0, 0, -1);
    _fwd.normalize();
    const f = (n - 5) / 95;
    this.size = 1 + f * 1.4; // bigger chains, bigger text
    // Rests 8 m out and well above the eye line (~17 degrees up), so the play field stays clear.
    this.to.copy(_head).addScaledVector(_fwd, 8).add(_v(0, 2.4 + this.size * 0.3, 0));
    this.from.copy(this.to).addScaledVector(_fwd, 14).add(_v(0, 3, 0));
    this.t = 0;
  }
  update(dt, camera) {
    if (this.t < 0) return;
    this.t += dt;
    const m = this.mesh, u = m.material.uniforms, t = this.t;
    if (t > CH_IN + CH_HOLD + CH_OUT) { this.t = -1; m.visible = false; return; }
    m.visible = true;
    camera.getWorldPosition(_head);
    if (t < CH_IN) { // fly on
      const k = 1 - Math.pow(1 - t / CH_IN, 3);
      m.position.lerpVectors(this.from, this.to, k);
      m.scale.setScalar(this.size * (0.6 + 0.4 * k));
      u.uDissolve.value = 0;
      u.uAlpha.value = k;
    } else { // hold, then sink and dissolve
      const k = Math.max(0, (t - CH_IN - CH_HOLD) / CH_OUT);
      m.position.copy(this.to).add(_v(0, -k * k * 1.6, 0));
      m.scale.setScalar(this.size * (1 + 0.06 * Math.sin(t * 9) * (1 - k)));
      u.uDissolve.value = k * 1.05;
      u.uAlpha.value = 1 - k * 0.5;
    }
    m.lookAt(_head);
  }
}
