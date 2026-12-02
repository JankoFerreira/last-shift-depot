import * as THREE from 'three';
import { Collider, makeBox } from './physics';
import * as T from './textures';

export interface Gate {
  name: string;
  spawn: THREE.Vector3; // outside the fence
  entry: THREE.Vector3; // just inside the fence
  lampMat: THREE.MeshStandardMaterial;
  light: THREE.PointLight;
  panel: THREE.Mesh;
  panelBaseY: number;
  warnT: number; // seconds of warning remaining
  openT: number; // seconds the gate stays open
  open: number; // 0..1 animation
}

export const ARENA = 32;
export const CONTAINER_L = 6.06;
export const CONTAINER_W = 2.44;
export const CONTAINER_H = 2.6;
export const DOCK_H = 1.2;
export const CRATE_H = 1.0;

export class World {
  scene: THREE.Scene;
  colliders: Collider[] = [];
  gates: Gate[] = [];
  playerStart = new THREE.Vector3(12, 0, 10);
  medkitPos = new THREE.Vector3(28, 0, 10);
  medkit: THREE.Group;
  medkitLight: THREE.PointLight;
  medkitBeam: THREE.Mesh;
  private rain: THREE.LineSegments;
  private rainMat: THREE.ShaderMaterial;
  private mats: Record<string, THREE.Material> = {};
  private containerMats: THREE.MeshStandardMaterial[] = [];
  private flickerLamp?: { light: THREE.SpotLight; mat: THREE.MeshStandardMaterial; base: number };

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    scene.background = new THREE.Color(0x070a10);
    scene.fog = new THREE.FogExp2(0x0b1018, 0.021);
    this.buildEnvironment(renderer);
    this.buildMaterials();
    this.buildGround();
    this.buildPerimeter();
    this.buildDock();
    this.buildProps();
    this.buildLights();
    const mk = this.buildMedkit();
    this.medkit = mk.group;
    this.medkitLight = mk.light;
    this.medkitBeam = mk.beam;
    const r = this.buildRain();
    this.rain = r.mesh;
    this.rainMat = r.mat;
  }

  // ---------- environment reflection map (for wet surfaces) ----------
  private buildEnvironment(renderer: THREE.WebGLRenderer) {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x05070b);
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(50, 32, 16),
      new THREE.MeshBasicMaterial({ color: 0x0b1220, side: THREE.BackSide }),
    );
    envScene.add(sky);
    const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.9, 2.4) });
    const pts = [
      [30, 22, -30],
      [30, 22, 30],
      [-30, 22, 30],
      [-30, 22, -30],
      [-40, 10, 0],
    ];
    for (const p of pts) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(4, 1.5, 4), lampMat);
      m.position.set(p[0], p[1], p[2]);
      envScene.add(m);
    }
    const red = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.3, 0.2) }));
    red.position.set(0, 4, -45);
    envScene.add(red);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(envScene, 0.02);
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();
  }

  private buildMaterials() {
    const concrete = T.concreteTexture();
    const puddles = T.puddleRoughness();
    concrete.repeat.set(30, 30);
    puddles.repeat.set(5, 5);
    this.mats.ground = new THREE.MeshStandardMaterial({
      map: concrete,
      roughnessMap: puddles,
      roughness: 1.0,
      metalness: 0.0,
      color: 0x9aa0a8,
      envMapIntensity: 1.4,
    });
    const dockTex = T.concreteTexture();
    dockTex.repeat.set(3, 10);
    const dockR = T.puddleRoughness();
    dockR.repeat.set(1, 2);
    this.mats.dock = new THREE.MeshStandardMaterial({ map: dockTex, roughnessMap: dockR, roughness: 1, color: 0xb0b4ba, envMapIntensity: 1.2 });
    this.mats.wall = new THREE.MeshStandardMaterial({ map: T.wallTexture(), roughness: 0.6, metalness: 0.4, color: 0xa0a8b0 });
    this.mats.door = new THREE.MeshStandardMaterial({ map: T.rollerDoorTexture(), roughness: 0.5, metalness: 0.5 });
    this.mats.wood = new THREE.MeshStandardMaterial({ map: T.woodTexture(), roughness: 0.85 });
    this.mats.hazard = new THREE.MeshStandardMaterial({ map: T.hazardTexture(), roughness: 0.55, emissive: 0x2a1e00, emissiveIntensity: 0.4 });
    this.mats.barrier = new THREE.MeshStandardMaterial({ map: T.barrierTexture(), roughness: 0.6 });
    this.mats.metal = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.35, metalness: 0.85 });
    this.mats.darkMetal = new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.45, metalness: 0.7 });
    this.mats.rubber = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
    this.mats.forklift = new THREE.MeshStandardMaterial({ color: 0xd99a12, roughness: 0.45, metalness: 0.3 });
    this.mats.paint = new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
    this.mats.bg = new THREE.MeshStandardMaterial({ color: 0x15191f, roughness: 0.9 });
    const fence = T.fenceTexture();
    this.mats.fence = new THREE.MeshStandardMaterial({
      map: fence,
      alphaTest: 0.4,
      transparent: false,
      side: THREE.DoubleSide,
      metalness: 0.6,
      roughness: 0.4,
    });
    const cols: [string, number][] = [
      ['#8a2c1f', 1],
      ['#1f4e7a', 2],
      ['#2f6a3a', 3],
      ['#6b6f75', 4],
      ['#9a6a1c', 5],
    ];
    for (const [c, s] of cols) {
      this.containerMats.push(new THREE.MeshStandardMaterial({ map: T.containerTexture(c, s), roughness: 0.55, metalness: 0.45 }));
    }
  }

  private box(min: [number, number, number], max: [number, number, number], mat: THREE.Material, collide = true, shadow = true) {
    const sx = max[0] - min[0];
    const sy = max[1] - min[1];
    const sz = max[2] - min[2];
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    m.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    m.castShadow = shadow;
    m.receiveShadow = true;
    this.scene.add(m);
    if (collide) this.colliders.push(makeBox(min[0], min[1], min[2], max[0], max[1], max[2]));
    return m;
  }

  /** Shipping container. x0/z0 = min corner, alongX chooses orientation. */
  private container(x0: number, z0: number, alongX: boolean, y0 = 0, colorIdx = 0) {
    const sx = alongX ? CONTAINER_L : CONTAINER_W;
    const sz = alongX ? CONTAINER_W : CONTAINER_L;
    const mat = this.containerMats[colorIdx % this.containerMats.length];
    const m = this.box([x0, y0, z0], [x0 + sx, y0 + CONTAINER_H, z0 + sz], mat);
    // corner castings / end frame detail
    const frame = this.mats.darkMetal;
    const fx = alongX ? 0.12 : sx;
    const fz = alongX ? sz : 0.12;
    for (const end of [0, 1]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(fx + 0.02, CONTAINER_H + 0.02, fz + 0.02), frame);
      if (alongX) f.position.set(x0 + (end ? sx - 0.06 : 0.06), y0 + CONTAINER_H / 2, z0 + sz / 2);
      else f.position.set(x0 + sx / 2, y0 + CONTAINER_H / 2, z0 + (end ? sz - 0.06 : 0.06));
      f.castShadow = true;
      this.scene.add(f);
    }
    return m;
  }

  private crate(x: number, z: number, stack = 1) {
    for (let i = 0; i < stack; i++) {
      const m = this.box([x - 0.6, i * CRATE_H, z - 0.6], [x + 0.6, (i + 1) * CRATE_H, z + 0.6], this.mats.wood, false);
      m.rotation.y = (i % 2) * 0.04;
    }
    this.colliders.push(makeBox(x - 0.6, 0, z - 0.6, x + 0.6, stack * CRATE_H, z + 0.6));
  }

  private jersey(x: number, z: number, alongX: boolean) {
    const L = 3.0;
    const hx = alongX ? L / 2 : 0.3;
    const hz = alongX ? 0.3 : L / 2;
    // tapered look: base + top
    this.box([x - hx, 0, z - hz], [x + hx, 0.45, z + hz], this.mats.barrier, false);
    const tx = alongX ? hx : 0.16;
    const tz = alongX ? 0.16 : hz;
    this.box([x - tx, 0.45, z - tz], [x + tx, 0.82, z + tz], this.mats.barrier, false);
    this.colliders.push(makeBox(x - hx, 0, z - hz, x + hx, 0.82, z + hz));
  }

  private barrel(x: number, z: number, color = 0x1f5fa8) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.6 });
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 16), mat);
    m.position.set(x, 0.45, z);
    m.castShadow = m.receiveShadow = true;
    this.scene.add(m);
    this.colliders.push(makeBox(x - 0.3, 0, z - 0.3, x + 0.3, 0.9, z + 0.3));
  }

  private paintLine(x0: number, z0: number, x1: number, z1: number, w = 0.15, mat = this.mats.paint) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, w), mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = -Math.atan2(z1 - z0, x1 - x0);
    m.position.set((x0 + x1) / 2, 0.012, (z0 + z1) / 2);
    m.receiveShadow = true;
    this.scene.add(m);
  }

  private buildGround() {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), this.mats.ground);
    g.rotation.x = -Math.PI / 2;
    g.receiveShadow = true;
    this.scene.add(g);
    // loop lane markings around the centre stack
    const lines: [number, number, number, number][] = [
      [-10, -7, 11, -7],
      [11, -7, 11, 9],
      [11, 9, -10, 9],
      [-10, 9, -10, -7],
      [-20, 16, 18, 16],
      [-20, -26, 26, -26],
    ];
    for (const l of lines) this.paintLine(l[0], l[1], l[2], l[3]);
    // parking bays by dock
    for (let z = -20; z <= 8; z += 4) this.paintLine(-24, z, -21, z, 0.12);
  }

  private fenceSegment(x0: number, z0: number, x1: number, z1: number) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.01) return;
    const H = 5;
    const tex = (this.mats.fence as THREE.MeshStandardMaterial).map!.clone();
    tex.repeat.set(len * 1.4, H * 1.4);
    tex.needsUpdate = true;
    const mat = (this.mats.fence as THREE.MeshStandardMaterial).clone();
    mat.map = tex;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, H), mat);
    m.position.set((x0 + x1) / 2, H / 2, (z0 + z1) / 2);
    m.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    m.castShadow = true;
    this.scene.add(m);
    // posts + rail
    const n = Math.max(1, Math.round(len / 4));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, H, 8), this.mats.metal);
      p.position.set(x0 + (x1 - x0) * t, H / 2, z0 + (z1 - z0) * t);
      this.scene.add(p);
    }
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, len, 6), this.mats.metal);
    rail.position.set((x0 + x1) / 2, H, (z0 + z1) / 2);
    rail.rotation.z = Math.PI / 2;
    rail.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    this.scene.add(rail);
    // barbed wire hint
    const wire = rail.clone();
    wire.position.y = H + 0.25;
    this.scene.add(wire);
    // collider (thin)
    const t = 0.2;
    this.colliders.push(makeBox(Math.min(x0, x1) - t, 0, Math.min(z0, z1) - t, Math.max(x0, x1) + t, H + 1, Math.max(z0, z1) + t));
  }

  private gate(name: string, cx: number, cz: number, axis: 'x' | 'z', inward: THREE.Vector3) {
    const W = 6;
    const H = 4.2;
    // posts
    const postMat = this.mats.hazard;
    const off = (s: number) => (axis === 'x' ? new THREE.Vector3(cx + s, 0, cz) : new THREE.Vector3(cx, 0, cz + s));
    for (const s of [-W / 2 - 0.25, W / 2 + 0.25]) {
      const p = off(s);
      this.box([p.x - 0.25, 0, p.z - 0.25], [p.x + 0.25, 5.4, p.z + 0.25], postMat);
    }
    // lintel
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(axis === 'x' ? W + 1 : 0.5, 0.5, axis === 'x' ? 0.5 : W + 1), this.mats.darkMetal);
    lintel.position.set(cx, 5.4, cz);
    this.scene.add(lintel);
    // roller panel (slides up when opening)
    const panelMat = new THREE.MeshStandardMaterial({ map: T.rollerDoorTexture(), roughness: 0.4, metalness: 0.6, color: 0x9aa3ad });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(axis === 'x' ? W : 0.12, H, axis === 'x' ? 0.12 : W), panelMat);
    panel.position.set(cx, H / 2, cz);
    panel.castShadow = true;
    this.scene.add(panel);
    // warning lamp
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1a0a, emissiveIntensity: 0.15, roughness: 0.3 });
    for (const s of [-W / 2 - 0.25, W / 2 + 0.25]) {
      const p = off(s);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 10), lampMat);
      lamp.position.set(p.x, 5.85, p.z);
      this.scene.add(lamp);
    }
    const light = new THREE.PointLight(0xff2a10, 0, 22, 1.6);
    light.position.set(cx + inward.x * 1.5, 5.2, cz + inward.z * 1.5);
    this.scene.add(light);
    // painted "keep clear" box
    const a = axis === 'x';
    this.paintLine(cx - (a ? 3 : 0), cz - (a ? 0 : 3), cx + (a ? 3 : 0), cz + (a ? 0 : 3), 0.2);
    const ix = inward.x * 4;
    const iz = inward.z * 4;
    this.paintLine(cx - (a ? 3 : 0) + ix, cz - (a ? 0 : 3) + iz, cx + (a ? 3 : 0) + ix, cz + (a ? 0 : 3) + iz, 0.2);
    // player-only barrier across the gap
    if (a) this.colliders.push(makeBox(cx - W / 2, 0, cz - 0.3, cx + W / 2, 6, cz + 0.3, true));
    else this.colliders.push(makeBox(cx - 0.3, 0, cz - W / 2, cx + 0.3, 6, cz + W / 2, true));
    const spawn = new THREE.Vector3(cx - inward.x * 7, 2.6, cz - inward.z * 7);
    const entry = new THREE.Vector3(cx + inward.x * 5, 2.0, cz + inward.z * 5);
    this.gates.push({ name, spawn, entry, lampMat, light, panel, panelBaseY: H / 2, warnT: 0, openT: 0, open: 0 });
  }

  private buildPerimeter() {
    const A = ARENA;
    // North fence (z = -A) with gate at x 9..15
    this.fenceSegment(-A, -A, 9 - 0.5, -A);
    this.fenceSegment(15 + 0.5, -A, A, -A);
    this.gate('NORTH', 12, -A, 'x', new THREE.Vector3(0, 0, 1));
    // East fence (x = A) with gate at z -15..-9
    this.fenceSegment(A, -A, A, -15 - 0.5);
    this.fenceSegment(A, -9 + 0.5, A, A);
    this.gate('EAST', A, -12, 'z', new THREE.Vector3(-1, 0, 0));
    // South fence (z = A) with gate at x -15..-9
    this.fenceSegment(-A, A, -15 - 0.5, A);
    this.fenceSegment(-9 + 0.5, A, A, A);
    this.gate('SOUTH', -12, A, 'x', new THREE.Vector3(0, 0, -1));

    // West: warehouse wall with roller doors
    const wall = this.box([-A - 4, 0, -A - 2], [-A, 10, A + 2], this.mats.wall);
    (wall.material as THREE.MeshStandardMaterial).map!.repeat.set(10, 2);
    for (let z = -20; z <= 8; z += 7) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2), this.mats.door);
      d.position.set(-A + 0.02, DOCK_H + 2.1, z);
      d.rotation.y = Math.PI / 2;
      d.receiveShadow = true;
      this.scene.add(d);
      // door frame
      const fr = new THREE.Mesh(new THREE.BoxGeometry(0.15, 4.5, 4.6), this.mats.hazard);
      fr.position.set(-A + 0.01, DOCK_H + 2.2, z);
      fr.scale.set(1, 1, 1);
      const inner = new THREE.Mesh(new THREE.BoxGeometry(0.2, 4.2, 4.2), this.mats.door);
      inner.position.copy(d.position);
      inner.position.x -= 0.02;
      this.scene.add(fr);
      this.scene.add(inner);
    }
    // roof overhang above dock
    this.box([-A, 7.5, -26], [-A + 4.5, 7.8, 14], this.mats.darkMetal, false);

    // distant silhouettes outside the fence (no collision)
    const sil: [number, number, number, number, number][] = [
      [-10, -55, 30, 14, 10],
      [30, -50, 20, 9, 18],
      [55, 0, 12, 12, 40],
      [50, 40, 20, 8, 20],
      [0, 55, 40, 11, 10],
      [-45, 50, 14, 16, 14],
    ];
    for (const [x, z, w, h, d] of sil) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mats.bg);
      m.position.set(x, h / 2, z);
      this.scene.add(m);
    }
    // stacked containers outside fence for depth
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(CONTAINER_L, CONTAINER_H, CONTAINER_W), this.containerMats[i % 5]);
      m.position.set(-20 + i * 7, CONTAINER_H / 2 + (i % 2) * CONTAINER_H, -38);
      this.scene.add(m);
      const m2 = m.clone();
      m2.position.set(-25 + i * 6.5, CONTAINER_H / 2, 39);
      this.scene.add(m2);
    }
  }

  private buildDock() {
    const A = ARENA;
    // raised loading dock along the warehouse wall
    this.box([-A, 0, -24], [-24, DOCK_H, 12], this.mats.dock);
    // hazard edge + rubber bumpers
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.25, 36), this.mats.hazard);
    edge.position.set(-23.97, DOCK_H - 0.13, -6);
    this.scene.add(edge);
    for (let z = -22; z <= 10; z += 3.5) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.5, 0.6), this.mats.rubber);
      b.position.set(-23.9, 0.6, z);
      this.scene.add(b);
    }
    // steps at the south end of the dock face
    const steps: [number, number][] = [
      [-24, 0.9],
      [-23, 0.6],
      [-22, 0.3],
    ];
    for (const [x, h] of steps) this.box([x, 0, 8.5], [x + 1, h, 12], this.mats.dock);
    // dock railing (decorative, no collision) at north end
    // forklift beside the loading bay, forks towards the dock
    this.buildForklift(-19.9, -2);
    // pallets on dock
    this.crate(-27, -10, 1);
    this.crate(-27, -8.6, 2);
    this.crate(-29, 4, 1);
  }

  private buildForklift(x: number, z: number) {
    const g = new THREE.Group();
    const M = this.mats;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, px: number, py: number, pz: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      return m;
    };
    // body (length along x, forks pointing -x)
    add(new THREE.BoxGeometry(2.2, 1.0, 1.2), M.forklift, 0, 0.75, 0);
    add(new THREE.BoxGeometry(0.7, 0.8, 1.15), M.darkMetal, 0.95, 0.75, 0); // counterweight
    add(new THREE.BoxGeometry(0.6, 0.12, 0.5), M.rubber, 0.1, 1.32, 0); // seat
    add(new THREE.BoxGeometry(0.5, 0.5, 0.08), M.rubber, 0.35, 1.6, 0);
    // overhead guard
    for (const sx of [-0.55, 0.55])
      for (const sz of [-0.55, 0.55]) add(new THREE.BoxGeometry(0.07, 1.0, 0.07), M.darkMetal, sx * 0.9, 1.75, sz);
    add(new THREE.BoxGeometry(1.2, 0.06, 1.2), M.darkMetal, 0, 2.25, 0);
    // mast + forks
    add(new THREE.BoxGeometry(0.12, 2.5, 0.12), M.metal, -1.15, 1.25, -0.4);
    add(new THREE.BoxGeometry(0.12, 2.5, 0.12), M.metal, -1.15, 1.25, 0.4);
    add(new THREE.BoxGeometry(0.1, 0.4, 1.0), M.metal, -1.2, 0.35, 0);
    add(new THREE.BoxGeometry(1.2, 0.06, 0.12), M.metal, -1.8, 0.12, -0.3);
    add(new THREE.BoxGeometry(1.2, 0.06, 0.12), M.metal, -1.8, 0.12, 0.3);
    // wheels
    for (const wx of [-0.7, 0.7])
      for (const wz of [-0.62, 0.62]) {
        const w = add(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 16), M.rubber, wx, 0.3, wz);
        w.rotation.x = Math.PI / 2;
      }
    // amber beacon (dead)
    add(new THREE.CylinderGeometry(0.08, 0.08, 0.12, 10), new THREE.MeshStandardMaterial({ color: 0x553300, emissive: 0x331a00 }), 0, 2.34, 0);
    g.position.set(x, 0, z);
    g.rotation.y = 0.12;
    this.scene.add(g);
    this.colliders.push(makeBox(x - 1.1, 0, z - 0.65, x + 1.3, 1.3, z + 0.65));
    this.colliders.push(makeBox(x - 1.25, 0, z - 0.6, x - 1.05, 2.5, z + 0.6));
    this.colliders.push(makeBox(x - 0.65, 2.2, z - 0.65, x + 0.65, 2.3, z + 0.65));
  }

  private buildProps() {
    // --- Shortcut: dock -> container A (gap jump) -> containers B, C along the north
    this.container(-21.8, -22, false, 0, 0); // A: x[-21.8,-19.36] z[-22,-15.94]
    this.container(-19.36, -22, true, 0, 1); // B
    this.container(-13.3, -22, true, 0, 3); // C

    // --- Centre stack (the loop goes around it)
    this.container(-6.06, -2.44, true, 0, 1);
    this.container(0, -2.44, true, 0, 4);
    this.container(-3.03, -2.44, true, CONTAINER_H, 2);
    this.container(-6.06, 0, true, 0, 0);
    this.container(0, 0, true, 0, 3);
    // climbable step at the east end of the centre stack
    this.crate(6.7, 1.0, 2); // 2.0 high, next to the container top at 2.6
    this.crate(6.7, 2.2, 1);

    // --- East side cover
    this.container(22, -8, false, 0, 2);
    this.container(22, -8, false, CONTAINER_H, 0);
    this.container(22, -1.94, false, 0, 4);
    this.crate(25.05, 2.3, 2);
    this.crate(25.05, 3.5, 1);
    this.container(18, -24, true, 0, 1); // NE
    this.container(14, 24, true, 0, 3); // SE
    this.container(-2, 22.5, false, 0, 2); // S

    // --- Low cover (jumpable)
    this.jersey(4, -14, true);
    this.jersey(-12, 12, true);
    this.jersey(17, 4, false);
    this.jersey(-4, 18.5, true);
    this.jersey(26, -20, false);
    this.jersey(-14, -9, false);
    this.crate(14, -8, 1);
    this.crate(15.2, -8, 1);
    this.crate(-12, -4, 1);
    this.crate(-13.2, -4, 2);
    this.crate(6, 13, 1);
    this.crate(-18, 22, 1);
    this.crate(20, 13, 1);

    // barrels
    this.barrel(-16, 25);
    this.barrel(-16.7, 25.4, 0x8a1c14);
    this.barrel(-15.3, 25.6);
    this.barrel(9, -20, 0x2f6a3a);
    this.barrel(9.7, -20.4, 0x1f5fa8);
    this.barrel(28, 18, 0x8a1c14);

    // decorative pallets (flat, no collision)
    const pallet = (x: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.14, 1.0), this.mats.wood);
      m.position.set(x, 0.07, z);
      m.receiveShadow = true;
      this.scene.add(m);
    };
    pallet(-8, 14);
    pallet(19, -14);
    pallet(-20, 18);
  }

  private floodlight(x: number, z: number, tx: number, tz: number, shadow: boolean, intensity = 2200) {
    const H = 13;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, H, 10), this.mats.metal);
    pole.position.set(x, H / 2, z);
    pole.castShadow = true;
    this.scene.add(pole);
    this.colliders.push(makeBox(x - 0.25, 0, z - 0.25, x + 0.25, H, z + 0.25));
    const headMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff1d6, emissiveIntensity: 6 });
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.35, 0.9), headMat);
    head.position.set(x, H + 0.2, z);
    head.lookAt(tx, 0, tz);
    this.scene.add(head);
    const light = new THREE.SpotLight(0xffe7c4, intensity, 70, Math.PI / 4.2, 0.55, 1.6);
    light.position.set(x, H, z);
    light.target.position.set(tx, 0, tz);
    this.scene.add(light);
    this.scene.add(light.target);
    if (shadow) {
      light.castShadow = true;
      light.shadow.mapSize.set(1024, 1024);
      light.shadow.camera.near = 2;
      light.shadow.camera.far = 70;
      light.shadow.bias = -0.0004;
      light.shadow.normalBias = 0.03;
    }
    // faint volumetric cone through the rain
    const dir = new THREE.Vector3(tx - x, -H, tz - z);
    const len = dir.length() * 0.75;
    const coneGeo = new THREE.ConeGeometry(len * Math.tan(Math.PI / 5.5), len, 24, 1, true);
    coneGeo.translate(0, -len / 2, 0);
    const coneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { color: { value: new THREE.Color(0xffe2b0) } },
      vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV;
        void main(){ vY = uv.y; vec4 wp = modelViewMatrix*vec4(position,1.0); vN = normalMatrix*normal; vV = -wp.xyz; gl_Position = projectionMatrix*wp; }`,
      // no pow(): it is undefined for some inputs on some GPUs and produced NaN (black) pixels
      fragmentShader: `uniform vec3 color; varying float vY; varying vec3 vN; varying vec3 vV;
        void main(){
          float rim = abs(dot(normalize(vN + 1e-5), normalize(vV + 1e-5)));
          rim = rim * rim;
          float y = clamp(vY, 0.0, 1.0);
          float a = clamp(0.055 * y * y * rim, 0.0, 1.0);
          gl_FragColor = vec4(color * a, a);
        }`,
      fog: false,
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(x, H, z);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
    this.scene.add(cone);
    return { light, headMat };
  }

  private buildLights() {
    const hemi = new THREE.HemisphereLight(0x3a4c6e, 0x0a0a0c, 0.55);
    this.scene.add(hemi);
    this.floodlight(28, -28, 8, -6, true, 420);
    this.floodlight(28, 28, 10, 8, false, 320);
    this.floodlight(-18, 28, -8, 8, true, 400);
    const f = this.floodlight(-14, -28, -12, -10, false, 340);
    this.flickerLamp = { light: f.light, mat: f.headMat, base: 340 };
    // dock wall lights
    for (const z of [-16, 2]) {
      const l = new THREE.SpotLight(0xcfe0ff, 90, 25, Math.PI / 3, 0.6, 1.6);
      l.position.set(-31, 7, z);
      l.target.position.set(-24, 0, z);
      this.scene.add(l, l.target);
      const lamp = new THREE.Mesh(
        new THREE.BoxGeometry(0.3, 0.2, 0.9),
        new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xdfeaff, emissiveIntensity: 5 }),
      );
      lamp.position.set(-31.8, 7, z);
      this.scene.add(lamp);
    }
  }

  private buildMedkit() {
    const group = new THREE.Group();
    const kitMat = new THREE.MeshStandardMaterial({ map: T.medkitTexture(), roughness: 0.4, emissive: 0x0a3318, emissiveIntensity: 0.5 });
    const kit = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.38, 0.45), kitMat);
    kit.castShadow = true;
    kit.name = 'kit';
    group.add(kit);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.025, 6, 12, Math.PI), this.mats.darkMetal);
    handle.position.y = 0.19;
    kit.add(handle);
    group.position.copy(this.medkitPos).setY(1.0);
    this.scene.add(group);
    // pad
    const pad = new THREE.Mesh(
      new THREE.RingGeometry(0.7, 0.9, 32),
      new THREE.MeshStandardMaterial({ color: 0x0c3, emissive: 0x18ff6a, emissiveIntensity: 1.2, side: THREE.DoubleSide }),
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.copy(this.medkitPos).setY(0.02);
    this.scene.add(pad);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.6, 9, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x1aff70, transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.copy(this.medkitPos).setY(4.5);
    this.scene.add(beam);
    const light = new THREE.PointLight(0x2bff78, 6, 8, 1.8);
    light.position.copy(this.medkitPos).setY(1.4);
    this.scene.add(light);
    return { group, light, beam };
  }

  private buildRain() {
    const N = 3000;
    const pos = new Float32Array(N * 2 * 3);
    const end = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      const x = Math.random() * 50;
      const y = Math.random() * 20;
      const z = Math.random() * 50;
      for (let k = 0; k < 2; k++) {
        pos.set([x, y, z], (i * 2 + k) * 3);
        end[i * 2 + k] = k;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('endFlag', new THREE.BufferAttribute(end, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() } },
      vertexShader: `attribute float endFlag; uniform float uTime; uniform vec3 uCam; varying float vA;
        void main(){
          vec3 p = position;
          p.y = mod(p.y - uTime*18.0, 20.0);
          p.x = mod(p.x - uCam.x + uTime*1.5, 50.0) - 25.0 + uCam.x;
          p.z = mod(p.z - uCam.z, 50.0) - 25.0 + uCam.z;
          p.y += uCam.y - 6.0;
          p -= endFlag * vec3(0.06, 0.55, 0.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vA = clamp(1.0 - length(mv.xyz)/26.0, 0.0, 1.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(0.62,0.70,0.82, 0.32*vA); }`,
    });
    const mesh = new THREE.LineSegments(geo, mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return { mesh, mat };
  }

  warnGate(g: Gate, seconds: number) {
    g.warnT = Math.max(g.warnT, seconds);
    g.openT = Math.max(g.openT, seconds + 2.0);
  }

  update(dt: number, time: number, camPos: THREE.Vector3, medkitActive: boolean) {
    this.rainMat.uniforms.uTime.value = time;
    this.rainMat.uniforms.uCam.value.copy(camPos);
    void this.rain;
    for (const g of this.gates) {
      g.warnT = Math.max(0, g.warnT - dt);
      g.openT = Math.max(0, g.openT - dt);
      const target = g.openT > 0 ? 1 : 0;
      g.open += (target - g.open) * Math.min(1, dt * 3);
      g.panel.position.y = g.panelBaseY + g.open * 3.9;
      const warning = g.warnT > 0 || g.openT > 1.2;
      const flash = warning ? (Math.sin(time * 18) > 0 ? 1 : 0.1) : 0;
      g.lampMat.emissiveIntensity = 0.15 + flash * 9;
      g.light.intensity = flash * 60;
    }
    // medkit hover
    const kit = this.medkit;
    kit.visible = medkitActive;
    this.medkitBeam.visible = medkitActive;
    this.medkitLight.intensity = medkitActive ? 6 + Math.sin(time * 4) * 2 : 0;
    kit.rotation.y = time * 1.6;
    kit.position.y = 1.0 + Math.sin(time * 2.4) * 0.12;
    // one floodlight flickers a little, for atmosphere
    if (this.flickerLamp) {
      const f = Math.sin(time * 37) * Math.sin(time * 3.1) > 0.92 ? 0.25 : 1;
      this.flickerLamp.light.intensity = this.flickerLamp.base * f;
      this.flickerLamp.mat.emissiveIntensity = 6 * f;
    }
  }
}
