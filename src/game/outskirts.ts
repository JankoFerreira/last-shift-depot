import * as THREE from 'three';
import { rng } from './battle/terrain';
import { addWind } from './battle/gfx';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { World } from './World';
import { makeBox } from './physics';
import * as T from './textures';
import { QUALITY, settings } from './settings';

// ================================================================ OUTSKIRTS: abandoned farm at dusk

interface Opening {
  at: number; // distance along the wall from its start
  width: number;
  bottom: number;
  top: number;
}

/** Wall along X or Z with door/window openings, split into boxes that all collide. */
export function wallWithOpenings(
  w: World,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  height: number,
  thick: number,
  mat: THREE.Material,
  openings: Opening[] = [],
  y0 = 0,
) {
  const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  const len = alongX ? x1 - x0 : z1 - z0;
  const seg = (a: number, b: number, ya: number, yb: number) => {
    if (b - a < 0.01 || yb - ya < 0.01) return;
    if (alongX) w.box([x0 + a, y0 + ya, z0 - thick / 2], [x0 + b, y0 + yb, z0 + thick / 2], mat);
    else w.box([x0 - thick / 2, y0 + ya, z0 + a], [x0 + thick / 2, y0 + yb, z0 + b], mat);
  };
  const ops = [...openings].sort((a, b) => a.at - b.at);
  let cur = 0;
  for (const o of ops) {
    seg(cur, o.at, 0, height);
    seg(o.at, o.at + o.width, 0, o.bottom); // sill
    seg(o.at, o.at + o.width, o.top, height); // lintel
    cur = o.at + o.width;
  }
  seg(cur, len, 0, height);
}

export function treeGeometries() {
  // broadleaf: lumpy merged blobs
  const blobs: THREE.BufferGeometry[] = [];
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  for (let i = 0; i < 6; i++) {
    const g = new THREE.IcosahedronGeometry(rnd(1.3, 2.0), 1);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k++) {
      const v = new THREE.Vector3().fromBufferAttribute(pos, k);
      v.multiplyScalar(0.85 + Math.random() * 0.3);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
    g.translate(rnd(-1.4, 1.4), rnd(4.2, 6.2), rnd(-1.4, 1.4));
    blobs.push(g.toNonIndexed());
  }
  const leaf = mergeGeometries(blobs)!;
  leaf.computeVertexNormals();
  const trunk = new THREE.CylinderGeometry(0.18, 0.32, 5, 7);
  trunk.translate(0, 2.5, 0);
  // pine: stacked cones
  const cones: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const c = new THREE.ConeGeometry(2.2 - i * 0.45, 2.6, 8);
    c.translate(0, 2.6 + i * 1.6, 0);
    cones.push(c.toNonIndexed());
  }
  const pine = mergeGeometries(cones)!;
  pine.computeVertexNormals();
  return { leaf, trunk, pine };
}

function carWreck(w: World, x: number, z: number, rot: number, color: number) {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.4 });
  const rust = w.mats.rust;
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, px: number, py: number, pz: number, rx = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(px, py, pz);
    mesh.rotation.set(rx, 0, rz);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  add(new THREE.BoxGeometry(4.3, 0.75, 1.8), paint, 0, 0.75, 0);
  add(new THREE.BoxGeometry(2.1, 0.65, 1.6), paint, -0.3, 1.45, 0);
  add(new THREE.BoxGeometry(1.95, 0.55, 1.62), new THREE.MeshStandardMaterial({ color: 0x0a0d10, roughness: 0.15, metalness: 0.8 }), -0.3, 1.45, 0); // dark glass
  add(new THREE.BoxGeometry(1.2, 0.3, 1.82), rust, 1.6, 0.95, 0, 0, 0.08); // crumpled bonnet
  for (const sx of [-1.4, 1.4])
    for (const sz of [-0.85, 0.85]) {
      const wh = add(new THREE.CylinderGeometry(0.36, 0.36, 0.25, 14), w.mats.rubber, sx, sx > 0 && sz > 0 ? 0.22 : 0.36, sz);
      wh.rotation.x = Math.PI / 2;
    }
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  g.rotation.z = 0.03;
  w.scene.add(g);
  // collider: axis-aligned approximation of the rotated body
  const c = Math.abs(Math.cos(rot));
  const s = Math.abs(Math.sin(rot));
  const hx = (4.3 / 2) * c + (1.8 / 2) * s;
  const hz = (4.3 / 2) * s + (1.8 / 2) * c;
  w.colliders.push(makeBox(x - hx, 0, z - hz, x + hx, 1.15, z + hz));
  w.colliders.push(makeBox(x - hx * 0.5, 1.15, z - hz * 0.6, x + hx * 0.5, 1.8, z + hz * 0.6));
}

