// Hiding in battles: dig a foxhole and duck into it, or climb a tree and sit in the leaves.
// H next to a tree climbs it; H next to a foxhole gets in; hold H on open ground to dig one.
// H or Space gets you out. Foxholes stay for the map, so anyone can use them.
import * as THREE from 'three';
import type { Battle } from './Battle';
import type { Game } from '../Game';
import type { NetMsg } from '../Net';

/** seconds of holding H to dig a foxhole */
export const DIG_HOLE_TIME = 3;
/** seconds to climb a tree */
export const CLIMB_TIME = 1.2;
/** how far below the ground you stand in a foxhole (eyes end up just above the grass) */
export const HOLE_SINK = 1.3;
/** in reach of a tree trunk / a foxhole */
const TREE_REACH = 1.9;
const HOLE_REACH = 2.2;
/** where you sit in a tree: feet height for a tree of scale 1 */
const PERCH = { leaf: 3.9, pine: 3.2 };
/** foxholes per player per map */
const MAX_HOLES = 6;

type V3 = [number, number, number];
type Mode = '' | 'dig' | 'climb' | 'hole' | 'tree';
type Tree = Game['world']['trees'][number];

interface Hole {
  id: string;
  x: number;
  y: number;
  z: number;
  mesh: THREE.Group;
}

export class Hiding {
  mode: Mode = '';
  /** 0..1 while digging or climbing */
  progress = 0;
  holes: Hole[] = [];
  private tree: Tree | null = null;
  private hole: Hole | null = null;
  /** where you sit while hidden */
  private spot = new THREE.Vector3();
  private climbFrom = new THREE.Vector3();
  private dug = 0;
  private digSoundT = 0;
  private msg = '';
  private msgT = 0;

  constructor(private b: Battle) {}

  private get g(): Game {
    return this.b.g;
  }

  /** In a foxhole or up a tree. */
  get hidden() {
    return this.mode === 'hole' || this.mode === 'tree';
  }
  /** Player physics is off (hidden, digging or climbing). */
  get frozen() {
    return this.mode !== '';
  }
  /** What others are told about you. */
  get code(): 'h' | 't' | undefined {
    return this.mode === 'hole' ? 'h' : this.mode === 'tree' ? 't' : undefined;
  }

