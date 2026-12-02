import * as THREE from 'three';
import { Collider } from './physics';
import { Input } from './Input';

export const PLAYER = {
  radius: 0.35,
  height: 1.8,
  eye: 1.62,
  walk: 6.2,
  sprint: 9.6,
  groundAccel: 75,
  airAccel: 22,
  airBrake: 16,
  gravity: 24,
  jumpVel: 8.7, // apex ≈ 1.58 m
  coyote: 0.1,
  jumpBuffer: 0.13,
  stepUp: 0.45,
  airMantle: 0.6,
  maxHealth: 100,
};

export interface PlayerEvents {
  onLand?: (impact: number) => void;
  onStep?: () => void;
  onJump?: () => void;
}

export class Player {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  grounded = false;
  health = PLAYER.maxHealth;
  sprinting = false;
  sensitivity = 0.0022;
  // camera feel
  recoilPitch = 0;
  recoilVel = 0;
  shakeRoll = 0;
  eyeOffset = 0; // smoothed step-up / landing dip
  bobPhase = 0;
  private coyoteT = 0;
  private jumpBufT = 0;
  private stepDist = 0;
  private wasGrounded = false;
  private fallSpeed = 0;
  events: PlayerEvents = {};

  reset(start: THREE.Vector3, yaw = 0) {
    this.pos.copy(start);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.health = PLAYER.maxHealth;
    this.recoilPitch = this.recoilVel = this.shakeRoll = this.eyeOffset = 0;
    this.grounded = true;
    this.wasGrounded = true;
  }

