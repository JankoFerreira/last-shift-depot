import * as THREE from 'three';
import { muzzleTexture } from './textures';

export const MAG_SIZE = 12;
export const RELOAD_TIME = 1.3;
const FIRE_COOLDOWN = 0.1;

export type FireResult = 'fired' | 'empty' | 'busy';

interface Spring {
  x: number;
  v: number;
}
const spring = (): Spring => ({ x: 0, v: 0 });
// Fixed-rate substeps keep the springs stable even during frame hitches.
function stepSpring(s: Spring, k: number, c: number, dt: number) {
  const n = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    s.v += (-k * s.x - c * s.v) * h;
    s.x += s.v * h;
  }
}

export class Pistol {
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  ammo = MAG_SIZE;
  reloading = false;
  reloadT = 0;
  private cooldown = 0;
  private root = new THREE.Group(); // positioned relative to camera
  private gun = new THREE.Group(); // animated
  private slide = new THREE.Group();
  private mag: THREE.Group;
  private flash: THREE.Group;
  private flashT = 0;
  private flashFresh = false;
  flashLight: THREE.PointLight;
  private kickZ = spring();
  private kickRot = spring();
  private kickYaw = spring();
  private slideT = 0;
  private swayX = 0;
  private swayY = 0;
  private sprintBlend = 0;
  private equipT = 0;
  private marks = new Set<string>();
  muzzleWorld = new THREE.Vector3();
  onReloadSound: (name: 'magOut' | 'magIn' | 'slide') => void = () => {};
  onReloadDone: () => void = () => {};

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(58, aspect, 0.01, 10);
    this.scene.add(this.camera);
    this.camera.add(this.root);
    this.root.position.set(0.13, -0.125, -0.4);
    this.root.rotation.y = 0.05;
    this.root.scale.setScalar(0.85);
    this.root.add(this.gun);

