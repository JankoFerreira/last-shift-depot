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
  crouchHeight: 1.15,
  crouchEye: 1.0,
  crouchSpeed: 3.4,
  slideSpeed: 11.5,
};

export interface PlayerEvents {
  onLand?: (impact: number) => void;
  onStep?: () => void;
  onJump?: () => void;
  onSlide?: () => void;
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
  /** Ground height under a point. Flat arenas use 0; the battle island uses its terrain. */
  ground: (x: number, z: number) => number = () => 0;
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
  crouched = false;
  crouchT = 0; // smoothed 0..1 for the camera
  slideT = 0;
  height = PLAYER.height;
  speedMul = 1;
  /** body armour weight (juggernaut is slower) */
  weight = 1;
  private crouchWas = false;

  get eyeY() {
    return this.pos.y + THREE.MathUtils.lerp(PLAYER.eye, PLAYER.crouchEye, this.crouchT);
  }

  reset(start: THREE.Vector3, yaw = 0) {
    this.pos.copy(start);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.health = PLAYER.maxHealth;
    this.recoilPitch = this.recoilVel = this.shakeRoll = this.eyeOffset = 0;
    this.grounded = true;
    this.wasGrounded = true;
    this.crouched = false;
    this.crouchT = 0;
    this.slideT = 0;
    this.height = PLAYER.height;
  }

