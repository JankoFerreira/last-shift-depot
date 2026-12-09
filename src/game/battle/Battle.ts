import * as THREE from 'three';
import { PLATE_PICKUP } from '../armor';
import { BURN_DPS, BURN_TIME, type AmmoId } from '../ammo';
import { setBattleCamo } from '../RemotePlayers';
import { Hiding } from './Hiding';
import { ATT_GUNS, ATT_KINDS, type AttSet } from '../attachments';
import { COS_BY_ID, MASTERY_GUNS } from '../extras';
import { Vehicles } from './Vehicles';
import { CallIns } from './CallIns';
import { applyWeather, type Weather } from './weather';
import type { Game } from '../Game';
import type { NetMsg } from '../Net';
import { GUNS, PISTOLS, WEAPONS, WeaponId, buildSpearProp } from '../weapons';
import { PLAYER } from '../Player';
import { Loot, LootNet, lootLabel } from './Loot';
import { fields as allFields, type FieldDef, type LootKind } from './fields';
import { emberEnv, updateEmber } from './emberIsland';
import { Placeables, Placed, PlacedNet } from './Placeables';
import { MapView, MapPlayer } from './MapView';
import { BUILD_TIME, MAX_PLACED, SHOP, SHOP_BY_ID, ShopId } from './shop';
import { Animals, ANIMAL_NAMES, AnimalKind, AnimalTarget } from './Animals';

export const LIVES = 3;
const READY_TIME = 5;
const RESPAWN_TIME = 4;
const MAX_GRENADES = 4;
const REVEAL_GATHER = 1.4; // wait for everyone's placements to arrive
const REVEAL_MAP = 1.2; // the trap map flash
const RADAR_EVERY = 30;
const RADAR_SHOW = 3;
const TRAP_BLAST: Partial<Record<ShopId, { r: number; dmg: number }>> = { mine: { r: 4.5, dmg: 95 }, wire: { r: 3.8, dmg: 75 } };

type V3 = [number, number, number];
const v3 = (v: THREE.Vector3): V3 => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];

interface Spear {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  owner: string;
  mesh: THREE.Group;
  stuck: number; // seconds since it stuck, -1 while flying
  hit: Set<string>;
}

export interface BuildHud {
  timeLeft: number;
  coins: number;
  sel: ShopId | null;
  rot: number;
  msg: string;
  placed: number;
  max: number;
  items: { id: ShopId; name: string; price: number; blurb: string; key: string }[];
}

const DIG_TIME = 2.5;
/** every 7 minutes of fighting the map breaks apart and everyone drops into the next one */
export const MAP_TIME = 420;
const CRACK_TIME = 20;
const DROP_HEIGHT = 70;
/** messages about things that belong to one map (ignored if they arrive after a map change) */
const MAP_BOUND = new Set(['hole', 'tfire', 'loot', 'loot+', 'taken', 'take', 'drop', 'trs', 'trdug', 'dig', 'ani', 'ahit', 'adead', 'placed', 'trap', 'spear', 'adreq', 'adrop', 'mortar', 'dshot']);

/** Only keep attachment tiers that gun can actually take. */
function sanitizeAtt(gun: string, a: unknown): AttSet | undefined {
  if (!a || typeof a !== 'object') return undefined;
  const out: AttSet = {};
  for (const k of ATT_KINDS) {
    const t = Number((a as Record<string, unknown>)[k]) || 0;
    if (t && ATT_GUNS[gun]?.[k]?.includes(t)) out[k] = t;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A small dug-over mound with two crossed sticks: the X that marks the spot. */
function treasureMound() {
  const g = new THREE.Group();
  const dirt = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.95, 0.28, 10), new THREE.MeshStandardMaterial({ color: 0x5a4028, roughness: 1, flatShading: true }));
  dirt.position.y = 0.08;
  g.add(dirt);
  const stick = new THREE.MeshStandardMaterial({ color: 0x8a3020, roughness: 0.9 });
  for (const a of [Math.PI / 4, -Math.PI / 4]) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.12), stick);
    st.position.y = 0.25;
    st.rotation.y = a;
    g.add(st);
  }
  return g;
}

export interface BattleHud {
  field: string;
  /** bonus coins earned this match (headshots, clean kills, animals, treasure), paid with the pot */
  bonus: number;
  treasures: number;
  phase: 'build' | 'reveal' | 'ready' | 'fight' | 'over';
  build: BuildHud | null;
  map: '' | 'traps' | 'radar' | 'self';
  radarIn: number;
  stuck: number;
  readyIn: number;
  lives: number;
  maxLives: number;
  alive: number;
  total: number;
  /** 1st prize (0 in practice) */
  pot: number;
  /** what you won (null until the server pays out), your entry, practice */
  myPrize: number | null;
  entry: number;
  practice: boolean;
  kills: number;
  feed: string[];
  prompt: string;
  eliminated: boolean;
  place: number;
  respawnIn: number;
  winner: string;
  youWon: boolean;
  reserve: number;
  time: number;
  calls: { menu: boolean; bounty: boolean; options: { id: string; key: string; label: string; price: number; blurb: string; why: string }[]; targets: { id: string; name: string }[]; msg: string; uav: number; drone: number; ghost: number };
  vehicle: { owned: string[]; driving: boolean; cooldown: number; out: boolean; speed: number };
  myBounty: number;
  dancing: string;
  /** seconds until this map breaks apart (shown in the last 60 s), 0 otherwise */
  mapIn: number;
  /** the map is breaking: seconds left */
  crack: number;
  nextMap: string;
  /** falling into the new map */
  dropping: boolean;
  /** 1 → 0 white flash after the drop */
  flash: number;
  mapNo: number;
  maps: number;
}

/**
 * Battle mode: last player standing. Each client owns its own player (movement, health, lives)
 * and reports its own deaths; shooters detect hits on others and tell the victim. The host owns
 * the loot (who picked up what), checks for a winner and reports it to the server, which pays the pot.
 */
export class Battle {
  loot: Loot;
  phase: 'build' | 'reveal' | 'ready' | 'fight' | 'over' = 'build';
  readyT = READY_TIME;
  buildT = BUILD_TIME;
  /** how long this match's build phase is (the host picks it) */
  buildLen = BUILD_TIME;
  revealT = 0;
  placeables: Placeables;
  animals: Animals;
  private aniT = 0;
  mapView: MapView;
  mapMode: '' | 'traps' | 'radar' | 'self' = '';
  private mapT = 0;
  private radarT = RADAR_EVERY;
  shopSel: ShopId | null = null;
  shopRot = 0;
  shopMsg = '';
  private shopMsgT = 0;
  private buying = false;
  private seq = 0;
  private myOrder: string[] = []; // my placements, newest last (for undo)
  private target: { x: number; z: number; ok: boolean } | null = null;
  rootT = 0;
  slowT = 0;
  /** burning from incendiary rounds: seconds left, and who set you alight */
  burnT = 0;
  private burnBy = '';
  private burnTick = 0;
  private barbT = 0;
  spawnPos = new THREE.Vector3();
  matchT = 0;
  lives = LIVES;
  eliminated = false;
  place = 0;
  kills = 0;
  bonus = 0;
  bonusPaid = 0;
  /** hits taken from each attacker this life (for clean-kill bonuses) and whether the last one was a headshot */
  private hitsFrom = new Map<string, number>();
  private lastHead = false;
  /** kills this life (for the best-streak stat) */
  private streak = 0;
  /** buried treasure: the host picks the spots when the fight starts */
  treasures: { id: number; x: number; z: number; dug: boolean; mesh: THREE.Object3D }[] = [];
  private trsT = 0;
  private digT = 0;
  private digId = -1;
  feed: { t: number; text: string }[] = [];
  /** map rotation: the fields in play order, which one we're on and time spent on it */
  vehicles: Vehicles;
  weather: Weather | null = null;
  calls: CallIns;
  /** emote: which dance and seconds left */
  emote: { kind: string; t: number } | null = null;
  rotation: FieldDef[];
  mapIndex = 0;
  mapTime = 0;
  crackT = 0;
  private crackFx = 0;
  dropping = false;
  private dropAge = 0;
  private flashT = 0;
  winnerId = '';
  winnerName = '';
  /** 1st prize */
  pot: number;
  /** what the server paid you at the end (null until then) */
  myPrize: number | null = null;
  spears: Spear[] = [];
  lastAttacker = '';
  lastWeapon: WeaponId | 'lava' | 'blast' | '' = '';
  private lootSyncT = 0;
  private winT = 0;
  private wading = false;
  get isWading() {
    return this.wading;
  }
  private outOrder: string[] = []; // who got eliminated, in order
  private tmp = new THREE.Vector3();
  /** foxholes and tree climbing */
  hiding = new Hiding(this);

