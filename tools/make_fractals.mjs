// Bakes real 3D Mandelbulb point clouds for the Mandelbrot crystal's explosion.
// Run offline:  node tools/make_fractals.mjs   ->  public/fractals/bulb0.bin ... bulbN.bin
//
// Each version samples the power-8 Mandelbulb on a voxel grid, keeps the surface
// voxels (inside, with an outside neighbour), and stores a random subset of them.
// Low versions use few iterations and a coarse grid (a soft, blobby bulb); high
// versions use more iterations, a finer grid and more points (crisp, deep detail).
//
// File format (little-endian Int16, 8 per point): x, y, z in [-32767, 32767] for
// [-1.2, 1.2]; trap = 32767 * orbit-trap shade (0..1, drives the colour);
// ao = 32767 * openness (0 deep in a crevice .. 1 fully exposed: baked ambient
// occlusion); nx, ny, nz = surface normal (toward open space) for runtime lighting.
// AO and the normal are what make the bulb's lobes and folds read.
// Points are sorted by distance from the centre so the runtime can bloom them outward.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'fractals');
const POWER = 8;
const EXTENT = 1.2;
const VERSIONS = [
  { grid: 48, iter: 3, points: 1800 },
  { grid: 72, iter: 4, points: 3200 },
  { grid: 104, iter: 6, points: 5000 },
  { grid: 136, iter: 8, points: 8000 },
  { grid: 176, iter: 12, points: 12000 },
];

// Deterministic RNG so rebuilding gives identical files.
let seed = 1234567;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

// Returns -1 if the point escapes (outside), else the orbit-trap shade (inside).
function bulb(cx, cy, cz, maxIter) {
  let x = cx, y = cy, z = cz, trap = 1e9;
  for (let i = 0; i < maxIter; i++) {
    const r = Math.sqrt(x * x + y * y + z * z);
    if (r > 2) return -1;
    trap = Math.min(trap, Math.abs(r - 0.6));
    const theta = Math.acos(r === 0 ? 0 : z / r) * POWER;
    const phi = Math.atan2(y, x) * POWER;
    const zr = Math.pow(r, POWER);
    x = zr * Math.sin(theta) * Math.cos(phi) + cx;
    y = zr * Math.sin(theta) * Math.sin(phi) + cy;
    z = zr * Math.cos(theta) + cz;
  }
  return Math.min(1, trap * 2.2);
}

mkdirSync(OUT, { recursive: true });
VERSIONS.forEach((v, vi) => {
  const n = v.grid, step = (2 * EXTENT) / n;
  const inside = new Float32Array(n * n * n).fill(-1);
  const at = (i, j, k) => (i * n + j) * n + k;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
    inside[at(i, j, k)] = bulb(-EXTENT + (i + 0.5) * step, -EXTENT + (j + 0.5) * step, -EXTENT + (k + 0.5) * step, v.iter);
  }
  // Openness (share of outside voxels in a ball of radius R around a voxel) and the
  // normal (mean direction to those outside voxels).
  const R = Math.max(3, Math.round(n / 16));
  const open = (i, j, k) => {
    let o = 0, t = 0, nx = 0, ny = 0, nz = 0;
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (let c = -R; c <= R; c++) {
      if (a * a + b * b + c * c > R * R) continue;
      const x = i + a, y = j + b, z = k + c;
      t++;
      if (x < 0 || y < 0 || z < 0 || x >= n || y >= n || z >= n || inside[at(x, y, z)] < 0) { o++; nx += a; ny += b; nz += c; }
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    return [o / t, nx / l, ny / l, nz / l];
  };
  const surf = [];
  for (let i = 1; i < n - 1; i++) for (let j = 1; j < n - 1; j++) for (let k = 1; k < n - 1; k++) {
    const s = inside[at(i, j, k)];
    if (s < 0) continue;
    if (inside[at(i - 1, j, k)] < 0 || inside[at(i + 1, j, k)] < 0 || inside[at(i, j - 1, k)] < 0 ||
        inside[at(i, j + 1, k)] < 0 || inside[at(i, j, k - 1)] < 0 || inside[at(i, j, k + 1)] < 0) surf.push([i, j, k, s]);
  }
  // Random subset (Fisher-Yates prefix), jittered inside its voxel.
  const m = Math.min(v.points, surf.length);
  for (let a = 0; a < m; a++) { const b = a + Math.floor(rnd() * (surf.length - a)); [surf[a], surf[b]] = [surf[b], surf[a]]; }
  const pts = surf.slice(0, m).map(([i, j, k, s]) => [
    -EXTENT + (i + rnd()) * step, -EXTENT + (j + rnd()) * step, -EXTENT + (k + rnd()) * step, s,
    ...open(i, j, k), // openness (a flat surface is ~0.5), normal xyz
  ]);
  // Stretch trap and openness per version (5th..95th percentile -> 0..1) so every version
  // spans the full colour/light range.
  for (const col of [3, 4]) {
    const v = pts.map((p) => p[col]).sort((a, b) => a - b);
    const lo = v[Math.floor(m * 0.05)], hi = v[Math.floor(m * 0.95)];
    for (const p of pts) p[col] = Math.max(0, Math.min(1, (p[col] - lo) / (hi - lo || 1)));
  }
  pts.sort((p, q) => (p[0] ** 2 + p[1] ** 2 + p[2] ** 2) - (q[0] ** 2 + q[1] ** 2 + q[2] ** 2));
  const out = new Int16Array(m * 8);
  const q = (x) => Math.round(Math.max(-1, Math.min(1, x / EXTENT)) * 32767);
  const u = (x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767);
  pts.forEach((p, idx) => { out.set([q(p[0]), q(p[1]), q(p[2]), u(p[3]), u(p[4]), u(p[5]), u(p[6]), u(p[7])], idx * 8); });
  writeFileSync(join(OUT, `bulb${vi}.bin`), Buffer.from(out.buffer));
  console.log(`bulb${vi}.bin  grid ${n}  iter ${v.iter}  surface ${surf.length}  points ${m}  ${out.byteLength} bytes`);
});
