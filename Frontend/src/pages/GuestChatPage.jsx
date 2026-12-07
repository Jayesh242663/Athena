import { useState, useRef, useEffect, lazy, Suspense } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import PromptBar from '../components/PromptBar'
import MarkdownRenderer from '../components/MarkdownRenderer'
import AthenaLogo from '../components/AthenaLogo'
import ChartEngine from '../components/ChartEngine'
import GuestQuotaBar from '../components/GuestQuotaBar'
import { ALL_MODES } from '../config/domainModes'

import { getDeviceFingerprint } from '../utils/deviceFingerprint'
import { apiUrl } from '../utils/apiClient'

const WaveParticles = lazy(() => import('../components/WaveParticles.jsx'))

function getGreeting() {
  const hours = new Date().getHours()
  if (hours >= 5 && hours < 12) return 'Good morning'
  if (hours >= 12 && hours < 17) return 'Good afternoon'
  if (hours >= 17 && hours < 22) return 'Good evening'
  return 'Good night'
}

export default function GuestChatPage() {
  const navigate = useNavigate()
  const [greeting, setGreeting] = useState(getGreeting())

  // Device fingerprint
  const fingerprintRef = useRef(getDeviceFingerprint())

  // Session & Quota state (restored from localStorage if available)
  const [sessionToken, setSessionToken] = useState(() => {
    try {
      return localStorage.getItem('athena_guest_token') || null
    } catch (e) {
      return null
    }
  })
  const [sessionLimits, setSessionLimits] = useState({
    max_documents: 5,
    max_questions: 10,
    ttl_seconds: 1800,
  })
  const [questionsAsked, setQuestionsAsked] = useState(() => {
    try {
      return parseInt(localStorage.getItem('athena_guest_questions_asked') || '0', 10)
    } catch (e) {
      return 0
    }
  })
  const [documentsUploaded, setDocumentsUploaded] = useState(() => {
    try {
      return parseInt(localStorage.getItem('athena_guest_documents_uploaded') || '0', 10)
    } catch (e) {
      return 0
    }
  })
  const [expiresInSeconds, setExpiresInSeconds] = useState(1800)
  const [isLocked, setIsLocked] = useState(false)

  // Chat & UI state (restored from localStorage across refreshes)
  const [messages, setMessages] = useState(() => {
    try {
      const saved = localStorage.getItem('athena_guest_messages')
      return saved ? JSON.parse(saved) : []
    } catch (e) {
      return []
    }
  })
  const [completedAnimations, setCompletedAnimations] = useState({})
  const [inputQuery, setInputQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [responseMode, setResponseMode] = useState('quick')
  const [showQuotaModal, setShowQuotaModal] = useState(false)
  const [copiedState, setCopiedState] = useState({})
  const [expandedCharts, setExpandedCharts] = useState({})
  const chatBottomRef = useRef(null)

  // Continuously synchronize greeting
  useEffect(() => {
    setGreeting(getGreeting())
    const timer = setInterval(() => setGreeting(getGreeting()), 30000)
    return () => clearInterval(timer)
  }, [])

  // Sync messages & counters to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('athena_guest_messages', JSON.stringify(messages))
      localStorage.setItem('athena_guest_questions_asked', String(questionsAsked))
      localStorage.setItem('athena_guest_documents_uploaded', String(documentsUploaded))
      if (sessionToken) {
        localStorage.setItem('athena_guest_token', sessionToken)
      }
    } catch (e) {}
  }, [messages, questionsAsked, documentsUploaded, sessionToken])

  // 1. Initialize or Reconnect to Guest Session on mount
  useEffect(() => {
    let isMounted = true

    try {
      localStorage.setItem('athena_has_visited', 'true')
    } catch (e) {}

    const initSession = async () => {
      try {
        const headers = {
          'X-Guest-Fingerprint': fingerprintRef.current,
        }
        const savedToken = localStorage.getItem('athena_guest_token')
        if (savedToken) {
          headers['X-Guest-Token'] = savedToken
        }

        const res = await fetch(apiUrl('/api/guest/session'), {
          method: 'POST',
          headers,
        })

        if (res && res.ok) {
          const data = await res.json()
          if (isMounted) {
            setSessionToken(data.session_token)
            localStorage.setItem('athena_guest_token', data.session_token)

            const serverQuestions = Number(data.questions_asked || 0)
            const qCount = Math.max(serverQuestions, questionsAsked)
            setQuestionsAsked(qCount)
            localStorage.setItem('athena_guest_questions_asked', String(qCount))

            const dCount = Math.max(Number(data.documents_uploaded || 0), documentsUploaded)
            setDocumentsUploaded(dCount)

            const maxQ = data.limits?.max_questions || 10
            if (data.is_locked || serverQuestions >= maxQ || qCount >= maxQ) {
              setIsLocked(true)
              setShowQuotaModal(true)
            }

            if (data.limits) {
              setSessionLimits(data.limits)
              setExpiresInSeconds(data.limits.ttl_seconds || 1800)
            }
          }
        }
      } catch (err) {
        console.error('Failed to initialize guest session:', err)
      }
    }

    initSession()

    return () => {
      isMounted = false
    }
  }, [])

  // 2. Countdown timer for session expiration
  useEffect(() => {
    const timer = setInterval(() => {
      setExpiresInSeconds((prev) => Math.max(0, prev - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  // Auto-scroll to bottom of chat
  useEffect(() => {
    if (messages.length > 0) {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages, loading])

  // Handle sending query
  const handleSendMessage = async (queryText) => {
    if (!queryText || !queryText.trim() || loading || !sessionToken) return

    if (isLocked || questionsAsked >= sessionLimits.max_questions) {
      setIsLocked(true)
      setShowQuotaModal(true)
      return
    }

    const userMessage = {
      id: Date.now() + '-user',
      role: 'user',
      content: queryText,
      mode: responseMode,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }

    setInputQuery('')
    setLoading(true)
    setMessages((prev) => [...prev, userMessage])

    try {
      const historyPayload = messages.slice(-6).map((m) => ({ role: m.role, content: m.content }))

      const headers = {
        'Content-Type': 'application/json',
        'X-Guest-Token': sessionToken,
        'X-Guest-Fingerprint': fingerprintRef.current,
      }

      const res = await fetch(apiUrl('/api/guest/query'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          query: queryText,
          mode: responseMode,
          history: historyPayload,
          guest_token: sessionToken,
        }),
      })

      if (res && res.ok) {
        const data = await res.json()
        if (data.quota_exceeded) {
          setIsLocked(true)
          setShowQuotaModal(true)
        }

        setQuestionsAsked((prev) => {
          const next = prev + 1
          if (next >= sessionLimits.max_questions) {
            setIsLocked(true)
            setTimeout(() => setShowQuotaModal(true), 800)
          }
          return next
        })

        const botMessage = {
          id: Date.now() + '-bot',
          role: 'assistant',
          content: data.answer,
          mode: data.mode || responseMode,
          modeLabel: data.mode_label || (ALL_MODES[responseMode]?.name || 'Analysis'),
          evidence: data.evidence || [],
          subgraph: data.subgraph || { nodes: [], edges: [] },
          chart: data.chart || null,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          isNew: true,
        }
        setMessages((prev) => [...prev, botMessage])
      } else {
        const errData = await res.json().catch(() => ({}))
        if (res?.status === 429 || errData.quota_exceeded) {
          setIsLocked(true)
          setShowQuotaModal(true)
        }
        const errorBotMessage = {
          id: Date.now() + '-bot-err',
          role: 'assistant',
          content: `⚠️ ${errData.detail || errData.answer || 'Failed to generate response. Please verify backend connection.'}`,
          evidence: [],
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        }
        setMessages((prev) => [...prev, errorBotMessage])
      }
    } catch (e) {
      console.error('Guest query error:', e)
    } finally {
      setLoading(false)
    }
  }

  const handleCopyResponse = (msgId, text, type) => {
    if (!text) return
    navigator.clipboard.writeText(text).then(() => {
      setCopiedState((prev) => ({ ...prev, [msgId]: type }))
      setTimeout(() => {
        setCopiedState((prev) => ({ ...prev, [msgId]: null }))
      }, 2000)
    }).catch((err) => {
      console.error('Copy error:', err)
    })
  }

  return (
    <div
      style={{
        position: 'relative',
        flex: 1,
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        background: '#171717',
        color: 'var(--color-text)',
        transition: 'background-color 0.6s cubic-bezier(0.23, 1, 0.32, 1)',
      }}
    >
      {/* Dynamic WaveParticles Background (Identical to HomePage) */}
      <Suspense fallback={null}>
        <WaveParticles isTemporaryChat={false} />
      </Suspense>

      {/* Persistent Guest Quota Bar at the top */}
      <GuestQuotaBar
        questionsAsked={questionsAsked}
        maxQuestions={sessionLimits.max_questions}
        documentsUploaded={documentsUploaded}
        maxDocuments={sessionLimits.max_documents}
        expiresInSeconds={expiresInSeconds}
        onSignUpClick={() => navigate('/signup')}
      />

      {messages.length === 0 ? (
        /* ══ HERO DASHBOARD LANDING VIEW (IDENTICAL TO HOMEPAGE) ══ */
        <main
          style={{
            position: 'relative',
            zIndex: 1,
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px 32px 140px',
            minHeight: 'calc(100vh - 40px)',
            width: '100%',
            maxWidth: '1200px',
            margin: '0 auto',
          }}
        >
          {/* Top Auth Navigation Action Pill */}
          <div style={{ position: 'absolute', top: '16px', right: '32px', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Link
              to="/login"
              style={{
                padding: '5px 14px',
                borderRadius: 'var(--radius-full, 9999px)',
                fontSize: '11.5px',
                fontFamily: "'JetBrains Mono', monospace",
                fontWeight: 500,
                background: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid var(--border-mid, #2e2e2e)',
                color: 'var(--color-secondary, #a1a1a1)',
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                backdropFilter: 'blur(10px)',
                WebkitBackdropFilter: 'blur(10px)',
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = 'var(--color-primary, #ededed)'
                e.currentTarget.style.borderColor = 'var(--border-bright, #3e3e3e)'
                e.currentTarget.style.background = 'rgba(255, 255, 255, 0.07)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = 'var(--color-secondary, #a1a1a1)'
                e.currentTarget.style.borderColor = 'var(--border-mid, #2e2e2e)'
                e.currentTarget.style.background = 'rgba(255, 255, 255, 0.04)'
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>
                login
              </span>
              <span>Sign In</span>
            </Link>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '16px',
              textAlign: 'center',
              marginBottom: '40px',
              transition: 'gap 0.35s cubic-bezier(0.23, 1, 0.32, 1)',
            }}
          >
            <AthenaLogo variant="full" size={104} />
            <h2
              style={{
                fontSize: '36px',
                fontWeight: 600,
                color: '#ffffff',
                letterSpacing: '-0.02em',
                marginTop: '8px',
                animation: 'heroCrossFade 0.35s cubic-bezier(0.23, 1, 0.32, 1)',
              }}
            >
              {greeting}, Guest
            </h2>
            <p
              style={{
                fontSize: '15px',
                color: '#999999',
                maxWidth: '580px',
                margin: '0 auto',
                lineHeight: 1.5,
                animation: 'heroCrossFade 0.35s cubic-bezier(0.23, 1, 0.32, 1)',
              }}
            >
              Ask a question to query your ingested documents or synthesize knowledge graph pathways.
            </p>
          </div>
        </main>
      ) : (
        /* ══ ACTIVE CHAT WINDOW VIEW (IDENTICAL TO HOMEPAGE) ══ */
        <main
          style={{
            position: 'relative',
            zIndex: 1,
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            padding: '20px 24px 170px',
            width: '100%',
            maxWidth: '960px',
            margin: '0 auto',
          }}
        >
          {/* Messages List Stream */}
          <div
            style={{
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            {messages.map((msg) => {
              const isUser = msg.role === 'user'

              return (
                <div
                  key={msg.id}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: isUser ? 'flex-end' : 'flex-start',
                    width: '100%',
                  }}
                >
                  {/* Message Bubble Card (Identical glass styling) */}
                  <div
                    className={isUser ? 'prompt-glass' : 'liquid-glass glass-bevel'}
                    style={{
                      padding: '12px 16px',
                      borderRadius: isUser ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                      maxWidth: '90%',
                      width: isUser ? 'auto' : '100%',
                      background: isUser ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.025)',
                      border: isUser ? '1px solid rgba(255,255,255,0.15)' : '1px solid rgba(255,255,255,0.09)',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                    }}
                  >
                    {isUser ? (
                      <p
                        style={{
                          color: '#ffffff',
                          fontSize: '14px',
                          lineHeight: 1.7,
                          fontWeight: 300,
                          whiteSpace: 'pre-wrap',
                          margin: 0,
                        }}
                      >
                        {msg.content}
                      </p>
                    ) : (
                      <>
                        <MarkdownRenderer
                          content={msg.content}
                          animate={Boolean(msg.isNew && !completedAnimations[msg.id])}
                          onAnimationComplete={() => {
                            setCompletedAnimations(prev => ({ ...prev, [msg.id]: true }))
                          }}
                          onLineRevealed={() => {
                            chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' })
                          }}
                        />
                        {msg.chart && (!msg.isNew || completedAnimations[msg.id]) && (
                          <div style={{ marginTop: '14px', width: '100%', animation: 'lineRevealEntrance 0.35s ease-out' }}>
                            <ChartEngine
                              chartData={msg.chart}
                              compactMode={!expandedCharts[msg.id]}
                              docId={msg.id}
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Response Action Bar - Copy & Chart Toggle Icons (Identical to HomePage) */}
                  {!isUser && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        marginTop: '4px',
                        paddingLeft: '2px',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => handleCopyResponse(msg.id, msg.content, 'full')}
                        title={copiedState[msg.id] === 'full' ? 'Copied!' : 'Copy response'}
                        aria-label="Copy response"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          borderRadius: '6px',
                          padding: '5px',
                          color: copiedState[msg.id] === 'full' ? '#34d399' : 'rgba(255, 255, 255, 0.4)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          transition: 'color 0.15s ease, background-color 0.15s ease',
                        }}
                        onMouseEnter={(e) => {
                          if (copiedState[msg.id] !== 'full') {
                            e.currentTarget.style.color = 'rgba(255, 255, 255, 0.85)'
                            e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)'
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (copiedState[msg.id] !== 'full') {
                            e.currentTarget.style.color = 'rgba(255, 255, 255, 0.4)'
                            e.currentTarget.style.backgroundColor = 'transparent'
                          }
                        }}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>
                          {copiedState[msg.id] === 'full' ? 'check' : 'content_copy'}
                        </span>
                      </button>

                      {msg.chart && (
                        <button
                          type="button"
                          onClick={() => setExpandedCharts((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))}
                          title={expandedCharts[msg.id] ? 'Compact chart view' : 'Expand chart view'}
                          aria-label="Toggle chart size"
                          style={{
                            background: 'transparent',
                            border: 'none',
                            borderRadius: '6px',
                            padding: '5px',
                            color: expandedCharts[msg.id] ? '#ededed' : '#a1a1a1',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            transition: 'color 0.15s ease, background-color 0.15s ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.color = '#ffffff'
                            e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)'
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.color = expandedCharts[msg.id] ? '#ededed' : '#a1a1a1'
                            e.currentTarget.style.backgroundColor = 'transparent'
                          }}
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>
                            {expandedCharts[msg.id] ? 'close_fullscreen' : 'open_in_full'}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )
            })}

            {/* Thinking / Loading Bubble Indicator */}
            {loading && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 16px' }}>
                <AthenaLogo size={22} />
                <div
                  className="liquid-glass glass-bevel"
                  style={{
                    padding: '10px 16px',
                    borderRadius: '16px',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <div className="dancing-dots-container" aria-label="Thinking...">
                    <span className="dancing-dot" style={{ animationDelay: '0ms' }} />
                    <span className="dancing-dot" style={{ animationDelay: '180ms' }} />
                    <span className="dancing-dot" style={{ animationDelay: '360ms' }} />
                  </div>
                </div>
              </div>
            )}

            <div ref={chatBottomRef} />
          </div>
        </main>
      )}

      {/* ══ BOTTOM FROSTED BLUR SHIELD UNDER PROMPT BAR (IDENTICAL TO HOMEPAGE) ══ */}
      <div
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          height: '140px',
          pointerEvents: 'none',
          zIndex: 40,
          background: 'linear-gradient(to bottom, rgba(23,23,23,0) 0%, rgba(23,23,23,0.55) 40%, rgba(23,23,23,0.92) 80%, rgba(23,23,23,0.98) 100%)',
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
          maskImage: 'linear-gradient(to bottom, transparent 0%, black 40%, black 100%)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 40%, black 100%)',
        }}
      />

      {/* ══ PERSISTENT ANCHORED PROMPT BAR (SAME SPOT IN HERO & CHAT) ══ */}
      <div
        style={{
          position: 'fixed',
          bottom: '20px',
          left: 0,
          right: 0,
          display: 'flex',
          justifyContent: 'center',
          padding: '0 24px',
          zIndex: 50,
          pointerEvents: 'none',
        }}
      >
        <div style={{ width: '100%', maxWidth: '960px', pointerEvents: 'auto' }}>
          <PromptBar
            placeholder={
              (isLocked || questionsAsked >= sessionLimits.max_questions)
                ? 'Question limit reached in Guest Mode. Please sign up to continue.'
                : (messages.length === 0 ? 'Ask Athena anything or query your local knowledge base...' : 'Ask a follow-up question...')
            }
            onSubmit={handleSendMessage}
            value={inputQuery}
            onChange={setInputQuery}
            loading={loading}
            disabled={loading || isLocked || questionsAsked >= sessionLimits.max_questions}
            mode={responseMode}
            onModeChange={setResponseMode}
            isGuest={true}
            guestToken={sessionToken}
            guestFingerprint={fingerprintRef.current}
            onGuestUploadSuccess={() => {
              setDocumentsUploaded((prev) => prev + 1)
            }}
          />
        </div>
      </div>

      {/* Quota Exhausted Modal (Restyled to Athena Flat Dark Monochromatic System) */}
      {showQuotaModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.75)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px',
            animation: 'fadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          <div
            className="modal-flat"
            style={{
              maxWidth: '460px',
              width: '100%',
              background: 'var(--bg-surface, #1c1c1c)',
              border: '1px solid var(--border-bright, #3e3e3e)',
              borderRadius: 'var(--radius-lg, 12px)',
              padding: '28px 24px',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.9), 0 0 0 1px rgba(255, 255, 255, 0.05)',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
              position: 'relative',
            }}
          >
            {/* Athena Monochromatic Badge Icon */}
            <div
              style={{
                width: '52px',
                height: '52px',
                borderRadius: '12px',
                background: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid var(--border-mid, #2e2e2e)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto',
              }}
            >
              <AthenaLogo size={28} />
            </div>

            {/* Title & Status */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
              <div
                className="pill-badge"
                style={{
                  background: 'rgba(239, 68, 68, 0.1)',
                  borderColor: 'rgba(239, 68, 68, 0.3)',
                  color: '#f87171',
                }}
              >
                <span
                  style={{
                    width: '6px',
                    height: '6px',
                    borderRadius: '50%',
                    backgroundColor: 'var(--status-error, #EF4444)',
                  }}
                />
                <span>Quota Limit Reached</span>
              </div>
              <h3
                style={{
                  fontFamily: "'Inter', sans-serif",
                  fontSize: '18px',
                  fontWeight: 600,
                  color: 'var(--color-primary, #ededed)',
                  letterSpacing: '-0.02em',
                  margin: 0,
                }}
              >
                You Have Reached the Free Limit
              </h3>
            </div>

            {/* Subtitle */}
            <p
              style={{
                fontSize: '13px',
                color: 'var(--color-secondary, #a1a1a1)',
                lineHeight: 1.5,
                margin: 0,
              }}
            >
              You've reached the <strong>10 free preview questions</strong> allowed in Guest Mode. Create a free account to unlock your permanent workspace.
            </p>

            {/* Operational Quota Ledger Bar */}
            <div
              style={{
                background: 'var(--bg-deep, #121212)',
                border: '1px solid var(--border-subtle, #242424)',
                borderRadius: 'var(--radius-sm, 6px)',
                padding: '10px 14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '11px',
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span className="material-symbols-outlined" style={{ fontSize: '14px', color: 'var(--status-error, #EF4444)' }}>
                  chat_bubble
                </span>
                <span style={{ color: 'var(--color-muted, #666666)' }}>Usage:</span>
                <span style={{ fontWeight: 600, color: 'var(--status-error, #EF4444)' }}>10/10 Questions</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <span className="material-symbols-outlined" style={{ fontSize: '14px', color: 'var(--color-muted, #666666)' }}>
                  lock
                </span>
                <span style={{ color: 'var(--color-secondary, #a1a1a1)' }}>Device Locked</span>
              </div>
            </div>

            {/* Value checklist */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                textAlign: 'left',
                background: 'rgba(255, 255, 255, 0.02)',
                padding: '12px 14px',
                borderRadius: 'var(--radius-sm, 6px)',
                border: '1px solid var(--border-subtle, #242424)',
              }}
            >
              <div
                style={{
                  fontSize: '10px',
                  fontWeight: 600,
                  fontFamily: "'JetBrains Mono', monospace",
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  color: 'var(--color-muted, #666666)',
                  marginBottom: '2px',
                }}
              >
                Included in Free Account:
              </div>
              {[
                'Unlimited Graph-RAG queries & analysis',
                'Persistent cloud storage & chat history',
                'Interactive 3D knowledge graph visualizer',
                'Custom AI personalities & domain reasoning',
              ].map((perk, i) => (
                <div
                  key={i}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '12px',
                    color: 'var(--color-primary, #ededed)',
                  }}
                >
                  <span
                    className="material-symbols-outlined"
                    style={{ fontSize: '14px', color: 'var(--status-success, #ededed)', flexShrink: 0 }}
                  >
                    check
                  </span>
                  <span>{perk}</span>
                </div>
              ))}
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => navigate('/login')}
                style={{
                  flex: 1,
                  height: '38px',
                  background: 'transparent',
                  border: '1px solid var(--border-mid, #2e2e2e)',
                  borderRadius: 'var(--radius-sm, 6px)',
                  color: 'var(--color-secondary, #a1a1a1)',
                  fontFamily: "'Inter', sans-serif",
                  fontSize: '12.5px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--bg-elevated, #242424)'
                  e.currentTarget.style.borderColor = 'var(--border-bright, #3e3e3e)'
                  e.currentTarget.style.color = 'var(--color-primary, #ededed)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent'
                  e.currentTarget.style.borderColor = 'var(--border-mid, #2e2e2e)'
                  e.currentTarget.style.color = 'var(--color-secondary, #a1a1a1)'
                }}
              >
                Sign In
              </button>

              <button
                type="button"
                className="auth-btn-primary"
                onClick={() => navigate('/signup')}
                style={{
                  flex: 1.5,
                  margin: 0,
                  height: '38px',
                  borderRadius: 'var(--radius-sm, 6px)',
                }}
              >
                <span>Create Free Account</span>
                <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>
                  arrow_forward
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
