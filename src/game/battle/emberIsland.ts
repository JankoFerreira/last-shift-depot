import * as THREE from 'three';
import { addChunked, addRipples, addWind } from './gfx';
import { Terrain, fbm, rng, smoothstep } from './terrain';
import type { World } from '../World';
import { makeBox } from '../physics';
import * as T from '../textures';
import { treeGeometries, wallWithOpenings } from '../outskirts';
import { QUALITY, settings } from '../settings';

// ---------------------------------------------------------------- layout
/** Layout scale: the island was designed at 320 m and is built 1.8× bigger (576 m). */
export const S = 2.5;
const s = (n: number) => n * S;
export const HALF = 400;
/** horizon / fog colour of the sky */
export const SKY_HORIZON = 0x9cb0bf;
export const WATER = 0;
export const riverZ = (x: number) => S * (70 + 22 * Math.sin(x / (38 * S)));
export const LAKE = new THREE.Vector2(s(60), riverZ(s(60)));
export const LAKE_R = 46;
export const ISLAND_R = 12;
export const MOUNTAINS = [
  { x: s(-95), z: s(-80), h: 62, r: s(38) },
  { x: s(100), z: s(-95), h: 48, r: s(30) },
  { x: s(130), z: s(95), h: 34, r: 40 },
  { x: s(-135), z: s(110), h: 30, r: 36 },
];
export const VOLCANO = { x: s(-5), z: s(-122), rim: 52, crater: 12, outer: 72, lava: 44.4 };
const PLAZA_H = 2.2;

/** Building sites: the ground is levelled under and around each one so doors meet the floor. */
export const SITES: { x: number; z: number; r: number }[] = [
  { x: s(-58), z: s(18), r: 4.5 },
  { x: s(78), z: s(-8), r: 4.5 },
  { x: s(-30), z: s(30), r: 4.5 },
  { x: s(-60), z: s(-44), r: 5 },
  { x: s(60), z: s(-48), r: 4 },
  { x: s(-110), z: s(30), r: 4 },
  // the outer ring added when the island grew
  { x: s(120), z: s(30), r: 4.5 },
  { x: s(-125), z: s(-30), r: 4.5 },
  { x: s(20), z: s(-60), r: 4.5 },
  { x: s(-20), z: s(130), r: 4.5 },
  { x: s(135), z: s(-40), r: 4 },
  { x: s(-40), z: s(-80), r: 4 },
  { x: s(85), z: s(130), r: 4 },
];
const siteH: number[] = [];

function heightFn(x: number, z: number) {
  let h = rawHeight(x, z);
  SITES.forEach((st, i) => {
    const d = Math.hypot(x - st.x, z - st.z);
    if (d > st.r + 6) return;
    if (siteH[i] === undefined) siteH[i] = rawHeight(st.x, st.z);
    h = THREE.MathUtils.lerp(siteH[i], h, smoothstep(st.r, st.r + 6, d));
  });
  return h;
}

/** Near a building site? (keeps trees and rocks out of doorways) */
export function nearSite(x: number, z: number, pad = 3) {
  if (Math.hypot(x - LAKE.x, z - LAKE.y) < 6) return true;
  return SITES.some((st) => Math.hypot(x - st.x, z - st.z) < st.r + pad);
}

function rawHeight(x: number, z: number) {
  let h = 2 + fbm(x / 90, z / 90, 3) * 3.2 + fbm(x / 17, z / 17, 9, 3) * 0.6;
  // centre plaza: flat
  const dc = Math.hypot(x, z);
  h = THREE.MathUtils.lerp(PLAZA_H, h, smoothstep(20, 34, dc));
  // mountains with a little ridge noise
  for (const m of MOUNTAINS) {
    const d = Math.hypot(x - m.x, z - m.z);
    h += m.h * Math.exp(-((d / m.r) ** 2)) * (1 + 0.18 * fbm(x / 14, z / 14, 21, 3));
  }
  // volcano: cone with a crater bowl
  {
    const d = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
    const v = VOLCANO;
    const cone = d < v.crater ? v.lava - 0.4 + (v.rim - v.lava + 0.4) * (d / v.crater) ** 2 : v.rim * Math.pow(1 - Math.min(1, (d - v.crater) / v.outer), 1.6);
    h = Math.max(h, cone + 0.5 * fbm(x / 9, z / 9, 33, 2) * smoothstep(v.crater, v.crater + 4, d));
  }
  // raised rim at the map edge
  const de = Math.max(Math.abs(x), Math.abs(z));
  h += smoothstep(HALF - 24, HALF - 4, de) * 26;
  // river and lake carve
  const dr = Math.abs(z - riverZ(x));
  const river = THREE.MathUtils.lerp(-1.6, h, smoothstep(10, 19, dr));
  const dl = Math.hypot(x - LAKE.x, z - LAKE.y);
  const lake = THREE.MathUtils.lerp(-1.9, h, smoothstep(LAKE_R - 8, LAKE_R + 4, dl));
  h = Math.min(h, river, lake);
  // island in the lake, with a flat top for the shack
  const di = Math.hypot(x - LAKE.x, z - LAKE.y);
  h = Math.max(h, -1.9 + 6.8 * (1 - smoothstep(4.5, ISLAND_R + 2, di)));
  return h;
}

let terrain: Terrain | null = null;
export function emberTerrain() {
  if (!terrain) terrain = new Terrain(HALF, 2.5, heightFn);
  return terrain;
}

