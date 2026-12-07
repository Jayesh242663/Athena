import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import AthenaLogo from '../components/AthenaLogo'
import InteractiveDottedGrid from '../components/InteractiveDottedGrid'

export default function ResetPasswordPage() {
  const { resetPassword, updatePassword, isPasswordRecovery, session } = useAuth()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()

  const isUpdateMode = isPasswordRecovery || (searchParams.get('mode') === 'update' && Boolean(session))

  const [email, setEmail] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [passwordUpdated, setPasswordUpdated] = useState(false)

  const handleReset = async (e) => {
    e.preventDefault()
    setErrorMsg('')

    if (!email.trim()) {
      setErrorMsg('Please enter your account email address.')
      return
    }

    try {
      setLoading(true)
      await resetPassword({ email: email.trim() })
      setSubmitted(true)
    } catch (err) {
      console.error('Password reset error:', err)
      setErrorMsg(err.message || 'Failed to send reset email. Please verify the address.')
    } finally {
      setLoading(false)
    }
  }

  const handleUpdatePassword = async (e) => {
    e.preventDefault()
    setErrorMsg('')

    if (newPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters long.')
      return
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Passwords do not match.')
      return
    }

    try {
      setLoading(true)
      await updatePassword({ password: newPassword })
      setPasswordUpdated(true)
      setTimeout(() => navigate('/login', { replace: true }), 1500)
    } catch (err) {
      console.error('Password update error:', err)
      setErrorMsg(err.message || 'Failed to update password. The recovery link may have expired.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-page">
      <InteractiveDottedGrid />

      <div className="auth-card">
        {/* Header */}
        <div className="auth-card-header">
          <div className="auth-brand-badge">
            <AthenaLogo variant="mark" size={16} />
            <span className="auth-brand-text">ATHENA</span>
          </div>
          <h1 className="auth-card-title">{isUpdateMode ? 'Set New Password' : 'Reset Password'}</h1>
          <p className="auth-card-subtitle">
            {isUpdateMode
              ? 'Choose a strong new password for your account'
              : 'Enter your email to receive recovery instructions'}
          </p>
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

        {isUpdateMode ? (
          passwordUpdated ? (
            <div style={{ textAlign: 'center', padding: '6px 0' }}>
              <div className="auth-success-banner" style={{ textAlign: 'left' }}>
                <span className="material-symbols-outlined" style={{ fontSize: '18px', flexShrink: 0 }}>
                  check_circle
                </span>
                <div>
                  <strong>Password updated:</strong> Redirecting you to sign in...
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={handleUpdatePassword} noValidate>
              <div className="auth-field">
                <div className="auth-field-header">
                  <label htmlFor="new-password" className="auth-label">
                    New Password
                  </label>
                </div>
                <div className="auth-input-wrapper">
                  <span className="material-symbols-outlined auth-input-icon-left">lock</span>
                  <input
                    id="new-password"
                    type="password"
                    className="auth-input"
                    placeholder="Minimum 8 characters"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                    disabled={loading}
                  />
                </div>
              </div>

              <div className="auth-field">
                <div className="auth-field-header">
                  <label htmlFor="confirm-new-password" className="auth-label">
                    Confirm New Password
                  </label>
                </div>
                <div className="auth-input-wrapper">
                  <span className="material-symbols-outlined auth-input-icon-left">lock_reset</span>
                  <input
                    id="confirm-new-password"
                    type="password"
                    className="auth-input"
                    placeholder="Re-enter new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                    disabled={loading}
                  />
                </div>
              </div>

              <button type="submit" className="auth-btn-primary" disabled={loading}>
                {loading ? 'Updating Password...' : 'Update Password'}
              </button>
            </form>
          )
        ) : submitted ? (
          <div style={{ textAlign: 'center', padding: '6px 0' }}>
            <div className="auth-success-banner" style={{ textAlign: 'left' }}>
              <span className="material-symbols-outlined" style={{ fontSize: '18px', flexShrink: 0 }}>
                mark_email_read
              </span>
              <div>
                <strong>Recovery link dispatched:</strong> Instructions sent to{' '}
                <span style={{ color: '#fff', fontWeight: 600 }}>{email}</span>. Check your inbox and spam folder.
              </div>
            </div>

            <Link
              to="/login"
              className="auth-btn-primary"
              style={{ textDecoration: 'none', marginTop: '14px', display: 'inline-flex' }}
            >
              Return to Sign In
            </Link>
          </div>
        ) : (
          <form onSubmit={handleReset} noValidate>
            <div className="auth-field">
              <div className="auth-field-header">
                <label htmlFor="reset-email" className="auth-label">
                  Account Email Address
                </label>
              </div>
              <div className="auth-input-wrapper">
                <span className="material-symbols-outlined auth-input-icon-left">
                  mail
                </span>
                <input
                  id="reset-email"
                  type="email"
                  className="auth-input"
                  placeholder="name@organization.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                  disabled={loading}
                />
              </div>
            </div>

            <button
              type="submit"
              className="auth-btn-primary"
              disabled={loading}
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
                  <span>Sending Link...</span>
                </>
              ) : (
                <>
                  <span>Send Recovery Link</span>
                  <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>
                    send
                  </span>
                </>
              )}
            </button>
          </form>
        )}

        {/* Footer */}
        <div className="auth-footer">
          <span>Remember your password?</span>
          <Link to="/login" className="auth-link">
            Back to Sign In
          </Link>
        </div>
      </div>
    </div>
  )
}
