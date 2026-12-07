import { useState, useRef, useEffect } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import AthenaLogo from './AthenaLogo'
import { useAuth } from '../context/AuthContext'

const navItems = [
  { path: '/graph',    icon: 'account_tree', label: 'Graph' },
  { path: '/charts',   icon: 'bar_chart',    label: 'Data Charts' },
  { path: '/library',  icon: 'description',  label: 'Library' },
  { path: '/settings', icon: 'settings',     label: 'Settings' },
]

function groupSessionsByDate(sessionsList) {
  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const yesterdayStart = todayStart - 86400000
  const weekStart = todayStart - 6 * 86400000

  const groups = {
    today: [],
    yesterday: [],
    thisWeek: [],
    older: [],
  }

  sessionsList.forEach(session => {
    const timestamp = session.updatedAt || session.updated_at || session.createdAt
    if (!timestamp) {
      groups.older.push(session)
      return
    }

    const itemTime = new Date(timestamp).getTime()
    if (isNaN(itemTime)) {
      groups.older.push(session)
    } else if (itemTime >= todayStart) {
      groups.today.push(session)
    } else if (itemTime >= yesterdayStart) {
      groups.yesterday.push(session)
    } else if (itemTime >= weekStart) {
      groups.thisWeek.push(session)
    } else {
      groups.older.push(session)
    }
  })

  return groups
}

