import * as THREE from 'three';
import type { World } from '../World';
import { attTier, type AttKind, type AttSet } from '../attachments';
import { MODEL_BUILDERS, WEAPONS, WeaponId, buildSpearProp } from '../weapons';
import { medkitTexture } from '../textures';
import type { LootKind, LootSpawn } from './fields';

export interface LootItem {
  id: number;
  kind: LootKind;
  weapon?: WeaponId;
  pos: THREE.Vector3;
  respawn: number;
  alive: boolean;
  t: number;
  dynamic: boolean;
  mesh: THREE.Group;
  /** Set for stash items: only this client knows about them. */
  private?: string;
  /** a dropped gun keeps its scope, grip, silencer and magazine */
  att?: AttSet;
}

export interface LootNet {
  id: number;
  k: LootKind;
  w?: WeaponId;
  p: [number, number, number];
  a?: AttSet;
}

const RING: Record<LootKind, number> = { gun: 0xffb21a, knife: 0xd8dade, spear: 0x5fd0ff, grenade: 0xff6a3a, ammo: 0xc9a227, medkit: 0x2bff78, armor: 0x5fa8ff };
const HAND_COLORS = new Set([0x3a3f46, 0x2b3442]);

export function lootLabel(it: { kind: LootKind; weapon?: WeaponId; att?: AttSet }) {
  if (it.kind === 'gun' && it.weapon) {
    const ups = (Object.entries(it.att ?? {}) as [AttKind, number][]).filter(([, t]) => t).map(([k, t]) => attTier(k, t)?.name);
    return `${WEAPONS[it.weapon].model} ${WEAPONS[it.weapon].name}${ups.length ? ` + ${ups.join(', ')}` : ''}`;
  }
  return { knife: 'Combat knife', spear: 'Fishing spear', grenade: 'Grenades', ammo: 'Ammo box', medkit: 'Medkit', armor: 'Armour plate', gun: 'Gun' }[it.kind];
}

/**
 * Pickups on a battle field. The host owns which items exist; everyone draws them.
 * Static items come from the field definition with fixed ids, so all clients agree.
 */
export class Loot {
  items: LootItem[] = [];
  private nextDyn = 10000;

  constructor(
    private scene: THREE.Scene,
    private world: World,
    spawns: LootSpawn[],
  ) {
    spawns.forEach((s, i) => this.add(i, s.kind, s.weapon, s.pos, s.respawn, false));
  }

  /** Rest an item on the highest surface under it (floors, platforms, terrain). */
  private settle(p: THREE.Vector3) {
    const top = p.y + 1.5;
    let y = this.world.heightAt(p.x, p.z);
    for (const c of this.world.colliders) {
      if (c.playerOnly) continue;
      if (p.x < c.min.x || p.x > c.max.x || p.z < c.min.z || p.z > c.max.z) continue;
      if (c.max.y <= top && c.max.y > y && c.max.y - c.min.y < 40) y = c.max.y;
    }
    return new THREE.Vector3(p.x, Math.max(y, 0.05), p.z);
  }