/** Runtime handles for the built island (sun follows the camera, lava glows). */
export const emberEnv: {
  sun: THREE.DirectionalLight | null;
  sky: THREE.Mesh | null;
  hemi: THREE.HemisphereLight | null;
  lava: THREE.MeshStandardMaterial | null;
  lavaLight: THREE.PointLight | null;
  smoke: THREE.Points | null;
  sunDir: THREE.Vector3;
} = { sun: null, sky: null, hemi: null, lava: null, lavaLight: null, smoke: null, sunDir: new THREE.Vector3(0.55, 0.75, 0.37).normalize() };

// ---------------------------------------------------------------- builders
function colorAt(x: number, z: number, h: number, slope: number, c: THREE.Color) {
  const dv = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
  const n = fbm(x / 9, z / 9, 5, 2) * 0.5 + 0.5;
  if (h < 0.7) {
    c.setRGB(0.62, 0.56, 0.4).multiplyScalar(h < -0.2 ? 0.55 : 1);
  } else {
    c.setRGB(0.24 + n * 0.12, 0.36 + n * 0.08, 0.14 + n * 0.04); // grass
    const dry = smoothstep(14, 30, h);
    c.lerp(new THREE.Color(0.42, 0.4, 0.3), dry * 0.6);
  }
  if (slope > 0.22) c.lerp(new THREE.Color(0.4, 0.38, 0.36).multiplyScalar(0.8 + n * 0.3), smoothstep(0.22, 0.45, slope));
  if (dv < 100) c.lerp(new THREE.Color(0.3 + n * 0.06, 0.27, 0.25), 1 - smoothstep(45, 100, dv));
  if (dv < VOLCANO.crater + 1) c.setRGB(0.45, 0.16, 0.08);
  const dc = Math.hypot(x, z);
  if (dc < 20) c.lerp(new THREE.Color(0.5, 0.48, 0.44), 1 - smoothstep(14, 20, dc));
  c.convertSRGBToLinear(); // picked as sRGB, the renderer works in linear
}

/** A soft painted sky: blue overhead fading to a hazy horizon, with a small sun that doesn't glare. */
function buildSky(w: World, far: number) {
  paintedSky(w, far, 0x4f7aa3, SKY_HORIZON, new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(32), THREE.MathUtils.degToRad(-35)));
}

export function paintedSky(w: World, far: number, zenithColor: number, horizonColor: number, sunDir: THREE.Vector3, sunGlow = 1) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      zenith: { value: new THREE.Color(zenithColor) },
      horizon: { value: new THREE.Color(horizonColor) },
      sunDir: { value: sunDir },
      glow: { value: sunGlow },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; uniform vec3 sunDir; uniform float glow; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float up = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(horizon, zenith, pow(up, 0.55));
        float s = max(dot(d, sunDir), 0.0);
        col += vec3(1.0, 0.94, 0.82) * (pow(s, 900.0) * 0.55 + pow(s, 24.0) * 0.06) * glow;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(far * 0.85, 32, 16), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  w.scene.add(sky);
  w.scene.background = new THREE.Color(horizonColor);
  emberEnv.sky = sky;
}

function boat(w: World, x: number, z: number, alongX: boolean, y0: number, tilt: number, color: number) {
  // an old wooden work boat: hull walls you can climb into, a small cabin
  const L = 8;
  const W = 2.8;
  const hull = new THREE.MeshStandardMaterial({ map: T.plankTexture('#6a5a48', 4), roughness: 0.9, color });
  const g = new THREE.Group();
  const add = (sx: number, sy: number, sz: number, px: number, py: number, pz: number, m: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
    mesh.position.set(px, py, pz);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
  };
  add(L, 0.25, W, 0, 0.12, 0, hull);
  add(L, 1.1, 0.18, 0, 0.6, W / 2, hull);
  add(L, 1.1, 0.18, 0, 0.6, -W / 2, hull);
  add(0.18, 1.1, W, -L / 2, 0.6, 0, hull);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(W / 2, 2, 4, 1), hull);
  bow.rotation.set(0, Math.PI / 4, -Math.PI / 2);
  bow.scale.set(1, 1, 0.6);
  bow.position.set(L / 2 + 0.9, 0.6, 0);
  g.add(bow);
  add(2.2, 1.7, 2.2, -1.6, 1.1, 0, w.mats.wood);
  add(2.4, 0.12, 2.4, -1.6, 2.0, 0, w.mats.rust);
  g.position.set(x, y0, z);
  g.rotation.set(tilt * 0.25, alongX ? 0 : Math.PI / 2, tilt);
  w.scene.add(g);
  const hx = alongX ? L / 2 : W / 2;
  const hz = alongX ? W / 2 : L / 2;
  const t = 0.2;
  // floor + walls as colliders (axis aligned)
  w.colliders.push(makeBox(x - hx, y0 - 1, z - hz, x + hx, y0 + 0.25, z + hz));
  if (alongX) {
    w.colliders.push(makeBox(x - hx, y0, z + hz - t, x + hx, y0 + 1.15, z + hz));
    w.colliders.push(makeBox(x - hx, y0, z - hz, x + hx, y0 + 1.15, z - hz + t));
    w.colliders.push(makeBox(x - 2.7, y0, z - 1.1, x - 0.5, y0 + 2.05, z + 1.1));
  } else {
    w.colliders.push(makeBox(x + hx - t, y0, z - hz, x + hx, y0 + 1.15, z + hz));
    w.colliders.push(makeBox(x - hx, y0, z - hz, x - hx + t, y0 + 1.15, z + hz));
    w.colliders.push(makeBox(x - 1.1, y0, z - 2.7, x + 1.1, y0 + 2.05, z - 0.5));
  }
}

