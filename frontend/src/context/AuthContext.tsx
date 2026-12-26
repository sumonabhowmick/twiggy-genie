import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, clearCatalogCache, tokenStore } from '../services/api'
import type { Profile } from '../types'

export interface CodeChallenge { otp_required: true; challenge_id: string; message: string; email_hint: string; demo?: boolean; demo_code?: string }

interface AuthState {
  user: Profile | null; loading: boolean
  /** Step 1: password. Returns a code challenge (2FA) or null when already logged in. */
  login: (email: string, password: string) => Promise<CodeChallenge | null>
  verifyLogin: (challengeId: string, code: string) => Promise<void>
  signup: (body: Record<string, unknown>) => Promise<void>
  resetPassword: (email: string, code: string, newPassword: string) => Promise<void>
  logout: () => void
  refresh: () => Promise<void>
  setUser: (u: Profile) => void
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<Profile | null>(null)
  // Any profile/session change can change what is safe to show, so drop cached catalog results.
  const setUser = useCallback((u: Profile | null) => { clearCatalogCache(); setUserState(u) }, [])
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    if (!tokenStore.get()) { setUser(null); setLoading(false); return }
    try { setUser(await api<Profile>('/api/auth/me')) } catch { tokenStore.clear(); setUser(null) }
    setLoading(false)
  }, [setUser])

  useEffect(() => {
    refresh()
    const onUnauthorized = () => { tokenStore.clear(); setUser(null) }
    window.addEventListener('twiggy:unauthorized', onUnauthorized)
    return () => window.removeEventListener('twiggy:unauthorized', onUnauthorized)
  }, [refresh, setUser])

  const login = async (email: string, password: string) => {
    const res = await api<CodeChallenge | { access_token: string; user: Profile }>('/api/auth/login', { method: 'POST', json: { email, password } })
    if ('otp_required' in res) return res
    tokenStore.set(res.access_token); setUser(res.user); return null
  }
  const verifyLogin = async (challengeId: string, code: string) => {
    const res = await api<{ access_token: string; user: Profile }>('/api/auth/login/verify', { method: 'POST', json: { challenge_id: challengeId, code } })
    tokenStore.set(res.access_token); setUser(res.user)
  }
  const signup = async (body: Record<string, unknown>) => {
    const res = await api<{ access_token: string; user: Profile }>('/api/auth/signup', { method: 'POST', json: body })
    tokenStore.set(res.access_token); setUser(res.user)
  }
  const resetPassword = async (email: string, code: string, newPassword: string) => {
    const res = await api<{ access_token: string; user: Profile }>('/api/auth/password/reset', { method: 'POST', json: { email, code, new_password: newPassword } })
    tokenStore.set(res.access_token); setUser(res.user)
  }
  const logout = () => { tokenStore.clear(); setUser(null) }

  return <AuthContext.Provider value={{ user, loading, login, verifyLogin, signup, resetPassword, logout, refresh, setUser }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
