import { createContext, useCallback, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { createAuthClient, type AuthClient, type AuthUser, type ServerConfig } from './client'

/** Look & feel for one app. Every field is optional. */
export interface AuthTheme {
  accent: string // primary buttons, focus rings
  accentInk: string // text on accent
  bg: string // page background behind the login card
  card: string
  ink: string
  muted: string
  line: string
  danger: string
  radius: string
  font: string
}

export interface AuthUIConfig {
  /** Overrides the server's appName on screen */
  appName?: string
  tagline?: string
  /** Logo element shown above the app name */
  logo?: ReactNode
  theme?: Partial<AuthTheme>
  /** Small print under the login card */
  footer?: ReactNode
  /** API mount point. Default "/api/auth" */
  apiBase?: string
  /** Colours used in dark mode (anything left out is derived from a neutral dark palette) */
  darkTheme?: Partial<AuthTheme>
  /** Prefix for remembering the light/dark choice on this device. Default "ferion" */
  storageKey?: string
}

export type ColorScheme = 'light' | 'dark'
export type ColorSchemePref = ColorScheme | 'system'

const DEFAULT_THEME: AuthTheme = {
  accent: '#2b59ff',
  accentInk: '#ffffff',
  bg: '#f4f4f6',
  card: '#ffffff',
  ink: '#16161a',
  muted: '#5f5f6b',
  line: '#e2e2e8',
  danger: '#b3261e',
  radius: '14px',
  font: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
}

const DEFAULT_DARK: Partial<AuthTheme> = {
  bg: '#121214',
  card: '#1c1c20',
  ink: '#f2f2f4',
  muted: '#a3a3ad',
  line: '#2f2f35',
  danger: '#ff6b62',
}

type Status = 'loading' | 'signed-out' | 'signed-in' | 'offline'

interface AuthContextValue {
  status: Status
  user: AuthUser | null
  server: ServerConfig | null
  ui: AuthUIConfig
  client: AuthClient
  /** CSS variables for the theme — spread onto any wrapper */
  themeStyle: CSSProperties
  setUser: (u: AuthUser | null) => void
  logout: () => Promise<void>
  reload: () => Promise<void>
  /** The scheme in use right now */
  scheme: ColorScheme
  /** What the user picked: light, dark, or follow the phone ("system") */
  schemePref: ColorSchemePref
  setSchemePref: (p: ColorSchemePref) => void
  /** Flip between light and dark (remembers the choice on this device) */
  toggleScheme: () => void
  /** Let the app change theme colours at run time (e.g. a different accent per plan). Pass null to clear. */
  setThemeOverride: (t: Partial<AuthTheme> | null) => void
}

const systemScheme = (): ColorScheme =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'

function readPref(key: string): ColorSchemePref {
  try {
    const v = localStorage.getItem(key)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ config = {}, children }: { config?: AuthUIConfig; children: ReactNode }) {
  const client = useMemo(() => createAuthClient(config.apiBase), [config.apiBase])
  const [status, setStatus] = useState<Status>('loading')
  const [user, setUserState] = useState<AuthUser | null>(null)
  const [server, setServer] = useState<ServerConfig | null>(null)
  const prefKey = `${config.storageKey ?? 'ferion'}:theme`
  const [schemePref, setPrefState] = useState<ColorSchemePref>(() => readPref(prefKey))
  const [sysScheme, setSysScheme] = useState<ColorScheme>(systemScheme)
  const [override, setThemeOverride] = useState<Partial<AuthTheme> | null>(null)
  const scheme: ColorScheme = schemePref === 'system' ? sysScheme : schemePref

  // Follow the phone's setting while the user hasn't picked one
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mq) return
    const on = () => setSysScheme(mq.matches ? 'dark' : 'light')
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])

  // Expose the scheme to the whole page: <html data-theme="dark"> + native form controls
  useEffect(() => {
    document.documentElement.dataset.theme = scheme
    document.documentElement.style.colorScheme = scheme
  }, [scheme])

  const setSchemePref = useCallback(
    (p: ColorSchemePref) => {
      setPrefState(p)
      try {
        if (p === 'system') localStorage.removeItem(prefKey)
        else localStorage.setItem(prefKey, p)
      } catch {
        /* storage unavailable: still applies for this visit */
      }
    },
    [prefKey],
  )
  const toggleScheme = useCallback(() => setSchemePref(scheme === 'dark' ? 'light' : 'dark'), [scheme, setSchemePref])

  const reload = useCallback(async () => {
    try {
      const [cfg, me] = await Promise.all([client.config(), client.me()])
      setServer(cfg)
      setUserState(me.user)
      setStatus(me.user ? 'signed-in' : 'signed-out')
    } catch {
      setStatus('offline')
    }
  }, [client])

  useEffect(() => {
    reload()
  }, [reload])

  const setUser = useCallback((u: AuthUser | null) => {
    setUserState(u)
    setStatus(u ? 'signed-in' : 'signed-out')
    if (u) setServer((s) => (s ? { ...s, hasUsers: true } : s))
  }, [])

  const logout = useCallback(async () => {
    try {
      await client.logout()
    } finally {
      setUser(null)
    }
  }, [client, setUser])

  const themeStyle = useMemo(() => {
    const light = { ...DEFAULT_THEME, ...config.theme }
    const t =
      scheme === 'dark'
        ? { ...light, ...DEFAULT_DARK, ...config.darkTheme, ...override }
        : { ...light, ...override }
    return {
      '--fa-accent': t.accent,
      '--fa-accent-ink': t.accentInk,
      '--fa-bg': t.bg,
      '--fa-card': t.card,
      '--fa-ink': t.ink,
      '--fa-muted': t.muted,
      '--fa-line': t.line,
      '--fa-danger': t.danger,
      '--fa-radius': t.radius,
      '--fa-font': t.font,
    } as CSSProperties
  }, [config.theme, config.darkTheme, scheme, override])

  const value: AuthContextValue = {
    status,
    user,
    server,
    ui: config,
    client,
    themeStyle,
    setUser,
    logout,
    reload,
    scheme,
    schemePref,
    setSchemePref,
    toggleScheme,
    setThemeOverride,
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

/** The signed-in user. Only call inside <AuthGate>. */
export function useUser(): AuthUser {
  const { user } = useAuth()
  if (!user) throw new Error('useUser must be used inside <AuthGate>')
  return user
}
