import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Terrain, fbm, rng, smoothstep } from './terrain';
import type { World } from '../World';
import { makeBox } from '../physics';
import * as T from '../textures';
import { treeGeometries, wallWithOpenings } from '../outskirts';
import { QUALITY, settings } from '../settings';

// ---------------------------------------------------------------- layout
export const HALF = 160;
export const WATER = 0;
export const riverZ = (x: number) => 70 + 22 * Math.sin(x / 38);
export const LAKE = new THREE.Vector2(60, riverZ(60));
export const LAKE_R = 34;
export const ISLAND_R = 12;
export const MOUNTAINS = [
  { x: -95, z: -80, h: 50, r: 38 },
  { x: 100, z: -95, h: 38, r: 30 },
];
export const VOLCANO = { x: -5, z: -122, rim: 46, crater: 11, outer: 50, lava: 38.4 };
const PLAZA_H = 2.2;

function heightFn(x: number, z: number) {
  let h = 2 + fbm(x / 60, z / 60, 3) * 2.4 + fbm(x / 17, z / 17, 9, 3) * 0.6;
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
  h += smoothstep(138, 158, de) * 26;
  // river and lake carve
  const dr = Math.abs(z - riverZ(x));
  const river = THREE.MathUtils.lerp(-1.4, h, smoothstep(8, 16, dr));
  const dl = Math.hypot(x - LAKE.x, z - LAKE.y);
  const lake = THREE.MathUtils.lerp(-1.9, h, smoothstep(LAKE_R - 8, LAKE_R + 4, dl));
  h = Math.min(h, river, lake);
  // island in the lake
  const di = Math.hypot(x - LAKE.x, z - LAKE.y);
  h = Math.max(h, -1.9 + 6.8 * (1 - smoothstep(3, ISLAND_R + 2, di)));
  return h;
}

let terrain: Terrain | null = null;
export function emberTerrain() {
  if (!terrain) terrain = new Terrain(HALF, 2, heightFn);
  return terrain;
}

/** Runtime handles for the built island (sun follows the camera, lava glows). */
export const emberEnv: {
  sun: THREE.DirectionalLight | null;
  sky: Sky | null;
  hemi: THREE.HemisphereLight | null;
  lava: THREE.MeshStandardMaterial | null;
  lavaLight: THREE.PointLight | null;
  smoke: THREE.Points | null;
} = { sun: null, sky: null, hemi: null, lava: null, lavaLight: null, smoke: null };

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
  if (dv < 75) c.lerp(new THREE.Color(0.3 + n * 0.06, 0.27, 0.25), 1 - smoothstep(35, 75, dv));
  if (dv < VOLCANO.crater + 1) c.setRGB(0.45, 0.16, 0.08);
  const dc = Math.hypot(x, z);
  if (dc < 20) c.lerp(new THREE.Color(0.5, 0.48, 0.44), 1 - smoothstep(14, 20, dc));
  c.convertSRGBToLinear(); // picked as sRGB, the renderer works in linear
}