  private model(kind: LootKind, weapon?: WeaponId) {
    const g = new THREE.Group();
    const inner = new THREE.Group();
    g.add(inner);
    if ((kind === 'gun' || kind === 'knife') && (weapon || kind === 'knife')) {
      const m = MODEL_BUILDERS[kind === 'knife' ? 'knife' : weapon!]();
      m.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
        if (mat?.color && HAND_COLORS.has(mat.color.getHex())) mesh.visible = false;
        o.castShadow = true;
      });
      m.group.scale.setScalar(2.4);
      m.group.rotation.y = Math.PI / 2;
      inner.add(m.group);
    } else if (kind === 'spear') {
      const s = buildSpearProp();
      s.rotation.set(0, Math.PI / 2, 0.15);
      inner.add(s);
    } else if (kind === 'medkit') {
      const kit = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.38, 0.45), new THREE.MeshStandardMaterial({ map: medkitTexture(), roughness: 0.4, emissive: 0x0a3318, emissiveIntensity: 0.5 }));
      kit.castShadow = true;
      inner.add(kit);
    } else if (kind === 'ammo') {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.32, 0.36), new THREE.MeshStandardMaterial({ color: 0x4a5230, roughness: 0.6 }));
      box.castShadow = true;
      inner.add(box);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 0.38), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xc9a227, emissiveIntensity: 1.2 }));
      lid.position.y = 0.17;
      inner.add(lid);
    } else if (kind === 'armor') {
      // a ceramic plate leaning on a little stand
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.06), new THREE.MeshStandardMaterial({ color: 0x3d4a5c, roughness: 0.45, metalness: 0.4, emissive: 0x1a3a66, emissiveIntensity: 0.6 }));
      plate.rotation.x = -0.25;
      plate.castShadow = true;
      inner.add(plate);
      const rim = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.08), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x5fa8ff, emissiveIntensity: 1.4 }));
      rim.position.set(0, 0.24, -0.06);
      rim.rotation.x = -0.25;
      inner.add(rim);
    } else if (kind === 'grenade') {
      const gm = new THREE.MeshStandardMaterial({ color: 0x4a5a32, roughness: 0.5 });
      for (let i = 0; i < 3; i++) {
        const gr = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), gm);
        gr.position.set(-0.2 + i * 0.2, 0, 0);
        gr.castShadow = true;
        inner.add(gr);
      }
    }
    inner.position.y = 0.55;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.55, 28),
      new THREE.MeshBasicMaterial({ color: RING[kind], transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    g.add(ring);
    return g;
  }

  add(id: number, kind: LootKind, weapon: WeaponId | undefined, pos: THREE.Vector3, respawn: number, dynamic: boolean, settle = true, att?: AttSet) {
    const p = settle ? this.settle(pos) : pos.clone();
    const mesh = this.model(kind, weapon);
    mesh.position.copy(p);
    this.scene.add(mesh);
    const it: LootItem = { id, kind, weapon, pos: p, respawn, alive: true, t: 0, dynamic, mesh, att: att && Object.keys(att).length ? att : undefined };
    this.items.push(it);
    return it;
  }

  /** Host: create a dropped item (dead player's gun, a thrown spear). */
  drop(kind: LootKind, weapon: WeaponId | undefined, pos: THREE.Vector3, att?: AttSet): LootNet {
    const id = this.nextDyn++;
    const it = this.add(id, kind, weapon, pos, 0, true, true, att);
    return { id: it.id, k: kind, w: weapon, p: [+it.pos.x.toFixed(2), +it.pos.y.toFixed(2), +it.pos.z.toFixed(2)], a: it.att };
  }

  /** Remove an item completely. */
  remove(id: number) {
    const it = this.get(id);
    if (!it) return;
    this.scene.remove(it.mesh);
    this.items.splice(this.items.indexOf(it), 1);
  }

  get(id: number) {
    return this.items.find((i) => i.id === id);
  }

  take(id: number) {
    const it = this.get(id);
    if (!it || !it.alive) return null;
    it.alive = false;
    it.t = it.respawn;
    it.mesh.visible = false;
    if (it.dynamic || it.private) {
      this.scene.remove(it.mesh);
      this.items.splice(this.items.indexOf(it), 1);
    }
    return it;
  }

  /** The closest live item within reach of a player. */
  nearest(p: THREE.Vector3, reach = 1.9) {
    let best: LootItem | null = null;
    let bd = reach * reach;
    for (const it of this.items) {
      if (!it.alive) continue;
      const dy = Math.abs(p.y - it.pos.y);
      if (dy > 1.8) continue;
      const d = (p.x - it.pos.x) ** 2 + (p.z - it.pos.z) ** 2;
      if (d < bd) {
        bd = d;
        best = it;
      }
    }
    return best;
  }

  /** Host: tick respawn timers. Returns ids that came back. */
  tick(dt: number) {
    const back: number[] = [];
    for (const it of this.items) {
      if (it.alive || it.respawn <= 0) continue;
      it.t -= dt;
      if (it.t <= 0) {
        it.alive = true;
        it.mesh.visible = true;
        back.push(it.id);
      }
    }
    return back;
  }

  /** Host snapshot: which ids are alive, plus the dynamic items. */
  state() {
    return {
      a: this.items.filter((i) => i.alive && !i.dynamic && !i.private).map((i) => i.id),
      d: this.items.filter((i) => i.alive && i.dynamic).map((i) => ({ id: i.id, k: i.kind, w: i.weapon, p: [+i.pos.x.toFixed(2), +i.pos.y.toFixed(2), +i.pos.z.toFixed(2)], a: i.att }) as LootNet),
    };
  }

  applyState(s: { a: number[]; d: LootNet[] }) {
    const alive = new Set(s.a);
    for (const it of [...this.items]) {
      if (it.dynamic || it.private) continue;
      it.alive = alive.has(it.id);
      it.mesh.visible = it.alive;
    }
    const dyn = new Set(s.d.map((d) => d.id));
    for (const it of [...this.items]) if (it.dynamic && !dyn.has(it.id)) this.take(it.id);
    for (const d of s.d) if (!this.get(d.id)) this.add(d.id, d.k, d.w, new THREE.Vector3(...d.p), 0, true, false, d.a);
  }

  update(time: number) {
    for (const it of this.items) {
      if (!it.alive) continue;
      const inner = it.mesh.children[0];
      inner.rotation.y = time * 1.2 + it.id;
      inner.position.y = 0.55 + Math.sin(time * 2 + it.id) * 0.06;
    }
  }

  dispose() {
    for (const it of this.items) this.scene.remove(it.mesh);
    this.items = [];
  }
}