  constructor(
    readonly g: Game,
    public field: FieldDef,
    pot: number,
  ) {
    this.pot = pot;
    this.buildLen = g.net?.build ?? BUILD_TIME;
    this.buildT = this.buildLen;
    // start on the chosen field, then the others in order
    const all = allFields();
    const at = Math.max(0, all.findIndex((f) => f.id === field.id));
    this.rotation = [...all.slice(at), ...all.slice(0, at)];
    if (g.net) g.net.stamp = () => ({ mi: this.mapIndex });
    this.vehicles = new Vehicles(g);
    this.calls = new CallIns(g, this);
    this.weather = applyWeather(g, g.net?.variant);
    this.loot = new Loot(g.scene, g.world, field.loot);
    this.placeables = new Placeables(g.scene, g.world, g.localId);
    this.animals = new Animals(g.scene, g.world, field.water);
    this.animals.populate(field.id, field.animals);
    this.wireAnimals();
    this.mapView = new MapView(g.world);
    this.spawnPos.copy(g.player.pos);
    for (const r of g.remotes.values()) {
      r.lives = LIVES;
      r.battle = true;
    }
    setBattleCamo(field.id);
  }

  private wireAnimals() {
    const g = this.g;
    this.animals.onAttack = (a, target, dmg) => {
      if (target === this.me) this.animalBite(a.kind, dmg, a.pos);
      else g.net?.to(target, { t: 'abite', k: a.kind, dmg, f: v3(a.pos) });
    };
    this.animals.onDeath = (a, by) => {
      g.net?.all({ t: 'adead', id: a.id, by, k: a.kind });
      this.animalDied(a.kind, by);
    };
  }

  get me() {
    return this.g.localId;
  }

  /** Everyone still in the match (lives left), including players waiting to respawn. */
  standing() {
    const ids: string[] = [];
    if (!this.eliminated) ids.push(this.me);
    for (const r of this.g.remotes.values()) if (r.lives > 0) ids.push(r.id);
    return ids;
  }

  nameOf(id: string) {
    if (id === this.me) return this.g.playerName;
    return this.g.remotes.get(id)?.name ?? 'Someone';
  }

  log(text: string) {
    this.feed.push({ t: this.matchT, text });
    if (this.feed.length > 5) this.feed.shift();
  }

  // ---------------------------------------------------------------- per frame
  update(dt: number) {
    const g = this.g;
    this.matchT += dt;
    this.flashT = Math.max(0, this.flashT - dt * 0.8);
    this.updateMapClock(dt);
    this.updateDrop();
    this.vehicles.update(dt);
    this.weather?.update(dt);
    this.calls.update(dt);
    if (this.emote && (this.emote.t -= dt) <= 0) this.emote = null;
    const bounties = g.net?.bounties ?? {};
    for (const r of g.remotes.values()) r.setBounty(bounties[r.id] ?? 0);
    if (this.phase === 'build') {
      this.buildT -= dt;
      this.updateBuild();
      if (this.buildT <= 0) this.endBuild();
    } else if (this.phase === 'reveal') {
      this.revealT -= dt;
      if (this.revealT <= REVEAL_MAP && this.mapMode !== 'traps') this.showMap('traps', REVEAL_MAP);
      if (this.revealT <= 0) {
        this.phase = 'ready';
        this.readyT = READY_TIME;
      }
    }
    this.hideOthers(this.phase === 'build' || this.phase === 'reveal');
    if (this.phase === 'ready') {
      this.readyT -= dt;
      if (this.readyT <= 0) {
        this.phase = 'fight';
        this.radarT = RADAR_EVERY;
        if (g.isHost) this.pickTreasure();
        g.showBanner('GO', this.pot > 0 ? `Grab what you can. 1st place wins ${this.pot.toLocaleString('en-ZA')} coins.` : 'Grab what you can. Last one standing wins.', 2);
        g.audio.play('waveStart', { volume: 0.5 });
      }
    }
    this.loot.update(g.time);
    if (g.world.def.terrain) updateEmber(g.camera.position);
    void emberEnv;

    // hazards: lava burns, water slows you down
    const p = g.player.pos;
    if (!g.dead && !g.dying && this.phase === 'fight') {
      const lava = this.field.lava;
      if (lava && (p.x - lava.x) ** 2 + (p.z - lava.z) ** 2 < lava.r * lava.r && p.y < lava.y) {
        this.lastWeapon = 'lava';
        g.hurt(32 * dt, p.clone().setY(p.y - 1), new THREE.Vector3(), '', true);
      }
    }
    const wading = this.field.water !== undefined && g.world.heightAt(p.x, p.z) < this.field.water - 0.25 && p.y < this.field.water + 0.2;
    if (wading && !this.wading) g.audio.play('splash', { volume: 0.5 });
    this.wading = wading;

    // pick up with E (not while building)
    if (!g.dead && (this.phase === 'fight' || this.phase === 'ready') && g.input.pressed.has('KeyE')) {
      const it = this.loot.nearest(p);
      if (it && it.private) {
        if (this.wants(it.kind)) {
          this.loot.take(it.id);
          this.apply(it.kind, it.weapon);
        }
      } else if (it && this.wants(it.kind)) {
        if (g.isHost) this.grant(this.me, it.id);
        else g.net!.host({ t: 'take', id: it.id });
      }
    }

    this.updateSpears(dt);

    // wild animals: the host runs them, everyone else follows snapshots
    if (g.isHost) {
      // animals can't find you in a foxhole or up a tree
      const targets: AnimalTarget[] = [{ id: this.me, pos: p, alive: !g.dead && !g.dying && !this.hiding.hidden, inWater: this.wading }];
      for (const r of g.remotes.values()) {
        const inWater = this.field.water !== undefined && g.world.heightAt(r.pos.x, r.pos.z) < this.field.water - 0.25 && r.pos.y < this.field.water + 0.2;
        targets.push({ id: r.id, pos: r.pos, alive: r.alive && r.lives > 0 && !r.hiding, inWater });
      }
      this.animals.update(dt, targets, this.phase === 'fight');
      this.aniT -= dt;
      if (this.aniT <= 0) {
        this.aniT = 0.1;
        g.net?.all({ t: 'ani', a: this.animals.snapshot() });
      }
    } else this.animals.updatePuppets(dt);
    for (const a of this.animals.list) {
      if (a.state !== 'chase' || a.growlT > 0) continue;
      if (a.pos.distanceTo(p) < 30) g.audio.play(a.kind === 'lion' || a.kind === 'bear' ? 'roar' : 'growl', { pos: a.pos, volume: 0.8 });
      a.growlT = 5 + Math.random() * 3;
    }

    // traps: anyone can set them off, their owner included
    this.placeables.update(g.camera.position, false);
    this.rootT = Math.max(0, this.rootT - dt);
    this.slowT = Math.max(0, this.slowT - dt);
    if (this.phase === 'fight' && !g.dead && !g.dying) {
      const t = this.placeables.triggered(p);
      if (t) {
        g.net?.all({ t: 'trap', id: t.id });
        this.springTrap(t, this.me);
      }
      // burning (incendiary rounds): damage every half second; water puts it out
      if (this.burnT > 0) {
        this.burnT -= dt;
        if (this.wading) this.burnT = 0;
        if ((this.burnTick -= dt) <= 0) {
          this.burnTick = 0.5;
          this.lastAttacker = this.burnBy;
          g.effects.trail(p.clone().setY(p.y + 1), 0xff7a1a, 0.4);
          g.hurt(BURN_DPS * 0.5, p.clone(), new THREE.Vector3(), this.burnBy, true);
        }
      }
      // barbed wire: crawl through it and it cuts you
      const bw = this.placeables.inBarbed(p);
      if (bw) {
        this.slowT = Math.max(this.slowT, 0.25);
        if ((this.barbT -= dt) <= 0) {
          this.barbT = 0.5;
          const by = bw.owner !== this.me ? bw.owner : '';
          if (by) {
            this.lastAttacker = by;
            this.lastWeapon = '';
          }
          g.hurt(5, p.clone(), new THREE.Vector3(), by);
        }
      } else this.barbT = 0;
      // radar sweep: everyone's position on the map every 30 seconds
      this.radarT -= dt;
      if (this.radarT <= 0) {
        this.radarT = RADAR_EVERY;
        this.showMap('radar', RADAR_SHOW);
        g.audio.play('alarm', { volume: 0.35 });
      }
    }
    // maps
    if (this.mapT > 0) {
      this.mapT -= dt;
      if (this.mapT <= 0) this.mapMode = '';
    }
    if (this.mapT <= 0) this.mapMode = g.input.down('KeyM') && this.phase !== 'over' ? 'self' : '';
    this.updateDig(dt);
    if (g.isHost && this.treasures.length && (this.trsT -= dt) <= 0) {
      this.trsT = 5;
      g.net?.all({ t: 'trs', list: this.treasureNet() });
    }
    if (this.mapMode) this.drawMap();
    if (this.shopMsgT > 0 && (this.shopMsgT -= dt) <= 0) this.shopMsg = '';

    if (g.isHost) {
      const back = this.loot.tick(dt);
      this.lootSyncT -= dt;
      if (back.length || this.lootSyncT <= 0) {
        this.lootSyncT = 1;
        g.net?.all({ t: 'loot', ...this.loot.state() });
      }
      this.checkWinner(dt);
    }
  }

