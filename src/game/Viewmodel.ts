import { AMMO, ATT_TIER_KILLS, ammoId, type AmmoId } from './ammo';
import * as THREE from 'three';
import { muzzleTexture } from './textures';
import { paintWeapon, SkinColors } from './skins';
import { ATT_EFFECT, ATT_GUNS, AttKind, AttSet } from './attachments';
import { GUNS, PISTOLS, MODEL_BUILDERS, WEAPONS, WeaponDef, WeaponId, WeaponModel } from './weapons';

export type FireResult = 'fired' | 'empty' | 'busy' | 'none';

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
const smooth = (a: number, b: number, t: number) => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

const HIP = new THREE.Vector3(0.13, -0.125, -0.4);

export interface ViewUpdate {
  lookDX: number;
  lookDY: number;
  bobPhase: number;
  speed01: number;
  sprinting: boolean;
  grounded: boolean;
  vy: number;
  crouched: boolean;
}

export class Viewmodel {
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  slots: WeaponId[] = ['rifle', 'pistol'];
  slot = 0;
  ammo = Object.fromEntries(Object.values(WEAPONS).map((w) => [w.id, w.magSize])) as Record<WeaponId, number>;
  /** Spare rounds per gun. Only used when `infinite` is off (battle mode). */
  reserve = Object.fromEntries(Object.values(WEAPONS).map((w) => [w.id, 0])) as Record<WeaponId, number>;
  /** The sidearm you always carry (bought in the store: Viper, Needle, Ironclad). */
  sidearm: WeaponId = 'pistol';
  infinite = true;
  private swingT = 0;
  reloading = false;
  reloadT = 0;
  adsT = 0; // 0 hip .. 1 aimed
  wantAds = false;
  bloomV = 0;
  overdrive = false;
  private cooldown = 0;
  private root = new THREE.Group();
  private gun = new THREE.Group();
  private models = new Map<WeaponId, WeaponModel>();
  /** Attachments bought during a match, per gun. */
  /** attachments fitted during a match (U menu), lost when the gun is dropped */
  mods = new Map<WeaponId, AttSet>();
  /** attachments bought in the store: always on that kind of gun */
  owned: Record<string, AttSet> = {};
  private skin: SkinColors | null = null;
  private flash: THREE.Group;
  private flashT = 0;
  private flashFresh = false;
  flashLight: THREE.PointLight;
  private kickZ = spring();
  private kickRot = spring();
  private kickYaw = spring();
  private actionT = 0; // slide / pump / bolt cycle timer
  private actionDur = 0.075;
  private swayX = 0;
  private swayY = 0;
  private sprintBlend = 0;
  private equipT = 0;
  private lowerT = 0;
  private pendingSlot = -1;
  private throwT = 0;
  private marks = new Set<string>();
  private cycleMarks = new Set<string>();
  muzzleWorld = new THREE.Vector3();
  onSound: (name: 'magOut' | 'magIn' | 'slide' | 'pump' | 'bolt' | 'switch') => void = () => {};
  onReloadDone: () => void = () => {};
  onSwitch: () => void = () => {};

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(58, aspect, 0.01, 10);
    this.scene.add(this.camera);
    this.camera.add(this.root);
    this.root.position.copy(HIP);
    this.root.rotation.y = 0.05;
    this.root.add(this.gun);

