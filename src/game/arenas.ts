import * as THREE from 'three';
import type { World } from './World';
import { CONTAINER_H, CONTAINER_L, CONTAINER_W } from './World';
import { makeBox } from './physics';
import { buildOutskirts } from './outskirts';
import type { Terrain } from './battle/terrain';

export type Side = 'north' | 'east' | 'south' | 'west';

export type ObjectiveType = 'repair' | 'collect' | 'hold' | 'none';

export interface ObjectiveDef {
  type: ObjectiveType;
  title: string; // short, e.g. "Restore power"
  brief: string; // one line shown at the start
  noun: string; // "Generators", "Data drives", "Uplink"
  points: THREE.Vector3[]; // stations / items / zone centre
  time: number; // repair seconds per station, or hold seconds
  radius: number;
}

export interface PressureDef {
  weights: { rushers: number; heavies: number; robots: number };
  interval: number;
  maxAlive: number;
  finale: { rushers: number; heavies: number; robots: number };
}

export interface ArenaDef {
  id: string;
  name: string;
  subtitle: string;
  half: number;
  palette: {
    bg: number;
    fog: number;
    fogDensity: number;
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    envSky: number;
    lamp: number;
    ground: number;
    rain: boolean;
    /** daytime maps: a sky reflection (sky, horizon, ground, sun colour, sun direction) instead of the night lamps */
    daylight?: { zenith: number; horizon: number; ground: number; sun: number; dir: THREE.Vector3 };
  };
  sides: Record<Side, 'fence' | 'wall' | 'none'>;
  gates: { name: string; side: Side; at: number }[];
  playerStart: THREE.Vector3;
  playerYaw: number;
  medkit: THREE.Vector3;
  ammo: THREE.Vector3;
  silhouettes?: [number, number, number, number, number][];
  objective: ObjectiveDef;
  extraction: THREE.Vector3;
  extractionLabel: string;
  pressure: PressureDef;
  sky?: 'night' | 'dusk' | 'none';
  /** tone-mapping exposure and bloom strength for this arena (defaults 1.05 / 0.45) */
  exposure?: number;
  bloom?: number;
  ground?: 'concrete' | 'grass';
  /** Battle fields with hills: replaces the flat ground. */
  terrain?: Terrain;
  /** Camera far plane / sky size for big maps. */
  far?: number;
  /** Skip the built-in medkit and grenade crate (battle fields bring their own loot). */
  noPickups?: boolean;
  build: (w: World) => void;
}

