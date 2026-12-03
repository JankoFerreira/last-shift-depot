export type Role = 'admin' | 'user'

export interface AuthUser {
  id: string
  email: string
  name: string
  role: Role
  createdAt: number
}

export interface ServerConfig {
  appName: string
  signup: 'open' | 'invite' | 'closed'
  hasUsers: boolean
  minPasswordLength: number
  canEmailResets: boolean
}

export interface AdminUser extends AuthUser {
  disabled: boolean
  lastLoginAt: number | null
}

export interface Invite {
  code: string
  email: string | null
  role: Role
  createdAt: number
  expiresAt: number
  usedAt: number | null
  usedByEmail?: string | null
}

export class AuthError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** Thin fetch wrapper around the @ferion/auth-server routes. */
export function createAuthClient(base = '/api/auth') {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response
    try {
      res = await fetch(base + path, {
        method,
        credentials: 'same-origin',
        headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      })
    } catch {
      throw new AuthError("Can't reach the server. Check your connection.", 0)
    }
    const data = (await res.json().catch(() => ({}))) as T & { error?: string }
    if (!res.ok) throw new AuthError(data.error || `Request failed (${res.status})`, res.status)
    return data
  }

  return {
    config: () => call<ServerConfig>('GET', '/config'),
    me: () => call<{ user: AuthUser | null }>('GET', '/me'),
    login: (email: string, password: string) => call<{ user: AuthUser }>('POST', '/login', { email, password }),
    signup: (p: { email: string; password: string; name?: string; inviteCode?: string }) =>
      call<{ user: AuthUser }>('POST', '/signup', p),
    logout: () => call<{ ok: true }>('POST', '/logout', {}),
    changePassword: (currentPassword: string, newPassword: string) =>
      call<{ ok: true }>('POST', '/change-password', { currentPassword, newPassword }),
    updateProfile: (name: string) => call<{ user: AuthUser }>('POST', '/update-profile', { name }),
    forgotPassword: (email: string) => call<{ ok: true }>('POST', '/forgot-password', { email }),
    resetPassword: (token: string, password: string) =>
      call<{ user: AuthUser }>('POST', '/reset-password', { token, password }),
    admin: {
      users: () => call<{ users: AdminUser[] }>('GET', '/admin/users'),
      updateUser: (id: string, patch: { role?: Role; disabled?: boolean }) =>
        call<{ ok: true }>('PATCH', `/admin/users/${encodeURIComponent(id)}`, patch),
      resetLink: (id: string) =>
        call<{ token: string; expiresAt: number }>('POST', `/admin/users/${encodeURIComponent(id)}/reset-link`, {}),
      invites: () => call<{ invites: Invite[] }>('GET', '/admin/invites'),
      createInvite: (p: { email?: string; role?: Role }) => call<{ invite: Invite }>('POST', '/admin/invites', p),
      revokeInvite: (code: string) => call<{ ok: true }>('DELETE', `/admin/invites/${encodeURIComponent(code)}`),
    },
  }
}

export type AuthClient = ReturnType<typeof createAuthClient>
