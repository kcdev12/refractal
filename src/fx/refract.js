import * as THREE from 'three';
import { T } from '../game/tuning.js';

// Screen-space refraction for the shockwaves (the game's namesake effect), only while one is alive.
// Before the main render, the scene is drawn once more into a small render target per eye
// (T.grenade.refractRes of the eye's size, no MSAA, shockwaves hidden); the shockwave shells
// then sample it with their normals bending the lookup, so everything behind them warps like
// light through a lens. In XR each eye camera is rendered separately (XR is switched off for
// that pass so three doesn't swap in the stereo camera); the shell shader picks the eye from
// gl_FragCoord (both eyes sit side by side in the XR framebuffer). This copies nothing out of
// the main framebuffer, so the tiled GPU never has to resolve mid-frame.
const _size = new THREE.Vector2();

export class Refraction {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.targets = [0, 1].map(() => {
      const rt = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, samples: 0 });
      rt.texture.colorSpace = THREE.SRGBColorSpace; // stores exactly what the screen would show
      return rt;
    });
    // Shared by every shockwave shell.
    this.uniforms = {
      uSceneL: { value: this.targets[0].texture },
      uSceneR: { value: this.targets[1].texture },
      uRes: { value: new THREE.Vector2(1, 1) },
      uStereo: { value: 0 },
      uRefract: { value: 0 }, // 0: no scene copy this frame (fallback glow only)
    };
    this.hide = []; // objects hidden during the pass (the shells themselves)
    this.active = false; // set each frame by whoever owns visible shells
    this.extra = false; // another user this frame (the serpent's open jaws)
  }

  _fit(rt, w, h) {
    w = Math.max(4, Math.round(w)); h = Math.max(4, Math.round(h));
    if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
  }

  prepass(camera) {
    const u = this.uniforms;
    const on = (this.active || this.extra) && T.grenade.refraction;
    u.uRefract.value = on ? 1 : 0;
    if (!on) return;
    const r = this.renderer, xr = r.xr, s = T.grenade.refractRes;
    const prevTarget = r.getRenderTarget();
    const vis = this.hide.map((o) => o.visible);
    for (const o of this.hide) o.visible = false;
    r.getDrawingBufferSize(_size);
    u.uRes.value.copy(_size);
    if (xr.enabled && xr.isPresenting) {
      xr.updateCamera(camera);
      const cams = xr.getCamera().cameras;
      u.uStereo.value = cams.length > 1 ? 1 : 0;
      xr.enabled = false;
      cams.forEach((eye, i) => {
        const rt = this.targets[Math.min(i, 1)];
        this._fit(rt, eye.viewport.z * s, eye.viewport.w * s);
        const auto = eye.matrixWorldAutoUpdate;
        eye.matrixWorldAutoUpdate = false; // its world matrix (rig included) is already set
        r.setRenderTarget(rt);
        r.render(this.scene, eye);
        eye.matrixWorldAutoUpdate = auto;
      });
      xr.enabled = true;
    } else {
      u.uStereo.value = 0;
      this._fit(this.targets[0], _size.x * s, _size.y * s);
      r.setRenderTarget(this.targets[0]);
      r.render(this.scene, camera);
    }
    r.setRenderTarget(prevTarget);
    this.hide.forEach((o, i) => { o.visible = vis[i]; });
  }
}
