// Three more battle maps, built from one recipe: a height field, a colour rule, a sky,
// vegetation, buildings and props. Dust Canyon (desert mesas), Frostpeak (snowy valley)
// and Ghost Town (an abandoned town on a river).
import * as THREE from 'three';
import { addChunked, addRipples, addWind } from './gfx';
import type { ArenaDef } from '../arenas';
import type { World } from '../World';
import type { WeaponId } from '../weapons';
import type { AnimalKind } from './Animals';
import { makeBox } from '../physics';
import * as T from '../textures';
import { treeGeometries } from '../outskirts';
import { QUALITY, settings } from '../settings';
import { Terrain, fbm, rng, smoothstep } from './terrain';
import { emberEnv, flushRocks, paintedSky, rock, shack, watchtower } from './emberIsland';
import type { FieldDef, LootKind, LootSpawn } from './fields';

type Site = { kind: 'shack' | 'tower' | 'house' | 'church' | 'watertower' | 'barn'; x: number; z: number; sx?: number; sz?: number; color?: string };

interface Biome {
  id: string;
  name: string;
  subtitle: string;
  blurb: string;
  size: string;
  half: number;
  seed: number;
  /** raw height before building sites are levelled */
  height: (x: number, z: number) => number;
  color: (x: number, z: number, h: number, slope: number, c: THREE.Color) => void;
  sky: { zenith: number; horizon: number; sunDir: THREE.Vector3; glow: number; fogDensity: number; hemiSky: number; hemiGround: number; hemi: number; sun: number; sunColor: number; exposure: number; bloom: number };
  water?: { level: number; color: number; opacity: number };
  trees: { kind: 'pine' | 'leaf' | 'dead' | 'cactus' | 'snowpine'; clusters: number; perCluster: number; singles: number; ok?: (x: number, z: number, h: number) => boolean }[];
  rocks: { count: number; color: number; size: number };
  sites: Site[];
  centre: THREE.Vector2;
  /** the loot centre's set piece */
  centrepiece: (w: World, ground: (x: number, z: number) => number) => void;
  props?: (w: World, ground: (x: number, z: number) => number, r: () => number) => void;
  particles?: 'snow' | 'dust';
  animals: [AnimalKind, number][];
  dry: (x: number, z: number, h: number) => boolean;
  extraLoot: [LootKind, WeaponId | undefined, number, number, number][]; // kind, weapon, x, z, respawn
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const NO_OBJECTIVE = { type: 'none' as const, title: 'Last one standing', brief: 'Grab gear at the centre. Three lives each. Last one standing takes the pot.', noun: '', points: [], time: 0, radius: 0 };
const NO_PRESSURE = { weights: { rushers: 1, heavies: 0, robots: 0 }, interval: 99, maxAlive: 0, finale: { rushers: 0, heavies: 0, robots: 0 } };

// ---------------------------------------------------------------- shared props
function house(w: World, s: Site, ground: (x: number, z: number) => number) {
  const sx = s.sx ?? 7;
  const sz = s.sz ?? 6;
  const roof = new THREE.MeshStandardMaterial({ color: 0x5a3a2c, roughness: 0.85 });
  const base = shack(w, s.x, s.z, sx, sz, ground, s.color ?? '#9a8a74', roof);
  // a pitched roof on top (visual) and a chimney
  const geo = new THREE.CylinderGeometry(0.01, (Math.max(sx, sz) / 2) * 1.05, 1.8, 4, 1);
  geo.rotateY(Math.PI / 4);
  const peak = new THREE.Mesh(geo, roof);
  peak.scale.set(sx / Math.max(sx, sz), 1, sz / Math.max(sx, sz));
  peak.position.set(s.x, base + 2.98 + 0.9, s.z);
  peak.castShadow = true;
  w.scene.add(peak);
  w.box([s.x + sx / 2 - 1.2, base + 2.8, s.z - 0.4], [s.x + sx / 2 - 0.6, base + 4.6, s.z + 0.2], w.mats.wall, false);
}

function church(w: World, s: Site, ground: (x: number, z: number) => number) {
  const base = shack(w, s.x, s.z, 8, 12, ground, '#c9c2b4', new THREE.MeshStandardMaterial({ color: 0x3a3e46, roughness: 0.8 }));
  const white = new THREE.MeshStandardMaterial({ map: T.plankTexture('#d8d2c6', 3), roughness: 0.9 });
  // bell tower at the back, with a steeple
  w.box([s.x - 1.8, base, s.z - 8.2], [s.x + 1.8, base + 9, s.z - 4.6], white);
  const steeple = new THREE.Mesh(new THREE.ConeGeometry(2.4, 5, 4), new THREE.MeshStandardMaterial({ color: 0x3a3e46, roughness: 0.8 }));
  steeple.rotation.y = Math.PI / 4;
  steeple.position.set(s.x, base + 11.5, s.z - 6.4);
  steeple.castShadow = true;
  w.scene.add(steeple);
  w.box([s.x - 0.06, base + 14, s.z - 6.46], [s.x + 0.06, base + 15.4, s.z - 6.34], w.mats.darkMetal, false);
  w.box([s.x - 0.4, base + 14.8, s.z - 6.46], [s.x + 0.4, base + 14.92, s.z - 6.34], w.mats.darkMetal, false);
}

function waterTower(w: World, s: Site, ground: (x: number, z: number) => number) {
  const base = ground(s.x, s.z);
  const top = base + 9;
  for (const [dx, dz] of [
    [-1.8, -1.8],
    [1.8, -1.8],
    [-1.8, 1.8],
    [1.8, 1.8],
  ])
    w.box([s.x + dx - 0.18, ground(s.x + dx, s.z + dz) - 0.4, s.z + dz - 0.18], [s.x + dx + 0.18, top, s.z + dz + 0.18], w.mats.darkMetal);
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 4.2, 18), new THREE.MeshStandardMaterial({ color: 0x8a7c66, roughness: 0.7, metalness: 0.3 }));
  tank.position.set(s.x, top + 2.1, s.z);
  tank.castShadow = true;
  w.scene.add(tank);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(3.2, 1.6, 18), w.mats.rust);
  cap.position.set(s.x, top + 5, s.z);
  w.scene.add(cap);
  w.colliders.push(makeBox(s.x - 2.6, top, s.z - 2.6, s.x + 2.6, top + 5.8, s.z + 2.6));
}

