import * as THREE from 'three';
import { Collider, rayBox, raySphere, sphereBoxPush } from './physics';
import { AudioEngine, HumHandle } from './Audio';
import { Effects } from './Effects';
import type { Difficulty } from './difficulty';
import { flareTexture } from './textures';

const FLARE = flareTexture();
function glowSprite(color: number, size: number) {
  const m = new THREE.SpriteMaterial({ map: FLARE, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: 0.85 });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(size);
  return s;
}

export type DroneType = 'rusher' | 'heavy';
type State = 'enter' | 'chase' | 'recoil' | 'stalk' | 'windup' | 'charge' | 'recover' | 'dead';
const STATES: State[] = ['enter', 'chase', 'recoil', 'stalk', 'windup', 'charge', 'recover', 'dead'];
function angleDiff(a: number, b: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export const RUSHER_COLOR = 0xff2a4a;
export const HEAVY_COLOR = 0xffa21a;

export interface Target {
  id: string;
  pos: THREE.Vector3; // feet
  eyeY: number;
  alive: boolean;
}

export interface EnemyContext {
  targets: Target[];
  colliders: Collider[];
  wave: number; // 1-based
  onPlayerHit: (targetId: string, damage: number, from: THREE.Vector3, knock: THREE.Vector3) => void;
}

// Shared geometry
const G = {
  core: new THREE.IcosahedronGeometry(0.27, 1),
  band: new THREE.TorusGeometry(0.33, 0.045, 8, 24),
  eye: new THREE.SphereGeometry(0.09, 12, 8),
  fin: new THREE.BoxGeometry(0.42, 0.04, 0.16),
  hBody: new THREE.BoxGeometry(1.15, 0.45, 1.0),
  hTop: new THREE.BoxGeometry(0.7, 0.22, 0.6),
  hArm: new THREE.BoxGeometry(0.9, 0.07, 0.1),
  hRotor: new THREE.CylinderGeometry(0.34, 0.34, 0.02, 20),
  hEye: new THREE.SphereGeometry(0.17, 16, 12),
  hStripe: new THREE.BoxGeometry(1.17, 0.07, 1.02),
  hRam: new THREE.ConeGeometry(0.16, 0.35, 8),
};

let nextId = 1;

export class Drone {
  id = nextId++;
  group = new THREE.Group();
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  hp: number;
  maxHp: number;
  radius: number; // collision
  hitRadius: number; // generous for shooting
  state: State = 'enter';
  stateT = 0;
  cooldown = 1.2;
  flashT = 0;
  phase = Math.random() * 10;
  chargeDir = new THREE.Vector3();
  chargeHit = false;
  chargeTime = 0;
  recoverDur = 2;
  hum: HumHandle | null = null;
  bodyMat: THREE.MeshStandardMaterial;
  glowMat: THREE.MeshStandardMaterial;
  eyeMat: THREE.MeshStandardMaterial;
  rotors: THREE.Mesh[] = [];
  trailT = 0;
  entry = new THREE.Vector3();
  speed: number;
  glow: THREE.Sprite;
  puppet = false;
  netPos = new THREE.Vector3();
  netRot = new THREE.Euler();

  constructor(public type: DroneType, wave: number, diff: Difficulty) {
    if (type === 'rusher') {
      this.hp = this.maxHp = 60 * diff.enemyHp;
      this.radius = 0.42;
      this.hitRadius = 0.55;
      this.speed = (8.2 + wave * 0.45) * diff.enemySpeed;
      this.bodyMat = new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.8, roughness: 0.3, emissive: 0x000000 });
      this.glowMat = new THREE.MeshStandardMaterial({ color: 0x220008, emissive: RUSHER_COLOR, emissiveIntensity: 3.2 });
      this.eyeMat = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xffd0d0, emissiveIntensity: 5 });
      const core = new THREE.Mesh(G.core, this.bodyMat);
      const band = new THREE.Mesh(G.band, this.glowMat);
      band.rotation.y = Math.PI / 2;
      const band2 = new THREE.Mesh(G.band, this.glowMat);
      band2.rotation.x = Math.PI / 2;
      band2.scale.setScalar(0.85);
      const eye = new THREE.Mesh(G.eye, this.eyeMat);
      eye.position.z = 0.24;
      const finL = new THREE.Mesh(G.fin, this.bodyMat);
      finL.position.x = -0.38;
      const finR = finL.clone();
      finR.position.x = 0.38;
      this.group.add(core, band, band2, eye, finL, finR);
      this.glow = glowSprite(RUSHER_COLOR, 1.6);
      this.group.add(this.glow);
      this.rotors.push(band2);
    } else {
      this.hp = this.maxHp = 260 * diff.enemyHp;
      this.radius = 0.8;
      this.hitRadius = 0.95;
      this.speed = (4.4 + wave * 0.2) * diff.enemySpeed;
      this.bodyMat = new THREE.MeshStandardMaterial({ color: 0x3a3f46, metalness: 0.75, roughness: 0.35, emissive: HEAVY_COLOR, emissiveIntensity: 0 });
      this.glowMat = new THREE.MeshStandardMaterial({ color: 0x331f00, emissive: HEAVY_COLOR, emissiveIntensity: 2.2 });
      this.eyeMat = new THREE.MeshStandardMaterial({ color: 0x221100, emissive: 0xffc860, emissiveIntensity: 4 });
      const body = new THREE.Mesh(G.hBody, this.bodyMat);
      const top = new THREE.Mesh(G.hTop, this.bodyMat);
      top.position.y = 0.32;
      const stripe = new THREE.Mesh(G.hStripe, this.glowMat);
      stripe.position.y = -0.1;
      const eye = new THREE.Mesh(G.hEye, this.eyeMat);
      eye.position.set(0, 0.02, 0.5);
      const ram = new THREE.Mesh(G.hRam, this.bodyMat);
      ram.rotation.x = Math.PI / 2;
      ram.position.set(0, -0.15, 0.62);
      this.group.add(body, top, stripe, eye, ram);
      this.glow = glowSprite(HEAVY_COLOR, 2.6);
      this.glow.position.y = 0.05;
      this.group.add(this.glow);
      const rotorMat = new THREE.MeshBasicMaterial({ color: 0x9aa4ae, transparent: true, opacity: 0.35, depthWrite: false });
      for (const [x, z] of [
        [-0.75, -0.6],
        [0.75, -0.6],
        [-0.75, 0.6],
        [0.75, 0.6],
      ]) {
        const arm = new THREE.Mesh(G.hArm, this.bodyMat);
        arm.position.set(x * 0.6, 0.18, z * 0.6);
        arm.rotation.y = Math.atan2(z, x) * -1;
        const rotor = new THREE.Mesh(G.hRotor, rotorMat);
        rotor.position.set(x, 0.24, z);
        this.group.add(arm, rotor);
        this.rotors.push(rotor);
      }
    }
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !(o as THREE.Sprite).isSprite) (o as THREE.Mesh).castShadow = true;
    });
  }

  get recovering() {
    return this.state === 'recover';
  }
}

