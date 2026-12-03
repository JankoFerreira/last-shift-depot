// Last Shift server: serves the built game (dist/) and relays co-op messages over WebSocket (/ws).
// The game itself runs in the browsers: the room's host simulates enemies, everyone else syncs to it.
// This server manages rooms (create/join by code), relays messages, migrates the host,
// and keeps the coin accounts (callsign + PIN) and battle wagers.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = process.env.DIST_DIR || path.join(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 80);
const MAX_PLAYERS = 4;
const MAX_MSG = 64 * 1024;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const START_COINS = 100;
// coins for extracting from each mission arena, and for finishing the mission
const MISSION_REWARD = [15, 25, 35, 45];
const VICTORY_BONUS = 30;
// battle shop prices (same table as src/game/battle/shop.ts) and how long the build phase lasts
const SHOP_PRICES = { mine: 15, wire: 10, bear: 12, spikes: 12, wall: 8, shelter: 25, tower: 35, stash: 30 };
const MAX_PLACED = 10;
const BUILD_WINDOW = 45000; // 30 s build phase plus loading time

// ---------------------------------------------------------------- accounts
fs.mkdirSync(DATA_DIR, { recursive: true });
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
/** @type {Record<string, {name:string, salt:string, hash:string, coins:number, wins:number, created:number}>} */
let accounts = {};
try {
  accounts = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'));
} catch {
  accounts = {};
}
let saveTimer = null;
function saveAccounts() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const tmp = ACCOUNTS_FILE + '.tmp';
    fs.writeFile(tmp, JSON.stringify(accounts), (err) => {
      if (err) return console.error('save failed', err);
      fs.rename(tmp, ACCOUNTS_FILE, (e) => e && console.error('rename failed', e));
    });
  }, 300);
}
const hashPin = (pin, salt) => crypto.scryptSync(pin, salt, 32).toString('hex');
const keyOf = (name) => name.trim().toLowerCase();
function accountMsg(key) {
  const a = accounts[key];
  return { t: 'account', name: a.name, coins: a.coins, wins: a.wins };
}
function addCoins(key, n) {
  const a = accounts[key];
  if (!a) return;
  a.coins = Math.max(0, Math.round(a.coins + n));
  saveAccounts();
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
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, accounts: Object.keys(accounts).length }));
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
  return [...room.players.values()].map((p) => ({ id: p.id, name: p.name, coins: accounts[p.account]?.coins ?? 0, stake: p.stake || 0 }));
}

function roomInfo(room) {
  return { t: 'room', mode: room.mode, field: room.field, hostId: room.hostId, players: roster(room), pot: room.match?.active ? room.match.pot : 0, started: room.started };
}

function pushAccount(client) {
  if (client.account && accounts[client.account]) send(client.ws, accountMsg(client.account));
}

/** Give every stake back (match cancelled). */
function refund(room) {
  const m = room.match;
  if (!m || !m.active) return;
  for (const [key, amt] of m.stakes) addCoins(key, amt);
  m.active = false;
  for (const p of room.players.values()) pushAccount(p);
}

function broadcast(room, msg, exceptId) {
  const s = JSON.stringify(msg);
  for (const p of room.players.values()) if (p.id !== exceptId) send(p.ws, s);
}

function leave(client) {
  const room = client.room && rooms.get(client.room);
  if (!room) return;
  room.players.delete(client.id);
  client.room = null;
  client.stake = 0;
  const wasHost = room.hostId === client.id;
  if (room.players.size === 0) {
    refund(room); // nobody left to win it
    rooms.delete(room.code);
    return;
  }
  if (wasHost) room.hostId = room.players.keys().next().value; // host migration
  // the host runs a battle; if they drop out the match can't continue fairly: give the stakes back
  if (wasHost && room.mode === 'battle' && room.match?.active) {
    refund(room);
    room.started = false;
    broadcast(room, { t: 'aborted', reason: 'The host left, so the match was cancelled and stakes were refunded.' });
  }
  broadcast(room, { t: 'left', id: client.id, hostId: room.hostId, players: roster(room) });
  broadcast(room, roomInfo(room));
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG });

wss.on('connection', (ws) => {
  const client = { id: String(nextId++), ws, name: 'Player', room: null, alive: true, msgs: 0, window: Date.now(), account: null, stake: 0, fails: 0, lockUntil: 0 };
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

    if (m.t === 'login') {
      if (now < client.lockUntil) return send(ws, { t: 'error', error: 'Too many wrong PINs. Wait a minute and try again.' });
      const pin = String(m.pin || '');
      if (!/^\d{4}$/.test(pin)) return send(ws, { t: 'error', error: 'PIN must be 4 digits' });
      if (name.trim().length < 2) return send(ws, { t: 'error', error: 'Callsign needs at least 2 characters' });
      const key = keyOf(name);
      let a = accounts[key];
      if (!a) {
        const salt = crypto.randomBytes(12).toString('hex');
        a = accounts[key] = { name: name.trim(), salt, hash: hashPin(pin, salt), coins: START_COINS, wins: 0, created: now };
        saveAccounts();
      } else if (!crypto.timingSafeEqual(Buffer.from(hashPin(pin, a.salt), 'hex'), Buffer.from(a.hash, 'hex'))) {
        if (++client.fails >= 5) {
          client.fails = 0;
          client.lockUntil = now + 60000;
        }
        return send(ws, { t: 'error', error: 'Wrong PIN for that callsign' });
      }
      client.fails = 0;
      client.account = key;
      client.name = a.name;
      send(ws, { ...accountMsg(key), t: 'account', login: true });
      return;
    }
    if ((m.t === 'create' || m.t === 'join') && !client.account) return send(ws, { t: 'error', error: 'Sign in with your callsign and PIN first' });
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
      if ([...room.players.values()].some((p) => p.account === client.account)) return send(ws, { t: 'error', error: 'That callsign is already in this room' });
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
      broadcast(room, roomInfo(room));
      return;
    }
    if (m.t === 'stake') {
      if (room.started) return;
      const coins = accounts[client.account]?.coins ?? 0;
      client.stake = Math.max(0, Math.min(coins, Math.floor(Number(m.amount) || 0)));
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
        if (room.mode === 'battle') {
          // escrow the stakes
          const stakes = new Map();
          let pot = 0;
          for (const p of room.players.values()) {
            const a = accounts[p.account];
            const amt = Math.max(0, Math.min(p.stake || 0, a?.coins ?? 0));
            if (amt > 0) {
              addCoins(p.account, -amt);
              stakes.set(p.account, (stakes.get(p.account) || 0) + amt);
              pot += amt;
            }
            p.stake = 0;
          }
          room.match = { stakes, pot, active: true, buildUntil: now + BUILD_WINDOW, bought: new Map(), players: new Map([...room.players.values()].map((p) => [p.id, p.account])) };
          for (const p of room.players.values()) pushAccount(p);
        }
      } else if (!v && room.started && room.match?.active) {
        refund(room); // ended without a winner
      }
      room.started = v;
      broadcast(room, roomInfo(room));
      return;
    }
    if (m.t === 'buy') {
      // battle shop: only during the build phase, only what you can afford
      const match = room.match;
      const reply = (ok, error) => send(ws, { t: 'bought', rid: m.rid, ok, error, item: m.item });
      const price = SHOP_PRICES[m.item];
      if (room.mode !== 'battle' || !match?.active || !price) return reply(false, 'The shop is closed');
      if (now > match.buildUntil) return reply(false, 'Build time is over');
      const n = match.bought.get(client.id) || 0;
      if (n >= MAX_PLACED) return reply(false, `You can place ${MAX_PLACED} things`);
      if ((accounts[client.account]?.coins ?? 0) < price) return reply(false, 'Not enough coins');
      addCoins(client.account, -price);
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
      addCoins(client.account, price);
      pushAccount(client);
      return;
    }
    if (m.t === 'winner') {
      const match = room.match;
      if (!isHost || room.mode !== 'battle' || !match?.active) return;
      const key = match.players.get(String(m.id));
      if (!key || !accounts[key]) return;
      addCoins(key, match.pot);
      accounts[key].wins = (accounts[key].wins || 0) + 1;
      match.active = false;
      broadcast(room, { t: 'paid', id: String(m.id), name: accounts[key].name, pot: match.pot });
      for (const p of room.players.values()) pushAccount(p);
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
      for (const p of room.players.values()) addCoins(p.account, amount);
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
