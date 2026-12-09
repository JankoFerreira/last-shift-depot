import * as THREE from 'three';
import { daylightEnvironment } from './battle/gfx';
import { Collider, makeBox } from './physics';
import * as T from './textures';
import type { ArenaDef, Side } from './arenas';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { QUALITY, settings } from './settings';

export interface Gate {
  name: string;
  spawn: THREE.Vector3; // outside the fence
  entry: THREE.Vector3; // just inside the fence
  groundEntry: THREE.Vector3; // for walking robots
  groundSpawn: THREE.Vector3;
  lampMat: THREE.MeshStandardMaterial;
  light: THREE.PointLight;
  panel: THREE.Mesh;
  panelBaseY: number;
  warnT: number;
  openT: number;
  open: number;
}

export const CONTAINER_L = 6.06;
export const CONTAINER_W = 2.44;
export const CONTAINER_H = 2.6;
export const CRATE_H = 1.0;

const INWARD: Record<Side, THREE.Vector3> = {
  north: new THREE.Vector3(0, 0, 1),
  south: new THREE.Vector3(0, 0, -1),
  east: new THREE.Vector3(-1, 0, 0),
  west: new THREE.Vector3(1, 0, 0),
};

/**
 * Builds one arena from an ArenaDef. All meshes live in `scene` (one scene per arena);
 * colliders are axis-aligned boxes used by the player, drones, robots, bullets and grenades.
 */