function barn(w: World, s: Site, ground: (x: number, z: number) => number) {
  const red = new THREE.MeshStandardMaterial({ color: 0x5a2a22, roughness: 0.9 });
  shack(w, s.x, s.z, s.sx ?? 10, s.sz ?? 8, ground, '#7a2e24', red);
}

function wreck(w: World, x: number, z: number, yaw: number, color: number, ground: (x: number, z: number) => number) {
  const y = ground(x, z);
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.3 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.8, 4.4), paint);
  body.position.y = 0.75;
  g.add(body);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.6, 2.2), paint);
  cab.position.set(0, 1.45, -0.2);
  g.add(cab);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.45, 2.0), new THREE.MeshStandardMaterial({ color: 0x0a0c10, roughness: 0.2, metalness: 0.6 }));
  glass.position.set(0, 1.47, -0.2);
  g.add(glass);
  for (const [wx, wz] of [
    [-0.95, 1.4],
    [0.95, 1.4],
    [-0.95, -1.4],
    [0.95, -1.4],
  ]) {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.3, 10), w.mats.rubber);
    wh.rotation.z = Math.PI / 2;
    wh.position.set(wx, 0.38, wz);
    g.add(wh);
  }
  g.position.set(x, y, z);
  g.rotation.y = yaw;
  g.traverse((o) => (o.castShadow = o.receiveShadow = true));
  w.scene.add(g);
  const c = Math.abs(Math.cos(yaw));
  const sn = Math.abs(Math.sin(yaw));
  const hx = 0.95 * c + 2.2 * sn;
  const hz = 0.95 * sn + 2.2 * c;
  w.colliders.push(makeBox(x - hx, y, z - hz, x + hx, y + 1.75, z + hz));
}

function cactusGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.32, 0.38, 4.2, 8);
  trunk.translate(0, 2.1, 0);
  parts.push(trunk);
  for (const s of [-1, 1]) {
    const arm = new THREE.CylinderGeometry(0.22, 0.24, 1.0, 7);
    arm.rotateZ((Math.PI / 2) * s);
    arm.translate(0.6 * s, 1.8 + (s > 0 ? 0.4 : 0), 0);
    parts.push(arm);
    const up = new THREE.CylinderGeometry(0.2, 0.22, 1.4, 7);
    up.translate(1.05 * s, 2.45 + (s > 0 ? 0.4 : 0), 0);
    parts.push(up);
  }
  const g = new THREE.BufferGeometry();
  // merge by hand (no index juggling): convert to non-indexed and concat
  const arrs = parts.map((p) => p.toNonIndexed());
  const pos: number[] = [];
  const nrm: number[] = [];
  for (const a of arrs) {
    pos.push(...(a.attributes.position.array as Float32Array));
    nrm.push(...(a.attributes.normal.array as Float32Array));
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return g;
}

// ---------------------------------------------------------------- the recipe
/** How much bigger the maps are than they were designed (Dec 2026: "much bigger"). */
export const BIOME_SCALE = 1.6;
const K = BIOME_SCALE;
/** a design coordinate in the scaled world */
const k = (n: number) => n * K;

/** Spread a biome out by K: the land, sites and loot move apart, buildings stay their size. */
function scaleBiome(b: Biome): Biome {
  return {
    ...b,
    half: b.half * K,
    height: (x, z) => b.height(x / K, z / K),
    color: (x, z, h, slope, c) => b.color(x / K, z / K, h, slope * K, c),
    trees: b.trees.map((t) => ({ ...t, clusters: Math.round(t.clusters * K * K), singles: Math.round(t.singles * K * K), ok: t.ok ? (x, z, h) => t.ok!(x / K, z / K, h) : undefined })),
    rocks: { ...b.rocks, count: Math.round(b.rocks.count * K * K) },
    sites: b.sites.map((st) => ({ ...st, x: st.x * K, z: st.z * K })),
    centre: b.centre.clone().multiplyScalar(K),
    animals: b.animals.map(([a, n]) => [a, Math.round(n * K)] as [AnimalKind, number]),
    dry: (x, z, h) => b.dry(x / K, z / K, h),
    extraLoot: b.extraLoot.map(([kind, w, x, z, r]) => [kind, w, x * K, z * K, r] as Biome['extraLoot'][number]),
  };
}

