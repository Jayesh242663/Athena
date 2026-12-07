import React, { createContext, useContext, useState, useEffect } from 'react'
import { initSupabaseFromBackend, getSupabase } from '../supabaseClient'
import { clearUserLocalStorage } from '../utils/apiClient'

const AuthContext = createContext({})

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [isConfigured, setIsConfigured] = useState(false)
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false)

  useEffect(() => {
    let isMounted = true
    let unsubscribe = null

    async function initializeAuth() {
      try {
        const { supabase: client, isConfigured: configured } = await initSupabaseFromBackend()
        if (!isMounted) return

        setIsConfigured(configured)

        if (!configured) {
          setLoading(false)
          return
        }

        const { data: { session: initialSession }, error } = await client.auth.getSession()
        if (!isMounted) return

        if (error) {
          console.error('[ATHENA Auth] Error fetching initial session:', error.message)
        }
        setSession(initialSession)
        setUser(initialSession?.user ?? null)

        const { data } = client.auth.onAuthStateChange((event, newSession) => {
          if (!isMounted) return
          if (event === 'PASSWORD_RECOVERY') {
            setIsPasswordRecovery(true)
          } else if (event === 'SIGNED_OUT') {
            setIsPasswordRecovery(false)
            clearUserLocalStorage()
          }
          setSession(newSession)
          setUser(newSession?.user ?? null)
          setLoading(false)
        })

        unsubscribe = data.subscription?.unsubscribe
        if (!isMounted && unsubscribe) {
          unsubscribe()
        }
      } catch (err) {
        if (isMounted) {
          console.error('[ATHENA Auth] Initialization error:', err)
        }
      } finally {
        if (isMounted) {
          setLoading(false)
        }
      }
    }

    initializeAuth()

    return () => {
      isMounted = false
      if (unsubscribe) {
        unsubscribe()
      }
    }
  }, [])

  // Sign In with email & password
  const signIn = async ({ email, password }) => {
    const client = getSupabase()
    const { data, error } = await client.auth.signInWithPassword({
      email,
      password,
    })
    if (error) throw error
    return data
  }

  // Sign Up with email, password and optional fullName in user metadata
  const signUp = async ({ email, password, fullName }) => {
    const client = getSupabase()
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          display_name: fullName || email.split('@')[0],
        }
      }
    })
    if (error) throw error
    return data
  }

  // Sign Out
  const signOut = async () => {
    const client = getSupabase()
    const { error } = await client.auth.signOut()
    clearUserLocalStorage()
    setIsPasswordRecovery(false)
    setUser(null)
    setSession(null)
    if (error) throw error
  }

  // Sign In / Sign Up with Email OTP (Passwordless Magic Code / Link)
  const signInWithOtp = async ({ email, shouldCreateUser = true }) => {
    const client = getSupabase()
    const { data, error } = await client.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser,
        emailRedirectTo: window.location.origin,
      }
    })
    if (error) throw error
    return data
  }

  // Verify Email OTP token (6-digit code)
  const verifyOtp = async ({ email, token, type = 'email' }) => {
    const client = getSupabase()
    const { data, error } = await client.auth.verifyOtp({
      email,
      token,
      type,
    })
    if (error) throw error
    if (data.session) {
      setSession(data.session)
      setUser(data.session.user ?? null)
    }
    return data
  }

  // Reset Password email trigger
  const resetPassword = async ({ email }) => {
    const client = getSupabase()
    const { data, error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password?mode=update`,
    })
    if (error) throw error
    return data
  }

  // Update password after recovery link verification
  const updatePassword = async ({ password }) => {
    const client = getSupabase()
    const { data, error } = await client.auth.updateUser({ password })
    if (error) throw error
    setIsPasswordRecovery(false)
    return data
  }

  // Sign In / Sign Up with OAuth Provider (e.g. 'google', 'github')
  const signInWithOAuth = async (provider) => {
    const client = getSupabase()
    const { data, error } = await client.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: window.location.origin,
      }
    })
    if (error) throw error
    return data
  }

  const value = {
    user,
    session,
    loading,
    isConfigured,
    isPasswordRecovery,
    signIn,
    signUp,
    signInWithOtp,
    verifyOtp,
    signInWithOAuth,
    signOut,
    resetPassword,
    updatePassword,
  }

  return (
    <AuthContext.Provider value={value}>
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

export default AuthContext