    // lighting for the view model
    this.scene.add(new THREE.HemisphereLight(0x8fa4c8, 0x202020, 1.2));
    const key = new THREE.DirectionalLight(0xffe8cc, 2.6);
    key.position.set(1, 2, 1);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x6688ff, 1.2);
    rim.position.set(-2, 0.5, -1);
    this.scene.add(rim);
    this.flashLight = new THREE.PointLight(0xffb060, 0, 2, 1.5);
    this.flashLight.position.set(0.15, -0.08, -0.7);
    this.camera.add(this.flashLight);

    const slideMat = new THREE.MeshStandardMaterial({ color: 0x5a6068, metalness: 0.8, roughness: 0.3 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, metalness: 0.15, roughness: 0.6 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x8b9097, metalness: 1, roughness: 0.25 });
    const glove = new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.8 });
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x2b3442, roughness: 0.9 });
    const dot = new THREE.MeshBasicMaterial({ color: 0x5dff7a });
    const accent = new THREE.MeshStandardMaterial({ color: 0xd8a032, metalness: 0.6, roughness: 0.4 });

    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };

    // slide (moves on fire)
    this.gun.add(this.slide);
    box(0.028, 0.032, 0.195, slideMat, 0, 0.022, -0.02, this.slide);
    // slide serrations
    for (let i = 0; i < 6; i++) box(0.0285, 0.024, 0.003, frameMat, 0, 0.024, 0.055 + i * 0.006, this.slide);
    // ejection port
    box(0.002, 0.012, 0.03, steel, 0.014, 0.028, -0.02, this.slide);
    // sights
    box(0.006, 0.008, 0.006, slideMat, 0, 0.042, -0.11, this.slide);
    box(0.002, 0.002, 0.002, dot, 0, 0.044, -0.107, this.slide);
    box(0.02, 0.008, 0.008, slideMat, 0, 0.042, 0.068, this.slide);
    box(0.002, 0.002, 0.002, dot, -0.006, 0.044, 0.064, this.slide);
    box(0.002, 0.002, 0.002, dot, 0.006, 0.044, 0.064, this.slide);
    // barrel tip
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.02, 12), steel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.024, -0.12);
    this.gun.add(barrel);
    // frame
    box(0.025, 0.02, 0.17, frameMat, 0, -0.004, -0.015, this.gun);
    box(0.025, 0.008, 0.04, frameMat, 0, -0.016, -0.08, this.gun); // rail
    box(0.026, 0.003, 0.17, accent, 0, 0.006, -0.015, this.gun); // accent line
    // trigger guard
    const guard = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.0035, 6, 16, Math.PI), frameMat);
    guard.rotation.set(0, Math.PI / 2, Math.PI);
    guard.position.set(0, -0.016, -0.005);
    this.gun.add(guard);
    box(0.004, 0.016, 0.004, steel, 0, -0.02, -0.002, this.gun); // trigger
    // grip
    const grip = new THREE.Group();
    grip.position.set(0, -0.012, 0.045);
    grip.rotation.x = 0.3;
    this.gun.add(grip);
    box(0.03, 0.105, 0.045, frameMat, 0, -0.05, 0, grip);
    for (let i = 0; i < 5; i++) box(0.031, 0.004, 0.044, slideMat, 0, -0.02 - i * 0.016, 0, grip);
    // magazine (animated during reload)
    this.mag = new THREE.Group();
    grip.add(this.mag);
    box(0.022, 0.1, 0.034, steel, 0, -0.05, 0.002, this.mag);
    box(0.032, 0.012, 0.048, frameMat, 0, -0.106, 0.002, this.mag);
    // hand + forearm
    const hand = new THREE.Group();
    grip.add(hand);
    box(0.05, 0.075, 0.06, glove, 0.006, -0.045, 0.012, hand);
    box(0.016, 0.02, 0.05, glove, -0.02, -0.01, -0.025, hand); // trigger finger
    box(0.02, 0.02, 0.06, glove, 0.018, 0.004, -0.02, hand); // thumb
    const arm = box(0.07, 0.07, 0.32, sleeve, 0.02, -0.08, 0.19, grip);
    arm.rotation.x = -0.35;
    box(0.074, 0.03, 0.03, glove, 0.02, -0.058, 0.04, grip); // cuff

    // muzzle flash
    this.flash = new THREE.Group();
    const flashMat = new THREE.MeshBasicMaterial({ map: muzzleTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), flashMat);
    this.flash.add(p1);
    const p2 = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.22), flashMat);
    p2.rotation.x = Math.PI / 2;
    p2.position.z = -0.06;
    this.flash.add(p2);
    const p3 = p2.clone();
    p3.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    this.flash.add(p3);
    this.flash.position.set(0, 0.024, -0.14);
    this.flash.visible = false;
    this.gun.add(this.flash);
  }

  setAspect(a: number) {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }

  reset() {
    this.ammo = MAG_SIZE;
    this.reloading = false;
    this.reloadT = 0;
    this.cooldown = 0;
    this.equipT = 0.45;
    this.kickZ = spring();
    this.kickRot = spring();
    this.kickYaw = spring();
    this.mag.position.set(0, 0, 0);
    this.mag.visible = true;
  }

  fire(): FireResult {
    if (this.reloading || this.cooldown > 0 || this.equipT > 0.2) return 'busy';
    if (this.ammo <= 0) return 'empty';
    this.ammo--;
    this.cooldown = FIRE_COOLDOWN;
    this.kickZ.v += 1.6;
    this.kickRot.v += 13;
    this.kickYaw.v += (Math.random() - 0.5) * 4;
    this.slideT = 0.075;
    this.flashT = 0.045;
    this.flashFresh = true;
    this.flash.visible = true;
    this.flash.rotation.z = Math.random() * Math.PI * 2;
    this.flash.scale.setScalar(0.8 + Math.random() * 0.5);
    return 'fired';
  }

  startReload() {
    if (this.reloading || this.ammo >= MAG_SIZE) return false;
    this.reloading = true;
    this.reloadT = 0;
    this.marks.clear();
    return true;
  }

  update(dt: number, opts: { lookDX: number; lookDY: number; bobPhase: number; speed01: number; sprinting: boolean; grounded: boolean; vy: number }) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.equipT = Math.max(0, this.equipT - dt);
    stepSpring(this.kickZ, 520, 30, dt);
    stepSpring(this.kickRot, 420, 26, dt);
    stepSpring(this.kickYaw, 300, 24, dt);

    // slide cycle; locks back on empty mag
    this.slideT = Math.max(0, this.slideT - dt);
    let slideOff = this.slideT > 0 ? Math.sin((1 - this.slideT / 0.075) * Math.PI) * 0.035 : 0;
    if (this.ammo === 0 && !this.reloading && this.slideT <= 0.035) slideOff = 0.032;

    // muzzle flash
    if (this.flashT > 0) {
      // always show the flash for at least one rendered frame, even at low framerates
      if (this.flashFresh) this.flashFresh = false;
      else this.flashT -= dt;
      this.flashLight.intensity = 3;
      if (this.flashT <= 0) {
        this.flash.visible = false;
        this.flashLight.intensity = 0;
      }
    }

    // reload choreography
    let rTilt = 0;
    let rRoll = 0;
    let rDown = 0;
    let magY = 0;
    let magVis = true;
    if (this.reloading) {
      this.reloadT += dt;
      const t = this.reloadT / RELOAD_TIME;
      const ease = (a: number, b: number) => {
        const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
        return x * x * (3 - 2 * x);
      };
      const tiltIn = ease(0, 0.18) - ease(0.82, 1.0);
      rTilt = tiltIn * 0.35;
      rRoll = tiltIn * 0.55;
      rDown = tiltIn * 0.04;
      // mag out 0.15-0.35, new mag in 0.45-0.65
      if (t < 0.45) {
        magY = -ease(0.15, 0.35) * 0.22;
        if (t > 0.38) magVis = false;
      } else {
        magY = -(1 - ease(0.45, 0.65)) * 0.22;
      }
      // slide rack 0.72-0.85
      if (t > 0.72 && t < 0.86) slideOff = Math.sin(((t - 0.72) / 0.14) * Math.PI) * 0.04;
      if (t >= 0.15 && !this.marks.has('out')) {
        this.marks.add('out');
        this.onReloadSound('magOut');
      }
      if (t >= 0.62 && !this.marks.has('in')) {
        this.marks.add('in');
        this.onReloadSound('magIn');
      }
      if (t >= 0.74 && !this.marks.has('slide')) {
        this.marks.add('slide');
        this.onReloadSound('slide');
      }
      if (t >= 1) {
        this.reloading = false;
        this.ammo = MAG_SIZE;
        this.onReloadDone();
      }
    }
    this.mag.position.y = magY;
    this.mag.visible = magVis;
    this.slide.position.z = slideOff;

    // sway follows mouse with lag
    this.swayX += (-opts.lookDX * 0.0004 - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (opts.lookDY * 0.0004 - this.swayY) * Math.min(1, dt * 10);
    this.swayX = Math.max(-0.04, Math.min(0.04, this.swayX));
    this.swayY = Math.max(-0.04, Math.min(0.04, this.swayY));

    const sprintTarget = opts.sprinting && !this.reloading && this.cooldown <= 0 ? 1 : 0;
    this.sprintBlend += (sprintTarget - this.sprintBlend) * Math.min(1, dt * 10);

    const b = opts.bobPhase;
    const bob = opts.grounded ? opts.speed01 : 0;
    const bx = Math.cos(b) * 0.012 * bob;
    const by = Math.abs(Math.sin(b)) * 0.012 * bob;
    const air = Math.max(-0.03, Math.min(0.03, -opts.vy * 0.003));
    const equip = this.equipT > 0 ? (this.equipT / 0.45) ** 2 : 0;

    this.gun.position.set(
      this.swayX + bx - this.sprintBlend * 0.04,
      this.swayY - by + air - rDown - this.sprintBlend * 0.05 - equip * 0.25,
      this.kickZ.x * 0.05,
    );
    this.gun.rotation.set(
      this.kickRot.x * 0.05 - rTilt + this.sprintBlend * -0.35 + equip * -0.8,
      this.kickYaw.x * 0.02 + this.swayX * 2 + this.sprintBlend * 0.6,
      rRoll + this.swayX * 3 + this.sprintBlend * 0.25,
    );

    this.flash.getWorldPosition(this.muzzleWorld);
  }
}