  /** Don't waste a medkit at full health or grenades when full. */
  private wants(kind: LootKind) {
    if (kind === 'medkit') return this.g.player.health < PLAYER.maxHealth;
    if (kind === 'armor') return this.g.armorS.armor < this.g.armorMax - 0.5;
    if (kind === 'grenade') return this.g.grenades < MAX_GRENADES;
    if (kind === 'knife') return !this.g.vm.has('knife');
    if (kind === 'spear') return this.g.vm.ammo.spear < WEAPONS.spear.magSize;
    return true;
  }

  prompt() {
    if (this.phase === 'build') return this.buildPrompt();
    if (this.g.dead || this.phase === 'over' || this.phase === 'reveal') return '';
    if (this.hiding.mode) return this.hiding.prompt();
    const tr = this.phase === 'fight' ? this.nearTreasure(this.g.player.pos) : null;
    if (tr) return this.digId === tr.id && this.digT > 0 ? `Digging… ${Math.round((this.digT / DIG_TIME) * 100)}%` : 'Hold E  Dig for treasure';
    const it = this.loot.nearest(this.g.player.pos);
    if (!it) return this.phase === 'fight' ? this.hiding.prompt() : '';
    if (!this.wants(it.kind)) return it.kind === 'medkit' ? 'Health full' : it.kind === 'armor' ? 'Armour full' : `${lootLabel(it)} (full)`;
    return `E  Pick up ${lootLabel(it)}`;
  }

  // ---------------------------------------------------------------- loot (host decides)
  private grant(by: string, id: number) {
    const it = this.loot.take(id);
    if (!it) return;
    this.g.net?.all({ t: 'taken', id, by, k: it.kind, w: it.weapon, a: it.att });
    if (by === this.me) this.apply(it.kind, it.weapon, it.att);
  }

  /** Give the local player what they picked up. */
  private apply(kind: LootKind, weapon?: WeaponId, att?: AttSet) {
    const g = this.g;
    g.audio.play(kind === 'medkit' ? 'pickup' : 'pickupAmmo', { volume: 0.7 });
    if (kind === 'medkit') {
      g.player.health = Math.min(PLAYER.maxHealth, g.player.health + 50);
      g.popupText('+50 HEALTH');
    } else if (kind === 'armor') {
      g.addArmor(PLATE_PICKUP);
      g.popupText(`+${PLATE_PICKUP} ARMOUR`);
    } else if (kind === 'grenade') {
      g.grenades = Math.min(MAX_GRENADES, g.grenades + 2);
      g.popupText('+2 GRENADES');
    } else if (kind === 'ammo') {
      g.vm.addAmmo();
      g.popupText('AMMO');
    } else if (kind === 'knife' || kind === 'spear' || (kind === 'gun' && weapon)) {
      const w = kind === 'gun' ? weapon! : kind;
      // the gun you put down keeps its upgrades for whoever picks it up
      const cur = kind === 'gun' ? g.vm.slots.find((s) => !PISTOLS.includes(s) && GUNS.includes(s) && s !== w) : undefined;
      const curAtt = cur ? g.vm.attOf(cur) : undefined;
      const dropped = g.vm.give(w);
      if (dropped) this.dropItem('gun', dropped, g.player.pos.clone().add(new THREE.Vector3(0.6, 0, 0.6)), curAtt);
      if (kind === 'gun' && att) g.vm.fitMods(w, att);
      g.popupText(lootLabel({ kind, weapon, att }).toUpperCase());
      if (kind === 'gun') {
        g.vm.switchTo(g.vm.slots.indexOf(w));
        g.upHintT = 4;
      }
    }
    g.emitNow();
  }

  /** Put an item on the ground (host creates it and tells everyone). */
  dropItem(kind: LootKind, weapon: WeaponId | undefined, pos: THREE.Vector3, att?: AttSet) {
    const g = this.g;
    if (g.isHost) {
      const n = this.loot.drop(kind, weapon, pos, att);
      g.net?.all({ t: 'loot+', ...n });
    } else g.net!.host({ t: 'drop', k: kind, w: weapon, p: v3(pos), a: att });
  }

  // ---------------------------------------------------------------- spears
  throwSpear(origin: THREE.Vector3, dir: THREE.Vector3) {
    const vel = dir.clone().multiplyScalar(30).add(new THREE.Vector3(0, 1.0, 0));
    this.spawnSpear(origin, vel, this.me);
    this.g.net?.all({ t: 'spear', o: v3(origin), v: v3(vel) });
  }

  spawnSpear(o: THREE.Vector3, v: THREE.Vector3, owner: string) {
    const mesh = buildSpearProp();
    mesh.position.copy(o);
    this.g.scene.add(mesh);
    this.spears.push({ pos: o.clone(), vel: v.clone(), owner, mesh, stuck: -1, hit: new Set() });
  }

