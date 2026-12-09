// Accounts and profiles for Last Shift: the Ferion Login Kit (email + password, sessions, admin)
// running on Node with a SQLite file in DATA_DIR, plus the game's own profile, coins and store.
import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { getRequestListener } from '@hono/node-server';
import { createAuth, type AuthEnv } from './auth/kit/index';
import { sha256 } from './auth/kit/crypto';
import { D1Shim } from './auth/d1';
import { STORE_BY_ID, STARTING_COINS, type Profile } from '../src/game/store';
import { ATT_GUNS, ATT_TIERS, attId, type AttKind } from '../src/game/attachments';
import { MAX_KILL_DIST, STAT_CAPS, emptyCareer, kd, pct, type Career, type StatMsg } from '../src/game/stats';
import { CHEST_COINS, DAILY_REWARD, FRESH_COINS, dayStart, nextDay } from '../src/game/extras';
import { COS_BY_ID, CRATE_PRICE, MASTERY_GUNS, MASTERY_LEVELS, masteryLevel } from '../src/game/extras';
import { STORE } from '../src/game/store';
// bundled as text by esbuild (see the build:server script)
import authSql from './auth/kit/0001_ferion_auth.sql';

const PRIMARY_IDS = ['smg', 'shotgun', 'rifle', 'marksman'];

// battle rules the WebSocket server (server/index.mjs) needs
export { BATTLE_ENTRY, BET_OPTIONS, bonusCap, callPrice, entryFor, prizesFor } from '../src/game/extras';
export { ARMOR_REFILL_PRICE, armorHit, VESTS, HELMETS } from '../src/game/armor';
export { AMMO } from '../src/game/ammo';
export { PREMIUM_SWAP_PRICE, UPGRADES } from '../src/game/store';