  // ---------------------------------------------------------------- what's in reach
  private nearTree(p: THREE.Vector3) {
    let best: Tree | null = null;
    let bd = TREE_REACH;
    for (const t of this.g.world.trees) {
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d < bd + 0.3 * t.s && Math.abs(p.y - t.y) < 2.5) {
        bd = d;
        best = t;
      }
    }
    return best;
  }
  private nearHole(p: THREE.Vector3) {
    return this.holes.find((h) => Math.hypot(h.x - p.x, h.z - p.z) < HOLE_REACH && Math.abs(p.y - h.y) < 1.5) ?? null;
  }
  /** Why you can't dig here ('' if you can). */
  private cantDig(p: THREE.Vector3) {
    const g = this.g;
    const w = g.world;
    const ground = w.heightAt(p.x, p.z);
    if (p.y > ground + 0.4) return 'Can’t dig here (get down on the ground)';
    if (this.b.field.water !== undefined && ground < this.b.field.water + 0.4) return 'Too wet to dig here';
    const t = w.def.terrain;
    if (t && t.normal(p.x, p.z).y < 0.82) return 'Too steep to dig here';
    if (this.b.field.lava && Math.hypot(p.x - this.b.field.lava.x, p.z - this.b.field.lava.z) < this.b.field.lava.r + 20) return 'Too hot to dig here';
    // not inside or right against buildings and rocks
    for (const c of w.near(p.x, p.z, 2)) {
      if (c.max.x - c.min.x > 40 || c.max.z - c.min.z > 40) continue;
      if (p.x > c.min.x - 1 && p.x < c.max.x + 1 && p.z > c.min.z - 1 && p.z < c.max.z + 1 && c.max.y > ground + 0.2 && c.min.y < ground + 2) return 'Too close to something to dig';
    }
    if (this.holes.filter((h) => h.id.startsWith(this.b.me + ':')).length >= MAX_HOLES) return 'You’ve dug enough holes on this map';
    return '';
  }

  prompt() {
    const p = this.g.player.pos;
    if (this.mode === 'dig') return `Digging a foxhole… ${Math.round(this.progress * 100)}%`;
    if (this.mode === 'climb') return 'Climbing…';
    if (this.mode === 'hole') return 'In a foxhole · H or SPACE  Climb out';
    if (this.mode === 'tree') return 'Up a tree · H or SPACE  Jump down';
    if (this.msgT > 0) return this.msg;
    if (this.g.battle?.vehicles.driving) return '';
    if (this.nearHole(p)) return 'H  Get in the foxhole';
    if (this.nearTree(p)) return 'H  Climb the tree';
    return '';
  }

  private note(m: string) {
    this.msg = m;
    this.msgT = 2;
  }

  // ---------------------------------------------------------------- input
  /** Called every frame in the fight. Returns true while it owns the player (no walking). */
  update(dt: number, canAct: boolean) {
    const g = this.g;
    const inp = g.input;
    this.msgT = Math.max(0, this.msgT - dt);
    if (g.dead || g.dying) {
      if (this.mode) this.leave(false);
      return false;
    }
    const pressed = canAct && inp.pressed.has('KeyH');
    switch (this.mode) {
      case '': {
        if (!pressed || g.battle?.vehicles.driving) return false;
        const p = g.player.pos;
        const h = this.nearHole(p);
        if (h) {
          this.enterHole(h);
          return true;
        }
        const t = this.nearTree(p);
        if (t) {
          this.tree = t;
          this.climbFrom.copy(p);
          this.mode = 'climb';
          this.progress = 0;
          g.audio.play('stab', { volume: 0.4, rate: 0.7 });
          return true;
        }
        const why = this.cantDig(p);
        if (why) {
          this.note(why);
          return false;
        }
        this.mode = 'dig';
        this.progress = 0;
        return true;
      }
      case 'dig': {
        // keep holding H and stand still
        const moving = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'].some((k) => inp.down(k));
        if (!inp.down('KeyH') || moving) {
          this.mode = '';
          this.progress = 0;
          return false;
        }
        this.progress = Math.min(1, this.progress + dt / DIG_HOLE_TIME);
        g.player.vel.set(0, 0, 0);
        if ((this.digSoundT -= dt) <= 0) {
          this.digSoundT = 0.5;
          g.audio.play('stab', { volume: 0.35, rate: 0.8 + Math.random() * 0.3 });
          g.effects.sparksAt(g.player.pos.clone().add(new THREE.Vector3(0, 0.1, 0)), 0x6a4a2a, 5);
        }
        if (this.progress >= 1) {
          const p = g.player.pos;
          const id = `${this.b.me}:${++this.dug}`;
          const y = g.world.heightAt(p.x, p.z);
          const hole = this.addHole(id, p.x, y, p.z);
          g.net?.all({ t: 'hole', id, p: [p.x, y, p.z], mi: this.b.mapIndex });
          this.enterHole(hole);
        }
        return true;
      }
      case 'climb': {
        const t = this.tree!;
        this.progress = Math.min(1, this.progress + dt / CLIMB_TIME);
        const top = this.perch(t);
        g.player.pos.lerpVectors(this.climbFrom, top, this.progress * this.progress);
        g.player.vel.set(0, 0, 0);
        if (this.progress >= 1) {
          this.mode = 'tree';
          this.spot.copy(top);
          g.audio.play('stab', { volume: 0.3, rate: 1.3 });
          g.emit(true);
        }
        return true;
      }
      case 'hole':
      case 'tree': {
        if (pressed || (canAct && inp.jumpPressed)) {
          inp.jumpPressed = false;
          this.leave(true);
          return false;
        }
        g.player.pos.copy(this.spot);
        g.player.vel.set(0, 0, 0);
        g.player.grounded = true;
        g.player.crouched = false;
        g.player.crouchT = 0;
        return true;
      }
    }
    return false;
  }

  /** Where you sit in a tree: by the trunk, on the side you climbed from, inside the crown. */
  private perch(t: Tree) {
    const dir = new THREE.Vector3(this.climbFrom.x - t.x, 0, this.climbFrom.z - t.z);
    if (dir.lengthSq() < 0.01) dir.set(1, 0, 0);
    dir.normalize().multiplyScalar(0.45 * t.s);
    return new THREE.Vector3(t.x + dir.x, t.y + PERCH[t.kind] * t.s, t.z + dir.z);
  }

  private enterHole(h: Hole) {
    const g = this.g;
    this.hole = h;
    this.mode = 'hole';
    this.progress = 0;
    this.spot.set(h.x, h.y - HOLE_SINK, h.z);
    g.player.pos.copy(this.spot);
    g.player.vel.set(0, 0, 0);
    g.audio.play('stab', { volume: 0.3, rate: 0.6 });
    g.emit(true);
  }

  /** Get out (or be pulled out when you die). */
  leave(jump: boolean) {
    const g = this.g;
    const was = this.mode;
    this.mode = '';
    this.progress = 0;
    if (was === 'hole' && this.hole) {
      // up and out, onto the lip of the hole in the direction you're facing
      const fwd = new THREE.Vector3(-Math.sin(g.player.yaw), 0, -Math.cos(g.player.yaw));
      const x = this.hole.x + fwd.x * 1.1;
      const z = this.hole.z + fwd.z * 1.1;
      g.player.pos.set(x, g.world.heightAt(x, z) + 0.05, z);
      if (jump) g.player.vel.set(fwd.x * 2, 4, fwd.z * 2);
    } else if ((was === 'tree' || was === 'climb') && this.tree) {
      // drop down beside the trunk
      const t = this.tree;
      const dir = new THREE.Vector3(g.player.pos.x - t.x, 0, g.player.pos.z - t.z);
      if (dir.lengthSq() < 0.01) dir.set(1, 0, 0);
      dir.normalize();
      const x = t.x + dir.x * 1.2;
      const z = t.z + dir.z * 1.2;
      if (was === 'tree') {
        g.player.pos.set(x, g.player.pos.y, z);
        g.player.vel.set(dir.x * 2, 1, dir.z * 2);
      } else g.player.pos.set(x, g.world.heightAt(x, z) + 0.05, z);
    }
    this.hole = null;
    this.tree = null;
    g.player.grounded = false;
    g.emit(true);
  }

  // ---------------------------------------------------------------- foxholes
  private addHole(id: string, x: number, y: number, z: number): Hole {
    const old = this.holes.find((h) => h.id === id);
    if (old) return old;
    const mesh = foxholeMesh();
    mesh.position.set(x, y, z);
    this.g.scene.add(mesh);
    const h = { id, x, y, z, mesh };
    this.holes.push(h);
    return h;
  }

  onNet(_from: string, d: NetMsg) {
    if (d.t === 'hole') {
      const [x, y, z] = d.p as V3;
      this.addHole(String(d.id), x, y, z);
    }
  }

  /** Everyone's foxholes, for someone who joins late (host sends with the loot state). */
  state() {
    return this.holes.map((h) => ({ id: h.id, p: [h.x, h.y, h.z] }));
  }

  /** A new map: holes stay with the old one. */
  reset() {
    if (this.mode) this.leave(false);
    for (const h of this.holes) this.g.scene.remove(h.mesh);
    this.holes = [];
    this.dug = 0;
  }
  dispose() {
    this.reset();
  }
}

