import * as THREE from 'three';
import { buildOperatorModel, OperatorParts } from './OperatorModel';
import { patternTexture, paintWeapon, shade } from './skins';
import { STORE_BY_ID } from './store';
import type { Target } from './Enemies';
import { MODEL_BUILDERS, type WeaponId } from './weapons';

/** Network snapshot of a player, sent ~15 times a second. */
export interface PState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  cr: number; // crouch 0/1
  w: WeaponId;
  hp: number;
  al: number; // alive 0/1
  it: number; // holding interact
  n: string;
  lv?: number; // battle mode: lives left
  sk?: string; // store skin
  gs?: string; // gun skin
}

const SPH = [
  // [height standing, height crouched, radius, head?]
  [1.62, 1.18, 0.21, 1],
  [1.25, 0.88, 0.36, 0],
  [0.85, 0.55, 0.33, 0],
  [0.4, 0.3, 0.28, 0],
] as const;

const COLORS = [0xffb21a, 0x5fd0ff, 0xff6ad5, 0x9cff5a];

export class RemotePlayer {
  id: string;
  name: string;
  group = new THREE.Group();
  parts: OperatorParts;
  pos = new THREE.Vector3();
  netPos = new THREE.Vector3();
  yaw = 0;
  netYaw = 0;
  pitch = 0;
  crouch = 0;
  alive = true;
  hp = 100;
  interact = false;
  weapon: WeaponId = 'rifle';
  walk = 0;
  last = 0;
  color: number;
  lives = 3;
  battle = false;
  /** Hidden during the battle build phase so nobody sees where others put their traps. */
  hidden = false;
  private tag: THREE.Sprite;

  skin = '';
  /** Store skins: armour and visor colours (others see what you bought). */
  applySkin(id: string) {
    this.skin = id;
    const c = id ? STORE_BY_ID[id]?.colors : undefined;
    const P = this.parts;
    const tex = patternTexture(c);
    const metal = c?.pattern === 'metal';
    // the suit carries the camo; armour plates get the same pattern a shade darker
    P.suit.map = tex;
    P.suit.color.setHex(tex ? 0xffffff : c ? shade(c.armor, 0.85) : 0x4a5236);
    P.armor.map = metal ? null : tex;
    P.armor.color.setHex(metal ? c!.armor : tex ? 0xd8d8d8 : c ? c.armor : 0x5d6743);
    P.armor.metalness = metal ? 0.95 : 0.25;
    P.armor.roughness = metal ? 0.2 : 0.55;
    P.suit.needsUpdate = P.armor.needsUpdate = true;
    const visor = c ? c.visor : this.color;
    P.visor.emissive.setHex(visor);
    P.core.emissive.setHex(visor);
  }

