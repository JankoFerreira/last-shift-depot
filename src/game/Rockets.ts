import * as THREE from 'three';
import { buildRocketProp, WEAPONS, WeaponId } from './weapons';
import type { World } from './World';
import type { Effects } from './Effects';
import { rayBox } from './physics';

export interface Rocket {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  owner: string;
  weapon: WeaponId;
  mesh: THREE.Group;
  life: number;
  /** only the owner decides where it hits; everyone else just draws it */
  visual: boolean;
  trailT: number;
}

export const ROCKET_SPEC: Partial<Record<WeaponId, { speed: number; gravity: number; radius: number; playerDmg: number }>> = {
  bazooka: { speed: 40, gravity: 3.5, radius: 6, playerDmg: 115 },
  rpg: { speed: 60, gravity: 0.4, radius: 4.8, playerDmg: 95 },
};

/**
 * Rockets from the bazooka and RPG. The shooter simulates the hit; the explosion is then
 * shared so everyone blows up in the same place.
 */
export class Rockets {
  list: Rocket[] = [];
  /** Called by the owner's rocket when it hits something. */
  onImpact: (r: Rocket, at: THREE.Vector3) => void = () => {};
  /** Extra hit tests the game supplies (enemies, other players). Return distance or -1. */
  hitTest: (o: THREE.Vector3, d: THREE.Vector3, maxT: number, owner: string) => number = () => -1;

  constructor(
    private scene: THREE.Scene,
    private world: World,
    private effects: Effects,
  ) {}

  fire(origin: THREE.Vector3, dir: THREE.Vector3, owner: string, weapon: WeaponId, visual: boolean) {
    const spec = ROCKET_SPEC[weapon]!;
    const mesh = buildRocketProp();
    mesh.position.copy(origin);
    this.scene.add(mesh);
    const r: Rocket = { pos: origin.clone(), vel: dir.clone().normalize().multiplyScalar(spec.speed), owner, weapon, mesh, life: 6, visual, trailT: 0 };
    this.list.push(r);
    return r;
  }

  update(dt: number) {
    const tmpN = new THREE.Vector3();
    for (const r of [...this.list]) {
      const spec = ROCKET_SPEC[r.weapon]!;
      r.life -= dt;
      r.vel.y -= spec.gravity * dt;
      const step = r.vel.length() * dt;
      const dir = r.vel.clone().normalize();
      let hitT = -1;
      if (!r.visual) {
        // terrain, buildings, enemies, players
        const g = this.world.rayGround(r.pos, dir, step);
        if (g >= 0) hitT = g;
        for (const c of this.world.colliders) {
          if (c.playerOnly) continue;
          const t = rayBox(r.pos, dir, c, hitT >= 0 ? hitT : step, tmpN);
          if (t >= 0 && (hitT < 0 || t < hitT)) hitT = t;
        }
        const h = this.hitTest(r.pos, dir, hitT >= 0 ? hitT : step, r.owner);
        if (h >= 0 && (hitT < 0 || h < hitT)) hitT = h;
      }
      if (hitT >= 0 || r.life <= 0) {
        const at = r.pos.clone().addScaledVector(dir, Math.max(0, hitT));
        if (!r.visual) this.onImpact(r, at);
        this.remove(r);
        continue;
      }
      r.pos.addScaledVector(dir, step);
      r.mesh.position.copy(r.pos);
      r.mesh.lookAt(r.pos.clone().add(dir));
      r.mesh.rotateY(Math.PI);
      // smoke trail
      r.trailT -= dt;
      if (r.trailT <= 0) {
        r.trailT = r.weapon === 'rpg' ? 0.02 : 0.04;
        this.effects.smokePuff(r.pos.clone().addScaledVector(dir, -0.4));
      }
    }
  }

  remove(r: Rocket) {
    this.scene.remove(r.mesh);
    const i = this.list.indexOf(r);
    if (i >= 0) this.list.splice(i, 1);
  }

  /** A remote rocket blew up somewhere: drop the visual one closest to that spot. */
  removeNear(owner: string, at: THREE.Vector3) {
    let best: Rocket | null = null;
    let bd = Infinity;
    for (const r of this.list) {
      if (r.owner !== owner) continue;
      const d = r.pos.distanceTo(at);
      if (d < bd) {
        bd = d;
        best = r;
      }
    }
    if (best) this.remove(best);
  }

  clear() {
    for (const r of this.list) this.scene.remove(r.mesh);
    this.list = [];
  }
}

export const rocketName = (w: WeaponId) => WEAPONS[w].name;