function hayBale(w: World, x: number, z: number, mat: THREE.Material, stack = 1) {
  for (let i = 0; i < stack; i++) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 1.3, 16), mat);
    m.rotation.z = Math.PI / 2;
    m.position.set(x, 0.62 + i * 1.18, z);
    m.castShadow = m.receiveShadow = true;
    w.scene.add(m);
  }
  w.colliders.push(makeBox(x - 0.65, 0, z - 0.62, x + 0.65, stack * 1.18 + 0.05, z + 0.62));
}

function woodFence(w: World, x0: number, z0: number, x1: number, z1: number, mat: THREE.Material) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.round(len / 2.4));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.1, 0.14), mat);
    p.position.set(x0 + (x1 - x0) * t, 0.55, z0 + (z1 - z0) * t);
    p.rotation.z = (Math.random() - 0.5) * 0.1;
    p.castShadow = true;
    w.scene.add(p);
  }
  for (const y of [0.45, 0.9]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(len, 0.1, 0.05), mat);
    r.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    r.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    r.castShadow = true;
    w.scene.add(r);
  }
  const t = 0.12;
  w.colliders.push(makeBox(Math.min(x0, x1) - t, 0, Math.min(z0, z1) - t, Math.max(x0, x1) + t, 1.0, Math.max(z0, z1) + t));
}

