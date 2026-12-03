import * as THREE from 'three';
import type { Game } from '../Game';
import type { NetMsg } from '../Net';
import { GUNS, WEAPONS, WeaponId, buildSpearProp } from '../weapons';
import { PLAYER } from '../Player';
import { Loot, LootNet, lootLabel } from './Loot';
import type { FieldDef, LootKind } from './fields';
import { emberEnv, updateEmber } from './emberIsland';

export const LIVES = 3;
const READY_TIME = 5;
const RESPAWN_TIME = 4;
const MAX_GRENADES = 4;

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

export interface BattleHud {
  field: string;
  phase: 'ready' | 'fight' | 'over';
  readyIn: number;
  lives: number;
  maxLives: number;
  alive: number;
  total: number;
  pot: number;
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
}

/**
 * Battle mode: last player standing. Each client owns its own player (movement, health, lives)
 * and reports its own deaths; shooters detect hits on others and tell the victim. The host owns
 * the loot (who picked up what), checks for a winner and reports it to the server, which pays the pot.
 */
export class Battle {
  loot: Loot;
  phase: 'ready' | 'fight' | 'over' = 'ready';
  readyT = READY_TIME;
  matchT = 0;
  lives = LIVES;
  eliminated = false;
  place = 0;
  kills = 0;
  feed: { t: number; text: string }[] = [];
  winnerId = '';
  winnerName = '';
  pot: number;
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

  constructor(
    private g: Game,
    public field: FieldDef,
    pot: number,
  ) {
    this.pot = pot;
    this.loot = new Loot(g.scene, g.world, field.loot);
    for (const r of g.remotes.values()) {
      r.lives = LIVES;
      r.battle = true;
    }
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
    if (this.phase === 'ready') {
      this.readyT -= dt;
      if (this.readyT <= 0) {
        this.phase = 'fight';
        g.showBanner('GO', 'Grab what you can. Last one standing takes the pot.', 2);
        g.audio.play('waveStart', { volume: 0.5 });
      }
    }
    this.loot.update(g.time);
    if (this.field.id === 'ember') updateEmber(g.camera.position);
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

    // pick up with E
    if (!g.dead && this.phase !== 'over' && g.input.pressed.has('KeyE')) {
      const it = this.loot.nearest(p);
      if (it && this.wants(it.kind)) {
        if (g.isHost) this.grant(this.me, it.id);
        else g.net!.host({ t: 'take', id: it.id });
      }
    }

    this.updateSpears(dt);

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
    if (kind === 'grenade') return this.g.grenades < MAX_GRENADES;
    if (kind === 'knife') return !this.g.vm.has('knife');
    if (kind === 'spear') return this.g.vm.ammo.spear < WEAPONS.spear.magSize;
    return true;
  }

  prompt() {
    if (this.g.dead || this.phase === 'over') return '';
    const it = this.loot.nearest(this.g.player.pos);
    if (!it) return '';
    if (!this.wants(it.kind)) return it.kind === 'medkit' ? 'Health full' : `${lootLabel(it)} (full)`;
    return `E  Pick up ${lootLabel(it)}`;
  }

  // ---------------------------------------------------------------- loot (host decides)
  private grant(by: string, id: number) {
    const it = this.loot.take(id);
    if (!it) return;
    this.g.net?.all({ t: 'taken', id, by, k: it.kind, w: it.weapon });
    if (by === this.me) this.apply(it.kind, it.weapon);
  }

  /** Give the local player what they picked up. */
  private apply(kind: LootKind, weapon?: WeaponId) {
    const g = this.g;
    g.audio.play(kind === 'medkit' ? 'pickup' : 'pickupAmmo', { volume: 0.7 });
    if (kind === 'medkit') {
      g.player.health = Math.min(PLAYER.maxHealth, g.player.health + 50);
      g.popupText('+50 HEALTH');
    } else if (kind === 'grenade') {
      g.grenades = Math.min(MAX_GRENADES, g.grenades + 2);
      g.popupText('+2 GRENADES');
    } else if (kind === 'ammo') {
      g.vm.addAmmo();
      g.popupText('AMMO');
    } else if (kind === 'knife' || kind === 'spear' || (kind === 'gun' && weapon)) {
      const w = kind === 'gun' ? weapon! : kind;
      const dropped = g.vm.give(w);
      if (dropped) this.dropItem('gun', dropped, g.player.pos.clone().add(new THREE.Vector3(0.6, 0, 0.6)));
      g.popupText(lootLabel({ kind, weapon }).toUpperCase());
      if (kind === 'gun') g.vm.switchTo(g.vm.slots.indexOf(w));
    }
    g.emitNow();
  }

