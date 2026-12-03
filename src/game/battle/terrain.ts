import * as THREE from 'three';

/** Small deterministic value-noise helpers, so every client builds the same island. */
function hash(x: number, z: number, seed: number) {
  let h = (x * 374761393 + z * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
function vnoise(x: number, z: number, seed: number) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash(xi, zi, seed);
  const b = hash(xi + 1, zi, seed);
  const c = hash(xi, zi + 1, seed);
  const d = hash(xi + 1, zi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x: number, z: number, seed = 1, oct = 4) {
  let s = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    s += (vnoise(x * f, z * f, seed + i * 17) * 2 - 1) * amp;
    f *= 2.03;
    amp *= 0.5;
  }
  return s;
}
export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Seeded RNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A height field sampled on a regular grid. `height()` interpolates over the same two
 * triangles per cell that the mesh draws, so feet and bullets meet the ground exactly.
 */
export class Terrain {
  readonly n: number;
  readonly cell: number;
  readonly heights: Float32Array;
  constructor(
    readonly half: number,
    cell: number,
    fn: (x: number, z: number) => number,
  ) {
    this.n = Math.round((half * 2) / cell);
    this.cell = (half * 2) / this.n;
    const n1 = this.n + 1;
    this.heights = new Float32Array(n1 * n1);
    for (let j = 0; j <= this.n; j++)
      for (let i = 0; i <= this.n; i++) this.heights[j * n1 + i] = fn(-half + i * this.cell, -half + j * this.cell);
  }

  private h(i: number, j: number) {
    const n = this.n;
    i = Math.max(0, Math.min(n, i));
    j = Math.max(0, Math.min(n, j));
    return this.heights[j * (n + 1) + i];
  }

  height = (x: number, z: number) => {
    const gx = (x + this.half) / this.cell;
    const gz = (z + this.half) / this.cell;
    const i = Math.max(0, Math.min(this.n - 1, Math.floor(gx)));
    const j = Math.max(0, Math.min(this.n - 1, Math.floor(gz)));
    const fx = Math.min(1, Math.max(0, gx - i));
    const fz = Math.min(1, Math.max(0, gz - j));
    const h00 = this.h(i, j);
    const h10 = this.h(i + 1, j);
    const h01 = this.h(i, j + 1);
    const h11 = this.h(i + 1, j + 1);
    if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  };

  /** Distance along a normalized ray to the ground, or -1. */
  raycast(o: THREE.Vector3, d: THREE.Vector3, maxT: number) {
    const step = 0.75;
    let prevT = 0;
    let prevAbove = o.y - this.height(o.x, o.z);
    if (prevAbove < 0) return 0;
    for (let t = step; t <= maxT + step; t += step) {
      const tt = Math.min(t, maxT);
      const x = o.x + d.x * tt;
      const y = o.y + d.y * tt;
      const z = o.z + d.z * tt;
      const above = y - this.height(x, z);
      if (above <= 0) {
        // refine
        let a = prevT;
        let b = tt;
        for (let k = 0; k < 8; k++) {
          const m = (a + b) / 2;
          const ab = o.y + d.y * m - this.height(o.x + d.x * m, o.z + d.z * m);
          if (ab > 0) a = m;
          else b = m;
        }
        return (a + b) / 2;
      }
      prevT = tt;
      prevAbove = above;
      if (tt >= maxT) break;
    }
    void prevAbove;
    return -1;
  }

  normal(x: number, z: number, out = new THREE.Vector3()) {
    const e = this.cell * 0.5;
    return out.set(this.height(x - e, z) - this.height(x + e, z), 2 * e, this.height(x, z - e) - this.height(x, z + e)).normalize();
  }

  /** Build the mesh with the same triangulation as `height()`, coloured per vertex. */
  mesh(material: THREE.Material, color: (x: number, z: number, h: number, slope: number, out: THREE.Color) => void) {
    const n = this.n;
    const n1 = n + 1;
    const pos = new Float32Array(n1 * n1 * 3);
    const col = new Float32Array(n1 * n1 * 3);
    const uv = new Float32Array(n1 * n1 * 2);
    const c = new THREE.Color();
    const nrm = new THREE.Vector3();
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const k = j * n1 + i;
        const x = -this.half + i * this.cell;
        const z = -this.half + j * this.cell;
        const h = this.heights[k];
        pos.set([x, h, z], k * 3);
        uv.set([x / 4, z / 4], k * 2);
        this.normal(x, z, nrm);
        color(x, z, h, 1 - nrm.y, c);
        col.set([c.r, c.g, c.b], k * 3);
      }
    const idx = new Uint32Array(n * n * 6);
    let p = 0;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = j * n1 + i; // (i, j)
        const b = a + 1; // (i+1, j)
        const d = a + n1; // (i, j+1)
        const e = d + 1; // (i+1, j+1)
        // tri 1: (i,j) (i,j+1) (i+1,j)   tri 2: (i,j+1) (i+1,j+1) (i+1,j)
        idx.set([a, d, b, d, e, b], p);
        p += 6;
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.receiveShadow = true;
    return m;
  }
}
