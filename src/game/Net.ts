// Thin WebSocket client for co-op rooms. The server is a relay; game rules live in Game.ts.

export interface Looks {
  /** prestige title id */
  title?: string;
  gs?: string;
  gc?: Record<string, number>;
  tracer?: string;
  icon?: string;
  killfx?: string;
  death?: string;
  dance?: string;
  veh?: string[];
  vars?: string[];
}
export interface Peer {
  id: string;
  name: string;
  coins?: number;
  /** signed in (can pay battle entries) */
  account?: boolean;
  stake?: number;
  skin?: string;
  looks?: Looks | null;
}

export interface Account {
  name: string;
  coins: number;
  wins: number;
}

export type RoomMode = 'mission' | 'battle';
import type { Profile } from './store';

export type NetMsg = { t: string; [k: string]: unknown };

export class Net {
  ws: WebSocket | null = null;
  id = '';
  code = '';
  hostId = '';
  players: Peer[] = [];
  variant = 'day';
  bounties: Record<string, number> = {};
  connected = false;
  error = '';
  account: Account | null = null;
  mode: RoomMode = 'mission';
  field = 'ember';
  pot = 0;
  /** practice battle: no entry, no prizes */
  practice = false;
  /** what this room's battle costs to enter */
  entry = 0;
  /** prizes by place for the running match */
  prizes: number[] = [];
  /** build phase length (s), and who's paying whose entry (player id → payer id) */
  build = 30;
  bet = 0;
  sponsors: Record<string, string> = {};
  roomStarted = false;
  /** Full profile from the server (store items, equipped skins, favourite gun). */
  profile: Profile | null = null;
  onAccount: () => void = () => {};
  onMessage: (from: string, d: NetMsg) => void = () => {};
  onRoster: () => void = () => {};
  onClose: () => void = () => {};
  private queue: string[] = [];

  get isHost() {
    return this.id !== '' && this.id === this.hostId;
  }
  get inRoom() {
    return this.code !== '';
  }