function make(design: Biome): FieldDef {
  const b = scaleBiome(design);
  // level the ground under every building and the centre
  const flats = [{ x: b.centre.x, z: b.centre.y, r: 22 }, ...b.sites.map((s) => ({ x: s.x, z: s.z, r: Math.max(s.sx ?? 6, s.sz ?? 6) * 0.75 + 2 }))];
  const flatH = flats.map((f) => b.height(f.x, f.z));
  const heightFn = (x: number, z: number) => {
    let h = b.height(x, z);
    flats.forEach((f, i) => {
      const d = Math.hypot(x - f.x, z - f.z);
      h = THREE.MathUtils.lerp(flatH[i], h, smoothstep(f.r, f.r + 10, d));
    });
    // walls of the world
    const de = Math.max(Math.abs(x), Math.abs(z));
    h += smoothstep(b.half - 20, b.half - 3, de) * 24;
    return h;
  };
  const terrain = new Terrain(b.half, b.half > 300 ? 2.5 : 2, heightFn);
  const g = terrain.height;
  const nearSite = (x: number, z: number, pad: number) => flats.some((f) => Math.hypot(x - f.x, z - f.z) < f.r + pad);
  const flat = (x: number, z: number) => terrain.normal(x, z).y > 0.85;
  const ok = (x: number, z: number) => b.dry(x, z, g(x, z)) && flat(x, z) && Math.max(Math.abs(x), Math.abs(z)) < b.half - 26;

  const build = (w: World) => {
    const far = w.def.far ?? 700;
    const q = QUALITY[settings.quality];
    const bump = T.noiseTexture(b.seed, 256);
    bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
    w.scene.add(terrain.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, bumpMap: bump, bumpScale: 2, envMapIntensity: 0.3 }), b.color));
    if (b.water) {
      const water = new THREE.Mesh(new THREE.PlaneGeometry(b.half * 2, b.half * 2), new THREE.MeshStandardMaterial({ color: b.water.color, roughness: 0.08, metalness: 0.2, transparent: true, opacity: b.water.opacity, envMapIntensity: 1.2 }));
      addRipples(water.material as THREE.MeshStandardMaterial);
      water.rotation.x = -Math.PI / 2;
      water.position.y = b.water.level;
      w.scene.add(water);
    }
    // sky and light
    const sky = b.sky;
    emberEnv.sky = null;
    emberEnv.lava = null;
    emberEnv.lavaLight = null;
    emberEnv.smoke = null;
    paintedSky(w, far, sky.zenith, sky.horizon, sky.sunDir, sky.glow);
    const hemi = new THREE.HemisphereLight(sky.hemiSky, sky.hemiGround, sky.hemi);
    w.scene.add(hemi);
    emberEnv.hemi = hemi;
    const sun = new THREE.DirectionalLight(sky.sunColor, sky.sun);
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
    emberEnv.sunDir.copy(sky.sunDir).normalize();

    // edge walls
    const E = b.half - 2;
    w.collider([-b.half, -10, -b.half], [b.half, 80, -E]);
    w.collider([-b.half, -10, E], [b.half, 80, b.half]);
    w.collider([-b.half, -10, -b.half], [-E, 80, b.half]);
    w.collider([E, -10, -b.half], [b.half, 80, b.half]);

    // buildings
    for (const s of b.sites) {
      if (s.kind === 'shack') shack(w, s.x, s.z, s.sx ?? 5, s.sz ?? 4, g, s.color);
      else if (s.kind === 'tower') watchtower(w, s.x, s.z, g);
      else if (s.kind === 'house') house(w, s, g);
      else if (s.kind === 'church') church(w, s, g);
      else if (s.kind === 'watertower') waterTower(w, s, g);
      else if (s.kind === 'barn') barn(w, s, g);
    }
    b.centrepiece(w, g);
    const r = rng(b.seed);
    b.props?.(w, g, r);

    // vegetation
    const geos = treeGeometries();
    const cactus = cactusGeometry();
    const bark = new THREE.MeshStandardMaterial({ map: T.barkTexture(), roughness: 0.95 });
    const mats = {
      pine: new THREE.MeshStandardMaterial({ color: 0x41703d, roughness: 0.9 }),
      snowpine: new THREE.MeshStandardMaterial({ color: 0x9fb4a8, roughness: 0.85 }),
      leaf: new THREE.MeshStandardMaterial({ color: 0x648f38, roughness: 0.9 }),
      dead: new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 1 }),
      cactus: new THREE.MeshStandardMaterial({ color: 0x4f6e3a, roughness: 0.85 }),
    };
    addWind(mats.pine, 0.022);
    addWind(mats.snowpine, 0.018);
    addWind(mats.leaf, 0.03, 1.1);
    const m4 = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (const tr of b.trees) {
      const crowns: THREE.Matrix4[] = [];
      const trunks: THREE.Matrix4[] = [];
      const place = (x: number, z: number) => {
        const h = g(x, z);
        if (Math.max(Math.abs(x), Math.abs(z)) > b.half - 10 || Math.hypot(x - b.centre.x, z - b.centre.y) < 28 || nearSite(x, z, 4)) return;
        if (terrain.normal(x, z).y < 0.75) return;
        if (tr.ok && !tr.ok(x, z, h)) return;
        const sc = 0.8 + r() * 0.7;
        quat.setFromAxisAngle(up, r() * Math.PI * 2);
        m4.compose(v(x, h - 0.2, z), quat, v(sc, sc * (0.9 + r() * 0.4), sc));
        if (tr.kind !== 'cactus') trunks.push(m4.clone());
        if (tr.kind !== 'dead') crowns.push(m4.clone());
        if (tr.kind === 'leaf' || tr.kind === 'pine' || tr.kind === 'snowpine') w.trees.push({ x, y: h - 0.2, z, s: sc, kind: tr.kind === 'leaf' ? 'leaf' : 'pine' });
        const rad = (tr.kind === 'cactus' ? 0.4 : 0.3) * sc;
        w.colliders.push(makeBox(x - rad, h - 1, z - rad, x + rad, h + (tr.kind === 'cactus' ? 4 : 6) * sc, z + rad));
      };
      for (let i = 0; i < tr.clusters; i++) {
        const cx = (r() * 2 - 1) * (b.half - 20);
        const cz = (r() * 2 - 1) * (b.half - 20);
        const rad = 10 + r() * 22;
        for (let k = 0; k < tr.perCluster; k++) {
          const a = r() * Math.PI * 2;
          const d = Math.sqrt(r()) * rad;
          place(cx + Math.cos(a) * d, cz + Math.sin(a) * d);
        }
      }
      for (let i = 0; i < tr.singles; i++) place((r() * 2 - 1) * (b.half - 10), (r() * 2 - 1) * (b.half - 10));
      // map tiles: off-screen trees (and ones outside the shadow box) aren't drawn
      const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => {
        if (list.length) addChunked(w.scene, geo, mat, list);
      };
      if (tr.kind === 'cactus') inst(cactus, mats.cactus, crowns);
      else {
        inst(geos.trunk, tr.kind === 'dead' ? mats.dead : bark, trunks);
        if (tr.kind !== 'dead') inst(tr.kind === 'leaf' ? geos.leaf : geos.pine, mats[tr.kind], crowns);
      }
    }
    const rockMat = new THREE.MeshStandardMaterial({ color: b.rocks.color, roughness: 0.95, flatShading: true });
    for (let i = 0; i < b.rocks.count; i++) {
      const x = (r() * 2 - 1) * (b.half - 14);
      const z = (r() * 2 - 1) * (b.half - 14);
      if (Math.hypot(x - b.centre.x, z - b.centre.y) < 24 || nearSite(x, z, 3)) continue;
      if (b.water && g(x, z) < b.water.level + 0.3) continue;
      rock(w, x, z, (0.6 + r() * 1.4) * b.rocks.size, g, rockMat, r);
    }
    for (let i = 0; i < (b.id === 'town' ? 0 : 10); i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      rock(w, b.centre.x + Math.cos(a) * 26, b.centre.y + Math.sin(a) * 26, 1.6 + r() * 0.8, g, rockMat, r);
    }
    flushRocks(w);

    // falling snow or blowing dust around the camera
    if (b.particles) {
      const N = b.particles === 'snow' ? 2600 : 900;
      const pos = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) pos.set([(Math.random() - 0.5) * 80, Math.random() * 30, (Math.random() - 0.5) * 80], i * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const snow = b.particles === 'snow';
      const mat = new THREE.PointsMaterial({ color: snow ? 0xffffff : 0xd8c49c, size: snow ? 0.12 : 0.08, transparent: true, opacity: snow ? 0.85 : 0.45, depthWrite: false });
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      w.scene.add(pts);
      w.animated.push((time, dt) => {
        const cam = emberEnv.sky?.position;
        if (!cam) return;
        const a = geo.attributes.position as THREE.BufferAttribute;
        const fall = (snow ? 1.6 : 0.4) * dt;
        const drift = (snow ? 0.4 : 4) * dt;
        for (let i = 0; i < N; i++) {
          let x = a.getX(i) + drift + Math.sin(time * 0.7 + i) * 0.01;
          let y = a.getY(i) - fall * (0.6 + (i % 7) * 0.1);
          let z = a.getZ(i);
          if (y < cam.y - 10) y += 30;
          if (x - cam.x > 40) x -= 80;
          if (x - cam.x < -40) x += 80;
          if (z - cam.z > 40) z -= 80;
          if (z - cam.z < -40) z += 80;
          a.setXYZ(i, x, y, z);
        }
        a.needsUpdate = true;
      });
    }
  };

  // spawns on a ring, respawns anywhere dry and flat
  const spawns: THREE.Vector3[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    for (let rr = b.half * 0.35; rr < b.half * 0.75; rr += 4) {
      const x = b.centre.x + Math.cos(a) * rr;
      const z = b.centre.y + Math.sin(a) * rr;
      if (ok(x, z) && !nearSite(x, z, 1)) {
        spawns.push(v(x, g(x, z), z));
        break;
      }
    }
  }
  const rr = rng(b.seed + 1);
  const respawns: THREE.Vector3[] = [];
  for (let i = 0; respawns.length < 50 && i < 4000; i++) {
    const x = (rr() * 2 - 1) * (b.half - 30);
    const z = (rr() * 2 - 1) * (b.half - 30);
    if (Math.hypot(x - b.centre.x, z - b.centre.y) > 40 && ok(x, z) && !nearSite(x, z, 1)) respawns.push(v(x, g(x, z), z));
  }
  while (spawns.length < 8) spawns.push(respawns[spawns.length % respawns.length].clone());

  // loot: the centre pile, a medkit and ammo at every building, guns at some, and the extras
  const c = v(b.centre.x, g(b.centre.x, b.centre.y), b.centre.y);
  const loot: LootSpawn[] = [...centrePileAt(c)];
  const guns: WeaponId[] = ['rifle', 'shotgun', 'smg', 'marksman', 'rifle', 'smg'];
  b.sites.forEach((s, i) => {
    if (s.kind === 'watertower') return;
    const top = s.kind === 'tower' ? 7.2 : 0;
    loot.push({ kind: 'medkit', pos: v(s.x + 0.8, g(s.x, s.z) + top, s.z + 0.6), respawn: 45 });
    loot.push({ kind: i % 2 ? 'ammo' : 'grenade', pos: v(s.x - 0.8, g(s.x, s.z) + top, s.z - 0.6), respawn: 60 });
    if (i % 2 === 0) loot.push({ kind: 'gun', weapon: guns[(i / 2) % guns.length], pos: v(s.x, g(s.x, s.z) + top, s.z), respawn: 0 });
    else if (i % 4 === 1) loot.push({ kind: 'armor', pos: v(s.x, g(s.x, s.z) + top, s.z), respawn: 60 });
  });
  for (const [kind, weapon, x, z, respawn] of b.extraLoot) loot.push({ kind, weapon, pos: v(x, g(x, z), z), respawn });

  const arena: ArenaDef = {
    id: b.id,
    name: b.name,
    subtitle: b.subtitle,
    half: b.half,
    palette: { bg: b.sky.horizon, fog: b.sky.horizon, fogDensity: b.sky.fogDensity, hemiSky: 0xffffff, hemiGround: 0x444444, hemiIntensity: 0.1, envSky: b.sky.zenith, lamp: b.sky.sunColor, ground: 0x777777, rain: false, daylight: { zenith: b.sky.zenith, horizon: b.sky.horizon, ground: b.sky.hemiGround, sun: b.sky.sunColor, dir: b.sky.sunDir } },
    sides: { north: 'none', east: 'none', south: 'none', west: 'none' },
    gates: [],
    playerStart: spawns[0].clone(),
    playerYaw: 0,
    medkit: v(0, 0, 0),
    ammo: v(0, 0, 0),
    objective: NO_OBJECTIVE,
    extraction: v(0, -100, 0),
    extractionLabel: '',
    pressure: NO_PRESSURE,
    sky: 'none',
    terrain,
    far: 800,
    exposure: b.sky.exposure,
    bloom: b.sky.bloom,
    noPickups: true,
    build,
  };
  return { id: b.id, name: b.name, blurb: b.blurb, size: b.size, arena, centre: c, spawns, respawns, loot, water: b.water?.level, animals: b.animals };
}