export class EnemyManager {
  drones: Drone[] = [];
  onKill: (d: Drone, counter: boolean) => void = () => {};
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();

  constructor(private scene: THREE.Scene, private audio: AudioEngine, private fx: Effects, public diff: Difficulty, private half: number) {}

  get aliveCount() {
    return this.drones.length;
  }

  spawn(type: DroneType, at: THREE.Vector3, entry: THREE.Vector3, wave: number, id?: number) {
    const d = new Drone(type, wave, this.diff);
    if (id !== undefined) d.id = id;
    d.pos.copy(at);
    d.entry.copy(entry);
    d.group.position.copy(at);
    this.scene.add(d.group);
    d.hum = type === 'rusher' ? this.audio.createHum(165 + Math.random() * 20, 'sawtooth', 0.05) : this.audio.createHum(68, 'sawtooth', 0.09);
    this.drones.push(d);
    return d;
  }

  clear() {
    for (const d of this.drones) {
      this.scene.remove(d.group);
      this.audio.stopHum(d.hum);
    }
    this.drones = [];
  }

  /** Closest drone hit by the ray. */
  raycast(o: THREE.Vector3, dir: THREE.Vector3, maxDist: number) {
    let best: Drone | null = null;
    let bestT = maxDist;
    for (const d of this.drones) {
      const t = raySphere(o, dir, d.pos, d.hitRadius);
      if (t >= 0 && t < bestT) {
        bestT = t;
        best = d;
      }
    }
    return best ? { drone: best, dist: bestT } : null;
  }

