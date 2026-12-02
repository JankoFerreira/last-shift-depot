import * as THREE from 'three';
import { Collider, rayBox, raySphere } from './physics';
import { AudioEngine } from './Audio';
import { Effects } from './Effects';
import type { Difficulty } from './difficulty';
import type { World } from './World';
import type { Target } from './Enemies';

export const ROBOT_COLOR = 0x38f0ff;
const ROBOT_R = 0.42;
const BLOCK_MIN_Y = 0.35; // obstacles lower than this don't block walking
const BLOCK_MAX_Y = 1.9; // overhead structures higher than this don't block

// ---------------------------------------------------------------- navigation grid + A*
export class NavGrid {
  size: number;
  half: number;
  blocked: Uint8Array;
  constructor(half: number, colliders: Collider[]) {
    this.half = half;
    this.size = Math.ceil(half * 2);
    this.blocked = new Uint8Array(this.size * this.size);
    const pad = ROBOT_R + 0.1;
    for (const c of colliders) {
      if (c.playerOnly) continue;
      if (c.max.y < BLOCK_MIN_Y || c.min.y > BLOCK_MAX_Y) continue;
      const x0 = Math.floor(c.min.x - pad + half);
      const x1 = Math.floor(c.max.x + pad + half);
      const z0 = Math.floor(c.min.z - pad + half);
      const z1 = Math.floor(c.max.z + pad + half);
      for (let z = Math.max(0, z0); z <= Math.min(this.size - 1, z1); z++)
        for (let x = Math.max(0, x0); x <= Math.min(this.size - 1, x1); x++) {
          // only block if the cell centre is really within the padded box
          const cx = x - half + 0.5;
          const cz = z - half + 0.5;
          if (cx > c.min.x - pad && cx < c.max.x + pad && cz > c.min.z - pad && cz < c.max.z + pad) this.blocked[z * this.size + x] = 1;
        }
    }
  }
  cell(x: number, z: number) {
    return [Math.floor(x + this.half), Math.floor(z + this.half)] as const;
  }
  walkable(cx: number, cz: number) {
    return cx >= 1 && cz >= 1 && cx < this.size - 1 && cz < this.size - 1 && !this.blocked[cz * this.size + cx];
  }
  walkableAt(x: number, z: number) {
    const [cx, cz] = this.cell(x, z);
    return this.walkable(cx, cz);
  }
  center(cx: number, cz: number) {
    return new THREE.Vector3(cx - this.half + 0.5, 0, cz - this.half + 0.5);
  }
  nearestWalkable(cx: number, cz: number): [number, number] | null {
    if (this.walkable(cx, cz)) return [cx, cz];
    for (let r = 1; r < 6; r++)
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          if (this.walkable(cx + dx, cz + dz)) return [cx + dx, cz + dz];
        }
    return null;
  }
  /** Grid line-of-walk (for path smoothing). */
  clearLine(a: THREE.Vector3, b: THREE.Vector3) {
    const d = a.distanceTo(b);
    const n = Math.ceil(d / 0.4);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (!this.walkableAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false;
    }
    return true;
  }
  findPath(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] | null {
    const s0 = this.cell(from.x, from.z);
    const g0 = this.cell(to.x, to.z);
    const s = this.nearestWalkable(s0[0], s0[1]);
    const g = this.nearestWalkable(g0[0], g0[1]);
    if (!s || !g) return null;
    const N = this.size;
    const start = s[1] * N + s[0];
    const goal = g[1] * N + g[0];
    const gScore = new Float32Array(N * N).fill(Infinity);
    const came = new Int32Array(N * N).fill(-1);
    const closed = new Uint8Array(N * N);
    const open: number[] = [start];
    const f = new Float32Array(N * N).fill(Infinity);
    gScore[start] = 0;
    const h = (i: number) => {
      const dx = Math.abs((i % N) - g[0]);
      const dz = Math.abs(Math.floor(i / N) - g[1]);
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
    };
    f[start] = h(start);
    let iter = 0;
    while (open.length && iter++ < 6000) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
      const cur = open[bi];
      open.splice(bi, 1);
      if (cur === goal) break;
      closed[cur] = 1;
      const cx = cur % N;
      const cz = Math.floor(cur / N);
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          const nx = cx + dx;
          const nz = cz + dz;
          if (!this.walkable(nx, nz)) continue;
          if (dx && dz && (!this.walkable(cx + dx, cz) || !this.walkable(cx, cz + dz))) continue;
          const ni = nz * N + nx;
          if (closed[ni]) continue;
          const tg = gScore[cur] + (dx && dz ? 1.414 : 1);
          if (tg < gScore[ni]) {
            came[ni] = cur;
            gScore[ni] = tg;
            f[ni] = tg + h(ni);
            if (!open.includes(ni)) open.push(ni);
          }
        }
    }
    if (came[goal] === -1 && goal !== start) return null;
    const cells: THREE.Vector3[] = [];
    let c = goal;
    while (c !== -1 && c !== start) {
      cells.push(this.center(c % N, Math.floor(c / N)));
      c = came[c];
    }
    cells.reverse();
    // string-pull
    const out: THREE.Vector3[] = [];
    let anchor = from.clone().setY(0);
    let i = 0;
    while (i < cells.length) {
      let j = cells.length - 1;
      while (j > i && !this.clearLine(anchor, cells[j])) j--;
      out.push(cells[j]);
      anchor = cells[j];
      i = j + 1;
    }
    return out;
  }
}

