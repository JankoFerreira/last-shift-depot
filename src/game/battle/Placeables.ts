import * as THREE from 'three';
import type { World } from '../World';
import type { Collider } from '../physics';
import * as T from '../textures';
import { SHOP_BY_ID, ShopId } from './shop';

/** What travels over the network for one placed thing. */
export interface PlacedNet {
  id: string;
  o: string; // owner
  i: ShopId;
  x: number;
  z: number;
  r: number; // quarter turns
}

export interface Placed {
  id: string;
  owner: string;
  item: ShopId;
  x: number;
  z: number;
  y: number;
  rot: number;
  alive: boolean;
  group: THREE.Group | null;
  colliders: Collider[];
  /** extra meshes (a trench floor) */
  extra?: THREE.Object3D;
}

const WIRE_LEN = 5;

/** Footprint half-sizes after rotation (rotations are quarter turns, so boxes stay axis aligned). */
export function footprint(item: ShopId, rot: number): [number, number] {
  const [hx, hz] = SHOP_BY_ID[item].half;
  return rot % 2 ? [hz, hx] : [hx, hz];
}

/** Traps, walls, hideouts, towers and stashes placed during the build phase. */
export class Placeables {
  list: Placed[] = [];
  private ghost: THREE.Group | null = null;
  private ghostKey = '';
  private ghostMat = new THREE.MeshBasicMaterial({ color: 0x2bff78, transparent: true, opacity: 0.35, depthWrite: false });
  private mats: Record<string, THREE.Material>;

  constructor(
    private scene: THREE.Scene,
    private world: World,
    private me: string,
  ) {
    this.mats = {
      metal: new THREE.MeshStandardMaterial({ color: 0x4a4f55, metalness: 0.8, roughness: 0.4 }),
      olive: new THREE.MeshStandardMaterial({ color: 0x4d5530, roughness: 0.7 }),
      wire: new THREE.MeshBasicMaterial({ color: 0xc8ccd0 }),
      dirt: new THREE.MeshStandardMaterial({ color: 0x5a4a36, roughness: 1 }),
      sandbag: new THREE.MeshStandardMaterial({ color: 0x8a7a55, roughness: 1 }),
      trenchFloor: new THREE.MeshStandardMaterial({ color: 0x3a2e22, roughness: 1 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 1, roughness: 0.3 }),
      wood: new THREE.MeshStandardMaterial({ map: T.plankTexture('#7a6248', 13), roughness: 0.9 }),
      roof: new THREE.MeshStandardMaterial({ color: 0x5d4636, roughness: 0.9 }),
      crate: new THREE.MeshStandardMaterial({ color: 0x6a5634, roughness: 0.8 }),
      glow: new THREE.MeshBasicMaterial({ color: 0xffb21a }),
    };
  }

  ground(x: number, z: number) {
    return this.world.heightAt(x, z);
  }

  /** Can this be placed here? Returns a reason when it can't. */
  check(item: ShopId, x: number, z: number, rot: number, centre: THREE.Vector3, from: THREE.Vector3, mine: number): string {
    const def = SHOP_BY_ID[item];
    const [hx, hz] = footprint(item, rot);
    if (Math.hypot(x - from.x, z - from.z) > 14) return 'Too far away';
    if (Math.hypot(x - centre.x, z - centre.z) < (def.kind === 'trap' ? 13 : 17)) return 'Too close to the loot at the centre';
    const half = this.world.half - 4;
    if (Math.abs(x) + hx > half || Math.abs(z) + hz > half) return 'Too close to the edge';
    // all four corners on dry, fairly level ground
    const ys = [this.ground(x - hx, z - hz), this.ground(x + hx, z - hz), this.ground(x - hx, z + hz), this.ground(x + hx, z + hz), this.ground(x, z)];
    if (Math.min(...ys) < 0.3 && this.world.def.terrain) return 'Not in the water';
    if (Math.max(...ys) - Math.min(...ys) > (def.kind === 'build' ? 1.5 : 1.2)) return 'Ground is too steep here';
    // not on top of other things you placed, or inside buildings and rocks
    for (const p of this.list) {
      if (!p.alive) continue;
      const [px, pz] = footprint(p.item, p.rot);
      if (Math.abs(p.x - x) < px + hx + 0.2 && Math.abs(p.z - z) < pz + hz + 0.2) return 'Overlaps something you placed';
    }
    const y = Math.max(...ys);
    for (const c of this.world.colliders) {
      if (c.max.y < y + 0.2 || c.min.y > y + 2) continue;
      if (c.max.x - c.min.x > 60 || c.max.z - c.min.z > 60) continue; // map edge walls
      if (x + hx > c.min.x && x - hx < c.max.x && z + hz > c.min.z && z - hz < c.max.z) return 'Blocked';
    }
    if (mine <= 0) return 'Not enough coins';
    return '';
  }