    this.scene.add(new THREE.HemisphereLight(0x8fa4c8, 0x202020, 1.2));
    const key = new THREE.DirectionalLight(0xffe8cc, 2.6);
    key.position.set(1, 2, 1);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x6688ff, 1.2);
    rim.position.set(-2, 0.5, -1);
    this.scene.add(rim);
    this.flashLight = new THREE.PointLight(0xffb060, 0, 2, 1.5);
    this.flashLight.position.set(0.1, -0.06, -0.8);
    this.camera.add(this.flashLight);

    this.flash = new THREE.Group();
    const flashMat = new THREE.MeshBasicMaterial({ map: muzzleTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flash.add(new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), flashMat));
    const p2 = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.22), flashMat);
    p2.rotation.x = Math.PI / 2;
    p2.position.z = -0.06;
    this.flash.add(p2);
    const p3 = p2.clone();
    p3.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    this.flash.add(p3);
    this.flash.visible = false;
  }

  get def(): WeaponDef {
    return WEAPONS[this.slots[this.slot]];
  }
  get id(): WeaponId {
    return this.slots[this.slot];
  }
  get currentAmmo() {
    return this.ammo[this.id];
  }
  /** Attachments on a gun: the best of what you own and what you fitted this match. */
  attOf(id: WeaponId): AttSet {
    const o = this.owned[id] ?? {};
    const m = this.mods.get(id) ?? {};
    const out: AttSet = {};
    for (const k of ['scope', 'grip', 'silencer', 'mag'] as AttKind[]) {
      const t = Math.max(o[k] ?? 0, m[k] ?? 0);
      if (t) out[k] = t;
    }
    return out;
  }
  get mod() {
    return this.attOf(this.id);
  }
  /** Rounds in a full magazine (bigger with an extended or drum mag). */
  magOf(id: WeaponId) {
    const base = WEAPONS[id].magSize;
    if (base <= 1) return base;
    const am = this.ammoOf(id);
    return Math.max(1, Math.round(base * ATT_EFFECT.mag[this.attOf(id).mag ?? 0] * (am ? AMMO[am].mag : 1)));
  }
  /** special rounds loaded per gun (from the profile, only ones you own) */
  private ammoSel: Record<string, AmmoId> = {};
  setAmmo(sel: Record<string, AmmoId> | undefined, owned: string[]) {
    this.ammoSel = {};
    for (const [gun, a] of Object.entries(sel ?? {})) if (owned.includes(ammoId(gun, a))) this.ammoSel[gun] = a;
  }
  ammoOf(id: WeaponId): AmmoId | undefined {
    return this.ammoSel[id];
  }
  get magSize() {
    return this.magOf(this.id);
  }
  /** Scoped weapon fully aimed: the game hides the model and shows the scope overlay. */
  get scoped() {
    return (this.def.scope || (this.mod.scope ?? 0) >= ATT_EFFECT.overlayFrom) && this.adsT > 0.85 && !this.reloading;
  }
  /** ADS field of view: a scope zooms in further. */
  get adsFov() {
    const t = this.mod.scope ?? 0;
    return t ? Math.min(this.def.adsFov, ATT_EFFECT.scopeFov[t]) : this.def.adsFov;
  }
  get recoilMul() {
    return ATT_EFFECT.recoil[this.mod.grip ?? 0];
  }
  get spreadMul() {
    return ATT_EFFECT.spread[this.mod.grip ?? 0];
  }
  get damageMul() {
    return ATT_EFFECT.silencerDamage[this.mod.silencer ?? 0];
  }
  get silenced() {
    return (this.mod.silencer ?? 0) > 0;
  }

  /** The next tier this gun can take for an attachment (0 = maxed or not allowed). */
  /** kills per gun (better tiers unlock with kills) */
  kills: Record<string, number> = {};
  nextTier(kind: AttKind, id: WeaponId = this.id) {
    const allowed = ATT_GUNS[id]?.[kind] ?? [];
    const cur = this.attOf(id)[kind] ?? 0;
    return allowed.find((t) => t > cur && (ATT_TIER_KILLS[t] ?? 0) <= (this.kills[id] ?? 0)) ?? 0;
  }

  /** Fit the next tier of an attachment for this match. */
  attach(what: AttKind) {
    const id = this.id;
    const t = this.nextTier(what);
    if (!t) return false;
    this.mods.set(id, { ...(this.mods.get(id) ?? {}), [what]: t });
    this.refreshAttachments(id);
    return true;
  }

  /** A picked-up gun brings its attachments with it (for as long as you hold it). */
  fitMods(id: WeaponId, att: AttSet) {
    const cur = this.mods.get(id) ?? {};
    const out: AttSet = { ...cur };
    for (const k of ['scope', 'grip', 'silencer', 'mag'] as AttKind[]) if ((att[k] ?? 0) > (out[k] ?? 0) && ATT_GUNS[id]?.[k]?.includes(att[k]!)) out[k] = att[k];
    this.mods.set(id, out);
    this.refreshAttachments(id);
    // a bigger mag means a fuller one too
    this.ammo[id] = Math.max(this.ammo[id], Math.min(this.magOf(id), this.ammo[id] + (this.magOf(id) - WEAPONS[id].magSize)));
  }

  /** Store attachments changed (profile loaded or something bought). */
  setOwned(att: Record<string, AttSet> | undefined) {
    this.owned = att ?? {};
    for (const id of this.models.keys()) this.refreshAttachments(id);
  }

  /** Rebuild the attachment meshes on a gun model to match what's fitted. */
  private refreshAttachments(id: WeaponId) {
    const m = this.models.get(id);
    if (!m) return;
    const old: THREE.Object3D[] = [];
    m.group.traverse((o) => o.userData.attachment && old.push(o));
    for (const o of old) o.parent?.remove(o);
    const d = WEAPONS[id];
    m.flashAnchor.position.set(...d.muzzle);
    const a = this.attOf(id);
    const dark = new THREE.MeshStandardMaterial({ color: 0x1c1e22, metalness: 0.6, roughness: 0.45 });
    const add = (o: THREE.Object3D, what: string) => {
      o.userData.attachment = what;
      m.group.add(o);
    };
    if (a.silencer) {
      const part = new THREE.Group();
      const len = a.silencer === 2 ? 0.2 : 0.16;
      const r = a.silencer === 2 ? 0.021 : 0.018;
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14), dark);
      c.rotation.x = Math.PI / 2;
      c.position.set(d.muzzle[0], d.muzzle[1], d.muzzle[2] - len / 2 + 0.01);
      part.add(c);
      if (a.silencer === 2) {
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.002, r + 0.002, 0.012, 14), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffb21a, emissiveIntensity: 1.2 }));
        ring.rotation.x = Math.PI / 2;
        ring.position.set(d.muzzle[0], d.muzzle[1], d.muzzle[2] - len + 0.03);
        part.add(ring);
      }
      m.flashAnchor.position.z = d.muzzle[2] - len + 0.01;
      add(part, 'silencer');
    }
    if (a.scope && !d.scope) {
      const part = new THREE.Group();
      // magnified scopes sit on top (the screen shows the scope view); reflex sights sit right on the
      // line you aim along, so the dot is where the bullet goes and nothing blocks the window
      const y = a.scope <= 2 ? d.sightY : d.sightY + 0.03;
      const z = d.adsZ * 0.2 - 0.05;
      if (a.scope <= 2) {
        // a thin open frame, mounted from below; the glass in the middle stays clear
        const R = a.scope === 2 ? 0.024 : 0.02;
        const frame = new THREE.Mesh(new THREE.TorusGeometry(R, 0.0018, 6, 28), dark);
        frame.position.set(0, y, z - 0.015);
        part.add(frame);
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.01, 0.04), dark);
        base.position.set(0, y - R - 0.006, z - 0.01);
        part.add(base);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.006, 0.006), dark);
        post.position.set(0, y - R - 0.0005, z - 0.015);
        part.add(post);
        // the reticle: a tiny crisp dot inside a thin ring (holo: a bigger blue ring with ticks)
        const col = a.scope === 2 ? 0x5fd0ff : 0xff2a2a;
        const retMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
        const ret = new THREE.Group();
        ret.position.set(0, y, z - 0.013);
        ret.renderOrder = 5;
        ret.add(new THREE.Mesh(new THREE.CircleGeometry(0.00055, 10), retMat));
        const rr = a.scope === 2 ? 0.0085 : 0.0055;
        ret.add(new THREE.Mesh(new THREE.RingGeometry(rr, rr + 0.0006, 40), retMat));
        if (a.scope === 2)
          for (let i = 0; i < 4; i++) {
            const t = new THREE.Mesh(new THREE.PlaneGeometry(0.0006, 0.0028), retMat);
            const ang = (i * Math.PI) / 2;
            t.position.set(Math.sin(ang) * (rr + 0.0022), Math.cos(ang) * (rr + 0.0022), 0);
            t.rotation.z = -ang;
            ret.add(t);
          }
        part.add(ret);
      } else {
        const len = a.scope === 4 ? 0.24 : 0.16;
        const r = a.scope === 4 ? 0.02 : 0.017;
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14), dark);
        tube.rotation.x = Math.PI / 2;
        tube.position.set(0, y, z);
        part.add(tube);
        for (const s of [-1, 1]) {
          const bell = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.35, r, 0.03, 14), dark);
          bell.rotation.x = (Math.PI / 2) * s;
          bell.position.set(0, y, z + (len / 2) * -s);
          part.add(bell);
        }
        const lens = new THREE.Mesh(new THREE.CircleGeometry(r * 1.2, 14), new THREE.MeshBasicMaterial({ color: 0x4fa8ff, transparent: true, opacity: 0.5 }));
        lens.position.set(0, y, z - len / 2 - 0.016);
        lens.rotation.y = Math.PI;
        part.add(lens);
      }
      add(part, 'scope');
    }
    // an add-on reflex sight replaces the gun's own built-in sight reticle (no double dots)
    if (m.reticle) {
      const builtIn = m.reticle.parent && m.reticle.parent !== m.group ? m.reticle.parent : m.reticle;
      builtIn.visible = !(a.scope && a.scope <= 2 && !d.scope);
    }
    if (a.grip) {
      const part = new THREE.Group();
      const g = new THREE.Mesh(new THREE.BoxGeometry(0.024, a.grip === 2 ? 0.05 : 0.07, 0.03), dark);
      g.position.set(0, -0.03, d.muzzle[2] * 0.45);
      if (a.grip === 2) g.rotation.x = -0.6;
      part.add(g);
      add(part, 'grip');
    }
    if (a.mag && m.mag) {
      // a longer box mag (or a drum) under the gun
      const part = new THREE.Group();
      m.group.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(m.mag);
      const size = box.getSize(new THREE.Vector3());
      const c = box.getCenter(new THREE.Vector3());
      m.mag.worldToLocal(c);
      const ext = a.mag === 2 ? new THREE.Mesh(new THREE.CylinderGeometry(Math.max(size.z, 0.03) * 0.75, Math.max(size.z, 0.03) * 0.75, Math.max(size.x, 0.02) * 1.6, 16), dark) : new THREE.Mesh(new THREE.BoxGeometry(Math.max(size.x, 0.015), size.y * 0.45, Math.max(size.z, 0.02)), dark);
      if (a.mag === 2) ext.rotation.z = Math.PI / 2;
      ext.position.set(c.x, c.y - size.y * (a.mag === 2 ? 0.55 : 0.6), c.z);
      part.add(ext);
      part.userData.attachment = 'mag';
      m.mag.add(part); // rides with the magazine when reloading
    }
  }

  /** Recolour every gun with a store gun skin (or back to factory with null). */
  setSkin(skin: SkinColors | null) {
    this.skin = skin;
    for (const m of this.models.values()) this.paint(m);
  }
  /** mastery camos per gun (they beat the global gun skin) */
  private camos: Record<string, SkinColors> = {};
  setCamos(c: Record<string, SkinColors>) {
    this.camos = c;
    for (const [id, m] of this.models) paintWeapon(m.group, this.camos[id] ?? this.skin);
  }
  private paint(m: WeaponModel) {
    const id = [...this.models.entries()].find(([, x]) => x === m)?.[0];
    paintWeapon(m.group, (id && this.camos[id]) || this.skin);
  }
  get busy() {
    return this.reloading || this.lowerT > 0 || this.equipT > 0.15 || this.throwT > 0;
  }
  get isGun() {
    return GUNS.includes(this.id);
  }
  get currentReserve() {
    return this.infinite ? Infinity : this.reserve[this.id];
  }

  setAspect(a: number) {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }

  private model(id: WeaponId) {
    let m = this.models.get(id);
    if (!m) {
      m = MODEL_BUILDERS[id]();
      m.group.visible = false;
      this.models.set(id, m);
      this.paint(m);
      this.gun.add(m.group);
      this.refreshAttachments(id);
    }
    return m;
  }

  /** Attachments go with the gun when you drop it. */
  stripMods(id: WeaponId) {
    this.mods.delete(id);
    this.refreshAttachments(id);
  }

  /** Take every attachment off (new match). */
  clearMods() {
    this.mods.clear();
    for (const id of this.models.keys()) this.refreshAttachments(id);
  }

  setLoadout(primary: WeaponId) {
    this.infinite = true;
    this.slots = [primary, this.sidearm];
    for (const id of Object.keys(this.ammo) as WeaponId[]) this.ammo[id] = this.magOf(id);
    this.slot = 0;
    this.reset();
  }

  /** Battle mode: just the pistol with 7 rounds and nothing spare. */
  setBattleLoadout() {
    this.infinite = false;
    this.slots = [this.sidearm];
    for (const id of Object.keys(this.ammo) as WeaponId[]) {
      this.ammo[id] = 0;
      this.reserve[id] = 0;
    }
    this.ammo[this.sidearm] = Math.min(7, this.magOf(this.sidearm));
    this.ammo.knife = 1;
    this.slot = 0;
    this.reset();
  }

  has(id: WeaponId) {
    return this.slots.includes(id);
  }

  /** Battle mode pickup. Guns replace your primary; returns the gun that was dropped, if any. */
  give(id: WeaponId): WeaponId | null {
    let dropped: WeaponId | null = null;
    if (id === 'spear') {
      if (!this.has('spear')) this.slots.push('spear');
      this.ammo.spear = Math.min(WEAPONS.spear.magSize, this.ammo.spear + 1);
    } else if (id === 'knife') {
      if (!this.has('knife')) this.slots.push('knife');
    } else if (PISTOLS.includes(id)) {
      // any pistol pickup tops up the sidearm
      this.reserve[this.sidearm] += this.magOf(this.sidearm);
    } else if (this.has(id)) {
      this.reserve[id] += this.magOf(id) * 2;
    } else {
      const cur = this.slots.find((s) => !PISTOLS.includes(s) && GUNS.includes(s));
      if (cur) {
        dropped = cur;
        this.stripMods(cur);
        this.slots[this.slots.indexOf(cur)] = id;
      } else this.slots.unshift(id);
      this.ammo[id] = this.magOf(id);
      this.reserve[id] = this.magOf(id) * 2;
      this.slot = this.slots.indexOf(id);
      this.reset();
    }
    this.sortSlots();
    return dropped;
  }

  /** Ammo box: spare rounds for every gun you carry. */
  addAmmo() {
    for (const id of this.slots) if (GUNS.includes(id)) this.reserve[id] += Math.ceil(this.magOf(id) * 1.5);
  }

  /** Keep a stable order: primary, pistol, knife, spear. */
  private sortSlots() {
    const cur = this.id;
    const order = (w: WeaponId) => (PISTOLS.includes(w) ? 1 : w === 'knife' ? 2 : w === 'spear' ? 3 : 0);
    this.slots.sort((a, b) => order(a) - order(b));
    this.slot = Math.max(0, this.slots.indexOf(cur));
  }

  private showCurrent() {
    for (const [id, m] of this.models) m.group.visible = id === this.id;
    const m = this.model(this.id);
    m.group.visible = true;
    m.flashAnchor.add(this.flash);
    this.flash.scale.setScalar(this.def.flashScale);
  }

  reset() {
    this.reloading = false;
    this.reloadT = 0;
    this.cooldown = 0;
    this.equipT = 0.45;
    this.lowerT = 0;
    this.pendingSlot = -1;
    this.throwT = 0;
    this.adsT = 0;
    this.wantAds = false;
    this.bloomV = 0;
    this.kickZ = spring();
    this.kickRot = spring();
    this.kickYaw = spring();
    this.actionT = 0;
    this.showCurrent();
  }

  /** Refill every gun (used between arenas). */
  refill() {
    for (const id of Object.keys(this.ammo) as WeaponId[]) this.ammo[id] = this.magOf(id);
  }

  switchTo(slot: number) {
    if (slot === this.slot && this.pendingSlot === -1) return false;
    if (slot < 0 || slot >= this.slots.length) return false;
    if (this.pendingSlot === slot) return false;
    this.reloading = false;
    this.pendingSlot = slot;
    this.lowerT = 0.16;
    this.onSound('switch');
    return true;
  }

  toggle() {
    return this.switchTo((this.slot + 1) % this.slots.length);
  }

  /** Called once per frame with the trigger state. */
  trigger(pressed: boolean, held: boolean): FireResult {
    const d = this.def;
    const wantShot = d.mode === 'auto' ? held || pressed : pressed;
    if (!wantShot) return 'none';
    if (this.busy || this.cooldown > 0) return pressed ? 'busy' : 'none';
    if (d.mode === 'melee') {
      this.cooldown = 60 / d.rpm;
      this.swingT = 0.32;
      return 'fired';
    }
    if (this.ammo[this.id] <= 0) return pressed ? 'empty' : 'none';
    if (d.mode === 'throw') {
      this.ammo[this.id]--;
      this.cooldown = 60 / d.rpm;
      this.throwT = 0.55;
      return 'fired';
    }
    if (!this.overdrive) this.ammo[this.id]--;
    this.cooldown = (60 / d.rpm) * (this.overdrive ? 0.7 : 1) * (this.ammoSel[this.id] ? AMMO[this.ammoSel[this.id]].rate : 1);
    const adsMul = 1 - this.adsT * 0.55;
    this.kickZ.v += d.kickZ * adsMul;
    this.kickRot.v += d.kickRot * adsMul;
    this.kickYaw.v += (Math.random() - 0.5) * 4 * adsMul;
    this.bloomV = Math.min(0.06, this.bloomV + d.bloom);
    this.actionDur = d.mode === 'pump' ? 0.62 : d.mode === 'bolt' ? 0.85 : d.mode === 'auto' ? 0.05 : 0.075;
    this.actionT = this.actionDur;
    this.cycleMarks.clear();
    this.flashT = 0.045;
    this.flashFresh = true;
    this.flash.visible = !this.scoped;
    this.flash.rotation.z = Math.random() * Math.PI * 2;
    this.flash.scale.setScalar(d.flashScale * (0.8 + Math.random() * 0.5));
    return 'fired';
  }

  startReload() {
    if (!this.isGun) return false;
    if (this.reloading || this.lowerT > 0 || this.ammo[this.id] >= this.magSize) return false;
    if (!this.infinite && this.reserve[this.id] <= 0) return false;
    this.reloading = true;
    this.reloadT = 0;
    this.marks.clear();
    return true;
  }

  throwGrenade() {
    if (this.throwT > 0) return false;
    this.reloading = false;
    this.throwT = 0.55;
    return true;
  }

  /** Current cone half-angle in radians. */
  spread(speed01: number, grounded: boolean, crouched: boolean) {
    const d = this.def;
    let s = THREE.MathUtils.lerp(d.hipSpread, d.adsSpread, this.adsT);
    s += d.moveSpread * speed01 * (1 - this.adsT * 0.6);
    if (!grounded) s += 0.03;
    if (crouched) s *= 0.75;
    s += this.bloomV * (1 - this.adsT * 0.5);
    return s * this.spreadMul;
  }

  update(dt: number, o: ViewUpdate) {
    const camo = this.camos[this.id];
    if (camo?.animated) {
      // Dark Matter: the glow drifts through colours
      const h = (performance.now() / 6000) % 1;
      this.models.get(this.id)?.group.traverse((x) => {
        const m = (x as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m?.userData?.role === 'accent') m.emissive.setHSL(h, 1, 0.5);
      });
    }
    const d = this.def;
    const m = this.model(this.id);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.equipT = Math.max(0, this.equipT - dt);
    this.bloomV = Math.max(0, this.bloomV - dt * 0.12);
    stepSpring(this.kickZ, 520, 30, dt);
    stepSpring(this.kickRot, 420, 26, dt);
    stepSpring(this.kickYaw, 300, 24, dt);

    // weapon switching
    if (this.lowerT > 0) {
      this.lowerT -= dt;
      if (this.lowerT <= 0 && this.pendingSlot >= 0) {
        this.slot = this.pendingSlot;
        this.pendingSlot = -1;
        this.equipT = 0.3;
        this.cooldown = 0;
        this.showCurrent();
        this.onSwitch();
      }
    }
    if (this.throwT > 0) this.throwT = Math.max(0, this.throwT - dt);
    const swing = this.swingT > 0 ? Math.sin((1 - this.swingT / 0.32) * Math.PI) : 0;
    this.swingT = Math.max(0, this.swingT - dt);

    // ADS
    const canAds = this.wantAds && !this.reloading && this.lowerT <= 0 && this.throwT <= 0 && !(o.sprinting && !this.wantAds);
    this.adsT += ((canAds ? 1 : 0) - this.adsT) * Math.min(1, dt * (canAds ? 14 : 18));
    if (this.adsT < 0.001) this.adsT = 0;

    // action cycle (slide / pump / bolt)
    this.actionT = Math.max(0, this.actionT - dt);
    const ct = this.actionDur > 0 ? 1 - this.actionT / this.actionDur : 1;
    let actionZ = 0;
    let boltRot = 0;
    let pumpExtra = 0;
    if (this.actionT > 0) {
      if (d.mode === 'pump') {
        // pump back and forward, after the recoil settles
        actionZ = (smooth(0.2, 0.45, ct) - smooth(0.55, 0.85, ct)) * 0.09;
        pumpExtra = actionZ;
        if (ct > 0.22 && !this.cycleMarks.has('p')) {
          this.cycleMarks.add('p');
          this.onSound('pump');
        }
      } else if (d.mode === 'bolt') {
        boltRot = (smooth(0.15, 0.3, ct) - smooth(0.75, 0.9, ct)) * 1.1;
        actionZ = (smooth(0.3, 0.5, ct) - smooth(0.55, 0.75, ct)) * 0.07;
        if (ct > 0.3 && !this.cycleMarks.has('b')) {
          this.cycleMarks.add('b');
          this.onSound('bolt');
        }
      } else {
        actionZ = Math.sin(ct * Math.PI) * (d.mode === 'auto' ? 0.02 : 0.035);
      }
    }
    if (d.id === 'pistol' && this.ammo.pistol === 0 && !this.reloading && this.actionT <= 0.035) actionZ = 0.032; // slide lock

    // flash
    if (this.flashT > 0) {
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
      const t = this.reloadT / d.reloadTime;
      const tiltIn = smooth(0, 0.15, t) - smooth(0.85, 1.0, t);
      rTilt = tiltIn * 0.35;
      rRoll = tiltIn * 0.55;
      rDown = tiltIn * 0.04;
      if (m.mag) {
        if (t < 0.45) {
          magY = -smooth(0.15, 0.35, t) * 0.24;
          if (t > 0.38) magVis = false;
        } else magY = -(1 - smooth(0.45, 0.65, t)) * 0.24;
        if (t >= 0.15 && !this.marks.has('out')) {
          this.marks.add('out');
          this.onSound('magOut');
        }
        if (t >= 0.62 && !this.marks.has('in')) {
          this.marks.add('in');
          this.onSound('magIn');
        }
        if (t > 0.72 && t < 0.88) {
          if (d.mode === 'bolt') boltRot = Math.sin(((t - 0.72) / 0.16) * Math.PI) * 1.1;
          else actionZ = Math.sin(((t - 0.72) / 0.16) * Math.PI) * 0.04;
        }
        if (t >= 0.74 && !this.marks.has('slide')) {
          this.marks.add('slide');
          this.onSound(d.mode === 'bolt' ? 'bolt' : 'slide');
        }
      } else {
        // shotgun: thumb shells in, one bob per shell
        const shells = 4;
        const phase = smooth(0.12, 0.8, t) * shells;
        rDown += Math.abs(Math.sin(phase * Math.PI)) * 0.012;
        const k = Math.floor(phase);
        if (t > 0.12 && t < 0.8 && !this.marks.has('s' + k)) {
          this.marks.add('s' + k);
          this.onSound('magIn');
        }
        if (t > 0.84 && t < 0.98) pumpExtra = actionZ = Math.sin(((t - 0.84) / 0.14) * Math.PI) * 0.09;
        if (t >= 0.86 && !this.marks.has('pump')) {
          this.marks.add('pump');
          this.onSound('pump');
        }
      }
      if (t >= 1) {
        this.reloading = false;
        if (this.infinite) this.ammo[this.id] = this.magSize;
        else {
          const take = Math.min(this.magSize - this.ammo[this.id], this.reserve[this.id]);
          this.ammo[this.id] += take;
          this.reserve[this.id] -= take;
        }
        this.onReloadDone();
      }
    }
    void pumpExtra;
    if (m.mag) {
      m.mag.position.y = magY + (m.mag.userData.baseY ?? (m.mag.userData.baseY = m.mag.position.y));
      m.mag.visible = magVis;
    }
    if (d.mode === 'bolt' && m.extra) {
      m.extra.rotation.z = boltRot;
      m.extra.position.z = 0.06 + actionZ;
    } else {
      m.action.position.z = actionZ;
    }

    // sway lags the mouse (much less when aiming)
    const adsDamp = 1 - this.adsT * 0.85;
    this.swayX += (-o.lookDX * 0.0004 - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (o.lookDY * 0.0004 - this.swayY) * Math.min(1, dt * 10);
    this.swayX = Math.max(-0.04, Math.min(0.04, this.swayX));
    this.swayY = Math.max(-0.04, Math.min(0.04, this.swayY));

    const sprintTarget = o.sprinting && !this.reloading && this.cooldown <= 0 && this.adsT < 0.1 ? 1 : 0;
    this.sprintBlend += (sprintTarget - this.sprintBlend) * Math.min(1, dt * 10);

    const b = o.bobPhase;
    const bob = (o.grounded ? o.speed01 : 0) * adsDamp;
    const bx = Math.cos(b) * 0.012 * bob;
    const by = Math.abs(Math.sin(b)) * 0.012 * bob;
    const air = Math.max(-0.03, Math.min(0.03, -o.vy * 0.003)) * adsDamp;
    const equip = this.equipT > 0 ? (this.equipT / 0.45) ** 2 : 0;
    const lower = this.lowerT > 0 ? 1 - this.lowerT / 0.16 : 0;
    const thr = this.throwT > 0 ? Math.sin((1 - this.throwT / 0.55) * Math.PI) : 0;

    // root blends between hip and ADS poses
    const a = this.adsT;
    this.root.scale.setScalar(d.vmScale);
    this.root.position.set(
      THREE.MathUtils.lerp(d.hip[0], 0, a),
      THREE.MathUtils.lerp(d.hip[1], -d.sightY * d.vmScale, a),
      THREE.MathUtils.lerp(d.hip[2], d.adsZ, a),
    );
    this.root.rotation.y = 0.05 * (1 - a);
    this.camera.fov = THREE.MathUtils.lerp(58, 46, a);
    this.camera.updateProjectionMatrix();

    this.gun.position.set(
      (this.swayX + bx) * adsDamp - this.sprintBlend * 0.04,
      (this.swayY * adsDamp - by + air - rDown - this.sprintBlend * 0.05 - equip * 0.25 - lower * 0.3 - thr * 0.25) * 1,
      this.kickZ.x * 0.05,
    );
    this.gun.rotation.set(
      this.kickRot.x * 0.05 - rTilt + this.sprintBlend * -0.35 + equip * -0.8 - lower * 0.9 - thr * 0.6,
      this.kickYaw.x * 0.02 + this.swayX * 2 * adsDamp + this.sprintBlend * 0.6,
      rRoll + this.swayX * 3 * adsDamp + this.sprintBlend * 0.25 + (o.crouched ? 0.06 * (1 - a) : 0) + swing * 0.9,
    );
    if (swing > 0) {
      this.gun.position.x -= swing * 0.12;
      this.gun.position.z -= swing * 0.18;
      this.gun.rotation.y += swing * 0.8;
    }
    this.root.visible = !this.scoped;

    this.flash.getWorldPosition(this.muzzleWorld);
  }
}
