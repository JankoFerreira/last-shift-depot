import * as THREE from 'three';
import type { World } from '../World';
import { rng } from './terrain';

export type AnimalKind = 'lion' | 'bear' | 'gator' | 'shark';
const KINDS: AnimalKind[] = ['lion', 'bear', 'gator', 'shark'];
type State = 'wander' | 'chase' | 'attack' | 'flee' | 'dead';
const STATES: State[] = ['wander', 'chase', 'attack', 'flee', 'dead'];

export const ANIMAL_NAMES: Record<AnimalKind, string> = { lion: 'lion', bear: 'bear', gator: 'alligator', shark: 'shark' };

interface Spec {
  hp: number;
  walk: number;
  run: number;
  sense: number;
  reach: number;
  dmg: number;
  cooldown: number;
  /** body spheres for hits: [forward offset, height, radius] */
  body: [number, number, number][];
  head: [number, number, number];
}

const SPEC: Record<AnimalKind, Spec> = {
  lion: { hp: 140, walk: 1.8, run: 6.6, sense: 28, reach: 2.1, dmg: 26, cooldown: 1.1, body: [[0.4, 0.75, 0.42], [-0.4, 0.75, 0.42]], head: [1.05, 1.0, 0.3] },
  bear: { hp: 260, walk: 1.5, run: 5.6, sense: 20, reach: 2.3, dmg: 38, cooldown: 1.5, body: [[0.4, 0.85, 0.55], [-0.45, 0.85, 0.55]], head: [1.2, 1.05, 0.34] },
  gator: { hp: 170, walk: 1.0, run: 5.0, sense: 10, reach: 2.2, dmg: 34, cooldown: 1.6, body: [[0.2, 0.25, 0.35], [-0.6, 0.22, 0.32], [0.9, 0.22, 0.25]], head: [1.4, 0.25, 0.25] },
  shark: { hp: 180, walk: 2.2, run: 4.6, sense: 16, reach: 2.4, dmg: 40, cooldown: 1.5, body: [[0.3, 0, 0.45], [-0.5, 0, 0.38]], head: [1.1, 0, 0.3] },
};

interface Parts {
  legs: THREE.Object3D[];
  head: THREE.Object3D;
  tail: THREE.Object3D;
  jaw: THREE.Object3D;
}

export interface Animal {
  id: number;
  kind: AnimalKind;
  pos: THREE.Vector3;
  yaw: number;
  hp: number;
  state: State;
  target: string | null;
  t: number;
  attackT: number;
  home: THREE.Vector3;
  wanderTo: THREE.Vector3;
  group: THREE.Group;
  parts: Parts;
  speed: number;
  phase: number;
  netPos: THREE.Vector3;
  netYaw: number;
  deadT: number;
  growlT: number;
  /** seconds spent chasing; past CHASE_MAX it gives up and rests */
  chaseT: number;
  restT: number;
}

/** How long an animal keeps up a chase before it tires, and how long it then rests. */
const CHASE_MAX = 7;
const REST = 9;

export interface AnimalTarget {
  id: string;
  pos: THREE.Vector3;
  alive: boolean;
  inWater: boolean;
}

// ---------------------------------------------------------------- models
function mat(color: number, rough = 0.85) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough });
}
function box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  p.add(mesh);
  return mesh;
}