// ================================================================ 1. FREIGHT DEPOT
function buildDepot(w: World) {
  const A = w.half;
  const M = w.mats;
  const DOCK_H = 1.2;
  // warehouse wall with roller doors (west side)
  w.box([-A - 4, 0, -A - 2], [-A, 10, A + 2], M.wall);
  for (let z = -20; z <= 8; z += 7) {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2), M.door);
    d.position.set(-A + 0.03, DOCK_H + 2.1, z);
    d.rotation.y = Math.PI / 2;
    w.scene.add(d);
    const fr = new THREE.Mesh(new THREE.BoxGeometry(0.15, 4.5, 4.6), M.hazard);
    fr.position.set(-A + 0.01, DOCK_H + 2.2, z);
    w.scene.add(fr);
  }
  w.box([-A, 7.5, -26], [-A + 4.5, 7.8, 14], M.darkMetal, false);
  // loading dock + steps
  w.box([-A, 0, -24], [-24, DOCK_H, 12], M.dock);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.25, 36), M.hazard);
  edge.position.set(-23.97, DOCK_H - 0.13, -6);
  w.scene.add(edge);
  for (let z = -22; z <= 10; z += 3.5) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.5, 0.6), M.rubber);
    b.position.set(-23.9, 0.6, z);
    w.scene.add(b);
  }
  for (const [x, h] of [
    [-24, 0.9],
    [-23, 0.6],
    [-22, 0.3],
  ] as [number, number][])
    w.box([x, 0, 8.5], [x + 1, h, 12], M.dock);
  forklift(w, -19.9, -2, 0.12);
  w.crate(-27, -10, 1);
  w.crate(-27, -8.6, 2);
  w.crate(-29, 4, 1);
  // shortcut: dock -> container A -> B, C
  w.container(-21.8, -22, false, 0, 0);
  w.container(-19.36, -22, true, 0, 1);
  w.container(-13.3, -22, true, 0, 3);
  // centre stack (loop)
  w.container(-6.06, -2.44, true, 0, 1);
  w.container(0, -2.44, true, 0, 4);
  w.container(-3.03, -2.44, true, CONTAINER_H, 2);
  w.container(-6.06, 0, true, 0, 0);
  w.container(0, 0, true, 0, 3);
  w.crate(6.7, 1.0, 2);
  w.crate(6.7, 2.2, 1);
  // east
  w.container(22, -8, false, 0, 2);
  w.container(22, -8, false, CONTAINER_H, 0);
  w.container(22, -1.94, false, 0, 4);
  w.crate(25.05, 2.3, 2);
  w.crate(25.05, 3.5, 1);
  w.container(18, -24, true, 0, 1);
  w.container(14, 24, true, 0, 3);
  w.container(-2, 22.5, false, 0, 2);
  // low cover
  w.jersey(4, -14, true);
  w.jersey(-12, 12, true);
  w.jersey(17, 4, false);
  w.jersey(-4, 18.5, true);
  w.jersey(26, -20, false);
  w.jersey(-14, -9, false);
  w.crate(14, -8, 1);
  w.crate(15.2, -8, 1);
  w.crate(-12, -4, 1);
  w.crate(-13.2, -4, 2);
  w.crate(6, 13, 1);
  w.crate(-18, 22, 1);
  w.crate(20, 13, 1);
  w.barrel(-16, 25);
  w.barrel(-16.7, 25.4, 0x8a1c14);
  w.barrel(-15.3, 25.6);
  w.barrel(9, -20, 0x2f6a3a);
  w.barrel(9.7, -20.4, 0x1f5fa8);
  w.barrel(28, 18, 0x8a1c14);
  w.pallet(-8, 14);
  w.pallet(19, -14);
  w.pallet(-20, 18);
  // markings
  for (const l of [
    [-10, -7, 11, -7],
    [11, -7, 11, 9],
    [11, 9, -10, 9],
    [-10, 9, -10, -7],
    [-20, 16, 18, 16],
    [-20, -26, 26, -26],
  ])
    w.paintLine(l[0], l[1], l[2], l[3]);
  for (let z = -20; z <= 8; z += 4) w.paintLine(-24, z, -21, z, 0.12);
  // lights
  w.floodlight(28, -28, 8, -6, true, 420);
  w.floodlight(28, 28, 10, 8, false, 320);
  w.floodlight(-18, 28, -8, 8, true, 400);
  w.floodlight(-14, -28, -12, -10, false, 340, true);
  w.wallLamp(-31.6, 7, -16, -24, -16);
  w.wallLamp(-31.6, 7, 2, -24, 2);
  // outside: stacked containers for depth
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(CONTAINER_L, CONTAINER_H, CONTAINER_W), w.containerMats[i % 5]);
    m.position.set(-20 + i * 7, CONTAINER_H / 2 + (i % 2) * CONTAINER_H, -38);
    w.scene.add(m);
    const m2 = m.clone();
    m2.position.set(-25 + i * 6.5, CONTAINER_H / 2, 39);
    w.scene.add(m2);
  }
}

