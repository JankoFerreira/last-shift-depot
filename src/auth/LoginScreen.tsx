import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from './AuthProvider'
import { AuthError } from './client'
import { PasswordInput } from './PasswordInput'
import { ThemeToggle } from './ThemeToggle'

type Mode = 'signin' | 'signup' | 'reset' | 'forgot'

const params = () => new URLSearchParams(window.location.search)

function clearParams(...keys: string[]) {
  const url = new URL(window.location.href)
  keys.forEach((k) => url.searchParams.delete(k))
  window.history.replaceState(null, '', url.pathname + url.search + url.hash)
}

export function LoginScreen() {
  const { server, ui, client, setUser, themeStyle } = useAuth()
  const firstRun = server ? !server.hasUsers : false
  const inviteFromUrl = params().get('invite') ?? ''
  const resetFromUrl = params().get('reset') ?? ''

  const [mode, setMode] = useState<Mode>(
    resetFromUrl ? 'reset' : firstRun || inviteFromUrl ? 'signup' : 'signin',
  )
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [invite, setInvite] = useState(inviteFromUrl)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (firstRun) setMode('signup')
  }, [firstRun])

  const appName = ui.appName ?? server?.appName ?? 'Sign in'
  const minLen = server?.minPasswordLength ?? 8
  const canSignup = firstRun || server?.signup === 'open' || (server?.signup === 'invite')
  const needsInvite = !firstRun && server?.signup === 'invite'

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    setBusy(true)
    try {
      if (mode === 'signin') {
        const { user } = await client.login(email, password)
        setUser(user)
      } else if (mode === 'signup') {
        const { user } = await client.signup({ email, password, name, inviteCode: invite || undefined })
        clearParams('invite')
        setUser(user)
      } else if (mode === 'reset') {
        const { user } = await client.resetPassword(resetFromUrl, password)
        clearParams('reset')
        setUser(user)
      } else {
        await client.forgotPassword(email)
        setNotice('If that email has an account, a reset link is on its way.')
      }
    } catch (err) {
      setError(err instanceof AuthError ? err.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const switchTo = (m: Mode) => {
    setMode(m)
    setError(null)
    setNotice(null)
  }

  return (
    <div className="fa-screen" style={themeStyle}>
      <ThemeToggle />
      <div className="fa-card">
        <div className="fa-brand">
          {ui.logo && <div className="fa-logo">{ui.logo}</div>}
          <h1>{appName}</h1>
          {ui.tagline && <p className="fa-muted">{ui.tagline}</p>}
        </div>

        {firstRun && (
          <p className="fa-note">
            <strong>First-time setup.</strong> Create the admin account. You can invite other people afterwards.
          </p>
        )}

        {!firstRun && (mode === 'signin' || mode === 'signup') && canSignup && (
          <div className="fa-switch" role="tablist">
            <button type="button" className={mode === 'signin' ? 'on' : ''} onClick={() => switchTo('signin')}>
              Sign in
            </button>
            <button type="button" className={mode === 'signup' ? 'on' : ''} onClick={() => switchTo('signup')}>
              Create account
            </button>
          </div>
        )}

        {mode === 'reset' && <h2 className="fa-h2">Set a new password</h2>}
        {mode === 'forgot' && <h2 className="fa-h2">Reset your password</h2>}

        <form className="fa-form" onSubmit={submit}>
          {mode === 'signup' && (
            <label>
              Your name
              <input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional" />
            </label>
          )}
          {mode !== 'reset' && (
            <label>
              Email
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          )}
          {mode !== 'forgot' && (
            <label>
              {mode === 'reset' ? 'New password' : 'Password'}
              <PasswordInput
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                required
                minLength={mode === 'signin' ? undefined : minLen}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              {mode !== 'signin' && <span className="fa-hint">At least {minLen} characters</span>}
            </label>
          )}
          {mode === 'signup' && needsInvite && (
            <label>
              Invite code
              <input
                required
                value={invite}
                onChange={(e) => setInvite(e.target.value.toUpperCase())}
                placeholder="XXXX-XXXX-XX"
                autoCapitalize="characters"
              />
              <span className="fa-hint">Ask the admin for an invite link.</span>
            </label>
          )}

          {error && <p className="fa-error">{error}</p>}
          {notice && <p className="fa-ok">{notice}</p>}

          <button className="fa-btn fa-primary" disabled={busy}>
            {busy
              ? 'Please wait…'
              : mode === 'signin'
                ? 'Sign in'
                : mode === 'signup'
                  ? firstRun
                    ? 'Create admin account'
                    : 'Create account'
                  : mode === 'reset'
                    ? 'Save password & sign in'
                    : 'Email me a link'}
          </button>
        </form>

        {mode === 'signin' && (
          <p className="fa-small fa-center">
            {server?.canEmailResets ? (
              <button type="button" className="fa-link" onClick={() => switchTo('forgot')}>
                Forgot password?
              </button>
            ) : (
              <span className="fa-muted">Forgot your password? Ask the admin for a reset link.</span>
            )}
          </p>
        )}
        {(mode === 'forgot' || mode === 'reset') && (
          <p className="fa-small fa-center">
            <button
              type="button"
              className="fa-link"
              onClick={() => {
                clearParams('reset')
                switchTo('signin')
              }}
            >
              Back to sign in
            </button>
          </p>
        )}
      </div>
      {ui.footer && <div className="fa-footer">{ui.footer}</div>}
    </div>
  )
}
