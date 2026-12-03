import './auth.css'

export {
  AuthProvider,
  useAuth,
  useUser,
  type AuthUIConfig,
  type AuthTheme,
  type ColorScheme,
  type ColorSchemePref,
} from './AuthProvider'
export { ThemeToggle } from './ThemeToggle'
export { AuthGate } from './AuthGate'
export { LoginScreen } from './LoginScreen'
export { AccountMenu, Dialog, EditNameForm, ChangePasswordForm } from './AccountMenu'
export { AdminPanel } from './AdminPanel'
export { PasswordInput } from './PasswordInput'
export { createAuthClient, AuthError, type AuthUser, type AuthClient, type Role } from './client'
