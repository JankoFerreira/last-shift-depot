// A tiny Cloudflare D1-compatible wrapper over Node's built-in SQLite, so the Ferion Login Kit
// (written for Workers + D1) runs unchanged on this Node server.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

type Row = Record<string, unknown>;

export class D1Statement {
  constructor(
    private db: DatabaseSync,
    readonly sql: string,
    readonly args: SQLInputValue[] = [],
  ) {}

  bind(...args: unknown[]) {
    return new D1Statement(
      this.db,
      this.sql,
      args.map((a) => (a === undefined ? null : typeof a === 'boolean' ? (a ? 1 : 0) : (a as SQLInputValue))),
    );
  }

  async first<T = Row>(col?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.args) as Row | undefined;
    if (!row) return null;
    return (col ? (row[col] as T) : (row as T)) ?? null;
  }

  async all<T = Row>(): Promise<{ results: T[]; success: true }> {
    return { results: this.db.prepare(this.sql).all(...this.args) as T[], success: true };
  }

  async run() {
    const r = this.db.prepare(this.sql).run(...this.args);
    return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }

  /** Synchronous helpers for the game server. */
  getSync<T = Row>() {
    return this.db.prepare(this.sql).get(...this.args) as T | undefined;
  }
  allSync<T = Row>() {
    return this.db.prepare(this.sql).all(...this.args) as T[];
  }
  runSync() {
    return this.db.prepare(this.sql).run(...this.args);
  }
}

export class D1Shim {
  readonly db: DatabaseSync;
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  }
  prepare(sql: string) {
    return new D1Statement(this.db, sql);
  }
  async batch(statements: D1Statement[]) {
    const out: unknown[] = [];
    this.db.exec('BEGIN');
    try {
      for (const s of statements) out.push(await s.run());
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return out;
  }
  async exec(sql: string) {
    this.db.exec(sql);
    return { count: 0 };
  }
}
