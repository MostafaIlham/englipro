import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { User, Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { Profile } from '../types'

const VIEWER_MODE_KEY = 'englipro_viewer_mode'

interface AuthContextType {
  user: User | null
  profile: Profile | null
  session: Session | null
  isAdmin: boolean
  isRealAdmin: boolean
  viewerMode: boolean
  setViewerMode: (val: boolean) => void
  toggleViewerMode: () => void
  loading: boolean
  signInWithGoogle: () => Promise<{ error: Error | null }>
  signInWithEmail: (email: string, password: string) => Promise<{ error: Error | null }>
  signUpWithEmail: (email: string, password: string, name: string) => Promise<{ error: Error | null }>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [isRealAdmin, setIsRealAdmin] = useState(false)
  const [viewerMode, setViewerModeState] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(VIEWER_MODE_KEY) === 'true'
    } catch {
      return false
    }
  })
  const [loading, setLoading] = useState(true)

  const setViewerMode = (val: boolean) => {
    setViewerModeState(val)
    try {
      if (val) sessionStorage.setItem(VIEWER_MODE_KEY, 'true')
      else sessionStorage.removeItem(VIEWER_MODE_KEY)
    } catch {
      // ignore storage errors
    }
  }

  const toggleViewerMode = () => setViewerMode(!viewerMode)

  const fetchProfileAndRole = async (userId: string) => {
    try {
      const { data: prof } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single()
      if (prof) setProfile(prof as Profile)

      const { data: adminRow } = await supabase
        .from('admin_users')
        .select('user_id')
        .eq('user_id', userId)
        .maybeSingle()
      setIsRealAdmin(!!adminRow)
    } catch (err) {
      console.error('Error fetching user profile:', err)
    }
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setUser(session?.user ?? null)
      if (session?.user) {
        fetchProfileAndRole(session.user.id)
      }
      setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
      setUser(session?.user ?? null)
      if (session?.user) {
        fetchProfileAndRole(session.user.id)
      } else {
        setProfile(null)
        setIsRealAdmin(false)
        setViewerMode(false)
      }
      setLoading(false)
    })

    return () => {
      subscription.unsubscribe()
    }
  }, [])

  const signInWithGoogle = async () => {
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
        },
      })
      return { error }
    } catch (err) {
      return { error: err as Error }
    }
  }

  const signInWithEmail = async (email: string, password: string) => {
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      return { error }
    } catch (err) {
      return { error: err as Error }
    }
  }

  const signUpWithEmail = async (email: string, password: string, name: string) => {
    try {
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: name,
          },
        },
      })
      return { error }
    } catch (err) {
      return { error: err as Error }
    }
  }

  const signOut = async () => {
    await supabase.auth.signOut()
    setUser(null)
    setSession(null)
    setProfile(null)
    setIsRealAdmin(false)
    setViewerMode(false)
  }

  const refreshProfile = async () => {
    if (user) {
      await fetchProfileAndRole(user.id)
    }
  }

  const isAdmin = isRealAdmin && !viewerMode

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        session,
        isAdmin,
        isRealAdmin,
        viewerMode,
        setViewerMode,
        toggleViewerMode,
        loading,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