  private updateSpears(dt: number) {
    const g = this.g;
    for (const s of [...this.spears]) {
      if (s.stuck >= 0) {
        s.stuck += dt;
        if (s.stuck > 0.4) {
          g.scene.remove(s.mesh);
          this.spears.splice(this.spears.indexOf(s), 1);
        }
        continue;
      }
      const steps = 4;
      const h = dt / steps;
      for (let i = 0; i < steps && s.stuck < 0; i++) {
        s.vel.y -= 9.8 * 0.55 * h;
        const next = s.pos.clone().addScaledVector(s.vel, h);
        // only the thrower decides hits on players
        if (s.owner === this.me) {
          for (const r of g.remotes.values()) {
            if (s.hit.has(r.id)) continue;
            const hit = r.contains(next, 0.12);
            if (hit) {
              s.hit.add(r.id);
              const dmg = WEAPONS.spear.damage * (hit.head ? 1.6 : 1);
              g.net?.to(r.id, { t: 'bhit', dmg, head: hit.head, w: 'spear', f: v3(s.pos) });
              g.hitFeedback(false, hit.head);
              g.effects.sparksAt(next, 0xff5050, 6);
              s.stuck = 0;
            }
          }
        }
        if (s.owner === this.me && s.stuck < 0) {
          const a = this.animals.contains(next);
          if (a) {
            this.hitAnimal(a.id, WEAPONS.spear.damage);
            g.hitFeedback(false, false);
            s.stuck = 0;
          }
        }
        const ground = g.world.heightAt(next.x, next.z);
        let solid = next.y <= ground;
        if (!solid)
          for (const c of g.world.colliders) {
            if (c.playerOnly) continue;
            if (next.x > c.min.x && next.x < c.max.x && next.y > c.min.y && next.y < c.max.y && next.z > c.min.z && next.z < c.max.z) {
              solid = true;
              break;
            }
          }
        if (solid || s.stuck >= 0) {
          if (s.stuck < 0) s.stuck = 0;
          g.audio.play('stab', { pos: next, volume: 0.6 });
          // the thrower turns it into a pickup so anyone can grab it again
          if (s.owner === this.me) this.dropItem('spear', undefined, solid ? s.pos.clone() : next.clone().setY(g.world.heightAt(next.x, next.z)));
          break;
        }
        s.pos.copy(next);
      }
      s.mesh.position.copy(s.pos);
      s.mesh.lookAt(this.tmp.copy(s.pos).sub(s.vel));
    }
  }

  // ---------------------------------------------------------------- damage & lives
  /** The local player died. */
  onLocalDeath() {
    const g = this.g;
    const by = this.lastAttacker;
    this.lives = Math.max(0, this.lives - 1);
    // lose your gear: guns and spears drop where you fell
    const at = g.player.pos.clone();
    const primary = g.vm.slots.find((s) => !PISTOLS.includes(s) && GUNS.includes(s));
    if (primary) this.dropItem('gun', primary, at.clone().add(new THREE.Vector3(0.5, 0, 0)), g.vm.attOf(primary));
    if (g.vm.ammo.spear > 0) this.dropItem('spear', undefined, at.clone().add(new THREE.Vector3(-0.5, 0, 0.3)));
    const hs = !!by && by === this.lastAttacker && this.lastHead;
    const n = by ? this.hitsFrom.get(by) || 0 : 0;
    g.net?.all({ t: 'bdead', by, lives: this.lives, w: this.lastWeapon, hs, n });
    this.onDeathEvent(this.me, by, this.lives, this.lastWeapon, hs, n);
    this.hitsFrom.clear();
    this.lastHead = false;
    g.dead = true;
    g.respawnT = this.lives > 0 ? RESPAWN_TIME : Infinity;
    if (this.lives <= 0) {
      this.eliminated = true;
      this.place = this.standing().length + 1;
      g.showBanner('ELIMINATED', `You finished #${this.place}. Spectating…`, 4);
    } else g.showBanner('YOU DIED', `${this.lives} ${this.lives === 1 ? 'life' : 'lives'} left · respawning`, 2.5);
    this.lastAttacker = '';
  }

  /** Someone (maybe us) died: kill feed, kill credit, lives. */
  onDeathEvent(id: string, by: string, lives: number, w: string, hs = false, n = 0) {
    const g = this.g;
    const r = g.remotes.get(id);
    if (r) r.lives = lives;
    const victim = this.nameOf(id);
    const how = ANIMAL_NAMES[w as AnimalKind] ? `was mauled by a ${ANIMAL_NAMES[w as AnimalKind]}` : w === 'lava' ? 'fell into the lava' : w === 'blast' ? 'was blown up' : SHOP_BY_ID[w as ShopId] ? `walked into their own ${SHOP_BY_ID[w as ShopId].name.toLowerCase()}` : '';
    if (by && by !== id) {
      const killer = this.nameOf(by);
      const wname = WEAPONS[w as WeaponId]?.name ?? SHOP_BY_ID[w as ShopId]?.name ?? ({ blast: 'blast', drone: 'attack drone', quad: 'run over', boat: 'run over' } as Record<string, string>)[w] ?? '';
      const icon = COS_BY_ID[(by === this.me ? g.profile?.equipped.icon : g.net?.looksOf(by).icon) ?? '']?.value;
      this.log(`${icon ? `${icon} ` : ''}${killer} ▸ ${victim}${wname ? ` (${wname})` : ''}`);
      // the killer's kill effect at the victim
      const fx = COS_BY_ID[(by === this.me ? g.profile?.equipped.killfx : g.net?.looksOf(by).killfx) ?? '']?.value;
      const at = id === this.me ? g.player.pos : g.remotes.get(id)?.pos;
      if (fx && at) g.effects.killFx(fx, at);
      if (by === this.me && MASTERY_GUNS.includes(w)) g.net?.serverMsg({ t: 'mkill', w });
      if (by === this.me) {
        this.kills++;
        g.kills++;
        g.statB.streak(++this.streak);
        g.flushStats();
        g.popupText(lives > 0 ? `KILLED ${victim.toUpperCase()}` : `ELIMINATED ${victim.toUpperCase()}`);
        g.audio.play('headshot', { volume: 0.7 });
        if (id !== this.me) {
          if (hs) this.earn('headshot');
          if (n === 1) this.earn('oneshot');
          else if (n > 1 && n <= 3) this.earn('clean');
        }
      }
    } else this.log(how ? `${victim} ${how}` : `${victim} died`);
    // the victim's death sound
    const ds = COS_BY_ID[(id === this.me ? g.profile?.equipped.death : g.net?.looksOf(id).death) ?? '']?.value;
    const at = id === this.me ? g.player.pos : g.remotes.get(id)?.pos;
    if (ds && at) {
      if (ds === 'boom') {
        g.effects.explosion(at.clone().setY(at.y + 1), true, 0xff7a30);
        g.audio.play('grenadeBoom', { volume: 0.6, pos: at });
      } else g.audio.play(ds === 'robot' ? 'robotdown' : (ds as 'trombone' | 'scream'), { volume: 0.9, pos: at });
    }
    if (id === this.me) {
      // stats: who got me, with what, how far
      const kpos = by && by !== id ? g.remotes.get(by)?.pos : null;
      g.net?.serverMsg({ t: 'died', by: by && by !== id ? by : '', w, hs, d: kpos ? Math.round(kpos.distanceTo(g.player.pos)) : 0, out: this.lives <= 0 });
      this.streak = 0;
      g.flushStats();
    }
    if (lives <= 0) {
      this.outOrder.push(id);
      this.log(`${victim} is out`);
    }
  }