export function shack(w: World, x: number, z: number, sx: number, sz: number, ground: (x: number, z: number) => number, wallColor = '#7a6248', roofMat?: THREE.Material) {
  const ys = [ground(x - sx / 2, z - sz / 2), ground(x + sx / 2, z - sz / 2), ground(x - sx / 2, z + sz / 2), ground(x + sx / 2, z + sz / 2), ground(x, z)];
  const base = Math.max(...ys);
  const low = Math.min(...ys);
  const wall = new THREE.MeshStandardMaterial({ map: T.plankTexture(wallColor, 7), roughness: 0.9 });
  // foundation so it sits on uneven ground
  if (base - low > 0.05) w.box([x - sx / 2 - 0.2, low - 0.5, z - sz / 2 - 0.2], [x + sx / 2 + 0.2, base, z + sz / 2 + 0.2], w.mats.gravel);
  const H = 2.8;
  const x0 = x - sx / 2;
  const x1 = x + sx / 2;
  const z0 = z - sz / 2;
  const z1 = z + sz / 2;
  wallWithOpenings(w, x0, z0, x1, z0, H, 0.18, wall, [{ at: sx / 2 - 0.6, width: 1.2, bottom: 1.0, top: 1.9 }], base);
  wallWithOpenings(w, x0, z1, x1, z1, H, 0.18, wall, [{ at: sx / 2 - 0.55, width: 1.1, bottom: 0, top: 2.1 }], base);
  wallWithOpenings(w, x0, z0, x0, z1, H, 0.18, wall, [{ at: sz / 2 - 0.5, width: 1.0, bottom: 1.0, top: 1.8 }], base);
  wallWithOpenings(w, x1, z0, x1, z1, H, 0.18, wall, [], base);
  const roof = w.box([x0 - 0.4, base + H, z0 - 0.4], [x1 + 0.4, base + H + 0.18, z1 + 0.4], roofMat ?? w.mats.rust);
  roof.rotation.z = 0.06;
  return base;
}

export function watchtower(w: World, x: number, z: number, ground: (x: number, z: number) => number) {
  const base = ground(x, z);
  const top = base + 7;
  for (const [dx, dz] of [
    [-1.6, -1.6],
    [1.6, -1.6],
    [-1.6, 1.6],
    [1.6, 1.6],
  ])
    w.box([x + dx - 0.15, ground(x + dx, z + dz) - 0.5, z + dz - 0.15], [x + dx + 0.15, top, z + dz + 0.15], w.mats.wood);
  w.box([x - 2, top, z - 2], [x + 2, top + 0.2, z + 2], w.mats.wood);
  for (const s of [-1, 1]) {
    w.box([x - 2, top + 0.2, z + s * 1.95 - 0.06], [x + 2, top + 1.1, z + s * 1.95 + 0.06], w.mats.wood);
    w.box([x + s * 1.95 - 0.06, top + 0.2, z - 2], [x + s * 1.95 + 0.06, top + 1.1, z + (s > 0 ? 2 : -0.4)], w.mats.wood);
  }
  w.box([x - 2.3, top + 2.6, z - 2.3], [x + 2.3, top + 2.8, z + 2.3], w.mats.rust);
  for (const [dx, dz] of [
    [-1.9, -1.9],
    [1.9, -1.9],
    [-1.9, 1.9],
    [1.9, 1.9],
  ])
    w.box([x + dx - 0.06, top + 0.2, z + dz - 0.06], [x + dx + 0.06, top + 2.6, z + dz + 0.06], w.mats.wood, false);
  // a staircase hugging the west side, arriving at the gap in the west railing
  const steps = 18;
  for (let i = 0; i < steps; i++) {
    const y = base + ((i + 1) / steps) * 7;
    const zz = z - 4 + i * 0.3;
    w.box([x - 3.2, y - 0.12, zz - 0.17], [x - 2.0, y, zz + 0.17], w.mats.wood);
  }
  w.box([x - 3.2, top - 0.12, z + 0.9], [x - 2.0, top + 0.2, z + 2], w.mats.wood);
  return top;
}

const rockBatches = new WeakMap<World, Map<THREE.Material, THREE.Matrix4[]>>();
let unitRock: THREE.IcosahedronGeometry | null = null;
/**
 * A boulder: a squashed, tilted icosahedron with a collider. Rocks are batched per material and drawn
 * as tiled instances by flushRocks (one draw per map tile instead of one per rock).
 */
export function rock(w: World, x: number, z: number, s: number, ground: (x: number, z: number) => number, mat: THREE.Material, r: () => number) {
  const y = ground(x, z);
  const sx = 1 + r() * 0.5;
  const sy = 0.6 + r() * 0.4;
  const sz = 1 + r() * 0.5;
  const m4 = new THREE.Matrix4().compose(new THREE.Vector3(x, y + s * 0.25, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 3, r() * 3, r() * 3)), new THREE.Vector3(s * sx, s * sy, s * sz));
  let batch = rockBatches.get(w);
  if (!batch) rockBatches.set(w, (batch = new Map()));
  let list = batch.get(mat);
  if (!list) batch.set(mat, (list = []));
  list.push(m4);
  const hx = s * sx * 0.7;
  const hz = s * sz * 0.7;
  w.colliders.push(makeBox(x - hx, y - 1, z - hz, x + hx, y + s * sy * 0.85, z + hz));
}
/** Draw every rock placed so far (call once after placing them). */
export function flushRocks(w: World) {
  const batch = rockBatches.get(w);
  if (!batch) return;
  unitRock ||= new THREE.IcosahedronGeometry(1, 0);
  for (const [mat, list] of batch) addChunked(w.scene, unitRock, mat, list);
  rockBatches.delete(w);
}