// ---------------------------------------------------------------- robot
type RState = 'enter' | 'advance' | 'engage' | 'aim' | 'fire' | 'stagger';
const RSTATES: RState[] = ['enter', 'advance', 'engage', 'aim', 'fire', 'stagger'];

export interface Parts {
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  kneeL: THREE.Group;
  kneeR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  gun: THREE.Group;
  muzzle: THREE.Object3D;
  armor: THREE.MeshStandardMaterial;
  visor: THREE.MeshStandardMaterial;
  core: THREE.MeshStandardMaterial;
}

let rid = 1;

export class Robot {
  id = rid++;
  group = new THREE.Group();
  pos = new THREE.Vector3();
  yaw = 0;
  hp: number;
  maxHp: number;
  state: RState = 'enter';
  stateT = 0;
  entry = new THREE.Vector3();
  path: THREE.Vector3[] = [];
  repathT = 0;
  fireT = 1.5;
  burst = 0;
  burstT = 0;
  aimPoint = new THREE.Vector3();
  lockPoint = new THREE.Vector3();
  walkPhase = Math.random() * 6;
  flashT = 0;
  strafeDir = Math.random() < 0.5 ? -1 : 1;
  losT = 0;
  hasLos = false;
  speed: number;
  parts: Parts;
  laser: THREE.Mesh;
  laserMat: THREE.MeshBasicMaterial;
  stepT = 0;
  puppet = false;
  netPos = new THREE.Vector3();
  netYaw = 0;
  netPitch = 0;

  constructor(hpMul: number, speedMul: number) {
    this.hp = this.maxHp = 140 * hpMul;
    this.speed = 3.4 * speedMul;
    this.parts = buildRobotModel(this.group);
    this.laserMat = new THREE.MeshBasicMaterial({ color: 0xff2040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    this.laser = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 1), this.laserMat);
    this.laser.geometry.translate(0, 0, 0.5);
    this.laser.visible = false;
    this.laser.frustumCulled = false;
  }
}