function centrePileAt(c: THREE.Vector3): LootSpawn[] {
  const ring: [LootKind, WeaponId | undefined][] = [
    ['gun', 'rifle'],
    ['gun', 'shotgun'],
    ['gun', 'smg'],
    ['gun', 'marksman'],
    ['gun', 'rifle'],
    ['gun', 'shotgun'],
    ['knife', undefined],
    ['spear', undefined],
    ['knife', undefined],
    ['spear', undefined],
    ['gun', 'bazooka'],
    ['gun', 'rpg'],
  ];
  const out: LootSpawn[] = ring.map(([kind, weapon], i) => {
    const a = (i / ring.length) * Math.PI * 2;
    const r = i % 2 ? 4.2 : 6.4;
    return { kind, weapon, pos: v(c.x + Math.cos(a) * r, c.y, c.z + Math.sin(a) * r), respawn: 0 };
  });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    out.push({ kind: i % 2 ? 'ammo' : 'grenade', pos: v(c.x + Math.cos(a) * 2.2, c.y, c.z + Math.sin(a) * 2.2), respawn: 0 });
  }
  out.push({ kind: 'medkit', pos: v(c.x, c.y, c.z), respawn: 60 });
  out.push({ kind: 'armor', pos: v(c.x + 3, c.y, c.z + 3), respawn: 50 });
  out.push({ kind: 'armor', pos: v(c.x - 3, c.y, c.z - 3), respawn: 50 });
  return out;
}

