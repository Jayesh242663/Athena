import React, { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import AthenaLogo from '../components/AthenaLogo'
import InteractiveDottedGrid from '../components/InteractiveDottedGrid'

function computePasswordStrength(pwd) {
  if (!pwd) return { score: 0, label: 'EMPTY', colorClass: '' }
  let score = 0
  if (pwd.length >= 8) score += 1
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score += 1
  if (/\d/.test(pwd)) score += 1
  if (/[^A-Za-z0-9]/.test(pwd)) score += 1

  if (score === 1) return { score: 1, label: 'WEAK', colorClass: 'active-weak' }
  if (score === 2) return { score: 2, label: 'FAIR', colorClass: 'active-fair' }
  if (score === 3) return { score: 3, label: 'GOOD', colorClass: 'active-good' }
  if (score >= 4) return { score: 4, label: 'STRONG', colorClass: 'active-strong' }
  return { score: 0, label: 'TOO SHORT', colorClass: 'active-weak' }
}

export default function SignupPage() {
  const { signUp, signInWithOAuth, isConfigured } = useAuth()
  const navigate = useNavigate()

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)

  const [loading, setLoading] = useState(false)
  const [oauthLoading, setOauthLoading] = useState(null)
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  const strength = computePasswordStrength(password)
  const isMatch = confirmPassword && password === confirmPassword
  const hasMismatch = confirmPassword && password !== confirmPassword

  // Reset to normal page state when returning from OAuth or navigating back
  useEffect(() => {
    const resetToNormalState = () => {
      setOauthLoading(null)
      setLoading(false)
    }

    const handlePageShow = () => {
      resetToNormalState()
    }

    const handleFocus = () => {
      setOauthLoading(null)
      setLoading(false)
    }

    window.addEventListener('pageshow', handlePageShow)
    window.addEventListener('focus', handleFocus)

    // Check if returning from a cancelled OAuth attempt with URL error params
    if (window.location.hash.includes('error_description') || window.location.search.includes('error_description')) {
      resetToNormalState()
      const params = new URLSearchParams(window.location.hash.replace('#', '?') || window.location.search)
      const errorDesc = params.get('error_description')
      if (errorDesc) {
        setErrorMsg(errorDesc.replace(/\+/g, ' '))
      }
      window.history.replaceState({}, document.title, window.location.pathname)
    }

    return () => {
      window.removeEventListener('pageshow', handlePageShow)
      window.removeEventListener('focus', handleFocus)
    }
  }, [])

  const handleSignup = async (e) => {
    e.preventDefault()
    setErrorMsg('')
    setSuccessMsg('')

    if (!email.trim()) {
      setErrorMsg('Please provide a valid email address.')
      return
    }

    if (password.length < 8) {
      setErrorMsg('Password must contain at least 8 characters.')
      return
    }

    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match. Please re-enter.')
      return
    }

    try {
      setLoading(true)
      const data = await signUp({
        email: email.trim(),
        password,
        fullName: fullName.trim(),
      })

      // If Supabase has email confirmation enabled
      if (data.user && !data.session) {
        setSuccessMsg(
          'Account created! Please check your email inbox to verify before logging in.'
        )
      } else {
        setSuccessMsg('Account created! Redirecting to Athena workspace...')
        setTimeout(() => {
          navigate('/onboarding', { replace: true })
        }, 1200)
      }
    } catch (err) {
      console.error('Sign up error:', err)
      setErrorMsg(err.message || 'Failed to create account. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleOAuthSignUp = async (provider) => {
    if (!isConfigured) {
      setErrorMsg(`Supabase credentials not configured. Please ensure your .env has valid VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.`)
      return
    }
    try {
      setErrorMsg('')
      setSuccessMsg('')
      setOauthLoading(provider)
      await signInWithOAuth(provider)
    } catch (err) {
      console.error(`${provider} OAuth error:`, err)
      setErrorMsg(err.message || `Failed to authenticate with ${provider}. Please ensure ${provider} provider is enabled in your Supabase Auth settings.`)
      setOauthLoading(null)
    }
  }

  return (
    <div className="auth-page">
      <InteractiveDottedGrid />

      <div className="auth-card">
        {/* Header Branding */}
        <div className="auth-card-header">
          <div className="auth-brand-badge">
            <AthenaLogo variant="mark" size={16} />
            <span className="auth-brand-text">ATHENA</span>
          </div>
          <h1 className="auth-card-title">Create Workspace Account</h1>
          <p className="auth-card-subtitle">
            Initialize your cognitive intelligence environment
          </p>
        </div>

        {/* Auth Providers Icon-Only Group (Google, GitHub) */}
        <div className="auth-providers-row">
          <button
            type="button"
            className="auth-provider-btn"
            onClick={() => handleOAuthSignUp('google')}
            disabled={loading || Boolean(oauthLoading)}
            title="Continue with Google"
            aria-label="Continue with Google"
          >
            {oauthLoading === 'google' ? (
              <div style={{
                width: '14px',
                height: '14px',
                border: '2px solid rgba(255,255,255,0.3)',
                borderTopColor: '#fff',
                borderRadius: '50%',
                animation: 'spin 0.6s linear infinite'
              }} />
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24">
                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" fill="#FBBC05"/>
                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" fill="#EA4335"/>
              </svg>
            )}
          </button>

          <button
            type="button"
            className="auth-provider-btn"
            onClick={() => handleOAuthSignUp('github')}
            disabled={loading || Boolean(oauthLoading)}
            title="Continue with GitHub"
            aria-label="Continue with GitHub"
          >
            {oauthLoading === 'github' ? (
              <div style={{
                width: '14px',
                height: '14px',
                border: '2px solid rgba(255,255,255,0.3)',
                borderTopColor: '#fff',
                borderRadius: '50%',
                animation: 'spin 0.6s linear infinite'
              }} />
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="#ededed">
                <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"/>
              </svg>
            )}
          </button>
        </div>

        {/* Divider */}
        <div className="auth-divider">
          <div className="auth-divider-line" />
          <span className="auth-divider-text">
            or create with email
          </span>
          <div className="auth-divider-line" />
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="auth-error-banner" role="alert">
            <span className="material-symbols-outlined" style={{ fontSize: '16px', flexShrink: 0 }}>
              error_outline
            </span>
            <div>{errorMsg}</div>
          </div>
        )}

        {/* Success Alert */}
        {successMsg && (
          <div className="auth-success-banner" role="status">
            <span className="material-symbols-outlined" style={{ fontSize: '16px', flexShrink: 0 }}>
              check_circle
            </span>
            <div>{successMsg}</div>
          </div>
        )}

        {/* Password Registration Form */}
        <form onSubmit={handleSignup} noValidate>
          {/* Full Name Field */}
          <div className="auth-field">
            <div className="auth-field-header">
              <label htmlFor="signup-name" className="auth-label">
                Full Name
              </label>
            </div>
            <div className="auth-input-wrapper">
              <span className="material-symbols-outlined auth-input-icon-left">
                badge
              </span>
              <input
                id="signup-name"
                type="text"
                className="auth-input"
                placeholder="Dr. Jane Doe"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                autoComplete="name"
                disabled={loading || Boolean(oauthLoading)}
              />
            </div>
          </div>

          {/* Email Field */}
          <div className="auth-field">
            <div className="auth-field-header">
              <label htmlFor="signup-email" className="auth-label">
                Work / Academic Email
              </label>
            </div>
            <div className="auth-input-wrapper">
              <span className="material-symbols-outlined auth-input-icon-left">
                mail
              </span>
              <input
                id="signup-email"
                type="email"
                className="auth-input"
                placeholder="name@organization.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
                disabled={loading || Boolean(oauthLoading)}
              />
            </div>
          </div>

          {/* Password Field */}
          <div className="auth-field">
            <div className="auth-field-header">
              <label htmlFor="signup-password" className="auth-label">
                Password
              </label>
              {password && (
                <span className={`auth-strength-pill ${strength.colorClass}`}>
                  {strength.label}
                </span>
              )}
            </div>
            <div className="auth-input-wrapper">
              <span className="material-symbols-outlined auth-input-icon-left">
                lock
              </span>
              <input
                id="signup-password"
                type={showPassword ? 'text' : 'password'}
                className="auth-input has-right-icon"
                placeholder="Minimum 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                required
                disabled={loading || Boolean(oauthLoading)}
              />
              <button
                type="button"
                className="auth-input-icon-right-btn"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>
                  {showPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </div>

          {/* Confirm Password Field */}
          <div className="auth-field">
            <div className="auth-field-header">
              <label htmlFor="signup-confirm-password" className="auth-label">
                Confirm Password
              </label>
              {confirmPassword && (
                <span style={{
                  fontSize: '10.5px',
                  fontFamily: "'JetBrains Mono', monospace",
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: isMatch ? '#22c55e' : '#ef4444'
                }}>
                  {isMatch ? 'MATCH' : 'MISMATCH'}
                </span>
              )}
            </div>
            <div className="auth-input-wrapper">
              <span className="material-symbols-outlined auth-input-icon-left">
                lock_reset
              </span>
              <input
                id="signup-confirm-password"
                type={showConfirmPassword ? 'text' : 'password'}
                className="auth-input has-right-icon"
                placeholder="Re-enter password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
                disabled={loading || Boolean(oauthLoading)}
              />
              <button
                type="button"
                className="auth-input-icon-right-btn"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                tabIndex={-1}
                aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>
                  {showConfirmPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </div>

          {/* Submit */}
          <button
            type="submit"
            className="auth-btn-primary"
            disabled={loading || Boolean(oauthLoading)}
          >
            {loading ? (
              <>
                <div style={{
                  width: '14px',
                  height: '14px',
                  border: '2px solid rgba(0,0,0,0.3)',
                  borderTopColor: '#000',
                  borderRadius: '50%',
                  animation: 'spin 0.6s linear infinite'
                }} />
                <span>Creating Workspace...</span>
              </>
            ) : (
              <>
                <span>Create Account</span>
                <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>
                  arrow_forward
                </span>
              </>
            )}
          </button>
        </form>

        {/* Footer */}
        <div className="auth-footer" style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center' }}>
          <div>
            <span>Already have an account? </span>
            <Link to="/login" className="auth-link">
              Sign In
            </Link>
          </div>
          <div style={{ marginTop: '4px' }}>
            <Link
              to="/try"
              style={{
                fontSize: '12px',
                color: '#38bdf8',
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                opacity: 0.9,
              }}
            >
              <span>Explore Athena in Guest Mode</span>
              <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>
                arrow_forward
              </span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
