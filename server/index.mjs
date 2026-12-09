// Last Shift server: serves the built game (dist/) and relays co-op messages over WebSocket (/ws).
// The game itself runs in the browsers: the room's host simulates enemies, everyone else syncs to it.
// This server manages rooms (create/join by code), relays messages, migrates the host,
// and keeps profiles (Ferion Login Kit), coins, the store and battle wagers (server-dist/app.mjs).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { ARMOR_REFILL_PRICE, BATTLE_ENTRY, BET_OPTIONS, entryFor, PREMIUM_SWAP_PRICE, UPGRADES, bonusCap, callPrice, createApp, prizesFor } from '../server-dist/app.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = process.env.DIST_DIR || path.join(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 80);
const MAX_PLAYERS = 4;
const MAX_MSG = 64 * 1024;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
// coins for extracting from each mission arena, and for finishing the mission
const MISSION_REWARD = [15, 25, 35, 45];
const VICTORY_BONUS = 30;
// battle shop prices (same table as src/game/battle/shop.ts) and how long the build phase lasts
const SHOP_PRICES = { mine: 15, wire: 10, bear: 12, spikes: 12, barbed: 10, wall: 8, trench: 20, shelter: 25, tower: 35, stash: 30 };
const MAX_PLACED = 10;
const BUILD_TIMES = [30, 60, 90, 120]; // the host picks how long the build phase lasts
const LOAD_GRACE = 15000; // on top of the build phase: loading time
// in-match gun upgrades (same as UPGRADES in src/game/store.ts)
/** Battle bonuses: coins on top of the prizes, paid at the end of the match (capped by the entry). */
const BONUS = {
  headshot: { coins: 3, cap: 10 }, // a kill finished with a headshot
  oneshot: { coins: 4, cap: 8 }, // a kill in a single hit
  clean: { coins: 2, cap: 10 }, // a kill in three hits or fewer
  animal: { coins: 2, cap: 12 }, // +1 for a lion or a bear
  treasure: { coins: 15, cap: 2 },
};
const TREASURES = 3;
const CALL_PRICES = { uav: 40, airdrop: 100, mortar: 120, drone: 200, ghost: 60 };
const BOUNTY_AMOUNTS = [25, 50, 100];
const MAX_CALLS = 30;
const MAX_MASTERY_KILLS = 80;
const PREMIUM = ['warden', 'phantom', 'reaper', 'hydra', 'tempest', 'arc'];
const PREMIUM_SWAP = PREMIUM_SWAP_PRICE;
const UPGRADE_PRICES = { ...Object.fromEntries(Object.entries(UPGRADES).map(([k, v]) => [k, v.price])), armor: ARMOR_REFILL_PRICE };
const MAX_UPGRADES = 40;

// ---------------------------------------------------------------- profiles and coins (SQLite)
const game = createApp(DATA_DIR);
function accountMsg(id) {
  const p = game.profile(id);
  return p ? { t: 'account', name: p.name, coins: p.coins, wins: p.wins, profile: p } : { t: 'account', name: '', coins: 0, wins: 0 };
}
const coinsOf = (id) => game.profile(id)?.coins ?? 0;
const nameOf = (id) => game.profile(id)?.name ?? 'Player';
const MAX_MATCH_DEATHS = 12;
/** This match's scoreboard line for a player (by account). */
function scoreOf(room, account) {
  room.scores ||= new Map();
  let r = room.scores.get(account);
  if (!r) room.scores.set(account, (r = { k: 0, d: 0, hk: 0, s: 0, h: 0, hd: 0, dmg: 0, rk: 0, ak: 0 }));
  return r;
}
/** The scoreboard, with peer ids and names, best first. */
function scoresOf(room) {
  const out = [];
  for (const p of room.players.values()) {
    if (!p.account) continue;
    out.push({ id: p.id, name: nameOf(p.account), title: game.profile(p.account)?.equipped.title || '', ...scoreOf(room, p.account) });
  }
  return room.mode === 'battle' ? out.sort((a, b) => b.k - a.k || a.d - b.d) : out.sort((a, b) => b.rk - a.rk);
}
function addCoins(id, n, reason = 'game') {
  if (!id) return false;
  return game.addCoins(id, n, reason);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    const n = game.db.prepare('SELECT COUNT(*) AS n FROM auth_users').getSync()?.n ?? 0;
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, accounts: n }));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    game.listener(req, res);
    return;
  }
  let p = decodeURIComponent(url.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(DIST, p));
  if (!file.startsWith(DIST)) {
    res.writeHead(403).end();
    return;
  }
  fs.stat(file, (err, st) => {
    const target = !err && st.isFile() ? file : path.join(DIST, 'index.html'); // SPA fallback
    const ext = path.extname(target);
    const immutable = target.includes(`${path.sep}assets${path.sep}`);
    res.writeHead(200, {
      'content-type': TYPES[ext] || 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    fs.createReadStream(target).pipe(res);
  });
});

