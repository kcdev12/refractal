import * as THREE from 'three';
import { PAL, gradient } from '../game/palette.js';

// Small "STYLE +2" / "AIR +2" / "AIR STYLE +4" tags that pop up at a style hit, rise and fade.
const POOL = 4, LIFE = 0.9;

function tagTexture(text) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic 900 76px system-ui, sans-serif';
  g.shadowColor = '#ffffff';
  g.shadowBlur = 18;
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(255,255,255,0.6)';
  g.strokeText(text, 256, 66);
  g.fillStyle = '#ffffff';
  g.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const _cam = new THREE.Vector3();

export class StyleTags {
  constructor(scene, camera) {
    this.camera = camera;
    this.textures = new Map();
    this.tags = [];
    for (let i = 0; i < POOL; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true }));
      s.renderOrder = 24;
      s.visible = false;
      scene.add(s);
      this.tags.push({ s, t: -1, base: new THREE.Vector3() });
    }
    this.next = 0;
  }

  // kind: 'cross' | 'back' | 'hip' | null, air: bool, gain: combo added.
  show(pos, kind, air, gain) {
    this.showText(pos, `${air ? 'AIR ' : ''}${kind ? 'STYLE ' : ''}+${gain}`, kind && air ? 1 : air ? 0 : 0.5);
  }

  // Any small tag at a point (e.g. "+50 BONUS"); tint along the palette's bullet gradient.
  showText(pos, text, tint = 0.5) {
    let tex = this.textures.get(text);
    if (!tex) this.textures.set(text, (tex = tagTexture(text)));
    const tag = this.tags[this.next];
    this.next = (this.next + 1) % POOL;
    tag.s.material.map = tex;
    tag.s.material.needsUpdate = true;
    gradient(PAL.cur.bullet, tint, tag.s.material.color);
    tag.base.copy(pos);
    tag.t = 0;
  }

  update(dt) {
    this.camera.getWorldPosition(_cam);
    for (const tag of this.tags) {
      if (tag.t < 0) continue;
      tag.t += dt;
      const f = tag.t / LIFE;
      if (f >= 1) { tag.t = -1; tag.s.visible = false; continue; }
      tag.s.visible = true;
      // Pulled toward you a little so it doesn't hide inside the explosion, rising as it fades.
      tag.s.position.lerpVectors(tag.base, _cam, 0.25).y += 0.25 + f * 0.6;
      const d = tag.s.position.distanceTo(_cam);
      const pop = f < 0.15 ? 0.6 + 0.4 * (f / 0.15) * 1.2 : 1.08 - (f - 0.15) * 0.1;
      tag.s.scale.set(d * 0.28 * pop, d * 0.07 * pop, 1);
      tag.s.material.opacity = 1 - Math.max(0, (f - 0.55) / 0.45);
    }
  }
}