// ---------------------------------------------------------------- the crash site
/**
 * The loot centre: a cargo plane that came down on the plaza. Hull broken in two with an open
 * cargo bay you can walk into, a snapped wing, a burning engine, spilled crates, sandbag cover,
 * and a supply beacon whose beam can be seen from anywhere on the island.
 */
function buildCrashSite(w: World) {
  const Y = PLAZA_H;
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x6b7360, roughness: 0.6, metalness: 0.4 });
  const hullDark = new THREE.MeshStandardMaterial({ color: 0x3e4438, roughness: 0.7, metalness: 0.4 });
  const scorch = new THREE.MeshStandardMaterial({ color: 0x1a1816, roughness: 1 });
  const interior = new THREE.MeshStandardMaterial({ color: 0x2a2e2a, roughness: 0.9, side: THREE.BackSide });
  const glass = new THREE.MeshStandardMaterial({ color: 0x0c1418, roughness: 0.1, metalness: 0.8 });
  const add = (o: THREE.Object3D) => {
    o.traverse((c) => {
      c.castShadow = true;
      c.receiveShadow = true;
    });
    w.scene.add(o);
    return o;
  };

  // scorched pad and a dug-in skid mark
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(15, 15.6, 0.4, 48), w.mats.dock);
  pad.position.set(0, Y - 0.15, 0);
  pad.receiveShadow = true;
  w.scene.add(pad);
  const skid = new THREE.Mesh(new THREE.PlaneGeometry(40, 5), scorch);
  skid.rotation.x = -Math.PI / 2;
  skid.position.set(-22, Y + 0.06, -9);
  w.scene.add(skid);

  // rear hull: an open cargo bay you can walk into (along X, north of the centre)
  const R = 2.5;
  const z = -9;
  const bay = new THREE.Group();
  // open on the side facing the centre (+Z), from the floor up past head height
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 10, 24, 1, true, Math.PI * 0.15, Math.PI * 1.2), hullMat);
  shell.rotation.z = Math.PI / 2;
  bay.add(shell);
  const inside = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.12, R - 0.12, 10, 24, 1, true, Math.PI * 0.15, Math.PI * 1.2), interior);
  inside.rotation.copy(shell.rotation);
  bay.add(inside);
  bay.position.set(1, Y + R - 0.6, z);
  add(bay);
  // floor, walls and roof of the bay as colliders (the open side faces the centre, +Z)
  w.collider([-4, Y - 0.2, z - R], [6, Y + 0.05, z + R - 0.4]);
  w.box([-4, Y + 0.05, z - R], [6, Y + 3.9, z - R + 0.25], hullDark, true, false).visible = false;
  w.collider([-4, Y + 3.9, z - R], [6, Y + 4.4, z + R]);
  // ribs inside
  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(R - 0.15, 0.06, 6, 20, Math.PI * 1.4), hullDark);
    rib.rotation.y = Math.PI / 2;
    rib.rotation.z = Math.PI * 0.35;
    rib.position.set(-3 + i * 1.7, Y + R - 0.6, z);
    add(rib);
  }
  // tail: the fin standing tall, with a red light on top
  const tail = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.4, R, 6, 20), hullMat);
  cone.rotation.z = Math.PI / 2;
  cone.position.x = 3;
  tail.add(cone);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(3.6, 4.5, 0.3), hullMat);
  fin.position.set(4.2, 3, 0);
  fin.rotation.z = -0.35;
  tail.add(fin);
  const stab = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.2, 7.5), hullMat);
  stab.position.set(4.6, 0.6, 0);
  tail.add(stab);
  const beaconLamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
  beaconLamp.position.set(5.4, 5.2, 0);
  tail.add(beaconLamp);
  tail.position.set(6, Y + R - 0.6, z);
  add(tail);
  w.collider([6, Y - 0.2, z - R], [12, Y + 3.6, z + R]);
  w.collider([9.5, Y + 3.6, z - 0.3], [12.5, Y + 7.5, z + 0.3]);
  const tailLight = new THREE.PointLight(0xff2020, 0, 14, 2);
  tailLight.position.set(11.4, Y + 7.2, z);
  w.scene.add(tailLight);

  // front hull: snapped off and twisted, cockpit glass, half buried
  const front = new THREE.Group();
  const fh = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 7, 24), hullMat);
  fh.rotation.z = Math.PI / 2;
  front.add(fh);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(R, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), hullMat);
  nose.rotation.z = Math.PI / 2;
  nose.position.x = -3.5;
  nose.scale.set(1, 1.5, 1);
  front.add(nose);
  const cock = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 2.2), glass);
  cock.position.set(-3.6, 1.6, 0);
  cock.rotation.z = 0.5;
  front.add(cock);
  const torn = new THREE.Mesh(new THREE.CircleGeometry(R, 24), scorch);
  torn.rotation.y = Math.PI / 2;
  torn.position.x = 3.51;
  front.add(torn);
  front.position.set(-9, Y + R - 0.9, z - 1.2);
  front.rotation.set(0.12, -0.35, 0.06);
  add(front);
  w.collider([-13.5, Y - 0.2, z - 4.2], [-5.2, Y + 3.6, z + 1.6]);

  // wings: one still on the hull pointing south-east, one snapped off and lying in the grass
  const wingMat = new THREE.MeshStandardMaterial({ color: 0x5f6656, roughness: 0.6, metalness: 0.35 });
  const wing1 = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.28, 13), wingMat);
  wing1.position.set(2, Y + 2.9, z - 8.6);
  wing1.rotation.set(0.05, 0, -0.04);
  add(wing1);
  w.collider([0.3, Y + 2.6, z - 15.1], [3.7, Y + 3.2, z - 2.1]);
  const engine = (x: number, y: number, zz: number, burning: boolean) => {
    const e = new THREE.Group();
    const nac = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.85, 3.2, 16), burning ? scorch : hullDark);
    nac.rotation.z = Math.PI / 2;
    e.add(nac);
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.6, 0.3), hullDark);
      blade.position.x = -1.7;
      blade.rotation.x = (i / 4) * Math.PI + (burning ? 0.3 : 0);
      e.add(blade);
    }
    e.position.set(x, y, zz);
    add(e);
    return e;
  };
  engine(1.6, Y + 2.1, z - 6.5, false);
  engine(1.4, Y + 0.9, z + 7.8, true);
  const wing2 = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.28, 10), wingMat);
  wing2.position.set(3.5, Y + 0.7, z + 9.5);
  wing2.rotation.set(-0.25, 0.5, 0.1);
  add(wing2);
  w.collider([0.5, Y - 0.2, z + 5.5], [6.5, Y + 1.6, z + 13.5]);

  // fire on the broken engine
  const fireLight = new THREE.PointLight(0xff6a20, 60, 18, 1.8);
  fireLight.position.set(1.4, Y + 2, z + 7.8);
  w.scene.add(fireLight);
  const N = 120;
  const fpos = new Float32Array(N * 3);
  const fseed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    fpos.set([1.4, Y + 1.2, z + 7.8], i * 3);
    fseed[i] = Math.random();
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
  fg.setAttribute('seed', new THREE.BufferAttribute(fseed, 1));
  const fireMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uScale: { value: 600 } },
    vertexShader: `attribute float seed; uniform float uTime; uniform float uScale; varying float vT; varying float vS;
      void main(){ float t = fract(seed * 7.0 + uTime * (0.9 + seed * 0.6)); vec3 p = position;
        float a = seed * 50.0; p.x += sin(a) * 0.6 * (1.0 - t); p.z += cos(a) * 0.6 * (1.0 - t); p.y += t * 3.2;
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = (1.6 - t) * 1.4 * uScale / -mv.z; vT = t; vS = seed; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vT; varying float vS; void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard;
      vec3 col = mix(vec3(1.0, 0.85, 0.4), vec3(1.0, 0.25, 0.05), vT); gl_FragColor = vec4(col, (1.0 - d * 2.0) * (1.0 - vT) * 0.9); }`,
  });
  const fire = new THREE.Points(fg, fireMat);
  fire.frustumCulled = false;
  w.scene.add(fire);

  // the supply beacon: a tall amber beam you can see from anywhere
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xffb21a, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.4, 160, 16, 1, true), beamMat);
  beam.position.set(0, Y + 80, 0);
  w.scene.add(beam);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.3, 160, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  core.position.copy(beam.position);
  w.scene.add(core);
  const beacon = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 0.9, 12), hullDark);
  base.position.y = 0.45;
  beacon.add(base);
  const lens = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 10), new THREE.MeshStandardMaterial({ color: 0x331a00, emissive: 0xffb21a, emissiveIntensity: 3 }));
  lens.position.y = 1.1;
  beacon.add(lens);
  beacon.position.set(0, Y, 0);
  add(beacon);
  w.collider([-0.8, Y, -0.8], [0.8, Y + 1.2, 0.8]);
  const glow = new THREE.PointLight(0xffb21a, 40, 20, 1.6);
  glow.position.set(0, Y + 2.5, 0);
  w.scene.add(glow);

  // spilled cargo and sandbag cover around the pile
  w.crate(5.5, -4.6, 2, Y);
  w.crate(-4.8, -5.4, 1, Y);
  w.crate(-12, 3, 2, Y);
  w.crate(12.5, 2.5, 1, Y);
  w.crate(-3, 12.5, 2, Y);
  w.crate(4, 12, 1, Y);
  const bag = new THREE.MeshStandardMaterial({ color: 0x8a7c5a, roughness: 1 });
  const sandbags = (a0: number, a1: number, r: number) => {
    const n = Math.ceil((a1 - a0) * r / 0.9);
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.5, 4, 8), bag);
      m.rotation.z = Math.PI / 2;
      m.rotation.y = -a;
      m.position.set(Math.cos(a) * r, Y + 0.3, Math.sin(a) * r);
      m.castShadow = true;
      w.scene.add(m);
      const m2 = m.clone();
      m2.position.y = Y + 0.78;
      w.scene.add(m2);
    }
    // collider per short arc segment
    const segs = Math.ceil((a1 - a0) * r / 2);
    for (let i = 0; i < segs; i++) {
      const a = a0 + ((a1 - a0) * (i + 0.5)) / segs;
      const cx = Math.cos(a) * r;
      const cz = Math.sin(a) * r;
      w.collider([cx - 0.8, Y, cz - 0.8], [cx + 0.8, Y + 1.05, cz + 0.8]);
    }
  };
  sandbags(Math.PI * 0.15, Math.PI * 0.45, 14);
  sandbags(Math.PI * 0.6, Math.PI * 0.9, 14);
  sandbags(-Math.PI * 0.05, Math.PI * 0.05, 14.5);
  sandbags(Math.PI * 0.95, Math.PI * 1.05, 14.5);

  w.animated.push((time) => {
    fireMat.uniforms.uTime.value = time;
    fireLight.intensity = 50 + Math.sin(time * 13) * 12 + Math.sin(time * 31) * 6;
    beamMat.opacity = 0.18 + Math.sin(time * 1.6) * 0.05;
    const on = Math.sin(time * 4) > 0.6;
    tailLight.intensity = on ? 30 : 0;
    (beaconLamp.material as THREE.MeshBasicMaterial).color.setHex(on ? 0xff2020 : 0x330000);
    lens.rotation.y = time;
  });
}