  damage(d: Drone, amount: number, point: THREE.Vector3) {
    const mult = d.type === 'heavy' && d.recovering ? 2 : 1;
    d.hp -= amount * mult;
    d.flashT = 0.07;
    // shove for feedback
    if (d.type === 'rusher') d.vel.multiplyScalar(0.6);
    this.fx.hit(point, d.type === 'rusher' ? RUSHER_COLOR : HEAVY_COLOR);
    if (d.hp <= 0) {
      const counter = d.type === 'heavy' && d.recovering;
      this.kill(d);
      this.onKill(d, counter);
      return true;
    }
    return false;
  }

  private kill(d: Drone) {
    d.state = 'dead';
    this.fx.explosion(d.pos, d.type === 'heavy', d.type === 'rusher' ? RUSHER_COLOR : HEAVY_COLOR);
    this.audio.play(d.type === 'heavy' ? 'heavyKill' : 'kill', { pos: d.pos, volume: 1, reverb: 0.5, detune: 0.05 });
    this.audio.stopHum(d.hum);
    this.scene.remove(d.group);
    this.drones = this.drones.filter((x) => x !== d);
  }

  private losClear(from: THREE.Vector3, to: THREE.Vector3, colliders: Collider[]) {
    const dir = this.tmp2.copy(to).sub(from);
    const dist = dir.length();
    dir.divideScalar(dist);
    for (const c of colliders) {
      if (c.playerOnly) continue;
      const t = rayBox(from, dir, c, dist);
      if (t >= 0) return false;
    }
    return true;
  }

  private avoidAltitude(d: Drone, desiredY: number, colliders: Collider[]) {
    // look ahead along horizontal velocity; climb over anything in the way
    const vx = d.vel.x;
    const vz = d.vel.z;
    const hs = Math.hypot(vx, vz) || 1;
    const ax = d.pos.x + (vx / hs) * (d.radius + 1.6);
    const az = d.pos.z + (vz / hs) * (d.radius + 1.6);
    let y = desiredY;
    for (const c of colliders) {
      if (c.playerOnly) continue;
      const pad = d.radius + 0.2;
      for (const [px, pz] of [
        [ax, az],
        [d.pos.x, d.pos.z],
      ]) {
        if (px > c.min.x - pad && px < c.max.x + pad && pz > c.min.z - pad && pz < c.max.z + pad) {
          if (c.max.y + d.radius + 0.35 > y && c.max.y < 7) y = c.max.y + d.radius + 0.35;
        }
      }
    }
    return y;
  }

