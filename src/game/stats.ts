// Player stats: what the game counts while you play, and what the server keeps.
// Pure code, shared by the game and the server (server/app.ts, server/index.mjs).

export interface WeaponStats {
  /** kills (players) */
  k: number;
  /** shots fired */
  s: number;
  /** shots that hit something */
  h: number;
  /** headshots */
  hd: number;
}

/** Career stats, kept on the server per player. */
export interface Career {
  /** battle kills (other players) */
  kills: number;
  /** battle deaths, any cause */
  deaths: number;
  /** battle kills that were headshots */
  hsKills: number;
  battles: number;
  missions: number;
  /** robots and drones killed in co-op missions */
  robots: number;
  drones: number;
  animals: number;
  shots: number;
  hits: number;
  heads: number;
  /** damage dealt to other players */
  dmg: number;
  /** best kill streak in one life */
  streak: number;
  /** longest battle kill, metres */
  longest: number;
  weapons: Record<string, WeaponStats>;
  /** who you've killed (user id → times) */
  victims: Record<string, number>;
  /** who's killed you (user id → times) */
  killers: Record<string, number>;
}

export const emptyCareer = (): Career => ({
  kills: 0,
  deaths: 0,
  hsKills: 0,
  battles: 0,
  missions: 0,
  robots: 0,
  drones: 0,
  animals: 0,
  shots: 0,
  hits: 0,
  heads: 0,
  dmg: 0,
  streak: 0,
  longest: 0,
  weapons: {},
  victims: {},
  killers: {},
});

/** One player's line on the match scoreboard. */
export interface ScoreRow {
  id: string;
  name: string;
  /** prestige title id */
  title?: string;
  k: number;
  d: number;
  /** headshot kills */
  hk: number;
  s: number;
  h: number;
  hd: number;
  dmg: number;
  rk: number;
  ak: number;
}

/** What the game sends the server every few seconds. */
export interface StatMsg {
  s: number;
  h: number;
  hd: number;
  dmg: number;
  rk: number;
  dk: number;
  ak: number;
  streak: number;
  w: Record<string, { s: number; h: number; hd: number }>;
}

/** Most the server accepts in one batch (sent every 10 s), so a bad client can't pad stats. */
export const STAT_CAPS = { s: 400, h: 400, hd: 400, dmg: 15000, rk: 60, dk: 60, ak: 30, streak: 30 };
/** Battle deaths counted per player per match (3 lives plus room for respawn gear). */
export const MAX_MATCH_DEATHS = 12;
/** Longest kill counted, metres. */
export const MAX_KILL_DIST = 700;

/** Counts your shots between batches. */
export class StatBatch {
  private m: StatMsg = StatBatch.blank();
  private static blank(): StatMsg {
    return { s: 0, h: 0, hd: 0, dmg: 0, rk: 0, dk: 0, ak: 0, streak: 0, w: {} };
  }
  private wep(id: string) {
    return (this.m.w[id] ||= { s: 0, h: 0, hd: 0 });
  }
  fired(weapon: string) {
    this.m.s++;
    this.wep(weapon).s++;
  }
  hit(weapon: string, head: boolean, dmg = 0) {
    this.m.h++;
    this.wep(weapon).h++;
    if (head) {
      this.m.hd++;
      this.wep(weapon).hd++;
    }
    this.m.dmg += dmg;
  }
  robot() {
    this.m.rk++;
  }
  drone() {
    this.m.dk++;
  }
  animal() {
    this.m.ak++;
  }
  streak(n: number) {
    this.m.streak = Math.max(this.m.streak, n);
  }
  /** The batch to send (null if nothing happened), and start a new one. */
  take(): StatMsg | null {
    const m = this.m;
    if (!m.s && !m.rk && !m.dk && !m.ak && !m.streak) return null;
    this.m = StatBatch.blank();
    m.dmg = Math.round(m.dmg);
    return m;
  }
}

export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
export const kd = (k: number, d: number) => (d > 0 ? Math.round((k / d) * 100) / 100 : k);