// ---------------------------------------------------------------- the island
export function buildEmber(w: World) {
  const t = emberTerrain();
  const ground = t.height;
  const far = w.def.far ?? 600;
  const q = QUALITY[settings.quality];

  // terrain
  const bump = T.noiseTexture(41, 256);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(1, 1);
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, bumpMap: bump, bumpScale: 2, envMapIntensity: 0.3 });
  w.scene.add(t.mesh(terrainMat, colorAt));

  // water (one sheet at sea level; only the river and lake dip below it)
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x2c5866, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.82, envMapIntensity: 1.2 }),
  );
  addRipples(water.material as THREE.MeshStandardMaterial);
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER;
  w.scene.add(water);

  // light
  buildSky(w, far);
  const hemi = new THREE.HemisphereLight(0xcfe2ff, 0x4a4030, 0.75);
  w.scene.add(hemi);
  emberEnv.hemi = hemi;
  const sun = new THREE.DirectionalLight(0xfff1d8, 2.0);
  sun.position.set(60, 90, 40);
  sun.castShadow = q.shadows;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -60;
  sc.right = sc.top = 60;
  sc.near = 1;
  sc.far = 260;
  sun.shadow.bias = -0.0006;
  w.scene.add(sun);
  w.scene.add(sun.target);
  emberEnv.sun = sun;
  emberEnv.sunDir.set(0.55, 0.75, 0.37).normalize();

  // invisible walls at the edge of the map
  const E = HALF - 2;
  w.collider([-HALF, -10, -HALF], [HALF, 80, -E]);
  w.collider([-HALF, -10, E], [HALF, 80, HALF]);
  w.collider([-HALF, -10, -HALF], [-E, 80, HALF]);
  w.collider([E, -10, -HALF], [HALF, 80, HALF]);

  // ------------------------------------------------ the loot centre: a crashed cargo plane
  buildCrashSite(w);

  // ------------------------------------------------ bridge over the river
  {
    const bx = s(-40);
    const zc = riverZ(bx);
    const z0 = zc - 18;
    const z1 = zc + 18;
    const deck = 2.6;
    w.box([bx - 2, deck - 0.3, z0], [bx + 2, deck, z1], w.mats.wood);
    for (const s of [-1, 1]) w.box([bx + s * 2 - 0.08, deck, z0], [bx + s * 2 + 0.08, deck + 1, z1], w.mats.wood);
    for (const zz of [zc - 9, zc - 3, zc + 3, zc + 9]) w.box([bx - 1.8, -2, zz - 0.3], [bx + 1.8, deck - 0.3, zz + 0.3], w.mats.gravel, false);
    // ramps on both banks
    for (const [za, dir] of [
      [z0, -1],
      [z1, 1],
    ] as const) {
      for (let i = 0; i < 6; i++) {
        const zz = za + dir * (i + 0.5) * 0.8;
        const y = deck - (i + 1) * 0.35;
        if (y < ground(bx, zz) - 0.1) break;
        w.box([bx - 2, ground(bx, zz) - 0.3, zz - 0.4], [bx + 2, Math.max(ground(bx, zz), y), zz + 0.4], w.mats.wood);
      }
    }
  }

  // ------------------------------------------------ boats, jetty, island shack
  boat(w, s(-92), riverZ(s(-92)) - 11, true, ground(s(-92), riverZ(s(-92)) - 11) + 0.1, 0.12, 0xffffff);
  boat(w, s(34), riverZ(s(34)) + 4, false, -0.6, -0.18, 0xd8d0c0);
  boat(w, s(-150), riverZ(s(-150)) + 3, true, -0.6, 0.1, 0xb8c8a0);
  {
    // jetty from the island to the north
    const jx = LAKE.x;
    const jz0 = LAKE.y - ISLAND_R + 1;
    w.box([jx - 1.2, 0.4, jz0 - 10], [jx + 1.2, 0.65, jz0], w.mats.wood);
    for (let i = 0; i < 4; i++) w.box([jx - 1.2, -2, jz0 - 2.5 * i - 0.2], [jx - 0.9, 0.4, jz0 - 2.5 * i + 0.1], w.mats.wood, false);
    boat(w, jx + 3.2, jz0 - 6, false, 0.05, 0.02, 0xa8c0d0);
  }
  shack(w, LAKE.x, LAKE.y + 1, 4.5, 4, ground);

  // ------------------------------------------------ shacks, cabin, watchtower
  shack(w, s(-58), s(18), 5, 4, ground);
  shack(w, s(78), s(-8), 5.5, 4.5, ground);
  shack(w, s(-30), s(30), 4.5, 4, ground);
  shack(w, s(-60), s(-44), 6, 5, ground);
  watchtower(w, s(60), s(-48), ground);
  watchtower(w, s(-110), s(30), ground);
  // the outer ring
  shack(w, s(120), s(30), 5, 4, ground);
  shack(w, s(-125), s(-30), 5.5, 4.5, ground);
  shack(w, s(20), s(-60), 6, 5, ground);
  shack(w, s(-20), s(130), 5, 4, ground);
  watchtower(w, s(135), s(-40), ground);
  watchtower(w, s(-40), s(-80), ground);
  watchtower(w, s(85), s(130), ground);

  // explosive fuel drums near the boats and the cabin
  w.barrel(s(-88), riverZ(s(-88)) - 15, 0x8a1c14);
  w.barrel(s(-88) + 0.7, riverZ(s(-88)) - 15.6, 0x1f5fa8);
  w.barrel(s(-60) - 3, s(-44) + 4, 0x8a1c14);
  w.barrel(s(-125) + 3.5, s(-30) + 3.5, 0x8a1c14);
  w.barrel(s(20) - 4, s(-60) + 4, 0x1f5fa8);
  w.barrel(5, 17, 0x8a1c14);

  // ------------------------------------------------ volcano: lava and smoke
  {
    const lavaMat = new THREE.MeshStandardMaterial({ color: 0x401000, emissive: 0xff4a10, emissiveIntensity: 2.2, roughness: 0.6 });
    const lava = new THREE.Mesh(new THREE.CircleGeometry(VOLCANO.crater - 1.5, 32), lavaMat);
    lava.rotation.x = -Math.PI / 2;
    lava.position.set(VOLCANO.x, VOLCANO.lava, VOLCANO.z);
    w.scene.add(lava);
    const ll = new THREE.PointLight(0xff5a1a, 160, 60, 1.6);
    ll.position.set(VOLCANO.x, VOLCANO.lava + 4, VOLCANO.z);
    w.scene.add(ll);
    emberEnv.lava = lavaMat;
    emberEnv.lavaLight = ll;
    const N = 220;
    const pos = new Float32Array(N * 3);
    const seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos.set([VOLCANO.x, VOLCANO.lava, VOLCANO.z], i * 3);
      seed[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    const smokeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uScale: { value: 600 }, uErupt: { value: 0 } },
      vertexShader: `attribute float seed; uniform float uTime; uniform float uScale; uniform float uErupt; varying float vA; varying float vS;
        void main(){
          float t = fract(seed + uTime * (0.025 + uErupt * 0.05));
          vec3 p = position;
          float a = seed * 40.0;
          p.y += t * (55.0 + uErupt * 60.0);
          p.x += sin(a) * t * (8.0 + uErupt * 10.0) + t * t * 22.0;
          p.z += cos(a) * t * (8.0 + uErupt * 10.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (6.0 + t * 26.0) * uScale / -mv.z;
          vA = (1.0 - t) * smoothstep(0.0, 0.08, t);
          vS = seed;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform float uErupt; varying float vA; varying float vS; void main(){
          vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard;
          float a = (1.0 - d * 2.0) * vA * 0.35;
          vec3 col = mix(vec3(0.35, 0.33, 0.32), vec3(0.18, 0.16, 0.15), vS);
          col = mix(col, vec3(1.0, 0.45, 0.15), uErupt * 0.4 * (1.0 - vS));
          gl_FragColor = vec4(col, a);
        }`,
    });
    const smoke = new THREE.Points(g, smokeMat);
    smoke.frustumCulled = false;
    w.scene.add(smoke);
    emberEnv.smoke = smoke;
    w.animated.push((time) => {
      smokeMat.uniforms.uTime.value = time;
      lavaMat.emissiveIntensity = 2 + Math.sin(time * 1.3) * 0.4;
    });
  }

  // ------------------------------------------------ trees and rocks
  const r = rng(7);
  const okForTree = (x: number, z: number) => {
    const h = ground(x, z);
    if (h < 0.9) return false;
    if (Math.hypot(x, z) < 26) return false;
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 12) return false;
    if (Math.hypot(x - VOLCANO.x, z - VOLCANO.z) < 70) return false;
    if (Math.abs(x - s(-40)) < 5 && Math.abs(z - riverZ(s(-40))) < 24) return false;
    if (nearSite(x, z, 4)) return false;
    const n = t.normal(x, z);
    return n.y > 0.78;
  };
  const geos = treeGeometries();
  const bark = new THREE.MeshStandardMaterial({ map: T.barkTexture(), roughness: 0.95 });
  const pineMat = new THREE.MeshStandardMaterial({ color: 0x41703d, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x648f38, roughness: 0.9 });
  const pines: THREE.Matrix4[] = [];
  const leaves: THREE.Matrix4[] = [];
  const trunks: THREE.Matrix4[] = [];
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  let tries = 0;
  // clusters (woods) plus scattered singles
  const clusters: [number, number, number, number][] = [];
  for (let i = 0; i < 135; i++) clusters.push([(r() * 2 - 1) * (HALF - 20), (r() * 2 - 1) * (HALF - 20), 12 + r() * 26, 14 + Math.floor(r() * 30)]);
  const place = (x: number, z: number) => {
    if (!okForTree(x, z)) return;
    const h = ground(x, z);
    const s = 0.8 + r() * 0.7;
    const pine = h > 9 || r() < 0.55;
    quat.setFromAxisAngle(up, r() * Math.PI * 2);
    m4.compose(new THREE.Vector3(x, h - 0.2, z), quat, new THREE.Vector3(s, s * (0.9 + r() * 0.4), s));
    trunks.push(m4.clone());
    (pine ? pines : leaves).push(m4.clone());
    w.trees.push({ x, y: h - 0.2, z, s, kind: pine ? 'pine' : 'leaf' });
    const tr = 0.3 * s;
    w.colliders.push(makeBox(x - tr, h - 1, z - tr, x + tr, h + 6 * s, z + tr));
  };
  for (const [cx, cz, rad, n] of clusters) for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * rad;
    place(cx + Math.cos(a) * d, cz + Math.sin(a) * d);
  }
  while (tries++ < 2700) place((r() * 2 - 1) * (HALF - 12), (r() * 2 - 1) * (HALF - 12));
  // split into map tiles so off-screen trees (and ones outside the shadow box) aren't drawn
  const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => {
    if (list.length) addChunked(w.scene, geo, mat, list);
  };
  addWind(pineMat, 0.022);
  addWind(leafMat, 0.03, 1.1);
  inst(geos.trunk, bark, trunks);
  inst(geos.pine, pineMat, pines);
  inst(geos.leaf, leafMat, leaves);

  // dead trees on the volcano's flanks
  const dead: THREE.Matrix4[] = [];
  for (let i = 0; i < 70; i++) {
    const a = r() * Math.PI * 2;
    const d = 36 + r() * 40;
    const x = VOLCANO.x + Math.cos(a) * d;
    const z = VOLCANO.z + Math.sin(a) * d;
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 12) continue;
    const h = ground(x, z);
    quat.setFromEuler(new THREE.Euler((r() - 0.5) * 0.3, r() * 6, (r() - 0.5) * 0.3));
    m4.compose(new THREE.Vector3(x, h - 0.2, z), quat, new THREE.Vector3(1, 0.8 + r() * 0.5, 1));
    dead.push(m4.clone());
  }
  inst(geos.trunk, new THREE.MeshStandardMaterial({ color: 0x1c1816, roughness: 1 }), dead);

  const rockMat = new THREE.MeshStandardMaterial({ color: 0x6e6a64, roughness: 0.95, flatShading: true });
  for (let i = 0; i < 730; i++) {
    const x = (r() * 2 - 1) * (HALF - 14);
    const z = (r() * 2 - 1) * (HALF - 14);
    if (Math.hypot(x, z) < 24 || ground(x, z) < 0.3 || nearSite(x, z, 3)) continue;
    rock(w, x, z, 0.6 + r() * 1.6, ground, rockMat, r);
  }
  // big boulders around the plaza for cover
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.3;
    rock(w, Math.cos(a) * 26, Math.sin(a) * 26, 1.6 + r() * 0.8, ground, rockMat, r);
  }
  flushRocks(w);

  // grass tufts near the player are a nice touch but expensive on a map this size: keep them low
  if (q.grass > 0) {
    // a tuft: three thin tapered blades
    const blades: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI;
      const ca = Math.cos(a) * 0.09;
      const sa = Math.sin(a) * 0.09;
      const lean = (k - 1) * 0.08;
      blades.push(-ca, 0, -sa, ca, 0, sa, lean, 0.55, lean * 0.5);
    }
    const blade = new THREE.BufferGeometry();
    blade.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3));
    blade.computeVertexNormals();
    const gm = new THREE.MeshStandardMaterial({ color: 0x4f6a2a, side: THREE.DoubleSide, roughness: 1 });
    const count = Math.min(q.grass, 14000);
    addWind(gm, 0.16, 1.9);
    const gl: THREE.Matrix4[] = [];
    let k = 0;
    for (let i = 0; i < count * 3 && k < count; i++) {
      const x = (r() * 2 - 1) * 160;
      const z = (r() * 2 - 1) * 160;
      const h = ground(x, z);
      if (h < 0.9 || Math.hypot(x, z) < 18 || t.normal(x, z).y < 0.85 || Math.hypot(x - VOLCANO.x, z - VOLCANO.z) < 60) continue;
      quat.setFromAxisAngle(up, r() * Math.PI);
      m4.compose(new THREE.Vector3(x, h, z), quat, new THREE.Vector3(1, 0.6 + r(), 1));
      gl.push(m4.clone());
      k++;
    }
    addChunked(w.scene, blade, gm, gl, { chunk: 60, cast: false, receive: true });
  }
}

/** Keep the sun's shadow box centred on the camera. */
export function updateEmber(camPos: THREE.Vector3) {
  // the sky dome travels with the camera so it never crosses the far plane
  emberEnv.sky?.position.copy(camPos);
  const sun = emberEnv.sun;
  if (!sun) return;
  const dir = emberEnv.sunDir;
  sun.target.position.copy(camPos);
  sun.position.copy(camPos).addScaledVector(dir, 120);
}
