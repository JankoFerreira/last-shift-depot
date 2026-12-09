// Battle call-ins bought with coins mid-fight (C opens the menu): UAV scan, airdrop,
// mortar strike, attack drone, and bounties on other players.
import * as THREE from 'three';
import type { Game } from '../Game';
import type { Input } from '../Input';
import type { NetMsg } from '../Net';
import type { Battle } from './Battle';
import { CALLS, callPrice, type CallId } from '../extras';
import { ATT_GUNS, ATT_KINDS, type AttSet } from '../attachments';
import type { WeaponId } from '../weapons';
import { buildAirdrop, buildDrone, buildSmokeColumn } from './extrasModels';
import { makeBox } from '../physics';

const DROP_FALL = 16; // seconds from the sky to the ground
const DROP_HEIGHT = 110;
const MORTAR_DELAY = 3;
const DRONE_TIME = 45;
const UAV_TIME = 20;
const GHOST_TIME = 40;
const BOUNTY = 50;

interface Drop {
  id: number;
  x: number;
  z: number;
  ground: number;
  t: number;
  landed: boolean;
  group: THREE.Group;
  smoke: THREE.Group;
}

export class CallIns {
  menu = false;
  bountyMenu = false;
  msg = '';
  private msgT = 0;
  uavT = 0;
  /** Ghost call-in: off everyone's map */
  ghostT = 0;
  drone: { group: THREE.Group; t: number; fireT: number; pos: THREE.Vector3 } | null = null;
  drops: Drop[] = [];
  private nextDrop = 1;
  private mortars: { shells: { x: number; z: number; t: number; done: boolean; whistled: boolean }[]; by: string; smoke: THREE.Group }[] = [];
  private remoteDrones = new Map<string, THREE.Group>();

  constructor(
    private g: Game,
    private b: Battle,
  ) {}

  note(m: string) {
    this.msg = m;
    this.msgT = 3;
  }

  /** C toggles the menu; numbers buy. Returns true while the menu has the number keys. */
  handleKeys(inp: Input): boolean {
    if (inp.pressed.has('KeyC') && this.b.phase === 'fight') {
      this.menu = !this.menu;
      this.bountyMenu = false;
      this.g.emitNow();
    }
    if (!this.menu) return false;
    if (this.bountyMenu) {
      const targets = this.targets();
      for (let i = 0; i < targets.length && i < 4; i++) {
        if (inp.pressed.has(`Digit${i + 1}`)) {
          void this.bounty(targets[i].id, inp.down('ShiftLeft') ? 100 : BOUNTY);
          this.menu = this.bountyMenu = false;
        }
      }
      return true;
    }
    for (const [id, c] of Object.entries(CALLS) as [CallId, (typeof CALLS)[CallId]][]) if (inp.pressed.has(`Digit${c.key}`)) void this.buy(id);
    if (inp.pressed.has('Digit5')) this.bountyMenu = true;
    return true;
  }

  targets() {
    return [...this.g.remotes.values()].filter((r) => r.alive || r.lives > 0).map((r) => ({ id: r.id, name: r.name }));
  }

  /** times each call-in was used this match: every repeat costs 50% more */
  private used: Partial<Record<CallId, number>> = {};
  options() {
    const coins = this.g.net?.account?.coins ?? 0;
    return (Object.entries(CALLS) as [CallId, (typeof CALLS)[CallId]][]).map(([id, c]) => {
      const price = callPrice(c.price, this.used[id] ?? 0);
      return {
      id,
      key: c.key,
      label: c.name,
      price,
      blurb: c.blurb,
      why: coins < price ? 'Not enough coins' : id === 'drone' && this.drone ? 'Drone already up' : id === 'uav' && this.uavT > 0 ? 'Scan running' : id === 'ghost' && this.ghostT > 0 ? 'Already a ghost' : '',
      };
    });
  }

