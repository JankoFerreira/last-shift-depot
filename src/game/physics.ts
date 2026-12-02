import * as THREE from 'three';

export interface Collider {
  min: THREE.Vector3;
  max: THREE.Vector3;
  /** If true, only blocks the player (e.g. invisible gate barriers). */
  playerOnly?: boolean;
}

export function makeBox(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, playerOnly = false): Collider {
  return { min: new THREE.Vector3(minX, minY, minZ), max: new THREE.Vector3(maxX, maxY, maxZ), playerOnly };
}

/** Slab test. Returns distance along ray, or -1. Optionally writes the face normal. */
export function rayBox(o: THREE.Vector3, d: THREE.Vector3, b: Collider, maxDist: number, outNormal?: THREE.Vector3): number {
  let tmin = 0;
  let tmax = maxDist;
  let axis = -1;
  let sign = 0;
  const os = [o.x, o.y, o.z];
  const ds = [d.x, d.y, d.z];
  const mins = [b.min.x, b.min.y, b.min.z];
  const maxs = [b.max.x, b.max.y, b.max.z];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ds[i]) < 1e-9) {
      if (os[i] < mins[i] || os[i] > maxs[i]) return -1;
    } else {
      const inv = 1 / ds[i];
      let t1 = (mins[i] - os[i]) * inv;
      let t2 = (maxs[i] - os[i]) * inv;
      let s = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        s = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        axis = i;
        sign = s;
      }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
  }
  if (axis === -1) return -1; // origin inside box
  if (outNormal) {
    outNormal.set(0, 0, 0);
    if (axis === 0) outNormal.x = sign;
    else if (axis === 1) outNormal.y = sign;
    else outNormal.z = sign;
  }
  return tmin;
}

/** Ray vs sphere. Returns distance or -1. */
export function raySphere(o: THREE.Vector3, d: THREE.Vector3, c: THREE.Vector3, r: number): number {
  const ox = o.x - c.x;
  const oy = o.y - c.y;
  const oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : -1;
}

export function sphereBoxPush(p: THREE.Vector3, r: number, b: Collider): boolean {
  const cx = Math.max(b.min.x, Math.min(p.x, b.max.x));
  const cy = Math.max(b.min.y, Math.min(p.y, b.max.y));
  const cz = Math.max(b.min.z, Math.min(p.z, b.max.z));
  let dx = p.x - cx;
  let dy = p.y - cy;
  let dz = p.z - cz;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 >= r * r) return false;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    const push = (r - d) / d;
    p.x += dx * push;
    p.y += dy * push;
    p.z += dz * push;
  } else {
    // center inside box: push out along shortest axis
    const pens = [
      [p.x - b.min.x + r, -1, 0],
      [b.max.x - p.x + r, 1, 0],
      [p.y - b.min.y + r, -1, 1],
      [b.max.y - p.y + r, 1, 1],
      [p.z - b.min.z + r, -1, 2],
      [b.max.z - p.z + r, 1, 2],
    ];
    pens.sort((a, c) => a[0] - c[0]);
    const [amt, s, ax] = pens[0];
    if (ax === 0) p.x += amt * s;
    else if (ax === 1) p.y += amt * s;
    else p.z += amt * s;
    dx = dy = dz = 0;
  }
  return true;
}