  private pickTarget(pos: THREE.Vector3, targets: Target[]) {
    let best: Target | null = null;
    let bd = Infinity;
    for (const t of targets) {
      if (!t.alive) continue;
      const d = t.pos.distanceToSquared(pos);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    return best ?? targets[0];
  }

  update(dt: number, ctx: EnemyContext, time: number) {
    for (const d of [...this.drones]) {
      const tgt = this.pickTarget(d.pos, ctx.targets);
      const p = tgt.pos;
      const chest = this.tmp.set(p.x, tgt.eyeY - 0.4, p.z);
      d.stateT += dt;
      d.cooldown -= dt;
      const toP = new THREE.Vector3().subVectors(chest, d.pos);
      const dist = toP.length();
      const dirP = toP.clone().divideScalar(Math.max(dist, 0.001));
      let desired = new THREE.Vector3();
      let accel = 14;
      let desiredY = d.pos.y;
      let collide = true;

      if (d.state === 'enter') {
        const toE = new THREE.Vector3().subVectors(d.entry, d.pos);
        if (toE.length() < 1.2) {
          d.state = d.type === 'rusher' ? 'chase' : 'stalk';
          d.stateT = 0;
        } else {
          desired.copy(toE.normalize()).multiplyScalar(d.type === 'rusher' ? 10 : 6);
          desiredY = d.entry.y;
          accel = 30;
        }
      }

      if (d.type === 'rusher') {
        if (d.state === 'chase') {
          // weave sideways while far away so it's not a trivial shot, straight in when close
          const side = new THREE.Vector3(-dirP.z, 0, dirP.x);
          const weave = dist > 6 ? Math.sin(time * 3.2 + d.phase) * 0.55 : 0;
          desired.copy(dirP).addScaledVector(side, weave).normalize().multiplyScalar(d.speed);
          desiredY = chest.y + 0.2 + Math.sin(time * 4 + d.phase) * 0.25;
          accel = 16;
          if (dist < d.radius + 0.55) {
            ctx.onPlayerHit(tgt.id, 10 * this.diff.enemyDamage, d.pos.clone(), dirP.clone().multiplyScalar(4));
            d.state = 'recoil';
            d.stateT = 0;
            d.vel.copy(dirP).multiplyScalar(-9).setY(3);
            this.fx.sparksAt(d.pos, RUSHER_COLOR, 8);
          }
        } else if (d.state === 'recoil') {
          desired.set(0, 0, 0);
          desiredY = chest.y + 1;
          accel = 6;
          if (d.stateT > 0.8) {
            d.state = 'chase';
            d.stateT = 0;
          }
        }
      } else {
        // heavy drone
        if (d.state === 'stalk') {
          const flat = new THREE.Vector3(dirP.x, 0, dirP.z).normalize();
          const hdist = Math.hypot(toP.x, toP.z);
          const keep = 10;
          const side = new THREE.Vector3(-flat.z, 0, flat.x).multiplyScalar(Math.sin(time * 0.7 + d.phase) * 0.6);
          if (hdist > keep + 2) desired.copy(flat).add(side).normalize().multiplyScalar(d.speed);
          else if (hdist < keep - 3) desired.copy(flat).multiplyScalar(-d.speed * 0.5).add(side);
          else desired.copy(side).multiplyScalar(d.speed);
          desiredY = p.y + 1.5;
          accel = 8;
          if (d.cooldown <= 0 && hdist < 17 && d.stateT > 0.6 && this.losClear(d.pos, chest, ctx.colliders)) {
            d.state = 'windup';
            d.stateT = 0;
            this.audio.play('windup', { pos: d.pos, volume: 0.9 });
          }
        } else if (d.state === 'windup') {
          const dur = Math.max(0.65, 1.1 - ctx.wave * 0.04 + this.diff.heavyWindup);
          desired.set(0, 0, 0);
          desiredY = d.pos.y;
          accel = 10;
          // tracks for most of the windup, then locks — so a sidestep at the last moment works
          if (d.stateT < dur * 0.7) d.chargeDir.copy(dirP);
          if (d.stateT >= dur) {
            d.state = 'charge';
            d.stateT = 0;
            d.chargeHit = false;
            d.chargeTime = Math.min(1.5, (dist + 7) / 23);
            d.vel.copy(d.chargeDir).multiplyScalar(23);
            this.audio.play('charge', { pos: d.pos, volume: 1 });
          }
        } else if (d.state === 'charge') {
          collide = false; // handled manually below
          d.vel.copy(d.chargeDir).multiplyScalar(23);
          if (!d.chargeHit && dist < d.radius + 0.5) {
            d.chargeHit = true;
            ctx.onPlayerHit(tgt.id, 28 * this.diff.enemyDamage, d.pos.clone(), d.chargeDir.clone().multiplyScalar(9).setY(4));
          }
          if (d.stateT > d.chargeTime || d.pos.y < 0.5) this.enterRecover(d, 2.2);
        } else if (d.state === 'recover') {
          desired.set(0, 0, 0);
          desiredY = 1.1;
          accel = 3;
          if (Math.random() < dt * 14) this.fx.sparksAt(this.tmp2.copy(d.pos).add(new THREE.Vector3(0, 0.3, 0)), 0x9fd8ff, 2);
          if (d.stateT > d.recoverDur) {
            d.state = 'stalk';
            d.stateT = 0;
            d.cooldown = 1.6;
          }
        }
      }

      // steer
      if (d.state !== 'charge' && d.state !== 'recoil') {
        if (d.state !== 'enter' && d.state !== 'windup') desiredY = this.avoidAltitude(d, desiredY, ctx.colliders);
        desired.y = Math.max(-6, Math.min(6, (desiredY - d.pos.y) * 4));
        const dv = desired.sub(d.vel);
        const max = accel * dt;
        if (dv.length() > max) dv.setLength(max);
        d.vel.add(dv);
      } else if (d.state === 'recoil') {
        d.vel.multiplyScalar(Math.max(0, 1 - dt * 3));
        d.vel.y += ((chest.y + 1 - d.pos.y) * 3 - d.vel.y) * dt * 3;
      }

      d.pos.addScaledVector(d.vel, dt);
      if (d.pos.y < 0.5) {
        d.pos.y = 0.5;
        if (d.vel.y < 0) d.vel.y = 0;
      }

      // collisions with world
      let bumped = false;
      for (const c of ctx.colliders) {
        if (c.playerOnly) continue;
        if (sphereBoxPush(d.pos, d.radius, c)) bumped = true;
      }
      if (d.state === 'charge' && bumped) {
        this.audio.play('clang', { pos: d.pos, volume: 1, reverb: 0.4 });
        this.fx.sparksAt(d.pos, 0xffd080, 20);
        d.vel.multiplyScalar(-0.15);
        this.enterRecover(d, 3.0); // slammed into something: longer stun
      }
      void collide;
      // stay inside the arena once in
      if (d.state !== 'enter') {
        const lim = this.half - 0.8;
        d.pos.x = Math.max(-lim, Math.min(lim, d.pos.x));
        d.pos.z = Math.max(-lim, Math.min(lim, d.pos.z));
        d.pos.y = Math.min(d.pos.y, 8);
      }

      // separation
      for (const o of this.drones) {
        if (o === d) continue;
        const dx = d.pos.x - o.pos.x;
        const dy = d.pos.y - o.pos.y;
        const dz = d.pos.z - o.pos.z;
        const min = d.radius + o.radius + 0.2;
        const dd = dx * dx + dy * dy + dz * dz;
        if (dd < min * min && dd > 1e-6) {
          const k = ((min - Math.sqrt(dd)) / Math.sqrt(dd)) * 0.5;
          d.pos.x += dx * k;
          d.pos.y += dy * k;
          d.pos.z += dz * k;
        }
      }

      this.animate(d, dt, time, chest);
      this.audio.updateHum(d.hum, d.pos, 0.8 + Math.min(1.2, d.vel.length() / 12));
    }
  }

  private enterRecover(d: Drone, duration: number) {
    d.state = 'recover';
    d.stateT = 0;
    d.recoverDur = duration;
    d.vel.multiplyScalar(0.2);
  }

  private animate(d: Drone, dt: number, time: number, chest: THREE.Vector3) {
    const g = d.group;
    g.position.copy(d.pos);
    if (d.state === 'charge') g.lookAt(this.tmp2.copy(d.pos).add(d.chargeDir));
    else if (d.state !== 'recover') {
      const look = this.tmp2.copy(chest);
      const m = new THREE.Matrix4().lookAt(look, d.pos, new THREE.Vector3(0, 1, 0));
      const q = new THREE.Quaternion().setFromRotationMatrix(m);
      g.quaternion.slerp(q, Math.min(1, dt * (d.type === 'rusher' ? 12 : 5)));
    } else {
      // dazed wobble
      g.rotation.z = Math.sin(time * 9) * 0.35;
      g.rotation.x = 0.25 + Math.sin(time * 6) * 0.15;
    }
    this.animateVisual(d, dt, time);
  }

  /** Rotors, glows, trails and flashes (shared by host simulation and client puppets). */
  private animateVisual(d: Drone, dt: number, time: number) {
    const g = d.group;
    if (d.type === 'rusher') {
      g.position.y += Math.sin(time * 9 + d.phase) * 0.03;
      for (const r of d.rotors) r.rotation.z += dt * 18;
      d.trailT -= dt;
      if (d.trailT <= 0 && d.state !== 'enter') {
        d.trailT = 0.035;
        this.fx.trail(d.pos, RUSHER_COLOR, 0.22);
      }
    } else {
      for (const r of d.rotors) r.rotation.y += dt * 40;
      // amber flashing tells you a charge is coming, faster as it nears
      let e = 0;
      let glow = 2.2;
      let eye = 4;
      if (d.state === 'windup') {
        const f = 6 + d.stateT * 22;
        e = Math.sin(d.stateT * f) > 0 ? 2.4 : 0.15;
        glow = 7;
        eye = 10;
        g.scale.setScalar(1 + Math.sin(d.stateT * 40) * 0.03);
      } else if (d.state === 'charge') {
        e = 1.6;
        glow = 8;
        eye = 12;
        d.trailT -= dt;
        if (d.trailT <= 0) {
          d.trailT = 0.02;
          this.fx.trail(d.pos, HEAVY_COLOR, 0.5);
        }
      } else if (d.state === 'recover') {
        glow = 0.3;
        eye = Math.random() < 0.3 ? 2 : 0.2; // sputtering = vulnerable
        g.scale.setScalar(1);
      } else g.scale.setScalar(1);
      d.bodyMat.emissive.setHex(HEAVY_COLOR);
      d.bodyMat.emissiveIntensity = e;
      const gm = d.glow.material as THREE.SpriteMaterial;
      gm.opacity = d.state === 'recover' ? 0.15 : d.state === 'windup' ? (e > 1 ? 1 : 0.3) : 0.75;
      d.glow.scale.setScalar(d.state === 'windup' && e > 1 ? 4.2 : d.state === 'charge' ? 3.6 : 2.6);
      d.glowMat.emissiveIntensity = glow;
      d.eyeMat.emissiveIntensity = eye;
    }
    // white hit flash
    if (d.flashT > 0) {
      d.flashT -= dt;
      d.bodyMat.emissive.setHex(0xffffff);
      d.bodyMat.emissiveIntensity = 3;
    } else if (d.type === 'rusher') {
      d.bodyMat.emissiveIntensity = 0;
    }
  }

  // ---------------------------------------------------------------- network
  /** Compact state for co-op clients: [id, type, x, y, z, rx, ry, rz, state, hpFrac] */
  snapshot(): (number | string)[][] {
    return this.drones.map((d) => [
      d.id,
      d.type === 'rusher' ? 0 : 1,
      +d.pos.x.toFixed(2),
      +d.pos.y.toFixed(2),
      +d.pos.z.toFixed(2),
      +d.group.rotation.x.toFixed(2),
      +d.group.rotation.y.toFixed(2),
      +d.group.rotation.z.toFixed(2),
      STATES.indexOf(d.state),
      +(d.hp / d.maxHp).toFixed(2),
    ]);
  }

  /** Client side: mirror the host's drones (create / move / remove). */
  applySnapshot(list: (number | string)[][]) {
    const seen = new Set<number>();
    for (const e of list) {
      const id = e[0] as number;
      seen.add(id);
      let d = this.drones.find((x) => x.id === id);
      if (!d) {
        const p = new THREE.Vector3(e[2] as number, e[3] as number, e[4] as number);
        d = this.spawn(e[1] === 0 ? 'rusher' : 'heavy', p, p, 1, id);
        d.puppet = true;
      }
      d.netPos.set(e[2] as number, e[3] as number, e[4] as number);
      d.netRot.set(e[5] as number, e[6] as number, e[7] as number);
      const ns = STATES[e[8] as number] ?? 'chase';
      if (ns !== d.state) d.stateT = 0;
      d.state = ns;
      d.hp = (e[9] as number) * d.maxHp;
    }
    for (const d of [...this.drones]) if (!seen.has(d.id)) this.remove(d);
  }

  /** Client side: interpolate puppets and animate them. */
  updatePuppets(dt: number, time: number) {
    for (const d of this.drones) {
      d.stateT += dt;
      d.pos.lerp(d.netPos, Math.min(1, dt * 12));
      const g = d.group;
      g.position.copy(d.pos);
      g.rotation.x += (d.netRot.x - g.rotation.x) * Math.min(1, dt * 12);
      g.rotation.y += angleDiff(g.rotation.y, d.netRot.y) * Math.min(1, dt * 12);
      g.rotation.z += (d.netRot.z - g.rotation.z) * Math.min(1, dt * 12);
      this.animateVisual(d, dt, time);
      this.audio.updateHum(d.hum, d.pos, 1.2);
    }
  }

  /** Remove without effects (used when the host says it's gone). */
  remove(d: Drone) {
    this.audio.stopHum(d.hum);
    this.scene.remove(d.group);
    this.drones = this.drones.filter((x) => x !== d);
  }

  /** Effects + removal for a kill announced by the host. */
  killById(id: number) {
    const d = this.drones.find((x) => x.id === id);
    if (d) this.kill(d);
  }

  /** Client-side hit feedback without changing authoritative hp. */
  flash(d: Drone, point: THREE.Vector3) {
    d.flashT = 0.07;
    this.fx.hit(point, d.type === 'rusher' ? RUSHER_COLOR : HEAVY_COLOR);
  }

  /** Grenade blast: damage + knock back everything in the radius. */
  blast(center: THREE.Vector3, radius: number, maxDmg: number) {
    for (const d of [...this.drones]) {
      const dist = d.pos.distanceTo(center);
      if (dist > radius) continue;
      const dmg = maxDmg * (1 - dist / radius) ** 0.7;
      const push = d.pos.clone().sub(center).normalize().multiplyScalar(14 * (1 - dist / radius));
      d.vel.add(push);
      if (d.type === 'heavy' && d.state !== 'recover') {
        d.state = 'recover';
        d.stateT = 0;
        d.recoverDur = 2.0;
      }
      this.damage(d, dmg, d.pos.clone());
    }
  }

  /** Heavy drones currently winding up (for off-screen warnings). */
  threats() {
    return this.drones.filter((d) => d.type === 'heavy' && (d.state === 'windup' || d.state === 'charge'));
  }
}