  look(input: Input) {
    this.yaw -= input.mouseDX * this.sensitivity;
    this.pitch -= input.mouseDY * this.sensitivity;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));
  }

  update(dt: number, input: Input, colliders: Collider[], crouchHeld = false) {
    if (input.jumpPressed) this.jumpBufT = PLAYER.jumpBuffer;

    // --- crouch / slide
    const crouchPressed = crouchHeld && !this.crouchWas;
    this.crouchWas = crouchHeld;
    if (crouchHeld) {
      if (!this.crouched) {
        const hs0 = Math.hypot(this.vel.x, this.vel.z);
        if (crouchPressed && this.grounded && this.sprinting && hs0 > PLAYER.walk) {
          // sprint + crouch = slide
          this.slideT = 0.65;
          const k = PLAYER.slideSpeed / hs0;
          this.vel.x *= k;
          this.vel.z *= k;
          this.events.onSlide?.();
        }
        this.crouched = true;
        this.height = PLAYER.crouchHeight;
      }
    } else if (this.crouched) {
      // stand up only if there's head room
      if (this.freeAtHeight(this.pos.x, this.pos.y, this.pos.z, PLAYER.height, colliders)) {
        this.crouched = false;
        this.height = PLAYER.height;
        this.slideT = 0;
      }
    }
    this.crouchT += ((this.crouched ? 1 : 0) - this.crouchT) * Math.min(1, dt * 14);
    this.slideT = Math.max(0, this.slideT - dt);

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
    this.sprinting = (input.down('ShiftLeft') || input.down('ShiftRight')) && fz < 0 && !this.crouched && this.speedMul >= 0.99;
    let speed = (this.sprinting ? PLAYER.sprint : PLAYER.walk) * this.speedMul * this.weight;
    if (this.crouched) speed = Math.min(speed, PLAYER.crouchSpeed);
    const sliding = this.slideT > 0;

    // substeps for solid collisions at any framerate
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      if (this.grounded) this.coyoteT = PLAYER.coyote;
      else this.coyoteT -= h;
      this.jumpBufT -= h;

      const accel = sliding ? 6 : this.grounded ? PLAYER.groundAccel : PLAYER.airAccel;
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

      if (this.jumpBufT > 0 && this.coyoteT > 0 && this.freeAtHeight(this.pos.x, this.pos.y, this.pos.z, PLAYER.height, colliders)) {
        if (this.crouched) {
          this.crouched = false;
          this.height = PLAYER.height;
          this.slideT = 0;
        }
        this.vel.y = PLAYER.jumpVel;
        this.jumpBufT = 0;
        this.coyoteT = 0;
        this.grounded = false;
        this.events.onJump?.();
      }

      this.vel.y -= PLAYER.gravity * h;
      this.fallSpeed = -this.vel.y;

      const ox = this.pos.x;
      const oz = this.pos.z;
      const g0 = this.ground(ox, oz);
      const wasOnGround = this.wasGrounded && this.pos.y - g0 < 0.05;
      this.moveAxis(0, this.vel.x * h, colliders);
      this.moveAxis(2, this.vel.z * h, colliders);
      let g = this.ground(this.pos.x, this.pos.z);
      // terrain too steep to walk up: stay put horizontally
      const run = Math.hypot(this.pos.x - ox, this.pos.z - oz);
      if (run > 1e-5 && g > this.pos.y + 0.02 && (g - Math.max(g0, this.pos.y)) / run > 1.6) {
        this.pos.x = ox;
        this.pos.z = oz;
        g = g0;
      }
      this.grounded = false;
      this.moveAxis(1, this.vel.y * h, colliders);
      // follow the slope down instead of skipping off it, but never sink into a floor, step or foundation
      if (wasOnGround && this.vel.y <= 0 && this.pos.y > g && this.pos.y - g < 0.45 && !this.grounded) {
        const top = this.supportTop(colliders);
        if (top === null) this.pos.y = g;
        else if (top >= g) {
          this.pos.y = Math.max(top, Math.min(this.pos.y, top));
          this.grounded = true;
        } else this.pos.y = g;
      }
      if (this.pos.y <= g) {
        this.pos.y = g;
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
    return x + r > b.min.x && x - r < b.max.x && z + r > b.min.z && z - r < b.max.z && y + this.height > b.min.y && y < b.max.y;
  }

  private freeAtHeight(x: number, y: number, z: number, h: number, colliders: Collider[]) {
    const r = PLAYER.radius;
    for (const b of colliders) if (x + r > b.min.x && x - r < b.max.x && z + r > b.min.z && z - r < b.max.z && y + h > b.min.y && y + 0.01 < b.max.y) return false;
    return true;
  }

  /** Room for the body at this spot? Things no taller than one more step up don't count (stairs). */
  private freeAt(x: number, y: number, z: number, colliders: Collider[], stairTop = -Infinity) {
    for (const b of colliders) if (b.max.y > stairTop && this.overlaps(x, y, z, b)) return false;
    return true;
  }

  /** The highest collider top under the player's feet within snapping range, if any. */
  private supportTop(colliders: Collider[]) {
    const p = this.pos;
    const r = PLAYER.radius * 0.9;
    let best: number | null = null;
    for (const b of colliders) {
      if (p.x + r <= b.min.x || p.x - r >= b.max.x || p.z + r <= b.min.z || p.z - r >= b.max.z) continue;
      const top = b.max.y;
      if (top <= p.y + 0.02 && top >= p.y - 0.45 && (best === null || top > best)) best = top;
    }
    return best;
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
          p.y = b.min.y - this.height - eps;
          this.vel.y = Math.min(0, this.vel.y);
        }
        continue;
      }
      // step up onto low ledges (stairs, kerbs) and mantle assist while airborne
      const rise = b.max.y - p.y;
      const limit = this.wasGrounded ? PLAYER.stepUp : PLAYER.airMantle;
      if (rise > 0 && rise <= limit && this.vel.y <= 3 && this.freeAt(p.x, b.max.y + eps, p.z, colliders, b.max.y + PLAYER.stepUp)) {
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
    const eye = THREE.MathUtils.lerp(PLAYER.eye, PLAYER.crouchEye, this.crouchT);
    cam.position.set(this.pos.x, this.pos.y + eye + this.eyeOffset + bobY + Math.sin(t * 1.3) * 0.004, this.pos.z);
    cam.rotation.set(this.pitch + this.recoilPitch, this.yaw, this.shakeRoll, 'YXZ');
  }

  kick(amount: number, yaw = 0) {
    this.recoilVel += amount;
    this.yaw += yaw * 0.004;
  }

  hurtShake(dirSign: number) {
    this.shakeRoll += 0.035 * dirSign;
  }
}