function buildSky(w: World, far: number) {
  const sky = new Sky();
  (sky as unknown as THREE.Mesh).geometry = new THREE.SphereGeometry(1, 32, 16);
  sky.scale.setScalar(far * 0.85);
  const u = sky.material.uniforms;
  u.turbidity.value = 6;
  u.rayleigh.value = 1.6;
  u.mieCoefficient.value = 0.005;
  u.mieDirectionalG.value = 0.8;
  u.sunPosition.value.setFromSphericalCoords(1, THREE.MathUtils.degToRad(55), THREE.MathUtils.degToRad(-35));
  (sky.material as THREE.ShaderMaterial).fog = false;
  w.scene.add(sky);
  w.scene.background = new THREE.Color(w.def.palette.fog);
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

function shack(w: World, x: number, z: number, sx: number, sz: number, ground: (x: number, z: number) => number) {
  const ys = [ground(x - sx / 2, z - sz / 2), ground(x + sx / 2, z - sz / 2), ground(x - sx / 2, z + sz / 2), ground(x + sx / 2, z + sz / 2), ground(x, z)];
  const base = Math.max(...ys);
  const low = Math.min(...ys);
  const wall = new THREE.MeshStandardMaterial({ map: T.plankTexture('#7a6248', 7), roughness: 0.9 });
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
  const roof = w.box([x0 - 0.4, base + H, z0 - 0.4], [x1 + 0.4, base + H + 0.18, z1 + 0.4], w.mats.rust);
  roof.rotation.z = 0.06;
  return base;
}

function watchtower(w: World, x: number, z: number, ground: (x: number, z: number) => number) {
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

function rock(w: World, x: number, z: number, s: number, ground: (x: number, z: number) => number, mat: THREE.Material, r: () => number) {
  const y = ground(x, z);
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), mat);
  m.scale.set(1 + r() * 0.5, 0.6 + r() * 0.4, 1 + r() * 0.5);
  m.rotation.set(r() * 3, r() * 3, r() * 3);
  m.position.set(x, y + s * 0.25, z);
  m.castShadow = m.receiveShadow = true;
  w.scene.add(m);
  const hx = s * m.scale.x * 0.7;
  const hz = s * m.scale.z * 0.7;
  w.colliders.push(makeBox(x - hx, y - 1, z - hz, x + hx, y + s * m.scale.y * 0.85, z + hz));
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
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER;
  w.scene.add(water);

  // light
  buildSky(w, far);
  const hemi = new THREE.HemisphereLight(0xcfe2ff, 0x4a4030, 0.75);
  w.scene.add(hemi);
  emberEnv.hemi = hemi;
  const sun = new THREE.DirectionalLight(0xfff1d8, 2.4);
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

  // invisible walls at the edge of the map
  const E = HALF - 2;
  w.collider([-HALF, -10, -HALF], [HALF, 80, -E]);
  w.collider([-HALF, -10, E], [HALF, 80, HALF]);
  w.collider([-HALF, -10, -HALF], [-E, 80, HALF]);
  w.collider([E, -10, -HALF], [HALF, 80, HALF]);

  // ------------------------------------------------ the cornucopia (loot centre)
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(15, 15.6, 0.4, 48), w.mats.dock);
  pad.position.set(0, PLAZA_H - 0.15, 0);
  pad.receiveShadow = true;
  w.scene.add(pad);
  for (const [px, pz] of [
    [-7, -7],
    [7, -7],
    [-7, 7],
    [7, 7],
  ])
    w.box([px - 0.35, PLAZA_H, pz - 0.35], [px + 0.35, PLAZA_H + 6, pz + 0.35], w.mats.darkMetal);
  w.box([-8.5, PLAZA_H + 6, -8.5], [8.5, PLAZA_H + 6.3, 8.5], w.mats.rust);
  const glow = new THREE.PointLight(0xffc070, 30, 22, 1.6);
  glow.position.set(0, PLAZA_H + 5.2, 0);
  w.scene.add(glow);
  // supply crates in a ring, low enough to vault
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    w.crate(Math.cos(a) * 11.5, Math.sin(a) * 11.5, i % 2 ? 1 : 2, PLAZA_H);
  }
  w.box([-1.2, PLAZA_H, -0.8], [1.2, PLAZA_H + 0.9, 0.8], w.containerMats[2]);

  // ------------------------------------------------ bridge over the river
  {
    const bx = -40;
    const zc = riverZ(bx);
    const z0 = zc - 15;
    const z1 = zc + 15;
    const deck = 2.6;
    w.box([bx - 2, deck - 0.3, z0], [bx + 2, deck, z1], w.mats.wood);
    for (const s of [-1, 1]) w.box([bx + s * 2 - 0.08, deck, z0], [bx + s * 2 + 0.08, deck + 1, z1], w.mats.wood);
    for (const zz of [zc - 6, zc, zc + 6]) w.box([bx - 1.8, -2, zz - 0.3], [bx + 1.8, deck - 0.3, zz + 0.3], w.mats.gravel, false);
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
  boat(w, -92, riverZ(-92) - 9, true, ground(-92, riverZ(-92) - 9) + 0.1, 0.12, 0xffffff);
  boat(w, 34, 112, false, -0.6, -0.18, 0xd8d0c0);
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
  shack(w, -58, 18, 5, 4, ground);
  shack(w, 78, -8, 5.5, 4.5, ground);
  shack(w, -30, 30, 4.5, 4, ground);
  shack(w, -60, -44, 6, 5, ground);
  watchtower(w, 60, -48, ground);
  watchtower(w, -110, 30, ground);

  // explosive fuel drums near the boats and the cabin
  w.barrel(-88, riverZ(-88) - 13, 0x8a1c14);
  w.barrel(-87.3, riverZ(-88) - 13.6, 0x1f5fa8);
  w.barrel(-62.5, -40.5, 0x8a1c14);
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
    if (Math.max(Math.abs(x), Math.abs(z)) > 150) return false;
    if (Math.hypot(x - VOLCANO.x, z - VOLCANO.z) < 52) return false;
    if (Math.abs(x + 40) < 5 && Math.abs(z - riverZ(-40)) < 20) return false;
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
  for (let i = 0; i < 26; i++) clusters.push([(r() * 2 - 1) * 140, (r() * 2 - 1) * 140, 10 + r() * 22, 12 + Math.floor(r() * 26)]);
  const place = (x: number, z: number) => {
    if (!okForTree(x, z)) return;
    const h = ground(x, z);
    const s = 0.8 + r() * 0.7;
    const pine = h > 9 || r() < 0.55;
    quat.setFromAxisAngle(up, r() * Math.PI * 2);
    m4.compose(new THREE.Vector3(x, h - 0.2, z), quat, new THREE.Vector3(s, s * (0.9 + r() * 0.4), s));
    trunks.push(m4.clone());
    (pine ? pines : leaves).push(m4.clone());
    const tr = 0.3 * s;
    w.colliders.push(makeBox(x - tr, h - 1, z - tr, x + tr, h + 6 * s, z + tr));
  };
  for (const [cx, cz, rad, n] of clusters) for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * rad;
    place(cx + Math.cos(a) * d, cz + Math.sin(a) * d);
  }
  while (tries++ < 500) place((r() * 2 - 1) * 150, (r() * 2 - 1) * 150);
  const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((mm, i) => im.setMatrixAt(i, mm));
    im.castShadow = true;
    im.receiveShadow = true;
    w.scene.add(im);
  };
  inst(geos.trunk, bark, trunks);
  inst(geos.pine, pineMat, pines);
  inst(geos.leaf, leafMat, leaves);

  // dead trees on the volcano's flanks
  const dead: THREE.Matrix4[] = [];
  for (let i = 0; i < 40; i++) {
    const a = r() * Math.PI * 2;
    const d = 30 + r() * 28;
    const x = VOLCANO.x + Math.cos(a) * d;
    const z = VOLCANO.z + Math.sin(a) * d;
    if (Math.max(Math.abs(x), Math.abs(z)) > 150) continue;
    const h = ground(x, z);
    quat.setFromEuler(new THREE.Euler((r() - 0.5) * 0.3, r() * 6, (r() - 0.5) * 0.3));
    m4.compose(new THREE.Vector3(x, h - 0.2, z), quat, new THREE.Vector3(1, 0.8 + r() * 0.5, 1));
    dead.push(m4.clone());
  }
  inst(geos.trunk, new THREE.MeshStandardMaterial({ color: 0x1c1816, roughness: 1 }), dead);

  const rockMat = new THREE.MeshStandardMaterial({ color: 0x6e6a64, roughness: 0.95, flatShading: true });
  for (let i = 0; i < 140; i++) {
    const x = (r() * 2 - 1) * 148;
    const z = (r() * 2 - 1) * 148;
    if (Math.hypot(x, z) < 24 || ground(x, z) < 0.3) continue;
    rock(w, x, z, 0.6 + r() * 1.6, ground, rockMat, r);
  }
  // big boulders around the plaza for cover
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.3;
    rock(w, Math.cos(a) * 26, Math.sin(a) * 26, 1.6 + r() * 0.8, ground, rockMat, r);
  }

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
    const im = new THREE.InstancedMesh(blade, gm, count);
    let k = 0;
    for (let i = 0; i < count * 3 && k < count; i++) {
      const x = (r() * 2 - 1) * 120;
      const z = (r() * 2 - 1) * 120;
      const h = ground(x, z);
      if (h < 0.9 || Math.hypot(x, z) < 18 || t.normal(x, z).y < 0.85 || Math.hypot(x - VOLCANO.x, z - VOLCANO.z) < 60) continue;
      quat.setFromAxisAngle(up, r() * Math.PI);
      m4.compose(new THREE.Vector3(x, h, z), quat, new THREE.Vector3(1, 0.6 + r(), 1));
      im.setMatrixAt(k++, m4);
    }
    im.count = k;
    w.scene.add(im);
  }
}

/** Keep the sun's shadow box centred on the camera. */
export function updateEmber(camPos: THREE.Vector3) {
  // the sky dome travels with the camera so it never crosses the far plane
  emberEnv.sky?.position.copy(camPos);
  const sun = emberEnv.sun;
  if (!sun) return;
  const dir = new THREE.Vector3(0.55, 0.75, 0.37).normalize();
  sun.target.position.copy(camPos);
  sun.position.copy(camPos).addScaledVector(dir, 120);
}