  private async buy(id: CallId) {
    const o = this.options().find((x) => x.id === id)!;
    if (o.why) return this.note(o.why);
    const err = await this.g.net!.call(id);
    if (err) return this.note(err);
    this.used[id] = (this.used[id] ?? 0) + 1;
    this.menu = false;
    this.g.audio.play('beep', { volume: 0.6 });
    const at = this.aimPoint();
    if (id === 'uav') {
      this.uavT = UAV_TIME;
      this.b.showMap('radar', UAV_TIME);
      this.note('UAV scan: everyone is on your map');
    } else if (id === 'airdrop') {
      if (this.g.isHost) this.startDrop(at.x, at.z);
      else this.g.net?.host({ t: 'adreq', x: +at.x.toFixed(1), z: +at.z.toFixed(1) });
      this.note('Airdrop inbound: red smoke marks the spot');
    } else if (id === 'mortar') {
      const seed = Math.floor(Math.random() * 1e6);
      this.g.net?.all({ t: 'mortar', x: +at.x.toFixed(1), z: +at.z.toFixed(1), s: seed });
      this.startMortar(at.x, at.z, seed, this.g.localId);
      this.note('Mortar strike: shells land in 3 seconds');
    } else if (id === 'ghost') {
      this.ghostT = GHOST_TIME;
      this.note('Ghost: off the map for 40 s');
    } else if (id === 'drone') {
      const group = buildDrone();
      this.g.scene.add(group);
      this.drone = { group, t: DRONE_TIME, fireT: 1, pos: this.g.player.pos.clone().add(new THREE.Vector3(0, 3, 0)) };
      this.note('Attack drone up for 45 s');
    }
    this.g.emitNow();
  }

  private async bounty(target: string, amount: number) {
    const err = await this.g.net!.call('bounty', { target, amount });
    this.note(err || `Bounty placed: ${amount} coins`);
  }

  /** Where the crosshair meets the ground (or 40 m ahead). */
  aimPoint() {
    const g = this.g;
    const o = g.camera.getWorldPosition(new THREE.Vector3());
    const d = g.camera.getWorldDirection(new THREE.Vector3());
    const t = g.world.rayGround(o, d, 220);
    const p = t > 0 ? o.clone().addScaledVector(d, t) : o.clone().addScaledVector(d.setY(0).normalize(), 40);
    p.y = g.world.heightAt(p.x, p.z);
    return p;
  }

  // ---------------------------------------------------------------- airdrops (the host runs them)
  private startDrop(x: number, z: number) {
    const id = this.nextDrop++;
    this.g.net?.all({ t: 'adrop', id, x, z });
    this.addDrop(id, x, z);
  }

  private addDrop(id: number, x: number, z: number) {
    if (this.drops.some((d) => d.id === id)) return;
    const g = this.g;
    const ground = g.world.heightAt(x, z);
    const group = buildAirdrop();
    group.position.set(x, ground + DROP_HEIGHT, z);
    g.scene.add(group);
    const smoke = buildSmokeColumn(0xff3a2a);
    smoke.position.set(x, ground, z);
    g.scene.add(smoke);
    this.drops.push({ id, x, z, ground, t: 0, landed: false, group, smoke });
  }

  private land(d: Drop) {
    d.landed = true;
    (d.group.userData.chute as THREE.Object3D).visible = false;
    d.group.position.y = d.ground;
    this.g.world.colliders.push(makeBox(d.x - 0.7, d.ground, d.z - 0.7, d.x + 0.7, d.ground + 1, d.z + 0.7));
    this.g.audio.play('grenadeBounce', { volume: 0.8, pos: d.group.position });
    if (!this.g.isHost) return;
    // what's inside: a premium gun with upgrades, and supplies
    const roll = Math.random();
    const gun: WeaponId = roll < 0.08 ? 'arc' : (['warden', 'phantom', 'hydra', 'tempest', 'reaper'] as WeaponId[])[Math.floor(Math.random() * 5)];
    const att: AttSet = {};
    for (const k of ATT_KINDS) {
      const tiers = ATT_GUNS[gun]?.[k];
      if (tiers?.length && Math.random() < 0.6) att[k] = tiers[Math.floor(Math.random() * tiers.length)];
    }
    const at = (dx: number, dz: number) => new THREE.Vector3(d.x + dx, d.ground, d.z + dz);
    this.b.dropItem('gun', gun, at(1.4, 0), att);
    this.b.dropItem('medkit', undefined, at(-1.4, 0));
    this.b.dropItem('ammo', undefined, at(0, 1.4));
    this.b.dropItem('grenade', undefined, at(0, -1.4));
    this.b.dropItem('armor', undefined, at(1.4, 1.4));
    this.b.dropItem('armor', undefined, at(-1.4, -1.4));
  }

