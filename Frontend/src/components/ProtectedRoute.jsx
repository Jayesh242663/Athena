import React, { useEffect } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import InteractiveDottedGrid from './InteractiveDottedGrid'
import { getStoredUserDomains, saveStoredUserDomains } from '../config/domainModes'

export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  // Sync Supabase metadata & first-visit flag outside render
  useEffect(() => {
    if (!loading && !user) {
      try {
        if (localStorage.getItem('athena_has_visited') !== 'true') {
          localStorage.setItem('athena_has_visited', 'true')
        }
      } catch {
        // Ignore storage errors
      }
      return
    }
    if (user?.user_metadata?.domains?.length && !getStoredUserDomains()) {
      saveStoredUserDomains(user.user_metadata.domains)
    }
  }, [loading, user])

  if (loading) {
    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        background: 'var(--bg-deep)',
        gap: '16px',
        position: 'relative'
      }}>
        <InteractiveDottedGrid />
        <div style={{
          position: 'relative',
          zIndex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '12px'
        }}>
          <div style={{
            width: '40px',
            height: '40px',
            border: '2px solid var(--border-bright)',
            borderTopColor: 'var(--color-primary)',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite'
          }} />
          <p style={{
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: '11px',
            color: 'var(--color-secondary)',
            letterSpacing: '0.12em',
            textTransform: 'uppercase'
          }}>
            Authenticating Session...
          </p>
        </div>
      </div>
    )
  }

  // If user is not logged in, check if first-time visitor; if so, open Guest Mode (/try)
  if (!user) {
    let hasVisited = false
    try {
      hasVisited = localStorage.getItem('athena_has_visited') === 'true'
    } catch {
      hasVisited = false
    }

    if (!hasVisited) {
      return <Navigate to="/try" replace />
    }

    return <Navigate to="/login" state={{ from: location }} replace />
  }

  // Check onboarding status strictly scoped to this user
  const userOnboardedKey = `athena_user_onboarded_${user.id}`
  let isLocalOnboarded = false
  try {
    isLocalOnboarded = localStorage.getItem(userOnboardedKey) === 'true'
  } catch {
    isLocalOnboarded = false
  }
  const isMetaOnboarded = Boolean(user?.user_metadata?.onboarded || user?.user_metadata?.domains?.length)
  const isOnboarded = isLocalOnboarded || isMetaOnboarded

  if (!isOnboarded && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />
  }

  return children
}
