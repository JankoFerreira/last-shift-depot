// Hiding in battles: dig a foxhole and duck into it, or climb a tree and sit in the leaves.
// H next to a tree grabs the trunk: W climbs, S climbs down, stop at any height. H next to a foxhole
// gets in: W stands up to peek, S ducks right down. Hold H on open ground to dig one.
// H or Space gets you out. Foxholes stay for the map, so anyone can use them.
import * as THREE from 'three';
import type { Battle } from './Battle';
import type { Game } from '../Game';
import type { NetMsg } from '../Net';

/** seconds of holding H to dig a foxhole */
export const DIG_HOLE_TIME = 3;
/** climbing speed up or down a trunk, m/s */
export const CLIMB_SPEED = 2.2;
/** how far below the ground you stand in a foxhole by default (eyes just above the grass) */
export const HOLE_SINK = 1.3;
/** foxhole range: standing up to peek (chest out) … ducked right down (out of sight, can't see out) */
export const HOLE_SINK_MIN = 0.85;
export const HOLE_SINK_MAX = 1.9;
/** how fast you rise or duck in a foxhole, m/s */
const PEEK_SPEED = 1.6;
/** in reach of a tree trunk / a foxhole */
const TREE_REACH = 1.9;
const HOLE_REACH = 2.2;
/** where you sit in a tree: feet height for a tree of scale 1 */
const PERCH = { leaf: 3.9, pine: 3.2 };
/** foxholes per player per map */
const MAX_HOLES = 6;
/** sit in a tree this long and it catches fire (no camping up a tree all match) */
export const TREE_FIRE_AFTER = 20;
const TREE_FIRE_TIME = 10;
const treeKey = (t: { x: number; z: number }) => `${t.x.toFixed(1)},${t.z.toFixed(1)}`;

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
  /** feet height above the trunk base while on a tree */
  treeH = 0;
  /** seconds on the current tree */
  treeT = 0;
  /** trees that have burnt (can't be climbed again) */
  private burnt = new Set<string>();
  private fires: { x: number; y: number; z: number; h: number; s: number; t: number }[] = [];
  /** how deep you stand in your foxhole */
  sink = HOLE_SINK;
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

  /** Top of the climb for a tree: up in the crown. */
  private maxClimb(t: Tree) {
    return (PERCH[t.kind] + 0.6) * t.s;
  }
  /** In a foxhole, or high enough up a tree to be in the leaves. */
  get hidden() {
    return this.mode === 'hole' || (this.mode === 'tree' && !!this.tree && this.treeH >= PERCH[this.tree.kind] * this.tree.s * 0.75);
  }
  /** Player physics is off (hidden, digging or climbing). */
  get frozen() {
    return this.mode !== '';
  }
  /** What others are told about you. */
  get code(): 'h' | 't' | undefined {
    return this.mode === 'hole' ? 'h' : this.mode === 'tree' && this.hidden ? 't' : undefined;
  }

  // ---------------------------------------------------------------- what's in reach
  private nearTree(p: THREE.Vector3) {
    let best: Tree | null = null;
    let bd = TREE_REACH;
    for (const t of this.g.world.trees) {
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d < bd + 0.3 * t.s && Math.abs(p.y - t.y) < 2.5 && !this.burnt.has(treeKey(t))) {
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
    if (this.mode === 'hole') return `In a foxhole${this.sink >= HOLE_SINK_MAX - 0.05 ? ' (ducked)' : ''} · W/S  Peek up / duck · H  Climb out`;
    if (this.mode === 'tree') return `On a tree · ${this.treeH.toFixed(1)} m · W/S  Climb up / down · H  Jump down${this.treeT > TREE_FIRE_AFTER - 8 ? ` · 🔥 TREE CATCHES FIRE IN ${Math.max(0, Math.ceil(TREE_FIRE_AFTER - this.treeT))} S` : ''}`;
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
    this.updateFires(dt);
    if (this.mode === 'tree' && this.tree && (this.treeT += dt) >= TREE_FIRE_AFTER) {
      this.ignite(this.tree, true);
      return false;
    }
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
          this.mode = 'tree';
          this.treeT = 0;
          this.treeH = Math.max(0.3, p.y - t.y);
          this.spot.copy(this.perch(t, this.treeH));
          g.audio.play('stab', { volume: 0.4, rate: 0.7 });
          g.emit(true);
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
      case 'climb':
      case 'hole':
      case 'tree': {
        if (pressed || (canAct && inp.jumpPressed)) {
          inp.jumpPressed = false;
          this.leave(true);
          return false;
        }
        const up = canAct && inp.down('KeyW');
        const down = canAct && inp.down('KeyS');
        if (this.mode === 'tree' && this.tree) {
          // climb up or down the trunk; let go to stay where you are
          const t = this.tree;
          const was = this.treeH;
          if (up) this.treeH = Math.min(this.maxClimb(t), this.treeH + CLIMB_SPEED * dt);
          if (down) {
            this.treeH -= CLIMB_SPEED * dt;
            if (this.treeH <= 0.15) {
              this.leave(false);
              return false;
            }
          }
          if (this.treeH !== was && (this.digSoundT -= dt) <= 0) {
            this.digSoundT = 0.35;
            g.audio.play('stab', { volume: 0.2, rate: 0.9 + Math.random() * 0.3 });
          }
          this.spot.copy(this.perch(t, this.treeH));
        } else if (this.mode === 'hole' && this.hole) {
          // stand up to peek, or duck right down out of sight
          if (up) this.sink = Math.max(HOLE_SINK_MIN, this.sink - PEEK_SPEED * dt);
          if (down) this.sink = Math.min(HOLE_SINK_MAX, this.sink + PEEK_SPEED * dt);
          this.spot.set(this.hole.x, this.hole.y - this.sink, this.hole.z);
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

  /** Where you are on a tree: hugging the trunk on the side you climbed from, h metres up. */
  private perch(t: Tree, h: number) {
    const dir = new THREE.Vector3(this.climbFrom.x - t.x, 0, this.climbFrom.z - t.z);
    if (dir.lengthSq() < 0.01) dir.set(1, 0, 0);
    dir.normalize().multiplyScalar(0.45 * t.s);
    return new THREE.Vector3(t.x + dir.x, t.y + h, t.z + dir.z);
  }

  private enterHole(h: Hole) {
    const g = this.g;
    this.hole = h;
    this.mode = 'hole';
    this.progress = 0;
    this.sink = HOLE_SINK;
    this.spot.set(h.x, h.y - HOLE_SINK, h.z);
    // your own leafy clumps would be in your face: only others see them
    for (const o of h.mesh.children) if (o.userData.bush) o.visible = false;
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
    if (this.hole) for (const o of this.hole.mesh.children) if (o.userData.bush) o.visible = true;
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

  /** A tree goes up in flames: whoever is in it burns and drops out. */
  private ignite(t: Tree, mine: boolean) {
    const g = this.g;
    const k = treeKey(t);
    if (!this.burnt.has(k)) {
      this.burnt.add(k);
      this.fires.push({ x: t.x, y: t.y, z: t.z, h: this.maxClimb(t) + 1.2, s: t.s, t: TREE_FIRE_TIME });
      if (mine) g.net?.all({ t: 'tfire', p: [+t.x.toFixed(2), +t.y.toFixed(2), +t.z.toFixed(2)], mi: this.b.mapIndex });
    }
    if (this.tree === t && (this.mode === 'tree' || this.mode === 'climb')) {
      this.leave(true);
      this.b.igniteMe();
      g.popupText('THE TREE IS ON FIRE!');
    }
  }
  private updateFires(dt: number) {
    const g = this.g;
    for (const f of this.fires) {
      f.t -= dt;
      // flames up the trunk and through the crown, thinning out as it burns down
      const n = Math.min(3, dt * 60 * (f.t / TREE_FIRE_TIME + 0.2));
      for (let i = 0; i < n; i++) {
        const y = f.y + 0.5 + Math.random() * f.h;
        const r = 0.3 + (y - f.y) / f.h * 1.4 * f.s;
        const a = Math.random() * Math.PI * 2;
        g.effects.trail(new THREE.Vector3(f.x + Math.cos(a) * r * Math.random(), y, f.z + Math.sin(a) * r * Math.random()), Math.random() < 0.55 ? 0xff6a1a : Math.random() < 0.5 ? 0xffc04a : 0x2a2a2a, 0.35 + Math.random() * 0.3);
      }
    }
    this.fires = this.fires.filter((f) => f.t > 0);
  }

  onNet(_from: string, d: NetMsg) {
    if (d.t === 'tfire') {
      const [x, , z] = d.p as V3;
      let best: Tree | null = null;
      let bd = 1;
      for (const t of this.g.world.trees) {
        const dd = Math.hypot(t.x - x, t.z - z);
        if (dd < bd) {
          bd = dd;
          best = t;
        }
      }
      if (best) this.ignite(best, false);
      return;
    }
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
    this.fires = [];
    this.burnt.clear();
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
    bmesh.userData.bush = true;
    g.add(bmesh);
  }
  return g;
}