export class World {
  scene: THREE.Scene;
  def: ArenaDef;
  half: number;
  colliders: Collider[] = [];
  /** climbable trees (battle maps): trunk base, scale and crown kind */
  trees: { x: number; y: number; z: number; s: number; kind: 'leaf' | 'pine' }[] = [];
  gates: Gate[] = [];
  playerStart: THREE.Vector3;
  playerYaw: number;
  medkitPos: THREE.Vector3;
  ammoPos: THREE.Vector3;
  medkit!: THREE.Group;
  medkitLight!: THREE.PointLight;
  medkitBeam!: THREE.Mesh;
  ammoCrate!: THREE.Group;
  ammoLight!: THREE.PointLight;
  private rain?: THREE.LineSegments;
  private rainMat?: THREE.ShaderMaterial;
  mats: Record<string, THREE.MeshStandardMaterial> = {};
  containerMats: THREE.MeshStandardMaterial[] = [];
  flickerLamps: { light: THREE.SpotLight; mat: THREE.MeshStandardMaterial; base: number; phase: number }[] = [];
  animated: ((t: number, dt: number) => void)[] = [];
  barrels: { collider: ReturnType<typeof makeBox>; mesh: THREE.Mesh; explosive: boolean; hp: number; pos: THREE.Vector3; alive: boolean }[] = [];
  private disposables: { dispose: () => void }[] = [];

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, def: ArenaDef) {
    this.scene = scene;
    this.def = def;
    this.half = def.half;
    this.playerStart = def.playerStart.clone();
    this.playerYaw = def.playerYaw;
    this.medkitPos = def.medkit.clone();
    this.ammoPos = def.ammo.clone();
    const p = def.palette;
    scene.background = new THREE.Color(p.bg);
    scene.fog = new THREE.FogExp2(p.fog, p.fogDensity);
    this.buildEnvironment(renderer);
    this.buildMaterials();
    if (!def.terrain) this.buildGround();
    this.buildPerimeter();
    const hemi = new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemiIntensity);
    scene.add(hemi);
    def.build(this);
    if (!def.noPickups) {
      this.buildMedkit();
      this.buildAmmoCrate();
    }
    if (p.rain) this.buildRain();
    if (def.sky === 'dusk') this.buildDuskSky();
    else if (def.sky !== 'none') this.buildNightSky();
  }

  /** Ground height (terrain on battle fields, otherwise flat at 0). */
  heightAt = (x: number, z: number) => (this.def.terrain ? this.def.terrain.height(x, z) : 0);

  // ---------------------------------------------------------------- collider grid
  // Big maps have thousands of tree and rock colliders; checking them all every frame is slow.
  private grid = new Map<number, Collider[]>();
  private gridBig: Collider[] = [];
  private gridN = -1;
  private static readonly CELL = 16;
  private buildGrid() {
    const C = World.CELL;
    this.grid.clear();
    this.gridBig = [];
    for (const c of this.colliders) {
      if (c.max.x - c.min.x > C * 3 || c.max.z - c.min.z > C * 3) {
        this.gridBig.push(c);
        continue;
      }
      for (let i = Math.floor(c.min.x / C); i <= Math.floor(c.max.x / C); i++)
        for (let j = Math.floor(c.min.z / C); j <= Math.floor(c.max.z / C); j++) {
          const key = (i + 4096) * 8192 + (j + 4096);
          let list = this.grid.get(key);
          if (!list) this.grid.set(key, (list = []));
          list.push(c);
        }
    }
    this.gridN = this.colliders.length;
  }
  /** Colliders that might touch the square around (x, z) (may include a few extra, and duplicates). */
  near(x: number, z: number, r: number): Collider[] {
    if (this.gridN !== this.colliders.length) this.buildGrid();
    const C = World.CELL;
    const out = this.gridBig.slice();
    for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++)
      for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++) {
        const list = this.grid.get((i + 4096) * 8192 + (j + 4096));
        if (list) for (const c of list) out.push(c);
      }
    return out;
  }

  /** Distance along a normalized ray to the ground, or -1 if it doesn't reach within maxT. */
  rayGround(o: THREE.Vector3, d: THREE.Vector3, maxT: number) {
    if (this.def.terrain) return this.def.terrain.raycast(o, d, maxT);
    if (d.y >= -1e-4) return -1;
    const t = -o.y / d.y;
    return t <= maxT ? t : -1;
  }

  private buildDuskSky() {
    const sky = new Sky();
    (sky as unknown as THREE.Mesh).geometry = new THREE.SphereGeometry(1, 32, 16); // a sphere keeps every point inside the far plane
    sky.scale.setScalar(230);
    const u = sky.material.uniforms;
    u.turbidity.value = 8;
    u.rayleigh.value = 2.0;
    u.mieCoefficient.value = 0.0035; // a smaller, softer sun glow
    u.mieDirectionalG.value = 0.72;
    const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(87.5), THREE.MathUtils.degToRad(-55));
    u.sunPosition.value.copy(sun);
    this.scene.add(sky);
    this.scene.background = null;
    (sky.material as THREE.ShaderMaterial).fog = false;
  }

  private buildNightSky() {
    const n = 1400;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().setFromSphericalCoords(225, Math.acos(Math.random() * 0.9), Math.random() * Math.PI * 2);
      pos.set([v.x, v.y, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xbfd0ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: this.def.palette.rain ? 0.25 : 0.8 }));
    this.scene.add(stars);
    const moonC = document.createElement('canvas');
    moonC.width = moonC.height = 128;
    const ctx = moonC.getContext('2d')!;
    const grd = ctx.createRadialGradient(64, 64, 10, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,250,235,1)');
    grd.addColorStop(0.35, 'rgba(235,235,220,1)');
    grd.addColorStop(0.42, 'rgba(200,210,230,0.35)');
    grd.addColorStop(1, 'rgba(160,180,220,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 128, 128);
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(moonC), fog: false, transparent: true, depthWrite: false, opacity: this.def.palette.rain ? 0.35 : 0.9 }));
    moon.position.set(-300, 420, -600).setLength(228);
    moon.scale.setScalar(26);
    this.scene.add(moon);
  }

  // ---------- environment reflection map (for wet surfaces) ----------
  private buildEnvironment(renderer: THREE.WebGLRenderer) {
    const p = this.def.palette;
    if (p.daylight) {
      // daytime battle maps: shaded sides pick up sky blue, shiny things reflect the sky and sun
      const d = p.daylight;
      const rt = daylightEnvironment(renderer, d.zenith, d.horizon, d.ground, d.sun, d.dir);
      this.scene.environment = rt.texture;
      this.scene.environmentIntensity = QUALITY[settings.quality].post ? 0.75 : 0.6;
      this.disposables.push(rt);
      return;
    }
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x05070b);
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.MeshBasicMaterial({ color: p.envSky, side: THREE.BackSide })));
    const lc = new THREE.Color(p.lamp).multiplyScalar(3.2);
    const lampMat = new THREE.MeshBasicMaterial({ color: lc });
    for (const q of [
      [30, 22, -30],
      [30, 22, 30],
      [-30, 22, 30],
      [-30, 22, -30],
      [-40, 10, 0],
    ]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(4, 1.5, 4), lampMat);
      m.position.set(q[0], q[1], q[2]);
      envScene.add(m);
    }
    const red = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.3, 0.2) }));
    red.position.set(0, 4, -45);
    envScene.add(red);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(envScene, 0.02);
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.55;
    this.disposables.push(rt);
    pmrem.dispose();
  }

  private buildMaterials() {
    const p = this.def.palette;
    const concrete = T.concreteTexture();
    const puddles = T.puddleRoughness();
    concrete.repeat.set(30, 30);
    puddles.repeat.set(5, 5);
    const M = this.mats;
    if (this.def.ground === 'grass') {
      const grass = T.grassTexture();
      grass.repeat.set(40, 40);
      M.ground = new THREE.MeshStandardMaterial({ map: grass, roughness: 1, metalness: 0, envMapIntensity: 0.4 });
    } else M.ground = new THREE.MeshStandardMaterial({ map: concrete, roughnessMap: puddles, roughness: 1.0, metalness: 0.0, color: p.ground, envMapIntensity: 1.4 });
    const dockTex = T.concreteTexture();
    dockTex.repeat.set(3, 10);
    const dockR = T.puddleRoughness();
    dockR.repeat.set(1, 2);
    M.dock = new THREE.MeshStandardMaterial({ map: dockTex, roughnessMap: dockR, roughness: 1, color: 0xb0b4ba, envMapIntensity: 1.2 });
    M.wall = new THREE.MeshStandardMaterial({ map: T.wallTexture(), roughness: 0.6, metalness: 0.4, color: 0xa0a8b0 });
    M.door = new THREE.MeshStandardMaterial({ map: T.rollerDoorTexture(), roughness: 0.5, metalness: 0.5 });
    M.wood = new THREE.MeshStandardMaterial({ map: T.woodTexture(), roughness: 0.85 });
    M.hazard = new THREE.MeshStandardMaterial({ map: T.hazardTexture(), roughness: 0.55, emissive: 0x2a1e00, emissiveIntensity: 0.4 });
    M.barrier = new THREE.MeshStandardMaterial({ map: T.barrierTexture(), roughness: 0.6 });
    M.metal = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.35, metalness: 0.85 });
    M.darkMetal = new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.45, metalness: 0.7 });
    M.rubber = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
    M.forklift = new THREE.MeshStandardMaterial({ color: 0xd99a12, roughness: 0.45, metalness: 0.3 });
    M.paint = new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
    M.white = new THREE.MeshStandardMaterial({ color: 0xd8dade, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
    M.bg = new THREE.MeshStandardMaterial({ color: 0x15191f, roughness: 0.9 });
    M.rust = new THREE.MeshStandardMaterial({ color: 0x5a3a28, roughness: 0.8, metalness: 0.4 });
    M.gravel = new THREE.MeshStandardMaterial({ color: 0x3a3836, roughness: 1 });
    M.sleeper = new THREE.MeshStandardMaterial({ color: 0x2e241c, roughness: 0.95 });
    M.rail = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.25, metalness: 1 });
    M.fence = new THREE.MeshStandardMaterial({ map: T.fenceTexture(), alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.4 });
    const cols: [string, number][] = [
      ['#8a2c1f', 1],
      ['#1f4e7a', 2],
      ['#2f6a3a', 3],
      ['#6b6f75', 4],
      ['#9a6a1c', 5],
    ];
    for (const [c, s] of cols) this.containerMats.push(new THREE.MeshStandardMaterial({ map: T.containerTexture(c, s), roughness: 0.55, metalness: 0.45 }));
  }

  // ---------------------------------------------------------------- builder helpers (used by arena defs)
  box(min: [number, number, number], max: [number, number, number], mat: THREE.Material, collide = true, shadow = true) {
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

  collider(min: [number, number, number], max: [number, number, number], playerOnly = false) {
    this.colliders.push(makeBox(min[0], min[1], min[2], max[0], max[1], max[2], playerOnly));
  }

  container(x0: number, z0: number, alongX: boolean, y0 = 0, colorIdx = 0) {
    const sx = alongX ? CONTAINER_L : CONTAINER_W;
    const sz = alongX ? CONTAINER_W : CONTAINER_L;
    const mat = this.containerMats[colorIdx % this.containerMats.length];
    const m = this.box([x0, y0, z0], [x0 + sx, y0 + CONTAINER_H, z0 + sz], mat);
    const fx = alongX ? 0.12 : sx;
    const fz = alongX ? sz : 0.12;
    for (const end of [0, 1]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(fx + 0.02, CONTAINER_H + 0.02, fz + 0.02), this.mats.darkMetal);
      if (alongX) f.position.set(x0 + (end ? sx - 0.06 : 0.06), y0 + CONTAINER_H / 2, z0 + sz / 2);
      else f.position.set(x0 + sx / 2, y0 + CONTAINER_H / 2, z0 + (end ? sz - 0.06 : 0.06));
      f.castShadow = true;
      this.scene.add(f);
    }
    return m;
  }

  crate(x: number, z: number, stack = 1, y0 = 0) {
    for (let i = 0; i < stack; i++) {
      const m = this.box([x - 0.6, y0 + i * CRATE_H, z - 0.6], [x + 0.6, y0 + (i + 1) * CRATE_H, z + 0.6], this.mats.wood, false);
      m.rotation.y = (i % 2) * 0.04;
    }
    this.colliders.push(makeBox(x - 0.6, y0, z - 0.6, x + 0.6, y0 + stack * CRATE_H, z + 0.6));
  }

  jersey(x: number, z: number, alongX: boolean) {
    const L = 3.0;
    const hx = alongX ? L / 2 : 0.3;
    const hz = alongX ? 0.3 : L / 2;
    this.box([x - hx, 0, z - hz], [x + hx, 0.45, z + hz], this.mats.barrier, false);
    const tx = alongX ? hx : 0.16;
    const tz = alongX ? 0.16 : hz;
    this.box([x - tx, 0.45, z - tz], [x + tx, 0.82, z + tz], this.mats.barrier, false);
    this.colliders.push(makeBox(x - hx, 0, z - hz, x + hx, 0.82, z + hz));
  }

  barrel(x: number, z: number, color = 0x1f5fa8, y0 = this.heightAt(x, z)) {
    const explosive = color === 0x8a1c14;
    const mat = new THREE.MeshStandardMaterial({ color: explosive ? 0xb3201a : color, roughness: 0.4, metalness: 0.6 });
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 16), mat);
    m.position.set(x, y0 + 0.45, z);
    m.castShadow = m.receiveShadow = true;
    this.scene.add(m);
    if (explosive) {
      // hazard band + flame label so it reads as "shoot me"
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.305, 0.305, 0.14, 16), this.mats.hazard);
      band.position.y = 0.12;
      m.add(band);
    }
    const c = makeBox(x - 0.3, y0, z - 0.3, x + 0.3, y0 + 0.9, z + 0.3);
    this.colliders.push(c);
    this.barrels.push({ collider: c, mesh: m, explosive, hp: 30, pos: new THREE.Vector3(x, y0 + 0.5, z), alive: true });
  }

  barrelIndexFor(c: { min: THREE.Vector3 }) {
    return this.barrels.findIndex((b) => b.alive && b.explosive && b.collider === c);
  }

  removeBarrel(i: number) {
    const b = this.barrels[i];
    if (!b || !b.alive) return null;
    b.alive = false;
    this.scene.remove(b.mesh);
    const ci = this.colliders.indexOf(b.collider);
    if (ci >= 0) this.colliders.splice(ci, 1);
    return b;
  }

  pallet(x: number, z: number) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.14, 1.0), this.mats.wood);
    m.position.set(x, 0.07, z);
    m.receiveShadow = true;
    this.scene.add(m);
  }

  paintLine(x0: number, z0: number, x1: number, z1: number, w = 0.15, mat: THREE.Material = this.mats.paint, y = 0.012) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, w), mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = -Math.atan2(z1 - z0, x1 - x0);
    m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    m.receiveShadow = true;
    this.scene.add(m);
  }

  /** Steps rising from height 0 to `top`, going in direction (dx,dz) from (x,z), `width` wide. */
  steps(x: number, z: number, dx: number, dz: number, top: number, width: number, mat: THREE.Material = this.mats.dock) {
    const n = Math.ceil(top / 0.3);
    for (let i = 0; i < n; i++) {
      const h = Math.min(top, (i + 1) * 0.3);
      const cx = x + dx * (i + 0.5);
      const cz = z + dz * (i + 0.5);
      const hx = dx !== 0 ? 0.5 : width / 2;
      const hz = dz !== 0 ? 0.5 : width / 2;
      this.box([cx - hx, 0, cz - hz], [cx + hx, h, cz + hz], mat);
    }
  }

  floodlight(x: number, z: number, tx: number, tz: number, shadow: boolean, intensity = 400, flicker = false, color?: number) {
    const H = 13;
    const col = color ?? this.def.palette.lamp;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, H, 10), this.mats.metal);
    pole.position.set(x, H / 2, z);
    pole.castShadow = true;
    this.scene.add(pole);
    this.colliders.push(makeBox(x - 0.25, 0, z - 0.25, x + 0.25, H, z + 0.25));
    const headMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: col, emissiveIntensity: 6 });
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.35, 0.9), headMat);
    head.position.set(x, H + 0.2, z);
    head.lookAt(tx, 0, tz);
    this.scene.add(head);
    const light = new THREE.SpotLight(col, intensity, 70, Math.PI / 4.2, 0.55, 1.6);
    light.position.set(x, H, z);
    light.target.position.set(tx, 0, tz);
    this.scene.add(light, light.target);
    if (shadow && QUALITY[settings.quality].shadows) {
      light.castShadow = true;
      light.shadow.mapSize.set(1024, 1024);
      light.shadow.camera.near = 2;
      light.shadow.camera.far = 70;
      light.shadow.bias = -0.0004;
      light.shadow.normalBias = 0.03;
    }
    const dir = new THREE.Vector3(tx - x, -H, tz - z);
    const len = dir.length() * 0.75;
    const coneGeo = new THREE.ConeGeometry(len * Math.tan(Math.PI / 5.5), len, 24, 1, true);
    coneGeo.translate(0, -len / 2, 0);
    const coneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { color: { value: new THREE.Color(col) } },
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
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(x, H, z);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
    this.scene.add(cone);
    if (flicker) this.flickerLamps.push({ light, mat: headMat, base: intensity, phase: Math.random() * 10 });
    return { light, headMat };
  }

  wallLamp(x: number, y: number, z: number, tx: number, tz: number, color = 0xcfe0ff, intensity = 90) {
    const l = new THREE.SpotLight(color, intensity, 25, Math.PI / 3, 0.6, 1.6);
    l.position.set(x, y, z);
    l.target.position.set(tx, 0, tz);
    this.scene.add(l, l.target);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 0.4), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: 5 }));
    lamp.position.set(x, y + 0.1, z);
    this.scene.add(lamp);
  }

  glow(x: number, y: number, z: number, color: number, size = 0.15) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(size, 12, 8), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: 6 }));
    m.position.set(x, y, z);
    this.scene.add(m);
    return m;
  }

  silhouette(x: number, z: number, w: number, h: number, d: number) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mats.bg);
    m.position.set(x, h / 2, z);
    this.scene.add(m);
  }

  // ---------------------------------------------------------------- ground + perimeter
  private buildGround() {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), this.mats.ground);
    g.rotation.x = -Math.PI / 2;
    g.receiveShadow = true;
    this.scene.add(g);
  }

  private fenceSegment(x0: number, z0: number, x1: number, z1: number) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.01) return;
    const H = 5;
    const mat = this.mats.fence.clone();
    const tex = this.mats.fence.map!.clone();
    tex.repeat.set(len * 1.4, H * 1.4);
    tex.needsUpdate = true;
    mat.map = tex;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, H), mat);
    m.position.set((x0 + x1) / 2, H / 2, (z0 + z1) / 2);
    m.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    m.castShadow = true;
    this.scene.add(m);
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
    const t = 0.2;
    this.colliders.push(makeBox(Math.min(x0, x1) - t, 0, Math.min(z0, z1) - t, Math.max(x0, x1) + t, H + 1, Math.max(z0, z1) + t));
  }

  private wallSegment(x0: number, z0: number, x1: number, z1: number) {
    const t = 1.5;
    const H = 8;
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minZ = Math.min(z0, z1);
    const maxZ = Math.max(z0, z1);
    const alongX = maxX - minX > maxZ - minZ;
    const out = alongX ? Math.sign(z0) || 1 : Math.sign(x0) || 1;
    const b: [number, number, number] = alongX ? [minX, 0, out > 0 ? maxZ : minZ - t] : [out > 0 ? maxX : minX - t, 0, minZ];
    const e: [number, number, number] = alongX ? [maxX, H, out > 0 ? maxZ + t : minZ] : [out > 0 ? maxX + t : minX, H, maxZ];
    const m = this.box(b, e, this.mats.wall);
    const tex = (m.material as THREE.MeshStandardMaterial).map;
    void tex;
  }

  private buildPerimeter() {
    const H = this.half;
    const W = 6;
    const sides: Side[] = ['north', 'east', 'south', 'west'];
    for (const side of sides) {
      const kind = this.def.sides[side];
      const gates = this.def.gates.filter((g) => g.side === side).map((g) => g.at).sort((a, b) => a - b);
      // build the side as segments between gate openings
      const cuts: [number, number][] = [];
      let start = -H;
      for (const at of gates) {
        cuts.push([start, at - W / 2 - 0.5]);
        start = at + W / 2 + 0.5;
      }
      cuts.push([start, H]);
      if (kind !== 'none') {
        for (const [a, b] of cuts) {
          if (b - a < 0.1) continue;
          const pts = this.sidePoints(side, a, b);
          if (kind === 'fence') this.fenceSegment(pts[0], pts[1], pts[2], pts[3]);
          else this.wallSegment(pts[0], pts[1], pts[2], pts[3]);
        }
      }
    }
    for (const g of this.def.gates) this.gate(g.name, g.side, g.at);
    for (const s of this.def.silhouettes ?? []) this.silhouette(s[0], s[1], s[2], s[3], s[4]);
  }

  private sidePoints(side: Side, a: number, b: number): [number, number, number, number] {
    const H = this.half;
    if (side === 'north') return [a, -H, b, -H];
    if (side === 'south') return [a, H, b, H];
    if (side === 'east') return [H, a, H, b];
    return [-H, a, -H, b];
  }

  private gate(name: string, side: Side, at: number) {
    const W = 6;
    const GH = 4.2;
    const H = this.half;
    const inward = INWARD[side];
    const axisX = side === 'north' || side === 'south';
    const cx = axisX ? at : side === 'east' ? H : -H;
    const cz = axisX ? (side === 'north' ? -H : H) : at;
    const off = (s: number) => (axisX ? new THREE.Vector3(cx + s, 0, cz) : new THREE.Vector3(cx, 0, cz + s));
    for (const s of [-W / 2 - 0.25, W / 2 + 0.25]) {
      const p = off(s);
      this.box([p.x - 0.25, 0, p.z - 0.25], [p.x + 0.25, 5.4, p.z + 0.25], this.mats.hazard);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(axisX ? W + 1 : 0.5, 0.5, axisX ? 0.5 : W + 1), this.mats.darkMetal);
    lintel.position.set(cx, 5.4, cz);
    this.scene.add(lintel);
    const panelMat = new THREE.MeshStandardMaterial({ map: T.rollerDoorTexture(), roughness: 0.4, metalness: 0.6, color: 0x9aa3ad });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(axisX ? W : 0.12, GH, axisX ? 0.12 : W), panelMat);
    panel.position.set(cx, GH / 2, cz);
    panel.castShadow = true;
    this.scene.add(panel);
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
    const ix = inward.x * 4;
    const iz = inward.z * 4;
    this.paintLine(cx - (axisX ? 3 : 0), cz - (axisX ? 0 : 3), cx + (axisX ? 3 : 0), cz + (axisX ? 0 : 3), 0.2);
    this.paintLine(cx - (axisX ? 3 : 0) + ix, cz - (axisX ? 0 : 3) + iz, cx + (axisX ? 3 : 0) + ix, cz + (axisX ? 0 : 3) + iz, 0.2);
    if (axisX) this.colliders.push(makeBox(cx - W / 2, 0, cz - 0.3, cx + W / 2, 6, cz + 0.3, true));
    else this.colliders.push(makeBox(cx - 0.3, 0, cz - W / 2, cx + 0.3, 6, cz + W / 2, true));
    const spawn = new THREE.Vector3(cx - inward.x * 7, 2.6, cz - inward.z * 7);
    const entry = new THREE.Vector3(cx + inward.x * 5, 2.0, cz + inward.z * 5);
    const groundSpawn = new THREE.Vector3(cx - inward.x * 3, 0, cz - inward.z * 3);
    const groundEntry = new THREE.Vector3(cx + inward.x * 3.5, 0, cz + inward.z * 3.5);
    this.gates.push({ name, spawn, entry, groundSpawn, groundEntry, lampMat, light, panel, panelBaseY: GH / 2, warnT: 0, openT: 0, open: 0 });
  }

  // ---------------------------------------------------------------- pickups
  private buildMedkit() {
    const group = new THREE.Group();
    const kitMat = new THREE.MeshStandardMaterial({ map: T.medkitTexture(), roughness: 0.4, emissive: 0x0a3318, emissiveIntensity: 0.5 });
    const kit = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.38, 0.45), kitMat);
    kit.castShadow = true;
    group.add(kit);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.025, 6, 12, Math.PI), this.mats.darkMetal);
    handle.position.y = 0.19;
    kit.add(handle);
    group.position.copy(this.medkitPos).setY(this.medkitPos.y + 1.0);
    this.scene.add(group);
    const pad = new THREE.Mesh(
      new THREE.RingGeometry(0.7, 0.9, 32),
      new THREE.MeshStandardMaterial({ color: 0x0c3, emissive: 0x18ff6a, emissiveIntensity: 1.2, side: THREE.DoubleSide }),
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.copy(this.medkitPos).setY(this.medkitPos.y + 0.02);
    this.scene.add(pad);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.6, 9, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x1aff70, transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.copy(this.medkitPos).setY(this.medkitPos.y + 4.5);
    this.scene.add(beam);
    const light = new THREE.PointLight(0x2bff78, 6, 8, 1.8);
    light.position.copy(this.medkitPos).setY(this.medkitPos.y + 1.4);
    this.scene.add(light);
    this.medkit = group;
    this.medkitLight = light;
    this.medkitBeam = beam;
  }

  private buildAmmoCrate() {
    // grenade resupply crate
    const g = new THREE.Group();
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 0.55), new THREE.MeshStandardMaterial({ color: 0x3e4a2c, roughness: 0.6, metalness: 0.2 }));
    crate.position.y = 0.225;
    crate.castShadow = true;
    g.add(crate);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 0.57), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffb21a, emissiveIntensity: 1.5 }));
    band.position.y = 0.36;
    g.add(band);
    for (let i = 0; i < 3; i++) {
      const gr = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshStandardMaterial({ color: 0x4a5a32, roughness: 0.5 }));
      gr.position.set(-0.22 + i * 0.22, 0.5, 0);
      g.add(gr);
    }
    g.position.copy(this.ammoPos);
    this.scene.add(g);
    const light = new THREE.PointLight(0xffb21a, 4, 6, 1.8);
    light.position.copy(this.ammoPos).setY(this.ammoPos.y + 1.2);
    this.scene.add(light);
    this.colliders.push(makeBox(this.ammoPos.x - 0.45, this.ammoPos.y, this.ammoPos.z - 0.28, this.ammoPos.x + 0.45, this.ammoPos.y + 0.45, this.ammoPos.z + 0.28));
    this.ammoCrate = g;
    this.ammoLight = light;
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
    this.rain = mesh;
    this.rainMat = mat;
  }

  warnGate(g: Gate, seconds: number) {
    g.warnT = Math.max(g.warnT, seconds);
    g.openT = Math.max(g.openT, seconds + 2.0);
  }

  update(dt: number, time: number, camPos: THREE.Vector3, medkitActive: boolean, ammoActive: boolean) {
    if (this.rainMat) {
      this.rainMat.uniforms.uTime.value = time;
      this.rainMat.uniforms.uCam.value.copy(camPos);
    }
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
    if (this.medkit) {
      this.medkit.visible = medkitActive;
      this.medkitBeam.visible = medkitActive;
      this.medkitLight.intensity = medkitActive ? 6 + Math.sin(time * 4) * 2 : 0;
      this.medkit.rotation.y = time * 1.6;
      this.medkit.position.y = this.medkitPos.y + 1.0 + Math.sin(time * 2.4) * 0.12;
    }
    if (this.ammoCrate) {
      this.ammoCrate.visible = ammoActive;
      this.ammoLight.intensity = ammoActive ? 4 + Math.sin(time * 5) * 1.5 : 0;
    }
    for (const f of this.flickerLamps) {
      const k = Math.sin(time * 37 + f.phase) * Math.sin(time * 3.1 + f.phase) > 0.92 ? 0.25 : 1;
      f.light.intensity = f.base * k;
      f.mat.emissiveIntensity = 6 * k;
    }
    for (const a of this.animated) a(time, dt);
  }

  dispose() {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (mat) {
        for (const x of Array.isArray(mat) ? mat : [mat]) {
          for (const v of Object.values(x)) if (v instanceof THREE.Texture) v.dispose();
          x.dispose();
        }
      }
    });
    for (const d of this.disposables) d.dispose();
  }
}