// ---------------------------------------------------------------- rooms
/** @type {Map<string, {code:string, hostId:string, players: Map<string, any>, started:boolean, created:number}>} */
const rooms = new Map();
let nextId = 1;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

function makeCode() {
  for (let i = 0; i < 100; i++) {
    let c = '';
    for (let k = 0; k < 4; k++) c += LETTERS[Math.floor(Math.random() * LETTERS.length)];
    if (!rooms.has(c)) return c;
  }
  return String(Date.now()).slice(-4);
}

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
}

function roster(room) {
  return [...room.players.values()].map((p) => ({ id: p.id, name: p.name, coins: coinsOf(p.account), stake: p.stake || 0, account: !!p.account, skin: p.skin || '', looks: p.looks || null }));
}

function roomInfo(room) {
  return { t: 'room', mode: room.mode, field: room.field, variant: room.variant || 'day', hostId: room.hostId, players: roster(room), practice: !!room.practice, entry: entryOf(room), build: room.build || 30, bet: room.bet || 0, sponsors: Object.fromEntries(room.sponsors ?? []), pot: room.match?.active ? room.match.pot : 0, prizes: room.match?.active ? room.match.prizes : [], started: room.started, bounties: room.match?.active ? Object.fromEntries([...room.match.bounties].map(([k, v]) => [k, v.total])) : {} };
}

/** What other players see of you: gun skin, mastery camos, cosmetics, vehicles. */
function looksOf(p) {
  const e = p.equipped;
  return { title: e.title || '', gs: e.gunskin, gc: e.gcamo, tracer: e.tracer, icon: e.icon, killfx: e.killfx, death: e.death, dance: e.dance, veh: p.owned.filter((i) => i.startsWith('veh-')).map((i) => i.slice(4)), vars: p.owned.filter((i) => i.startsWith('var-')).map((i) => i.slice(4)) };
}

function pushAccount(client) {
  if (client.account) send(client.ws, accountMsg(client.account));
}

/** What this room's battle costs to enter. */
function entryOf(room) {
  return 0; // no entry fees: players stake what they like
}
/** Give every entry back (match cancelled). */
function refund(room) {
  const m = room.match;
  if (!m || !m.active) return;
  for (const [key, amt] of m.entries) addCoins(m.paidBy?.get(key) ?? key, amt, 'refund');
  for (const b of m.bounties?.values() ?? []) for (const [acc, amt] of b.from) addCoins(acc, amt, 'bounty refund');
  m.bounties?.clear();
  m.active = false;
  for (const p of room.players.values()) pushAccount(p);
}

function broadcast(room, msg, exceptId) {
  const s = JSON.stringify(msg);
  for (const p of room.players.values()) if (p.id !== exceptId) send(p.ws, s);
}

/**
 * Pay out a battle: prizes by place (the winner, then whoever was knocked out last…), bonuses, bounties.
 * `rest` orders anyone still standing who isn't the winner (when the match ends early).
 */
