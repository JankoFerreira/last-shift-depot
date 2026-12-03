import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useAuth } from './AuthProvider'
import { AuthError } from './client'
import { AdminPanel } from './AdminPanel'
import { PasswordInput } from './PasswordInput'

/**
 * Avatar button with a dropdown: profile, password, user admin (admins), sign out.
 * Set `builtIns={false}` to show only your own items + Sign out (then use EditNameForm,
 * ChangePasswordForm and AdminPanel inside your own screens).
 */
export function AccountMenu({
  extraItems,
  builtIns = true,
}: {
  extraItems?: { label: string; onClick: () => void }[]
  builtIns?: boolean
}) {
  const { user, logout, themeStyle } = useAuth()
  const [open, setOpen] = useState(false)
  const [dialog, setDialog] = useState<'password' | 'profile' | 'admin' | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  if (!user) return null
  const initials = (user.name || user.email)
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join('')

  const pick = (fn: () => void) => () => {
    setOpen(false)
    fn()
  }

  return (
    <div className="fa-account" ref={ref} style={themeStyle}>
      <button className="fa-avatar" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        {initials}
      </button>
      {open && (
        <div className="fa-menu" role="menu">
          <div className="fa-menu-head">
            <strong>{user.name || 'Your account'}</strong>
            <span>{user.email}</span>
            {user.role === 'admin' && <em className="fa-badge">Admin</em>}
          </div>
          {extraItems?.map((it) => (
            <button key={it.label} role="menuitem" onClick={pick(it.onClick)}>
              {it.label}
            </button>
          ))}
          {builtIns && (
            <button role="menuitem" onClick={pick(() => setDialog('profile'))}>
              Edit name
            </button>
          )}
          {builtIns && (
            <button role="menuitem" onClick={pick(() => setDialog('password'))}>
              Change password
            </button>
          )}
          {builtIns && user.role === 'admin' && (
            <button role="menuitem" onClick={pick(() => setDialog('admin'))}>
              Users & invites
            </button>
          )}
          <button role="menuitem" className="fa-danger-text" onClick={pick(() => logout())}>
            Sign out
          </button>
        </div>
      )}

      {dialog === 'password' && <PasswordDialog onClose={() => setDialog(null)} />}
      {dialog === 'profile' && <ProfileDialog onClose={() => setDialog(null)} />}
      {dialog === 'admin' && (
        <Dialog title="Users & invites" onClose={() => setDialog(null)} wide>
          <AdminPanel />
        </Dialog>
      )}
    </div>
  )
}

export function Dialog({
  title,
  onClose,
  children,
  wide,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
}) {
  const { themeStyle } = useAuth()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fa-overlay" style={themeStyle} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`fa-dialog${wide ? ' wide' : ''}`} role="dialog" aria-label={title}>
        <div className="fa-dialog-head">
          <h2>{title}</h2>
          <button className="fa-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Change password" onClose={onClose}>
      <ChangePasswordForm onDone={onClose} />
    </Dialog>
  )
}

/** Change-password form without a dialog around it (for your own profile screen). */
export function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const { client, server } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await client.changePassword(current, next)
      setDone(true)
      setCurrent('')
      setNext('')
    } catch (err) {
      setError(err instanceof AuthError ? err.message : 'Could not change password')
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <>
        <p className="fa-ok">Password changed. Other devices have been signed out.</p>
        {onDone && (
          <button className="fa-btn fa-primary" onClick={onDone}>
            Done
          </button>
        )}
      </>
    )
  }
  return (
    <form className="fa-form" onSubmit={submit}>
      <label>
        Current password
        <PasswordInput autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      </label>
      <label>
        New password
        <PasswordInput
          autoComplete="new-password"
          required
          minLength={server?.minPasswordLength ?? 8}
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
      </label>
      {error && <p className="fa-error">{error}</p>}
      <button className="fa-btn fa-primary" disabled={busy}>
        {busy ? 'Saving…' : 'Change password'}
      </button>
    </form>
  )
}

function ProfileDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Edit name" onClose={onClose}>
      <EditNameForm onSaved={onClose} autoFocus />
    </Dialog>
  )
}

/** Edit-name form without a dialog around it (for your own profile screen). */
export function EditNameForm({ onSaved, autoFocus }: { onSaved?: () => void; autoFocus?: boolean }) {
  const { client, user, setUser } = useAuth()
  const [name, setName] = useState(user?.name ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="fa-form"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        try {
          const res = await client.updateProfile(name)
          setUser(res.user)
          setSaved(true)
          onSaved?.()
        } catch (err) {
          setError(err instanceof AuthError ? err.message : 'Could not save')
        } finally {
          setBusy(false)
        }
      }}
    >
      <label>
        Name
        <input
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setSaved(false)
          }}
          autoFocus={autoFocus}
        />
      </label>
      {error && <p className="fa-error">{error}</p>}
      {saved && !onSaved && <p className="fa-ok">Saved ✓</p>}
      <button className="fa-btn fa-primary" disabled={busy || name.trim() === (user?.name ?? '')}>
        {busy ? 'Saving…' : 'Save name'}
      </button>
    </form>
  )
}
