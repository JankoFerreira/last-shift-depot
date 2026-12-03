import * as THREE from 'three';
import { Collider } from './physics';
import { AudioEngine } from './Audio';
import { Effects } from './Effects';

export const GRENADE_RADIUS = 6.5;
export const GRENADE_DAMAGE = 240;
const FUSE = 1.7;
const R = 0.09;

interface Nade {
  mesh: THREE.Group;
  light: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  fuse: number;
  bounces: number;
  visual: boolean;
  owner: string;
}

export class Grenades {
  /** Ground height (terrain on battle fields). */
  ground: (x: number, z: number) => number = () => 0;
  nades: Nade[] = [];
  private rings: { mesh: THREE.Mesh; t: number }[] = [];
  onExplode: (pos: THREE.Vector3, owner: string) => void = () => {};
  private bodyMat = new THREE.MeshStandardMaterial({ color: 0x4a5a32, roughness: 0.5, metalness: 0.3 });
  private capMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, metalness: 0.8, roughness: 0.3 });
  private ledMat = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2020, emissiveIntensity: 4 });

  constructor(private scene: THREE.Scene, private audio: AudioEngine, private fx: Effects) {}

  /** Initial velocity for a throw (so it can be replayed exactly on other machines). */
  static throwVelocity(dir: THREE.Vector3, inherit: THREE.Vector3) {
    return dir.clone().multiplyScalar(17).add(new THREE.Vector3(0, 4.2, 0)).addScaledVector(inherit, 0.6);
  }

  throw(origin: THREE.Vector3, vel: THREE.Vector3, visual = false, owner = '') {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(R, 14, 10), this.bodyMat);
    body.scale.set(1, 1.15, 1);
    g.add(body);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.06, 10), this.capMat);
    cap.position.y = 0.11;
    g.add(cap);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), this.ledMat.clone());
    led.position.set(0, 0.145, 0);
    g.add(led);
    g.position.copy(origin);
    g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    this.scene.add(g);
    this.nades.push({ mesh: g, light: led, pos: origin.clone(), vel: vel.clone(), fuse: FUSE, bounces: 0, visual, owner });
    this.audio.play('pin', { volume: 0.6 });
  }

  clear() {
    for (const n of this.nades) this.scene.remove(n.mesh);
    for (const r of this.rings) this.scene.remove(r.mesh);
    this.nades = [];
    this.rings = [];
  }

  update(dt: number, colliders: Collider[], time: number) {
    for (const n of [...this.nades]) {
      n.fuse -= dt;
      const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
      const h = dt / steps;
      for (let s = 0; s < steps; s++) {
        n.vel.y -= 20 * h;
        n.pos.addScaledVector(n.vel, h);
        // ground
        const gy = this.ground(n.pos.x, n.pos.z);
        if (n.pos.y < gy + R) {
          n.pos.y = gy + R;
          if (n.vel.y < -1.5) this.bounce(n);
          n.vel.y = Math.abs(n.vel.y) * 0.35;
          n.vel.x *= 0.7;
          n.vel.z *= 0.7;
        }
        for (const c of colliders) {
          if (c.playerOnly) continue;
          const p = n.pos;
          if (p.x + R < c.min.x || p.x - R > c.max.x || p.y + R < c.min.y || p.y - R > c.max.y || p.z + R < c.min.z || p.z - R > c.max.z) continue;
          // push out along the axis of least penetration and reflect that velocity component
          const pens = [
            [p.x + R - c.min.x, 0, -1],
            [c.max.x - (p.x - R), 0, 1],
            [p.y + R - c.min.y, 1, -1],
            [c.max.y - (p.y - R), 1, 1],
            [p.z + R - c.min.z, 2, -1],
            [c.max.z - (p.z - R), 2, 1],
          ].sort((a, b) => a[0] - b[0]);
          const [amt, ax, sgn] = pens[0];
          const v = n.vel;
          if (ax === 0) {
            p.x += amt * sgn;
            if (v.x * sgn < 0) v.x = -v.x * 0.45;
          } else if (ax === 1) {
            p.y += amt * sgn;
            if (v.y * sgn < 0) v.y = -v.y * 0.35;
            v.x *= 0.75;
            v.z *= 0.75;
          } else {
            p.z += amt * sgn;
            if (v.z * sgn < 0) v.z = -v.z * 0.45;
          }
          if (Math.abs(v.x) + Math.abs(v.y) + Math.abs(v.z) > 3) this.bounce(n);
        }
      }
      n.mesh.position.copy(n.pos);
      n.mesh.rotation.x += n.vel.z * dt * 3;
      n.mesh.rotation.z -= n.vel.x * dt * 3;
      // LED blinks faster as the fuse runs out
      const rate = 4 + (1 - n.fuse / FUSE) * 20;
      (n.light.material as THREE.MeshStandardMaterial).emissiveIntensity = Math.sin(time * rate * 6) > 0 ? 6 : 0.3;
      if (n.fuse <= 0) {
        this.scene.remove(n.mesh);
        this.nades.splice(this.nades.indexOf(n), 1);
        this.explode(n.pos, n.visual, n.owner);
      }
    }
    for (const r of [...this.rings]) {
      r.t += dt;
      const k = r.t / 0.45;
      r.mesh.scale.setScalar(0.5 + k * GRENADE_RADIUS * 1.6);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.7 * (1 - k));
      if (k >= 1) {
        this.scene.remove(r.mesh);
        this.rings.splice(this.rings.indexOf(r), 1);
      }
    }
  }

  private bounce(n: Nade) {
    if (n.bounces++ < 6) this.audio.play('grenadeBounce', { pos: n.pos, volume: 0.5, detune: 0.15 });
  }

  explode(p: THREE.Vector3, visual = false, owner = '') {
    this.fx.explosion(p, true, 0xffa040);
    this.fx.explosion(p.clone().setY(p.y + 0.4), true, 0xffffff);
    this.audio.play('grenadeBoom', { pos: p, volume: 1.2, reverb: 0.9 });
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1, 48),
      new THREE.MeshBasicMaterial({ color: 0xffd090, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(p.x, 0.08, p.z);
    this.scene.add(ring);
    this.rings.push({ mesh: ring, t: 0 });
    if (!visual) this.onExplode(p.clone(), owner);
  }
}
