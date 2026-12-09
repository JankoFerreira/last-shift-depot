import * as THREE from 'three';
import { buildOperatorModel, OperatorParts } from './OperatorModel';
import { patternTexture, paintWeapon, shade, type SkinColors } from './skins';
import { TITLES } from './extras';

// ---------------------------------------------------------------- battle camouflage
/** Suits blend into each battle map: the default suit wears the map's camo, bought skins are toned towards it. */
const FIELD_CAMO: Record<string, SkinColors> = {
  ember: { armor: 0x4f5a36, visor: 0x6a7a4a, pattern: 'camo', palette: [0x5e6a3e, 0x3a4428, 0x262a1c] },
  canyon: { armor: 0xa88b62, visor: 0x8a6a48, pattern: 'camo', palette: [0xb89a6e, 0x8a6a48, 0x5e4630] },
  frost: { armor: 0xc4cad0, visor: 0x9aa2aa, pattern: 'splinter', palette: [0xe2e6ea, 0x9aa2aa, 0x6a727a] },
  town: { armor: 0x77704f, visor: 0x6a6448, pattern: 'multicam', palette: [0x8a8060, 0x5e5640, 0x3a3628] },
  farm: { armor: 0x4a5232, visor: 0x5a6440, pattern: 'camo', palette: [0x56603a, 0x363e24, 0x22261a] },
};
/** How far bought skins are pulled towards the map's colours in a battle. */
const SKIN_BLEND = 0.35;
/** Name tags over enemies only show within this range in battles (and never on hidden players). */
export const TAG_RANGE = 20;
let battleField = '';
/** Set by the battle when a map loads ('' when it ends). */
export function setBattleCamo(fieldId: string) {
  battleField = fieldId;
}
import { STORE_BY_ID } from './store';
import type { Target } from './Enemies';
import { MODEL_BUILDERS, type WeaponId } from './weapons';
import { MASTERY_CAMOS, type VehicleId } from './extras';
import { vehicleModel } from './battle/Vehicles';
import { addHelmet, addVest, type GearMeshes } from './armorModels';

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
  gc?: number; // mastery camo level on the held gun
  vh?: [string, number, number, number, number, number, number, number]; // vehicle: kind, x, y, z, yaw, pitch, roll, driving
  dr?: [number, number, number]; // attack drone
  em?: string; // dancing
  hd?: 'h' | 't'; // hiding: in a foxhole or up a tree
  ti?: string; // prestige title id
  fi?: number; // on fire
  am?: string; // special rounds loaded
  av?: string; // vest: k kevlar, p plate carrier, j juggernaut
  ar?: number; // armour left, 0..1
  hm?: string; // helmet still on: b ballistic, t titan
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
  private camoField = '';
  applySkin(id: string) {
    this.skin = id;
    this.camoField = battleField;
    const camo = battleField ? FIELD_CAMO[battleField] : undefined;
    const c = id ? STORE_BY_ID[id]?.colors : camo;
    this.animated = !!c?.animated;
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
    if (camo) {
      // bought skins keep their look but take on the map's colours; glows go dim
      if (id) {
        const tone = new THREE.Color(camo.armor);
        P.suit.color.lerp(tone, SKIN_BLEND);
        P.armor.color.lerp(tone, SKIN_BLEND);
        P.armor.metalness = Math.min(P.armor.metalness, 0.4);
        P.armor.roughness = Math.max(P.armor.roughness, 0.5);
      }
      P.core.emissiveIntensity = 0.3;
      P.team.emissiveIntensity = 0.2;
    } else {
      P.core.emissiveIntensity = 3;
      P.team.emissiveIntensity = 1.6;
    }
  }
  /** hiding in a foxhole or up a tree (from their state) */
  hiding: '' | 'h' | 't' = '';
  title = '';
  burning = false;
  ammo = '';

  /** armour left 0..1 (shooters get a blue hitmarker while it's up) */
  armorFrac = 0;
  private vestCode = '';
  private helmCode = '';
  private vestMesh: GearMeshes | null = null;
  private helmMesh: GearMeshes | null = null;
  private setGear(s: PState) {
    const P = this.parts;
    const av = s.av ?? '';
    if (av !== this.vestCode) {
      for (const o of this.vestMesh?.all ?? []) o.parent?.remove(o);
      P.torso.scale.setScalar(1);
      this.vestMesh = av ? addVest(P, av) : null;
      this.vestCode = av;
    }
    this.armorFrac = s.ar ?? 0;
    for (const o of this.vestMesh?.plates ?? []) o.visible = this.armorFrac > 0;
    const hm = s.hm ?? '';
    if (hm !== this.helmCode) {
      for (const o of this.helmMesh?.all ?? []) o.parent?.remove(o);
      this.helmMesh = hm ? addHelmet(P, hm) : null;
      this.helmCode = hm;
    }
  }

  gunSkin = '';
  private animated = false;
  veh: PState['vh'];
  private vehMesh: THREE.Group | null = null;
  private vehKind = '';
  emote = '';
  private emoteT = 0;
  private bountyTag: THREE.Sprite | null = null;
  bounty = 0;
  /** A price on their head: shown over the name tag. */
  setBounty(n: number) {
    if (n === this.bounty) return;
    this.bounty = n;
    if (this.bountyTag) this.group.remove(this.bountyTag);
    this.bountyTag = null;
    if (n > 0) {
      this.bountyTag = makeTag(`◉ ${n} BOUNTY`, 0xffb21a);
      this.bountyTag.position.y = 2.6;
      this.group.add(this.bountyTag);
    }
  }
  /** Their vehicle (if they've called it). */
  private updateVehicle(dt: number) {
    const v = this.veh;
    const scene = this.group.parent;
    if (!v || !scene) {
      if (this.vehMesh) this.vehMesh.parent?.remove(this.vehMesh);
      this.vehMesh = null;
      return;
    }
    if (!this.vehMesh || this.vehKind !== v[0]) {
      if (this.vehMesh) this.vehMesh.parent?.remove(this.vehMesh);
      this.vehMesh = vehicleModel(v[0] as VehicleId);
      this.vehKind = v[0];
      this.vehMesh.position.set(v[1], v[2], v[3]);
      scene.add(this.vehMesh);
    }
    const m = this.vehMesh;
    if (m.parent !== scene) scene.add(m);
    m.position.lerp(new THREE.Vector3(v[1], v[2], v[3]), Math.min(1, dt * 12));
    m.rotation.set(v[5], v[4], -v[6], 'YXZ');
    for (const w of (m.userData.wheels as THREE.Mesh[] | undefined) ?? []) w.rotation.x += dt * 8 * (v[7] ? 1 : 0);
  }
  /** Dances (bought in the store, B to play; also when they win). */
  private updateEmote(dt: number, P: OperatorParts) {
    if (!this.emote) return;
    this.emoteT += dt;
    const t = this.emoteT;
    if (this.emote === 'spin') this.group.rotation.y += t * 6;
    else if (this.emote === 'jacks') {
      const k = Math.abs(Math.sin(t * 6));
      P.armL.rotation.set(0, 0, 0.3 + k * 2.4);
      P.armR.rotation.set(0, 0, -0.3 - k * 2.4);
      P.legL.rotation.z = k * 0.35;
      P.legR.rotation.z = -k * 0.35;
      P.hips.position.y += k * 0.15;
    } else if (this.emote === 'wave') {
      P.armR.rotation.set(-2.9, 0, -0.3 + Math.sin(t * 9) * 0.4);
      P.elbowR.rotation.x = -0.4;
    } else if (this.emote === 'floss') {
      const k = Math.sin(t * 8);
      P.armL.rotation.set(0.2, 0, 0.5 + k * 0.6);
      P.armR.rotation.set(0.2, 0, -0.5 + k * 0.6);
      P.hips.rotation.y = -k * 0.35;
    }
  }
  private guns = new Map<WeaponId, THREE.Group>();
  held: WeaponId | '' = '';
  /** Show the gun they're actually holding, in their gun skin. */
  private showGun(w: WeaponId, gsIn: string, gc = 0) {
    const gs = gc ? `m${gc}` : gsIn;
    if (w === this.held && gs === this.gunSkin) return;
    const colorsOf = (k: string) => (k.startsWith('m') ? MASTERY_CAMOS[Number(k.slice(1))] ?? null : k ? STORE_BY_ID[k]?.colors ?? null : null);
    if (gs !== this.gunSkin) {
      this.gunSkin = gs;
      const colors = colorsOf(gs);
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
      paintWeapon(m.group, colorsOf(gs));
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
    this.showGun(s.w, s.gs ?? '', s.gc ?? 0);
    this.setGear(s);
    this.hiding = s.hd ?? '';
    this.burning = !!s.fi;
    this.ammo = s.am ?? '';
    this.veh = s.vh;
    if ((s.em ?? '') !== this.emote) {
      this.emote = s.em ?? '';
      this.emoteT = 0;
    }
    if ((s.n && s.n !== this.name) || (s.ti ?? '') !== this.title) {
      if (s.n) this.name = s.n;
      this.title = s.ti ?? '';
      this.group.remove(this.tag);
      this.tag = makeTag(this.name, this.color, TITLES[this.title]?.name, TITLES[this.title]?.gold);
      this.tag.position.y = 2.25;
      this.group.add(this.tag);
    }
    this.last = performance.now();
  }

  update(dt: number, time: number, cam?: THREE.Vector3) {
    if (this.camoField !== battleField) this.applySkin(this.skin);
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
    this.updateVehicle(dt);
    if (!this.emote) {
      // back to holding the gun
      P.armL.rotation.set(-0.95, 0, 0.55);
      P.armR.rotation.y = 0;
      P.armR.rotation.z = -0.15;
      P.elbowR.rotation.x = -1.15;
      P.hips.rotation.y = 0;
      P.legL.rotation.z = P.legR.rotation.z = 0;
    }
    this.updateEmote(dt, P);
    if (this.animated) {
      // crate skins shimmer through colours
      const h = (time * 0.06) % 1;
      P.armor.color.setHSL(h, 0.45, 0.72);
      P.suit.color.setHSL((h + 0.5) % 1, 0.4, 0.7);
      P.visor.emissive.setHSL((h + 0.25) % 1, 1, 0.55);
    }
    this.group.visible = this.alive && !this.hidden;
    // in battle, name tags don't show through walls, only show up close, and never give away a hider
    (this.tag.material as THREE.SpriteMaterial).depthTest = this.battle;
    this.tag.visible = !this.battle || (!this.hiding && !!cam && cam.distanceTo(this.pos) < TAG_RANGE);
    const glow = battleField && !this.animated ? 0.45 : 4;
    P.visor.emissiveIntensity = this.interact ? glow + Math.sin(time * 20) * glow * 0.5 : glow;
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

function makeTag(name: string, color: number, title?: string, gold?: boolean) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = title ? 96 : 64;
  const ctx = c.getContext('2d')!;
  ctx.textAlign = 'center';
  const top = title ? 32 : 0;
  if (title) {
    // prestige title over the name
    ctx.font = 'bold 22px Bahnschrift, Arial Narrow, sans-serif';
    const tw = Math.min(250, ctx.measureText(title.toUpperCase()).width + 18);
    ctx.fillStyle = gold ? 'rgba(80,56,0,0.8)' : 'rgba(0,0,0,0.55)';
    ctx.fillRect(128 - tw / 2, 6, tw, 28);
    ctx.fillStyle = gold ? '#ffd24a' : '#d8dde4';
    if (gold) {
      ctx.shadowColor = '#ffb21a';
      ctx.shadowBlur = 10;
    }
    ctx.fillText(title.toUpperCase(), 128, 28);
    ctx.shadowBlur = 0;
  }
  ctx.font = 'bold 30px Bahnschrift, Arial Narrow, sans-serif';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  const w = Math.min(250, ctx.measureText(name).width + 24);
  ctx.fillRect(128 - w / 2, 10 + top, w, 42);
  ctx.fillStyle = '#' + color.toString(16).padStart(6, '0');
  ctx.fillText(name, 128, 42 + top);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  s.scale.set(1.2, title ? 0.45 : 0.3, 1);
  s.renderOrder = 20;
  return s;
}