  // ---------------------------------------------------------------- mortar strikes (everyone runs them)
  private startMortar(x: number, z: number, seed: number, by: string) {
    let s = seed;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const shells = Array.from({ length: 6 }, (_, i) => {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * 9;
      return { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, t: MORTAR_DELAY + i * 0.55, done: false, whistled: false };
    });
    const smoke = buildSmokeColumn(0xffb21a);
    smoke.position.set(x, this.g.world.heightAt(x, z), z);
    this.g.scene.add(smoke);
    this.mortars.push({ shells, by, smoke });
  }

  // ---------------------------------------------------------------- network
  onNet(from: string, d: NetMsg) {
    switch (d.t) {
      case 'adreq':
        if (this.g.isHost) this.startDrop(Number(d.x), Number(d.z));
        break;
      case 'adrop':
        if (!this.g.isHost) this.addDrop(Number(d.id), Number(d.x), Number(d.z));
        break;
      case 'mortar':
        this.startMortar(Number(d.x), Number(d.z), Number(d.s), from);
        break;
      case 'dshot': {
        const f = d.f as [number, number, number];
        const e = d.e as [number, number, number];
        this.g.effects.tracer(new THREE.Vector3(...f), new THREE.Vector3(...e), 0xff3a3a);
        this.g.audio.play('shotSmg', { volume: 0.35, pos: new THREE.Vector3(...f) });
        break;
      }
    }
  }

  /** Remote players' drones come in with their player state. */
  remoteDrone(id: string, at: [number, number, number] | undefined) {
    let m = this.remoteDrones.get(id);
    if (!at) {
      if (m) {
        this.g.scene.remove(m);
        this.remoteDrones.delete(id);
      }
      return;
    }
    if (!m) {
      m = buildDrone();
      this.g.scene.add(m);
      this.remoteDrones.set(id, m);
    }
    m.position.lerp(new THREE.Vector3(...at), 0.3);
    for (const r of m.userData.rotors as THREE.Mesh[]) r.rotation.y += 0.9;
  }

  // ---------------------------------------------------------------- every frame
  update(dt: number) {
    const g = this.g;
    if (this.msgT > 0 && (this.msgT -= dt) <= 0) this.msg = '';
    this.uavT = Math.max(0, this.uavT - dt);
    this.ghostT = Math.max(0, this.ghostT - dt);
    for (const d of this.drops) {
      if (d.landed) continue;
      d.t += dt;
      const k = Math.min(1, d.t / DROP_FALL);
      d.group.position.y = d.ground + DROP_HEIGHT * (1 - k);
      d.group.rotation.y += dt * 0.3;
      if (k >= 1) this.land(d);
    }
    for (const m of this.mortars) {
      for (const s of m.shells) {
        if (s.done) continue;
        s.t -= dt;
        const at = new THREE.Vector3(s.x, g.world.heightAt(s.x, s.z), s.z);
        if (!s.whistled && s.t < 1.2) {
          s.whistled = true;
          g.audio.play('whistle', { volume: 0.5, pos: at });
        }
        if (s.t <= 0) {
          s.done = true;
          g.mortarShell(at, m.by);
        }
      }
      if (m.shells.every((s) => s.done)) g.scene.remove(m.smoke);
    }
    this.mortars = this.mortars.filter((m) => m.shells.some((s) => !s.done));
    this.updateDrone(dt);
  }