  respawn() {
    const g = this.g;
    this.hitsFrom.clear();
    this.lastHead = false;
    // pick the respawn point furthest from anyone alive
    const others = [...g.remotes.values()].filter((r) => r.alive).map((r) => r.pos);
    let best = this.field.respawns[0];
    let bestD = -1;
    for (const c of this.field.respawns) {
      const d = others.length ? Math.min(...others.map((o) => o.distanceTo(c))) : Math.random() * 100;
      if (d > bestD) {
        bestD = d;
        best = c;
      }
    }
    g.dead = false;
    g.player.reset(best.clone(), Math.atan2(best.x, best.z));
    g.player.health = PLAYER.maxHealth;
    g.invulnT = 2;
    g.grenades = 0;
    g.resetArmor();
    g.vm.setBattleLoadout();
    g.showBanner('BACK IN', 'Pistol and 7 rounds. Make them count.', 2);
  }

  // ---------------------------------------------------------------- network
  onNet(from: string, d: NetMsg) {
    const g = this.g;
    // a late message about the map we just left
    if (MAP_BOUND.has(d.t) && d.mi !== undefined && d.mi !== this.mapIndex) return;
    switch (d.t) {
      case 'bhit': {
        if (this.phase !== 'fight') return;
        this.lastAttacker = from;
        this.lastWeapon = (d.w as WeaponId) || '';
        this.hitsFrom.set(from, (this.hitsFrom.get(from) || 0) + 1);
        this.lastHead = !!d.head;
        const f = new THREE.Vector3(...(d.f as V3));
        const knock = g.player.pos.clone().sub(f).setY(0).normalize().multiplyScalar(1.5);
        g.hurt(d.dmg as number, f, knock, from, false, d.head ? 'head' : d.splash ? 'blast' : '', d.am as AmmoId | undefined);
        // incendiary rounds set you on fire
        if (d.am === 'inc' && !g.dead) {
          if (this.burnT <= 0) g.popupText('YOU’RE ON FIRE');
          this.burnT = BURN_TIME;
          this.burnBy = from;
        }
        break;
      }
      case 'hole':
      case 'tfire':
        this.hiding.onNet(from, d);
        break;
      case 'adreq':
      case 'adrop':
      case 'mortar':
      case 'dshot':
        this.calls.onNet(from, d);
        break;
      case 'bcrack':
        if (!g.isHost) this.startCrack(Number(d.left) || CRACK_TIME);
        break;
      case 'bmap':
        if (!g.isHost) this.switchMap(Number(d.to) || 0);
        break;
      case 'trs':
        if (!this.g.isHost) this.setTreasures((d.list as number[][]) || []);
        break;
      case 'dig':
        if (this.g.isHost) this.claimTreasure(d.id as number, from);
        break;
      case 'trdug':
        this.treasureDug(d.id as number, d.by as string);
        break;
      case 'bdead':
        this.onDeathEvent(from, d.by as string, d.lives as number, d.w as string, !!d.hs, (d.n as number) || 0);
        break;
      case 'take':
        if (g.isHost) {
          const it = this.loot.get(d.id as number);
          if (it && it.alive) this.grant(from, it.id);
        }
        break;
      case 'taken':
        if (!g.isHost) {
          this.loot.take(d.id as number);
          if (d.by === this.me) this.apply(d.k as LootKind, d.w as WeaponId | undefined, d.a as AttSet | undefined);
        }
        break;
      case 'drop':
        if (g.isHost) {
          const n = this.loot.drop(d.k as LootKind, d.w as WeaponId | undefined, new THREE.Vector3(...(d.p as V3)), sanitizeAtt(d.w as string, d.a));
          g.net?.all({ t: 'loot+', ...n });
        }
        break;
      case 'loot+':
        if (!g.isHost && !this.loot.get(d.id as number)) {
          const n = d as unknown as LootNet;
          this.loot.add(n.id, n.k, n.w, new THREE.Vector3(...n.p), 0, true, false, n.a);
        }
        break;
      case 'loot':
        if (!g.isHost) this.loot.applyState(d as unknown as { a: number[]; d: LootNet[] });
        break;
      case 'spear':
        this.spawnSpear(new THREE.Vector3(...(d.o as V3)), new THREE.Vector3(...(d.v as V3)), from);
        break;
      case 'bend':
        this.end(d.winner as string, d.name as string);
        break;
      case 'ani':
        if (!g.isHost) this.animals.applySnapshot(d.a as number[][]);
        break;
      case 'ahit':
        if (g.isHost) {
          const a = this.animals.get(d.id as number);
          if (a) this.animals.damage(a, d.dmg as number, from);
        }
        break;
      case 'abite':
        this.animalBite(d.k as AnimalKind, d.dmg as number, new THREE.Vector3(...(d.f as V3)));
        break;
      case 'adead':
        if (from !== this.me) this.animalDied(d.k as AnimalKind, d.by as string);
        break;
      case 'placed':
        for (const n of (d.list as PlacedNet[]) || []) if (n.o === from) this.placeables.add(n);
        break;
      case 'trap': {
        const t = this.placeables.list.find((q) => q.id === d.id);
        if (t) this.springTrap(t, from);
        break;
      }
    }
  }

  /** Host: when one player is left standing, the match is over. */
  private checkWinner(dt: number) {
    if (this.phase !== 'fight') return;
    this.winT -= dt;
    if (this.winT > 0) return;
    this.winT = 0.25;
    const left = this.standing();
    if (left.length > 1) return;
    // nobody left (a double knockout): the last one to go out wins
    const winner = left[0] ?? this.outOrder[this.outOrder.length - 1] ?? this.me;
    const name = this.nameOf(winner);
    this.g.net?.declareWinner(winner);
    this.g.net?.all({ t: 'bend', winner, name });
    this.end(winner, name);
  }

  /** The server ended the match early (someone left): wrap up with its winner. */
  forfeitEnd(winner: string, name: string, why: string) {
    if (this.phase === 'over') return;
    if (why) this.log(why);
    this.end(winner, name);
  }

  private end(winner: string, name: string) {
    if (this.phase === 'over') return;
    this.phase = 'over';
    // the winner dances (everyone else sees it)
    const dance = COS_BY_ID[this.g.profile?.equipped.dance ?? '']?.value;
    if (winner === this.me && dance) this.emote = { kind: dance, t: 10 };
    this.winnerId = winner;
    this.winnerName = name;
    const g = this.g;
    if (winner === this.me) {
      this.place = 1;
      g.showBanner('WINNER', this.pot > 0 ? `1st place: you win ${this.pot.toLocaleString('en-ZA')} coins` : 'Last one standing', 4);
      g.audio.play('waveClear', { volume: 0.7 });
      g.audio.play('coin', { volume: 0.8 });
    } else g.showBanner(`${name.toUpperCase()} WINS`, this.pot > 0 ? `${name} wins ${this.pot.toLocaleString('en-ZA')} coins` : '', 4);
    g.endBattleSoon(winner === this.me);
  }