  look(input: Input) {
    this.yaw -= input.mouseDX * this.sensitivity;
    this.pitch -= input.mouseDY * this.sensitivity;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));
  }

  update(dt: number, input: Input, colliders: Collider[]) {
    if (input.jumpPressed) this.jumpBufT = PLAYER.jumpBuffer;

    // --- wish direction
    let fx = 0;
    let fz = 0;
    if (input.down('KeyW')) fz -= 1;
    if (input.down('KeyS')) fz += 1;
    if (input.down('KeyA')) fx -= 1;
    if (input.down('KeyD')) fx += 1;
    const len = Math.hypot(fx, fz);
    if (len > 0) {
      fx /= len;
      fz /= len;
    }
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const wx = fx * cos + fz * sin;
    const wz = -fx * sin + fz * cos;
    this.sprinting = (input.down('ShiftLeft') || input.down('ShiftRight')) && fz < 0;
    const speed = this.sprinting ? PLAYER.sprint : PLAYER.walk;

    // substeps for solid collisions at any framerate
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      if (this.grounded) this.coyoteT = PLAYER.coyote;
      else this.coyoteT -= h;
      this.jumpBufT -= h;

      const accel = this.grounded ? PLAYER.groundAccel : PLAYER.airAccel;
      const tx = wx * speed;
      const tz = wz * speed;
      if (!this.grounded && len === 0) {
        // gentle air brake when you let go of the keys, so you can land on small cover
        const hs = Math.hypot(this.vel.x, this.vel.z);
        if (hs > 0) {
          const k = Math.max(0, hs - PLAYER.airBrake * h) / hs;
          this.vel.x *= k;
          this.vel.z *= k;
        }
      } else if (this.grounded || len > 0) {
        const dx = tx - this.vel.x;
        const dz = tz - this.vel.z;
        const dl = Math.hypot(dx, dz);
        const maxD = accel * h;
        if (dl <= maxD) {
          this.vel.x = tx;
          this.vel.z = tz;
        } else {
          this.vel.x += (dx / dl) * maxD;
          this.vel.z += (dz / dl) * maxD;
        }
      }

      if (this.jumpBufT > 0 && this.coyoteT > 0) {
        this.vel.y = PLAYER.jumpVel;
        this.jumpBufT = 0;
        this.coyoteT = 0;
        this.grounded = false;
        this.events.onJump?.();
      }

      this.vel.y -= PLAYER.gravity * h;
      this.fallSpeed = -this.vel.y;

      this.moveAxis(0, this.vel.x * h, colliders);
      this.moveAxis(2, this.vel.z * h, colliders);
      this.grounded = false;
      this.moveAxis(1, this.vel.y * h, colliders);
      if (this.pos.y <= 0) {
        this.pos.y = 0;
        if (this.vel.y < 0) this.vel.y = 0;
        this.grounded = true;
      }

      if (this.grounded && !this.wasGrounded) {
        const impact = this.fallSpeed;
        if (impact > 4) {
          this.eyeOffset -= Math.min(0.14, impact * 0.012);
          this.events.onLand?.(impact);
        }
      }
      this.wasGrounded = this.grounded;
    }

    // footsteps + head bob
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && hs > 1) {
      this.bobPhase += dt * hs * 1.25;
      this.stepDist += hs * dt;
      const stride = this.sprinting ? 2.3 : 1.9;
      if (this.stepDist > stride) {
        this.stepDist = 0;
        this.events.onStep?.();
      }
    }

    // camera springs
    this.eyeOffset += (0 - this.eyeOffset) * Math.min(1, dt * 12);
    const k = 260;
    const c = 26;
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    for (let i = 0; i < n; i++) {
      this.recoilVel += (-k * this.recoilPitch - c * this.recoilVel) * (dt / n);
      this.recoilPitch += this.recoilVel * (dt / n);
    }
    this.shakeRoll += (0 - this.shakeRoll) * Math.min(1, dt * 8);
  }

  private overlaps(x: number, y: number, z: number, b: Collider) {
    const r = PLAYER.radius;
    return x + r > b.min.x && x - r < b.max.x && z + r > b.min.z && z - r < b.max.z && y + PLAYER.height > b.min.y && y < b.max.y;
  }

  private freeAt(x: number, y: number, z: number, colliders: Collider[]) {
    for (const b of colliders) if (this.overlaps(x, y, z, b)) return false;
    return true;
  }

  private moveAxis(axis: 0 | 1 | 2, delta: number, colliders: Collider[]) {
    if (delta === 0) return;
    const p = this.pos;
    if (axis === 0) p.x += delta;
    else if (axis === 1) p.y += delta;
    else p.z += delta;
    const r = PLAYER.radius;
    const eps = 0.001;
    for (const b of colliders) {
      if (!this.overlaps(p.x, p.y, p.z, b)) continue;
      if (axis === 1) {
        if (delta < 0) {
          p.y = b.max.y;
          this.vel.y = 0;
          this.grounded = true;
        } else {
          p.y = b.min.y - PLAYER.height - eps;
          this.vel.y = Math.min(0, this.vel.y);
        }
        continue;
      }
      // step up onto low ledges (stairs, kerbs) and mantle assist while airborne
      const rise = b.max.y - p.y;
      const limit = this.wasGrounded ? PLAYER.stepUp : PLAYER.airMantle;
      if (rise > 0 && rise <= limit && this.vel.y <= 3 && this.freeAt(p.x, b.max.y + eps, p.z, colliders)) {
        p.y = b.max.y + eps;
        this.eyeOffset -= rise * 0.8;
        if (this.vel.y < 0) this.vel.y = 0;
        this.grounded = true;
        continue;
      }
      if (axis === 0) {
        p.x = delta > 0 ? b.min.x - r - eps : b.max.x + r + eps;
        this.vel.x = 0;
      } else {
        p.z = delta > 0 ? b.min.z - r - eps : b.max.z + r + eps;
        this.vel.z = 0;
      }
    }
  }

  applyCamera(cam: THREE.PerspectiveCamera, t: number) {
    const hs = Math.hypot(this.vel.x, this.vel.z);
    const bobAmt = this.grounded ? Math.min(1, hs / PLAYER.sprint) : 0;
    const bobY = Math.sin(this.bobPhase * 2) * 0.035 * bobAmt;
    cam.position.set(this.pos.x, this.pos.y + PLAYER.eye + this.eyeOffset + bobY + Math.sin(t * 1.3) * 0.004, this.pos.z);
    cam.rotation.set(this.pitch + this.recoilPitch, this.yaw, this.shakeRoll, 'YXZ');
  }

  kick(amount: number) {
    this.recoilVel += amount;
  }

  hurtShake(dirSign: number) {
    this.shakeRoll += 0.035 * dirSign;
  }
}
