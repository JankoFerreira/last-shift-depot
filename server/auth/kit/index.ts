import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { hashPassword, inviteCode, newId, randomToken, sha256, verifyPassword } from './crypto'

/* ====================================================================== */
/*  Types                                                                 */
/* ====================================================================== */

export type Role = 'admin' | 'user'
export type SignupMode = 'open' | 'invite' | 'closed'

export interface AuthUser {
  id: string
  email: string
  name: string
  role: Role
  createdAt: number
}

/** Bindings and variables the auth module needs from the host app. */
export type AuthEnv = {
  Bindings: { DB: D1Database }
  Variables: { user: AuthUser }
}

export interface AuthConfig<E extends AuthEnv = AuthEnv> {
  /** Shown on the login screen and in emails */
  appName: string
  /**
   * Who can create an account once the first (admin) account exists.
   * - 'open'   anyone
   * - 'invite' only with an invite code from an admin (default)
   * - 'closed' nobody (not even with an invite) — freeze the user list
   */
  signup?: SignupMode
  /** Session length in days (sliding). Default 30. */
  sessionDays?: number
  /** Cookie name. Default "ferion_session". Use a different one per app on a shared domain. */
  cookieName?: string
  /** Minimum password length. Default 8. */
  minPasswordLength?: number
  /** Extra origins allowed to POST (same-origin is always allowed). */
  allowedOrigins?: string[]
  /** Days an invite stays valid. Default 14. */
  inviteDays?: number
  /**
   * Optional email sender. When provided, "Forgot password?" emails a reset link.
   * Without it, admins generate reset links from the admin panel.
   */
  sendEmail?: (
    c: Context<E>,
    msg: { to: string; subject: string; text: string },
  ) => Promise<void>
  /**
   * PBKDF2 rounds for new password hashes (default 100000). Cloudflare's free plan allows
   * ~10 ms CPU per request, so use ~20000 there. Each hash stores its own count, so changing
   * this never breaks existing passwords.
   */
  passwordIterations?: number | ((c: Context<E>) => number)
  /** Called after a new account is created (e.g. to seed app data). */
  onSignup?: (c: Context<E>, user: AuthUser) => Promise<void> | void
}

type UserRow = {
  id: string
  email: string
  name: string
  password_hash: string
  role: Role
  disabled: number
  created_at: number
  last_login_at: number | null
}

const DAY = 86_400_000
const LOGIN_WINDOW = 15 * 60_000
const LOGIN_MAX_FAILS = 8

const toUser = (r: UserRow): AuthUser => ({
  id: r.id,
  email: r.email,
  name: r.name,
  role: r.role,
  createdAt: r.created_at,
})

class HttpError extends Error {
  status: 400 | 401 | 403 | 404 | 409 | 429
  constructor(status: 400 | 401 | 403 | 404 | 409 | 429, message: string) {
    super(message)
    this.status = status
  }
}

const isEmail = (s: unknown): s is string => typeof s === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 254
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/* ====================================================================== */
/*  Factory                                                               */
/* ====================================================================== */

