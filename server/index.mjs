// Last Shift server: serves the built game (dist/) and relays co-op messages over WebSocket (/ws).
// The game itself runs in the browsers: the room's host simulates enemies, everyone else syncs to it.
// This server only manages rooms (create/join by code), relays messages and migrates the host.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = process.env.DIST_DIR || path.join(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 80);
const MAX_PLAYERS = 4;
const MAX_MSG = 64 * 1024;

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
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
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
  return [...room.players.values()].map((p) => ({ id: p.id, name: p.name }));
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
  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === client.id) room.hostId = room.players.keys().next().value; // host migration
  broadcast(room, { t: 'left', id: client.id, hostId: room.hostId, players: roster(room) });
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG });

wss.on('connection', (ws) => {
  const client = { id: String(nextId++), ws, name: 'Player', room: null, alive: true, msgs: 0, window: Date.now() };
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

    if (m.t === 'create') {
      leave(client);
      const code = makeCode();
      client.name = name;
      const room = { code, hostId: client.id, players: new Map([[client.id, client]]), started: false, created: now };
      rooms.set(code, room);
      client.room = code;
      send(ws, { t: 'joined', code, id: client.id, hostId: client.id, players: roster(room) });
      return;
    }
    if (m.t === 'join') {
      const code = String(m.code || '').toUpperCase().slice(0, 6);
      const room = rooms.get(code);
      if (!room) return send(ws, { t: 'error', error: 'Room not found' });
      if (room.players.size >= MAX_PLAYERS) return send(ws, { t: 'error', error: 'Room is full' });
      leave(client);
      client.name = name;
      room.players.set(client.id, client);
      client.room = code;
      send(ws, { t: 'joined', code, id: client.id, hostId: room.hostId, players: roster(room), started: room.started });
      broadcast(room, { t: 'peer', id: client.id, name: client.name, players: roster(room) }, client.id);
      return;
    }
    if (m.t === 'leave') return leave(client);

    const room = client.room && rooms.get(client.room);
    if (!room) return;
    if (m.t === 'started') {
      if (client.id === room.hostId) room.started = !!m.v;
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