// ---------------------------------------------------------------- the look of a foxhole
let geoCache: { ring: THREE.BufferGeometry; bush: THREE.BufferGeometry } | null = null;
function foxholeMesh() {
  if (!geoCache) {
    // a mound of dug-out earth round the rim
    const ring = new THREE.TorusGeometry(0.95, 0.28, 6, 14);
    ring.rotateX(Math.PI / 2);
    ring.scale(1, 0.55, 1);
    const bush = new THREE.IcosahedronGeometry(0.42, 0);
    geoCache = { ring, bush };
  }
  const g = new THREE.Group();
  const dirt = new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 1, flatShading: true });
  const ring = new THREE.Mesh(geoCache.ring, dirt);
  ring.position.y = 0.06;
  ring.castShadow = ring.receiveShadow = true;
  g.add(ring);
  // the opening: a dark disc on the ground (the hider's head pokes up through it)
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.78, 14), new THREE.MeshStandardMaterial({ color: 0x0c0a08, roughness: 1 }));
  mouth.rotation.x = -Math.PI / 2;
  mouth.position.y = 0.04;
  mouth.receiveShadow = true;
  g.add(mouth);
  // a few leafy clumps on the rim for cover
  const leaf = new THREE.MeshStandardMaterial({ color: 0x3e4c26, roughness: 0.95, flatShading: true });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const bmesh = new THREE.Mesh(geoCache.bush, leaf);
    bmesh.position.set(Math.cos(a) * 1.0, 0.18, Math.sin(a) * 1.0);
    bmesh.scale.set(1.1, 0.8, 1.1);
    bmesh.castShadow = true;
    g.add(bmesh);
  }
  return g;
}