function forklift(w: World, x: number, z: number, rot: number) {
  const g = new THREE.Group();
  const M = w.mats;
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, px: number, py: number, pz: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };
  add(new THREE.BoxGeometry(2.2, 1.0, 1.2), M.forklift, 0, 0.75, 0);
  add(new THREE.BoxGeometry(0.7, 0.8, 1.15), M.darkMetal, 0.95, 0.75, 0);
  add(new THREE.BoxGeometry(0.6, 0.12, 0.5), M.rubber, 0.1, 1.32, 0);
  add(new THREE.BoxGeometry(0.5, 0.5, 0.08), M.rubber, 0.35, 1.6, 0);
  for (const sx of [-0.55, 0.55]) for (const sz of [-0.55, 0.55]) add(new THREE.BoxGeometry(0.07, 1.0, 0.07), M.darkMetal, sx * 0.9, 1.75, sz);
  add(new THREE.BoxGeometry(1.2, 0.06, 1.2), M.darkMetal, 0, 2.25, 0);
  add(new THREE.BoxGeometry(0.12, 2.5, 0.12), M.metal, -1.15, 1.25, -0.4);
  add(new THREE.BoxGeometry(0.12, 2.5, 0.12), M.metal, -1.15, 1.25, 0.4);
  add(new THREE.BoxGeometry(0.1, 0.4, 1.0), M.metal, -1.2, 0.35, 0);
  add(new THREE.BoxGeometry(1.2, 0.06, 0.12), M.metal, -1.8, 0.12, -0.3);
  add(new THREE.BoxGeometry(1.2, 0.06, 0.12), M.metal, -1.8, 0.12, 0.3);
  for (const wx of [-0.7, 0.7])
    for (const wz of [-0.62, 0.62]) {
      const wh = add(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 16), M.rubber, wx, 0.3, wz);
      wh.rotation.x = Math.PI / 2;
    }
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  w.scene.add(g);
  w.colliders.push(makeBox(x - 1.1, 0, z - 0.65, x + 1.3, 1.3, z + 0.65));
  w.colliders.push(makeBox(x - 1.25, 0, z - 0.6, x - 1.05, 2.5, z + 0.6));
  w.colliders.push(makeBox(x - 0.65, 2.2, z - 0.65, x + 0.65, 2.3, z + 0.65));
}

// ================================================================ 2. RAIL YARD
function boxcar(w: World, x: number, z0: number, z1: number, color: number) {
  const H = 3.6;
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0.35 });
  w.box([x - 1.45, 0.9, z0], [x + 1.45, H, z1], mat);
  w.box([x - 1.2, 0.35, z0 + 0.3], [x + 1.2, 0.9, z1 - 0.3], w.mats.darkMetal, false);
  w.collider([x - 1.45, 0, z0 + 0.3], [x + 1.45, 0.9, z1 - 0.3]);
  // ribs + sliding door
  for (let z = z0 + 0.8; z < z1; z += 1.4) {
    w.box([x - 1.5, 0.95, z], [x + 1.5, H - 0.05, z + 0.12], w.mats.rust, false, false);
  }
  w.box([x - 1.52, 1.1, (z0 + z1) / 2 - 1.2], [x + 1.52, 3.2, (z0 + z1) / 2 + 1.2], w.mats.darkMetal, false, false);
  for (const zz of [z0 + 1.6, z1 - 1.6])
    for (const sx of [-0.8, 0.8]) {
      const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.2, 14), w.mats.darkMetal);
      wh.rotation.z = Math.PI / 2;
      wh.position.set(x + sx, 0.42, zz);
      w.scene.add(wh);
    }
}

function flatcar(w: World, x: number, z0: number, z1: number) {
  w.box([x - 1.45, 0.9, z0], [x + 1.45, 1.25, z1], w.mats.rust);
  w.box([x - 1.2, 0.35, z0 + 0.3], [x + 1.2, 0.9, z1 - 0.3], w.mats.darkMetal, false);
  w.collider([x - 1.45, 0, z0 + 0.3], [x + 1.45, 0.9, z1 - 0.3]);
  // lashed cargo on top
  const mid = (z0 + z1) / 2;
  w.crate(x - 0.6, mid - 2, 1, 1.25);
  w.crate(x + 0.6, mid - 2, 1, 1.25);
  w.crate(x, mid + 2.5, 2, 1.25);
}