  /** The see-through preview while choosing where to put something. */
  showGhost(item: ShopId | null, x: number, z: number, rot: number, ok: boolean) {
    if (!item) {
      if (this.ghost) this.ghost.visible = false;
      return;
    }
    const key = `${item}:${rot}`;
    if (key !== this.ghostKey) {
      if (this.ghost) this.scene.remove(this.ghost);
      const [hx, hz] = footprint(item, rot);
      const h = item === 'tower' ? 5.3 : item === 'shelter' || item === 'wall' ? 2.4 : item === 'trench' ? 1.4 : item === 'barbed' ? 0.8 : 0.25;
      const g = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, h, hz * 2), this.ghostMat);
      box.position.y = h / 2;
      g.add(box);
      this.scene.add(g);
      this.ghost = g;
      this.ghostKey = key;
    }
    const g = this.ghost!;
    g.visible = true;
    g.position.set(x, this.ground(x, z), z);
    this.ghostMat.color.set(ok ? 0x2bff78 : 0xff4050);
  }

  /** Build a placement in the world. Traps and stashes of other players stay hidden. */
  add(n: PlacedNet) {
    if (this.list.some((p) => p.id === n.id)) return null;
    const [hx, hz] = footprint(n.i, n.r);
    const ys = [this.ground(n.x - hx, n.z - hz), this.ground(n.x + hx, n.z - hz), this.ground(n.x - hx, n.z + hz), this.ground(n.x + hx, n.z + hz), this.ground(n.x, n.z)];
    const p: Placed = { id: n.id, owner: n.o, item: n.i, x: n.x, z: n.z, y: Math.max(...ys), rot: n.r, alive: true, group: null, colliders: [] };
    const def = SHOP_BY_ID[n.i];
    if (def.kind === 'build') this.buildStructure(p, Math.min(...ys));
    else if (def.kind === 'trap') p.group = this.buildTrap(p);
    else if (def.kind === 'hazard') p.group = this.buildBarbed(p);
    else if (n.o === this.me) p.group = this.buildStash(p);
    if (p.group) this.scene.add(p.group);
    this.list.push(p);
    return p;
  }

  private buildTrap(p: Placed) {
    const g = new THREE.Group();
    g.position.set(p.x, this.ground(p.x, p.z), p.z);
    g.rotation.y = (p.rot * Math.PI) / 2;
    const m = this.mats;
    if (p.item === 'mine') {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.08, 16), m.olive);
      disc.position.y = 0.02;
      g.add(disc);
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 8), m.metal);
      pin.position.y = 0.08;
      g.add(pin);
    } else if (p.item === 'wire') {
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 0.06), m.wood);
        post.position.set((s * WIRE_LEN) / 2, 0.2, 0);
        g.add(post);
      }
      const line = new THREE.Mesh(new THREE.BoxGeometry(WIRE_LEN, 0.012, 0.012), m.wire);
      line.position.y = 0.28;
      g.add(line);
      const nade = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), m.olive);
      nade.position.set(WIRE_LEN / 2 + 0.1, 0.12, 0);
      g.add(nade);
    } else if (p.item === 'bear') {
      const base = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.025, 6, 20), m.steel);
      base.rotation.x = Math.PI / 2;
      base.position.y = 0.04;
      g.add(base);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.09, 4), m.steel);
        tooth.position.set(Math.cos(a) * 0.3, 0.08, Math.sin(a) * 0.3);
        g.add(tooth);
      }
    } else if (p.item === 'spikes') {
      const cover = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.05, 1.8), m.dirt);
      cover.position.y = 0.03;
      g.add(cover);
      for (let i = 0; i < 9; i++) {
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.22, 5), m.wood);
        sp.position.set(((i % 3) - 1) * 0.55, 0.1, (Math.floor(i / 3) - 1) * 0.55);
        g.add(sp);
      }
    }
    g.traverse((o) => (o.castShadow = true));
    g.visible = p.owner === this.me;
    return g;
  }

  /** A coil of razor wire on stakes, seen by everyone. */
  private buildBarbed(p: Placed) {
    const g = new THREE.Group();
    g.position.set(p.x, this.ground(p.x, p.z), p.z);
    g.rotation.y = (p.rot * Math.PI) / 2;
    const steel = this.mats.steel;
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.012, 4, 10), steel);
    for (let i = 0; i < 17; i++) {
      const c = coil.clone();
      c.position.set(-2.4 + i * 0.3, 0.36, 0);
      c.rotation.y = Math.PI / 2 + (i % 2 ? 0.25 : -0.25);
      g.add(c);
    }
    for (const x of [-2.4, 0, 2.4]) {
      const stake = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.9, 0.05), this.mats.wood);
      stake.position.set(x, 0.42, 0);
      g.add(stake);
    }
    for (const y of [0.15, 0.5, 0.72]) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(5, 0.008, 0.008), steel);
      line.position.y = y;
      g.add(line);
    }
    g.traverse((o) => (o.castShadow = true));
    return g;
  }

  /** Is this position inside a barbed wire coil? (Returns the wire.) */
  inBarbed(pos: THREE.Vector3): Placed | null {
    for (const p of this.list) {
      if (!p.alive || p.item !== 'barbed') continue;
      const dy = pos.y - p.y;
      if (dy > 0.9 || dy < -1.2) continue;
      const [hx, hz] = footprint(p.item, p.rot);
      if (Math.abs(pos.x - p.x) < hx && Math.abs(pos.z - p.z) < hz) return p;
    }
    return null;
  }

  private buildStash(p: Placed) {
    const g = new THREE.Group();
    g.position.set(p.x, p.y, p.z);
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 0.7, 0.8), this.mats.crate);
    box.position.y = 0.35;
    box.castShadow = true;
    g.add(box);
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.08, 0.82), this.mats.glow);
    band.position.y = 0.6;
    g.add(band);
    return g;
  }

  /** Walls, hideouts and towers: real geometry and colliders for everyone. */
  private buildStructure(p: Placed, low: number) {
    const w = this.world;
    const m = this.mats;
    const [hx, hz] = footprint(p.item, p.rot);
    const x0 = p.x - hx;
    const x1 = p.x + hx;
    const z0 = p.z - hz;
    const z1 = p.z + hz;
    const base = p.y;
    const before = w.colliders.length;
    const add = (min: [number, number, number], max: [number, number, number], mat: THREE.Material) => w.box(min, max, mat);
    if (base - low > 0.05) add([x0, low - 0.4, z0], [x1, base, z1], m.dirt);
    if (p.item === 'wall') {
      add([x0, base, z0], [x1, base + 2.2, z1], m.wood);
    } else if (p.item === 'trench') {
      // earth walls along both long sides with a row of sandbags on top; open at the ends to walk in.
      // Crouched inside you're below the sandbags; stand up to shoot over them.
      const along = p.rot % 2 === 0; // long side along x
      const H = 1.05;
      const bag = 0.25;
      if (along) {
        for (const [a, b] of [[z0, z0 + 0.8], [z1 - 0.8, z1]]) {
          add([x0, low - 0.3, a], [x1, base + H, b], m.dirt);
          add([x0 + 0.05, base + H, a + 0.15], [x1 - 0.05, base + H + bag, b - 0.15], m.sandbag);
        }
      } else {
        for (const [a, b] of [[x0, x0 + 0.8], [x1 - 0.8, x1]]) {
          add([a, low - 0.3, z0], [b, base + H, z1], m.dirt);
          add([a + 0.15, base + H, z0 + 0.05], [b - 0.15, base + H + bag, z1 - 0.05], m.sandbag);
        }
      }
      // a dug-out dark floor between the walls
      const floor = new THREE.Mesh(new THREE.BoxGeometry(along ? hx * 2 : hx * 2 - 1.6, 0.04, along ? hz * 2 - 1.6 : hz * 2), m.trenchFloor);
      floor.position.set(p.x, base + 0.02, p.z);
      floor.receiveShadow = true;
      this.scene.add(floor);
      p.extra = floor;
    } else if (p.item === 'shelter') {
      const t = 0.15;
      const H = 2.3;
      // the door is on the side the rotation points to; a window slit on the opposite side
      const door = p.rot % 4;
      const side = (s: number, mn: [number, number, number], mx: [number, number, number], alongX: boolean) => {
        if (s === door) {
          // two pieces with a 1 m gap in the middle
          const mid = alongX ? (mn[0] + mx[0]) / 2 : (mn[2] + mx[2]) / 2;
          if (alongX) {
            add(mn, [mid - 0.5, mx[1], mx[2]], m.wood);
            add([mid + 0.5, mn[1], mn[2]], mx, m.wood);
            add([mid - 0.5, base + 2.0, mn[2]], [mid + 0.5, mx[1], mx[2]], m.wood);
          } else {
            add(mn, [mx[0], mx[1], mid - 0.5], m.wood);
            add([mn[0], mn[1], mid + 0.5], mx, m.wood);
            add([mn[0], base + 2.0, mid - 0.5], [mx[0], mx[1], mid + 0.5], m.wood);
          }
        } else if (s === (door + 2) % 4) {
          // window slit at eye height
          add(mn, [mx[0], base + 1.3, mx[2]], m.wood);
          add([mn[0], base + 1.6, mn[2]], mx, m.wood);
        } else add(mn, mx, m.wood);
      };
      // steps up to the door when the floor sits above the ground outside
      {
        const out: [number, number] = door === 0 ? [p.x, z1 + 0.6] : door === 1 ? [x1 + 0.6, p.z] : door === 2 ? [p.x, z0 - 0.6] : [x0 - 0.6, p.z];
        const rise = base - this.ground(out[0], out[1]);
        const n = Math.ceil(rise / 0.3);
        for (let k = 0; k < n && rise > 0.25; k++) {
          const top = base - k * 0.3;
          const off = 0.15 + k * 0.4;
          const lo = this.ground(out[0], out[1]) - 0.3;
          if (door === 0) add([p.x - 0.6, lo, z1 + off - 0.2], [p.x + 0.6, top, z1 + off + 0.2], m.wood);
          else if (door === 1) add([x1 + off - 0.2, lo, p.z - 0.6], [x1 + off + 0.2, top, p.z + 0.6], m.wood);
          else if (door === 2) add([p.x - 0.6, lo, z0 - off - 0.2], [p.x + 0.6, top, z0 - off + 0.2], m.wood);
          else add([x0 - off - 0.2, lo, p.z - 0.6], [x0 - off + 0.2, top, p.z + 0.6], m.wood);
        }
      }
      side(0, [x0, base, z1 - t], [x1, base + H, z1], true); // +z
      side(1, [x1 - t, base, z0], [x1, base + H, z1], false); // +x
      side(2, [x0, base, z0], [x1, base + H, z0 + t], true); // -z
      side(3, [x0, base, z0], [x0 + t, base + H, z1], false); // -x
      add([x0 - 0.2, base + H, z0 - 0.2], [x1 + 0.2, base + H + 0.15, z1 + 0.2], m.roof);
    } else if (p.item === 'tower') {
      // platform over one end, stairs along the other
      const along = p.rot % 2 === 0; // stairs run along z when not rotated
      const top = base + 5;
      const px0 = along ? x0 : x0;
      const pz0 = along ? z0 : z0;
      const pw = 3.2;
      const platform: [[number, number, number], [number, number, number]] = along
        ? [
            [px0, top, pz0],
            [x1, top + 0.2, pz0 + pw],
          ]
        : [
            [px0, top, pz0],
            [px0 + pw, top + 0.2, z1],
          ];
      add(platform[0], platform[1], m.wood);
      const [pmn, pmx] = platform;
      for (const cx of [pmn[0] + 0.12, pmx[0] - 0.12])
        for (const cz of [pmn[2] + 0.12, pmx[2] - 0.12]) add([cx - 0.12, low - 0.3, cz - 0.12], [cx + 0.12, top, cz + 0.12], m.wood);
      // railing on three sides (open towards the stairs)
      if (along) {
        add([pmn[0], top + 0.2, pmn[2]], [pmx[0], top + 1.1, pmn[2] + 0.08], m.wood);
        add([pmn[0], top + 0.2, pmn[2]], [pmn[0] + 0.08, top + 1.1, pmx[2]], m.wood);
        add([pmx[0] - 0.08, top + 0.2, pmn[2]], [pmx[0], top + 1.1, pmx[2]], m.wood);
      } else {
        add([pmn[0], top + 0.2, pmn[2]], [pmn[0] + 0.08, top + 1.1, pmx[2]], m.wood);
        add([pmn[0], top + 0.2, pmn[2]], [pmx[0], top + 1.1, pmn[2] + 0.08], m.wood);
        add([pmn[0], top + 0.2, pmx[2] - 0.08], [pmx[0], top + 1.1, pmx[2]], m.wood);
      }
      add([pmn[0] - 0.25, top + 2.4, pmn[2] - 0.25], [pmx[0] + 0.25, top + 2.55, pmx[2] + 0.25], m.roof);
      for (const cx of [pmn[0] + 0.05, pmx[0] - 0.1]) for (const cz of [pmn[2] + 0.05, pmx[2] - 0.1]) w.box([cx, top + 0.2, cz], [cx + 0.06, top + 2.4, cz + 0.06], m.wood, false);
      // stairs: 16 steps up to the platform edge
      const steps = 16;
      for (let i = 0; i < steps; i++) {
        const y = base + ((i + 1) / steps) * 5;
        if (along) {
          const zz = z1 - 0.15 - i * 0.12;
          add([x0 + 0.9, y - 0.12, zz - 0.14], [x1 - 0.9, y + 0.0, zz + 0.14], m.wood);
        } else {
          const xx = x1 - 0.15 - i * 0.12;
          add([xx - 0.14, y - 0.12, z0 + 0.9], [xx + 0.14, y + 0.0, z1 - 0.9], m.wood);
        }
      }
    }
    p.colliders = w.colliders.slice(before);
  }

  /** Is the local player standing in a live trap? */
  triggered(pos: THREE.Vector3): Placed | null {
    for (const p of this.list) {
      if (!p.alive || SHOP_BY_ID[p.item].kind !== 'trap') continue;
      const dy = pos.y - p.y;
      if (dy > 0.7 || dy < -1.2) continue;
      const dx = pos.x - p.x;
      const dz = pos.z - p.z;
      if (p.item === 'mine' && dx * dx + dz * dz < 0.8 * 0.8) return p;
      if (p.item === 'bear' && dx * dx + dz * dz < 0.55 * 0.55) return p;
      if (p.item === 'spikes') {
        const [hx, hz] = footprint(p.item, p.rot);
        if (Math.abs(dx) < hx && Math.abs(dz) < hz) return p;
      }
      if (p.item === 'wire') {
        // jump over it to stay safe
        if (dy > 0.35) continue;
        const along = p.rot % 2 === 0;
        const t = along ? dx : dz;
        const off = along ? dz : dx;
        if (Math.abs(t) < WIRE_LEN / 2 && Math.abs(off) < 0.3) return p;
      }
    }
    return null;
  }

  /** Trigger point for blasts (the grenade sits at the end of a tripwire). */
  blastPoint(p: Placed) {
    if (p.item !== 'wire') return new THREE.Vector3(p.x, p.y + 0.3, p.z);
    const along = p.rot % 2 === 0;
    return new THREE.Vector3(p.x + (along ? WIRE_LEN / 2 : 0), p.y + 0.3, p.z + (along ? 0 : WIRE_LEN / 2));
  }

  remove(id: string) {
    const p = this.list.find((q) => q.id === id);
    if (!p || !p.alive) return null;
    p.alive = false;
    if (p.group) this.scene.remove(p.group);
    return p;
  }

  /** Other players' traps are hidden, but you can spot them up close if you look. */
  update(camPos: THREE.Vector3, revealAll: boolean) {
    for (const p of this.list) {
      if (!p.alive || !p.group || SHOP_BY_ID[p.item].kind !== 'trap') continue;
      if (p.owner === this.me || revealAll) {
        p.group.visible = true;
        continue;
      }
      const d = Math.hypot(camPos.x - p.x, camPos.z - p.z);
      p.group.visible = d < (p.item === 'wire' ? 4 : 2.6);
    }
  }

  mineCount(owner: string) {
    return this.list.filter((p) => p.owner === owner).length;
  }

  ofOwner(owner: string): PlacedNet[] {
    return this.list.filter((p) => p.owner === owner && p.alive).map((p) => ({ id: p.id, o: p.owner, i: p.item, x: p.x, z: p.z, r: p.rot }));
  }

  /** Throw away your own placement (only during the build phase, before anyone else knows about it). */
  undo(id: string) {
    const p = this.list.find((q) => q.id === id);
    if (!p) return;
    if (p.group) this.scene.remove(p.group);
    for (const c of p.colliders) {
      const i = this.world.colliders.indexOf(c);
      if (i >= 0) this.world.colliders.splice(i, 1);
    }
    this.list.splice(this.list.indexOf(p), 1);
  }

  dispose() {
    for (const p of this.list) {
      if (p.group) this.scene.remove(p.group);
      if (p.extra) this.scene.remove(p.extra);
    }
    if (this.ghost) this.scene.remove(this.ghost);
    this.list = [];
  }
}