function settle(room, winnerPeer, why = '') {
  const match = room.match;
  if (!match?.active) return;
  const key = match.players.get(winnerPeer);
  if (!key) return;
  game.addWin(key);
  match.active = false;
  const order = [key];
  // still standing but not the winner (the match was cut short): most kills, fewest deaths first
  const standing = [...match.entries.keys()].filter((acc) => acc !== key && !match.out.includes(acc));
  const sc = (acc) => room.scores?.get(acc) ?? { k: 0, d: 0 };
  standing.sort((a, b) => sc(b).k - sc(a).k || sc(a).d - sc(b).d);
  order.push(...standing);
  for (const acc of [...match.out].reverse()) if (acc !== key && !order.includes(acc)) order.push(acc);
  const placings = [];
  order.forEach((acc, i) => {
    const prize = match.entries.has(acc) ? (match.prizes[i] ?? 0) : 0;
    if (prize > 0) addCoins(acc, prize, 'prize');
    const peer = [...match.players].find(([, a]) => a === acc)?.[0] ?? '';
    placings.push({ id: peer, name: nameOf(acc), place: i + 1, prize, paid: match.entries.get(acc) ?? 0 });
  });
  const bonuses = {};
  for (const [acc, b] of match.bonus) {
    if (b.coins <= 0) continue;
    addCoins(acc, b.coins, 'bonus');
    bonuses[acc] = b.coins;
  }
  const byPeer = {};
  for (const [peer, acc] of match.players) if (bonuses[acc]) byPeer[peer] = bonuses[acc];
  // bounties: whoever survives with a price on their head keeps it; the rest go back
  for (const [target, b] of match.bounties) {
    if (target === winnerPeer) addCoins(key, b.total, 'bounty survived');
    else for (const [acc, amt] of b.from) addCoins(acc, amt, 'bounty refund');
  }
  match.bounties.clear();
  broadcast(room, { t: 'paid', id: winnerPeer, name: nameOf(key), pot: match.pot, entry: match.entry, prize: placings[0]?.prize ?? 0, placings, bonus: byPeer, scores: scoresOf(room), why });
  for (const p of room.players.values()) pushAccount(p);
}

function leave(client) {
  const room = client.room && rooms.get(client.room);
  if (!room) return;
  room.players.delete(client.id);
  client.room = null;
  // sponsorships by or for this player are off
  if (room.sponsors) for (const [t, by] of [...room.sponsors]) if (t === client.id || by === client.id) room.sponsors.delete(t);
  // leaving a battle you paid into counts as being knocked out
  if (room.match?.active && client.account && room.match.entries.has(client.account) && !room.match.out.includes(client.account)) room.match.out.push(client.account);
  const wasHost = room.hostId === client.id;
  if (room.players.size === 0) {
    refund(room); // nobody left to win it
    rooms.delete(room.code);
    return;
  }
  if (wasHost) room.hostId = room.players.keys().next().value; // host migration
  // leaving a battle forfeits it: your entry stays in the pot. If that leaves one player standing they win;
  // if the host (who runs the battle) leaves, the match ends now and whoever's still in is paid by kills.
  const match = room.match;
  if (room.mode === 'battle' && match?.active) {
    const standing = [...room.players.values()].filter((p) => match.players.has(p.id) && !(p.account && match.out.includes(p.account)));
    if (standing.length === 1 || (wasHost && standing.length > 1)) {
      const sc = (p) => (p.account && room.scores?.get(p.account)) || { k: 0, d: 0 };
      standing.sort((a, b) => sc(b).k - sc(a).k || sc(a).d - sc(b).d);
      settle(room, standing[0].id, `${client.name || 'A player'} left the battle`);
      room.started = false;
    } else if (standing.length === 0) {
      refund(room);
      room.started = false;
    }
  }
  broadcast(room, { t: 'left', id: client.id, hostId: room.hostId, players: roster(room) });
  broadcast(room, roomInfo(room));
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG });

wss.on('connection', (ws, req) => {
  const client = { id: String(nextId++), ws, name: 'Player', room: null, alive: true, msgs: 0, window: Date.now(), account: null, skin: '', upgrades: 0 };
  // signed in? the profile session cookie comes with the WebSocket upgrade
  const authed = game.userFromCookie(req.headers.cookie).then((p) => {
    if (!p) return send(ws, { t: 'account', name: '', coins: 0, wins: 0, anon: true });
    client.account = p.id;
    client.name = p.name.replace(/[^\w \-.]/g, '').slice(0, 16) || 'Player';
    client.skin = p.equipped.skin;
    client.looks = looksOf(p);
    send(ws, accountMsg(p.id));
  });
  ws.on('pong', () => (client.alive = true));
  ws.on('message', (raw) => {
    // basic flood protection: 120 messages per second
    const now = Date.now();
    if (now - client.window > 1000) {
      client.window = now;
      client.msgs = 0;
    }
    if (++client.msgs > 120) return;
    let m;
    try {
      m = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!m || typeof m.t !== 'string') return;
    const name = typeof m.name === 'string' ? m.name.replace(/[^\w \-.]/g, '').slice(0, 16) || 'Player' : client.name;

    if (m.t === 'whoami') {
      // the profile changed (store, equip, rename): reload it
      authed.then(() => {
        if (!client.account) return send(ws, { t: 'account', name: '', coins: 0, wins: 0, anon: true });
        const p = game.profile(client.account);
        if (p) {
          client.skin = p.equipped.skin;
          client.looks = looksOf(p);
          client.name = p.name.replace(/[^\w \-.]/g, '').slice(0, 16) || 'Player';
        }
        send(ws, accountMsg(client.account));
        const room = client.room && rooms.get(client.room);
        if (room) broadcast(room, roomInfo(room));
      });
      return;
    }
    if ((m.t === 'create' || m.t === 'join') && !client.account) return send(ws, { t: 'error', error: 'Sign in to your profile first' });
    if (m.t === 'create') {
      leave(client);
      const code = makeCode();
      const room = { code, hostId: client.id, players: new Map([[client.id, client]]), started: false, created: now, mode: 'mission', field: 'ember', match: null, rewarded: new Set(), startedAt: 0, lastReward: 0 };
      rooms.set(code, room);
      client.room = code;
      send(ws, { t: 'joined', code, id: client.id, hostId: client.id, players: roster(room) });
      send(ws, roomInfo(room));
      return;
    }
    if (m.t === 'join') {
      const code = String(m.code || '').toUpperCase().slice(0, 6);
      const room = rooms.get(code);
      if (!room) return send(ws, { t: 'error', error: 'Room not found' });
      if (room.players.size >= MAX_PLAYERS) return send(ws, { t: 'error', error: 'Room is full' });
      if (room.mode === 'battle' && room.started) return send(ws, { t: 'error', error: 'A battle is in progress in that room. Try again when it ends.' });
      if ([...room.players.values()].some((p) => p.account === client.account)) return send(ws, { t: 'error', error: 'You are already in this room on another tab' });
      leave(client);
      room.players.set(client.id, client);
      client.room = code;
      send(ws, { t: 'joined', code, id: client.id, hostId: room.hostId, players: roster(room), started: room.started });
      broadcast(room, { t: 'peer', id: client.id, name: client.name, players: roster(room) }, client.id);
      broadcast(room, roomInfo(room));
      return;
    }
    if (m.t === 'leave') return leave(client);

    const room = client.room && rooms.get(client.room);
    if (!room) return;
    const isHost = client.id === room.hostId;
    if (m.t === 'setmode') {
      if (!isHost || room.started) return;
      if (m.mode === 'mission' || m.mode === 'battle') room.mode = m.mode;
      if (typeof m.field === 'string') room.field = m.field.slice(0, 16);
      // night or storm: only if the host has unlocked it
      if (m.variant === 'day' || ((m.variant === 'night' || m.variant === 'storm') && client.looks?.vars?.includes(m.variant))) room.variant = m.variant;
      if (m.practice !== undefined) room.practice = !!m.practice;
      if (BUILD_TIMES.includes(Number(m.build))) room.build = Number(m.build);
      if (m.bet !== undefined && BET_OPTIONS.includes(Number(m.bet))) room.bet = Number(m.bet);
      broadcast(room, roomInfo(room));
      return;
    }
    if (m.t === 'stake') {
      // each player puts up their own stake (0 up to all their coins)
      if (room.started || !client.account) return;
      client.stake = Math.max(0, Math.min(coinsOf(client.account), Math.floor(Number(m.amount) || 0)));
      broadcast(room, roomInfo(room));
      return;
    }
    if (m.t === 'sponsor') {
      // pay another player's battle entry (in the lobby)
      if (room.started || room.mode !== 'battle' || !client.account) return;
      const target = String(m.target);
      if (target === client.id || !room.players.has(target)) return;
      room.sponsors ||= new Map();
      if (m.on) room.sponsors.set(target, client.id);
      else if (room.sponsors.get(target) === client.id) room.sponsors.delete(target);
      broadcast(room, roomInfo(room));
      return;
    }
    if (m.t === 'started') {
      if (!isHost) return;
      const v = !!m.v;
      if (v && !room.started) {
        room.startedAt = now;
        room.lastReward = now;
        room.rewarded = new Set();
        for (const p of room.players.values()) p.upgrades = 0;
        if (room.mode === 'battle') {
          // stakes, as in the beginning: everyone puts up what they like, the winner takes the pot,
          // and the house doubles the pot when at least two players staked something
          const entries = new Map();
          const paidBy = new Map();
          let pot = 0;
          let top = 0;
          let stakers = 0;
          if (!room.practice)
            for (const p of room.players.values()) {
              if (!p.account) continue;
              const amt = Math.max(0, Math.min(p.stake || 0, coinsOf(p.account)));
              if (amt > 0 && !addCoins(p.account, -amt, 'stake')) continue;
              entries.set(p.account, amt);
              pot += amt;
              top = Math.max(top, amt);
              if (amt > 0) stakers++;
            }
          for (const p of room.players.values()) p.stake = 0;
          if (stakers >= 2) pot *= 2;
          const entry = top;
          room.sponsors?.clear();
          const prizes = [pot];
          room.match = { entry, entries, paidBy, prizes, pot, out: [], calls: new Map(), active: true, buildUntil: now + (room.build || 30) * 1000 + LOAD_GRACE, bought: new Map(), bonus: new Map(), treasures: new Set(), bounties: new Map(), mkills: new Map(), players: new Map([...room.players.values()].map((p) => [p.id, p.account])) };
          for (const p of room.players.values()) pushAccount(p);
        }
      } else if (!v && room.started && room.match?.active) {
        refund(room); // ended without a winner
      }
      if (v && !room.started) {
        room.mkills = new Map();
        room.scores = new Map();
        for (const p of room.players.values()) if (p.account) game.addMatch(p.account, room.mode === 'battle' ? 'battle' : 'mission');
      }
      room.started = v;
      broadcast(room, roomInfo(room));
      return;
    }
    if (m.t === 'buy') {
      // battle shop: only during the build phase, only what you can afford
      const match = room.match;
      const reply = (ok, error) => send(ws, { t: 'bought', rid: m.rid, ok, error, item: m.item });
      if (typeof m.item === 'string' && m.item.startsWith('up:')) {
        // in-match gun upgrade, missions or battles
        let price = UPGRADE_PRICES[m.item.slice(3)];
        // swapping to a premium store gun costs more
        if (m.item === 'up:swap' && PREMIUM.includes(game.profile(client.account)?.equipped.fav)) price = PREMIUM_SWAP;
        if (!price || !room.started) return reply(false, 'Upgrades work during a match');
        if (client.upgrades >= MAX_UPGRADES) return reply(false, 'That’s enough upgrades for one match');
        if (!addCoins(client.account, -price, m.item)) return reply(false, 'Not enough coins');
        client.upgrades++;
        reply(true);
        pushAccount(client);
        return;
      }
      const price = SHOP_PRICES[m.item];
      if (room.mode !== 'battle' || !match?.active || !price) return reply(false, 'The shop is closed');
      if (now > match.buildUntil) return reply(false, 'Build time is over');
      const n = match.bought.get(client.id) || 0;
      if (n >= MAX_PLACED) return reply(false, `You can place ${MAX_PLACED} things`);
      if (!addCoins(client.account, -price, `shop:${m.item}`)) return reply(false, 'Not enough coins');
      match.bought.set(client.id, n + 1);
      reply(true);
      pushAccount(client);
      return;
    }
    if (m.t === 'unbuy') {
      // undo during the build phase gives the coins back
      const match = room.match;
      const price = SHOP_PRICES[m.item];
      if (room.mode !== 'battle' || !match?.active || !price || now > match.buildUntil) return;
      const n = match.bought.get(client.id) || 0;
      if (n <= 0) return;
      match.bought.set(client.id, n - 1);
      addCoins(client.account, price, 'unbuy');
      pushAccount(client);
      return;
    }
    if (m.t === 'call') {
      // battle call-ins and bounties, paid from your coins during the fight
      const match = room.match;
      const reply = (ok, error) => send(ws, { t: 'called', rid: m.rid, ok, error, kind: m.kind });
      if (room.mode !== 'battle' || !match?.active || !client.account) return reply(false, 'Only during a battle');
      if (m.kind === 'bounty') {
        const target = String(m.target);
        const amount = Number(m.amount);
        if (!BOUNTY_AMOUNTS.includes(amount) || target === client.id || !match.players.has(target)) return reply(false, 'Can’t put a bounty on that');
        if (!addCoins(client.account, -amount, 'bounty')) return reply(false, 'Not enough coins');
        const b = match.bounties.get(target) || { total: 0, from: [] };
        b.total += amount;
        b.from.push([client.account, amount]);
        match.bounties.set(target, b);
        reply(true);
        pushAccount(client);
        broadcast(room, { t: 'bounty', id: target, total: b.total, by: client.id, amount });
        return;
      }
      const base = CALL_PRICES[m.kind];
      if (!base) return reply(false, 'No such call-in');
      if (now < match.buildUntil) return reply(false, 'Wait for the fight to start');
      const used = match.calls?.get(client.id) || 0;
      if (used >= MAX_CALLS) return reply(false, 'That’s enough call-ins for one match');
      // each repeat of the same call-in costs 50% more
      const kindKey = `${client.id}:${m.kind}`;
      const times = (match.callKinds ||= new Map()).get(kindKey) || 0;
      const price = callPrice(base, times);
      if (!addCoins(client.account, -price, `call:${m.kind}`)) return reply(false, `Not enough coins (${price})`);
      (match.calls ||= new Map()).set(client.id, used + 1);
      match.callKinds.set(kindKey, times + 1);
      send(ws, { t: 'called', rid: m.rid, ok: true, kind: m.kind, price, next: callPrice(base, times + 1) });
      pushAccount(client);
      return;
    }
    if (m.t === 'died') {
      // the victim reports who killed them: stats, and pays out any bounty on their head
      const match = room.match;
      if (room.mode !== 'battle' || !match?.active) return;
      const by = String(m.by || '');
      if (m.out && client.account && match.entries.has(client.account) && !match.out.includes(client.account)) match.out.push(client.account);
      if (client.account) {
        const mine = scoreOf(room, client.account);
        if (mine.d < MAX_MATCH_DEATHS) {
          mine.d++;
          const killer = by && by !== client.id ? match.players.get(by) : '';
          if (killer) {
            const ks = scoreOf(room, killer);
            ks.k++;
            if (m.hs) ks.hk++;
          }
          game.addDeath(client.account, killer || '', String(m.w || ''), !!m.hs, Number(m.d) || 0);
        }
      }
      const b = match.bounties.get(client.id);
      const killer = match.players.get(by);
      if (!b || !killer || by === client.id) return;
      match.bounties.delete(client.id);
      addCoins(killer, b.total, 'bounty claimed');
      broadcast(room, { t: 'bounty', id: client.id, total: 0, paid: by, amount: b.total });
      const kc = [...room.players.values()].find((p) => p.id === by);
      if (kc) pushAccount(kc);
      return;
    }
    if (m.t === 'stat') {
      // a batch of shots / hits / mission kills from the game (clamped on the server)
      if (!client.account || !room.started) return;
      const got = game.addStatBatch(client.account, m);
      const r = scoreOf(room, client.account);
      r.s += got.s;
      r.h += got.h;
      r.hd += got.hd;
      r.dmg += got.dmg;
      r.rk += got.rk + got.dk;
      r.ak += got.ak;
      return;
    }
    if (m.t === 'scores') return send(ws, { t: 'scores', scores: scoresOf(room) });
    if (m.t === 'mkill') {
      // weapon mastery: a kill with a gun (capped per match)
      if (!client.account || !room.started) return;
      const match = room.match;
      const key = `${client.id}`;
      const counts = match?.mkills ?? (room.mkills ||= new Map());
      const n = counts.get(key) || 0;
      if (n >= MAX_MASTERY_KILLS) return;
      counts.set(key, n + 1);
      const r = game.addMasteryKill(client.account, String(m.w || ''));
      if (r) send(ws, { t: 'mastery', w: String(m.w), ...r });
      if (r?.up) {
        const p = game.profile(client.account);
        if (p) client.looks = looksOf(p);
        broadcast(room, roomInfo(room));
      }
      return;
    }
    if (m.t === 'bonus') {
      // battle bonuses: headshots, clean kills, animals, treasure. Capped per player and paid with the pot.
      const match = room.match;
      const kind = BONUS[m.kind];
      if (room.mode !== 'battle' || !match?.active || !kind || !client.account) return;
      const b = match.bonus.get(client.account) || { coins: 0, n: {} };
      const cap = bonusCap(match.entry);
      if ((b.n[m.kind] || 0) >= kind.cap || b.coins >= cap) return;
      if (m.kind === 'treasure') {
        const id = String(m.id);
        if (match.treasures.has(id) || match.treasures.size >= TREASURES) return;
        match.treasures.add(id);
        // treasure is a chest to open in the store (only when you paid to play)
        if (match.entry > 0) send(ws, { t: 'chest', total: game.addChest(client.account) });
        else send(ws, { t: 'chest', total: 0, practice: true });
        return;
      }
      const add = Math.min(kind.coins + (m.kind === 'animal' && (m.big ? 1 : 0)), cap - b.coins);
      b.coins += add;
      b.n[m.kind] = (b.n[m.kind] || 0) + 1;
      match.bonus.set(client.account, b);
      send(ws, { t: 'bonus', kind: m.kind, add, total: b.coins });
      return;
    }
    if (m.t === 'winner') {
      const match = room.match;
      if (!isHost || room.mode !== 'battle' || !match?.active) return;
      const key = match.players.get(String(m.id));
      if (!key) return;
      settle(room, String(m.id));
      return;
    }
    if (m.t === 'reward') {
      // mission coins: once per arena per run, and not faster than a real extraction could happen
      if (!isHost || room.mode !== 'mission' || !room.started) return;
      const arena = Math.floor(Number(m.arena));
      const victory = !!m.victory;
      if (!(arena >= 0 && arena < MISSION_REWARD.length) || room.rewarded.has(arena) || now - room.lastReward < 40000) return;
      room.rewarded.add(arena);
      room.lastReward = now;
      const amount = MISSION_REWARD[arena] + (victory && arena === MISSION_REWARD.length - 1 ? VICTORY_BONUS : 0);
      for (const p of room.players.values()) addCoins(p.account, amount, 'mission');
      broadcast(room, { t: 'reward', amount, arena });
      for (const p of room.players.values()) pushAccount(p);
      return;
    }
    if (m.t === 'relay') {
      // to: 'all' | 'host' | player id
      const out = JSON.stringify({ t: 'relay', from: client.id, d: m.d });
      if (m.to === 'host') {
        const h = room.players.get(room.hostId);
        if (h && h.id !== client.id) send(h.ws, out);
      } else if (m.to && m.to !== 'all') {
        const p = room.players.get(String(m.to));
        if (p) send(p.ws, out);
      } else {
        for (const p of room.players.values()) if (p.id !== client.id) send(p.ws, out);
      }
    }
  });
  ws.on('close', () => leave(client));
  ws.on('error', () => leave(client));
});

// drop dead connections
setInterval(() => {
  for (const ws of wss.clients) {
    const c = [...rooms.values()].flatMap((r) => [...r.players.values()]).find((p) => p.ws === ws);
    if (c && !c.alive) {
      ws.terminate();
      continue;
    }
    if (c) c.alive = false;
    ws.ping();
  }
}, 15000);

server.listen(PORT, () => console.log(`Last Shift server on :${PORT} (static from ${DIST})`));