export function createAuth<E extends AuthEnv = AuthEnv>(config: AuthConfig<E>) {
  const signupMode: SignupMode = config.signup ?? 'invite'
  const sessionMs = (config.sessionDays ?? 30) * DAY
  const cookieName = config.cookieName ?? 'ferion_session'
  const minLen = config.minPasswordLength ?? 8
  const inviteMs = (config.inviteDays ?? 14) * DAY

  /* ---------- helpers ---------- */

  const hash = (c: Context<AuthEnv>, pw: string) => {
    const it = config.passwordIterations
    const n = typeof it === 'function' ? it(c as unknown as Context<E>) : it
    return hashPassword(pw, n || undefined)
  }

  const db = (c: Context<AuthEnv>) => c.env.DB

  function checkPassword(pw: unknown): string {
    if (typeof pw !== 'string' || pw.length < minLen) {
      throw new HttpError(400, `Password must be at least ${minLen} characters.`)
    }
    if (pw.length > 256) throw new HttpError(400, 'Password is too long.')
    return pw
  }

  async function startSession(c: Context<AuthEnv>, userId: string) {
    const token = randomToken()
    const now = Date.now()
    await db(c)
      .prepare('INSERT INTO auth_sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
      .bind(await sha256(token), userId, now, now + sessionMs, str(c.req.header('user-agent'), 300))
      .run()
    await db(c).prepare('UPDATE auth_users SET last_login_at = ? WHERE id = ?').bind(now, userId).run()
    writeCookie(c, token)
  }

  function writeCookie(c: Context<AuthEnv>, token: string) {
    setCookie(c, cookieName, token, {
      httpOnly: true,
      secure: new URL(c.req.url).protocol === 'https:',
      sameSite: 'Lax',
      path: '/',
      maxAge: Math.floor(sessionMs / 1000),
    })
  }

  /** Reads the session cookie, returns the user (or null). Extends the session when half used. */
  async function loadUser(c: Context<AuthEnv>): Promise<AuthUser | null> {
    const token = getCookie(c, cookieName)
    if (!token) return null
    const id = await sha256(token)
    const row = await db(c)
      .prepare(
        `SELECT u.*, s.expires_at AS s_expires FROM auth_sessions s
         JOIN auth_users u ON u.id = s.user_id
         WHERE s.id = ?`,
      )
      .bind(id)
      .first<UserRow & { s_expires: number }>()
    const now = Date.now()
    if (!row || row.s_expires < now || row.disabled) {
      if (row) await db(c).prepare('DELETE FROM auth_sessions WHERE id = ?').bind(id).run()
      deleteCookie(c, cookieName, { path: '/' })
      return null
    }
    if (row.s_expires - now < sessionMs / 2) {
      await db(c).prepare('UPDATE auth_sessions SET expires_at = ? WHERE id = ?').bind(now + sessionMs, id).run()
      writeCookie(c, token)
    }
    return toUser(row)
  }

  /* ---------- middleware for host apps ---------- */

  /** Rejects with 401 unless signed in; sets c.get('user'). */
  const requireUser: MiddlewareHandler<AuthEnv> = async (c, next) => {
    const user = await loadUser(c)
    if (!user) return c.json({ error: 'Not signed in' }, 401)
    c.set('user', user)
    await next()
  }

  /** Rejects with 403 unless the signed-in user is an admin. */
  const requireAdmin: MiddlewareHandler<AuthEnv> = async (c, next) => {
    const user = await loadUser(c)
    if (!user) return c.json({ error: 'Not signed in' }, 401)
    if (user.role !== 'admin') return c.json({ error: 'Admins only' }, 403)
    c.set('user', user)
    await next()
  }

  /** Blocks cross-site POST/PUT/PATCH/DELETE (CSRF) by checking the Origin header. */
  const sameOrigin: MiddlewareHandler<AuthEnv> = async (c, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
      const origin = c.req.header('origin')
      if (origin) {
        const self = new URL(c.req.url).origin
        if (origin !== self && !(config.allowedOrigins ?? []).includes(origin)) {
          return c.json({ error: 'Cross-site request blocked' }, 403)
        }
      }
    }
    await next()
  }

  /* ---------- routes (mount at e.g. /api/auth) ---------- */

  const r = new Hono<AuthEnv>()

  r.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status)
    console.error('[auth]', err)
    return c.json({ error: 'Something went wrong' }, 500)
  })

  r.use('*', sameOrigin)

  const body = async (c: Context<AuthEnv>) => {
    try {
      return (await c.req.json()) as Record<string, unknown>
    } catch {
      throw new HttpError(400, 'Invalid request body')
    }
  }

  // Public app config for the login screen
  r.get('/config', async (c) => {
    const row = await db(c).prepare('SELECT COUNT(*) AS n FROM auth_users').first<{ n: number }>()
    return c.json({
      appName: config.appName,
      signup: signupMode,
      hasUsers: (row?.n ?? 0) > 0,
      minPasswordLength: minLen,
      canEmailResets: Boolean(config.sendEmail),
    })
  })

  r.get('/me', async (c) => {
    const user = await loadUser(c)
    return c.json({ user })
  })

  r.post('/signup', async (c) => {
    const b = await body(c)
    if (!isEmail(b.email)) throw new HttpError(400, 'Enter a valid email address.')
    const email = b.email.toLowerCase().trim()
    const password = checkPassword(b.password)
    const name = str(b.name, 80)
    const code = str(b.inviteCode, 40).toUpperCase()

    const count = (await db(c).prepare('SELECT COUNT(*) AS n FROM auth_users').first<{ n: number }>())?.n ?? 0
    let role: Role = 'user'
    let invite: { code: string; email: string | null; role: Role } | null = null

    if (count === 0) {
      role = 'admin' // bootstrap: the very first account is the admin
    } else if (code && signupMode !== 'closed') {
      invite = await db(c)
        .prepare('SELECT code, email, role FROM auth_invites WHERE code = ? AND used_at IS NULL AND expires_at > ?')
        .bind(code, Date.now())
        .first()
      if (!invite) throw new HttpError(400, 'That invite code is invalid, used or expired.')
      if (invite.email && invite.email.toLowerCase() !== email) {
        throw new HttpError(400, 'This invite is for a different email address.')
      }
      role = invite.role
    } else if (signupMode !== 'open') {
      throw new HttpError(403, signupMode === 'invite' ? 'You need an invite code to sign up.' : 'Sign-up is closed.')
    }

    const exists = await db(c).prepare('SELECT id FROM auth_users WHERE email = ?').bind(email).first()
    if (exists) throw new HttpError(409, 'An account with this email already exists. Sign in instead.')

    const user: AuthUser = { id: newId(), email, name, role, createdAt: Date.now() }
    const stmts = [
      db(c)
        .prepare('INSERT INTO auth_users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(user.id, email, name, await hash(c, password), role, user.createdAt),
    ]
    if (invite) {
      stmts.push(
        db(c)
          .prepare('UPDATE auth_invites SET used_by = ?, used_at = ? WHERE code = ?')
          .bind(user.id, Date.now(), invite.code),
      )
    }
    await db(c).batch(stmts)
    await startSession(c, user.id)
    await config.onSignup?.(c as unknown as Context<E>, user)
    return c.json({ user })
  })

  r.post('/login', async (c) => {
    const b = await body(c)
    const email = str(b.email, 254).toLowerCase()
    const password = typeof b.password === 'string' ? b.password : ''
    const now = Date.now()

    const fails =
      (
        await db(c)
          .prepare('SELECT COUNT(*) AS n FROM auth_login_attempts WHERE key = ? AND at > ?')
          .bind(email, now - LOGIN_WINDOW)
          .first<{ n: number }>()
      )?.n ?? 0
    if (fails >= LOGIN_MAX_FAILS) {
      throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.')
    }

    const row = await db(c).prepare('SELECT * FROM auth_users WHERE email = ?').bind(email).first<UserRow>()
    const ok = row ? await verifyPassword(password, row.password_hash) : false
    if (!row || !ok) {
      await db(c).batch([
        db(c).prepare('INSERT INTO auth_login_attempts (key, at) VALUES (?, ?)').bind(email, now),
        db(c).prepare('DELETE FROM auth_login_attempts WHERE at < ?').bind(now - DAY),
      ])
      throw new HttpError(401, 'Wrong email or password.')
    }
    if (row.disabled) throw new HttpError(403, 'This account has been disabled.')

    await db(c).prepare('DELETE FROM auth_login_attempts WHERE key = ?').bind(email).run()
    await startSession(c, row.id)
    return c.json({ user: toUser(row) })
  })

  r.post('/logout', async (c) => {
    const token = getCookie(c, cookieName)
    if (token) await db(c).prepare('DELETE FROM auth_sessions WHERE id = ?').bind(await sha256(token)).run()
    deleteCookie(c, cookieName, { path: '/' })
    return c.json({ ok: true })
  })

  r.post('/change-password', requireUser, async (c) => {
    const b = await body(c)
    const me = c.get('user')
    const row = await db(c).prepare('SELECT * FROM auth_users WHERE id = ?').bind(me.id).first<UserRow>()
    if (!row || !(await verifyPassword(String(b.currentPassword ?? ''), row.password_hash))) {
      throw new HttpError(400, 'Current password is wrong.')
    }
    const next = checkPassword(b.newPassword)
    const token = getCookie(c, cookieName)!
    await db(c).batch([
      db(c).prepare('UPDATE auth_users SET password_hash = ? WHERE id = ?').bind(await hash(c, next), me.id),
      // sign out every other device
      db(c).prepare('DELETE FROM auth_sessions WHERE user_id = ? AND id != ?').bind(me.id, await sha256(token)),
    ])
    return c.json({ ok: true })
  })

  r.post('/update-profile', requireUser, async (c) => {
    const b = await body(c)
    const name = str(b.name, 80)
    await db(c).prepare('UPDATE auth_users SET name = ? WHERE id = ?').bind(name, c.get('user').id).run()
    return c.json({ user: { ...c.get('user'), name } })
  })

  async function createReset(c: Context<AuthEnv>, userId: string): Promise<string> {
    const token = randomToken()
    const now = Date.now()
    await db(c)
      .prepare('INSERT INTO auth_password_resets (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .bind(await sha256(token), userId, now, now + DAY)
      .run()
    return token
  }

  r.post('/forgot-password', async (c) => {
    const b = await body(c)
    if (!config.sendEmail) throw new HttpError(400, 'Ask an admin for a reset link.')
    const email = str(b.email, 254).toLowerCase()
    const row = await db(c).prepare('SELECT * FROM auth_users WHERE email = ? AND disabled = 0').bind(email).first<UserRow>()
    if (row) {
      const token = await createReset(c, row.id)
      const link = `${new URL(c.req.url).origin}/?reset=${token}`
      await config.sendEmail(c as unknown as Context<E>, {
        to: row.email,
        subject: `Reset your ${config.appName} password`,
        text: `Use this link within 24 hours to set a new password:\n\n${link}\n\nIf you didn't ask for this, ignore this email.`,
      })
    }
    // Same answer either way so nobody can probe which emails exist
    return c.json({ ok: true })
  })

  r.post('/reset-password', async (c) => {
    const b = await body(c)
    const token = str(b.token, 200)
    const password = checkPassword(b.password)
    const id = await sha256(token)
    const reset = await db(c)
      .prepare('SELECT * FROM auth_password_resets WHERE id = ? AND used_at IS NULL AND expires_at > ?')
      .bind(id, Date.now())
      .first<{ user_id: string }>()
    if (!reset) throw new HttpError(400, 'This reset link is invalid or has expired. Ask for a new one.')
    await db(c).batch([
      db(c).prepare('UPDATE auth_users SET password_hash = ? WHERE id = ?').bind(await hash(c, password), reset.user_id),
      db(c).prepare('UPDATE auth_password_resets SET used_at = ? WHERE id = ?').bind(Date.now(), id),
      db(c).prepare('DELETE FROM auth_sessions WHERE user_id = ?').bind(reset.user_id),
    ])
    await startSession(c, reset.user_id)
    const row = await db(c).prepare('SELECT * FROM auth_users WHERE id = ?').bind(reset.user_id).first<UserRow>()
    return c.json({ user: row ? toUser(row) : null })
  })

  /* ---------- admin ---------- */

  r.get('/admin/users', requireAdmin, async (c) => {
    const { results } = await db(c)
      .prepare('SELECT id, email, name, role, disabled, created_at, last_login_at FROM auth_users ORDER BY created_at')
      .all<Omit<UserRow, 'password_hash'>>()
    return c.json({
      users: results.map((u) => ({ ...toUser(u as UserRow), disabled: !!u.disabled, lastLoginAt: u.last_login_at })),
    })
  })

  r.patch('/admin/users/:id', requireAdmin, async (c) => {
    const b = await body(c)
    const id = c.req.param('id')
    const me = c.get('user')
    const target = await db(c).prepare('SELECT * FROM auth_users WHERE id = ?').bind(id).first<UserRow>()
    if (!target) throw new HttpError(404, 'User not found')

    const role = b.role === 'admin' || b.role === 'user' ? (b.role as Role) : target.role
    const disabled = typeof b.disabled === 'boolean' ? b.disabled : !!target.disabled
    if (id === me.id && (role !== 'admin' || disabled)) {
      throw new HttpError(400, "You can't remove your own admin access or disable yourself.")
    }
    if (target.role === 'admin' && (role !== 'admin' || disabled)) {
      const admins = await db(c)
        .prepare("SELECT COUNT(*) AS n FROM auth_users WHERE role = 'admin' AND disabled = 0")
        .first<{ n: number }>()
      if ((admins?.n ?? 0) <= 1) throw new HttpError(400, 'There must be at least one active admin.')
    }
    const stmts = [db(c).prepare('UPDATE auth_users SET role = ?, disabled = ? WHERE id = ?').bind(role, disabled ? 1 : 0, id)]
    if (disabled) stmts.push(db(c).prepare('DELETE FROM auth_sessions WHERE user_id = ?').bind(id))
    await db(c).batch(stmts)
    return c.json({ ok: true })
  })

  r.post('/admin/users/:id/reset-link', requireAdmin, async (c) => {
    const id = c.req.param('id')
    const target = await db(c).prepare('SELECT id FROM auth_users WHERE id = ?').bind(id).first()
    if (!target) throw new HttpError(404, 'User not found')
    const token = await createReset(c, id)
    return c.json({ token, expiresAt: Date.now() + DAY })
  })

  r.get('/admin/invites', requireAdmin, async (c) => {
    const { results } = await db(c)
      .prepare(
        `SELECT i.code, i.email, i.role, i.created_at, i.expires_at, i.used_at, u.email AS used_by_email
         FROM auth_invites i LEFT JOIN auth_users u ON u.id = i.used_by
         ORDER BY i.created_at DESC LIMIT 100`,
      )
      .all<{
        code: string
        email: string | null
        role: Role
        created_at: number
        expires_at: number
        used_at: number | null
        used_by_email: string | null
      }>()
    return c.json({
      invites: results.map((i) => ({
        code: i.code,
        email: i.email,
        role: i.role,
        createdAt: i.created_at,
        expiresAt: i.expires_at,
        usedAt: i.used_at,
        usedByEmail: i.used_by_email,
      })),
    })
  })

  r.post('/admin/invites', requireAdmin, async (c) => {
    const b = await body(c)
    const email = b.email ? (isEmail(b.email) ? b.email.toLowerCase().trim() : null) : null
    if (b.email && !email) throw new HttpError(400, 'Enter a valid email or leave it blank.')
    const role: Role = b.role === 'admin' ? 'admin' : 'user'
    const code = inviteCode()
    const now = Date.now()
    await db(c)
      .prepare('INSERT INTO auth_invites (code, email, role, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(code, email, role, c.get('user').id, now, now + inviteMs)
      .run()
    return c.json({ invite: { code, email, role, createdAt: now, expiresAt: now + inviteMs, usedAt: null } })
  })

  r.delete('/admin/invites/:code', requireAdmin, async (c) => {
    await db(c).prepare('DELETE FROM auth_invites WHERE code = ? AND used_at IS NULL').bind(c.req.param('code')).run()
    return c.json({ ok: true })
  })

  return {
    /** Mount with app.route('/api/auth', auth.routes) */
    routes: r as unknown as Hono<E>,
    requireUser: requireUser as unknown as MiddlewareHandler<E>,
    requireAdmin: requireAdmin as unknown as MiddlewareHandler<E>,
    /** CSRF guard to reuse on your own mutating routes */
    sameOrigin: sameOrigin as unknown as MiddlewareHandler<E>,
    /** Load the signed-in user without rejecting (null when signed out) */
    getUser: loadUser as unknown as (c: Context<E>) => Promise<AuthUser | null>,
  }
}
