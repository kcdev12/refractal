import * as THREE from 'three';
import { makeStreaks } from './warpdeck.js';

// Warp tunnel between levels: streaking light rushing past, an opaque tunnel
// wall of stretched light bands (in the next level's colours, no rainbow), and a
// white flash used to hide the swap of level environments.
const wallVert = /* glsl */ `
varying vec3 vP;
void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const wallFrag = /* glsl */ `
uniform float uTime, uSpeed, uI;
uniform vec3 uA, uB;
varying vec3 vP;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  float a = atan(vP.y, vP.x) / 6.2832;
  float z = vP.z * 0.01 + uTime * uSpeed * 0.004;
  float n = noise(vec2(a * 48.0, z * 2.0)) * 0.6 + noise(vec2(a * 140.0, z * 5.0)) * 0.4;
  float bands = pow(n, 3.0) * 2.2;
  float depth = smoothstep(-350.0, -60.0, vP.z) * (1.0 - smoothstep(60.0, 300.0, vP.z)); // fade ahead/behind
  vec3 c = mix(uA, uB, noise(vec2(a * 6.0, z * 0.5))) * bands * depth;
  c += vec3(1.0) * smoothstep(0.8, 1.0, n) * 0.6 * depth;
  gl_FragColor = vec4(c * uI + vec3(0.003, 0.003, 0.01), 1.0);
}`;

export class Tunnel {
  constructor(scene) {
    this.group = new THREE.Group();
    this.wall = new THREE.Mesh(new THREE.CylinderGeometry(45, 45, 700, 48, 1, true).rotateX(Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uSpeed: { value: 0 }, uI: { value: 0 }, uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() } },
        vertexShader: wallVert, fragmentShader: wallFrag, side: THREE.BackSide,
      }));
    this.wall.renderOrder = -10;
    this.streaks = makeStreaks(1400, 1.5, 40, 0xffffff, 9);
    this.streaks.material.uniforms.uSpeed.value = 0;
    this.group.add(this.wall, this.streaks);
    this.group.visible = false;
    scene.add(this.group);
    // Full-view flash (a small sphere around the camera, drawn on top of everything).
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 8), new THREE.MeshBasicMaterial({
      color: 0xffffff, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false,
    }));
    this.flash.renderOrder = 1000;
    this.flash.visible = false;
    this.flash.frustumCulled = false;
    scene.add(this.flash);
    this.t = 0;
  }

  // colors: [a, b, streak] from the next level's palette.
  show(on, colors) {
    this.group.visible = on;
    if (colors) {
      const u = this.wall.material.uniforms;
      u.uA.value.copy(colors[0]);
      u.uB.value.copy(colors[1]);
      this.streaks.material.uniforms.uColor.value.copy(colors[2]).lerp(new THREE.Color(1, 1, 1), 0.5);
    }
  }

  setFlash(a) {
    this.flash.material.opacity = a;
    this.flash.visible = a > 0.001;
  }

  // speed 0..1 (hyperspace when 1), camera world position.
  update(dt, cam, speed) {
    this.t += dt;
    this.group.position.copy(cam);
    this.flash.position.copy(cam);
    const u = this.wall.material.uniforms;
    u.uTime.value = this.t;
    u.uSpeed.value = 900 * speed;
    u.uI.value = 0.25 + 0.75 * speed;
    const s = this.streaks.material.uniforms;
    s.uTime.value = this.t;
    s.uSpeed.value = 30 + 900 * speed * speed;
    s.uLen.value = 2 + 160 * speed * speed;
  }
}