function track(w: World, x: number, A: number) {
  w.box([x - 1.6, 0, -A], [x + 1.6, 0.08, A], w.mats.gravel, false, false);
  for (let z = -A + 0.4; z < A; z += 0.9) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.22), w.mats.sleeper);
    s.position.set(x, 0.1, z);
    s.receiveShadow = true;
    w.scene.add(s);
  }
  for (const sx of [-0.72, 0.72]) w.box([x + sx - 0.04, 0.12, -A], [x + sx + 0.04, 0.22, A], w.mats.rail, false, false);
}

function buildRailYard(w: World) {
  const A = w.half;
  const M = w.mats;
  track(w, -9, A);
  track(w, 9, A);
  // west line: boxcar, flatcar, boxcar with gaps to cross
  boxcar(w, -9, -30, -17, 0x5b2a22);
  flatcar(w, -9, -13, -2);
  boxcar(w, -9, 2, 15, 0x2a3f5b);
  // east line
  flatcar(w, 9, -24, -13);
  boxcar(w, 9, -9, 4, 0x6b5a2a);
  boxcar(w, 9, 8, 21, 0x3c4a33);
  // tank car (round body on a frame)
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 10, 20), new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.35, metalness: 0.7 }));
  tank.rotation.x = Math.PI / 2;
  tank.position.set(-9, 2.3, 24);
  tank.castShadow = true;
  w.scene.add(tank);
  w.collider([-10.4, 0, 19], [-7.6, 3.7, 29]);
  // station platform along the east wall
  w.box([22, 0, -26], [A, 1.0, 26], M.dock);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 52), M.hazard);
  edge.position.set(22.2, 1.02, 0);
  w.scene.add(edge);
  w.steps(21, -2, -1, 0, 1.0, 4);
  w.steps(21, 18, -1, 0, 1.0, 3);
  // canopy pillars + roof
  for (let z = -22; z <= 22; z += 11) {
    w.box([26.8, 1.0, z - 0.2], [27.2, 5.6, z + 0.2], M.metal);
  }
  w.box([23, 5.6, -26], [A, 5.9, 26], M.darkMetal, false);
  for (let z = -20; z <= 20; z += 10) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, 2.5), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xdff2ff, emissiveIntensity: 4 }));
    strip.position.set(25, 5.55, z);
    w.scene.add(strip);
  }
  w.wallLamp(25, 5.4, -12, 23, -12, 0xdff2ff, 80);
  w.wallLamp(25, 5.4, 12, 23, 12, 0xdff2ff, 80);
  // benches / crates on platform
  w.box([29, 1.0, -8], [30.4, 1.5, -5], M.wood);
  w.box([29, 1.0, 6], [30.4, 1.5, 9], M.wood);
  // gantry crane over the yard
  for (const x of [-20, 18]) for (const z of [-1, 3]) w.box([x - 0.5, 0, z - 0.5], [x + 0.5, 10, z + 0.5], M.forklift);
  w.box([-21, 10, -1.5], [19, 11.2, 3.5], M.forklift, false);
  const hook = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.6, 2.6), M.darkMetal);
  hook.position.set(0, 8.4, 1);
  w.scene.add(hook);
  // signal box hut (west)
  w.box([-28, 0, -6], [-22, 3.4, 0], M.wall);
  w.box([-28.5, 3.4, -6.5], [-21.5, 3.7, 0.5], M.darkMetal);
  const win = new THREE.Mesh(new THREE.PlaneGeometry(4, 1.2), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffc070, emissiveIntensity: 1.6 }));
  win.position.set(-21.98, 2.2, -3);
  win.rotation.y = Math.PI / 2;
  w.scene.add(win);
  w.crate(-21.2, 1.5, 1);
  // ballast piles, sleepers stacks = low cover
  w.box([-20, 0, -18], [-16, 0.9, -15.5], M.sleeper);
  w.box([-20, 0, 14], [-17, 0.9, 17], M.sleeper);
  w.box([14, 0, -28], [18, 0.9, -26], M.sleeper);
  w.jersey(0, -12, true);
  w.jersey(0, 12, true);
  w.jersey(-3, 22, true);
  w.jersey(17, 10, false);
  w.crate(2.5, -20, 1);
  w.crate(-2, 27, 2);
  w.crate(-17, 6, 1);
  w.crate(-18.2, 6, 2);
  w.barrel(3, 4);
  w.barrel(3.7, 4.4, 0x8a1c14);
  w.barrel(-25, 20, 0x2f6a3a);
  w.container(-30, 10, false, 0, 2);
  w.container(-30, 22, false, 0, 4);
  w.container(-30, 22, false, CONTAINER_H, 1);
  // signals
  for (const [x, z, c] of [
    [-11.5, -32, 0xff2020],
    [11.5, 31, 0x20ff60],
    [-6.5, 30, 0x20ff60],
  ] as [number, number, number][]) {
    w.box([x - 0.1, 0, z - 0.1], [x + 0.1, 4, z + 0.1], M.darkMetal, false);
    w.glow(x, 4.2, z, c, 0.16);
  }
  // sodium lights
  w.floodlight(-26, -26, -9, -10, true, 520);
  w.floodlight(-26, 28, -8, 10, false, 460, true);
  w.floodlight(16, -30, 9, -8, true, 520);
  w.floodlight(16, 30, 6, 12, false, 460);
  w.floodlight(-2, 0, 0, 14, false, 300);
}

