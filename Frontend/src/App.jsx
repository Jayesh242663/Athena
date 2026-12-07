import { useState, useEffect, lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, useLocation, useNavigate, Navigate } from 'react-router-dom'
import './App.css'
import Sidebar from './components/Sidebar'
import HomePage from './pages/HomePage'
import { AuthProvider } from './context/AuthContext'
import ProtectedRoute from './components/ProtectedRoute'
import ErrorBoundary from './components/ErrorBoundary'

const LibraryPage        = lazy(() => import('./pages/LibraryPage.jsx'))
const GraphPage          = lazy(() => import('./pages/GraphPage.jsx'))
const DataVisualizerPage = lazy(() => import('./pages/DataVisualizerPage.jsx'))
const SettingsPage       = lazy(() => import('./pages/SettingsPage.jsx'))
const LoginPage          = lazy(() => import('./pages/LoginPage.jsx'))
const SignupPage         = lazy(() => import('./pages/SignupPage.jsx'))
const ResetPasswordPage  = lazy(() => import('./pages/ResetPasswordPage.jsx'))
const OnboardingPage     = lazy(() => import('./pages/OnboardingPage.jsx'))
const GuestChatPage      = lazy(() => import('./pages/GuestChatPage.jsx'))

function PlaceholderPage({ title, icon }) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      minHeight: '100vh', gap: '16px', position: 'relative',
    }}>
      <div className="caustic-bg" style={{ opacity: 0.4 }} />
      <div style={{ position: 'relative', zIndex: 1, textAlign: 'center' }}>
        <span className="material-symbols-outlined" style={{
          fontSize: '44px', color: 'rgba(255,255,255,0.12)',
          fontVariationSettings: "'wght' 100",
          display: 'block', marginBottom: '14px',
        }}>{icon}</span>
        <h2 className="font-headline" style={{ fontSize: '26px', color: 'rgba(255,255,255,0.35)' }}>{title}</h2>
        <p style={{
          fontFamily: "'JetBrains Mono', monospace", fontSize: '9px',
          color: 'rgba(255,255,255,0.18)', textTransform: 'uppercase',
          letterSpacing: '0.22em', marginTop: '10px',
        }}>Coming soon</p>
      </div>
    </div>
  )
}

import { useAuth } from './context/AuthContext'
import { apiUrl } from './utils/apiClient'