  // ---------------------------------------------------------------- build phase
  private updateBuild() {
    const g = this.g;
    const inp = g.input;
    for (let i = 0; i < SHOP.length; i++) {
      if (inp.pressed.has(`Digit${(i + 1) % 10}`)) this.shopSel = this.shopSel === SHOP[i].id ? null : SHOP[i].id;
    }
    if (inp.pressed.has('KeyR')) this.shopRot = (this.shopRot + 1) % 4;
    if (inp.pressed.has('KeyQ') || inp.pressed.has('Escape')) this.shopSel = null;
    if (inp.pressed.has('KeyZ')) this.undo();
    const sel = this.shopSel;
    this.target = null;
    if (sel && !g.dead) {
      const o = g.camera.getWorldPosition(new THREE.Vector3());
      const d = g.camera.getWorldDirection(new THREE.Vector3());
      const t = g.world.rayGround(o, d, 16);
      if (t >= 0) {
        const x = Math.round((o.x + d.x * t) * 2) / 2;
        const z = Math.round((o.z + d.z * t) * 2) / 2;
        const coins = g.net?.account?.coins ?? 0;
        let why = this.placeables.check(sel, x, z, this.shopRot, this.field.centre, g.player.pos, coins >= SHOP_BY_ID[sel].price ? 1 : 0);
        if (!why && this.myOrder.length >= MAX_PLACED) why = `You can place ${MAX_PLACED} things`;
        this.target = { x, z, ok: !why };
        if (why) this.shopMsg = why;
        else if (this.shopMsgT <= 0) this.shopMsg = '';
        if (inp.firePressed && !this.buying) {
          if (why) {
            this.flashMsg(why);
            g.audio.play('dry', { volume: 0.5 });
          } else this.placeItem(sel, x, z, this.shopRot);
        }
      }
    }
    this.placeables.showGhost(this.target ? sel : null, this.target?.x ?? 0, this.target?.z ?? 0, this.shopRot, !!this.target?.ok);
  }

  private flashMsg(m: string) {
    this.shopMsg = m;
    this.shopMsgT = 2;
  }

  private async placeItem(item: ShopId, x: number, z: number, rot: number) {
    const g = this.g;
    this.buying = true;
    const err = g.net ? await g.net.buy(item) : '';
    this.buying = false;
    if (err) {
      this.flashMsg(err);
      return;
    }
    if (this.phase !== 'build') return;
    const n: PlacedNet = { id: `${this.me}-${++this.seq}`, o: this.me, i: item, x, z, r: rot };
    const p = this.placeables.add(n);
    if (!p) return;
    this.myOrder.push(n.id);
    g.audio.play(SHOP_BY_ID[item].kind === 'build' ? 'land' : 'switch', { volume: 0.6 });
    if (item === 'stash') this.fillStash(p);
    this.flashMsg(`${SHOP_BY_ID[item].name} placed · Z to undo`);
  }

  /** Private stash: a rifle, ammo and a medkit only you can see and take. */
  private fillStash(p: Placed) {
    const items: [LootKind, WeaponId | undefined, number, number][] = [
      ['gun', 'rifle', 0, 0],
      ['ammo', undefined, 0.9, 0.3],
      ['medkit', undefined, -0.9, 0.3],
    ];
    items.forEach(([k, w, dx, dz], i) => {
      const it = this.loot.add(-1000 - this.seq * 10 - i, k, w, new THREE.Vector3(p.x + dx, p.y, p.z + dz + 0.9), 0, false);
      it.private = p.id;
    });
  }

  private undo() {
    const id = this.myOrder.pop();
    if (!id) return;
    const p = this.placeables.list.find((q) => q.id === id);
    if (!p) return;
    if (p.item === 'stash') for (const it of [...this.loot.items]) if (it.private === id) this.loot.remove(it.id);
    this.placeables.undo(id);
    this.g.net?.unbuy(p.item);
    this.flashMsg(`${SHOP_BY_ID[p.item].name} removed, coins back`);
  }

  private buildPrompt() {
    if (!this.shopSel) return 'Pick something to build with 1–8 · M shows the map';
    const it = SHOP_BY_ID[this.shopSel];
    if (!this.target) return `${it.name}: aim at the ground`;
    return this.target.ok ? `Click to place ${it.name} (${it.price}) · R rotates` : this.shopMsg || 'Can’t place that here';
  }

  /** Build time is up: tell everyone what you placed and go back to your start point. */
  private endBuild() {
    const g = this.g;
    this.shopSel = null;
    this.placeables.showGhost(null, 0, 0, 0, false);
    g.net?.all({ t: 'placed', list: this.placeables.ofOwner(this.me) });
    g.player.reset(this.spawnPos.clone(), Math.atan2(this.spawnPos.x - this.field.centre.x, this.spawnPos.z - this.field.centre.z));
    this.phase = 'reveal';
    this.revealT = REVEAL_GATHER + REVEAL_MAP;
    g.showBanner('BUILD TIME OVER', 'Watch the map: every trap shows for one second', 2.4);
  }

  private hideOthers(on: boolean) {
    for (const r of this.g.remotes.values()) r.hidden = on;
  }

  // ---------------------------------------------------------------- traps
  /** A trap went off (victim is whoever stepped in it). */
  private springTrap(t: Placed, victim: string) {
    const g = this.g;
    if (!this.placeables.remove(t.id)) return;
    const owner = t.owner === this.me ? '' : t.owner;
    const blast = TRAP_BLAST[t.item];
    const at = this.placeables.blastPoint(t);
    if (blast) {
      g.grenadeSys.explode(at, true);
      const me = g.player.pos.clone().setY(g.player.pos.y + 0.9);
      const d = me.distanceTo(at);
      if (d < blast.r && !g.dead && this.phase === 'fight') {
        this.lastWeapon = t.item as never;
        const knock = me.clone().sub(at).normalize().multiplyScalar(6 * (1 - d / blast.r)).setY(3.5);
        g.invulnT = 0;
        g.hurt(blast.dmg * (1 - (d / blast.r) * 0.7), at, knock, owner, false, 'blast');
      }
    } else {
      g.audio.play(t.item === 'bear' ? 'clang' : 'stab', { pos: at, volume: 0.9 });
      if (victim === this.me && !g.dead) {
        this.lastWeapon = t.item as never;
        g.invulnT = 0;
        if (t.item === 'bear') {
          this.rootT = 3;
          g.hurt(35, at, new THREE.Vector3(), owner);
          g.popupText('BEAR TRAP!');
        } else {
          this.slowT = 2.5;
          g.hurt(50, at, new THREE.Vector3(), owner);
          g.popupText('SPIKE PIT!');
        }
      }
    }
    if (victim !== this.me && t.owner === this.me) g.popupText(`${this.nameOf(victim).toUpperCase()} HIT YOUR ${SHOP_BY_ID[t.item].name.toUpperCase()}`);
  }

  /** Movement multiplier from traps: stuck in a bear trap or slowed by spikes. */
  get moveMul() {
    return this.rootT > 0 ? 0 : this.slowT > 0 ? 0.4 : 1;
  }

  // ---------------------------------------------------------------- animals
  /** Hit an animal with a bullet, knife or spear. */
  hitAnimal(id: number, dmg: number) {
    const g = this.g;
    const a = this.animals.get(id);
    if (!a || a.state === 'dead') return;
    if (g.isHost) this.animals.damage(a, dmg, this.me);
    else g.net?.host({ t: 'ahit', id, dmg: +dmg.toFixed(1) });
  }

  private animalBite(kind: AnimalKind, dmg: number, from: THREE.Vector3) {
    const g = this.g;
    if (g.dead || this.phase !== 'fight') return;
    this.lastWeapon = kind as never;
    g.invulnT = 0;
    const knock = g.player.pos.clone().sub(from).setY(0).normalize().multiplyScalar(4).setY(2);
    g.hurt(dmg, from, knock, '');
    g.audio.play(kind === 'shark' || kind === 'gator' ? 'stab' : 'roar', { volume: 0.7 });
  }

  private animalDied(kind: AnimalKind, by: string) {
    const name = ANIMAL_NAMES[kind];
    if (by === this.me) {
      this.g.popupText(`${name.toUpperCase()} DOWN`);
      this.earn('animal', { big: kind === 'lion' || kind === 'bear' });
      this.g.statB.animal();
      this.log(`${this.g.playerName} took down a ${name}`);
    } else if (by) this.log(`${this.nameOf(by)} took down a ${name}`);
  }

