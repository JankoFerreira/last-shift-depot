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
import { COS_BY_ID, CRATE_PRICE, MASTERY_GUNS, MASTERY_LEVELS, masteryLevel } from '../src/game/extras';
import { STORE } from '../src/game/store';
// bundled as text by esbuild (see the build:server script)
import authSql from './auth/kit/0001_ferion_auth.sql';

const PRIMARY_IDS = ['smg', 'shotgun', 'rifle', 'marksman'];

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
  for (const r of undoMasterySkips()) console.log(`[mastery] undid ${r.skips} skip(s) on ${r.gun} for ${r.user}: kills ${r.before} → ${r.after}, refunded ${r.refund} coins`);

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
  game.post('/buy', async (c) => {
    const { item } = (await c.req.json().catch(() => ({}))) as { item?: string };
    const def = item ? STORE_BY_ID[item] : undefined;
    const me = profile(c.get('user').id)!;
    if (!def) return c.json({ error: 'No such item' }, 400);
    if (def.crate) return c.json({ error: 'Only in mystery crates' }, 400);
    if (me.owned.includes(def.id)) return c.json({ error: 'You already own that' }, 409);
    if (!addCoins(me.id, -def.price, `store:${def.id}`)) return c.json({ error: 'Not enough coins' }, 400);
    DB.prepare('UPDATE game_profiles SET owned = ? WHERE user_id = ?').bind(JSON.stringify([...me.owned, def.id]), me.id).runSync();
    // wear it straight away (attachments go on their gun)
    const eq: Record<string, unknown> =
      def.kind === 'gun' ? { ...me.equipped, fav: def.weapon! } : def.kind === 'cosmetic' ? { ...me.equipped, [def.slot!]: def.id } : def.kind === 'vehicle' || def.kind === 'variant' ? { ...me.equipped } : def.kind === 'att' ? { ...me.equipped, att: { ...me.equipped.att, [def.weapon!]: { ...(me.equipped.att[def.weapon!] ?? {}), [def.att!]: def.tier } } } : { ...me.equipped, [def.kind]: def.id };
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
    } else if (slot === 'skin' || slot === 'gunskin' || slot === 'pistol' || slot === 'armor' || slot === 'helmet') {
      if (item && (!me.owned.includes(item) || STORE_BY_ID[item]?.kind !== slot)) return c.json({ error: 'You don’t own that' }, 400);
      eq[slot] = item || '';
    } else return c.json({ error: 'Unknown slot' }, 400);
    DB.prepare('UPDATE game_profiles SET equipped = ? WHERE user_id = ?').bind(JSON.stringify(eq), me.id).runSync();
    return c.json(profile(me.id));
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

  return { listener, userFromCookie, profile, addCoins, addWin, addMasteryKill, db: DB };
}
