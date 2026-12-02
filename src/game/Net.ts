// Thin WebSocket client for co-op rooms. The server is a relay; game rules live in Game.ts.

export interface Peer {
  id: string;
  name: string;
}

export type NetMsg = { t: string; [k: string]: unknown };

export class Net {
  ws: WebSocket | null = null;
  id = '';
  code = '';
  hostId = '';
  players: Peer[] = [];
  connected = false;
  error = '';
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
        this.connected = false;
        this.code = '';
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
          case 'relay':
            this.onMessage(m.from as string, m.d as NetMsg);
            break;
        }
      };
    });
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

  async create(name: string) {
    await this.connect();
    await this.request({ t: 'create', name });
  }

  async join(code: string, name: string) {
    await this.connect();
    await this.request({ t: 'join', code, name });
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
  all(d: NetMsg) {
    if (this.inRoom) this.raw({ t: 'relay', to: 'all', d });
  }
  /** Send to the host (no-op if we are the host). */
  host(d: NetMsg) {
    if (this.inRoom && !this.isHost) this.raw({ t: 'relay', to: 'host', d });
  }
  to(id: string, d: NetMsg) {
    if (this.inRoom) this.raw({ t: 'relay', to: id, d });
  }

  close() {
    this.ws?.close();
    this.ws = null;
  }
}