// ================================================================ DUST CANYON
const canyonRiver = (x: number) => 40 * Math.sin(x / 70) + 18 * Math.sin(x / 23);
export function canyonField(): FieldDef {
  return make({
    id: 'canyon',
    name: 'Dust Canyon',
    subtitle: 'Red mesas, a dry riverbed and an oasis',
    blurb: 'Desert mesas you can climb, a winding dry riverbed, an oasis, cacti and a ghost mine camp.',
    size: 'Huge · 700 m',
    half: 220,
    seed: 811,
    height: (x, z) => {
      let h = 3 + fbm(x / 70, z / 70, 3, 3) * 2.5;
      // mesas: flat-topped plateaus with steep sides
      const m = fbm(x / 120 + 7, z / 120 - 3, 4, 3);
      h += smoothstep(0.18, 0.26, m) * (14 + fbm(x / 40, z / 40, 9, 2) * 3);
      // the dry riverbed winding east-west, with an oasis pond
      const dr = Math.abs(z - canyonRiver(x));
      h = THREE.MathUtils.lerp(0.6, h, smoothstep(6, 20, dr));
      const oasis = Math.hypot(x - 110, z - canyonRiver(110));
      h = THREE.MathUtils.lerp(-1.6, h, smoothstep(10, 24, oasis));
      return h;
    },
    color: (x, z, h, slope, c) => {
      const n = fbm(x / 8, z / 8, 2, 2) * 0.5 + 0.5;
      c.setRGB(0.78 + n * 0.08, 0.64 + n * 0.06, 0.44); // sand
      if (h > 9) c.lerp(new THREE.Color(0.72, 0.42, 0.26), smoothstep(9, 13, h)); // mesa tops
      if (slope > 0.25) c.lerp(new THREE.Color(0.62, 0.32, 0.2).multiplyScalar(0.85 + n * 0.25), smoothstep(0.25, 0.5, slope)); // red rock
      if (h < 1.2) c.lerp(new THREE.Color(0.6, 0.52, 0.4), 0.6); // riverbed
      if (h < 0.2) c.setRGB(0.36, 0.42, 0.26); // oasis mud
      if (Math.hypot(x, z) < 20) c.lerp(new THREE.Color(0.55, 0.5, 0.42), 1 - smoothstep(14, 20, Math.hypot(x, z)));
      c.convertSRGBToLinear();
    },
    sky: { zenith: 0x5a85b0, horizon: 0xd6c09e, sunDir: new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(35), THREE.MathUtils.degToRad(40)), glow: 0.8, fogDensity: 0.0026, hemiSky: 0xfff0d8, hemiGround: 0x8a6a48, hemi: 0.8, sun: 1.9, sunColor: 0xffe8c8, exposure: 0.8, bloom: 0.18 },
    water: { level: 0, color: 0x3a6a5e, opacity: 0.85 },
    trees: [
      { kind: 'cactus', clusters: 30, perCluster: 6, singles: 260, ok: (_x, _z, h) => h > 1 && h < 9 },
      { kind: 'dead', clusters: 6, perCluster: 5, singles: 60, ok: (_x, _z, h) => h > 1 },
      { kind: 'leaf', clusters: 1, perCluster: 0, singles: 400, ok: (x, z, h) => h > 0.4 && Math.hypot(x - 110, z - canyonRiver(110)) < 32 },
    ],
    rocks: { count: 300, color: 0x8a5a3e, size: 1.3 },
    centre: new THREE.Vector2(0, 0),
    sites: [
      { kind: 'shack', x: -70, z: -40, sx: 6, sz: 5, color: '#a08060' },
      { kind: 'shack', x: 60, z: -70, sx: 5, sz: 4, color: '#a08060' },
      { kind: 'shack', x: -120, z: 60, sx: 6, sz: 5, color: '#a08060' },
      { kind: 'shack', x: 130, z: 40, sx: 5, sz: 4, color: '#a08060' },
      { kind: 'shack', x: 20, z: 120, sx: 6, sz: 5, color: '#a08060' },
      { kind: 'shack', x: -30, z: -140, sx: 5, sz: 4, color: '#a08060' },
      { kind: 'tower', x: 90, z: -130 },
      { kind: 'tower', x: -140, z: -100 },
      { kind: 'tower', x: -60, z: 150 },
      { kind: 'tower', x: 150, z: 130 },
      { kind: 'watertower', x: 14, z: 14 },
    ],
    centrepiece: (w, g) => {
      // the mine camp: a wrecked ore truck, a mine-cart track and crates
      wreck(w, -8, 6, 0.6, 0x8a6a2a, g);
      wreck(w, 10, -9, -1.1, 0x6a2a22, g);
      for (let i = -3; i <= 3; i++) w.box([i * 2.4 - 0.08, g(i * 2.4, -16), -16.6], [i * 2.4 + 0.08, g(i * 2.4, -16) + 0.12, -15.4], w.mats.wood, false);
      w.box([-8, g(0, -16) + 0.1, -16.1], [8, g(0, -16) + 0.18, -15.9], w.mats.darkMetal, false);
      w.crate(-14, 12, 2, g(-14, 12));
      w.crate(16, 8, 1, g(16, 8));
    },
    props: (w, g) => {
      wreck(w, k(-90), k(canyonRiver(-90) + 3), 1.2, 0x5a6e7a, g);
      wreck(w, k(70), k(canyonRiver(70) - 4), 2.6, 0xa08a5a, g);
      w.barrel(k(-66), k(-44), 0x8a1c14);
      w.barrel(k(56), k(-66), 0x8a1c14);
      w.barrel(6, 18, 0x8a1c14);
    },
    particles: 'dust',
    animals: [
      ['lion', 7],
      ['bear', 2],
      ['gator', 3],
    ],
    dry: (_x, _z, h) => h > 1,
    extraLoot: [
      ['gun', 'marksman', 110, canyonRiver(110) + 26, 0],
      ['spear', undefined, 104, canyonRiver(110) - 14, 0],
      ['gun', 'rpg', -150, 20, 0],
      ['medkit', undefined, 0, 60, 45],
      ['ammo', undefined, -40, 30, 60],
    ],
  });
}

