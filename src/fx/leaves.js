import * as THREE from 'three';

// Mandelbrot explosion: leaf-shaped quads whose surface is a Mandelbrot zoom
// (seahorse valley) in purple/teal. They unfurl (twist open + grow), hold, fade.
const MAX = 16;
const ITER = 28; // keep low: these can cover the screen on Quest

const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// The leaf IS the Mandelbrot set: its long axis runs from the cardioid (base)
// to the antenna (tip), so the silhouette is the fractal's own outline.
const frag = /* glsl */ `
uniform float uOpen;
uniform float uAlpha;
uniform float uSeed;
uniform float uTime;
varying vec2 vUv;
void main() {
  float y = vUv.y, x = vUv.x - 0.5;
  if (abs(x) > 0.5 * pow(sin(3.14159 * y), 0.5)) discard; // trim the quad corners
  float zoom = mix(1.35, 1.0, uOpen);
  vec2 c = vec2(mix(0.42, -2.05, y), x * 2.5) * zoom;
  vec2 z = vec2(0.0);
  float it = 0.0;
  for (int i = 0; i < ${ITER}; i++) {
    z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c;
    if (dot(z, z) > 16.0) break;
    it += 1.0;
  }
  vec3 col;
  if (it >= float(${ITER})) {
    col = mix(vec3(0.02, 0.45, 0.5), vec3(0.35, 0.02, 0.6), 0.5 + 0.5 * sin(length(z) * 9.0 - uTime * 3.0 + uSeed));
  } else {
    float sm = it + 1.0 - log2(max(1.0, log2(dot(z, z))));
    vec3 pal = mix(vec3(0.5, 0.05, 1.0), vec3(0.0, 1.0, 0.85), 0.5 + 0.5 * sin(sm * 0.8 - uTime * 4.0 + uSeed));
    col = pal * smoothstep(1.5, 8.0, sm) * 1.4; // far outside fades out: the outline is the fractal
  }
  gl_FragColor = vec4(col * uAlpha, 1.0);
}`;

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _tw = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);

export class Leaves {
  constructor(scene) {
    const geo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.items = [];
    for (let i = 0; i < MAX; i++) {
      const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: { uOpen: { value: 0 }, uAlpha: { value: 0 }, uSeed: { value: 0 }, uTime: { value: 0 } },
        vertexShader: vert, fragmentShader: frag,
        blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
      }));
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      scene.add(mesh);
      this.items.push({ mesh, t: -1, dur: 1, size: 1, base: new THREE.Quaternion(), dir: new THREE.Vector3(), center: new THREE.Vector3() });
    }
    this.next = 0;
  }

  add(center, dir, view, size, dur) {
    const it = this.items[this.next];
    this.next = (this.next + 1) % MAX;
    it.t = 0;
    it.dur = dur * 1.8;
    it.size = size;
    it.center.copy(center);
    it.dir.copy(dir);
    _y.copy(dir);
    _z.copy(view).addScaledVector(_y, -view.dot(_y)).normalize();
    _x.crossVectors(_y, _z);
    it.base.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    it.mesh.material.uniforms.uSeed.value = Math.random() * 6.28;
    it.mesh.visible = true;
  }

  update(dt, time) {
    for (const it of this.items) {
      if (it.t < 0) continue;
      it.t += dt;
      const f = it.t / it.dur;
      if (f >= 1) { it.t = -1; it.mesh.visible = false; continue; }
      const open = 1 - Math.pow(1 - Math.min(1, f / 0.5), 3); // ease-out unfurl over the first half
      const m = it.mesh;
      _tw.setFromAxisAngle(Y, (1 - open) * Math.PI * 0.5); // twist open
      _q.copy(it.base).multiply(_tw);
      m.quaternion.copy(_q);
      m.position.copy(it.center).addScaledVector(it.dir, it.size * 0.05 * open);
      m.scale.set(it.size * 0.6 * (0.2 + 0.8 * open), it.size * (0.1 + 0.9 * open), 1);
      const u = m.material.uniforms;
      u.uOpen.value = open;
      u.uAlpha.value = Math.min(1, f * 8) * (1 - THREE.MathUtils.smoothstep(f, 0.65, 1));
      u.uTime.value = time;
    }
  }
}