/** Models face +X (yaw 0 = looking along +X). */
function buildModel(kind: AnimalKind): { group: THREE.Group; parts: Parts } {
  const g = new THREE.Group();
  const legs: THREE.Object3D[] = [];
  const leg = (m: THREE.Material, x: number, z: number, h: number, w: number, y: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    g.add(pivot);
    box(w, h, w, m, 0, -h / 2, 0, pivot);
    legs.push(pivot);
  };
  const head = new THREE.Group();
  const jaw = new THREE.Group();
  const tail = new THREE.Group();
  g.add(head, tail);
  if (kind === 'lion') {
    const fur = mat(0xc49752);
    const mane = mat(0x6b3f1c);
    box(1.5, 0.62, 0.6, fur, 0, 0.82, 0, g);
    head.position.set(0.85, 1.0, 0);
    box(0.5, 0.42, 0.42, fur, 0.2, 0, 0, head);
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 0), mane);
    m.scale.set(0.7, 1.05, 1.15);
    m.position.set(-0.02, 0.02, 0);
    m.castShadow = true;
    head.add(m);
    box(0.12, 0.08, 0.2, mat(0x2a1a10), 0.47, -0.02, 0, head);
    head.add(jaw);
    jaw.position.set(0.25, -0.18, 0);
    box(0.32, 0.08, 0.3, fur, 0.1, 0, 0, jaw);
    for (const [x, z] of [[0.55, 0.2], [0.55, -0.2], [-0.55, 0.2], [-0.55, -0.2]] as const) leg(fur, x, z, 0.62, 0.16, 0.62);
    tail.position.set(-0.75, 0.95, 0);
    box(0.7, 0.06, 0.06, fur, -0.35, -0.1, 0, tail).rotation.z = -0.4;
    box(0.14, 0.14, 0.14, mane, -0.7, -0.24, 0, tail);
  } else if (kind === 'bear') {
    const fur = mat(0x46301f);
    box(1.7, 0.95, 0.95, fur, 0, 1.0, 0, g);
    box(0.7, 0.5, 0.95, fur, 0.35, 1.38, 0, g); // hump
    head.position.set(1.0, 1.12, 0);
    box(0.55, 0.5, 0.55, fur, 0.15, 0, 0, head);
    box(0.28, 0.24, 0.3, mat(0x7a5a3c), 0.5, -0.08, 0, head);
    box(0.12, 0.12, 0.08, fur, 0.05, 0.3, 0.2, head);
    box(0.12, 0.12, 0.08, fur, 0.05, 0.3, -0.2, head);
    head.add(jaw);
    jaw.position.set(0.45, -0.22, 0);
    box(0.25, 0.08, 0.26, mat(0x5a3a26), 0, 0, 0, jaw);
    for (const [x, z] of [[0.6, 0.3], [0.6, -0.3], [-0.6, 0.3], [-0.6, -0.3]] as const) leg(fur, x, z, 0.62, 0.26, 0.62);
    tail.position.set(-0.85, 1.1, 0);
    box(0.15, 0.15, 0.15, fur, 0, 0, 0, tail);
  } else if (kind === 'gator') {
    const skin = mat(0x3f4d2c, 0.7);
    const belly = mat(0x9a9a6a);
    box(1.4, 0.32, 0.62, skin, 0, 0.26, 0, g);
    box(1.3, 0.08, 0.56, belly, 0, 0.1, 0, g);
    for (let i = 0; i < 6; i++) box(0.12, 0.08, 0.1, skin, -0.6 + i * 0.24, 0.44, (i % 2 ? 1 : -1) * 0.12, g);
    head.position.set(0.7, 0.26, 0);
    box(0.8, 0.18, 0.38, skin, 0.4, 0.04, 0, head);
    box(0.08, 0.08, 0.08, mat(0xd8c050), 0.15, 0.16, 0.13, head);
    box(0.08, 0.08, 0.08, mat(0xd8c050), 0.15, 0.16, -0.13, head);
    head.add(jaw);
    jaw.position.set(0.05, -0.08, 0);
    box(0.78, 0.07, 0.34, belly, 0.38, -0.02, 0, jaw);
    for (const [x, z] of [[0.45, 0.36], [0.45, -0.36], [-0.45, 0.36], [-0.45, -0.36]] as const) leg(skin, x, z, 0.22, 0.12, 0.2);
    tail.position.set(-0.7, 0.24, 0);
    box(1.3, 0.22, 0.34, skin, -0.62, 0, 0, tail);
    box(0.6, 0.14, 0.18, skin, -1.4, 0, 0, tail);
  } else {
    const skin = mat(0x6e7c88, 0.5);
    const belly = mat(0xd6dade, 0.5);
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), skin);
    body.scale.set(2.4, 0.95, 1);
    body.castShadow = true;
    g.add(body);
    const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 8), belly);
    b2.scale.set(2.2, 0.6, 0.9);
    b2.position.y = -0.18;
    g.add(b2);
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.75, 4), skin);
    fin.position.set(0.05, 0.75, 0);
    fin.scale.set(1.4, 1, 0.25);
    g.add(fin);
    head.position.set(1.0, 0, 0);
    head.add(jaw);
    jaw.position.set(0.15, -0.22, 0);
    box(0.4, 0.06, 0.4, belly, 0, 0, 0, jaw);
    tail.position.set(-1.15, 0, 0);
    const tf = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.8, 4), skin);
    tf.rotation.z = Math.PI / 2;
    tf.scale.set(1, 1, 0.2);
    tf.position.x = -0.3;
    tail.add(tf);
  }
  return { group: g, parts: { legs, head, tail, jaw } };
}