export function buildRobotModel(root: THREE.Group, armorColor = 0xc9cdd3, visorColor = ROBOT_COLOR): Parts {
  const armor = new THREE.MeshStandardMaterial({ color: armorColor, metalness: 0.55, roughness: 0.35, emissive: 0xffffff, emissiveIntensity: 0 });
  const joint = new THREE.MeshStandardMaterial({ color: 0x23272d, metalness: 0.7, roughness: 0.4 });
  const visor = new THREE.MeshStandardMaterial({ color: 0x001018, emissive: visorColor, emissiveIntensity: 4 });
  const core = new THREE.MeshStandardMaterial({ color: 0x001018, emissive: visorColor, emissiveIntensity: 3 });
  const stripe = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xff8a1a, emissiveIntensity: 1.2 });
  const B = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    p.add(mesh);
    return mesh;
  };
  const hips = new THREE.Group();
  hips.position.y = 0.95;
  root.add(hips);
  B(0.36, 0.14, 0.24, joint, 0, 0, 0, hips);
  const leg = (side: number) => {
    const L = new THREE.Group();
    L.position.set(0.13 * side, -0.04, 0);
    hips.add(L);
    B(0.15, 0.44, 0.18, armor, 0, -0.22, 0, L);
    const K = new THREE.Group();
    K.position.y = -0.45;
    L.add(K);
    B(0.1, 0.1, 0.12, joint, 0, 0, 0, K);
    B(0.13, 0.42, 0.16, armor, 0, -0.22, 0.02, K);
    B(0.17, 0.07, 0.3, joint, 0, -0.44, 0.05, K);
    return { L, K };
  };
  const l = leg(-1);
  const r = leg(1);
  const torso = new THREE.Group();
  torso.position.y = 0.08;
  hips.add(torso);
  B(0.5, 0.5, 0.3, armor, 0, 0.32, 0, torso);
  B(0.36, 0.22, 0.06, armor, 0, 0.38, 0.17, torso); // chest plate
  const coreMesh = new THREE.Mesh(new THREE.CircleGeometry(0.06, 16), core);
  coreMesh.position.set(0, 0.38, 0.205);
  torso.add(coreMesh);
  B(0.51, 0.04, 0.31, stripe, 0, 0.12, 0, torso);
  B(0.36, 0.38, 0.16, joint, 0, 0.32, -0.22, torso); // power pack
  for (const s of [-1, 1]) B(0.2, 0.12, 0.3, armor, 0.32 * s, 0.56, 0, torso); // shoulder pads
  const head = new THREE.Group();
  head.position.y = 0.66;
  torso.add(head);
  B(0.08, 0.08, 0.08, joint, 0, 0.0, 0, head);
  B(0.26, 0.22, 0.26, armor, 0, 0.14, 0, head);
  B(0.22, 0.055, 0.02, visor, 0, 0.15, 0.135, head);
  B(0.02, 0.1, 0.02, joint, 0.1, 0.3, -0.05, head); // antenna
  const arm = (side: number) => {
    const A = new THREE.Group();
    A.position.set(0.31 * side, 0.5, 0);
    torso.add(A);
    B(0.12, 0.34, 0.13, armor, 0, -0.16, 0, A);
    return A;
  };
  const armL = arm(-1);
  const armR = arm(1);
  armL.rotation.set(-1.25, 0, 0.35);
  armR.rotation.set(-1.35, 0, -0.1);
  // rifle held across the chest, pointing forward (+Z)
  const gun = new THREE.Group();
  gun.position.set(0.12, 0.3, 0.32);
  torso.add(gun);
  B(0.08, 0.12, 0.5, joint, 0, 0, 0.05, gun);
  B(0.05, 0.05, 0.22, joint, 0, 0.02, 0.38, gun);
  B(0.082, 0.02, 0.3, core, 0, 0.065, 0.05, gun);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.02, 0.5);
  gun.add(muzzle);
  return { hips, torso, head, legL: l.L, legR: r.L, kneeL: l.K, kneeR: r.K, armL, armR, gun, muzzle, armor, visor, core };
}

interface Bolt {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  dmg: number;
}

export interface RobotContext {
  targets: Target[];
  colliders: Collider[];
  onPlayerHit: (targetId: string, damage: number, from: THREE.Vector3, knock: THREE.Vector3) => void;
}

export class RobotManager {
  robots: Robot[] = [];
  bolts: Bolt[] = [];
  nav: NavGrid;
  onKill: (r: Robot, head: boolean) => void = () => {};
  onBolt: (from: THREE.Vector3, vel: THREE.Vector3) => void = () => {};
  private boltGeo = new THREE.CapsuleGeometry(0.05, 0.5, 4, 8);
  private boltMat = new THREE.MeshBasicMaterial({ color: 0xff3a5a });
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();

  constructor(private scene: THREE.Scene, world: World, private audio: AudioEngine, private fx: Effects, public diff: Difficulty) {
    this.nav = new NavGrid(world.half, world.colliders);
    this.boltGeo.rotateX(Math.PI / 2);
  }

  get aliveCount() {
    return this.robots.length;
  }