  // ---------------------------------------------------------------- map rotation
  private updateMapClock(dt: number) {
    const g = this.g;
    if (this.phase !== 'fight') return;
    this.mapTime += dt;
    if (this.crackT > 0) this.updateCrack(dt);
    if (!g.isHost) return;
    if (this.crackT <= 0 && this.mapTime >= MAP_TIME - CRACK_TIME && this.mapTime < MAP_TIME) {
      g.net?.all({ t: 'bcrack', left: MAP_TIME - this.mapTime });
      this.startCrack(MAP_TIME - this.mapTime);
    }
    if (this.mapTime >= MAP_TIME) {
      const next = (this.mapIndex + 1) % this.rotation.length;
      g.net?.all({ t: 'bmap', to: next, f: this.rotation[next].id });
      this.switchMap(next);
    }
  }

  private startCrack(left: number) {
    if (this.crackT > 0) return;
    this.crackT = Math.max(1, left);
    this.g.audio.play('grenadeBoom', { volume: 0.5 });
  }

  /** The ground splits: glowing fissures open around you, the sky turns red, everything shakes. */
  private updateCrack(dt: number) {
    const g = this.g;
    this.crackT = Math.max(0, this.crackT - dt);
    const k = 1 - this.crackT / CRACK_TIME;
    g.addShake(0.12 + k * 0.5);
    const fog = g.scene.fog as THREE.FogExp2 | null;
    if (fog) {
      fog.color.lerp(new THREE.Color(0x5a1e12), dt * 0.2);
      fog.density = Math.min(fog.density * (1 + dt * 0.04), 0.02);
    }
    if (g.scene.background instanceof THREE.Color) g.scene.background.lerp(new THREE.Color(0x5a1e12), dt * 0.2);
    this.crackFx -= dt;
    if (this.crackFx <= 0) {
      this.crackFx = 0.9 - k * 0.6;
      // a fissure near the player
      const p = g.player.pos;
      const a = Math.random() * Math.PI * 2;
      const d = 4 + Math.random() * 30;
      const x = p.x + Math.cos(a) * d;
      const z = p.z + Math.sin(a) * d;
      const len = 6 + Math.random() * 16;
      const mat = new THREE.MeshBasicMaterial({ color: 0xff5a1a, transparent: true, opacity: 0.95 });
      const crack = new THREE.Mesh(new THREE.BoxGeometry(0.25 + Math.random() * 0.5, 0.08, len), mat);
      crack.position.set(x, g.world.heightAt(x, z) + 0.06, z);
      crack.rotation.y = Math.random() * Math.PI;
      g.scene.add(crack);
      g.effects.smokePuff(crack.position.clone());
      if (Math.random() < 0.5) g.audio.play('grenadeBoom', { volume: 0.15 + k * 0.3, pos: crack.position });
    }
  }

  /** Everyone moves to the next map, keeping their guns, health, lives and coins. */
  private switchMap(to: number) {
    const g = this.g;
    if (to === this.mapIndex) return;
    this.mapIndex = to;
    this.mapTime = 0;
    this.crackT = 0;
    const f = this.rotation[to];
    // the old world's things go with it
    this.loot.dispose();
    this.placeables.dispose();
    this.animals.dispose();
    for (const t of this.treasures) g.scene.remove(t.mesh);
    this.treasures = [];
    for (const sp of this.spears) g.scene.remove(sp.mesh);
    this.spears = [];
    this.mapMode = '';
    this.hiding.reset();
    this.field = f;
    setBattleCamo(f.id);
    g.loadBattleWorld(f.arena);
    this.loot = new Loot(g.scene, g.world, f.loot);
    this.placeables = new Placeables(g.scene, g.world, g.localId);
    this.animals = new Animals(g.scene, g.world, f.water);
    this.animals.populate(f.id, f.animals);
    this.wireAnimals();
    this.mapView = new MapView(g.world);
    this.vehicles.reset();
    this.calls.reset();
    this.weather = applyWeather(g, g.net?.variant);
    // drop in from the sky somewhere on the new map
    const pick = f.respawns[Math.floor(Math.random() * f.respawns.length)] ?? f.spawns[0];
    this.spawnPos.copy(pick);
    if (!g.dead && !this.eliminated) {
      const hp = g.player.health;
      g.player.reset(pick.clone().setY(pick.y + DROP_HEIGHT), Math.atan2(pick.x - f.centre.x, pick.z - f.centre.z) + Math.PI);
      g.player.health = hp; // you keep your health
      g.player.grounded = false;
      this.dropping = true;
      this.dropAge = 0;
    }
    this.flashT = 1;
    g.audio.play('grenadeBoom', { volume: 0.7 });
    g.showBanner(f.name.toUpperCase(), `Map ${to + 1} of ${this.rotation.length} · same guns, health and lives. Loot is fresh.`, 5);
    if (g.isHost) this.pickTreasure();
    g.emitNow();
  }

  private updateDrop() {
    const g = this.g;
    if (!this.dropping) return;
    g.invulnT = Math.max(g.invulnT, 0.5);
    // a slow, steerable fall
    if (g.player.vel.y < -11) g.player.vel.y = -11;
    this.dropAge += 1 / 60;
    if ((g.player.grounded && this.dropAge > 0.4) || g.dead) {
      this.dropping = false;
      g.invulnT = Math.max(g.invulnT, 3); // a moment to get your bearings
      g.popupText(this.field.name.toUpperCase());
    }
  }

  // ---------------------------------------------------------------- bonuses and treasure
  /** Ask the server for a bonus; it checks the caps and answers with the new total. */
  private earn(kind: 'headshot' | 'oneshot' | 'clean' | 'animal' | 'treasure', extra: Record<string, unknown> = {}) {
    if (this.phase !== 'fight') return;
    this.g.net?.serverMsg({ t: 'bonus', kind, ...extra });
  }

  /** The server confirmed a bonus. */
  onBonus(kind: string, add: number, total: number) {
    this.bonus = total;
    if (add <= 0) return;
    const label: Record<string, string> = { headshot: 'HEADSHOT', oneshot: 'ONE-SHOT KILL', clean: 'CLEAN KILL', animal: 'ANIMAL', treasure: 'TREASURE' };
    this.g.coinNote(`+${add} BONUS · ${label[kind] ?? kind.toUpperCase()}`);
    this.g.audio.play('coin', { volume: 0.6 });
  }

  private pickTreasure() {
    const g = this.g;
    const n = this.g.world.half > 150 ? 3 : 1;
    const half = Math.max(15, g.world.half - (g.world.half > 100 ? 20 : 6));
    const clear = Math.min(35, half * 0.5);
    const list: [number, number, number][] = [];
    for (let i = 0, tries = 0; list.length < n && tries < 600; tries++) {
      const x = (Math.random() * 2 - 1) * half;
      const z = (Math.random() * 2 - 1) * half;
      const h = g.world.heightAt(x, z);
      if ((this.field.water !== undefined && h < this.field.water + 0.8) || Math.hypot(x - this.field.centre.x, z - this.field.centre.z) < clear) continue;
      if (this.field.lava && Math.hypot(x - this.field.lava.x, z - this.field.lava.z) < 60) continue;
      if (list.some(([, a, b]) => Math.hypot(a - x, b - z) < half * 0.4)) continue;
      if (g.world.colliders.some((c) => x > c.min.x - 1 && x < c.max.x + 1 && z > c.min.z - 1 && z < c.max.z + 1 && c.max.y > h)) continue;
      list.push([++i, +x.toFixed(1), +z.toFixed(1)]);
    }
    this.setTreasures(list);
    g.net?.all({ t: 'trs', list: this.treasureNet() });
  }