  gunSkin = '';
  private guns = new Map<WeaponId, THREE.Group>();
  held: WeaponId | '' = '';
  /** Show the gun they're actually holding, in their gun skin. */
  private showGun(w: WeaponId, gs: string) {
    if (w === this.held && gs === this.gunSkin) return;
    if (gs !== this.gunSkin) {
      this.gunSkin = gs;
      const colors = gs ? STORE_BY_ID[gs]?.colors ?? null : null;
      for (const g of this.guns.values()) paintWeapon(g, colors);
    }
    this.held = w;
    for (const [id, g] of this.guns) g.visible = id === w;
    let g = this.guns.get(w);
    if (!g && MODEL_BUILDERS[w]) {
      const m = MODEL_BUILDERS[w]();
      m.group.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        const role = mat?.userData?.role;
        if (role === 'glove' || role === 'sleeve') o.visible = false; // first-person hands
        o.castShadow = true;
      });
      paintWeapon(m.group, gs ? STORE_BY_ID[gs]?.colors ?? null : null);
      g = new THREE.Group();
      // first-person models point down -Z at about 40% scale; the body faces +Z
      m.group.rotation.y = Math.PI;
      m.group.scale.setScalar(1.2);
      const isPistol = ['pistol', 'viper', 'needle', 'magnum', 'knife'].includes(w);
      m.group.position.set(0, isPistol ? 0.02 : 0, isPistol ? 0.12 : 0.05);
      g.add(m.group);
      this.parts.gun.add(g);
      this.guns.set(w, g);
      // move the tracer origin to this gun's muzzle
      const box = new THREE.Box3().setFromObject(m.group);
      g.userData.muzzleZ = box.max.z - this.parts.gun.position.z;
    }
    if (g?.userData.muzzleZ) this.parts.muzzle.position.set(0, 0.03, Math.max(0.2, g.userData.muzzleZ));
  }

  constructor(id: string, name: string, index: number) {
    this.id = id;
    this.name = name;
    this.color = COLORS[index % COLORS.length];
    this.parts = buildOperatorModel(this.group, 0x5d6743, this.color);
    this.showGun('rifle', '');
    this.tag = makeTag(name, this.color);
    this.tag.position.y = 2.25;
    this.group.add(this.tag);
  }

  apply(s: PState) {
    this.netPos.set(s.x, s.y, s.z);
    this.netYaw = s.yaw;
    this.pitch = s.pitch;
    this.crouch = s.cr;
    this.weapon = s.w;
    this.hp = s.hp;
    this.alive = !!s.al;
    this.interact = !!s.it;
    if (s.lv !== undefined) this.lives = s.lv;
    if ((s.sk ?? '') !== this.skin) this.applySkin(s.sk ?? '');
    this.showGun(s.w, s.gs ?? '');
    if (s.n && s.n !== this.name) {
      this.name = s.n;
      this.group.remove(this.tag);
      this.tag = makeTag(s.n, this.color);
      this.tag.position.y = 2.25;
      this.group.add(this.tag);
    }
    this.last = performance.now();
  }

  update(dt: number, time: number) {
    const before = this.pos.clone();
    if (this.pos.lengthSq() === 0) this.pos.copy(this.netPos);
    this.pos.lerp(this.netPos, Math.min(1, dt * 14));
    let d = this.netYaw - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * Math.min(1, dt * 14);
    const speed = before.distanceTo(this.pos) / Math.max(dt, 1e-3);
    const moving = speed > 0.5;
    if (moving) this.walk += dt * speed * 1.6;
    const P = this.parts;
    this.group.position.copy(this.pos);
    // player yaw faces -Z at 0; the model faces +Z
    this.group.rotation.y = this.yaw + Math.PI;
    const swing = moving ? Math.sin(this.walk) * 0.55 : 0;
    P.legL.rotation.x = swing;
    P.legR.rotation.x = -swing;
    P.kneeL.rotation.x = moving ? Math.max(0, -Math.sin(this.walk)) * 0.7 : 0;
    P.kneeR.rotation.x = moving ? Math.max(0, Math.sin(this.walk)) * 0.7 : 0;
    const crouchDrop = this.crouch ? 0.4 : 0;
    P.hips.position.y = 0.95 - crouchDrop + (moving ? Math.abs(Math.cos(this.walk)) * 0.04 : Math.sin(time * 2) * 0.006);
    if (this.crouch) {
      P.kneeL.rotation.x = 1.1;
      P.kneeR.rotation.x = 1.1;
      P.legL.rotation.x = -0.6 + swing * 0.3;
      P.legR.rotation.x = -0.6 - swing * 0.3;
    }
    P.torso.rotation.x = -this.pitch * 0.8;
    P.head.rotation.x = -this.pitch * 0.25;
    P.armR.rotation.x = -0.55 - (this.held === 'knife' ? 0.6 : 0);
    this.group.visible = this.alive && !this.hidden;
    // in battle, name tags don't show through walls
    (this.tag.material as THREE.SpriteMaterial).depthTest = this.battle;
    P.visor.emissiveIntensity = this.interact ? 4 + Math.sin(time * 20) * 2 : 4;
  }

  /** Ray against the body (a few spheres). Returns distance and whether it hit the head. */
  raycast(o: THREE.Vector3, d: THREE.Vector3, maxT: number): { dist: number; head: boolean } | null {
    if (!this.alive) return null;
    let best: { dist: number; head: boolean } | null = null;
    const c = new THREE.Vector3();
    for (const [hs, hc, r, head] of SPH) {
      c.set(this.pos.x, this.pos.y + (this.crouch ? hc : hs), this.pos.z);
      const ox = o.x - c.x;
      const oy = o.y - c.y;
      const oz = o.z - c.z;
      const b = ox * d.x + oy * d.y + oz * d.z;
      const cc = ox * ox + oy * oy + oz * oz - r * r;
      const disc = b * b - cc;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t < 0 || t > maxT) continue;
      if (!best || t < best.dist) best = { dist: t, head: !!head };
    }
    return best;
  }

  /** Is a point inside the body (for spears and knives)? */
  contains(p: THREE.Vector3, pad = 0) {
    if (!this.alive) return null;
    for (const [hs, hc, r, head] of SPH) {
      const y = this.pos.y + (this.crouch ? hc : hs);
      if ((p.x - this.pos.x) ** 2 + (p.y - y) ** 2 + (p.z - this.pos.z) ** 2 < (r + pad) ** 2) return { head: !!head };
    }
    return null;
  }

  /** World position of the gun muzzle (for tracers). */
  muzzle() {
    return this.parts.muzzle.getWorldPosition(new THREE.Vector3());
  }

  target(): Target {
    return { id: this.id, pos: this.pos, eyeY: this.pos.y + (this.crouch ? 1.0 : 1.62), alive: this.alive };
  }
}

function makeTag(name: string, color: number) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.font = 'bold 30px Bahnschrift, Arial Narrow, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  const w = Math.min(250, ctx.measureText(name).width + 24);
  ctx.fillRect(128 - w / 2, 10, w, 42);
  ctx.fillStyle = '#' + color.toString(16).padStart(6, '0');
  ctx.fillText(name, 128, 42);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  s.scale.set(1.2, 0.3, 1);
  s.renderOrder = 20;
  return s;
}
