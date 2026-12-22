import * as THREE from 'three';
import { PAL, gradient } from '../game/palette.js';

// Shockwave shells: a sphere that blooms out from the blast, pulsing, with ripples running out
// across it. Where refraction is on (refract.js) the shell bends the scene behind it like a lens
// (clear, rippling distortion); the rim also carries a faint glow in the level's palette.
// A ground pulse is the same shell squashed into a low dome that spreads along the ground.
const vert = /* glsl */ `
varying vec3 vN; varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const frag = /* glsl */ `
uniform sampler2D uSceneL; uniform sampler2D uSceneR;
uniform vec2 uRes; uniform float uStereo; uniform float uRefract;
uniform float uLife; uniform float uAmp; uniform float uTime; uniform vec3 uTint; uniform float uInside;
varying vec3 vN; varying vec3 vV;
// The scene copy is an sRGB texture (decoded to linear on read): encode it back to screen values.
vec3 toScreen(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec3 n = normalize(vN);
  float facing = abs(dot(n, normalize(vV)));
  float rim = 1.0 - facing; // 0 facing you, 1 at the silhouette
  // Ripples running outward over the shell, and a pulse in strength.
  float ripple = sin(rim * 22.0 - uTime * 26.0) * 0.5 + 0.5;
  float pulse = 0.75 + 0.25 * sin(uTime * 15.0);
  float fade = (1.0 - smoothstep(0.55, 1.0, uLife)) * smoothstep(0.0, 0.06, uLife);
  float shell = mix(0.35 + 0.65 * smoothstep(0.0, 0.9, rim), 0.45, uInside); // strongest toward the rim, like a lens
  float k = uAmp * fade * pulse * shell * (0.45 + 0.55 * ripple);
  vec2 off = n.xy * k;
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 eu = uStereo > 0.5 ? vec2(fract(uv.x * 2.0), uv.y) : uv;
  off *= smoothstep(0.0, 0.1, min(min(eu.x, 1.0 - eu.x), min(eu.y, 1.0 - eu.y))); // no smears at the edges
  vec3 col;
  if (uRefract > 0.5) {
    if (uStereo > 0.5) {
      bool right = uv.x >= 0.5;
      vec2 e = vec2(fract(uv.x * 2.0), uv.y) - off;
      e = clamp(e, vec2(0.002), vec2(0.998));
      col = right ? texture2D(uSceneR, e).rgb : texture2D(uSceneL, e).rgb;
    } else {
      col = texture2D(uSceneL, clamp(uv - off, vec2(0.002), vec2(0.998))).rgb;
    }
    col = toScreen(col);
    col += uTint * pow(rim, 3.0) * 0.35 * fade * ripple; // faint palette glint on the edge
    float a = smoothstep(0.0, 0.08, k) * fade;
    gl_FragColor = vec4(col * a, a); // premultiplied: blends the bent view over the scene
  } else {
    // No scene copy (refraction off): a thin glowing rippling shell instead.
    float a = pow(rim, 2.5) * fade * (0.35 + 0.65 * ripple) * 0.6;
    gl_FragColor = vec4(uTint * a, 0.0); // premultiplied with alpha 0 = additive
  }
}`;

const POOL = 4;

export class Shockwaves {
  constructor(scene, refraction) {
    this.refraction = refraction;
    const geo = new THREE.IcosahedronGeometry(1, 3);
    this.list = [];
    for (let i = 0; i < POOL; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          ...refraction.uniforms,
          uLife: { value: 0 }, uAmp: { value: 0.05 }, uTime: { value: 0 }, uTint: { value: new THREE.Color() }, uInside: { value: 0 },
        },
        vertexShader: vert, fragmentShader: frag,
        transparent: true, depthWrite: false,
        // Premultiplied: the refracted colour blends over the scene by alpha; the fallback (alpha 0) adds.
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      m.renderOrder = 8;
      m.frustumCulled = false;
      scene.add(m);
      refraction.hide.push(m);
      this.list.push({ m, t: -1 });
    }
    this.next = 0;
  }

  // pos: centre. radius: final size (m). time: s to full size. ground: a low dome along the ground.
  spawn(pos, radius, { time = 0.9, ground = false, amp = 0.06, tint = 1 } = {}) {
    // Re-use the oldest shell when all are busy.
    let w = this.list.find((x) => x.t < 0);
    if (!w) { w = this.list[this.next]; this.next = (this.next + 1) % POOL; }
    Object.assign(w, { t: 0, pos: pos.clone(), radius, time, ground, amp, r: 0 });
    gradient(PAL.cur.bullet, tint, w.m.material.uniforms.uTint.value);
    return w;
  }

  // Current front radius of a wave (m), 0..radius, easing out like a blast front.
  static front(w) {
    const f = Math.min(1, w.t / w.time);
    return w.radius * (1 - Math.pow(1 - f, 2.2));
  }

  update(dt, camPos) {
    let any = false;
    for (const w of this.list) {
      if (w.t < 0) continue;
      w.t += dt;
      const life = w.t / (w.time * 1.35); // lingers a little past full size while it fades
      if (life >= 1) { w.t = -1; w.m.visible = false; continue; }
      any = true;
      const r = Shockwaves.front(w) * (1 + 0.04 * Math.sin(w.t * 30)); // pulsing
      w.r = r;
      const m = w.m;
      m.visible = true;
      m.position.copy(w.pos);
      m.scale.set(r, w.ground ? r * 0.22 : r, r);
      const dx = camPos.x - w.pos.x, dy = (camPos.y - w.pos.y) / (w.ground ? 0.22 : 1), dz = camPos.z - w.pos.z;
      const inside = dx * dx + dy * dy + dz * dz < r * r; // (ellipsoid for the ground dome)
      m.material.side = inside ? THREE.BackSide : THREE.FrontSide;
      const u = m.material.uniforms;
      u.uLife.value = life;
      u.uTime.value = w.t;
      u.uAmp.value = w.amp;
      u.uInside.value = inside ? 1 : 0;
    }
    this.refraction.active = any;
    return any;
  }

  clear() { for (const w of this.list) { w.t = -1; w.m.visible = false; } this.refraction.active = false; }
}