export function buildOutskirts(w: World) {
  const A = w.half;
  const M = w.mats;
  const plaster = new THREE.MeshStandardMaterial({ map: T.plasterTexture(), roughness: 0.9 });
  const barnRed = new THREE.MeshStandardMaterial({ map: T.plankTexture('#6e2a20', 3), roughness: 0.85 });
  const greyWood = new THREE.MeshStandardMaterial({ map: T.plankTexture('#6a6258', 8), roughness: 0.9 });
  const roofTin = new THREE.MeshStandardMaterial({ color: 0x5c4a3e, roughness: 0.6, metalness: 0.5 });
  const hay = new THREE.MeshStandardMaterial({ color: 0xb59a52, roughness: 1 });
  const stone = new THREE.MeshStandardMaterial({ color: 0x77736a, roughness: 0.95 });
  const dirt = new THREE.MeshStandardMaterial({ map: T.dirtTexture(), roughness: 1 });

  // dirt road from the south gate area to the farmyard
  const road = new THREE.Mesh(new THREE.PlaneGeometry(6, 2 * A), dirt);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.01, 0);
  road.receiveShadow = true;
  w.scene.add(road);
  const yard = new THREE.Mesh(new THREE.PlaneGeometry(34, 16), dirt);
  yard.rotation.x = -Math.PI / 2;
  yard.position.set(0, 0.011, -6);
  yard.receiveShadow = true;
  w.scene.add(yard);

  // ---- farmhouse (west), walls with door + windows, half-collapsed roof
  const fx0 = -21;
  const fx1 = -9;
  const fz0 = -16;
  const fz1 = -7;
  const H = 3.0;
  const win = (at: number): Opening => ({ at, width: 1.2, bottom: 0.9, top: 2.1 });
  wallWithOpenings(w, fx0, fz1, fx1, fz1, H, 0.3, plaster, [win(1.5), { at: 5.2, width: 1.6, bottom: 0, top: 2.3 }, win(9)]); // south, front door
  wallWithOpenings(w, fx0, fz0, fx1, fz0, H, 0.3, plaster, [win(2.5), win(8)]); // north
  wallWithOpenings(w, fx1, fz0, fx1, fz1, H, 0.3, plaster, [{ at: 3.5, width: 1.5, bottom: 0, top: 2.3 }]); // east door
  wallWithOpenings(w, fx0, fz0, fx0, fz1, H, 0.3, plaster, [win(3.5)]); // west
  wallWithOpenings(w, -15, fz0, -15, fz1, H, 0.2, plaster, [{ at: 3.5, width: 1.3, bottom: 0, top: 2.2 }]); // interior wall
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(fx1 - fx0, fz1 - fz0), greyWood);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set((fx0 + fx1) / 2, 0.02, (fz0 + fz1) / 2);
  floor.receiveShadow = true;
  w.scene.add(floor);
  // roof: one intact slope over the west half, the rest caved in
  const roofA = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.12, 5.4), roofTin);
  roofA.position.set(-18, H + 1.1, -13.8);
  roofA.rotation.x = 0.45;
  roofA.castShadow = true;
  w.scene.add(roofA);
  const roofB = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.12, 5.4), roofTin);
  roofB.position.set(-18, H + 1.1, -9.2);
  roofB.rotation.x = -0.45;
  roofB.castShadow = true;
  w.scene.add(roofB);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 9.4), greyWood);
  beam.position.set(-12, H + 0.6, -11.5);
  beam.rotation.z = 0.5;
  w.scene.add(beam);
  // debris + table with the drive
  w.box([-19, 0, -12.8], [-16.6, 0.78, -11.4], greyWood); // table (drive on top)
  w.crate(-11, -14.5, 1);
  w.crate(-20, -8.3, 1);
  const rubble = new THREE.Mesh(new THREE.DodecahedronGeometry(0.9, 0), stone);
  rubble.position.set(-11.5, 0.4, -9);
  rubble.scale.set(1.4, 0.5, 1);
  w.scene.add(rubble);
  // warm light inside (someone left a lamp on)
  const lamp = new THREE.PointLight(0xffa860, 6, 9, 1.8);
  lamp.position.set(-18, 2.4, -11.5);
  w.scene.add(lamp);
  w.glow(-18, 2.5, -11.5, 0xffb070, 0.08);

  // ---- barn (east) with loft and stairs
  const bx0 = 10;
  const bx1 = 24;
  const bz0 = -24;
  const bz1 = -12;
  const BH = 5.5;
  wallWithOpenings(w, bx0, bz1, bx1, bz1, BH, 0.3, barnRed, [{ at: 4.5, width: 5, bottom: 0, top: 4.2 }]); // big doors (south)
  wallWithOpenings(w, bx0, bz0, bx1, bz0, BH, 0.3, barnRed, [{ at: 6, width: 2, bottom: 3.3, top: 4.5 }]);
  wallWithOpenings(w, bx0, bz0, bx0, bz1, BH, 0.3, barnRed, [{ at: 4, width: 1.4, bottom: 0, top: 2.4 }]);
  wallWithOpenings(w, bx1, bz0, bx1, bz1, BH, 0.3, barnRed, []);
  // gable roof (visual)
  for (const s of [-1, 1]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(14.8, 0.15, 7.2), roofTin);
    r.position.set((bx0 + bx1) / 2, BH + 1.5, (bz0 + bz1) / 2 + s * 2.95);
    r.rotation.x = s * 0.5;
    r.castShadow = true;
    w.scene.add(r);
  }
  // loft over the back third + stairs up the west side
  const LH = 2.8;
  w.box([bx0 + 0.15, LH - 0.2, bz0 + 0.15], [bx1 - 0.15, LH, bz0 + 4.5], greyWood);
  for (let x = bx0 + 2; x < bx1; x += 3) w.box([x - 0.12, 0, bz0 + 4.3], [x + 0.12, LH - 0.2, bz0 + 4.55], greyWood);
  w.steps(11, -18.5, 1, 0, LH, 1.6, greyWood);
  hayBale(w, 20, -16, hay, 2);
  hayBale(w, 21.5, -14.5, hay, 1);
  hayBale(w, 18.5, -21.8, hay, 1);
  // fuel drums: two of them go up when shot
  w.barrel(7.5, -10.5, 0x8a1c14);
  w.barrel(8.2, -10.1, 0x2f6a3a);
  w.barrel(-8, -5.2, 0x8a1c14);
  w.barrel(-7.3, -5.6, 0x1f5fa8);
  const tractor = new THREE.Group();
  const green = new THREE.MeshStandardMaterial({ color: 0x2f5a2a, roughness: 0.6, metalness: 0.3 });
  const tb = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 2.6), green);
  tb.position.y = 1.1;
  tractor.add(tb);
  for (const [px, pz, r] of [
    [-0.9, -0.8, 0.85],
    [0.9, -0.8, 0.85],
    [-0.8, 0.9, 0.5],
    [0.8, 0.9, 0.5],
  ] as [number, number, number][]) {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.4, 16), M.rubber);
    wh.rotation.z = Math.PI / 2;
    wh.position.set(px, r, pz);
    tractor.add(wh);
  }
  tractor.position.set(15.5, 0, -14.3);
  tractor.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  w.scene.add(tractor);
  w.collider([14.4, 0, -15.7], [16.6, 1.8, -12.9]);

  // ---- tool shed (south-east)
  wallWithOpenings(w, 23, 13, 27, 13, 2.6, 0.2, greyWood, []);
  wallWithOpenings(w, 23, 17, 27, 17, 2.6, 0.2, greyWood, []);
  wallWithOpenings(w, 23, 13, 23, 17, 2.6, 0.2, greyWood, [{ at: 1.4, width: 1.3, bottom: 0, top: 2.1 }]);
  wallWithOpenings(w, 27, 13, 27, 17, 2.6, 0.2, greyWood, []);
  w.box([22.8, 2.6, 12.8], [27.2, 2.75, 17.2], roofTin, false);
  w.box([24.6, 0, 14.3], [25.6, 0.35, 15.6], greyWood); // workbench; drive at y 0.4

  // ---- wrecks, bales, fences, stone walls (cover)
  carWreck(w, -24, 20, 0.4, 0x6b5a3a); // drive sits on its boot
  carWreck(w, 6, 18, -0.2, 0x3a4a5a);
  carWreck(w, -8, 8, 1.4, 0x5a2a22);
  for (const [x, z, s] of [
    [-4, -2, 1],
    [5, 6, 2],
    [-14, 4, 1],
    [14, 2, 1],
    [-28, -2, 2],
    [28, -4, 1],
    [10, 28, 1],
    [-12, 28, 1],
  ] as [number, number, number][])
    hayBale(w, x, z, hay, s);
  woodFence(w, -34, 10, -12, 10, greyWood);
  woodFence(w, 12, 8, 34, 8, greyWood);
  woodFence(w, -30, 26, -6, 26, greyWood);
  woodFence(w, 8, 24, 30, 24, greyWood);
  w.box([-6, 0, -26], [6, 0.9, -25.4], stone);
  w.box([28, 0, -30], [28.6, 0.9, -20], stone);
  // water tower (north-west)
  for (const [dx, dz] of [
    [-1.6, -1.6],
    [1.6, -1.6],
    [-1.6, 1.6],
    [1.6, 1.6],
  ])
    w.box([-28 + dx - 0.15, 0, -28 + dz - 0.15], [-28 + dx + 0.15, 8, -28 + dz + 0.15], M.rust);
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 3.4, 18), M.rust);
  tank.position.set(-28, 9.7, -28);
  tank.castShadow = true;
  w.scene.add(tank);
  // power poles along the road
  for (let z = -34; z <= 34; z += 17) {
    w.box([3.6, 0, z - 0.15], [3.9, 8, z + 0.15], greyWood);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.15, 0.15), greyWood);
    arm.position.set(3.75, 7.6, z);
    w.scene.add(arm);
  }
  for (const sx of [2.9, 4.6]) {
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 68, 4), M.darkMetal);
    wire.rotation.x = Math.PI / 2;
    wire.position.set(sx, 7.5, 0);
    w.scene.add(wire);
  }
  // extraction truck on the south road
  carWreck(w, -3.2, 35.5, Math.PI / 2, 0x8a8a7a);

  // ---- trees: treeline outside the fence + clusters inside
  const geo = treeGeometries();
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3b4a22, roughness: 0.95, flatShading: true });
  addWind(leafMat, 0.03, 1.1);
  const pineMat = new THREE.MeshStandardMaterial({ color: 0x24361e, roughness: 0.95, flatShading: true });
  const barkMat = new THREE.MeshStandardMaterial({ map: T.barkTexture(), roughness: 1 });
  const spots: [number, number, boolean][] = [];
  // seeded, so every player has the same trees (they can be climbed in battles)
  const rnd = rng(1207);
  const blocked = (x: number, z: number) =>
    Math.abs(x) < 4.5 || // road
    (x > -23 && x < -7 && z > -18 && z < -5) ||
    (x > 8 && x < 26 && z > -26 && z < -10) ||
    (x > 21 && x < 29 && z > 11 && z < 19) ||
    (Math.abs(z + 6) < 9 && Math.abs(x) < 18);
  // outside ring
  for (let i = 0; i < 70; i++) {
    const a = (i / 70) * Math.PI * 2 + rnd() * 0.05;
    const r = A + 4 + rnd() * 12;
    spots.push([Math.cos(a) * r, Math.sin(a) * r, rnd() < 0.5]);
  }
  // inside clusters
  const clusters: [number, number][] = [
    [-30, -14],
    [30, 18],
    [-20, 32],
    [26, -32],
    [-33, 30],
    [18, 34],
  ];
  for (const [cx, cz] of clusters)
    for (let k = 0; k < 5; k++) {
      const x = cx + (rnd() - 0.5) * 9;
      const z = cz + (rnd() - 0.5) * 9;
      if (Math.abs(x) > A - 2 || Math.abs(z) > A - 2 || blocked(x, z)) continue;
      spots.push([x, z, rnd() < 0.4]);
    }
  const broad = spots.filter((s) => !s[2]);
  const pines = spots.filter((s) => s[2]);
  const place = (list: [number, number, boolean][], leafGeo: THREE.BufferGeometry, mat: THREE.Material) => {
    const trunks = new THREE.InstancedMesh(geo.trunk, barkMat, list.length);
    const leaves = new THREE.InstancedMesh(leafGeo, mat, list.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    list.forEach(([x, z], i) => {
      const s = 0.8 + rnd() * 0.6;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
      m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s, s));
      trunks.setMatrixAt(i, m);
      leaves.setMatrixAt(i, m);
      if (Math.abs(x) < A && Math.abs(z) < A) {
        w.colliders.push(makeBox(x - 0.3 * s, 0, z - 0.3 * s, x + 0.3 * s, 5, z + 0.3 * s));
        w.trees.push({ x, y: 0, z, s, kind: leafGeo === geo.pine ? 'pine' : 'leaf' });
      }
    });
    trunks.castShadow = leaves.castShadow = true;
    trunks.receiveShadow = leaves.receiveShadow = true;
    w.scene.add(trunks, leaves);
  };
  place(broad, geo.leaf, leafMat);
  place(pines, geo.pine, pineMat);

  // ---- grass blades (instanced, sway in the wind)
  const count = QUALITY[settings.quality].grass;
  if (count > 0) {
    const blade = new THREE.PlaneGeometry(0.08, 0.5, 1, 3);
    blade.translate(0, 0.25, 0);
    const pos = blade.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      pos.setX(i, pos.getX(i) * (1 - y / 0.5)); // taper
    }
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x6f7a3a, roughness: 1, side: THREE.DoubleSide });
    const uniforms = { uTime: { value: 0 } };
    grassMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uniforms.uTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 wp = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
         float sway = sin(uTime*1.7 + wp.x*0.35 + wp.z*0.25) * 0.12 + sin(uTime*3.1 + wp.x) * 0.03;
         transformed.x += sway * position.y * 2.0;
         transformed.z += sway * position.y * 0.8;`,
      );
    };
    const grass = new THREE.InstancedMesh(blade, grassMat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    let n = 0;
    for (let tries = 0; n < count && tries < count * 3; tries++) {
      const x = (Math.random() * 2 - 1) * (A - 1);
      const z = (Math.random() * 2 - 1) * (A - 1);
      if (blocked(x, z)) continue;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI);
      const s = 0.6 + Math.random() * 0.9;
      m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s * (0.7 + Math.random() * 0.8), s));
      grass.setMatrixAt(n, m);
      grass.setColorAt(n, col.setHSL(0.17 + Math.random() * 0.06, 0.35 + Math.random() * 0.2, 0.22 + Math.random() * 0.14));
      n++;
    }
    grass.count = n;
    grass.receiveShadow = true;
    w.scene.add(grass);
    w.animated.push((t) => (uniforms.uTime.value = t));
  }

  // ---- low sun (dusk) with long shadows
  const sun = new THREE.DirectionalLight(0xffb27a, 2.4);
  sun.position.set(-60, 18, 40);
  sun.target.position.set(0, 0, 0);
  if (QUALITY[settings.quality].shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const c = sun.shadow.camera;
    c.left = -50;
    c.right = 50;
    c.top = 50;
    c.bottom = -50;
    c.near = 1;
    c.far = 160;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.04;
  }
  w.scene.add(sun, sun.target);
  // a farmyard lamp post
  w.floodlight(0, -15, -2, -6, false, 160, true, 0xffc890);
}
