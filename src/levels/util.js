import * as THREE from 'three';

// Free everything a level built (geometries, materials, textures) so only one
// level's assets are in memory at a time.
export function disposeTree(root) {
  root.traverse((o) => {
    o.geometry?.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
      if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u.value && u.value.isTexture) u.value.dispose();
      m.dispose();
    }
  });
  root.removeFromParent();
}

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// Flat shading baked into vertex colours (MeshBasic = cheapest on Quest): one
// colour per face from a key light, a fill light and ambient.
export function flatShade(geo, color, { key = new THREE.Vector3(0.4, 0.8, 0.3), fill = new THREE.Vector3(-0.5, -0.2, -0.6), keyCol = new THREE.Color(1, 1, 1), fillCol = new THREE.Color(0.25, 0.3, 0.45), ambient = 0.22 } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal;
  const col = new Float32Array(p.count * 3);
  const k = key.clone().normalize(), f = fill.clone().normalize();
  const c = new THREE.Color(), nn = new THREE.Vector3(), base = new THREE.Color(color);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    // face normal
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); d.fromBufferAttribute(p, i + 2);
    nn.subVectors(d, b).cross(a.sub(b)).normalize();
    if (nn.lengthSq() === 0) nn.fromBufferAttribute(n, i);
    c.setRGB(ambient, ambient, ambient)
      .add(keyCol.clone().multiplyScalar(Math.max(0, nn.dot(k))))
      .add(fillCol.clone().multiplyScalar(Math.max(0, nn.dot(f))))
      .multiply(base);
    for (let j = 0; j < 3; j++) col.set([c.r, c.g, c.b], (i + j) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// Merge non-indexed geometries that share the same attributes.
export function merge(geos) {
  const names = Object.keys(geos[0].attributes);
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const size = geos[0].attributes[name].itemSize;
    let count = 0;
    for (const g of geos) count += g.attributes[name].count;
    const arr = new Float32Array(count * size);
    let o = 0;
    for (const g of geos) { arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  out.computeBoundingSphere();
  return out;
}

// Low-poly model kit: collects flat-shaded, vertex-coloured triangles (lit by a fixed key +
// fill light, baked) into one geometry, so a detailed model is still a single draw call
// with MeshBasicMaterial. Parts are placed with a position and optional rotation.
const _ka = new THREE.Vector3(), _kb = new THREE.Vector3(), _kc = new THREE.Vector3(), _kn = new THREE.Vector3();
const _kcol = new THREE.Color(), _kbase = new THREE.Color();
const _km = new THREE.Matrix4(), _kq = new THREE.Quaternion(), _ke = new THREE.Euler(), _ks = new THREE.Vector3(1, 1, 1);
export class Kit {
  constructor({ key = new THREE.Vector3(0.5, 0.7, 0.4), fill = new THREE.Vector3(-0.5, -0.2, -0.6), fillCol = new THREE.Color(0.25, 0.3, 0.45), ambient = 0.22 } = {}) {
    this.key = key.clone().normalize();
    this.fill = fill.clone().normalize();
    this.fillCol = fillCol;
    this.ambient = ambient;
    this.pos = [];
    this.col = [];
  }
  // One triangle. glow: unlit (lights, engine nozzles).
  tri(a, b, c, color, glow = false) {
    _kbase.set(color);
    if (glow) _kcol.copy(_kbase);
    else {
      _kn.subVectors(c, b).cross(_ka.subVectors(a, b)).normalize();
      const k = Math.max(0, _kn.dot(this.key)), f = Math.max(0, _kn.dot(this.fill));
      _kcol.setRGB(this.ambient + k + this.fillCol.r * f, this.ambient + k + this.fillCol.g * f, this.ambient + k + this.fillCol.b * f).multiply(_kbase);
    }
    for (const p of [a, b, c]) { this.pos.push(p.x, p.y, p.z); this.col.push(_kcol.r, _kcol.g, _kcol.b); }
  }
  quad(a, b, c, d, color, glow) { this.tri(a, b, c, color, glow); this.tri(a, c, d, color, glow); }
  // Any three.js geometry, transformed: pos [x,y,z], rot [x,y,z] (radians), scale [x,y,z].
  geo(g, color, pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1], glow = false) {
    const ng = g.index ? g.toNonIndexed() : g;
    _km.compose(_ka.set(...pos), _kq.setFromEuler(_ke.set(...rot)), _ks.set(...scl));
    const p = ng.attributes.position;
    for (let i = 0; i < p.count; i += 3) {
      _ka.fromBufferAttribute(p, i).applyMatrix4(_km);
      _kb.fromBufferAttribute(p, i + 1).applyMatrix4(_km);
      _kc.fromBufferAttribute(p, i + 2).applyMatrix4(_km);
      this.tri(_ka.clone(), _kb.clone(), _kc.clone(), color, glow);
    }
    g.dispose();
    if (ng !== g) ng.dispose();
    return this;
  }
  box(w, h, d, pos, color, rot, glow) { return this.geo(new THREE.BoxGeometry(w, h, d), color, pos, rot, undefined, glow); }
  // Cylinder along an axis ('x', 'y' or 'z').
  cyl(rTop, rBot, len, seg, pos, color, axis = 'y', glow) {
    const rot = axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0];
    return this.geo(new THREE.CylinderGeometry(rTop, rBot, len, seg), color, pos, rot, undefined, glow);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}