  spawn(spawn: THREE.Vector3, entry: THREE.Vector3) {
    const r = new Robot(this.diff.enemyHp, this.diff.enemySpeed);
    r.pos.copy(spawn).setY(0);
    r.entry.copy(entry).setY(0);
    r.yaw = Math.atan2(entry.x - spawn.x, entry.z - spawn.z);
    r.fireT = 1.2 + Math.random();
    r.group.position.copy(r.pos);
    r.group.rotation.y = r.yaw;
    this.scene.add(r.group, r.laser);
    this.robots.push(r);
    return r;
  }

  clear() {
    for (const r of this.robots) this.scene.remove(r.group, r.laser);
    for (const b of this.bolts) this.scene.remove(b.mesh);
    this.robots = [];
    this.bolts = [];
  }

  raycast(o: THREE.Vector3, d: THREE.Vector3, maxDist: number) {
    let best: { robot: Robot; dist: number; head: boolean } | null = null;
    for (const r of this.robots) {
      // quick reject
      const bx = r.pos.x - o.x;
      const bz = r.pos.z - o.z;
      if (bx * bx + bz * bz > (maxDist + 2) * (maxDist + 2)) continue;
      const parts: [number, number, boolean][] = [
        [1.78, 0.17, true],
        [1.3, 0.36, false],
        [0.95, 0.28, false],
        [0.55, 0.25, false],
      ];
      for (const [y, rad, head] of parts) {
        this.tmp.set(r.pos.x, r.pos.y + y, r.pos.z);
        const t = raySphere(o, d, this.tmp, rad);
        if (t >= 0 && t < maxDist && (!best || t < best.dist)) best = { robot: r, dist: t, head };
      }
    }
    return best;
  }

  damage(r: Robot, amount: number, point: THREE.Vector3, head: boolean) {
    r.hp -= amount * (head ? 2 : 1);
    r.flashT = 0.07;
    this.fx.hit(point, head ? 0xffffff : ROBOT_COLOR);
    if (r.hp <= 0) {
      this.kill(r);
      this.onKill(r, head);
      return true;
    }
    if (head || amount >= 60) this.stagger(r, head ? 0.35 : 0.5);
    return false;
  }

  stagger(r: Robot, t: number) {
    if (r.state === 'enter') return;
    r.state = 'stagger';
    r.stateT = -t;
    r.laser.visible = false;
  }

  private kill(r: Robot) {
    this.fx.explosion(this.tmp.copy(r.pos).setY(r.pos.y + 1.1), false, ROBOT_COLOR);
    this.audio.play('robotDie', { pos: r.pos, volume: 1, reverb: 0.4 });
    this.scene.remove(r.group, r.laser);
    this.robots = this.robots.filter((x) => x !== r);
  }

  private los(from: THREE.Vector3, to: THREE.Vector3, colliders: Collider[]) {
    const dir = this.tmp2.copy(to).sub(from);
    const dist = dir.length();
    dir.divideScalar(dist);
    for (const c of colliders) {
      if (c.playerOnly) continue;
      if (rayBox(from, dir, c, dist) >= 0) return false;
    }
    return true;
  }