function AppShell() {
  const location = useLocation()
  const navigate = useNavigate()
  const { session, user } = useAuth()
  const [isCollapsed, setIsCollapsed] = useState(false)

  // Projects state
  const [projects, setProjects] = useState([])
  const [activeProjectId, setActiveProjectId] = useState(() => {
    try {
      return localStorage.getItem('athena_active_project_id') || null
    } catch (e) {
      return null
    }
  })

  // Multi-session chat history state (synced with Supabase + localStorage cache)
  const [sessions, setSessions] = useState(() => {
    try {
      const saved = localStorage.getItem('athena_chat_sessions')
      return saved ? JSON.parse(saved) : []
    } catch (e) {
      return []
    }
  })

  const [activeSessionId, setActiveSessionId] = useState(null)

  // Confirmation modal state for deleting a chat session
  const [chatToDelete, setChatToDelete] = useState(null)

  // Ephemeral Temporary Chat State (not saved in localStorage or Supabase)
  const [isTemporaryChat, setIsTemporaryChat] = useState(false)
  const [temporaryMessages, setTemporaryMessages] = useState([])

  // Close delete chat modal on Escape key
  useEffect(() => {
    if (!chatToDelete) return
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setChatToDelete(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [chatToDelete])

  const getAuthHeaders = () => {
    const headers = { 'Content-Type': 'application/json' }
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`
    }
    return headers
  }

  // Fetch projects list from backend / Supabase
  const fetchProjects = async () => {
    if (!session?.access_token) {
      setProjects([])
      return
    }
    try {
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 8000)
      const res = await fetch(apiUrl('/api/projects'), {
        headers: getAuthHeaders(),
        signal: controller.signal,
      })
      clearTimeout(timeoutId)
      if (res && res.ok) {
        const data = await res.json()
        setProjects(data || [])
      }
    } catch (e) {
      if (e.name !== 'AbortError') {
        console.warn('Error fetching projects:', e)
      }
    }
  }

  // Fetch chat sessions from Supabase cloud
  const fetchChatSessions = async () => {
    if (!session?.access_token) {
      setSessions([])
      return
    }
    try {
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 8000)
      const res = await fetch(apiUrl('/api/chats'), {
        headers: getAuthHeaders(),
        signal: controller.signal,
      })
      clearTimeout(timeoutId)
      if (res && res.ok) {
        const cloudSessions = await res.json()
        if (Array.isArray(cloudSessions)) {
          setSessions(cloudSessions)
          localStorage.setItem('athena_chat_sessions', JSON.stringify(cloudSessions))
        }
      }
    } catch (e) {
      if (e.name !== 'AbortError') {
        console.warn('Error fetching cloud chat sessions:', e)
      }
    }
  }

  useEffect(() => {
    // Reset user-scoped state whenever the authenticated user changes
    setActiveSessionId(null)
    setProjects([])
    setSessions([])
    try {
      localStorage.removeItem('athena_active_session_id')
    } catch (e) {}
    if (user?.id && session?.access_token) {
      fetchProjects()
      fetchChatSessions()
    }
  }, [user?.id, session?.access_token])

  useEffect(() => {
    try {
      if (activeProjectId) {
        localStorage.setItem('athena_active_project_id', activeProjectId)
      } else {
        localStorage.removeItem('athena_active_project_id')
      }
    } catch (e) {
      console.error('Error saving active project ID:', e)
    }
  }, [activeProjectId])

  useEffect(() => {
    try {
      localStorage.setItem('athena_chat_sessions', JSON.stringify(sessions))
    } catch (e) {
      console.error('Error saving sessions:', e)
    }
  }, [sessions])

  useEffect(() => {
    try {
      if (activeSessionId) {
        localStorage.setItem('athena_active_session_id', activeSessionId)
      } else {
        localStorage.removeItem('athena_active_session_id')
      }
    } catch (e) {
      console.error('Error saving active session ID:', e)
    }
  }, [activeSessionId])

  const handleCreateProject = async (projectData) => {
    try {
      const res = await fetch(apiUrl('/api/projects'), {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(projectData),
      })
      if (res.ok) {
        const newProj = await res.json()
        await fetchProjects()
        setActiveProjectId(newProj.id)
        return newProj
      }
    } catch (e) {
      console.error('Error creating project:', e)
    }
  }

  const handleDeleteProject = async (projectId) => {
    try {
      const res = await fetch(apiUrl(`/api/projects/${projectId}`), {
        method: 'DELETE',
        headers: getAuthHeaders(),
      })
      if (res.ok) {
        await fetchProjects()
        if (activeProjectId === projectId) {
          setActiveProjectId(null)
        }
      }
    } catch (e) {
      console.error('Error deleting project:', e)
    }
  }

  const handleSelectProject = (projectId) => {
    setActiveProjectId(projectId)
    setActiveSessionId(null)
    setTemporaryMessages([])
  }

  const handleToggleTemporaryChat = (forceState) => {
    const nextState = typeof forceState === 'boolean' ? forceState : !isTemporaryChat
    setIsTemporaryChat(nextState)
    setTemporaryMessages([])
    if (nextState) {
      setActiveSessionId(null)
    }
    if (location.pathname !== '/') {
      navigate('/')
    }
  }

  const handleNewChat = () => {
    setActiveSessionId(null)
    if (isTemporaryChat) {
      setTemporaryMessages([])
    }
    if (location.pathname !== '/') {
      navigate('/')
    }
  }

  const handleSelectSession = (sessionId) => {
    setIsTemporaryChat(false)
    setTemporaryMessages([])
    setActiveSessionId(sessionId)
    if (location.pathname !== '/') {
      navigate('/')
    }
  }

  const handleDeleteSession = (sessionId, e) => {
    e?.stopPropagation()
    const target = sessions.find(s => s.id === sessionId)
    setChatToDelete({
      id: sessionId,
      title: target?.title || 'this chat',
    })
  }

  const confirmDeleteChat = async () => {
    if (!chatToDelete) return
    const sessionId = chatToDelete.id
    setChatToDelete(null)
    setSessions(prev => prev.filter(s => s.id !== sessionId))
    if (activeSessionId === sessionId) {
      setActiveSessionId(null)
    }
    // Delete in Supabase
    try {
      await fetch(apiUrl(`/api/chats/${sessionId}`), {
        method: 'DELETE',
        headers: getAuthHeaders(),
      })
    } catch (err) {
      console.log('Error deleting chat from Supabase:', err)
    }
  }

  const cancelDeleteChat = () => {
    setChatToDelete(null)
  }

  const handleTogglePinSession = (sessionId, e) => {
    e?.stopPropagation()
    setSessions(prev => {
      const updated = prev.map(s => {
        if (s.id === sessionId) {
          const toggled = { ...s, pinned: !s.pinned }
          // Sync pin state to Supabase
          fetch(apiUrl('/api/chats'), {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify(toggled),
          }).catch(() => {})
          return toggled
        }
        return s
      })
      return updated
    })
  }

  const handleClearAllChats = async () => {
    setSessions([])
    setActiveSessionId(null)
    setTemporaryMessages([])
    try {
      localStorage.removeItem('athena_chat_sessions')
      localStorage.removeItem('athena_active_session_id')
      await fetch(apiUrl('/api/chats'), {
        method: 'DELETE',
        headers: getAuthHeaders(),
      })
    } catch (e) {}
  }

  const handleSaveSession = (sessionData) => {
    if (isTemporaryChat) {
      // Temporary chat only lives in transient memory; bypass persistence
      setTemporaryMessages(sessionData.messages || [])
      return
    }

    const nowIso = new Date().toISOString()
    const dataWithProject = {
      ...sessionData,
      projectId: activeProjectId,
    }

    setSessions(prev => {
      const idx = prev.findIndex(s => s.id === dataWithProject.id)
      if (idx >= 0) {
        const updated = [...prev]
        updated[idx] = { ...updated[idx], ...dataWithProject, updatedAt: nowIso }
        return updated
      } else {
        const newSession = {
          ...dataWithProject,
          createdAt: nowIso,
          updatedAt: nowIso,
        }
        return [newSession, ...prev]
      }
    })
    setActiveSessionId(dataWithProject.id)

    // Persist conversation and messages to Supabase asynchronously
    fetch('/api/chats', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(dataWithProject),
    }).catch(err => {
      console.log('Error saving chat session to Supabase:', err)
    })
  }


  /* Graph page: canvas fills full viewport, sidebar floats on top */
  const isGraph = location.pathname === '/graph'

  /* Compute dynamic sidebar width (260px expanded, 64px collapsed) */
  const sidebarWidth = isCollapsed ? 64 : 260
  const sidebarOffset = sidebarWidth

  useEffect(() => {
    document.documentElement.style.setProperty('--sidebar-offset', `${sidebarOffset}px`)
    document.documentElement.style.setProperty('--sidebar-width', `${sidebarWidth}px`)
  }, [sidebarOffset, sidebarWidth])

  return (
    <div style={{
      display: 'flex',
      width: '100%',
      minHeight: '100vh',
      background: isTemporaryChat ? '#080808' : 'var(--bg-mid)',
      transition: 'background-color 0.6s cubic-bezier(0.23, 1, 0.32, 1)',
      position: 'relative',
    }}>
      {/* Sidebar */}
      <Sidebar
        isCollapsed={isCollapsed}
        onToggleCollapse={() => setIsCollapsed(!isCollapsed)}
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProject={handleSelectProject}
        onCreateProject={handleCreateProject}
        onDeleteProject={handleDeleteProject}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onNewChat={handleNewChat}
        onSelectSession={handleSelectSession}
        onDeleteSession={handleDeleteSession}
        onTogglePinSession={handleTogglePinSession}
        onOpenSettings={() => navigate('/settings')}
        isTemporaryChat={isTemporaryChat}
        onToggleTemporaryChat={handleToggleTemporaryChat}
      />

      {/* Content area */}
      <div style={{
        flex: 1,
        marginLeft: isGraph ? 0 : `${sidebarOffset}px`,
        minHeight: '100vh',
        position: 'relative',
        overflow: isGraph ? 'hidden' : 'visible',
        transition: 'margin-left 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
      }}>
        <ErrorBoundary>
          <Suspense fallback={
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', color: 'rgba(255,255,255,0.4)', fontFamily: 'JetBrains Mono, monospace', fontSize: '12px', letterSpacing: '0.1em' }}>
              LOADING MODULE...
            </div>
          }>
            <Routes>
              <Route
                path="/"
                element={
                  <HomePage
                    activeSessionId={activeSessionId}
                    activeProjectId={activeProjectId}
                    sessions={sessions}
                    onSaveSession={handleSaveSession}
                    onNewChat={handleNewChat}
                    isTemporaryChat={isTemporaryChat}
                    temporaryMessages={temporaryMessages}
                    onToggleTemporaryChat={handleToggleTemporaryChat}
                  />
                }
              />
              <Route path="/library"    element={<LibraryPage activeProjectId={activeProjectId} projects={projects} />} />
              <Route path="/graph"      element={<GraphPage activeProjectId={activeProjectId} />} />
              <Route path="/charts"     element={<DataVisualizerPage activeProjectId={activeProjectId} projects={projects} />} />
              <Route path="/visualizer" element={<DataVisualizerPage activeProjectId={activeProjectId} projects={projects} />} />
              <Route path="/settings"   element={<SettingsPage onClearAllChats={handleClearAllChats} />} />
              <Route path="/search"  element={<PlaceholderPage title="Search" icon="search" />} />
              <Route path="/history" element={<PlaceholderPage title="History" icon="history" />} />
              <Route path="*"        element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </div>

      {/* Delete Chat Confirmation Modal */}
      {chatToDelete && (
        <div
          className="settings-modal-overlay"
          onClick={cancelDeleteChat}
          style={{ zIndex: 9999 }}
        >
          <div
            className="modal-flat settings-modal"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '430px',
              border: '1px solid rgba(239, 68, 68, 0.45)',
              background: '#151515',
              boxShadow: '0 25px 60px rgba(0, 0, 0, 0.9), 0 0 35px rgba(239, 68, 68, 0.12)',
              borderRadius: '16px',
              padding: '24px',
              animation: 'fadeIn 0.2s ease',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
              <div style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.28)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ef4444',
                flexShrink: 0,
              }}>
                <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>delete_forever</span>
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#f3f4f6' }}>
                  Delete Chat?
                </h3>
                <span style={{ fontSize: '10.5px', color: 'rgba(255,255,255,0.4)', fontFamily: "'JetBrains Mono', monospace", letterSpacing: '0.05em' }}>
                  ACTION CANNOT BE UNDONE
                </span>
              </div>
            </div>

            <p style={{
              fontSize: '13px',
              lineHeight: 1.55,
              color: 'rgba(255, 255, 255, 0.72)',
              margin: '8px 0 20px',
            }}>
              Are you sure you want to delete <strong style={{ color: '#ffffff' }}>"{chatToDelete.title}"</strong>? This will permanently remove the conversation history and evidence context.
            </p>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={cancelDeleteChat}
                className="btn-flat btn-ghost"
                style={{
                  padding: '7px 16px',
                  fontSize: '12px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  background: 'rgba(255, 255, 255, 0.04)',
                  color: 'rgba(255, 255, 255, 0.85)',
                  transition: 'all 0.15s ease',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteChat}
                style={{
                  padding: '7px 18px',
                  fontSize: '12px',
                  fontWeight: 600,
                  borderRadius: '8px',
                  cursor: 'pointer',
                  border: 'none',
                  background: '#ef4444',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: '0 4px 14px rgba(239, 68, 68, 0.35)',
                  transition: 'background 0.15s ease',
                }}
                onMouseEnter={e => e.currentTarget.style.background = '#dc2626'}
                onMouseLeave={e => e.currentTarget.style.background = '#ef4444'}
                autoFocus
              >
                <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>delete</span>
                Delete Chat
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ErrorBoundary>
          <Suspense fallback={
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: '100vh',
              background: 'var(--bg-deep)',
              color: 'var(--color-secondary)',
              fontFamily: 'JetBrains Mono, monospace',
              fontSize: '12px',
              letterSpacing: '0.12em'
            }}>
              INITIALIZING ATHENA...
            </div>
          }>
            <Routes>
              {/* Public Authentication & Guest Pages */}
              <Route path="/login"          element={<LoginPage />} />
              <Route path="/signup"         element={<SignupPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/try"            element={<GuestChatPage />} />

              {/* First-time Onboarding & Domain Customization Page */}
              <Route
                path="/onboarding"
                element={
                  <ProtectedRoute>
                    <OnboardingPage />
                  </ProtectedRoute>
                }
              />

              {/* Protected Application Workspace */}
              <Route
                path="/*"
                element={
                  <ProtectedRoute>
                    <AppShell />
                  </ProtectedRoute>
                }
              />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </AuthProvider>
    </BrowserRouter>
  )
}