// ================================================================ FROSTPEAK
const LAKE_F = new THREE.Vector2(-70, 40);
export function frostField(): FieldDef {
  return make({
    id: 'frost',
    name: 'Frostpeak',
    subtitle: 'A snowed-in valley with a frozen lake and a radar station',
    blurb: 'Snowfall, pine forests, a frozen lake you can run across, log cabins and a radar station in the middle.',
    size: 'Huge · 740 m',
    half: 230,
    seed: 913,
    height: (x, z) => {
      let h = 4 + fbm(x / 80, z / 80, 5, 4) * 6;
      // a ring of peaks around the valley
      const d = Math.hypot(x, z);
      h += smoothstep(140, 210, d) * (30 + fbm(x / 50, z / 50, 6, 3) * 14);
      // a couple of inner ridges
      h += Math.max(0, fbm(x / 60 - 4, z / 60 + 9, 7, 3) - 0.2) * 40;
      // the frozen lake: flat ice
      const dl = Math.hypot(x - LAKE_F.x, z - LAKE_F.y);
      h = THREE.MathUtils.lerp(1.0, h, smoothstep(30, 44, dl));
      return h;
    },
    color: (x, z, _h, slope, c) => {
      const n = fbm(x / 9, z / 9, 3, 2) * 0.5 + 0.5;
      c.setRGB(0.9 + n * 0.06, 0.92 + n * 0.05, 0.96); // snow
      if (slope > 0.3) c.lerp(new THREE.Color(0.42, 0.44, 0.48).multiplyScalar(0.85 + n * 0.3), smoothstep(0.3, 0.55, slope)); // bare rock
      const dl = Math.hypot(x - LAKE_F.x, z - LAKE_F.y);
      if (dl < 34) c.lerp(new THREE.Color(0.62, 0.78, 0.88), 1 - smoothstep(28, 34, dl)); // ice
      if (Math.hypot(x, z) < 20) c.lerp(new THREE.Color(0.7, 0.72, 0.74), 1 - smoothstep(14, 20, Math.hypot(x, z)));
      c.convertSRGBToLinear();
    },
    sky: { zenith: 0x7f93a8, horizon: 0xcfd8e0, sunDir: new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(50), THREE.MathUtils.degToRad(-120)), glow: 0.3, fogDensity: 0.0042, hemiSky: 0xe0ecff, hemiGround: 0x8090a0, hemi: 0.9, sun: 1.2, sunColor: 0xeef2ff, exposure: 0.78, bloom: 0.15 },
    trees: [
      { kind: 'snowpine', clusters: 55, perCluster: 18, singles: 500, ok: (x, z) => Math.hypot(x - LAKE_F.x, z - LAKE_F.y) > 38 },
      { kind: 'dead', clusters: 4, perCluster: 4, singles: 30 },
    ],
    rocks: { count: 260, color: 0x6a7078, size: 1.2 },
    centre: new THREE.Vector2(0, 0),
    sites: [
      { kind: 'shack', x: 60, z: -50, sx: 6, sz: 5, color: '#6a4a32' },
      { kind: 'shack', x: -50, z: -80, sx: 6, sz: 5, color: '#6a4a32' },
      { kind: 'shack', x: 100, z: 60, sx: 5, sz: 4, color: '#6a4a32' },
      { kind: 'shack', x: -120, z: -20, sx: 5, sz: 4, color: '#6a4a32' },
      { kind: 'shack', x: 20, z: 110, sx: 6, sz: 5, color: '#6a4a32' },
      { kind: 'house', x: 120, z: -90, sx: 8, sz: 6, color: '#5a3e2a' },
      { kind: 'tower', x: -30, z: 60 },
      { kind: 'tower', x: 80, z: 10 },
      { kind: 'tower', x: -100, z: 100 },
      { kind: 'tower', x: 40, z: -120 },
    ],
    centrepiece: (w, g) => {
      // the radar station: a concrete block with a big dish on a mast
      const y = g(0, 0);
      shack(w, -6, -6, 8, 6, g, '#8a9096', w.mats.darkMetal);
      w.box([6 - 0.4, y, 4 - 0.4], [6 + 0.4, y + 9, 4 + 0.4], w.mats.metal);
      const dish = new THREE.Mesh(new THREE.SphereGeometry(4, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.3), new THREE.MeshStandardMaterial({ color: 0xdfe4e8, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }));
      dish.position.set(6, y + 13, 4);
      dish.rotation.x = -Math.PI * 0.6;
      w.scene.add(dish);
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2a1a, emissiveIntensity: 3 }));
      light.position.set(6, y + 9.4, 4);
      w.scene.add(light);
      w.animated.push((t) => ((light.material as THREE.MeshStandardMaterial).emissiveIntensity = Math.sin(t * 3) > 0 ? 3 : 0.2));
      w.animated.push((t) => (dish.rotation.z = t * 0.3));
      w.crate(10, -8, 2, g(10, -8));
      w.crate(-12, 10, 1, g(-12, 10));
    },
    props: (w) => {
      w.barrel(k(64), k(-46), 0x8a1c14);
      w.barrel(k(-46), k(-84), 0x1f5fa8);
    },
    particles: 'snow',
    animals: [['bear', 9]],
    dry: () => true,
    extraLoot: [
      ['gun', 'marksman', LAKE_F.x, LAKE_F.y, 0],
      ['spear', undefined, LAKE_F.x + 6, LAKE_F.y - 4, 0],
      ['gun', 'rpg', 150, 120, 0],
      ['medkit', undefined, -60, 20, 45],
      ['ammo', undefined, 30, 50, 60],
    ],
  });
}

