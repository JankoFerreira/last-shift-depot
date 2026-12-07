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
import { ATT_GUNS, attId, type AttKind } from '../src/game/attachments';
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
      equipped: { skin: eq.skin || '', gunskin: eq.gunskin || '', pistol: eq.pistol || '', fav: eq.fav || 'rifle', att: eq.att && typeof eq.att === 'object' ? eq.att : {} },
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
    if (me.owned.includes(def.id)) return c.json({ error: 'You already own that' }, 409);
    if (!addCoins(me.id, -def.price, `store:${def.id}`)) return c.json({ error: 'Not enough coins' }, 400);
    DB.prepare('UPDATE game_profiles SET owned = ? WHERE user_id = ?').bind(JSON.stringify([...me.owned, def.id]), me.id).runSync();
    // wear it straight away (attachments go on their gun)
    const eq: Record<string, unknown> =
      def.kind === 'gun' ? { ...me.equipped, fav: def.weapon! } : def.kind === 'att' ? { ...me.equipped, att: { ...me.equipped.att, [def.weapon!]: { ...(me.equipped.att[def.weapon!] ?? {}), [def.att!]: def.tier } } } : { ...me.equipped, [def.kind]: def.id };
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
    } else if (slot === 'skin' || slot === 'gunskin' || slot === 'pistol') {
      if (item && (!me.owned.includes(item) || STORE_BY_ID[item]?.kind !== slot)) return c.json({ error: 'You don’t own that' }, 400);
      eq[slot] = item || '';
    } else return c.json({ error: 'Unknown slot' }, 400);
    DB.prepare('UPDATE game_profiles SET equipped = ? WHERE user_id = ?').bind(JSON.stringify(eq), me.id).runSync();
    return c.json(profile(me.id));
  });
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

  return { listener, userFromCookie, profile, addCoins, addWin, db: DB };
}
