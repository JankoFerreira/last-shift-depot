import type { ReactNode } from 'react'
import { useAuth } from './AuthProvider'
import { LoginScreen } from './LoginScreen'

/** Renders children only when signed in; otherwise the login screen. */
export function AuthGate({ children, loading }: { children: ReactNode; loading?: ReactNode }) {
  const { status, themeStyle, reload } = useAuth()

  if (status === 'loading') {
    return (
      <div className="fa-screen" style={themeStyle}>
        {loading ?? <div className="fa-spinner" aria-label="Loading" />}
      </div>
    )
  }
  if (status === 'offline') {
    return (
      <div className="fa-screen" style={themeStyle}>
        <div className="fa-card fa-center">
          <p>Can't reach the server right now.</p>
          <button className="fa-btn fa-primary" onClick={() => reload()}>
            Try again
          </button>
        </div>
      </div>
    )
  }
  if (status === 'signed-out') return <LoginScreen />
  return <>{children}</>
}
