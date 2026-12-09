import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { setStoragePrefix, supabase, supabaseConfigured } from '@/lib/db'

interface AuthState {
  ready: boolean
  session: Session | null
  email: string | null
  mode: 'supabase' | 'local'
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(!supabaseConfigured)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      if (data.session) setStoragePrefix(data.session.user.id)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s)
      if (s) setStoragePrefix(s.user.id)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const value: AuthState = {
    ready,
    session,
    email: session?.user.email ?? null,
    mode: supabaseConfigured ? 'supabase' : 'local',
    async signIn(email, password) {
      if (!supabase) return
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Email o contraseña incorrectos' : error.message)
    },
    async signOut() {
      if (supabase) await supabase.auth.signOut()
      location.href = '/'
    },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const c = useContext(Ctx)
  if (!c) throw new Error('AuthProvider missing')
  return c
}
