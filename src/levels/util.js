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