// ---------------------------------------------------------------- the herd
/**
 * Wild animals on a battle field. The host runs them; everyone else draws puppets from
 * snapshots. They wander near home, charge players who get close, and fight back.
 */
export class Animals {
  list: Animal[] = [];
  /** host: an animal bit a player */
  onAttack: (a: Animal, targetId: string, dmg: number) => void = () => {};
  /** host: an animal died */
  onDeath: (a: Animal, by: string) => void = () => {};

  constructor(
    private scene: THREE.Scene,
    private world: World,
    private water: number | undefined,
  ) {}

  private ground(x: number, z: number) {
    return this.world.heightAt(x, z);
  }

  /** Create the herd for a field (same ids on every client). */
  populate(fieldId: string, wantIn?: [AnimalKind, number][]) {
    const r = rng(fieldId === 'ember' ? 404 : fieldId.length * 97 + 405);
    const want: [AnimalKind, number][] = wantIn
      ? wantIn
      : fieldId === 'ember'
        ? [
            ['lion', 13],
            ['bear', 10],
            ['gator', 11],
            ['shark', 6],
          ]
        : [
            ['lion', 2],
            ['bear', 1],
          ];
    let id = 1;
    for (const [kind, n] of want) {
      for (let i = 0; i < n; i++) {
        const p = this.findHome(kind, r);
        if (p) this.spawn(id++, kind, p);
      }
    }
  }

  private okFor(kind: AnimalKind, x: number, z: number) {
    const h = this.ground(x, z);
    const half = this.world.half - 8;
    if (Math.abs(x) > half || Math.abs(z) > half) return false;
    if (Math.hypot(x, z) < 30) return false; // keep the loot centre clear
    if (kind === 'shark') return h < -1.2;
    if (kind === 'gator') return this.water !== undefined && h > -1.4 && h < 0.4;
    return this.water === undefined ? true : h > 1.2 && h < 26;
  }

  private findHome(kind: AnimalKind, r: () => number) {
    for (let i = 0; i < 400; i++) {
      const x = (r() * 2 - 1) * (this.world.half - 10);
      const z = (r() * 2 - 1) * (this.world.half - 10);
      if (this.okFor(kind, x, z)) return new THREE.Vector3(x, 0, z);
    }
    return null;
  }

  spawn(id: number, kind: AnimalKind, at: THREE.Vector3) {
    const { group, parts } = buildModel(kind);
    const pos = at.clone();
    pos.y = this.surfaceY(kind, pos.x, pos.z);
    group.position.copy(pos);
    this.scene.add(group);
    const a: Animal = {
      id,
      kind,
      pos,
      yaw: Math.random() * Math.PI * 2,
      hp: SPEC[kind].hp,
      state: 'wander',
      target: null,
      t: Math.random() * 3,
      attackT: 0,
      home: pos.clone(),
      wanderTo: pos.clone(),
      group,
      parts,
      speed: 0,
      phase: Math.random() * 10,
      netPos: pos.clone(),
      netYaw: 0,
      deadT: 0,
      growlT: 0,
      chaseT: 0,
      restT: 0,
    };
    this.list.push(a);
    return a;
  }

  private surfaceY(kind: AnimalKind, x: number, z: number) {
    if (kind === 'shark') return (this.water ?? 0) - 0.55;
    const g = this.ground(x, z);
    if (kind === 'gator' && this.water !== undefined) return Math.max(g, this.water - 0.18);
    return g;
  }