  /** Put an item on the ground (host creates it and tells everyone). */
  dropItem(kind: LootKind, weapon: WeaponId | undefined, pos: THREE.Vector3) {
    const g = this.g;
    if (g.isHost) {
      const n = this.loot.drop(kind, weapon, pos);
      g.net?.all({ t: 'loot+', ...n });
    } else g.net!.host({ t: 'drop', k: kind, w: weapon, p: v3(pos) });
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
    const primary = g.vm.slots.find((s) => s !== 'pistol' && GUNS.includes(s));
    if (primary) this.dropItem('gun', primary, at.clone().add(new THREE.Vector3(0.5, 0, 0)));
    if (g.vm.ammo.spear > 0) this.dropItem('spear', undefined, at.clone().add(new THREE.Vector3(-0.5, 0, 0.3)));
    g.net?.all({ t: 'bdead', by, lives: this.lives, w: this.lastWeapon });
    this.onDeathEvent(this.me, by, this.lives, this.lastWeapon);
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
  onDeathEvent(id: string, by: string, lives: number, w: string) {
    const g = this.g;
    const r = g.remotes.get(id);
    if (r) r.lives = lives;
    const victim = this.nameOf(id);
    const how = w === 'lava' ? 'fell into the lava' : w === 'blast' ? 'was blown up' : '';
    if (by && by !== id) {
      const killer = this.nameOf(by);
      this.log(`${killer} ▸ ${victim}${w && WEAPONS[w as WeaponId] ? ` (${WEAPONS[w as WeaponId].name})` : ''}`);
      if (by === this.me) {
        this.kills++;
        g.kills++;
        g.popupText(lives > 0 ? `KILLED ${victim.toUpperCase()}` : `ELIMINATED ${victim.toUpperCase()}`);
        g.audio.play('headshot', { volume: 0.7 });
      }
    } else this.log(how ? `${victim} ${how}` : `${victim} died`);
    if (lives <= 0) {
      this.outOrder.push(id);
      this.log(`${victim} is out`);
    }
  }

  respawn() {
    const g = this.g;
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
    g.vm.setBattleLoadout();
    g.showBanner('BACK IN', 'Pistol and 7 rounds. Make them count.', 2);
  }

  // ---------------------------------------------------------------- network
  onNet(from: string, d: NetMsg) {
    const g = this.g;
    switch (d.t) {
      case 'bhit': {
        if (this.phase !== 'fight') return;
        this.lastAttacker = from;
        this.lastWeapon = (d.w as WeaponId) || '';
        const f = new THREE.Vector3(...(d.f as V3));
        const knock = g.player.pos.clone().sub(f).setY(0).normalize().multiplyScalar(1.5);
        g.hurt(d.dmg as number, f, knock, from);
        break;
      }
      case 'bdead':
        this.onDeathEvent(from, d.by as string, d.lives as number, d.w as string);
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
          if (d.by === this.me) this.apply(d.k as LootKind, d.w as WeaponId | undefined);
        }
        break;
      case 'drop':
        if (g.isHost) {
          const n = this.loot.drop(d.k as LootKind, d.w as WeaponId | undefined, new THREE.Vector3(...(d.p as V3)));
          g.net?.all({ t: 'loot+', ...n });
        }
        break;
      case 'loot+':
        if (!g.isHost && !this.loot.get(d.id as number)) {
          const n = d as unknown as LootNet;
          this.loot.add(n.id, n.k, n.w, new THREE.Vector3(...n.p), 0, true, false);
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

  private end(winner: string, name: string) {
    if (this.phase === 'over') return;
    this.phase = 'over';
    this.winnerId = winner;
    this.winnerName = name;
    const g = this.g;
    if (winner === this.me) {
      this.place = 1;
      g.showBanner('WINNER', this.pot > 0 ? `You take the pot: ${this.pot} coins` : 'Last one standing', 4);
      g.audio.play('waveClear', { volume: 0.7 });
      g.audio.play('coin', { volume: 0.8 });
    } else g.showBanner(`${name.toUpperCase()} WINS`, this.pot > 0 ? `${name} takes the ${this.pot}-coin pot` : '', 4);
    g.endBattleSoon(winner === this.me);
  }

  hud(): BattleHud {
    const g = this.g;
    const total = 1 + g.remotes.size;
    return {
      field: this.field.name,
      phase: this.phase,
      readyIn: Math.max(0, Math.ceil(this.readyT)),
      lives: this.lives,
      maxLives: LIVES,
      alive: this.standing().length,
      total,
      pot: this.pot,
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
    this.loot.dispose();
    for (const s of this.spears) this.g.scene.remove(s.mesh);
    this.spears = [];
    for (const r of this.g.remotes.values()) r.battle = false;
  }
}
