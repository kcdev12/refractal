import * as THREE from 'three';
import { T } from '../game/tuning.js';

// Head-locked status, upper right of the view: score, plus a heart icon with health.
// VR: a small canvas panel parented to the camera. Desktop: a DOM box (#status).
// Also owns the red damage vignette.
function heartPath(g, x, y, s) {
  g.beginPath();
  g.moveTo(x, y + s * 0.3);
  g.bezierCurveTo(x, y, x - s * 0.5, y - s * 0.05, x - s * 0.5, y + s * 0.3);
  g.bezierCurveTo(x - s * 0.5, y + s * 0.6, x - s * 0.1, y + s * 0.75, x, y + s);
  g.bezierCurveTo(x + s * 0.1, y + s * 0.75, x + s * 0.5, y + s * 0.6, x + s * 0.5, y + s * 0.3);
  g.bezierCurveTo(x + s * 0.5, y - s * 0.05, x, y, x, y + s * 0.3);
  g.closePath();
}

const vignetteFrag = /* glsl */ `
uniform float uAmount;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 1.6;
  float a = smoothstep(0.35, 1.0, d) * uAmount;
  gl_FragColor = vec4(vec3(1.0, 0.05, 0.05) * a, 1.0);
}`;

export class Status {
  constructor(camera, renderer) {
    this.renderer = renderer;
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 160;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.panel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.32, 0.1),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false }),
    );
    this.panel.position.set(0.3, 0.24, -1); // upper right of the view, ~1 m away
    this.panel.rotation.y = -0.25;
    this.panel.renderOrder = 30;
    camera.add(this.panel);

    this.vignette = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: { uAmount: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: vignetteFrag,
        blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true,
      }),
    );
    this.vignette.position.z = -0.5;
    this.vignette.renderOrder = 31;
    this.vignette.visible = false;
    camera.add(this.vignette);
    this.hurt = 0;

    this.dom = document.createElement('div');
    this.dom.id = 'status';
    document.body.appendChild(this.dom);
    this.last = '';
  }

  damage(light = false) { this.hurt = Math.max(this.hurt, light ? 0.35 : 1); }

  update(dt, game, t) {
    const vr = this.renderer.xr.isPresenting;
    this.panel.visible = vr;
    this.hurt = Math.max(0, this.hurt - dt * 1.5);
    this.vignette.visible = this.hurt > 0;
    this.vignette.material.uniforms.uAmount.value = this.hurt;
    const low = game.health <= T.health.max * 0.25;
    const beat = low ? 1 + 0.12 * Math.max(0, Math.sin(t * 7)) : 1;
    this.panel.scale.setScalar(beat);

    const fuel = Math.round((game.player.fuel ?? 1) * 50) / 50;
    const key = `${game.health}|${game.score}|${fuel}|${T.fuel.enabled}`;
    this.since = (this.since || 0) + dt;
    if (key === this.last || this.since < 0.1) return; // redraw at most 10x/s (texture upload)
    this.since = 0;
    this.last = key;
    const g = this.ctx;
    g.clearRect(0, 0, 512, 160);
    g.fillStyle = 'rgba(10,0,30,0.55)';
    g.beginPath();
    g.roundRect(4, 4, 504, 152, 24);
    g.fill();
    heartPath(g, 80, 30, 100);
    g.fillStyle = low ? '#ff2040' : '#ff4f8a';
    g.shadowColor = '#ff2060';
    g.shadowBlur = 18;
    g.fill();
    g.shadowBlur = 0;
    g.fillStyle = '#fff';
    g.font = 'bold 84px system-ui, sans-serif';
    g.textBaseline = 'middle';
    g.fillText(`${game.health}`, 150, 84);
    g.textAlign = 'right';
    g.fillStyle = '#9ff';
    g.font = 'bold 30px system-ui, sans-serif';
    g.fillText('SCORE', 488, 46);
    g.fillStyle = '#ffe36b';
    g.font = 'bold 64px system-ui, sans-serif';
    g.fillText(`${game.score}`, 488, 104, 250);
    g.textAlign = 'left';
    if (T.fuel.enabled) { // flying fuel bar along the bottom
      g.fillStyle = 'rgba(255,180,60,0.18)';
      g.fillRect(150, 134, 338, 12);
      g.fillStyle = fuel < 0.2 ? '#ff5a3a' : '#ffb43a';
      g.shadowColor = '#ffb43a'; g.shadowBlur = 10;
      g.fillRect(150, 134, 338 * fuel, 12);
      g.shadowBlur = 0;
      g.fillStyle = '#ffd890';
      g.font = 'bold 20px system-ui, sans-serif';
      g.textBaseline = 'middle';
      g.fillText('FUEL', 92, 141);
    }
    this.tex.needsUpdate = true;
    this.dom.innerHTML = `<div class="score">SCORE <b>${game.score}</b></div><span class="heart${low ? ' low' : ''}">&#10084;</span> ${game.health}`
      + (T.fuel.enabled ? `<div class="fuel">FUEL <i style="display:inline-block;width:120px;height:10px;border:1px solid #ffb43a;vertical-align:middle"><i style="display:block;height:100%;width:${Math.round(fuel * 100)}%;background:${fuel < 0.2 ? '#ff5a3a' : '#ffb43a'}"></i></i></div>` : '');
  }
}