  // ---------------------------------------------------------------- host simulation
  update(dt: number, targets: AnimalTarget[], aggressive: boolean) {
    const safe = new Set(targets.filter((t) => t.alive && this.sheltered(t.pos)).map((t) => t.id));
    for (const a of this.list) {
      if (a.state === 'dead') {
        a.deadT += dt;
        continue;
      }
      const s = SPEC[a.kind];
      a.t -= dt;
      a.attackT = Math.max(0, a.attackT - dt);
      a.growlT = Math.max(0, a.growlT - dt);
      a.restT = Math.max(0, a.restT - dt);
      // pick the closest player it can sense
      let tgt: AnimalTarget | null = null;
      let best = Infinity;
      if (aggressive && a.state !== 'flee' && a.restT <= 0)
        for (const t of targets) {
          if (!t.alive) continue;
          if (a.kind !== 'shark' && safe.has(t.id)) continue; // up a tower, on a roof or inside a building
          if (a.kind === 'shark' && !t.inWater) continue;
          const d = Math.hypot(t.pos.x - a.pos.x, t.pos.z - a.pos.z);
          const range = a.target === t.id ? s.sense * 1.6 : s.sense;
          if (d < range && d < best && (a.kind !== 'gator' || a.home.distanceTo(t.pos) < 20)) {
            best = d;
            tgt = t;
          }
        }
      let goal: THREE.Vector3 | null = null;
      let speed = 0;
      if (a.state === 'flee') {
        goal = a.pos.clone().add(a.pos.clone().sub(a.home).setY(0).normalize().multiplyScalar(-10));
        goal = a.home.clone();
        speed = s.run * 0.8;
        if (a.t <= 0) a.state = 'wander';
      } else if (tgt) {
        a.target = tgt.id;
        goal = tgt.pos;
        if (best <= s.reach && Math.abs(tgt.pos.y - a.pos.y) < 1.4) {
          a.state = 'attack';
          speed = 0;
          if (a.attackT <= 0) {
            a.attackT = s.cooldown;
            this.onAttack(a, tgt.id, s.dmg);
          }
        } else {
          if (a.state !== 'chase') a.growlT = 0;
          a.state = 'chase';
          speed = s.run;
          a.chaseT += dt;
          if (a.chaseT > CHASE_MAX) {
            // out of breath: give up and rest before hunting again
            a.chaseT = 0;
            a.restT = REST;
            a.state = 'wander';
            a.target = null;
            a.t = 0;
            speed = s.walk;
          }
        }
      } else {
        a.target = null;
        a.state = 'wander';
        a.chaseT = Math.max(0, a.chaseT - dt * 2);
        if (a.t <= 0 || a.pos.distanceTo(a.wanderTo) < 1.5) {
          a.t = 3 + Math.random() * 5;
          for (let k = 0; k < 8; k++) {
            const w = a.home.clone().add(new THREE.Vector3((Math.random() - 0.5) * 30, 0, (Math.random() - 0.5) * 30));
            if (this.okFor(a.kind, w.x, w.z) || (a.kind !== 'shark' && this.ground(w.x, w.z) > 0.6)) {
              a.wanderTo.copy(w);
              break;
            }
          }
        }
        goal = a.wanderTo;
        speed = Math.random() < 0.002 ? 0 : s.walk;
      }
      if (goal) {
        const dx = goal.x - a.pos.x;
        const dz = goal.z - a.pos.z;
        const want = Math.atan2(-dz, dx);
        let dy = want - a.yaw;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        a.yaw += THREE.MathUtils.clamp(dy, -dt * 4, dt * 4);
        if (speed > 0 && Math.abs(dy) < 1.2) {
          const nx = a.pos.x + Math.cos(a.yaw) * speed * dt;
          const nz = a.pos.z - Math.sin(a.yaw) * speed * dt;
          // sharks stay in deep water, gators stay near the river; land animals avoid deep water
          const h = this.ground(nx, nz);
          const ok = a.kind === 'shark' ? h < -1.0 : a.kind === 'gator' ? h > -1.6 && h < 3 : this.water === undefined || h > -0.4;
          if (ok && !this.blocked(nx, nz, a)) {
            a.pos.x = nx;
            a.pos.z = nz;
          } else a.t = 0;
        }
      }
      a.speed = THREE.MathUtils.lerp(a.speed, speed, Math.min(1, dt * 6));
      a.pos.y = this.surfaceY(a.kind, a.pos.x, a.pos.z);
      this.animate(a, dt);
    }
  }