  static url() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}/ws`;
  }

  connect(): Promise<void> {
    if (this.ws && this.ws.readyState <= 1) return Promise.resolve();
    return new Promise((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(Net.url());
      } catch (e) {
        reject(e);
        return;
      }
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error('Could not reach the game server')), 6000);
      ws.onopen = () => {
        clearTimeout(timer);
        this.connected = true;
        for (const q of this.queue) ws.send(q);
        this.queue = [];
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(timer);
        this.error = 'Could not reach the game server';
        reject(new Error(this.error));
      };
      ws.onclose = () => {
        if (this.ws !== ws) return; // an old socket we replaced on purpose (reconnect)
        this.connected = false;
        this.code = '';
        this.ws = null;
        this.account = null;
        this.onClose();
      };
      ws.onmessage = (ev) => {
        let m: NetMsg;
        try {
          m = JSON.parse(ev.data as string);
        } catch {
          return;
        }
        switch (m.t) {
          case 'joined':
            this.code = m.code as string;
            this.id = m.id as string;
            this.hostId = m.hostId as string;
            this.players = m.players as Peer[];
            this.error = '';
            this.settle?.(null);
            this.onRoster();
            this.onMessage('server', m);
            break;
          case 'peer':
          case 'left':
            if (m.hostId) this.hostId = m.hostId as string;
            this.players = m.players as Peer[];
            this.onRoster();
            this.onMessage('server', m);
            break;
          case 'error':
            this.error = m.error as string;
            this.settle?.(this.error);
            this.onRoster();
            break;
          case 'account':
            if (m.anon) {
              this.account = null;
              this.profile = null;
            } else {
              this.account = { name: m.name as string, coins: m.coins as number, wins: (m.wins as number) || 0 };
              this.profile = (m.profile as Profile) ?? null;
            }
            this.onAccount();
            break;
          case 'room':
            this.mode = m.mode as RoomMode;
            this.field = m.field as string;
            this.variant = (m.variant as string) || 'day';
            this.bounties = (m.bounties as Record<string, number>) || {};
            this.hostId = m.hostId as string;
            this.players = m.players as Peer[];
            this.pot = (m.pot as number) || 0;
            this.practice = !!m.practice;
            this.entry = (m.entry as number) || 0;
            this.prizes = (m.prizes as number[]) || [];
            this.build = (m.build as number) || 30;
            this.bet = (m.bet as number) || 0;
            this.sponsors = (m.sponsors as Record<string, string>) || {};
            this.roomStarted = !!m.started;
            this.onRoster();
            this.onMessage('server', m);
            break;
          case 'called':
          case 'bought': {
            const cb = this.buys.get(m.rid as number);
            if (cb) {
              this.buys.delete(m.rid as number);
              cb(m.ok ? '' : (m.error as string) || 'Could not buy that');
            }
            break;
          }
          case 'aborted':
          case 'bounty':
          case 'mastery':
          case 'bonus':
          case 'paid':
          case 'chest':
          case 'scores':
          case 'reward':
            this.onMessage('server', m);
            break;
          case 'relay':
            this.onMessage(m.from as string, m.d as NetMsg);
            break;
        }
      };
    });
  }

  /** A message for the server itself (not relayed). */
  serverMsg(m: object) {
    this.raw(m);
  }

  private raw(m: object) {
    const s = JSON.stringify(m);
    if (this.ws && this.ws.readyState === 1) this.ws.send(s);
    else this.queue.push(s);
  }

  private settle: ((err: string | null) => void) | null = null;

  /** Send a create/join and wait for the server's answer. */
  private request(m: object) {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.settle = null;
        reject(new Error('The game server did not answer'));
      }, 6000);
      this.settle = (err) => {
        clearTimeout(timer);
        this.settle = null;
        if (err) reject(new Error(err));
        else resolve();
      };
      this.raw(m);
    });
  }

  /** Ask the server to reload our profile (after a store purchase or sign-in change). */
  whoami() {
    this.raw({ t: 'whoami' });
  }

  /** Reconnect so the server reads the new session cookie (after signing in or out). */
  async reconnect() {
    const old = this.ws;
    if (old) {
      old.onmessage = null;
      old.onclose = null;
      old.close();
    }
    this.ws = null;
    this.connected = false;
    this.account = null;
    this.profile = null;
    await this.connect();
  }

  private async ensureLogin() {
    await this.connect();
  }

  async create(name: string) {
    await this.ensureLogin();
    await this.request({ t: 'create', name });
  }

  async join(code: string, name: string) {
    await this.ensureLogin();
    await this.request({ t: 'join', code, name });
  }

  private buys = new Map<number, (err: string) => void>();
  private rid = 1;
  /** Battle shop: ask the server to take the coins. Resolves '' on success or an error message. */
  buy(item: string) {
    const rid = this.rid++;
    return new Promise<string>((resolve) => {
      const timer = setTimeout(() => {
        this.buys.delete(rid);
        resolve('The server did not answer');
      }, 5000);
      this.buys.set(rid, (err) => {
        clearTimeout(timer);
        resolve(err);
      });
      this.raw({ t: 'buy', item, rid });
    });
  }
  /** A battle call-in or bounty, paid on the server. Resolves to '' or an error. */
  call(kind: string, extra: Record<string, unknown> = {}) {
    const rid = this.rid++;
    return new Promise<string>((resolve) => {
      const timer = setTimeout(() => {
        this.buys.delete(rid);
        resolve('The server did not answer');
      }, 5000);
      this.buys.set(rid, (err) => {
        clearTimeout(timer);
        resolve(err);
      });
      this.raw({ t: 'call', kind, rid, ...extra });
    });
  }
  looksOf(id: string): Looks {
    return this.players.find((p) => p.id === id)?.looks ?? {};
  }
  unbuy(item: string) {
    this.raw({ t: 'unbuy', item });
  }

  setMode(mode: RoomMode, field: string, variant?: string, practice?: boolean, build?: number, bet?: number) {
    this.raw({ t: 'setmode', mode, field, variant, practice, build, bet });
  }
  stake(amount: number) {
    this.raw({ t: 'stake', amount });
  }
  sponsor(target: string, on: boolean) {
    this.raw({ t: 'sponsor', target, on });
  }
  declareWinner(id: string) {
    this.raw({ t: 'winner', id });
  }
  reward(arena: number, victory = false) {
    this.raw({ t: 'reward', arena, victory });
  }

  leave() {
    this.raw({ t: 'leave' });
    this.code = '';
    this.players = [];
    this.onRoster();
  }

  setStarted(v: boolean) {
    this.raw({ t: 'started', v });
  }

  /** Send to everyone else in the room. */
  /** extra fields stamped on every relayed message (battle: which map we're on) */
  stamp: (() => Record<string, unknown>) | null = null;
  private st(d: NetMsg): NetMsg {
    return this.stamp ? ({ ...this.stamp(), ...d } as NetMsg) : d;
  }
  all(d: NetMsg) {
    if (this.inRoom) this.raw({ t: 'relay', to: 'all', d: this.st(d) });
  }
  /** Send to the host (no-op if we are the host). */
  host(d: NetMsg) {
    if (this.inRoom && !this.isHost) this.raw({ t: 'relay', to: 'host', d: this.st(d) });
  }
  to(id: string, d: NetMsg) {
    if (this.inRoom) this.raw({ t: 'relay', to: id, d: this.st(d) });
  }

  close() {
    this.ws?.close();
    this.ws = null;
  }
}