// ================================================================ 3. DOCKSIDE TERMINAL
function buildDockside(w: World) {
  const A = w.half;
  const M = w.mats;
  // quay edge + water on the south side
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 60),
    new THREE.MeshStandardMaterial({ color: 0x06121a, roughness: 0.08, metalness: 0.6, envMapIntensity: 1.6 }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, -1.6, A + 31);
  w.scene.add(water);
  w.box([-A - 10, -2, A], [A + 10, 0.02, A + 1.2], M.darkMetal, false, false); // quay wall cap
  w.box([-A - 10, -6, A + 1.2], [A + 10, -1.6, A + 1.4], M.bg, false, false);
  w.collider([-A, 0, A], [A, 6, A + 1]); // invisible railing collider
  for (let x = -A + 2; x < A; x += 6) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.6, 12), M.darkMetal);
    b.position.set(x, 0.3, A - 0.4);
    w.scene.add(b);
    w.collider([x - 0.3, 0, A - 0.7], [x + 0.3, 0.6, A - 0.1]);
  }
  for (let x = -A; x < A; x += 2) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.1, 0.06), M.hazard);
    post.position.set(x, 0.55, A - 0.05);
    w.scene.add(post);
  }
  w.box([-A, 1.05, A - 0.1], [A, 1.12, A], M.hazard, false, false);
  // distant ship hull + lights
  const hull = new THREE.Mesh(new THREE.BoxGeometry(90, 14, 16), new THREE.MeshStandardMaterial({ color: 0x14181d, roughness: 0.8 }));
  hull.position.set(-10, 3, A + 38);
  w.scene.add(hull);
  for (let i = 0; i < 12; i++) w.glow(-50 + i * 8, 10.5, A + 30, i % 3 ? 0xfff0c0 : 0xff4030, 0.18);
  // ship-to-shore crane base in the centre
  for (const x of [-6, 6]) for (const z of [-7, 7]) w.box([x - 0.6, 0, z - 0.6], [x + 0.6, 14, z + 0.6], M.forklift);
  for (const x of [-6, 6]) w.box([x - 0.5, 13, -7.6], [x + 0.5, 14.2, 7.6], M.forklift, false);
  w.box([-7, 14.2, -9], [7, 15.6, 9], M.forklift, false);
  const boom = new THREE.Mesh(new THREE.BoxGeometry(2, 1.4, 60), M.forklift);
  boom.position.set(0, 16, 12);
  w.scene.add(boom);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(3, 2.2, 3), M.darkMetal);
  cabin.position.set(0, 12.5, 9);
  w.scene.add(cabin);
  w.glow(-7, 15.7, -9, 0xff2020, 0.2);
  w.glow(7, 15.7, 9, 0xff2020, 0.2);
  // container under the crane on a trailer
  w.container(-3.03, -1.22, true, 1.0, 1);
  w.collider([-3.03, 0, -1.22], [3.03, 1.0, 1.22]);
  w.box([-3.2, 0.5, -1.3], [3.2, 1.0, 1.3], M.darkMetal, false);
  // container maze: rows of stacks
  const rows: [number, number, boolean, number, number][] = [
    // x0, z0, alongX, layers, color
    [-30, -26, true, 2, 0],
    [-30, -22.5, true, 1, 3],
    [-22, -26, true, 1, 2],
    [14, -26, true, 1, 4],
    [22, -26, true, 1, 1],
    [22, -22.5, true, 2, 0],
    [-24, -12, false, 2, 1],
    [-27, -4, false, 1, 4],
    [20, -12, false, 2, 3],
    [25, -10, false, 1, 2],
    [-26, 8, true, 2, 2],
    [-26, 12, true, 1, 0],
    [18, 10, true, 2, 1],
    [22, 14, true, 1, 3],
    [-14, 18, true, 1, 4],
    [10, 20, true, 1, 2],
  ];
  for (const [x, z, ax, layers, c] of rows) for (let l = 0; l < layers; l++) w.container(x, z, ax, l * CONTAINER_H, c + l);
  // climb steps onto single-high stacks
  w.crate(-23, -19.4, 1);
  w.crate(-23, -20.6, 2);
  w.crate(23.3, -19.6, 1);
  w.crate(-12.8, 21.4, 1);
  w.crate(-12.8, 22.6, 2);
  // raised catwalk linking the two north stacks (height 2.6) with stairs
  w.box([-16, CONTAINER_H - 0.2, -25.6], [14, CONTAINER_H, -23.4], M.metal);
  for (let x = -15.5; x < 14; x += 2.5) w.box([x - 0.1, 0, -25.5], [x + 0.1, CONTAINER_H - 0.2, -25.3], M.darkMetal);
  w.box([-16, CONTAINER_H, -25.6], [14, CONTAINER_H + 1.0, -25.5], M.hazard, true, false);
  w.steps(-3, -14.4, 0, -1, CONTAINER_H, 2.4, M.metal);
  // reach stacker vehicle
  const rs = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(3, 2.2, 6.5), M.forklift);
  body.position.y = 1.6;
  rs.add(body);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2, 1.6, 2), M.darkMetal);
  cab.position.set(0.4, 3.3, -0.5);
  rs.add(cab);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 8), M.forklift);
  arm.position.set(0, 4.5, 3.2);
  arm.rotation.x = -0.35;
  rs.add(arm);
  for (const sx of [-1.3, 1.3])
    for (const sz of [-2.2, 2.2]) {
      const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.6, 16), M.rubber);
      wh.rotation.z = Math.PI / 2;
      wh.position.set(sx, 0.75, sz);
      rs.add(wh);
    }
  rs.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  rs.position.set(14, 0, 2);
  w.scene.add(rs);
  w.collider([12.5, 0, -1.25], [15.5, 2.7, 5.25]);
  // low cover
  w.jersey(-10, 4, false);
  w.jersey(10, -6, false);
  w.jersey(0, 14, true);
  w.jersey(-16, -2, true);
  w.jersey(28, 0, false);
  w.crate(-4, 24, 1);
  w.crate(5, -14, 1);
  w.crate(6.2, -14, 2);
  w.crate(-18, 22, 1);
  w.barrel(18, 24);
  w.barrel(18.7, 24.4, 0x8a1c14);
  w.barrel(-8, -16, 0x2f6a3a);
  w.barrel(-30, 2, 0x1f5fa8);
  // markings
  for (let x = -24; x <= 24; x += 8) w.paintLine(x, 26, x + 4, 26, 0.18, M.white);
  w.paintLine(-30, -16, 30, -16, 0.15);
  w.paintLine(-30, 6, 30, 6, 0.15);
  // lights: cold LED + sodium mix
  w.floodlight(-30, -30, -10, -10, true, 380, false, 0xd6ecff);
  w.floodlight(30, -30, 10, -10, false, 360, false, 0xd6ecff);
  w.floodlight(-30, 28, -8, 10, true, 380, false, 0xffb066);
  w.floodlight(30, 28, 8, 12, false, 340, true, 0xffb066);
  // crane boom sweep light (animated)
  const beacon = new THREE.SpotLight(0xffd080, 120, 50, Math.PI / 9, 0.5, 1.4);
  beacon.position.set(0, 15, 0);
  w.scene.add(beacon, beacon.target);
  w.animated.push((t) => {
    beacon.target.position.set(Math.sin(t * 0.35) * 22, 0, Math.cos(t * 0.35) * 18);
  });
}