  /** Safe from animals: standing well above the ground (towers, roofs, raised floors) or under a roof. */
  private sheltered(p: THREE.Vector3) {
    const g = this.ground(p.x, p.z);
    for (const c of this.world.near(p.x, p.z, 2)) {
      if (c.max.x - c.min.x > 30 || c.max.z - c.min.z > 30) continue;
      if (p.x < c.min.x - 0.3 || p.x > c.max.x + 0.3 || p.z < c.min.z - 0.3 || p.z > c.max.z + 0.3) continue;
      // standing on something raised (a tower deck, a roof, a raised floor) — jumping doesn't count
      if (c.max.y > g + 1.0 && Math.abs(p.y - c.max.y) < 0.5) return true;
      // a roof overhead
      if (c.min.y > p.y + 1.7 && c.min.y < p.y + 5 && p.x > c.min.x && p.x < c.max.x && p.z > c.min.z && p.z < c.max.z) return true;
    }
    return false;
  }

  private blocked(x: number, z: number, a: Animal) {
    const y = a.pos.y + 0.5;
    for (const c of this.world.near(x, z, 2)) {
      if (c.max.x - c.min.x > 50 || c.max.z - c.min.z > 50) continue;
      if (x > c.min.x - 0.4 && x < c.max.x + 0.4 && z > c.min.z - 0.4 && z < c.max.z + 0.4 && y > c.min.y && y < c.max.y) return true;
    }
    return false;
  }