  /** Pick a walkable spot near the player with line of sight. */
  private pickSpot(r: Robot, ctx: RobotContext, tgt: Target): THREE.Vector3 | null {
    const p = tgt.pos;
    const target = new THREE.Vector3(p.x, tgt.eyeY - 0.3, p.z);
    let best: THREE.Vector3 | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 7 + Math.random() * 10;
      const x = p.x + Math.cos(a) * d;
      const z = p.z + Math.sin(a) * d;
      if (!this.nav.walkableAt(x, z)) continue;
      if (!this.los(new THREE.Vector3(x, 1.7, z), target, ctx.colliders)) continue;
      const score = Math.hypot(x - r.pos.x, z - r.pos.z) + (this.robots.some((o) => o !== r && Math.hypot(o.pos.x - x, o.pos.z - z) < 3) ? 8 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = new THREE.Vector3(x, 0, z);
      }
    }
    return best;
  }

  private moveTowards(r: Robot, target: THREE.Vector3, speed: number, dt: number, colliders: Collider[]) {
    const dx = target.x - r.pos.x;
    const dz = target.z - r.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return d;
    const step = Math.min(d, speed * dt);
    r.pos.x += (dx / d) * step;
    r.pos.z += (dz / d) * step;
    r.walkPhase += step * 3.2;
    this.pushOut(r, colliders);
    return d;
  }

  private pushOut(r: Robot, colliders: Collider[]) {
    for (const c of colliders) {
      if (c.playerOnly || c.max.y < BLOCK_MIN_Y || c.min.y > BLOCK_MAX_Y) continue;
      const cx = Math.max(c.min.x, Math.min(r.pos.x, c.max.x));
      const cz = Math.max(c.min.z, Math.min(r.pos.z, c.max.z));
      const dx = r.pos.x - cx;
      const dz = r.pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < ROBOT_R * ROBOT_R && d2 > 1e-8) {
        const d = Math.sqrt(d2);
        r.pos.x += (dx / d) * (ROBOT_R - d);
        r.pos.z += (dz / d) * (ROBOT_R - d);
      }
    }
  }

  private faceTowards(r: Robot, x: number, z: number, dt: number, rate = 8) {
    const want = Math.atan2(x - r.pos.x, z - r.pos.z);
    let diff = want - r.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    r.yaw += diff * Math.min(1, dt * rate);
    return Math.abs(diff);
  }

  private fireBolt(r: Robot, ctx: RobotContext) {
    const from = r.parts.muzzle.getWorldPosition(new THREE.Vector3());
    const target = r.lockPoint.clone();
    const acc = this.diff.robotAccuracy;
    const miss = Math.random() > acc ? 0.7 + Math.random() * 0.9 : Math.random() * 0.18;
    const a = Math.random() * Math.PI * 2;
    target.x += Math.cos(a) * miss;
    target.y += (Math.random() - 0.4) * miss;
    target.z += Math.sin(a) * miss;
    const vel = target.sub(from).normalize().multiplyScalar(36);
    const mesh = new THREE.Mesh(this.boltGeo, this.boltMat);
    mesh.position.copy(from);
    mesh.lookAt(from.clone().add(vel));
    this.scene.add(mesh);
    this.bolts.push({ mesh, pos: from, vel, life: 2.2, dmg: 9 * this.diff.enemyDamage });
    this.onBolt(from.clone(), vel.clone());
    this.audio.play('boltZap', { pos: from, volume: 0.8, detune: 0.08 });
    this.fx.sparksAt(from, 0xff5a7a, 2);
    void ctx;
  }

  update(dt: number, ctx: RobotContext, time: number) {
    for (const r of [...this.robots]) {
      let tgt = ctx.targets[0];
      let bd = Infinity;
      for (const t of ctx.targets) {
        if (!t.alive) continue;
        const dd = t.pos.distanceToSquared(r.pos);
        if (dd < bd) {
          bd = dd;
          tgt = t;
        }
      }
      const p = tgt.pos;
      const chest = new THREE.Vector3(p.x, tgt.eyeY - 0.35, p.z);
      r.stateT += dt;
      r.fireT -= dt;
      r.losT -= dt;
      const head = this.tmp.set(r.pos.x, 1.7, r.pos.z);
      if (r.losT <= 0) {
        r.losT = 0.2;
        r.hasLos = this.los(head.clone(), chest, ctx.colliders);
      }
      const dist = Math.hypot(chest.x - r.pos.x, chest.z - r.pos.z);
      let moving = false;

      switch (r.state) {
        case 'enter': {
          moving = this.moveTowards(r, r.entry, r.speed, dt, []) > 0.2;
          this.faceTowards(r, r.entry.x, r.entry.z, dt);
          if (!moving) {
            r.state = 'advance';
            r.stateT = 0;
            r.repathT = 0;
          }
          break;
        }
        case 'advance': {
          if (r.hasLos && dist < 24 && dist > 4) {
            r.state = 'engage';
            r.stateT = 0;
            r.path = [];
            break;
          }
          r.repathT -= dt;
          if (r.repathT <= 0 || r.path.length === 0) {
            r.repathT = 1.2 + Math.random() * 0.5;
            const spot = this.pickSpot(r, ctx, tgt) ?? new THREE.Vector3(p.x, 0, p.z);
            r.path = this.nav.findPath(r.pos, spot) ?? [];
          }
          const next = r.path[0];
          if (next) {
            const d = this.moveTowards(r, next, r.speed, dt, ctx.colliders);
            this.faceTowards(r, next.x, next.z, dt);
            moving = true;
            if (d < 0.35) r.path.shift();
          }
          break;
        }
        case 'engage': {
          this.faceTowards(r, chest.x, chest.z, dt, 6);
          // strafe a little so they don't stand still
          const side = new THREE.Vector3(Math.cos(r.yaw), 0, -Math.sin(r.yaw)).multiplyScalar(r.strafeDir);
          const nx = r.pos.x + side.x * 0.8 * dt;
          const nz = r.pos.z + side.z * 0.8 * dt;
          if (this.nav.walkableAt(nx + side.x * 0.6, nz + side.z * 0.6)) {
            r.pos.x = nx;
            r.pos.z = nz;
            r.walkPhase += dt * 2;
            moving = true;
          } else r.strafeDir *= -1;
          if (Math.random() < dt * 0.3) r.strafeDir *= -1;
          if (!r.hasLos || dist > 26 || dist < 3.5) {
            r.state = 'advance';
            r.stateT = 0;
            r.repathT = 0;
            break;
          }
          if (r.fireT <= 0) {
            r.state = 'aim';
            r.stateT = 0;
            this.audio.play('laserCharge', { pos: r.pos, volume: 0.7 });
          }
          break;
        }
        case 'aim': {
          const aimTime = this.diff.robotAimTime;
          this.faceTowards(r, chest.x, chest.z, dt, 10);
          if (r.stateT < aimTime * 0.75) r.lockPoint.copy(chest); // tracks, then locks
          if (!r.hasLos) {
            r.state = 'advance';
            r.laser.visible = false;
            r.fireT = 0.6;
            break;
          }
          if (r.stateT >= aimTime) {
            r.state = 'fire';
            r.stateT = 0;
            r.burst = 3;
            r.burstT = 0;
          }
          break;
        }
        case 'fire': {
          r.burstT -= dt;
          if (r.burstT <= 0 && r.burst > 0) {
            this.fireBolt(r, ctx);
            r.burst--;
            r.burstT = 0.13;
          }
          if (r.burst <= 0 && r.burstT <= 0) {
            r.fireT = this.diff.robotFireInterval * (0.8 + Math.random() * 0.5);
            r.state = r.hasLos ? 'engage' : 'advance';
            r.stateT = 0;
          }
          break;
        }
        case 'stagger': {
          if (r.stateT >= 0) {
            r.state = 'advance';
            r.repathT = 0;
          }
          break;
        }
      }

      // separation
      for (const o of this.robots) {
        if (o === r) continue;
        const dx = r.pos.x - o.pos.x;
        const dz = r.pos.z - o.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 0.9 * 0.9 && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          r.pos.x += (dx / d) * (0.9 - d) * 0.5;
          r.pos.z += (dz / d) * (0.9 - d) * 0.5;
        }
      }

      this.animate(r, dt, time, moving, chest);
      if (moving) {
        r.stepT -= dt;
        if (r.stepT <= 0) {
          r.stepT = 0.38;
          this.audio.play('robotStep', { pos: r.pos, volume: 0.35, detune: 0.1 });
        }
      }
    }

    this.updateBolts(dt, ctx.targets, ctx.colliders, ctx.onPlayerHit);
  }

  /** Move bolts; with targets they can hit players (host), without they are visual only (clients). */
  updateBolts(dt: number, targets: Target[] | null, colliders: Collider[], onHit?: RobotContext['onPlayerHit']) {
    for (const b of [...this.bolts]) {
      b.life -= dt;
      const prev = b.pos.clone();
      b.pos.addScaledVector(b.vel, dt);
      b.mesh.position.copy(b.pos);
      let dead = b.life <= 0;
      if (targets && onHit && !dead) {
        for (const t of targets) {
          if (!t.alive) continue;
          const closest = closestSegSeg(prev, b.pos, new THREE.Vector3(t.pos.x, t.pos.y + 0.3, t.pos.z), new THREE.Vector3(t.pos.x, t.eyeY + 0.1, t.pos.z));
          if (closest < 0.42) {
            onHit(t.id, b.dmg, prev, b.vel.clone().normalize().multiplyScalar(2));
            dead = true;
            break;
          }
        }
      }
      if (!dead) {
        for (const c of colliders) {
          if (c.playerOnly) continue;
          const pt = b.pos;
          if (pt.x > c.min.x && pt.x < c.max.x && pt.y > c.min.y && pt.y < c.max.y && pt.z > c.min.z && pt.z < c.max.z) {
            dead = true;
            this.fx.sparksAt(prev, 0xff5a7a, 5);
            this.audio.play('boltHit', { pos: prev, volume: 0.5 });
            break;
          }
        }
        if (b.pos.y < 0) {
          dead = true;
          this.fx.sparksAt(prev, 0xff5a7a, 4);
        }
      }
      if (dead) {
        this.scene.remove(b.mesh);
        this.bolts.splice(this.bolts.indexOf(b), 1);
      } else if (Math.random() < 0.5) this.fx.trail(b.pos, 0xff3a5a, 0.18);
    }
  }

  /** Visual bolt announced by the host. */
  spawnVisualBolt(from: THREE.Vector3, vel: THREE.Vector3) {
    const mesh = new THREE.Mesh(this.boltGeo, this.boltMat);
    mesh.position.copy(from);
    mesh.lookAt(from.clone().add(vel));
    this.scene.add(mesh);
    this.bolts.push({ mesh, pos: from.clone(), vel: vel.clone(), life: 2.2, dmg: 0 });
    this.audio.play('boltZap', { pos: from, volume: 0.8, detune: 0.08 });
  }

  // ---------------------------------------------------------------- network
  snapshot(): number[][] {
    return this.robots.map((r) => [
      r.id,
      +r.pos.x.toFixed(2),
      +r.pos.z.toFixed(2),
      +r.yaw.toFixed(2),
      RSTATES.indexOf(r.state),
      +r.lockPoint.x.toFixed(2),
      +r.lockPoint.y.toFixed(2),
      +r.lockPoint.z.toFixed(2),
      +(r.hp / r.maxHp).toFixed(2),
      +r.parts.torso.rotation.x.toFixed(2),
    ]);
  }

  applySnapshot(list: number[][]) {
    const seen = new Set<number>();
    for (const e of list) {
      const id = e[0];
      seen.add(id);
      let r = this.robots.find((x) => x.id === id);
      if (!r) {
        const p = new THREE.Vector3(e[1], 0, e[2]);
        r = this.spawn(p, p);
        r.id = id;
        r.puppet = true;
        r.yaw = e[3];
      }
      r.netPos.set(e[1], 0, e[2]);
      r.netYaw = e[3];
      const ns = RSTATES[e[4]] ?? 'advance';
      if (ns !== r.state) r.stateT = 0;
      r.state = ns;
      r.lockPoint.set(e[5], e[6], e[7]);
      r.hp = e[8] * r.maxHp;
      r.netPitch = e[9];
    }
    for (const r of [...this.robots]) if (!seen.has(r.id)) this.remove(r);
  }

  updatePuppets(dt: number, time: number, colliders: Collider[]) {
    for (const r of this.robots) {
      r.stateT += dt;
      const before = r.pos.clone();
      r.pos.lerp(r.netPos, Math.min(1, dt * 10));
      let d = r.netYaw - r.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      r.yaw += d * Math.min(1, dt * 10);
      const moved = before.distanceTo(r.pos);
      if (moved > 0.002) r.walkPhase += moved * 3.2;
      const fakeChest = new THREE.Vector3(r.pos.x + Math.sin(r.yaw) * 10, 1.4 + Math.tan(-r.netPitch) * 10, r.pos.z + Math.cos(r.yaw) * 10);
      this.animate(r, dt, time, moved / Math.max(dt, 1e-3) > 0.4, fakeChest);
    }
    this.updateBolts(dt, null, colliders);
  }

  remove(r: Robot) {
    this.scene.remove(r.group, r.laser);
    this.robots = this.robots.filter((x) => x !== r);
  }

  killById(id: number) {
    const r = this.robots.find((x) => x.id === id);
    if (r) this.kill(r);
  }

  flash(r: Robot, point: THREE.Vector3, head: boolean) {
    r.flashT = 0.07;
    this.fx.hit(point, head ? 0xffffff : ROBOT_COLOR);
  }

  private animate(r: Robot, dt: number, time: number, moving: boolean, chest: THREE.Vector3) {
    const P = r.parts;
    r.group.position.copy(r.pos);
    r.group.rotation.y = r.yaw;
    const swing = moving ? Math.sin(r.walkPhase) * 0.55 : 0;
    P.legL.rotation.x = swing;
    P.legR.rotation.x = -swing;
    P.kneeL.rotation.x = moving ? Math.max(0, -Math.sin(r.walkPhase)) * 0.7 : 0;
    P.kneeR.rotation.x = moving ? Math.max(0, Math.sin(r.walkPhase)) * 0.7 : 0;
    P.hips.position.y = 0.95 + (moving ? Math.abs(Math.cos(r.walkPhase)) * 0.04 : Math.sin(time * 2) * 0.008);
    // torso pitches to aim at the player's height
    const muzzleY = r.pos.y + 1.4;
    const dist = Math.hypot(chest.x - r.pos.x, chest.z - r.pos.z) || 1;
    const pitch = Math.atan2(chest.y - muzzleY, dist);
    const aiming = r.state === 'aim' || r.state === 'fire' || r.state === 'engage';
    P.torso.rotation.x += ((aiming ? -pitch : 0) - P.torso.rotation.x) * Math.min(1, dt * 8);
    if (r.state === 'stagger') {
      P.torso.rotation.x = -0.35;
      P.torso.rotation.z = Math.sin(time * 30) * 0.08;
    } else P.torso.rotation.z = 0;
    // laser sight during aim
    if (r.state === 'aim') {
      const from = P.muzzle.getWorldPosition(new THREE.Vector3());
      const to = r.lockPoint;
      r.laser.position.copy(from);
      r.laser.lookAt(to);
      r.laser.scale.set(1, 1, from.distanceTo(to));
      r.laser.visible = true;
      const k = r.stateT / this.diff.robotAimTime;
      r.laserMat.opacity = k > 0.75 ? (Math.sin(time * 60) > 0 ? 1 : 0.4) : 0.35 + k * 0.5;
      P.core.emissiveIntensity = 3 + k * 6;
    } else {
      r.laser.visible = false;
      P.core.emissiveIntensity = r.state === 'fire' ? 9 : 3;
    }
    if (r.flashT > 0) {
      r.flashT -= dt;
      P.armor.emissiveIntensity = 1.5;
    } else P.armor.emissiveIntensity = 0;
    P.visor.emissiveIntensity = r.state === 'stagger' ? (Math.random() < 0.5 ? 0.5 : 4) : 4;
  }

  /** Robots currently aiming (for off-screen warnings). */
  threats() {
    return this.robots.filter((r) => r.state === 'aim');
  }

  /** Damage everything in a radius (grenades). */
  blast(center: THREE.Vector3, radius: number, maxDmg: number) {
    for (const r of [...this.robots]) {
      const d = Math.hypot(r.pos.x - center.x, r.pos.y + 1 - center.y, r.pos.z - center.z);
      if (d > radius) continue;
      const dmg = maxDmg * (1 - d / radius) ** 0.7;
      const killed = this.damage(r, dmg, r.pos.clone().setY(1.2), false);
      if (!killed) this.stagger(r, 0.8);
    }
  }
}

function closestSegSeg(p1: THREE.Vector3, q1: THREE.Vector3, p2: THREE.Vector3, q2: THREE.Vector3) {
  const d1 = q1.clone().sub(p1);
  const d2 = q2.clone().sub(p2);
  const r = p1.clone().sub(p2);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);
  let s = 0;
  let t = 0;
  if (a <= 1e-8 && e <= 1e-8) return p1.distanceTo(p2);
  if (a <= 1e-8) t = THREE.MathUtils.clamp(f / e, 0, 1);
  else {
    const c = d1.dot(r);
    if (e <= 1e-8) s = THREE.MathUtils.clamp(-c / a, 0, 1);
    else {
      const b = d1.dot(d2);
      const denom = a * e - b * b;
      s = denom !== 0 ? THREE.MathUtils.clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = THREE.MathUtils.clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = THREE.MathUtils.clamp((b - c) / a, 0, 1);
      }
    }
  }
  const c1 = p1.clone().addScaledVector(d1, s);
  const c2 = p2.clone().addScaledVector(d2, t);
  return c1.distanceTo(c2);
}
