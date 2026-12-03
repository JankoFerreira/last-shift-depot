import * as THREE from 'three';
import { muzzleTexture } from './textures';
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
  mods = new Map<WeaponId, { scope?: boolean; silencer?: boolean; grip?: boolean }>();
  private skin: { armor: number; visor: number; pattern?: string } | null = null;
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
  /** Scoped weapon fully aimed: the game hides the model and shows the scope overlay. */
  get scoped() {
    return (this.def.scope || !!this.mods.get(this.id)?.scope) && this.adsT > 0.85 && !this.reloading;
  }
  get mod() {
    return this.mods.get(this.id) ?? {};
  }
  /** ADS field of view: a scope zooms in further. */
  get adsFov() {
    return this.mod.scope && !this.def.scope ? Math.min(this.def.adsFov, 32) : this.def.adsFov;
  }
  get recoilMul() {
    return this.mod.grip ? 0.6 : 1;
  }
  get damageMul() {
    return this.mod.silencer ? 0.92 : 1;
  }

  /** Fit an attachment to the current gun (visible on the model). */
  attach(what: 'scope' | 'silencer' | 'grip') {
    const id = this.id;
    const cur = { ...(this.mods.get(id) ?? {}) };
    if (cur[what]) return false;
    cur[what] = true;
    this.mods.set(id, cur);
    const m = this.model(id);
    const d = this.def;
    const dark = new THREE.MeshStandardMaterial({ color: 0x1c1e22, metalness: 0.6, roughness: 0.45 });
    const part = new THREE.Group();
    part.userData.attachment = what;
    if (what === 'silencer') {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 14), dark);
      c.rotation.x = Math.PI / 2;
      c.position.set(d.muzzle[0], d.muzzle[1], d.muzzle[2] - 0.07);
      part.add(c);
      m.flashAnchor.position.z = d.muzzle[2] - 0.15;
    } else if (what === 'scope') {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 14), dark);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0, d.sightY + 0.03, d.adsZ * 0.2 - 0.05);
      part.add(tube);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.015, 14), new THREE.MeshBasicMaterial({ color: 0x4fa8ff, transparent: true, opacity: 0.5 }));
      lens.position.set(0, d.sightY + 0.03, d.adsZ * 0.2 - 0.131);
      lens.rotation.y = Math.PI;
      part.add(lens);
    } else {
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.07, 0.03), dark);
      grip.position.set(0, -0.03, d.muzzle[2] * 0.45);
      part.add(grip);
    }
    m.group.add(part);
    return true;
  }

  /** Recolour every gun with a store gun skin (or back to factory with null). */
  setSkin(skin: { armor: number; visor: number; pattern?: string } | null) {
    this.skin = skin;
    for (const m of this.models.values()) this.paint(m);
  }
  private paint(m: WeaponModel) {
    const skin = this.skin;
    m.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
      const role = mat?.userData?.role;
      if (!role) return;
      if (!mat.userData.orig) mat.userData.orig = { color: mat.color.getHex(), emissive: mat.emissive.getHex(), metalness: mat.metalness, roughness: mat.roughness };
      const o0 = mat.userData.orig;
      if (!skin) {
        mat.color.setHex(o0.color);
        mat.emissive.setHex(o0.emissive);
        mat.metalness = o0.metalness;
        mat.roughness = o0.roughness;
      } else if (role === 'polymer' || role === 'frame') {
        mat.color.setHex(skin.armor);
        mat.metalness = skin.pattern === 'metal' ? 0.95 : o0.metalness;
        mat.roughness = skin.pattern === 'metal' ? 0.22 : o0.roughness;
      } else if (role === 'accent') mat.emissive.setHex(skin.visor);
      else if (role === 'dark' && skin.pattern === 'metal') mat.color.setHex(skin.armor).multiplyScalar(0.8);
    });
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
      this.paint(m);
      this.gun.add(m.group);
      this.models.set(id, m);
    }
    return m;
  }

  /** Attachments go with the gun when you drop it. */
  stripMods(id: WeaponId) {
    this.mods.delete(id);
    const m = this.models.get(id);
    if (!m) return;
    for (const c of [...m.group.children]) if (c.userData.attachment) m.group.remove(c);
    m.flashAnchor.position.set(...WEAPONS[id].muzzle);
  }

  /** Take every attachment off (new match). */
  clearMods() {
    this.mods.clear();
    for (const [id, m] of this.models) {
      for (const c of [...m.group.children]) if (c.userData.attachment) m.group.remove(c);
      m.flashAnchor.position.set(...WEAPONS[id].muzzle);
    }
  }

  setLoadout(primary: WeaponId) {
    this.infinite = true;
    this.slots = [primary, this.sidearm];
    for (const id of Object.keys(this.ammo) as WeaponId[]) this.ammo[id] = WEAPONS[id].magSize;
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
    this.ammo[this.sidearm] = Math.min(7, WEAPONS[this.sidearm].magSize);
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
      this.reserve[this.sidearm] += WEAPONS[this.sidearm].magSize;
    } else if (this.has(id)) {
      this.reserve[id] += WEAPONS[id].magSize * 2;
    } else {
      const cur = this.slots.find((s) => !PISTOLS.includes(s) && GUNS.includes(s));
      if (cur) {
        dropped = cur;
        this.stripMods(cur);
        this.slots[this.slots.indexOf(cur)] = id;
      } else this.slots.unshift(id);
      this.ammo[id] = WEAPONS[id].magSize;
      this.reserve[id] = WEAPONS[id].magSize * 2;
      this.slot = this.slots.indexOf(id);
      this.reset();
    }
    this.sortSlots();
    return dropped;
  }

  /** Ammo box: spare rounds for every gun you carry. */
  addAmmo() {
    for (const id of this.slots) if (GUNS.includes(id)) this.reserve[id] += Math.ceil(WEAPONS[id].magSize * 1.5);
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
    for (const id of Object.keys(this.ammo) as WeaponId[]) this.ammo[id] = WEAPONS[id].magSize;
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
    this.cooldown = (60 / d.rpm) * (this.overdrive ? 0.7 : 1);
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
    if (this.reloading || this.lowerT > 0 || this.ammo[this.id] >= this.def.magSize) return false;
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
    return s;
  }

  update(dt: number, o: ViewUpdate) {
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
        if (this.infinite) this.ammo[this.id] = d.magSize;
        else {
          const take = Math.min(d.magSize - this.ammo[this.id], this.reserve[this.id]);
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