  private animate(a: Animal, dt: number) {
    const g = a.group;
    g.position.copy(a.pos);
    g.rotation.y = a.yaw;
    if (a.state === 'dead') {
      g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, a.kind === 'shark' ? Math.PI : Math.PI / 2, Math.min(1, dt * 3));
      if (a.kind === 'shark') g.position.y = (this.water ?? 0) - 0.2;
      return;
    }
    a.phase += dt * (2 + a.speed * 1.6);
    const sw = Math.min(1, a.speed / 3) * 0.6;
    a.parts.legs.forEach((l, i) => (l.rotation.z = Math.sin(a.phase + (i % 2 === (i < 2 ? 0 : 1) ? 0 : Math.PI)) * sw));
    a.parts.tail.rotation.y = Math.sin(a.phase * (a.kind === 'shark' ? 1.2 : 0.6)) * (a.kind === 'shark' || a.kind === 'gator' ? 0.45 : 0.25);
    const bite = a.attackT > 0 ? Math.max(0, Math.sin((a.attackT / SPEC[a.kind].cooldown) * Math.PI)) : 0;
    a.parts.jaw.rotation.z = -bite * 0.6 - (a.state === 'chase' ? 0.15 : 0);
    a.parts.head.rotation.z = bite * 0.25;
    if (a.kind === 'shark') g.rotation.z = Math.sin(a.phase * 0.5) * 0.06;
  }

  // ---------------------------------------------------------------- damage
  raycast(o: THREE.Vector3, d: THREE.Vector3, maxT: number): { animal: Animal; dist: number } | null {
    let best: { animal: Animal; dist: number } | null = null;
    const c = new THREE.Vector3();
    for (const a of this.list) {
      if (a.state === 'dead') continue;
      const s = SPEC[a.kind];
      for (const [f, h, r] of [...s.body, s.head]) {
        c.set(a.pos.x + Math.cos(a.yaw) * f, a.pos.y + h, a.pos.z - Math.sin(a.yaw) * f);
        const ox = o.x - c.x;
        const oy = o.y - c.y;
        const oz = o.z - c.z;
        const b = ox * d.x + oy * d.y + oz * d.z;
        const disc = b * b - (ox * ox + oy * oy + oz * oz - r * r);
        if (disc < 0) continue;
        const t = -b - Math.sqrt(disc);
        if (t >= 0 && t <= maxT && (!best || t < best.dist)) best = { animal: a, dist: t };
      }
    }
    return best;
  }

  /** Is a point inside an animal (spears)? */
  contains(p: THREE.Vector3) {
    for (const a of this.list) {
      if (a.state === 'dead') continue;
      for (const [f, h, r] of [...SPEC[a.kind].body, SPEC[a.kind].head]) {
        const cx = a.pos.x + Math.cos(a.yaw) * f;
        const cz = a.pos.z - Math.sin(a.yaw) * f;
        if ((p.x - cx) ** 2 + (p.y - a.pos.y - h) ** 2 + (p.z - cz) ** 2 < (r + 0.1) ** 2) return a;
      }
    }
    return null;
  }

  /** Host: hurt an animal. Returns true if it died. */
  damage(a: Animal, dmg: number, by: string) {
    if (a.state === 'dead') return false;
    a.hp -= dmg;
    if (a.hp <= 0) {
      a.hp = 0;
      a.state = 'dead';
      this.onDeath(a, by);
      return true;
    }
    // hurt animals get angry, badly hurt ones run
    if (a.hp < SPEC[a.kind].hp * 0.25 && (a.kind === 'lion' || a.kind === 'bear')) {
      a.state = 'flee';
      a.t = 5;
    } else if (by) a.target = by;
    return false;
  }

  blast(at: THREE.Vector3, radius: number, dmg: number, by: string) {
    for (const a of this.list) {
      if (a.state === 'dead') continue;
      const d = a.pos.distanceTo(at);
      if (d < radius + 1) this.damage(a, dmg * (1 - Math.min(1, d / (radius + 1))), by);
    }
  }

  get(id: number) {
    return this.list.find((a) => a.id === id);
  }

  // ---------------------------------------------------------------- network
  snapshot() {
    return this.list.map((a) => [a.id, KINDS.indexOf(a.kind), +a.pos.x.toFixed(2), +a.pos.y.toFixed(2), +a.pos.z.toFixed(2), +a.yaw.toFixed(2), STATES.indexOf(a.state), +(a.hp / SPEC[a.kind].hp).toFixed(2), a.attackT > 0 ? 1 : 0]);
  }

  applySnapshot(rows: number[][]) {
    const seen = new Set<number>();
    for (const [id, k, x, y, z, yaw, st, hp, atk] of rows) {
      seen.add(id);
      let a = this.get(id);
      if (!a) {
        a = this.spawn(id, KINDS[k], new THREE.Vector3(x, y, z));
        a.pos.set(x, y, z);
      }
      a.netPos.set(x, y, z);
      a.netYaw = yaw;
      const prev = a.state;
      a.state = STATES[st];
      a.hp = hp * SPEC[a.kind].hp;
      if (atk && a.attackT <= 0) a.attackT = SPEC[a.kind].cooldown;
      if (prev !== 'dead' && a.state === 'dead') a.deadT = 0;
    }
    for (const a of [...this.list]) if (!seen.has(a.id)) this.remove(a);
  }

  updatePuppets(dt: number) {
    for (const a of this.list) {
      const before = a.pos.clone();
      a.pos.lerp(a.netPos, Math.min(1, dt * 10));
      let dy = a.netYaw - a.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      a.yaw += dy * Math.min(1, dt * 10);
      a.speed = THREE.MathUtils.lerp(a.speed, before.distanceTo(a.pos) / Math.max(dt, 1e-3), Math.min(1, dt * 5));
      a.attackT = Math.max(0, a.attackT - dt);
      if (a.state === 'dead') a.deadT += dt;
      this.animate(a, dt);
    }
  }

  remove(a: Animal) {
    this.scene.remove(a.group);
    this.list.splice(this.list.indexOf(a), 1);
  }

  dispose() {
    for (const a of this.list) this.scene.remove(a.group);
    this.list = [];
  }
}