  private updateDrone(dt: number) {
    const g = this.g;
    const dr = this.drone;
    if (!dr) return;
    dr.t -= dt;
    if (dr.t <= 0 || g.dead) {
      g.scene.remove(dr.group);
      this.drone = null;
      this.note('Your drone is out of power');
      return;
    }
    // hover behind your shoulder
    const back = new THREE.Vector3(Math.sin(g.player.yaw) * 2 + Math.cos(g.player.yaw) * 1.5, 3.2 + Math.sin(performance.now() / 500) * 0.2, Math.cos(g.player.yaw) * 2 - Math.sin(g.player.yaw) * 1.5);
    dr.pos.lerp(g.player.pos.clone().add(back), Math.min(1, dt * 3));
    dr.group.position.copy(dr.pos);
    for (const r of dr.group.userData.rotors as THREE.Mesh[]) r.rotation.y += dt * 40;
    dr.fireT -= dt;
    if (dr.fireT > 0) return;
    dr.fireT = 0.45;
    // nearest enemy in range: players first, then animals
    let best: { kind: 'p' | 'a'; id: string | number; at: THREE.Vector3; d: number } | null = null;
    for (const r of g.remotes.values()) {
      if (!r.alive) continue;
      const at = r.pos.clone().setY(r.pos.y + 1.2);
      const d = at.distanceTo(dr.pos);
      if (d < 45 && (!best || d < best.d) && this.clear(dr.pos, at)) best = { kind: 'p', id: r.id, at, d };
    }
    if (!best)
      for (const a of this.b.animals.list) {
        if (a.state === 'dead') continue;
        const at = a.pos.clone().setY(a.pos.y + 0.6);
        const d = at.distanceTo(dr.pos);
        if (d < 35 && (!best || d < best.d) && this.clear(dr.pos, at)) best = { kind: 'a', id: a.id, at, d };
      }
    if (!best) return;
    const miss = new THREE.Vector3((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4);
    const end = best.at.clone().add(miss);
    g.effects.tracer(dr.pos, end, 0xff3a3a);
    g.audio.play('shotSmg', { volume: 0.45, pos: dr.pos });
    g.net?.all({ t: 'dshot', f: [+dr.pos.x.toFixed(2), +dr.pos.y.toFixed(2), +dr.pos.z.toFixed(2)], e: [+end.x.toFixed(2), +end.y.toFixed(2), +end.z.toFixed(2)] });
    if (best.kind === 'p') g.net?.to(best.id as string, { t: 'bhit', dmg: 7, head: false, w: 'drone', f: [dr.pos.x, dr.pos.y, dr.pos.z] });
    else this.b.hitAnimal(best.id as number, 12);
  }

  private clear(a: THREE.Vector3, b: THREE.Vector3) {
    const d = b.clone().sub(a);
    const len = d.length();
    d.normalize();
    const t = this.g.world.rayGround(a, d, len);
    return t < 0 || t >= len - 0.5;
  }

  dronePos(): [number, number, number] | undefined {
    const p = this.drone?.pos;
    return p ? [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)] : undefined;
  }

  marks() {
    return this.drops.map((d) => ({ x: d.x, z: d.z }));
  }

  /** New map: everything in the old world is gone. */
  reset() {
    this.drops = [];
    this.mortars = [];
    if (this.drone) this.drone = { ...this.drone, group: (() => { const m = buildDrone(); this.g.scene.add(m); return m; })() };
    this.remoteDrones.clear();
  }

  dispose() {
    if (this.drone) this.g.scene.remove(this.drone.group);
    for (const d of this.drops) {
      this.g.scene.remove(d.group);
      this.g.scene.remove(d.smoke);
    }
    for (const m of this.remoteDrones.values()) this.g.scene.remove(m);
  }
}
