// Your vehicle in battles: press V to call it beside you, V or E to get in and out.
// Arcade driving on the height field (quad) or the water (boat). Others see it through
// your player state; ramming people or animals hurts them.
import * as THREE from 'three';
import type { Game } from '../Game';
import type { Input } from '../Input';
import { VEHICLES, VEHICLE_COOLDOWN, type VehicleId } from '../extras';
import { buildBoat, buildQuad } from './extrasModels';

export interface VehicleState {
  kind: VehicleId;
  group: THREE.Group;
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
  pitch: number;
  roll: number;
}

const FWD = new THREE.Vector3();

export function vehicleModel(kind: VehicleId) {
  return kind === 'boat' ? buildBoat() : buildQuad();
}

export class Vehicles {
  mine: VehicleState | null = null;
  driving = false;
  cooldown = 0;
  private rammed = new Map<string, number>();
  private engineT = 0;
  constructor(private g: Game) {}

  /** Which vehicles this profile owns. */
  owned(): VehicleId[] {
    return (this.g.profile?.owned ?? []).filter((i) => i.startsWith('veh-')).map((i) => i.slice(4) as VehicleId);
  }

  private water() {
    return this.g.battle?.field.water;
  }

  /** V: call your vehicle (boat if you're near water and own one), or get in/out. */
  toggle(): string {
    const g = this.g;
    if (this.driving) return this.exit();
    const own = this.owned();
    if (!own.length) return 'Buy a vehicle in the store (GARAGE)';
    if (this.mine && this.mine.pos.distanceTo(g.player.pos) < 4) return this.enter();
    if (this.cooldown > 0) return `Vehicle ready in ${Math.ceil(this.cooldown)}s`;
    // pick: a boat if you're standing near water and own one, else the quad (or whatever you have)
    const w = this.water();
    const nearWater = w !== undefined && this.waterNear(g.player.pos, w);
    const kind: VehicleId = nearWater && own.includes('boat') ? 'boat' : own.includes('quad') ? 'quad' : own[0];
    this.spawn(kind);
    return `${VEHICLES[kind].name} ready: V to get in`;
  }