// ================================================================ GHOST TOWN
const townRiver = (z: number) => 120 + 14 * Math.sin(z / 40);
export function townField(): FieldDef {
  const sites: Site[] = [];
  // two streets of houses around the square
  const colors = ['#9a8a74', '#7a8a8e', '#a07a5a', '#8e8a70', '#6e7a68', '#9a7064'];
  let ci = 0;
  for (const z of [-26, 26])
    for (const x of [-48, -32, -16, 16, 32, 48]) sites.push({ kind: 'house', x, z: z + (x % 3) * 0.5, sx: 8, sz: 7, color: colors[ci++ % colors.length] });
  for (const x of [-26, 26]) for (const z of [-60, 60]) sites.push({ kind: 'house', x, z, sx: 7, sz: 8, color: colors[ci++ % colors.length] });
  sites.push({ kind: 'church', x: 0, z: -58 });
  sites.push({ kind: 'watertower', x: 70, z: 0 });
  sites.push({ kind: 'barn', x: -110, z: 70, sx: 12, sz: 9 });
  sites.push({ kind: 'barn', x: -100, z: -90, sx: 10, sz: 8 });
  sites.push({ kind: 'shack', x: 80, z: -110, sx: 5, sz: 4 });
  sites.push({ kind: 'tower', x: -140, z: 0 });
  sites.push({ kind: 'tower', x: 60, z: 120 });
  sites.push({ kind: 'tower', x: 20, z: -140 });
  return make({
    id: 'town',
    name: 'Ghost Town',
    subtitle: 'An abandoned town on the river',
    blurb: 'Streets of empty houses, a church with a bell tower, a water tower, farms and a river with a bridge. Close-quarters fights.',
    size: 'Large · 580 m',
    half: 180,
    seed: 517,
    height: (x, z) => {
      let h = 2 + fbm(x / 90, z / 90, 8, 3) * 3;
      h += smoothstep(90, 170, Math.hypot(x + 20, z)) * fbm(x / 40, z / 40, 3, 2) * 10;
      const dr = Math.abs(x - townRiver(z));
      h = THREE.MathUtils.lerp(-1.6, h, smoothstep(7, 15, dr));
      return h;
    },
    color: (x, z, h, slope, c) => {
      const n = fbm(x / 9, z / 9, 4, 2) * 0.5 + 0.5;
      c.setRGB(0.42 + n * 0.12, 0.42 + n * 0.08, 0.22); // dry grass
      // streets: a cross through the square
      if ((Math.abs(z) < 5 && Math.abs(x) < 70) || (Math.abs(x) < 5 && Math.abs(z) < 75)) c.setRGB(0.36, 0.34, 0.32);
      if (Math.hypot(x, z) < 16) c.setRGB(0.48, 0.46, 0.42); // the square
      if (slope > 0.25) c.lerp(new THREE.Color(0.4, 0.36, 0.3), smoothstep(0.25, 0.45, slope));
      if (h < 0.6) c.setRGB(0.5, 0.46, 0.36);
      c.convertSRGBToLinear();
    },
    sky: { zenith: 0x56739a, horizon: 0xd8b896, sunDir: new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(62), THREE.MathUtils.degToRad(150)), glow: 0.6, fogDensity: 0.0032, hemiSky: 0xffe2c4, hemiGround: 0x6a5a40, hemi: 0.75, sun: 1.7, sunColor: 0xffd6a8, exposure: 0.82, bloom: 0.2 },
    water: { level: 0, color: 0x3a5a66, opacity: 0.85 },
    trees: [
      { kind: 'leaf', clusters: 18, perCluster: 12, singles: 120, ok: (x, z, h) => h > 0.8 && Math.hypot(x, z) > 80 },
      { kind: 'pine', clusters: 10, perCluster: 14, singles: 40, ok: (x, z, h) => h > 0.8 && Math.hypot(x, z) > 90 },
      { kind: 'dead', clusters: 3, perCluster: 3, singles: 30, ok: (_x, _z, h) => h > 0.8 },
    ],
    rocks: { count: 120, color: 0x77726a, size: 1 },
    centre: new THREE.Vector2(0, 0),
    sites,
    centrepiece: (w, g) => {
      // the square: a dry fountain and a couple of wrecked cars
      const y = g(0, 0);
      w.box([-2.5, y, -2.5], [2.5, y + 0.8, 2.5], w.mats.dock ?? w.mats.wall);
      w.box([-0.4, y + 0.8, -0.4], [0.4, y + 2.4, 0.4], w.mats.dock ?? w.mats.wall);
      wreck(w, 9, 3, 0.2, 0x3a5a7a, g);
      wreck(w, -10, -4, 2.0, 0x7a2a22, g);
    },
    props: (w, g) => {
      // a bridge over the river on the main road
      const zc = 0;
      const xr = k(townRiver(zc));
      const y = 0.9;
      const L = 18 * K;
      w.box([xr - L, y - 0.25, zc - 2.4], [xr + L, y, zc + 2.4], w.mats.wood);
      for (const s of [-1, 1]) w.box([xr - L, y, zc + s * 2.4 - 0.08], [xr + L, y + 1, zc + s * 2.4 + 0.08], w.mats.wood);
      for (let i = -3; i <= 3; i++) w.box([xr + i * 7 - 0.3, -2, zc - 2.2], [xr + i * 7 + 0.3, y - 0.25, zc + 2.2], w.mats.wood);
      // abandoned cars along the streets
      wreck(w, k(-40), 5, 1.6, 0x8a8a7a, g);
      wreck(w, k(34), -6, 1.4, 0x2a3a2a, g);
      wreck(w, 4, k(40), 0.1, 0x6a5a3a, g);
      wreck(w, -3, k(-36), 3.1, 0x5a2a3a, g);
      // fences round the barns
      for (let i = 0; i < 14; i++) {
        const fx = k(-130) + i * 3;
        const fz = k(52);
        w.box([fx, g(fx, fz), fz - 0.1], [fx + 2.8, g(fx, fz) + 1.1, fz + 0.1], w.mats.wood, false);
      }
      w.barrel(k(72), 4, 0x8a1c14);
      w.barrel(k(-106), k(76), 0x8a1c14);
      w.barrel(2, k(-50), 0x1f5fa8);
    },
    animals: [
      ['lion', 3],
      ['bear', 4],
      ['gator', 4],
    ],
    dry: (x, z, h) => h > 1 && Math.abs(x - townRiver(z)) > 16,
    extraLoot: [
      ['gun', 'marksman', 0, -64, 0],
      ['gun', 'rpg', -110, 70, 0],
      ['spear', undefined, townRiver(40) - 18, 40, 0],
      ['medkit', undefined, 0, 30, 45],
      ['ammo', undefined, -30, 0, 60],
      ['ammo', undefined, 30, 0, 60],
    ],
  });
}
