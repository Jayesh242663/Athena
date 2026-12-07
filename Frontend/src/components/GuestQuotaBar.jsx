import React from 'react'

export default function GuestQuotaBar({
  questionsAsked = 0,
  maxQuestions = 10,
  documentsUploaded = 0,
  maxDocuments = 5,
  expiresInSeconds = 1800,
  onSignUpClick,
}) {
  const remainingQuestions = Math.max(0, maxQuestions - questionsAsked)
  const isQuestionLimitHit = remainingQuestions === 0
  const isQuestionLimitNear = remainingQuestions <= 3 && !isQuestionLimitHit

  const formatTime = (secs) => {
    if (!secs || secs < 0) return '00:00'
    const m = Math.floor(secs / 60)
    const s = secs % 60
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  }

  const questionProgress = Math.min(100, Math.round((questionsAsked / maxQuestions) * 100))

  return (
    <div
      style={{
        width: '100%',
        padding: '7px 24px',
        background: 'rgba(20, 20, 20, 0.85)',
        borderBottom: '1px solid var(--border-subtle, #242424)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        fontSize: '11px',
        fontFamily: "'JetBrains Mono', monospace",
        color: 'var(--color-secondary, #a1a1a1)',
        gap: '16px',
        flexWrap: 'wrap',
        position: 'sticky',
        top: 0,
        zIndex: 50,
      }}
    >
      {/* Left: Operational Badges */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
        {/* Athena Monochromatic Mode Badge */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '3px 8px',
            background: 'rgba(255, 255, 255, 0.05)',
            border: '1px solid var(--border-mid, #2e2e2e)',
            borderRadius: '4px',
            color: 'var(--color-primary, #ededed)',
            fontSize: '10.5px',
            fontWeight: 600,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
          }}
        >
          <span
            style={{
              width: '5px',
              height: '5px',
              borderRadius: '50%',
              backgroundColor: isQuestionLimitHit ? 'var(--status-error, #EF4444)' : 'var(--color-primary, #ededed)',
              boxShadow: isQuestionLimitHit ? '0 0 6px rgba(239, 68, 68, 0.6)' : 'none',
            }}
          />
          <span>GUEST MODE</span>
        </div>

        {/* Questions Counter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span
            className="material-symbols-outlined"
            style={{
              fontSize: '14px',
              color: isQuestionLimitHit
                ? 'var(--status-error, #EF4444)'
                : isQuestionLimitNear
                ? 'var(--status-warning, #F59E0B)'
                : 'var(--color-muted, #666666)',
            }}
          >
            chat_bubble
          </span>
          <span style={{ color: 'var(--color-muted, #666666)' }}>Questions:</span>
          <span
            style={{
              fontWeight: 600,
              color: isQuestionLimitHit
                ? 'var(--status-error, #EF4444)'
                : isQuestionLimitNear
                ? 'var(--status-warning, #F59E0B)'
                : 'var(--color-primary, #ededed)',
            }}
          >
            {questionsAsked}/{maxQuestions}
          </span>

          {/* Clean Micro Progress Bar */}
          <div
            style={{
              width: '42px',
              height: '3px',
              backgroundColor: 'rgba(255, 255, 255, 0.06)',
              borderRadius: '2px',
              overflow: 'hidden',
              marginLeft: '2px',
            }}
          >
            <div
              style={{
                width: `${questionProgress}%`,
                height: '100%',
                backgroundColor: isQuestionLimitHit
                  ? 'var(--status-error, #EF4444)'
                  : isQuestionLimitNear
                  ? 'var(--status-warning, #F59E0B)'
                  : 'var(--color-primary, #ededed)',
                transition: 'width 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            />
          </div>
        </div>

        {/* Documents Counter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span className="material-symbols-outlined" style={{ fontSize: '14px', color: 'var(--color-muted, #666666)' }}>
            description
          </span>
          <span style={{ color: 'var(--color-muted, #666666)' }}>Docs:</span>
          <span style={{ fontWeight: 600, color: 'var(--color-primary, #ededed)' }}>
            {documentsUploaded}/{maxDocuments}
          </span>
        </div>

        {/* TTL Timer */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
          <span className="material-symbols-outlined" style={{ fontSize: '14px', color: 'var(--color-muted, #666666)' }}>
            schedule
          </span>
          <span style={{ color: 'var(--color-muted, #666666)' }}>Session:</span>
          <span
            style={{
              fontWeight: 500,
              color: expiresInSeconds < 300 ? 'var(--status-warning, #F59E0B)' : 'var(--color-secondary, #a1a1a1)',
            }}
          >
            {formatTime(expiresInSeconds)}
          </span>
        </div>
      </div>

      {/* Right: Sign Up Call to Action */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        {isQuestionLimitHit && (
          <span
            style={{
              color: 'var(--status-error, #EF4444)',
              fontWeight: 600,
              fontSize: '10.5px',
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
            }}
          >
            Limit Reached
          </span>
        )}

        <button
          type="button"
          onClick={onSignUpClick}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '4px 12px',
            background: isQuestionLimitHit
              ? 'var(--color-primary, #ededed)'
              : 'rgba(255, 255, 255, 0.08)',
            border: isQuestionLimitHit
              ? '1px solid #ededed'
              : '1px solid var(--border-bright, #3e3e3e)',
            borderRadius: '4px',
            color: isQuestionLimitHit ? '#0c0c0c' : 'var(--color-primary, #ededed)',
            fontWeight: 600,
            fontSize: '11px',
            fontFamily: "'Inter', sans-serif",
            letterSpacing: '0.02em',
            cursor: 'pointer',
            transition: 'background 0.15s ease, border-color 0.15s ease, color 0.15s ease',
          }}
          onMouseEnter={(e) => {
            if (!isQuestionLimitHit) {
              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.14)'
              e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.3)'
            }
          }}
          onMouseLeave={(e) => {
            if (!isQuestionLimitHit) {
              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)'
              e.currentTarget.style.borderColor = 'var(--border-bright, #3e3e3e)'
            }
          }}
        >
          <span>Unlock Full Access</span>
          <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>
            arrow_forward
          </span>
        </button>
      </div>
    </div>
  )
}