// ================================================================ defs
export const ARENAS: ArenaDef[] = [
  {
    id: 'depot',
    name: 'Freight Depot',
    subtitle: 'Loading bays, containers, a dead forklift',
    half: 32,
    palette: { bg: 0x070a10, fog: 0x0b1018, fogDensity: 0.021, hemiSky: 0x3a4c6e, hemiGround: 0x0a0a0c, hemiIntensity: 0.55, envSky: 0x0b1220, lamp: 0xffe7c4, ground: 0x9aa0a8, rain: true },
    sides: { north: 'fence', east: 'fence', south: 'fence', west: 'none' },
    gates: [
      { name: 'NORTH', side: 'north', at: 12 },
      { name: 'EAST', side: 'east', at: -12 },
      { name: 'SOUTH', side: 'south', at: -12 },
    ],
    playerStart: new THREE.Vector3(12, 0, 10),
    playerYaw: 0,
    medkit: new THREE.Vector3(28, 0, 10),
    ammo: new THREE.Vector3(-27, 1.2, 0),
    silhouettes: [
      [-10, -55, 30, 14, 10],
      [30, -50, 20, 9, 18],
      [55, 0, 12, 12, 40],
      [50, 40, 20, 8, 20],
      [0, 55, 40, 11, 10],
    ],
    objective: {
      type: 'repair',
      title: 'Restore power',
      brief: 'Repair the 3 generators (hold E) so the north gate opens',
      noun: 'Generators',
      points: [new THREE.Vector3(-27, 1.2, -16), new THREE.Vector3(20, 0, -18), new THREE.Vector3(-7, 0, 20)],
      time: 7,
      radius: 2.4,
    },
    extraction: new THREE.Vector3(12, 0, -27),
    extractionLabel: 'Truck at the north gate',
    pressure: { weights: { rushers: 6, heavies: 1.5, robots: 1.5 }, interval: 2.4, maxAlive: 5, finale: { rushers: 5, heavies: 2, robots: 2 } },
    sky: 'night',
    build: buildDepot,
  },
  {
    id: 'outskirts',
    name: 'Outskirts',
    subtitle: 'Abandoned farm, open fields and treelines at dusk',
    half: 40,
    palette: { bg: 0x6b5a52, fog: 0x8a7462, fogDensity: 0.011, hemiSky: 0xb9a48e, hemiGround: 0x3a3424, hemiIntensity: 0.7, envSky: 0x5a4a44, lamp: 0xffc890, ground: 0xffffff, rain: false },
    sides: { north: 'fence', east: 'fence', south: 'fence', west: 'fence' },
    gates: [
      { name: 'NORTH TRACK', side: 'north', at: 6 },
      { name: 'EAST FIELD', side: 'east', at: -6 },
      { name: 'WEST FIELD', side: 'west', at: 8 },
    ],
    playerStart: new THREE.Vector3(0, 0, 30),
    playerYaw: 0,
    medkit: new THREE.Vector3(-6, 0, 3),
    ammo: new THREE.Vector3(9, 0, -6.5),
    objective: {
      type: 'collect',
      title: 'Recover the data drives',
      brief: 'Find the 4 data drives hidden around the abandoned farm',
      noun: 'Data drives',
      points: [new THREE.Vector3(-17.8, 0.95, -12.1), new THREE.Vector3(17, 3.0, -21.5), new THREE.Vector3(25.1, 0.55, 14.9), new THREE.Vector3(-25.6, 1.35, 20.7)],
      time: 0,
      radius: 1.6,
    },
    extraction: new THREE.Vector3(0, 0, 35),
    extractionLabel: 'Pickup truck on the south road',
    pressure: { weights: { rushers: 6, heavies: 2, robots: 2.5 }, interval: 2.1, maxAlive: 6, finale: { rushers: 6, heavies: 2, robots: 3 } },
    sky: 'dusk',
    exposure: 0.92,
    bloom: 0.28,
    ground: 'grass',
    build: buildOutskirts,
  },
  {
    id: 'rail',
    name: 'Rail Yard',
    subtitle: 'Boxcars, flatcars, a station platform',
    half: 32,
    palette: { bg: 0x0a0806, fog: 0x15100a, fogDensity: 0.02, hemiSky: 0x6a5238, hemiGround: 0x0c0a08, hemiIntensity: 0.62, envSky: 0x1a120a, lamp: 0xffb066, ground: 0x8a8a86, rain: false },
    sides: { north: 'fence', east: 'wall', south: 'fence', west: 'fence' },
    gates: [
      { name: 'NORTH LINE', side: 'north', at: -1 },
      { name: 'SOUTH LINE', side: 'south', at: 1 },
      { name: 'WEST', side: 'west', at: -14 },
    ],
    playerStart: new THREE.Vector3(0, 0, 18),
    playerYaw: 0,
    medkit: new THREE.Vector3(28, 1.0, 0),
    ammo: new THREE.Vector3(-20, 0, -6),
    silhouettes: [
      [-50, 0, 14, 18, 60],
      [0, -55, 60, 10, 12],
      [0, 55, 60, 8, 12],
    ],
    objective: {
      type: 'hold',
      title: 'Hold the signal box',
      brief: 'Stay in the zone by the signal box while the train powers up',
      noun: 'Train power',
      points: [new THREE.Vector3(-18.5, 0, -3)],
      time: 45,
      radius: 4.5,
    },
    extraction: new THREE.Vector3(28, 1.0, -18),
    extractionLabel: 'Board the train at the platform',
    pressure: { weights: { rushers: 5, heavies: 1.5, robots: 3 }, interval: 2.0, maxAlive: 6, finale: { rushers: 6, heavies: 2, robots: 3 } },
    sky: 'night',
    build: buildRailYard,
  },
  {
    id: 'dock',
    name: 'Dockside Terminal',
    subtitle: 'Container maze under a ship-to-shore crane',
    half: 34,
    palette: { bg: 0x05090d, fog: 0x0a1218, fogDensity: 0.022, hemiSky: 0x2e4a5e, hemiGround: 0x08090a, hemiIntensity: 0.55, envSky: 0x0a1622, lamp: 0xd6ecff, ground: 0x8e959c, rain: true },
    sides: { north: 'fence', east: 'fence', south: 'none', west: 'fence' },
    gates: [
      { name: 'NORTH-WEST', side: 'north', at: -8 },
      { name: 'NORTH-EAST', side: 'north', at: 8 },
      { name: 'EAST', side: 'east', at: -2 },
    ],
    playerStart: new THREE.Vector3(0, 0, 24),
    playerYaw: 0,
    medkit: new THREE.Vector3(-29, 0, -2),
    ammo: new THREE.Vector3(26, 0, 22),
    silhouettes: [
      [-55, -10, 20, 16, 30],
      [55, -20, 18, 22, 24],
      [0, -58, 70, 12, 10],
    ],
    objective: {
      type: 'hold',
      title: 'Defend the uplink',
      brief: 'Hold the zone under the crane while the uplink calls the boat',
      noun: 'Uplink',
      points: [new THREE.Vector3(0, 0, 5)],
      time: 55,
      radius: 5,
    },
    extraction: new THREE.Vector3(0, 0, 30),
    extractionLabel: 'Boat at the quay',
    pressure: { weights: { rushers: 6, heavies: 2, robots: 3.5 }, interval: 1.7, maxAlive: 7, finale: { rushers: 8, heavies: 3, robots: 4 } },
    sky: 'night',
    build: buildDockside,
  },
];