  private treasureNet() {
    return this.treasures.map((t) => [t.id, t.x, t.z, t.dug ? 1 : 0]);
  }

  private setTreasures(list: number[][]) {
    const g = this.g;
    for (const [id, x, z, dug] of list) {
      let t = this.treasures.find((q) => q.id === id);
      if (!t) {
        t = { id, x, z, dug: false, mesh: treasureMound() };
        t.mesh.position.set(x, g.world.heightAt(x, z), z);
        g.scene.add(t.mesh);
        this.treasures.push(t);
      }
      if (dug && !t.dug) this.treasureDug(id, '');
    }
  }

  private treasureDug(id: number, by: string) {
    const t = this.treasures.find((q) => q.id === id);
    if (!t || t.dug) return;
    t.dug = true;
    t.mesh.visible = false;
    if (by === this.me) {
      this.g.popupText('TREASURE FOUND');
      this.earn('treasure', { id: `${id}` });
    } else if (by) this.log(`${this.nameOf(by)} dug up a treasure`);
  }

  private nearTreasure(p: THREE.Vector3) {
    return this.treasures.find((t) => !t.dug && Math.hypot(t.x - p.x, t.z - p.z) < 2.4) ?? null;
  }

  private updateDig(dt: number) {
    const g = this.g;
    const t = !g.dead && this.phase === 'fight' ? this.nearTreasure(g.player.pos) : null;
    if (!t || !g.input.down('KeyE')) {
      this.digT = Math.max(0, this.digT - dt * 2);
      if (!t) this.digId = -1;
      return;
    }
    if (this.digId !== t.id) {
      this.digId = t.id;
      this.digT = 0;
    }
    const before = this.digT;
    this.digT += dt;
    if (Math.floor(before / 0.6) !== Math.floor(this.digT / 0.6)) g.audio.play('stab', { volume: 0.35 });
    if (this.digT >= DIG_TIME) {
      this.digT = 0;
      if (g.isHost) this.claimTreasure(t.id, this.me);
      else g.net?.host({ t: 'dig', id: t.id });
    }
  }

  private claimTreasure(id: number, by: string) {
    const t = this.treasures.find((q) => q.id === id);
    if (!t || t.dug) return;
    this.g.net?.all({ t: 'trdug', id, by });
    this.treasureDug(id, by);
  }

  /** Set yourself on fire (a burning tree). */
  igniteMe() {
    if (this.g.dead) return;
    this.burnT = BURN_TIME * 1.5;
    this.burnBy = '';
  }

  // ---------------------------------------------------------------- map
  showMap(mode: 'traps' | 'radar', seconds: number) {
    this.mapMode = mode;
    this.mapT = seconds;
  }

  private drawMap() {
    const g = this.g;
    const canvas = g.mapCanvas;
    if (!canvas) return;
    const players: MapPlayer[] = [];
    const meAlive = !g.dead;
    if (this.mapMode !== 'traps' && meAlive) players.push({ x: g.player.pos.x, z: g.player.pos.z, yaw: g.player.yaw, name: g.playerName, color: '#ffb21a', me: true });
    // anyone in a foxhole or up a tree shows on everyone's map (M or the radar); everyone else only on the
    // radar. A Ghost call-in keeps you off the map for 40 s.
    if (this.mapMode === 'radar' || this.mapMode === 'self')
      for (const r of g.remotes.values()) if (r.alive && r.lives > 0 && !r.ghost && (r.hiding || this.mapMode === 'radar')) players.push({ x: r.pos.x, z: r.pos.z, yaw: r.yaw, name: r.name, color: '#' + r.color.toString(16).padStart(6, '0'), me: false });
    this.mapView.draw(canvas, this.placeables.list, players, {
      traps: this.mapMode === 'traps' ? 'all' : 'mine',
      me: this.me,
      centre: this.field.centre,
      lava: this.field.lava,
      marks: this.treasures.filter((t) => !t.dug),
    });
  }

  hud(): BattleHud {
    const g = this.g;
    const total = 1 + g.remotes.size;
    return {
      field: this.field.name,
      calls: { menu: this.calls.menu, bounty: this.calls.bountyMenu, options: this.calls.menu ? this.calls.options() : [], targets: this.calls.bountyMenu ? this.calls.targets() : [], msg: this.calls.msg, uav: Math.ceil(this.calls.uavT), ghost: Math.ceil(this.calls.ghostT), drone: Math.ceil(this.calls.drone?.t ?? 0) },
      vehicle: { owned: this.vehicles.owned(), driving: this.vehicles.driving, cooldown: Math.ceil(this.vehicles.cooldown), out: !!this.vehicles.mine, speed: Math.round(Math.abs(this.vehicles.mine?.speed ?? 0) * 3.6) },
      myBounty: g.net?.bounties[this.me] ?? 0,
      dancing: this.emote?.kind ?? '',
      mapIn: this.phase === 'fight' && MAP_TIME - this.mapTime <= 60 && this.crackT <= 0 ? Math.ceil(MAP_TIME - this.mapTime - CRACK_TIME) : 0,
      crack: Math.ceil(this.crackT),
      nextMap: this.rotation[(this.mapIndex + 1) % this.rotation.length].name,
      dropping: this.dropping,
      flash: this.flashT,
      mapNo: this.mapIndex + 1,
      maps: this.rotation.length,
      bonus: this.bonus,
      treasures: this.treasures.filter((t) => !t.dug).length,
      phase: this.phase,
      build:
        this.phase === 'build'
          ? {
              timeLeft: Math.max(0, Math.ceil(this.buildT)),
              coins: g.net?.account?.coins ?? 0,
              sel: this.shopSel,
              rot: this.shopRot,
              msg: this.shopMsg,
              placed: this.myOrder.length,
              max: MAX_PLACED,
              items: SHOP.map((it, i) => ({ id: it.id, name: it.name, price: it.price, blurb: it.blurb, key: String((i + 1) % 10) })),
            }
          : null,
      map: this.mapMode,
      radarIn: Math.max(0, Math.ceil(this.radarT)),
      stuck: this.rootT > 0 ? Math.ceil(this.rootT) : 0,
      readyIn: Math.max(0, Math.ceil(this.readyT)),
      lives: this.lives,
      maxLives: LIVES,
      alive: this.standing().length,
      total,
      pot: this.pot,
      myPrize: this.myPrize,
      entry: g.net?.entry ?? 0,
      practice: !!g.net?.practice,
      kills: this.kills,
      feed: this.feed.filter((f) => this.matchT - f.t < 8).map((f) => f.text),
      prompt: this.prompt(),
      eliminated: this.eliminated,
      place: this.place,
      respawnIn: Number.isFinite(g.respawnT) ? Math.max(0, Math.ceil(g.respawnT)) : 0,
      winner: this.winnerName,
      youWon: this.winnerId === this.me,
      reserve: g.vm.isGun ? g.vm.reserve[g.vm.id] : -1,
      time: Math.floor(this.matchT),
    };
  }

  dispose() {
    setBattleCamo('');
    this.hiding.dispose();
    this.loot.dispose();
    this.placeables.dispose();
    this.animals.dispose();
    for (const t of this.treasures) this.g.scene.remove(t.mesh);
    this.treasures = [];
    this.hideOthers(false);
    for (const s of this.spears) this.g.scene.remove(s.mesh);
    this.spears = [];
    for (const r of this.g.remotes.values()) r.battle = false;
    if (this.g.net) this.g.net.stamp = null;
    this.vehicles.remove();
    this.calls.dispose();
  }
}