  private waterNear(p: THREE.Vector3, w: number) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 6)
      for (const d of [3, 6, 10]) if (this.g.world.heightAt(p.x + Math.cos(a) * d, p.z + Math.sin(a) * d) < w - 0.4) return true;
    return false;
  }

  spawn(kind: VehicleId) {
    const g = this.g;
    this.remove();
    const fwd = FWD.set(-Math.sin(g.player.yaw), 0, -Math.cos(g.player.yaw));
    const pos = g.player.pos.clone().addScaledVector(fwd, 3);
    const w = this.water();
    if (kind === 'boat' && w !== undefined) {
      // put the boat on the nearest water
      let best: THREE.Vector3 | null = null;
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 12)
        for (const d of [3, 5, 8, 12]) {
          const x = g.player.pos.x + Math.cos(a) * d;
          const z = g.player.pos.z + Math.sin(a) * d;
          if (g.world.heightAt(x, z) < w - 0.6 && (!best || d < best.distanceTo(g.player.pos))) best = new THREE.Vector3(x, w, z);
        }
      if (best) pos.copy(best);
    }
    pos.y = this.groundAt(kind, pos.x, pos.z);
    const group = vehicleModel(kind);
    g.scene.add(group);
    this.mine = { kind, group, pos, yaw: g.player.yaw, speed: 0, pitch: 0, roll: 0 };
    this.cooldown = VEHICLE_COOLDOWN;
    this.place();
    g.audio.play('pickupAmmo', { volume: 0.7 });
  }

  enter() {
    if (!this.mine) return '';
    this.driving = true;
    this.g.player.vel.set(0, 0, 0);
    return 'W/S drive · A/D steer · Space brake · V to get out';
  }

  exit() {
    const g = this.g;
    this.driving = false;
    if (this.mine) {
      const side = new THREE.Vector3(Math.cos(this.mine.yaw), 0, -Math.sin(this.mine.yaw));
      const p = this.mine.pos.clone().addScaledVector(side, 1.6);
      p.y = Math.max(g.world.heightAt(p.x, p.z), this.water() ?? -Infinity) + 0.1;
      g.player.pos.copy(p);
      g.player.vel.set(this.mine.speed * -Math.sin(this.mine.yaw) * 0.3, 2, this.mine.speed * -Math.cos(this.mine.yaw) * 0.3);
      this.mine.speed = 0;
    }
    return '';
  }

  remove() {
    if (this.mine) this.g.scene.remove(this.mine.group);
    this.mine = null;
    this.driving = false;
  }

  /** New map: the old world (and the vehicle in it) is gone. */
  reset() {
    this.mine = null;
    this.driving = false;
    this.cooldown = 0;
  }

  private groundAt(kind: VehicleId, x: number, z: number) {
    const h = this.g.world.heightAt(x, z);
    const w = this.water();
    if (kind === 'boat' && w !== undefined) return Math.max(h, w - 0.15);
    return h;
  }

  /** Each frame (driving or parked). */
  update(dt: number) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    for (const [id, t] of this.rammed) if (t - dt <= 0) this.rammed.delete(id);
    else this.rammed.set(id, t - dt);
    if (this.mine && !this.driving) {
      // parked: settle and coast to a stop
      const v = this.mine;
      v.speed *= Math.max(0, 1 - dt * 2);
      if (Math.abs(v.speed) > 0.05) this.move(v, dt);
      this.place();
    }
    if (this.mine && this.g.dead) this.driving = false;
  }

  /** Driving: replaces the walking controller for this frame. */
  drive(dt: number, inp: Input) {
    const g = this.g;
    const v = this.mine;
    if (!v) return (this.driving = false);
    const spec = VEHICLES[v.kind];
    const w = this.water();
    const ground = g.world.heightAt(v.pos.x, v.pos.z);
    const inWater = w !== undefined && ground < w - 0.4;
    // the wrong surface slows you right down
    const top = (v.kind === 'boat' ? (inWater ? spec.top : 4) : inWater ? 3.5 : spec.top) * (g.battle?.isWading ? 1 : 1);
    const thr = (inp.down('KeyW') ? 1 : 0) - (inp.down('KeyS') ? 1 : 0);
    const steer = (inp.down('KeyA') ? 1 : 0) - (inp.down('KeyD') ? 1 : 0);
    if (thr) v.speed += thr * spec.accel * dt * (thr < 0 && v.speed > 0 ? 2 : 1);
    else v.speed *= Math.max(0, 1 - dt * 0.9);
    if (inp.down('Space')) v.speed *= Math.max(0, 1 - dt * 4);
    v.speed = THREE.MathUtils.clamp(v.speed, -6, top);
    if (Math.abs(v.speed) > top) v.speed = Math.sign(v.speed) * top;
    v.yaw += steer * spec.turn * dt * Math.min(1, Math.abs(v.speed) / 5) * Math.sign(v.speed || 1);
    this.move(v, dt);
    this.place();
    this.ram(v);
    // the rider sits on the seat
    g.player.pos.set(v.pos.x, v.pos.y + 0.15, v.pos.z);
    g.player.vel.set(0, 0, 0);
    g.player.grounded = true;
    g.player.crouched = false;
    // engine hum
    this.engineT -= dt;
    if (this.engineT <= 0 && Math.abs(v.speed) > 1) {
      this.engineT = 0.32 - Math.min(0.2, Math.abs(v.speed) / 120);
      g.audio.play('step', { volume: 0.12 + Math.abs(v.speed) / 120, detune: 0.2 });
    }
    return true;
  }

  private move(v: VehicleState, dt: number) {
    const g = this.g;
    const fwd = FWD.set(-Math.sin(v.yaw), 0, -Math.cos(v.yaw));
    const nx = v.pos.x + fwd.x * v.speed * dt;
    const nz = v.pos.z + fwd.z * v.speed * dt;
    const ny = this.groundAt(v.kind, nx, nz);
    // too steep to drive up, or something in the way
    const climb = (ny - v.pos.y) / Math.max(0.01, Math.abs(v.speed * dt));
    let blocked = climb > 1.4;
    const r = 1.0;
    for (const c of g.world.near(nx, nz, 3)) {
      if (c.max.y < ny + 0.5 || c.min.y > ny + 1.4) continue;
      if (c.max.x - c.min.x > 60 || c.max.z - c.min.z > 60) continue;
      if (nx + r > c.min.x && nx - r < c.max.x && nz + r > c.min.z && nz - r < c.max.z) {
        blocked = true;
        break;
      }
    }
    if (blocked) {
      if (Math.abs(v.speed) > 8) g.addShake(0.3);
      v.speed *= -0.25;
      return;
    }
    v.pos.set(nx, ny, nz);
  }

  /** Tilt to the ground and move the model. */
  private place() {
    const v = this.mine;
    if (!v) return;
    const g = this.g;
    const fwd = FWD.set(-Math.sin(v.yaw), 0, -Math.cos(v.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    if (v.kind === 'quad' || !this.water() || g.world.heightAt(v.pos.x, v.pos.z) > (this.water() ?? 0) - 0.3) {
      const hf = this.groundAt(v.kind, v.pos.x + fwd.x * 0.8, v.pos.z + fwd.z * 0.8);
      const hb = this.groundAt(v.kind, v.pos.x - fwd.x * 0.8, v.pos.z - fwd.z * 0.8);
      const hr = this.groundAt(v.kind, v.pos.x + right.x * 0.6, v.pos.z + right.z * 0.6);
      const hl = this.groundAt(v.kind, v.pos.x - right.x * 0.6, v.pos.z - right.z * 0.6);
      v.pitch = Math.atan2(hf - hb, 1.6);
      v.roll = Math.atan2(hr - hl, 1.2);
    } else {
      // on water: bob and lift the bow with speed
      v.pitch = Math.min(0.12, Math.abs(v.speed) / 160) + Math.sin(performance.now() / 400) * 0.02;
      v.roll = Math.sin(performance.now() / 530) * 0.03;
    }
    v.group.position.copy(v.pos);
    v.group.rotation.set(v.pitch, v.yaw, -v.roll, 'YXZ');
    for (const w of (v.group.userData.wheels as THREE.Mesh[] | undefined) ?? []) w.rotation.x += v.speed * 0.016 * 3;
  }

  /** Running into players or animals at speed hurts them. */
  private ram(v: VehicleState) {
    const g = this.g;
    const sp = Math.abs(v.speed);
    if (sp < 8 || !g.battle) return;
    const dmg = Math.round(sp * 3.5);
    for (const r of g.remotes.values()) {
      if (!r.alive || this.rammed.has(r.id)) continue;
      if (r.pos.distanceTo(v.pos) < 1.8) {
        this.rammed.set(r.id, 1);
        g.net?.to(r.id, { t: 'bhit', dmg, head: false, w: v.kind, f: [v.pos.x, v.pos.y, v.pos.z] });
        g.audio.play('clang', { volume: 0.8, pos: r.pos });
        v.speed *= 0.6;
      }
    }
    for (const a of g.battle.animals.list) {
      if (a.state === 'dead' || this.rammed.has(`a${a.id}`)) continue;
      if (a.pos.distanceTo(v.pos) < 2.2) {
        this.rammed.set(`a${a.id}`, 1);
        g.battle.hitAnimal(a.id, dmg * 1.5);
        v.speed *= 0.6;
      }
    }
  }

  /** For the network: [kind, x, y, z, yaw, pitch, roll, driving]. */
  net(): [string, number, number, number, number, number, number, number] | undefined {
    const v = this.mine;
    if (!v) return undefined;
    return [v.kind, +v.pos.x.toFixed(2), +v.pos.y.toFixed(2), +v.pos.z.toFixed(2), +v.yaw.toFixed(3), +v.pitch.toFixed(3), +v.roll.toFixed(3), this.driving ? 1 : 0];
  }
}