export default function Sidebar({
  isCollapsed,
  onToggleCollapse,
  projects = [],
  activeProjectId = null,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  sessions = [],
  activeSessionId = null,
  onNewChat,
  onSelectSession,
  onDeleteSession,
  onTogglePinSession,
  onOpenSettings,
  isTemporaryChat = false,
  onToggleTemporaryChat,
}) {
  const location = useLocation()
  const { user, signOut } = useAuth()
  const [hoveredSessionId, setHoveredSessionId] = useState(null)
  const [showNewProjectForm, setShowNewProjectForm] = useState(false)
  const [newProjName, setNewProjName] = useState('')
  const [sessionSearch, setSessionSearch] = useState('')

  // Collapsible section states
  const [collapsedSections, setCollapsedSections] = useState({
    workspace: false,
    sessions: false,
    nav: false,
  })

  // Custom project selector dropdown state
  const [projectDropdownOpen, setProjectDropdownOpen] = useState(false)
  const projectDropdownRef = useRef(null)

  const panelWidth = isCollapsed ? 64 : 260
  const activeProject = projects.find(p => p.id === activeProjectId)

  const toggleSection = (sectionKey) => {
    setCollapsedSections(prev => ({ ...prev, [sectionKey]: !prev[sectionKey] }))
  }

  // Outside click listener for project dropdown
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (projectDropdownRef.current && !projectDropdownRef.current.contains(e.target)) {
        setProjectDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleProjectSubmit = async (e) => {
    e.preventDefault()
    if (!newProjName || !newProjName.trim()) return
    await onCreateProject?.({ name: newProjName.trim(), color: '#ededed' })
    setNewProjName('')
    setShowNewProjectForm(false)
  }

  // Filter sessions by active project & search query
  const filteredSessions = sessions.filter(s => {
    if (!activeProjectId) return !s.projectId || s.projectId === null
    return s.projectId === activeProjectId
  }).filter(s => {
    if (!sessionSearch || !sessionSearch.trim()) return true
    return (s.title || '').toLowerCase().includes(sessionSearch.trim().toLowerCase())
  })

  const pinnedSessions = filteredSessions.filter(s => s.pinned)
  const unpinnedSessions = filteredSessions.filter(s => !s.pinned)
  const groupedUnpinned = groupSessionsByDate(unpinnedSessions)

  // Helper to render individual session row
  const renderSessionItem = (session) => {
    const isActive = session.id === activeSessionId
    const isHovered = hoveredSessionId === session.id

    return (
      <div
        key={session.id}
        onClick={() => onSelectSession?.(session.id)}
        onMouseEnter={() => setHoveredSessionId(session.id)}
        onMouseLeave={() => setHoveredSessionId(null)}
        title={session.title}
        className={`sidebar-session-item ${isActive ? 'active' : ''}`}
        style={{
          padding: isCollapsed ? '8px 0' : '6px 8px',
          justifyContent: isCollapsed ? 'center' : 'space-between',
        }}
      >
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          overflow: 'hidden',
          minWidth: 0,
          flex: 1,
        }}>
          <span className="material-symbols-outlined" style={{
            fontSize: '16px',
            color: isActive ? '#ededed' : session.pinned ? '#ededed' : activeProject ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.4)',
            flexShrink: 0,
            transition: 'color 0.15s ease',
          }}>
            {session.pinned ? 'push_pin' : activeProject ? 'folder_special' : 'chat_bubble_outline'}
          </span>

          {!isCollapsed && (
            <span style={{
              fontSize: '13.5px',
              fontWeight: isActive ? 500 : 400,
              color: isActive ? '#ffffff' : isHovered ? '#ededed' : 'rgba(255,255,255,0.7)',
              letterSpacing: '-0.01em',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              transition: 'color 0.15s ease',
            }}>
              {session.title || 'Untitled Session'}
            </span>
          )}
        </div>

        {!isCollapsed && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '2px',
            opacity: isHovered ? 1 : 0,
            transition: 'opacity 0.15s ease',
            flexShrink: 0,
          }}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onTogglePinSession?.(session.id, e)
              }}
              title={session.pinned ? 'Unpin Session' : 'Pin Session'}
              aria-label="Pin session"
              style={{
                background: 'none',
                border: 'none',
                color: session.pinned ? '#ededed' : 'rgba(255,255,255,0.45)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '3px',
                borderRadius: '4px',
                transition: 'color 0.15s ease, background 0.15s ease',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.color = '#ffffff'
                e.currentTarget.style.background = 'rgba(255,255,255,0.08)'
              }}
              onMouseLeave={e => {
                e.currentTarget.style.color = session.pinned ? '#ededed' : 'rgba(255,255,255,0.45)'
                e.currentTarget.style.background = 'none'
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>
                {session.pinned ? 'keep_off' : 'push_pin'}
              </span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onDeleteSession?.(session.id, e)
              }}
              title="Delete Session"
              aria-label="Delete session"
              style={{
                background: 'none',
                border: 'none',
                color: 'rgba(255,255,255,0.45)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '3px',
                borderRadius: '4px',
                transition: 'color 0.15s ease, background 0.15s ease',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.color = '#f87171'
                e.currentTarget.style.background = 'rgba(248,113,113,0.1)'
              }}
              onMouseLeave={e => {
                e.currentTarget.style.color = 'rgba(255,255,255,0.45)'
                e.currentTarget.style.background = 'none'
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>delete</span>
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <aside
      className="sidebar-container"
      style={{
        position: 'fixed',
        left: 0,
        top: 0,
        bottom: 0,
        width: `${panelWidth}px`,
      }}
    >
      {/* Brand Header */}
      <div style={{
        height: '52px',
        padding: '0 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: isCollapsed ? 'center' : 'space-between',
        borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
      }}>
        <NavLink to="/" style={{ display: 'flex', alignItems: 'center', textDecoration: 'none' }}>
          <AthenaLogo size={28} />
        </NavLink>

        <button
          onClick={onToggleCollapse}
          title={isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
          aria-label={isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
          style={{
            background: 'none',
            border: 'none',
            color: 'rgba(255, 255, 255, 0.45)',
            cursor: 'pointer',
            padding: '5px',
            borderRadius: '6px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'color 0.15s ease, background 0.15s ease',
          }}
          onMouseEnter={e => {
            e.currentTarget.style.color = '#ffffff'
            e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)'
          }}
          onMouseLeave={e => {
            e.currentTarget.style.color = 'rgba(255, 255, 255, 0.45)'
            e.currentTarget.style.background = 'none'
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>
            {isCollapsed ? 'side_navigation' : 'dock_to_left'}
          </span>
        </button>
      </div>

      {/* Workspace Scope Section */}
      <div style={{ padding: isCollapsed ? '10px 8px' : '10px 12px', position: 'relative' }}>
        {!isCollapsed ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                userSelect: 'none',
                padding: '0 2px',
              }}
              onClick={() => toggleSection('workspace')}
            >
              <span style={{
                fontSize: '10px',
                fontFamily: "'JetBrains Mono', monospace",
                color: 'rgba(255, 255, 255, 0.45)',
                textTransform: 'uppercase',
                letterSpacing: '0.12em',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}>
                <span className="material-symbols-outlined" style={{
                  fontSize: '13px',
                  transform: collapsedSections.workspace ? 'rotate(-90deg)' : 'none',
                  transition: 'transform 0.15s ease',
                }}>
                  expand_more
                </span>
                Workspace Scope
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setShowNewProjectForm(!showNewProjectForm)
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: showNewProjectForm ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.85)',
                  fontSize: '11px',
                  cursor: 'pointer',
                  fontFamily: "'JetBrains Mono', monospace",
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3px',
                  padding: '2px 4px',
                  borderRadius: '4px',
                  transition: 'background 0.15s ease',
                }}
                onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.05)'}
                onMouseLeave={e => e.currentTarget.style.background = 'none'}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>
                  {showNewProjectForm ? 'close' : 'add'}
                </span>
                {showNewProjectForm ? 'Cancel' : 'New'}
              </button>
            </div>

            {!collapsedSections.workspace && (
              <>
                {showNewProjectForm && (
                  <form onSubmit={handleProjectSubmit} style={{
                    padding: '8px',
                    borderRadius: '6px',
                    background: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.04)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}>
                    <input
                      type="text"
                      placeholder="Project Name..."
                      value={newProjName}
                      onChange={(e) => setNewProjName(e.target.value)}
                      autoFocus
                      style={{
                        width: '100%',
                        padding: '6px 8px',
                        borderRadius: '4px',
                        background: 'rgba(0, 0, 0, 0.35)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                        color: '#fff',
                        fontSize: '11.5px',
                        outline: 'none',
                      }}
                    />
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
                      <button type="submit" className="btn-flat btn-primary" style={{ padding: '3px 9px', fontSize: '10.5px' }}>
                        Create Project
                      </button>
                    </div>
                  </form>
                )}

                {/* Custom Interactive Workspace Dropdown Trigger */}
                <div ref={projectDropdownRef} style={{ position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => setProjectDropdownOpen(!projectDropdownOpen)}
                    style={{
                      width: '100%',
                      padding: '6px 10px',
                      borderRadius: '6px',
                      background: projectDropdownOpen ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.03)',
                      border: projectDropdownOpen ? '1px solid rgba(255, 255, 255, 0.12)' : '1px solid rgba(255, 255, 255, 0.06)',
                      boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.04)',
                      color: '#ededed',
                      fontSize: '12.5px',
                      fontFamily: "'JetBrains Mono', monospace",
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                      <span className="material-symbols-outlined" style={{ fontSize: '16px', color: activeProject ? '#ededed' : 'rgba(255,255,255,0.5)' }}>
                        {activeProject ? 'folder' : 'language'}
                      </span>
                      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 400 }}>
                        {activeProject ? activeProject.name : 'Global Workspace'}
                      </span>
                    </div>
                    <span
                      className="material-symbols-outlined"
                      style={{
                        fontSize: '14px',
                        color: 'rgba(255, 255, 255, 0.5)',
                        transform: projectDropdownOpen ? 'rotate(180deg)' : 'none',
                        transition: 'transform 0.15s ease',
                      }}
                    >
                      expand_more
                    </span>
                  </button>

                  {/* Floating Custom Popover Menu */}
                  {projectDropdownOpen && (
                    <div
                      style={{
                        position: 'absolute',
                        top: 'calc(100% + 6px)',
                        left: 0,
                        right: 0,
                        background: 'rgba(22, 22, 22, 0.95)',
                        backdropFilter: 'blur(24px)',
                        WebkitBackdropFilter: 'blur(24px)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                        borderRadius: '8px',
                        padding: '6px',
                        zIndex: 300,
                        boxShadow: '0 16px 40px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '3px',
                      }}
                    >
                      {/* Global Workspace Choice */}
                      <button
                        type="button"
                        onClick={() => {
                          onSelectProject?.(null)
                          setProjectDropdownOpen(false)
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '6px 8px',
                          borderRadius: '5px',
                          background: !activeProjectId ? 'rgba(255, 255, 255, 0.07)' : 'transparent',
                          border: !activeProjectId ? '1px solid rgba(255, 255, 255, 0.09)' : '1px solid transparent',
                          cursor: 'pointer',
                          textAlign: 'left',
                          transition: 'background 0.15s ease',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span className="material-symbols-outlined" style={{ fontSize: '15px', color: !activeProjectId ? '#ededed' : 'rgba(255,255,255,0.5)' }}>
                            language
                          </span>
                          <span style={{ fontSize: '12.5px', fontFamily: "'JetBrains Mono', monospace", color: !activeProjectId ? '#ededed' : 'rgba(255,255,255,0.6)', fontWeight: 400 }}>
                            Global Workspace
                          </span>
                        </div>
                        {!activeProjectId && (
                          <span className="material-symbols-outlined" style={{ fontSize: '13px', color: '#ededed' }}>
                            check
                          </span>
                        )}
                      </button>

                      <div style={{ height: '1px', background: 'rgba(255, 255, 255, 0.06)', margin: '2px 0' }} />

                      {/* Project List Header */}
                      <div style={{
                        fontSize: '9px',
                        fontFamily: "'JetBrains Mono', monospace",
                        color: 'rgba(255, 255, 255, 0.4)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.12em',
                        padding: '3px 6px 1px',
                      }}>
                        Projects ({projects.length})
                      </div>

                      {/* Projects List */}
                      <div style={{ maxHeight: '180px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        {projects.length === 0 ? (
                          <div style={{ padding: '8px', fontSize: '10.5px', color: 'rgba(255,255,255,0.4)', fontFamily: 'JetBrains Mono', textAlign: 'center' }}>
                            No projects created
                          </div>
                        ) : (
                          projects.map((p) => {
                            const isSelected = p.id === activeProjectId
                            return (
                              <div
                                key={p.id}
                                onClick={() => {
                                  onSelectProject?.(p.id)
                                  setProjectDropdownOpen(false)
                                }}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  padding: '5px 8px',
                                  borderRadius: '5px',
                                  background: isSelected ? 'rgba(255, 255, 255, 0.07)' : 'transparent',
                                  border: isSelected ? '1px solid rgba(255, 255, 255, 0.09)' : '1px solid transparent',
                                  cursor: 'pointer',
                                  transition: 'background 0.15s ease',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                                  <span className="material-symbols-outlined" style={{ fontSize: '15px', color: isSelected ? '#ededed' : 'rgba(255,255,255,0.5)' }}>
                                    folder
                                  </span>
                                  <span style={{
                                    fontSize: '12.5px', fontFamily: "'JetBrains Mono', monospace",
                                    color: isSelected ? '#ededed' : 'rgba(255,255,255,0.7)', fontWeight: isSelected ? 500 : 400,
                                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                                  }}>
                                    {p.name}
                                  </span>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <span className="pill-badge" style={{ fontSize: '8px', padding: '1px 5px' }}>
                                    {p.documents_count || 0} docs
                                  </span>
                                  {isSelected && (
                                    <span className="material-symbols-outlined" style={{ fontSize: '13px', color: '#ededed' }}>
                                      check
                                    </span>
                                  )}
                                </div>
                              </div>
                            )
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          <div
            onClick={() => onSelectProject?.(null)}
            title={activeProject ? `Active: ${activeProject.name}` : 'Global Workspace'}
            style={{
              width: '100%', height: '32px', borderRadius: '6px',
              background: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid rgba(255, 255, 255, 0.06)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer',
              transition: 'background 0.15s ease',
            }}
            onMouseEnter={e => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.06)'}
            onMouseLeave={e => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.03)'}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#ededed' }}>
              folder
            </span>
          </div>
        )}
      </div>

      {/* New Chat Primary Action Button */}
      <div style={{ padding: isCollapsed ? '0 8px 10px' : '0 12px 10px' }}>
        <button
          onClick={() => {
            if (isTemporaryChat) onToggleTemporaryChat?.(false)
            onNewChat?.()
          }}
          title="Start a new session"
          className="btn-flat btn-primary"
          style={{
            width: '100%',
            padding: isCollapsed ? '9px 0' : '8px 12px',
            justifyContent: isCollapsed ? 'center' : 'flex-start',
            fontSize: '13.5px',
            borderRadius: '6px',
            fontWeight: 500,
            boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 2px 6px rgba(0,0,0,0.3)',
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: '17px' }}>add</span>
          {!isCollapsed && <span>New Session</span>}
        </button>
      </div>

      {/* Previous Sessions List Section */}
      <div style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        padding: isCollapsed ? '4px 6px' : '4px 8px',
        borderTop: '1px solid rgba(255, 255, 255, 0.06)',
      }}>
        {!isCollapsed && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '8px 4px 6px' }}>
            <div
              style={{
                fontSize: '10px',
                fontFamily: "'JetBrains Mono', monospace",
                color: 'rgba(255, 255, 255, 0.45)',
                textTransform: 'uppercase',
                letterSpacing: '0.12em',
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                cursor: 'pointer',
                userSelect: 'none',
              }}
              onClick={() => toggleSection('sessions')}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <span className="material-symbols-outlined" style={{
                  fontSize: '13px',
                  transform: collapsedSections.sessions ? 'rotate(-90deg)' : 'none',
                  transition: 'transform 0.15s ease',
                }}>
                  expand_more
                </span>
                {activeProject ? `Project: ${activeProject.name}` : 'Chats'}
              </span>
            </div>

            {/* Session Search Input */}
            {!collapsedSections.sessions && (
              <div style={{ position: 'relative', width: '100%' }}>
                <span className="material-symbols-outlined" style={{
                  position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)',
                  fontSize: '13px', color: 'rgba(255, 255, 255, 0.35)', pointerEvents: 'none',
                }}>
                  search
                </span>
                <input
                  type="text"
                  placeholder="Filter sessions..."
                  value={sessionSearch}
                  onChange={(e) => setSessionSearch(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '5px 22px 5px 26px',
                    borderRadius: '5px',
                    background: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid rgba(255, 255, 255, 0.07)',
                    color: '#ededed',
                    fontSize: '11.5px',
                    fontFamily: "'Inter', sans-serif",
                    outline: 'none',
                    transition: 'border-color 0.15s ease',
                  }}
                  onFocus={e => e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.18)'}
                  onBlur={e => e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.07)'}
                />
                {sessionSearch && (
                  <button
                    onClick={() => setSessionSearch('')}
                    style={{
                      position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)',
                      background: 'none', border: 'none', color: 'rgba(255, 255, 255, 0.5)', cursor: 'pointer', padding: 0,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: '12px' }}>close</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {!collapsedSections.sessions && (
          <div style={{
            flex: 1,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            paddingTop: '2px',
          }}>
            {filteredSessions.length === 0 ? (
              !isCollapsed && (
                <div style={{ padding: '16px 8px', fontSize: '11px', color: 'rgba(255,255,255,0.35)', fontFamily: 'JetBrains Mono', textAlign: 'center' }}>
                  {sessionSearch ? 'No matching chats' : activeProject ? 'No project chats yet' : 'No chats yet'}
                </div>
              )
            ) : (
              <>
                {/* Pinned Group */}
                {!isCollapsed && pinnedSessions.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <div style={{
                      fontSize: '9.5px', fontFamily: "'JetBrains Mono', monospace",
                      color: 'rgba(255, 255, 255, 0.5)', textTransform: 'uppercase', letterSpacing: '0.12em',
                      padding: '2px 6px', display: 'flex', alignItems: 'center', gap: '4px',
                    }}>
                      <span className="material-symbols-outlined" style={{ fontSize: '12px', color: '#ededed' }}>push_pin</span>
                      Pinned
                    </div>
                    {pinnedSessions.map(renderSessionItem)}
                  </div>
                )}

                {/* Date Grouped Unpinned Sessions */}
                {isCollapsed ? (
                  filteredSessions.map(renderSessionItem)
                ) : (
                  <>
                    {groupedUnpinned.today.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <div style={{
                          fontSize: '9.5px', fontFamily: "'JetBrains Mono', monospace",
                          color: 'rgba(255, 255, 255, 0.4)', textTransform: 'uppercase', letterSpacing: '0.12em',
                          padding: '2px 6px',
                        }}>
                          Today
                        </div>
                        {groupedUnpinned.today.map(renderSessionItem)}
                      </div>
                    )}

                    {groupedUnpinned.yesterday.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <div style={{
                          fontSize: '9.5px', fontFamily: "'JetBrains Mono', monospace",
                          color: 'rgba(255, 255, 255, 0.4)', textTransform: 'uppercase', letterSpacing: '0.12em',
                          padding: '2px 6px',
                        }}>
                          Yesterday
                        </div>
                        {groupedUnpinned.yesterday.map(renderSessionItem)}
                      </div>
                    )}

                    {groupedUnpinned.thisWeek.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <div style={{
                          fontSize: '9.5px', fontFamily: "'JetBrains Mono', monospace",
                          color: 'rgba(255, 255, 255, 0.4)', textTransform: 'uppercase', letterSpacing: '0.12em',
                          padding: '2px 6px',
                        }}>
                          This Week
                        </div>
                        {groupedUnpinned.thisWeek.map(renderSessionItem)}
                      </div>
                    )}

                    {groupedUnpinned.older.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <div style={{
                          fontSize: '9.5px', fontFamily: "'JetBrains Mono', monospace",
                          color: 'rgba(255, 255, 255, 0.4)', textTransform: 'uppercase', letterSpacing: '0.12em',
                          padding: '2px 6px',
                        }}>
                          Older
                        </div>
                        {groupedUnpinned.older.map(renderSessionItem)}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Navigation Section */}
      <nav style={{
        padding: '8px 10px',
        borderTop: '1px solid rgba(255, 255, 255, 0.06)',
        display: 'flex',
        flexDirection: 'column',
        gap: '2px',
      }}>
        {!isCollapsed && (
          <div style={{
            fontSize: '9.5px',
            fontFamily: "'JetBrains Mono', monospace",
            color: 'rgba(255, 255, 255, 0.4)',
            textTransform: 'uppercase',
            letterSpacing: '0.12em',
            padding: '2px 6px 4px',
          }}>
            Navigation
          </div>
        )}

        {navItems.map(({ path, icon, label }) => {
          const isActive = location.pathname.startsWith(path)

          return (
            <NavLink
              key={path}
              to={path}
              title={isCollapsed ? label : undefined}
              className={'sidebar-link' + (isActive ? ' active' : '')}
              style={{
                justifyContent: isCollapsed ? 'center' : 'flex-start',
                padding: isCollapsed ? '8px' : '6px 10px',
              }}
            >
              <span
                className="material-symbols-outlined"
                style={{
                  fontSize: '18px',
                  color: isActive ? '#ededed' : 'rgba(255, 255, 255, 0.45)',
                  transition: 'color 0.15s ease',
                }}
              >
                {icon}
              </span>
              {!isCollapsed && (
                <span style={{
                  color: isActive ? '#ededed' : 'rgba(255, 255, 255, 0.7)',
                  fontSize: '13.5px',
                  fontWeight: isActive ? 500 : 400,
                  letterSpacing: '-0.01em',
                }}>
                  {label}
                </span>
              )}
            </NavLink>
          )
        })}
      </nav>

      {/* Footer Settings & User Profile */}
      {(() => {
        const displayName = user?.user_metadata?.full_name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || 'Athena User'
        const userEmail = user?.email || ''
        const initial = displayName ? displayName.charAt(0).toUpperCase() : 'A'

        const handleLogout = async () => {
          try {
            if (signOut) {
              await signOut()
            }
          } catch (e) {
            console.error('Sign out error:', e)
          }
        }

        return (
          <div style={{
            padding: isCollapsed ? '12px 0' : '10px 12px',
            borderTop: '1px solid rgba(255, 255, 255, 0.06)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: isCollapsed ? 'center' : 'space-between',
            gap: isCollapsed ? '0' : '8px',
          }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: isCollapsed ? 'center' : 'flex-start',
                gap: '10px',
                minWidth: 0,
                flex: isCollapsed ? 'none' : 1,
              }}
              title={userEmail ? `${displayName} (${userEmail})` : displayName}
            >
              <div
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '50%',
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.1)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#ededed',
                  fontSize: '12px',
                  fontWeight: 600,
                  fontFamily: "'Inter', sans-serif",
                  flexShrink: 0,
                  cursor: isCollapsed ? 'pointer' : 'default',
                }}
                onClick={isCollapsed ? onOpenSettings : undefined}
              >
                {initial}
              </div>
              {!isCollapsed && (
                <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}>
                  <span style={{
                    fontSize: '12.5px',
                    fontWeight: 500,
                    color: '#ededed',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}>
                    {displayName}
                  </span>
                  {userEmail && (
                    <span style={{
                      fontSize: '10px',
                      fontFamily: "'JetBrains Mono', monospace",
                      color: 'rgba(255, 255, 255, 0.4)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}>
                      {userEmail}
                    </span>
                  )}
                </div>
              )}
            </div>

            {!isCollapsed && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Sign Out"
                  aria-label="Sign Out"
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'rgba(255, 255, 255, 0.45)',
                    cursor: 'pointer',
                    padding: '5px',
                    borderRadius: '5px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'color 0.15s ease, background 0.15s ease',
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.color = '#f87171'
                    e.currentTarget.style.background = 'rgba(248, 113, 113, 0.1)'
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.color = 'rgba(255, 255, 255, 0.45)'
                    e.currentTarget.style.background = 'none'
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>logout</span>
                </button>
              </div>
            )}
          </div>
        )
      })()}
    </aside>
  )
}