export function createApp(dataDir: string) {
  fs.mkdirSync(dataDir, { recursive: true });
  const DB = new D1Shim(path.join(dataDir, 'lastshift.db'));
  DB.db.exec(authSql);
  DB.db.exec(`
    CREATE TABLE IF NOT EXISTS game_profiles (
      user_id    TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
      coins      INTEGER NOT NULL DEFAULT ${STARTING_COINS},
      wins       INTEGER NOT NULL DEFAULT 0,
      owned      TEXT NOT NULL DEFAULT '[]',
      equipped   TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS game_meta (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS game_stats (
      user_id TEXT PRIMARY KEY,
      data    TEXT NOT NULL DEFAULT '{}'
    );
    CREATE TABLE IF NOT EXISTS game_ledger (
      id      INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      delta   INTEGER NOT NULL,
      reason  TEXT NOT NULL,
      at      INTEGER NOT NULL
    );
  `);

  const ensureProfile = (userId: string) => {
    DB.prepare('INSERT OR IGNORE INTO game_profiles (user_id, coins, created_at) VALUES (?, ?, ?)').bind(userId, STARTING_COINS, Date.now()).runSync();
  };

  const auth = createAuth<AuthEnv>({
    appName: 'Last Shift',
    signup: 'open',
    cookieName: 'lastshift_session',
    sessionDays: 60,
    minPasswordLength: 6,
    allowedOrigins: (process.env.ALLOWED_ORIGINS || 'https://lastshift.ferion.co.za').split(',').map((s) => s.trim()),
    onSignup: (_c, user) => ensureProfile(user.id),
  });

  // ---------------------------------------------------------------- profiles
  type Row = { id: string; email: string; name: string; role: 'admin' | 'user'; disabled: number; coins: number; wins: number; owned: string; equipped: string };
  const profile = (userId: string): Profile | null => {
    ensureProfile(userId);
    const r = DB.prepare(
      `SELECT u.id, u.email, u.name, u.role, u.disabled, p.coins, p.wins, p.owned, p.equipped
       FROM auth_users u JOIN game_profiles p ON p.user_id = u.id WHERE u.id = ?`,
    )
      .bind(userId)
      .getSync<Row>();
    if (!r || r.disabled) return null;
    const eq = JSON.parse(r.equipped || '{}');
    return {
      id: r.id,
      email: r.email,
      name: r.name || r.email.split('@')[0],
      role: r.role,
      coins: r.coins,
      wins: r.wins,
      owned: JSON.parse(r.owned || '[]'),
      equipped: {
        skin: eq.skin || '',
        gunskin: eq.gunskin || '',
        pistol: eq.pistol || '',
        fav: eq.fav || 'rifle',
        att: eq.att && typeof eq.att === 'object' ? eq.att : {},
        tracer: eq.tracer || '',
        icon: eq.icon || '',
        killfx: eq.killfx || '',
        death: eq.death || '',
        dance: eq.dance || '',
        armor: eq.armor || '',
        helmet: eq.helmet || '',
        title: eq.title || '',
        chests: Math.max(0, Math.floor(Number(eq.chests) || 0)),
        ammo: eq.ammo && typeof eq.ammo === 'object' ? eq.ammo : {},
        gcamo: eq.gcamo && typeof eq.gcamo === 'object' ? eq.gcamo : {},
        mastery: eq.mastery && typeof eq.mastery === 'object' ? eq.mastery : {},
      },
    };
  };

  /** Add (or take, with a negative amount) coins. Returns false if it would go below zero. */
  const addCoins = (userId: string, delta: number, reason: string) => {
    delta = Math.round(delta);
    if (!delta) return true;
    const r = DB.prepare('UPDATE game_profiles SET coins = coins + ? WHERE user_id = ? AND coins + ? >= 0').bind(delta, userId, delta).runSync();
    if (Number(r.changes) === 0) return false;
    DB.prepare('INSERT INTO game_ledger (user_id, delta, reason, at) VALUES (?, ?, ?, ?)').bind(userId, delta, reason, Date.now()).runSync();
    return true;
  };
  /**
   * One-time repair for the removed "pay to skip a mastery level". A skip set the gun's kill
   * count to that level's target, so for every skipped level we take back its whole band of
   * kills (e.g. skipping to Silver removes 25 − 10 = 15). Kills earned after the skip are kept.
   * The coins paid are refunded, and the ledger rows are marked so this never runs twice.
   */
  const undoMasterySkips = () => {
    const rows = DB.db.prepare("SELECT id, user_id, delta, reason FROM game_ledger WHERE reason LIKE 'mastery:%' ORDER BY id").all() as { id: number; user_id: string; delta: number; reason: string }[];
    if (!rows.length) return [];
    const groups = new Map<string, typeof rows>();
    for (const r of rows) {
      const k = `${r.user_id}|${r.reason.slice('mastery:'.length)}`;
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    const report: { user: string; gun: string; skips: number; before: number; after: number; refund: number }[] = [];
    DB.db.exec('BEGIN');
    try {
      for (const [k, list] of groups) {
        const [userId, gun] = k.split('|');
        let removed = 0;
        let refund = 0;
        for (const r of list) {
          const i = MASTERY_LEVELS.findIndex((m) => m.skip === -r.delta);
          if (i >= 0) removed += MASTERY_LEVELS[i].kills - (i ? MASTERY_LEVELS[i - 1].kills : 0);
          refund += -r.delta;
        }
        const row = DB.db.prepare('SELECT equipped FROM game_profiles WHERE user_id = ?').get(userId) as { equipped: string } | undefined;
        if (row) {
          const eq = JSON.parse(row.equipped || '{}');
          const mastery = { ...(eq.mastery ?? {}) };
          const before = mastery[gun] ?? 0;
          const after = Math.max(0, before - removed);
          mastery[gun] = after;
          const gcamo = { ...(eq.gcamo ?? {}) };
          const lvl = masteryLevel(after);
          if ((gcamo[gun] ?? 0) > lvl) {
            if (lvl) gcamo[gun] = lvl;
            else delete gcamo[gun];
          }
          DB.db.prepare('UPDATE game_profiles SET equipped = ?, coins = coins + ? WHERE user_id = ?').run(JSON.stringify({ ...eq, mastery, gcamo }), refund, userId);
          DB.db.prepare('INSERT INTO game_ledger (user_id, delta, reason, at) VALUES (?, ?, ?, ?)').run(userId, refund, `mastery-refund:${gun}`, Date.now());
          report.push({ user: userId, gun, skips: list.length, before, after, refund });
        }
        for (const r of list) DB.db.prepare("UPDATE game_ledger SET reason = 'mastery-undone:' || substr(reason, 9) WHERE id = ?").run(r.id);
      }
      DB.db.exec('COMMIT');
    } catch (e) {
      DB.db.exec('ROLLBACK');
      throw e;
    }
    return report;
  };
  /**
   * Season 1 (Dec 2026): entry-price battles replace stakes, so everyone starts again from fresh:
   * coins back to FRESH_COINS, nothing owned or equipped, no mastery, wins or stats. Runs once;
   * the old profiles and stats are kept in *_s0 backup tables.
   */
  const seasonReset = () => {
    const done = DB.db.prepare("SELECT value FROM game_meta WHERE key = 'reset:season1'").get();
    if (done) return 0;
    DB.db.exec('BEGIN');
    try {
      DB.db.exec('CREATE TABLE IF NOT EXISTS game_profiles_s0 AS SELECT * FROM game_profiles');
      DB.db.exec('CREATE TABLE IF NOT EXISTS game_stats_s0 AS SELECT * FROM game_stats');
      const users = DB.db.prepare('SELECT user_id, coins FROM game_profiles').all() as { user_id: string; coins: number }[];
      const at = Date.now();
      for (const u of users) DB.db.prepare('INSERT INTO game_ledger (user_id, delta, reason, at) VALUES (?, ?, ?, ?)').run(u.user_id, FRESH_COINS - u.coins, 'season reset', at);
      DB.db.prepare("UPDATE game_profiles SET coins = ?, wins = 0, owned = '[]', equipped = '{}'").run(FRESH_COINS);
      DB.db.exec('DELETE FROM game_stats');
      DB.db.prepare("INSERT INTO game_meta (key, value) VALUES ('reset:season1', ?)").run(String(at));
      DB.db.exec('COMMIT');
      return users.length;
    } catch (e) {
      DB.db.exec('ROLLBACK');
      throw e;
    }
  };

  for (const r of undoMasterySkips()) console.log(`[mastery] undid ${r.skips} skip(s) on ${r.gun} for ${r.user}: kills ${r.before} → ${r.after}, refunded ${r.refund} coins`);

  // ---------------------------------------------------------------- stats
  const careerOf = (userId: string): Career => {
    const r = DB.db.prepare('SELECT data FROM game_stats WHERE user_id = ?').get(userId) as { data: string } | undefined;
    return { ...emptyCareer(), ...(r ? JSON.parse(r.data) : {}) };
  };
  const saveCareer = (userId: string, c: Career) => {
    DB.db.prepare('INSERT INTO game_stats (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data').run(userId, JSON.stringify(c));
  };
  const num = (v: unknown, cap: number) => Math.max(0, Math.min(cap, Math.floor(Number(v) || 0)));
  const WEAPON_ID = /^[a-z0-9-]{1,20}$/;
  /** A match started (battle or co-op mission). */
  const addMatch = (userId: string, mode: 'battle' | 'mission') => {
    const c = careerOf(userId);
    if (mode === 'battle') c.battles++;
    else c.missions++;
    saveCareer(userId, c);
  };
  /** A batch of shots, hits and mission kills from the game (clamped). Returns what was counted. */
  const addStatBatch = (userId: string, raw: Partial<StatMsg>) => {
    const c = careerOf(userId);
    const s = num(raw.s, STAT_CAPS.s);
    const h = Math.min(s, num(raw.h, STAT_CAPS.h));
    const hd = Math.min(h, num(raw.hd, STAT_CAPS.hd));
    const m = { s, h, hd, dmg: num(raw.dmg, STAT_CAPS.dmg), rk: num(raw.rk, STAT_CAPS.rk), dk: num(raw.dk, STAT_CAPS.dk), ak: num(raw.ak, STAT_CAPS.ak) };
    c.shots += m.s;
    c.hits += m.h;
    c.heads += m.hd;
    c.dmg += m.dmg;
    c.robots += m.rk;
    c.drones += m.dk;
    c.animals += m.ak;
    c.streak = Math.max(c.streak, num(raw.streak, STAT_CAPS.streak));
    let left = { s, h, hd };
    for (const [w, v] of Object.entries(raw.w && typeof raw.w === 'object' ? raw.w : {}).slice(0, 12)) {
      if (!WEAPON_ID.test(w) || !v) continue;
      const ws = Math.min(left.s, num(v.s, STAT_CAPS.s));
      const wh = Math.min(ws, left.h, num(v.h, STAT_CAPS.h));
      const whd = Math.min(wh, left.hd, num(v.hd, STAT_CAPS.hd));
      left = { s: left.s - ws, h: left.h - wh, hd: left.hd - whd };
      const e = (c.weapons[w] ||= { k: 0, s: 0, h: 0, hd: 0 });
      e.s += ws;
      e.h += wh;
      e.hd += whd;
    }
    saveCareer(userId, c);
    return m;
  };
  /** A battle death. killer is '' for animals, lava and your own traps. */
  const addDeath = (victim: string, killer: string, weapon: string, head: boolean, dist: number) => {
    const v = careerOf(victim);
    v.deaths++;
    if (killer && killer !== victim) {
      v.killers[killer] = (v.killers[killer] ?? 0) + 1;
      const k = careerOf(killer);
      k.kills++;
      if (head) k.hsKills++;
      k.victims[victim] = (k.victims[victim] ?? 0) + 1;
      k.longest = Math.max(k.longest, Math.min(MAX_KILL_DIST, Math.round(Number(dist) || 0)));
      if (WEAPON_ID.test(weapon)) (k.weapons[weapon] ||= { k: 0, s: 0, h: 0, hd: 0 }).k++;
      saveCareer(killer, k);
    }
    saveCareer(victim, v);
  };
  const coinsWon = (userId: string) =>
    Number((DB.db.prepare("SELECT COALESCE(SUM(delta), 0) n FROM game_ledger WHERE user_id = ? AND reason IN ('pot', 'bonus', 'bounty claimed', 'bounty survived', 'mission')").get(userId) as { n: number }).n);
  const nameById = (ids: string[]) => {
    const out: Record<string, string> = {};
    for (const id of ids) {
      const r = DB.db.prepare('SELECT name, email FROM auth_users WHERE id = ?').get(id) as { name: string; email: string } | undefined;
      out[id] = r ? r.name || r.email.split('@')[0] : 'Player';
    }
    return out;
  };
  /** Everything the stats screen shows for one player. */
  const statsFor = (userId: string) => {
    const p = profile(userId);
    if (!p) return null;
    const c = careerOf(userId);
    const ids = [...new Set([...Object.keys(c.victims), ...Object.keys(c.killers)])];
    const names = nameById(ids);
    const rivals = ids
      .map((id) => ({ id, name: names[id], killed: c.victims[id] ?? 0, killedBy: c.killers[id] ?? 0 }))
      .sort((a, b) => b.killed + b.killedBy - (a.killed + a.killedBy));
    const weapons = Object.entries(c.weapons)
      .map(([id, w]) => ({ id, ...w, acc: pct(w.h, w.s), hs: pct(w.hd, w.h) }))
      .sort((a, b) => b.k - a.k || b.s - a.s);
    return {
      id: p.id,
      name: p.name,
      wins: p.wins,
      coinsWon: coinsWon(userId),
      kills: c.kills,
      deaths: c.deaths,
      kd: kd(c.kills, c.deaths),
      hsKills: c.hsKills,
      battles: c.battles,
      missions: c.missions,
      winRate: pct(p.wins, c.battles),
      robots: c.robots,
      drones: c.drones,
      animals: c.animals,
      shots: c.shots,
      hits: c.hits,
      heads: c.heads,
      acc: pct(c.hits, c.shots),
      hsRate: pct(c.heads, c.hits),
      dmg: c.dmg,
      streak: c.streak,
      longest: c.longest,
      weapons,
      rivals,
    };
  };
  const leaderboard = () => {
    const ids = (DB.db.prepare('SELECT s.user_id id FROM game_stats s JOIN auth_users u ON u.id = s.user_id WHERE u.disabled = 0').all() as { id: string }[]).map((r) => r.id);
    return ids
      .map((id) => statsFor(id))
      .filter((x): x is NonNullable<typeof x> => !!x)
      .map(({ weapons: _w, rivals: _r, ...rest }) => rest)
      .sort((a, b) => b.wins - a.wins || b.kills - a.kills);
  };

  const reset = seasonReset();
  if (reset) console.log(`[season] fresh start: ${reset} player(s) back to ${FRESH_COINS} coins, nothing owned`);
  /** Season 1 started on 1,000 coins, which was too little: everyone who already has a profile gets +2,000 once. */
  const topUp = () => {
    if (DB.db.prepare("SELECT value FROM game_meta WHERE key = 'topup:season1-3000'").get()) return 0;
    const at = Date.now();
    DB.db.exec('BEGIN');
    try {
      // only needed where the 1,000-coin reset already ran; a fresh reset gives 3,000 by itself
      const old = reset ? [] : (DB.db.prepare('SELECT user_id FROM game_profiles').all() as { user_id: string }[]);
      for (const u of old) {
        DB.db.prepare('UPDATE game_profiles SET coins = coins + 2000 WHERE user_id = ?').run(u.user_id);
        DB.db.prepare('INSERT INTO game_ledger (user_id, delta, reason, at) VALUES (?, ?, ?, ?)').run(u.user_id, 2000, 'season top-up', at);
      }
      DB.db.prepare("INSERT INTO game_meta (key, value) VALUES ('topup:season1-3000', ?)").run(String(at));
      DB.db.exec('COMMIT');
      return old.length;
    } catch (e) {
      DB.db.exec('ROLLBACK');
      throw e;
    }
  };
  const topped = topUp();
  if (topped) console.log(`[season] top-up: ${topped} player(s) +2000 coins`);

  const addWin = (userId: string) => DB.prepare('UPDATE game_profiles SET wins = wins + 1 WHERE user_id = ?').bind(userId).runSync();

  /** The signed-in user for a WebSocket upgrade (reads the session cookie). */
  const userFromCookie = async (cookieHeader: string | undefined) => {
    if (!cookieHeader) return null;
    const m = cookieHeader.split(/;\s*/).find((c) => c.startsWith('lastshift_session='));
    if (!m) return null;
    const token = decodeURIComponent(m.slice('lastshift_session='.length));
    const row = DB.prepare(
      `SELECT u.id, s.expires_at AS exp, u.disabled FROM auth_sessions s JOIN auth_users u ON u.id = s.user_id WHERE s.id = ?`,
    )
      .bind(await sha256(token))
      .getSync<{ id: string; exp: number; disabled: number }>();
    if (!row || row.exp < Date.now() || row.disabled) return null;
    return profile(row.id);
  };

  // ---------------------------------------------------------------- HTTP API
  const app = new Hono<AuthEnv>();
  app.route('/api/auth', auth.routes);

  const game = new Hono<AuthEnv>();
  game.use('*', auth.sameOrigin);
  game.use('*', auth.requireUser);
  game.get('/profile', (c) => c.json(profile(c.get('user').id)));
  game.get('/stats', (c) => c.json(statsFor(c.get('user').id)));
  game.get('/stats/board', (c) => c.json(leaderboard()));
  game.get('/stats/:id', (c) => {
    const st = statsFor(c.req.param('id'));
    return st ? c.json(st) : c.json({ error: 'No such player' }, 404);
  });
  game.post('/buy', async (c) => {
    const { item } = (await c.req.json().catch(() => ({}))) as { item?: string };
    const def = item ? STORE_BY_ID[item] : undefined;
    const me = profile(c.get('user').id)!;
    if (!def) return c.json({ error: 'No such item' }, 400);
    if (def.crate) return c.json({ error: 'Only in mystery crates' }, 400);
    if (me.owned.includes(def.id)) return c.json({ error: 'You already own that' }, 409);
    // better attachments and special rounds unlock with kills on that gun
    if (def.kills && def.weapon && (me.equipped.mastery[def.weapon] ?? 0) < def.kills)
      return c.json({ error: `Get ${def.kills} kills with that gun to unlock it (you have ${me.equipped.mastery[def.weapon] ?? 0})` }, 400);
    if (!addCoins(me.id, -def.price, `store:${def.id}`)) return c.json({ error: 'Not enough coins' }, 400);
    DB.prepare('UPDATE game_profiles SET owned = ? WHERE user_id = ?').bind(JSON.stringify([...me.owned, def.id]), me.id).runSync();
    // wear it straight away (attachments go on their gun)
    const eq: Record<string, unknown> =
      def.kind === 'gun' ? { ...me.equipped, fav: def.weapon! } : def.kind === 'cosmetic' ? { ...me.equipped, [def.slot!]: def.id } : def.kind === 'vehicle' || def.kind === 'variant' ? { ...me.equipped } : def.kind === 'ammo' ? { ...me.equipped, ammo: { ...me.equipped.ammo, [def.weapon!]: def.ammo! } } : def.kind === 'att' ? { ...me.equipped, att: { ...me.equipped.att, [def.weapon!]: { ...(me.equipped.att[def.weapon!] ?? {}), [def.att!]: def.tier } } } : { ...me.equipped, [def.kind]: def.id };
    DB.prepare('UPDATE game_profiles SET equipped = ? WHERE user_id = ?').bind(JSON.stringify(eq), me.id).runSync();
    return c.json(profile(me.id));
  });
  game.post('/equip', async (c) => {
    const { slot, item, gun, kind, tier } = (await c.req.json().catch(() => ({}))) as { slot?: string; item?: string; gun?: string; kind?: AttKind; tier?: number };
    const me = profile(c.get('user').id)!;
    const eq = { ...me.equipped };
    if (slot === 'att') {
      // take an attachment off (tier 0) or swap to another tier you own
      if (!gun || !kind || !ATT_GUNS[gun]?.[kind]) return c.json({ error: 'That doesn’t fit' }, 400);
      const t = Number(tier) || 0;
      if (t && !me.owned.includes(attId(gun, kind, t))) return c.json({ error: 'You don’t own that' }, 400);
      const cur = { ...(eq.att[gun] ?? {}) };
      if (t) cur[kind] = t;
      else delete cur[kind];
      eq.att = { ...eq.att, [gun]: cur };
      DB.prepare('UPDATE game_profiles SET equipped = ? WHERE user_id = ?').bind(JSON.stringify(eq), me.id).runSync();
      return c.json(profile(me.id));
    }
    if (slot === 'ammo') {
      // load special rounds you own into a gun ('' for standard)
      if (!gun || (item && !me.owned.includes(`ammo-${gun}-${item}`))) return c.json({ error: 'You don’t own that' }, 400);
      const cur = { ...eq.ammo };
      if (item) cur[gun] = item as never;
      else delete cur[gun];
      eq.ammo = cur;
      DB.prepare('UPDATE game_profiles SET equipped = ? WHERE user_id = ?').bind(JSON.stringify(eq), me.id).runSync();
      return c.json(profile(me.id));
    }
    if (slot === 'fav') {
      if (!item || !(PRIMARY_IDS.includes(item) || me.owned.includes(`wpn-${item}`))) return c.json({ error: 'Pick a gun you have' }, 400);
      eq.fav = item;
    } else if (slot === 'tracer' || slot === 'icon' || slot === 'killfx' || slot === 'death' || slot === 'dance') {
      if (item && (!me.owned.includes(item) || COS_BY_ID[item]?.slot !== slot)) return c.json({ error: 'You don’t own that' }, 400);
      eq[slot] = item || '';
    } else if (slot === 'gcamo') {
      const lvl = Number(tier) || 0;
      if (!gun || !MASTERY_GUNS.includes(gun) || lvl < 0 || lvl > masteryLevel(eq.mastery[gun] ?? 0)) return c.json({ error: 'Not unlocked yet' }, 400);
      eq.gcamo = { ...eq.gcamo, [gun]: lvl };
    } else if (slot === 'skin' || slot === 'gunskin' || slot === 'pistol' || slot === 'armor' || slot === 'helmet' || slot === 'title') {
      if (item && (!me.owned.includes(item) || STORE_BY_ID[item]?.kind !== slot)) return c.json({ error: 'You don’t own that' }, 400);
      eq[slot] = item || '';
    } else return c.json({ error: 'Unknown slot' }, 400);
    DB.prepare('UPDATE game_profiles SET equipped = ? WHERE user_id = ?').bind(JSON.stringify(eq), me.id).runSync();
    return c.json(profile(me.id));
  });
  // ---------------------------------------------------------------- daily reward
  const dailyClaimed = (userId: string, now = Date.now()) =>
    !!DB.db.prepare("SELECT 1 FROM game_ledger WHERE user_id = ? AND reason = 'daily' AND at >= ? LIMIT 1").get(userId, dayStart(now));
  game.get('/daily', (c) => {
    const now = Date.now();
    return c.json({ ready: !dailyClaimed(c.get('user').id, now), amount: DAILY_REWARD, next: nextDay(now), now });
  });
  game.post('/daily', (c) => {
    const id = c.get('user').id;
    const now = Date.now();
    if (dailyClaimed(id, now)) return c.json({ error: 'Already claimed today', next: nextDay(now), now }, 400);
    addCoins(id, DAILY_REWARD, 'daily');
    return c.json({ ok: true, amount: DAILY_REWARD, profile: profile(id), next: nextDay(now), now });
  });

  // ---------------------------------------------------------------- mystery crates
  /** What a crate can give: coins (sometimes a jackpot), or something you don't own yet. */
  game.post('/crate', (c) => {
    const me = profile(c.get('user').id)!;
    if (!addCoins(me.id, -CRATE_PRICE, 'crate')) return c.json({ error: 'Not enough coins' }, 400);
    const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
    const notOwned = (pred: (i: (typeof STORE)[number]) => boolean) => STORE.filter((i) => pred(i) && !me.owned.includes(i.id));
    const r = Math.random();
    let prize: { type: 'coins'; coins: number; rarity: string } | { type: 'item'; id: string; rarity: string } = { type: 'coins', coins: 40, rarity: 'common' };
    const give = (list: (typeof STORE)[number][], rarity: string) => (list.length ? (prize = { type: 'item', id: pick(list).id, rarity }) : null);
    if (r < 0.02) prize = { type: 'coins', coins: 1000, rarity: 'jackpot' };
    else if (r < 0.04) give(notOwned((i) => i.kind === 'gun'), 'legendary') ?? (prize = { type: 'coins', coins: 500, rarity: 'epic' });
    else if (r < 0.1) give(notOwned((i) => !!i.crate), 'exclusive') ?? (prize = { type: 'coins', coins: 300, rarity: 'epic' });
    else if (r < 0.2) give(notOwned((i) => i.kind === 'att'), 'rare') ?? (prize = { type: 'coins', coins: 150, rarity: 'rare' });
    else if (r < 0.32) give(notOwned((i) => i.kind === 'gunskin'), 'rare') ?? (prize = { type: 'coins', coins: 120, rarity: 'rare' });
    else if (r < 0.46) give(notOwned((i) => i.kind === 'skin' && !i.crate), 'uncommon') ?? (prize = { type: 'coins', coins: 100, rarity: 'uncommon' });
    else if (r < 0.6) give(notOwned((i) => i.kind === 'cosmetic' && !i.crate), 'uncommon') ?? (prize = { type: 'coins', coins: 90, rarity: 'uncommon' });
    else prize = { type: 'coins', coins: [30, 50, 60, 80, 120, 150, 200][Math.floor(Math.random() * 7)], rarity: 'common' };
    if (prize.type === 'coins') addCoins(me.id, prize.coins, 'crate prize');
    else {
      const won = prize.id;
      DB.prepare('UPDATE game_profiles SET owned = ? WHERE user_id = ?').bind(JSON.stringify([...me.owned, won]), me.id).runSync();
    }
    return c.json({ prize, profile: profile(me.id) });
  });

  // ---------------------------------------------------------------- treasure chests
  const setEquipped = (userId: string, patch: Record<string, unknown>) => {
    const row = DB.db.prepare('SELECT equipped FROM game_profiles WHERE user_id = ?').get(userId) as { equipped: string } | undefined;
    if (!row) return;
    DB.db.prepare('UPDATE game_profiles SET equipped = ? WHERE user_id = ?').run(JSON.stringify({ ...JSON.parse(row.equipped || '{}'), ...patch }), userId);
  };
  /** A chest from battle treasure (the game server calls this). Returns how many you have. */
  const addChest = (userId: string) => {
    const me = profile(userId);
    if (!me) return 0;
    const n = me.equipped.chests + 1;
    setEquipped(userId, { chests: n });
    return n;
  };
  /** Open a chest: coins, an attachment, a gun skin or a skin (never something you own). */
  game.post('/chest', (c) => {
    const me = profile(c.get('user').id)!;
    if (me.equipped.chests < 1) return c.json({ error: 'No chests to open' }, 400);
    setEquipped(me.id, { chests: me.equipped.chests - 1 });
    const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
    const notOwned = (pred: (i: (typeof STORE)[number]) => boolean) => STORE.filter((i) => pred(i) && !me.owned.includes(i.id) && !i.crate);
    const r = Math.random();
    let prize: { type: 'coins'; coins: number; rarity: string } | { type: 'item'; id: string; rarity: string } = { type: 'coins', coins: pick(CHEST_COINS), rarity: 'common' };
    const give = (list: (typeof STORE)[number][], rarity: string) => (list.length ? (prize = { type: 'item', id: pick(list).id, rarity }) : null);
    if (r < 0.25) give(notOwned((i) => i.kind === 'att'), 'rare') ?? (prize = { type: 'coins', coins: 300, rarity: 'rare' });
    else if (r < 0.45) give(notOwned((i) => i.kind === 'gunskin'), 'rare') ?? (prize = { type: 'coins', coins: 250, rarity: 'rare' });
    else if (r < 0.65) give(notOwned((i) => i.kind === 'skin'), 'uncommon') ?? (prize = { type: 'coins', coins: 200, rarity: 'uncommon' });
    if (prize.type === 'coins') addCoins(me.id, prize.coins, 'chest');
    else DB.prepare('UPDATE game_profiles SET owned = ? WHERE user_id = ?').bind(JSON.stringify([...me.owned, prize.id]), me.id).runSync();
    return c.json({ prize, profile: profile(me.id) });
  });

  // ---------------------------------------------------------------- weapon mastery
  // Mastery is earned with kills only. Skipping was removed (Dec 2026); see undoMasterySkips below.
  game.post('/mastery/skip', (c) => c.json({ error: 'Mastery can only be earned with kills' }, 410));
  void ATT_TIERS;

  app.route('/api/game', game);
  app.notFound((c) => c.json({ error: 'Not found' }, 404));

  // Behind the proxy the app sees http://; tell Hono the page was really https so the
  // Login Kit's same-origin check and secure cookies work.
  const listener = getRequestListener((req: Request) => {
    const proto = req.headers.get('x-forwarded-proto');
    if (proto === 'https' && req.url.startsWith('http://')) {
      const url = 'https://' + req.url.slice('http://'.length);
      const init: RequestInit & { duplex?: string } = { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body, duplex: 'half' };
      return app.fetch(new Request(url, init), { DB } as never);
    }
    return app.fetch(req, { DB } as never);
  });

  /** A kill with a gun (counted by the game server, capped per match). Returns the new kill count and level. */
  const addMasteryKill = (userId: string, gun: string) => {
    if (!MASTERY_GUNS.includes(gun)) return null;
    const me = profile(userId);
    if (!me) return null;
    const before = me.equipped.mastery[gun] ?? 0;
    const kills = before + 1;
    const eq = { ...me.equipped, mastery: { ...me.equipped.mastery, [gun]: kills } };
    const up = masteryLevel(kills) > masteryLevel(before);
    if (up) eq.gcamo = { ...eq.gcamo, [gun]: masteryLevel(kills) }; // wear the new camo straight away
    DB.prepare('UPDATE game_profiles SET equipped = ? WHERE user_id = ?').bind(JSON.stringify(eq), userId).runSync();
    return { kills, level: masteryLevel(kills), up };
  };

  return { listener, userFromCookie, profile, addCoins, addWin, addChest, addMasteryKill, addMatch, addStatBatch, addDeath, db: DB };
}
