import { useState, useRef, useEffect, lazy, Suspense } from 'react'
import PromptBar from '../components/PromptBar'
import MarkdownRenderer from '../components/MarkdownRenderer'
import AthenaLogo from '../components/AthenaLogo'
import ChartEngine from '../components/ChartEngine'
import { ALL_MODES, getModesForDomains, getStoredUserDomains } from '../config/domainModes'
import { useAuth } from '../context/AuthContext'
import { DEFAULT_CONFIG } from '../components/ResponseCustomizer'
import { apiUrl } from '../utils/apiClient'


const WaveParticles = lazy(() => import('../components/WaveParticles.jsx'))

function getGreeting() {
  const hours = new Date().getHours()
  if (hours >= 5 && hours < 12) return 'Good morning'
  if (hours >= 12 && hours < 17) return 'Good afternoon'
  if (hours >= 17 && hours < 22) return 'Good evening'
  return 'Good night'
}

function generateChatTitle(query, answerText = '') {
  if (!query) return 'New Chat'
  // Clean prompt string
  let clean = query
    .replace(/@[^\s]+/g, '')
    .replace(/^(what is|can you|how to|tell me|explain|which|show|give me|do|is there)\s+/i, '')
    .trim()

  if (!clean) clean = query.slice(0, 30)
  if (clean.length > 32) clean = clean.slice(0, 32) + '...'
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

function stripMarkdown(md) {
  if (!md) return ''
  return md
    .replace(/```[\s\S]*?```/g, m => m.replace(/```[a-z]*/gi, '').trim())
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#+\s+/gm, '')
    .replace(/^>\s+/gm, '')
    .replace(/^[\-\*]\s+/gm, '')
    .replace(/^\d+\.\s+/gm, '')
    .trim()
}

export default function HomePage({
  activeSessionId = null,
  activeProjectId = null,
  sessions = [],
  onSaveSession,
  onNewChat,
  isTemporaryChat = false,
  temporaryMessages = [],
  onToggleTemporaryChat,
}) {
  const { session, user } = useAuth()
  const [greeting, setGreeting] = useState(getGreeting())
  const [loading, setLoading] = useState(false)
  const [inputQuery, setInputQuery] = useState('')
  const [responseMode, setResponseMode] = useState('quick')
  const [expandedSources, setExpandedSources] = useState({})
  const [expandedCharts, setExpandedCharts] = useState({})
  const [copiedState, setCopiedState] = useState({})
  const [completedAnimations, setCompletedAnimations] = useState({})
  const [ratingsState, setRatingsState] = useState({}) // { [msgId]: { rating: 1 | -1, feedback: '', showFeedback: false } }
  const chatBottomRef = useRef(null)

  // Response Customization State (Authenticated Only)
  const [responseConfig, setResponseConfig] = useState(() => {
    try {
      const saved = localStorage.getItem('athena_response_config')
      return saved ? { ...DEFAULT_CONFIG, ...JSON.parse(saved) } : DEFAULT_CONFIG
    } catch (e) {
      return DEFAULT_CONFIG
    }
  })

  // AI Personality / Persona Overlay State (Phase 3 / Feature 3 - Authenticated Only)
  const [personalities, setPersonalities] = useState([])
  const [activePersonality, setActivePersonality] = useState(() => {
    try {
      const saved = localStorage.getItem('athena_active_personality')
      return saved ? JSON.parse(saved) : null
    } catch (e) {
      return null
    }
  })

  // Listen for Persona and Response Config updates from Settings
  useEffect(() => {
    const handleSyncSettings = () => {
      try {
        const savedPersona = localStorage.getItem('athena_active_personality')
        setActivePersonality(savedPersona ? JSON.parse(savedPersona) : null)
      } catch (e) {}

      try {
        const savedConfig = localStorage.getItem('athena_response_config')
        if (savedConfig) setResponseConfig(prev => ({ ...prev, ...JSON.parse(savedConfig) }))
      } catch (e) {}
    }

    window.addEventListener('storage', handleSyncSettings)
    window.addEventListener('athena_personality_updated', handleSyncSettings)
    window.addEventListener('athena_response_config_updated', handleSyncSettings)

    return () => {
      window.removeEventListener('storage', handleSyncSettings)
      window.removeEventListener('athena_personality_updated', handleSyncSettings)
      window.removeEventListener('athena_response_config_updated', handleSyncSettings)
    }
  }, [])

  const fetchPersonalities = () => {
    const headers = { 'Content-Type': 'application/json' }
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`
    }
    fetch(apiUrl('/api/personalities'), { headers })
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (Array.isArray(data)) {
          setPersonalities(data)
          if (activePersonality) {
            const match = data.find(p => p.id === activePersonality.id)
            if (match) setActivePersonality(match)
          }
        }
      })
      .catch(err => console.error('Error loading personalities:', err))
  }

  useEffect(() => {
    fetchPersonalities()
  }, [session?.access_token])

  const handlePersonalityChange = (newPersona) => {
    setActivePersonality(newPersona)
    if (newPersona) {
      localStorage.setItem('athena_active_personality', JSON.stringify(newPersona))
    } else {
      localStorage.removeItem('athena_active_personality')
    }
  }

  // Synchronize responseConfig with Supabase user settings when authenticated
  useEffect(() => {
    if (session?.access_token) {
      fetch(apiUrl('/api/settings/response-config'), {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        }
      })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data?.response_config) {
          setResponseConfig(prev => ({ ...prev, ...data.response_config }))
          localStorage.setItem('athena_response_config', JSON.stringify(data.response_config))
        }
      })
      .catch(() => {})
    }
  }, [session?.access_token])

  const handleSaveDefaultResponseConfig = async (newConfig) => {
    try {
      localStorage.setItem('athena_response_config', JSON.stringify(newConfig))
      if (session?.access_token) {
        await fetch(apiUrl('/api/settings/response-config'), {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`
          },
          body: JSON.stringify(newConfig),
        }).catch(() => {})
      }
    } catch (e) {
      console.error('Failed to save default response config:', e)
    }
  }

  const getHeaders = () => {
    const headers = { 'Content-Type': 'application/json' }
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`
    }
    return headers
  }

  const handleCopyResponse = (msgId, text, type) => {
    if (!text) return
    navigator.clipboard.writeText(text).then(() => {
      setCopiedState(prev => ({ ...prev, [msgId]: type }))
      setTimeout(() => {
        setCopiedState(prev => ({ ...prev, [msgId]: null }))
      }, 2000)
    }).catch(err => {
      console.error('Copy error:', err)
    })
  }

  const handleDownloadResponse = (msgId, content) => {
    if (!content) return
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', `athena-response-${msgId || 'export'}.md`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)

    setCopiedState(prev => ({ ...prev, [msgId]: 'download' }))
    setTimeout(() => {
      setCopiedState(prev => ({ ...prev, [msgId]: null }))
    }, 2000)
  }

  const handleRateResponse = async (msg, ratingVal, feedbackText = '') => {
    const msgId = msg.id
    setRatingsState(prev => ({
      ...prev,
      [msgId]: {
        ...(prev[msgId] || {}),
        rating: ratingVal,
        feedback: feedbackText !== undefined ? feedbackText : (prev[msgId]?.feedback || ''),
        showFeedback: ratingVal === -1 && !feedbackText,
      }
    }))

    // Guest users run strictly client-side without DB persistence
    if (!session?.access_token) {
      return
    }

    try {
      await fetch(apiUrl('/api/performance/rate'), {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          message_id: msg.message_id || String(msg.id || msgId),
          rating: ratingVal,
          feedback: feedbackText || '',
        })
      })
    } catch (e) {
      console.error('Failed to submit rating:', e)
    }
  }

  // Continuously synchronize greeting with user local clock time
  useEffect(() => {
    setGreeting(getGreeting())
    const timer = setInterval(() => {
      setGreeting(getGreeting())
    }, 30000)
    return () => clearInterval(timer)
  }, [])

  // Auto-fill query when navigating from Graph Inspector "Ask Athena" button
  useEffect(() => {
    try {
      const graphQuery = sessionStorage.getItem('athena_graph_query')
      if (graphQuery) {
        setInputQuery(graphQuery)
        sessionStorage.removeItem('athena_graph_query')
      }
    } catch (e) {}
  }, [])

  // Find active session from props or use ephemeral temporary messages
  const activeSession = sessions.find(s => s.id === activeSessionId)
  const messages = isTemporaryChat
    ? temporaryMessages
    : (activeSession ? activeSession.messages || [] : [])

  useEffect(() => {
    if (activeSession && activeSession.mode) {
      setResponseMode(activeSession.mode)
    }
  }, [activeSessionId])

  useEffect(() => {
    if (messages.length > 0) {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages, loading])

  const handleSendMessage = async (queryText) => {
    if (!queryText || !queryText.trim() || loading) return

    const userMessage = {
      id: Date.now() + '-user',
      role: 'user',
      content: queryText,
      mode: responseMode,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }

    // Determine current messages & session ID
    const currentMessages = isTemporaryChat ? temporaryMessages : (activeSession ? activeSession.messages || [] : [])
    const isFirstPrompt = !isTemporaryChat && (!activeSession || currentMessages.length === 0)
    const sessionId = isTemporaryChat ? 'temporary-session' : (activeSession ? activeSession.id : 'session-' + Date.now())
    const currentTitle = isTemporaryChat ? 'Temporary Chat' : (activeSession ? activeSession.title : generateChatTitle(queryText))

    // Clear prompt input box immediately upon hitting Send
    setInputQuery('')
    setLoading(true)

    // Optimistically save user message into chat stream immediately
    onSaveSession?.({
      id: sessionId,
      title: currentTitle,
      messages: [...currentMessages, userMessage],
      mode: responseMode,
    })

    try {
      const historyPayload = currentMessages.slice(-6).map(m => ({ role: m.role, content: m.content }))

      const queryBody = {
        query: queryText,
        mode: responseMode,
        history: historyPayload,
        project_id: activeProjectId,
        is_temporary: isTemporaryChat,
        response_config: responseConfig,
        personality_id: activePersonality?.id || null,
      }

      const response = await fetch(apiUrl('/api/reason/query'), {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(queryBody),
      })

      if (response && response.ok) {
        const data = await response.json()
        const botMessage = {
          id: data.id || data.message_id || (Date.now() + '-bot'),
          message_id: data.message_id || null,
          metric_id: data.id || null,
          role: 'assistant',
          content: data.answer || '',
          mode: data.mode || responseMode,
          modeLabel: data.mode_label || (ALL_MODES[responseMode]?.name || 'Analysis'),
          evidence: data.evidence || [],
          subgraph: data.subgraph || { nodes: [], edges: [] },
          chart: data.chart || null,
          statistics: data.statistics || {},
          latency_ms: data.latency_ms || 0,
          model_info: data.model_info || null,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          isNew: true,
        }

        const newMessages = [...currentMessages, userMessage, botMessage]

        let finalTitle = currentTitle
        if (isFirstPrompt) {
          try {
            const titleRes = await fetch(apiUrl('/api/reason/title'), {
              method: 'POST',
              headers: getHeaders(),
              body: JSON.stringify({ query: queryText, answer: data.answer }),
            })
            if (titleRes.ok) {
              const titleData = await titleRes.json()
              if (titleData.title) finalTitle = titleData.title
            }
          } catch (e) {
            finalTitle = generateChatTitle(queryText, data.answer)
          }
        }

        // Save complete session with bot response & AI title
        onSaveSession?.({
          id: sessionId,
          title: finalTitle,
          messages: newMessages,
          mode: responseMode,
        })
      } else {
        const errorBotMessage = {
          id: Date.now() + '-bot-err',
          role: 'assistant',
          content: `Unable to process query (${response?.status || 'error'} ${response?.statusText || ''}). Please try again shortly.`,
          evidence: [],
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        }

        onSaveSession?.({
          id: sessionId,
          title: currentTitle,
          messages: [...currentMessages, userMessage, errorBotMessage],
          mode: responseMode,
        })
      }
    } catch (err) {
      console.error('Error connecting to backend:', err)
      const errMessage = {
        id: Date.now() + '-bot-err',
        role: 'assistant',
        content: 'Could not reach the ATHENA API server. Please check your connection and try again.',
        evidence: [],
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      }

      onSaveSession?.({
        id: sessionId,
        title: currentTitle,
        messages: [...currentMessages, userMessage, errMessage],
        mode: responseMode,
      })
    } finally {
      setLoading(false)
    }
  }

  const toggleEvidence = (msgId) => {
    setExpandedSources((prev) => ({ ...prev, [msgId]: !prev[msgId] }))
  }

  return (
    <div style={{
      position: 'relative',
      flex: 1,
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      background: isTemporaryChat ? '#080808' : '#171717',
      transition: 'background-color 0.6s cubic-bezier(0.23, 1, 0.32, 1)',
    }}>
      <Suspense fallback={null}>
        <WaveParticles isTemporaryChat={isTemporaryChat} />
      </Suspense>
      
      {messages.length === 0 ? (
        /* ══ HERO DASHBOARD LANDING VIEW ══ */
        <main style={{
          position: 'relative', zIndex: 1,
          flex: 1,
          display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center',
          padding: '24px 32px 140px',
          minHeight: '100vh',
          width: '100%',
          maxWidth: '1200px',
          margin: '0 auto',
        }}>
          {/* Top Privacy Mode Switcher Pill */}
          <div style={{ position: 'absolute', top: '24px', right: '32px' }}>
            <button
              onClick={() => onToggleTemporaryChat?.(!isTemporaryChat)}
              className="btn-flat"
              style={{
                padding: '6px 14px',
                borderRadius: '9999px',
                fontSize: '12px',
                background: isTemporaryChat ? 'rgba(255, 255, 255, 0.04)' : 'rgba(255, 255, 255, 0.04)',
                borderWidth: '1px',
                borderStyle: isTemporaryChat ? 'dashed' : 'solid',
                borderColor: isTemporaryChat ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.08)',
                color: isTemporaryChat ? '#ededed' : 'rgba(255, 255, 255, 0.65)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                backdropFilter: 'blur(10px)',
                transition: 'background 0.3s ease, border-color 0.3s ease, border-style 0.3s ease, color 0.3s ease',
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '16px', color: isTemporaryChat ? '#ededed' : 'rgba(255, 255, 255, 0.65)' }}>
                history_toggle_off
              </span>
              <span>Temporary Chat</span>
            </button>
          </div>

          <div style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: isTemporaryChat ? '8px' : '16px',
            textAlign: 'center',
            marginBottom: '40px',
            transition: 'gap 0.35s cubic-bezier(0.23, 1, 0.32, 1)',
          }}>
            <AthenaLogo variant="full" size={104} />
            {/* Dashboard Hero Greeting / Temporary Chat Title Header */}
            <h2
              key={isTemporaryChat ? 'temp-mode-title' : 'hero-greeting-title'}
              style={{
                fontSize: '36px',
                fontWeight: 600,
                color: '#ffffff',
                letterSpacing: '-0.02em',
                marginTop: '8px',
                animation: 'heroCrossFade 0.35s cubic-bezier(0.23, 1, 0.32, 1)',
              }}
            >
              {isTemporaryChat
                ? 'Temporary Chat'
                : `${greeting}, ${user?.user_metadata?.full_name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || 'there'}`}
            </h2>
            {!isTemporaryChat && (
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
            )}
          </div>
        </main>
      ) : (
        /* ══ ACTIVE CHAT WINDOW VIEW ══ */
        <main style={{
          position: 'relative', zIndex: 1,
          flex: 1,
          display: 'flex', flexDirection: 'column',
          alignItems: 'center',
          padding: '20px 24px 170px',
          width: '100%',
          maxWidth: '960px',
          margin: '0 auto',
        }}>
          {/* Active Temporary Chat Privacy Banner */}
          {isTemporaryChat && (
            <div style={{
              width: '100%',
              padding: '10px 16px',
              marginBottom: '16px',
              borderRadius: '10px',
              background: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              backdropFilter: 'blur(12px)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="material-symbols-outlined" style={{ color: 'rgba(255, 255, 255, 0.7)', fontSize: '20px' }}>
                  history_toggle_off
                </span>
                <div>
                  <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#ededed' }}>
                    Temporary Chat
                  </div>
                  <div style={{ fontSize: '11px', color: 'rgba(255, 255, 255, 0.5)' }}>
                    This chat won't appear in your history, will not save to the cloud, and will disappear when you leave.
                  </div>
                </div>
              </div>
              <button
                onClick={() => onToggleTemporaryChat?.(false)}
                className="btn-flat"
                style={{
                  padding: '5px 12px',
                  fontSize: '11px',
                  borderRadius: '6px',
                  background: 'rgba(255, 255, 255, 0.04)',
                  borderColor: 'rgba(255, 255, 255, 0.1)',
                  color: '#ededed',
                }}
              >
                Exit
              </button>
            </div>
          )}
          {/* Messages List Stream */}
          <div style={{
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}>
            {messages.map((msg) => {
              const isUser = msg.role === 'user'
              const showEvidence = expandedSources[msg.id]
              const modeMeta = ALL_MODES[msg.mode] || ALL_MODES.compact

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


                  {/* Message Bubble Card */}
                  <div
                    className={isUser ? "prompt-glass" : "liquid-glass glass-bevel"}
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
                      <p style={{
                        color: '#ffffff',
                        fontSize: '14px',
                        lineHeight: 1.7,
                        fontWeight: 300,
                        whiteSpace: 'pre-wrap',
                        margin: 0,
                      }}>
                        {msg.content}
                      </p>
                    ) : (
                      /* ══ STANDARD RESPONSE RENDERING ══ */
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

                  {/* Response Action Bar - Latency Badge, Copy, Chart Toggle & Ratings */}
                  {!isUser && (
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      marginTop: '4px',
                      paddingLeft: '2px',
                      flexWrap: 'wrap',
                    }}>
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
                        onMouseEnter={e => {
                          if (copiedState[msg.id] !== 'full') {
                            e.currentTarget.style.color = 'rgba(255, 255, 255, 0.85)'
                            e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)'
                          }
                        }}
                        onMouseLeave={e => {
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
                          onClick={() => setExpandedCharts(prev => ({ ...prev, [msg.id]: !prev[msg.id] }))}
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
                          onMouseEnter={e => {
                            e.currentTarget.style.color = '#ffffff'
                            e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)'
                          }}
                          onMouseLeave={e => {
                            e.currentTarget.style.color = expandedCharts[msg.id] ? '#ededed' : '#a1a1a1'
                            e.currentTarget.style.backgroundColor = 'transparent'
                          }}
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>
                            {expandedCharts[msg.id] ? 'close_fullscreen' : 'open_in_full'}
                          </span>
                        </button>
                      )}

                      {/* Thumbs Up Button */}
                      <button
                        type="button"
                        onClick={() => handleRateResponse(msg, ratingsState[msg.id]?.rating === 1 ? 0 : 1)}
                        title="Helpful response"
                        aria-label="Helpful"
                        style={{
                          background: ratingsState[msg.id]?.rating === 1 ? 'rgba(52, 211, 153, 0.12)' : 'transparent',
                          border: 'none',
                          borderRadius: '6px',
                          padding: '5px',
                          color: ratingsState[msg.id]?.rating === 1 ? '#34d399' : 'rgba(255, 255, 255, 0.4)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          transition: 'all 0.15s ease',
                        }}
                        onMouseEnter={e => {
                          if (ratingsState[msg.id]?.rating !== 1) {
                            e.currentTarget.style.color = 'rgba(255, 255, 255, 0.85)'
                            e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)'
                          }
                        }}
                        onMouseLeave={e => {
                          if (ratingsState[msg.id]?.rating !== 1) {
                            e.currentTarget.style.color = 'rgba(255, 255, 255, 0.4)'
                            e.currentTarget.style.backgroundColor = 'transparent'
                          }
                        }}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>
                          thumb_up
                        </span>
                      </button>

                      {/* Thumbs Down Button */}
                      <button
                        type="button"
                        onClick={() => handleRateResponse(msg, ratingsState[msg.id]?.rating === -1 ? 0 : -1)}
                        title="Not helpful"
                        aria-label="Not helpful"
                        style={{
                          background: ratingsState[msg.id]?.rating === -1 ? 'rgba(248, 113, 113, 0.12)' : 'transparent',
                          border: 'none',
                          borderRadius: '6px',
                          padding: '5px',
                          color: ratingsState[msg.id]?.rating === -1 ? '#f87171' : 'rgba(255, 255, 255, 0.4)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          transition: 'all 0.15s ease',
                        }}
                        onMouseEnter={e => {
                          if (ratingsState[msg.id]?.rating !== -1) {
                            e.currentTarget.style.color = 'rgba(255, 255, 255, 0.85)'
                            e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)'
                          }
                        }}
                        onMouseLeave={e => {
                          if (ratingsState[msg.id]?.rating !== -1) {
                            e.currentTarget.style.color = 'rgba(255, 255, 255, 0.4)'
                            e.currentTarget.style.backgroundColor = 'transparent'
                          }
                        }}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>
                          thumb_down
                        </span>
                      </button>

                      {/* Optional Feedback Comment Input Popover on Thumbs Down */}
                      {ratingsState[msg.id]?.showFeedback && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          marginLeft: '4px',
                          background: 'rgba(0, 0, 0, 0.65)',
                          border: '1px solid rgba(255, 255, 255, 0.12)',
                          padding: '3px 8px',
                          borderRadius: '8px',
                          backdropFilter: 'blur(8px)',
                        }}>
                          <input
                            type="text"
                            placeholder="How can this be better?"
                            value={ratingsState[msg.id]?.feedback || ''}
                            onChange={(e) => {
                              const val = e.target.value
                              setRatingsState(prev => ({
                                ...prev,
                                [msg.id]: { ...(prev[msg.id] || {}), feedback: val }
                              }))
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                handleRateResponse(msg, -1, ratingsState[msg.id]?.feedback)
                                setRatingsState(prev => ({
                                  ...prev,
                                  [msg.id]: { ...(prev[msg.id] || {}), showFeedback: false }
                                }))
                              }
                            }}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              outline: 'none',
                              color: '#ededed',
                              fontSize: '11px',
                              width: '160px',
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              handleRateResponse(msg, -1, ratingsState[msg.id]?.feedback)
                              setRatingsState(prev => ({
                                ...prev,
                                [msg.id]: { ...(prev[msg.id] || {}), showFeedback: false }
                              }))
                            }}
                            style={{
                              background: 'rgba(255, 255, 255, 0.12)',
                              border: 'none',
                              borderRadius: '4px',
                              color: '#ededed',
                              fontSize: '10.5px',
                              padding: '2px 7px',
                              cursor: 'pointer',
                              fontWeight: 500,
                            }}
                          >
                            Send
                          </button>
                        </div>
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
                <div className="liquid-glass glass-bevel" style={{
                  padding: '10px 16px', borderRadius: '16px',
                  display: 'flex', alignItems: 'center',
                }}>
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

      {/* ══ BOTTOM FROSTED BLUR SHIELD UNDER PROMPT BAR ══ */}
      <div
        style={{
          position: 'fixed',
          bottom: 0,
          left: 'var(--sidebar-offset, 260px)',
          right: 0,
          height: '140px',
          pointerEvents: 'none',
          zIndex: 40,
          background: isTemporaryChat
            ? 'linear-gradient(to bottom, rgba(8,8,8,0) 0%, rgba(8,8,8,0.55) 40%, rgba(8,8,8,0.92) 80%, rgba(8,8,8,0.98) 100%)'
            : 'linear-gradient(to bottom, rgba(23,23,23,0) 0%, rgba(23,23,23,0.55) 40%, rgba(23,23,23,0.92) 80%, rgba(23,23,23,0.98) 100%)',
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
          maskImage: 'linear-gradient(to bottom, transparent 0%, black 40%, black 100%)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 40%, black 100%)',
          transition: 'background 0.6s cubic-bezier(0.23, 1, 0.32, 1), left 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      />

      {/* ══ PERSISTENT ANCHORED PROMPT BAR (SAME SPOT IN HERO & CHAT) ══ */}
      <div
        style={{
          position: 'fixed',
          bottom: '20px',
          left: 'var(--sidebar-offset, 260px)',
          right: 0,
          display: 'flex',
          justifyContent: 'center',
          padding: '0 24px',
          zIndex: 50,
          pointerEvents: 'none',
          transition: 'left 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        <div style={{ width: '100%', maxWidth: '960px', pointerEvents: 'auto' }}>
          <PromptBar
            placeholder={
              isTemporaryChat
                ? "Ask anything in temporary mode (won't be saved)..."
                : (messages.length === 0 ? "Ask Athena anything or query your local knowledge base..." : "Ask a follow-up question...")
            }
            onSubmit={handleSendMessage}
            value={inputQuery}
            onChange={setInputQuery}
            loading={loading}
            mode={responseMode}
            onModeChange={setResponseMode}
            activeProjectId={activeProjectId}
          />
        </div>
      </div>
    </div>
  )
}
