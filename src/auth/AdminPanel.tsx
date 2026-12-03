import { useCallback, useEffect, useState } from 'react'
import { useAuth } from './AuthProvider'
import { AuthError, type AdminUser, type Invite, type Role } from './client'

const fmt = (t: number | null) =>
  t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'

const linkFor = (key: 'invite' | 'reset', value: string) => `${window.location.origin}/?${key}=${encodeURIComponent(value)}`

/** Manage users and invites. Admin-only (the API enforces it too). */
export function AdminPanel() {
  const { client, user: me } = useAuth()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [error, setError] = useState<string | null>(null)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<Role>('user')
  const [fresh, setFresh] = useState<{ label: string; link: string } | null>(null)
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    try {
      const [u, i] = await Promise.all([client.admin.users(), client.admin.invites()])
      setUsers(u.users)
      setInvites(i.invites)
    } catch (err) {
      setError(err instanceof AuthError ? err.message : 'Could not load users')
    }
  }, [client])

  useEffect(() => {
    load()
  }, [load])

  const run = async (fn: () => Promise<unknown>) => {
    setError(null)
    try {
      await fn()
      await load()
    } catch (err) {
      setError(err instanceof AuthError ? err.message : 'Something went wrong')
    }
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* user can select the text manually */
    }
  }

  const now = Date.now()
  const openInvites = invites.filter((i) => !i.usedAt && i.expiresAt > now)

  return (
    <div className="fa-admin">
      {error && <p className="fa-error">{error}</p>}

      <section>
        <h3>Invite someone</h3>
        <form
          className="fa-inline"
          onSubmit={(e) => {
            e.preventDefault()
            run(async () => {
              const { invite } = await client.admin.createInvite({ email: inviteEmail || undefined, role: inviteRole })
              setFresh({ label: `Invite link${invite.email ? ` for ${invite.email}` : ''}`, link: linkFor('invite', invite.code) })
              setInviteEmail('')
            })
          }}
        >
          <input
            type="email"
            placeholder="Email (optional — locks the invite to it)"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
          />
          <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Role)}>
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>
          <button className="fa-btn fa-primary">Create invite</button>
        </form>

        {fresh && (
          <div className="fa-linkbox">
            <span>{fresh.label} — send it on WhatsApp or email:</span>
            <code>{fresh.link}</code>
            <button className="fa-btn" onClick={() => copy(fresh.link)}>
              {copied ? 'Copied ✓' : 'Copy link'}
            </button>
          </div>
        )}

        {openInvites.length > 0 && (
          <ul className="fa-rows">
            {openInvites.map((i) => (
              <li key={i.code}>
                <div>
                  <code>{i.code}</code>
                  <span className="fa-muted">
                    {i.email ?? 'anyone'} · {i.role} · expires {fmt(i.expiresAt)}
                  </span>
                </div>
                <div className="fa-actions">
                  <button className="fa-link" onClick={() => copy(linkFor('invite', i.code))}>
                    Copy link
                  </button>
                  <button className="fa-link fa-danger-text" onClick={() => run(() => client.admin.revokeInvite(i.code))}>
                    Revoke
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3>Users ({users.length})</h3>
        <ul className="fa-rows">
          {users.map((u) => (
            <li key={u.id} className={u.disabled ? 'fa-disabled' : ''}>
              <div>
                <strong>{u.name || u.email}</strong>
                <span className="fa-muted">
                  {u.name ? `${u.email} · ` : ''}
                  {u.role}
                  {u.disabled ? ' · disabled' : ''} · last seen {fmt(u.lastLoginAt)}
                </span>
              </div>
              {u.id !== me?.id && (
                <div className="fa-actions">
                  <button
                    className="fa-link"
                    onClick={() => run(() => client.admin.updateUser(u.id, { role: u.role === 'admin' ? 'user' : 'admin' }))}
                  >
                    {u.role === 'admin' ? 'Make user' : 'Make admin'}
                  </button>
                  <button
                    className="fa-link"
                    onClick={() =>
                      run(async () => {
                        const { token } = await client.admin.resetLink(u.id)
                        setFresh({ label: `Password reset link for ${u.email} (valid 24h)`, link: linkFor('reset', token) })
                      })
                    }
                  >
                    Reset link
                  </button>
                  <button
                    className={`fa-link${u.disabled ? '' : ' fa-danger-text'}`}
                    onClick={() => run(() => client.admin.updateUser(u.id, { disabled: !u.disabled }))}
                  >
                    {u.disabled ? 'Enable' : 'Disable'}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
