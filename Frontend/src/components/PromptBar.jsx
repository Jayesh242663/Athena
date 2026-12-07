import { useState, useRef, useEffect } from 'react'
import { getModesForDomains, getStoredUserDomains, ALL_MODES, DOMAINS } from '../config/domainModes'
import { useAuth } from '../context/AuthContext'
import { apiUrl } from '../utils/apiClient'
export const RESPONSE_MODES = Object.values(ALL_MODES)

export default function PromptBar({
  placeholder = 'Type @ to target a specific document, or ask anything...',
  onSubmit,
  loading = false,
  disabled = false,
  value: externalValue,
  onChange: externalOnChange,
  mode = 'quick',
  onModeChange,
  activeProjectId = null,
  isGuest = false,
  guestToken = null,
  guestFingerprint = null,
  onGuestUploadSuccess = null,
}) {
  const { session } = useAuth()
  const [internalValue, setInternalValue] = useState('')

  const [focused, setFocused] = useState(false)
  const [availableDocs, setAvailableDocs] = useState([])
  const [mentionOpen, setMentionOpen] = useState(false)
  const [mentionFilter, setMentionFilter] = useState('')
  const [highlightIdx, setHighlightIdx] = useState(0)

  // Dynamic domain-aware modes and domains
  const [userDomains, setUserDomains] = useState(() => getStoredUserDomains() || ['analysis', 'coding'])
  const [activeModes, setActiveModes] = useState(() => {
    const domains = getStoredUserDomains()
    return getModesForDomains(domains)
  })

  // Cascading Flyout Submenu State
  const [hoveredDomainId, setHoveredDomainId] = useState(null)

  // Listen for domain changes from Onboarding or Settings
  useEffect(() => {
    const handleDomainsUpdated = (e) => {
      const updatedDomains = e.detail || getStoredUserDomains()
      setUserDomains(updatedDomains || ['analysis'])
      setActiveModes(getModesForDomains(updatedDomains))
    }

    window.addEventListener('athena_domains_updated', handleDomainsUpdated)
    window.addEventListener('storage', handleDomainsUpdated)
    return () => {
      window.removeEventListener('athena_domains_updated', handleDomainsUpdated)
      window.removeEventListener('storage', handleDomainsUpdated)
    }
  }, [])

  // Custom multi-model mode selector popover state
  const [modeDropdownOpen, setModeDropdownOpen] = useState(false)

  // Document upload state & ChatGPT-style attached files list
  const [uploadingDoc, setUploadingDoc] = useState(false)
  const [attachments, setAttachments] = useState([])
  const [isMultiLine, setIsMultiLine] = useState(false)

  const inputRef = useRef(null)
  const popoverRef = useRef(null)
  const modePopoverRef = useRef(null)
  const modeTriggerRef = useRef(null)
  const fileInputRef = useRef(null)

  const isControlled = externalValue !== undefined
  const value = isControlled ? externalValue : internalValue
  const setValue = isControlled ? externalOnChange : setInternalValue

  const activeModeObj = ALL_MODES[mode] || activeModes.find(m => m.id === mode) || activeModes[0] || ALL_MODES.quick

  // Helpers for file rendering & sizing
  const formatFileSize = (bytes) => {
    if (!bytes || bytes === 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
  }

  const getFileTypeInfo = (filename = '') => {
    const ext = filename.split('.').pop().toLowerCase()
    switch (ext) {
      case 'pdf':
        return { icon: 'picture_as_pdf', color: '#f87171', bg: 'rgba(239, 68, 68, 0.12)', label: 'PDF' }
      case 'docx':
      case 'doc':
        return { icon: 'description', color: '#60a5fa', bg: 'rgba(59, 130, 246, 0.12)', label: 'DOCX' }
      case 'csv':
      case 'xlsx':
      case 'xls':
        return { icon: 'table_chart', color: '#34d399', bg: 'rgba(16, 185, 129, 0.12)', label: 'CSV' }
      case 'txt':
      case 'md':
      case 'markdown':
        return { icon: 'article', color: '#fbbf24', bg: 'rgba(245, 158, 11, 0.12)', label: 'TXT' }
      case 'png':
      case 'jpg':
      case 'jpeg':
      case 'webp':
      case 'tiff':
      case 'bmp':
        return { icon: 'image', color: '#c084fc', bg: 'rgba(192, 132, 252, 0.12)', label: 'IMG' }
      default:
        return { icon: 'draft', color: '#94a3b8', bg: 'rgba(148, 163, 184, 0.12)', label: ext.toUpperCase() || 'FILE' }
    }
  }
  const getFileCategoryDetails = getFileTypeInfo

  // Handle direct file upload from PromptBar with ChatGPT-style progress tracking
  const handleFileChange = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    const tempId = 'att-' + Date.now()
    const newAtt = {
      id: tempId,
      name: file.name,
      size: file.size,
      status: 'uploading',
      progress: 25,
    }

    setAttachments(prev => [...prev, newAtt])
    setUploadingDoc(true)

    try {
      const formData = new FormData()
      formData.append('file', file)
      if (!isGuest && activeProjectId) {
        formData.append('project_id', activeProjectId)
      }

      const headers = {}
      if (isGuest) {
        if (guestToken) headers['X-Guest-Token'] = guestToken
        if (guestFingerprint) headers['X-Guest-Fingerprint'] = guestFingerprint
      } else if (session?.access_token) {
        headers['Authorization'] = `Bearer ${session.access_token}`
      }

      const uploadEndpoint = isGuest ? apiUrl('/api/guest/upload') : apiUrl('/api/documents/upload')
      const res = await fetch(uploadEndpoint, {
        method: 'POST',
        headers,
        body: formData,
      })

      if (!res.ok) {
        throw new Error('Upload failed')
      }

      const data = await res.json()
      setAttachments(prev =>
        prev.map(att =>
          att.id === tempId
            ? { ...att, status: 'ready', progress: 100, docId: data.document_id || data.document?.id || data.id }
            : att
        )
      )
      
      // Refresh available docs list
      fetchDocuments()
      if (isGuest && onGuestUploadSuccess) {
        onGuestUploadSuccess(data)
      }

      // Append @uploadedFilename tag to prompt text area
      const uploadedFilename = data.document?.filename || data.filename || file.name
      const currentText = typeof value === 'string' ? value : ''
      const prefix = currentText ? `${currentText.trim()} ` : ''
      setValue(`${prefix}@${uploadedFilename} `)

      inputRef.current?.focus()
    } catch (err) {
      console.error('File upload error in PromptBar:', err)
      setAttachments(prev =>
        prev.map(att =>
          att.id === tempId ? { ...att, status: 'error', progress: 0 } : att
        )
      )
    } finally {
      setUploadingDoc(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  const removeAttachment = (id) => {
    setAttachments(prev => prev.filter(att => att.id !== id))
  }


  // Fetch available documents for @ mention menu
  const fetchDocuments = () => {
    if (isGuest) {
      if (!guestToken) return
      const headers = { 'X-Guest-Token': guestToken }
      if (guestFingerprint) headers['X-Guest-Fingerprint'] = guestFingerprint
      fetch(apiUrl('/api/guest/status'), { headers })
        .then(res => (res.ok ? res.json() : null))
        .then(data => setAvailableDocs(data?.documents || []))
        .catch(err => console.error('Error fetching guest documents for @ mention:', err))
      return
    }
    if (!session?.access_token) {
      setAvailableDocs([])
      return
    }
    let url = apiUrl('/api/documents')
    if (activeProjectId) {
      url += `?project_id=${activeProjectId}`
    }
    const headers = { Authorization: `Bearer ${session.access_token}` }
    fetch(url, { headers })
      .then(res => (res.ok ? res.json() : []))
      .then(docs => setAvailableDocs(Array.isArray(docs) ? docs : []))
      .catch(err => console.error('Error fetching documents for @ mention:', err))
  }

  useEffect(() => {
    fetchDocuments()
  }, [activeProjectId, session?.access_token, isGuest, guestToken])


  // Close mention popup & mode dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target) && inputRef.current && !inputRef.current.contains(e.target)) {
        setMentionOpen(false)
      }
      const clickedInsidePopover = modePopoverRef.current && modePopoverRef.current.contains(e.target)
      const clickedInsideTrigger = modeTriggerRef.current && modeTriggerRef.current.contains(e.target)
      if (!clickedInsidePopover && !clickedInsideTrigger) {
        setModeDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Auto-grow textarea and detect multi-line layout shift
  useEffect(() => {
    if (!inputRef.current) return
    inputRef.current.style.height = 'auto'
    const scrollH = inputRef.current.scrollHeight

    const hasNewline = typeof value === 'string' && value.includes('\n')
    const wraps = scrollH > 40
    const multi = Boolean(value && (hasNewline || wraps))

    setIsMultiLine(multi)

    if (multi) {
      inputRef.current.style.height = `${Math.min(scrollH, 140)}px`
    } else {
      inputRef.current.style.height = '34px'
    }
  }, [value])

  const handleInputChange = (e) => {
    const newVal = e.target.value
    setValue(newVal)

    if (inputRef.current) {
      inputRef.current.style.height = 'auto'
      const scrollH = inputRef.current.scrollHeight
      const multi = Boolean(newVal && (newVal.includes('\n') || scrollH > 40))
      setIsMultiLine(multi)
      inputRef.current.style.height = multi ? `${Math.min(scrollH, 140)}px` : '34px'
    }

    // Detect @ symbol typing
    const cursor = e.target.selectionStart || newVal.length
    const textBeforeCursor = newVal.slice(0, cursor)
    const atMatch = textBeforeCursor.match(/@([a-zA-Z0-9_\-\.]*)$/)

    if (atMatch) {
      setMentionOpen(true)
      setMentionFilter(atMatch[1].toLowerCase())
      setHighlightIdx(0)
    } else {
      setMentionOpen(false)
    }
  }

  const selectDocumentMention = (filename) => {
    const cursor = inputRef.current?.selectionStart || value.length
    const textBeforeCursor = value.slice(0, cursor)
    const textAfterCursor = value.slice(cursor)
    
    // Replace current @pattern with @filename
    const newBefore = textBeforeCursor.replace(/@([a-zA-Z0-9_\-\.]*)$/, `@${filename} `)
    const finalVal = newBefore + textAfterCursor
    
    setValue(finalVal)
    setMentionOpen(false)
    inputRef.current?.focus()
  }

  const filteredDocs = availableDocs.filter(d => 
    !mentionFilter || d.filename.toLowerCase().includes(mentionFilter)
  )

  const handleSubmit = (e) => {
    e?.preventDefault()
    if (!value || !value.trim() || loading || disabled) return
    if (onSubmit) {
      onSubmit(value.trim())
      if (!isControlled) setInternalValue('')
      setAttachments([])
      setMentionOpen(false)
      setIsMultiLine(false)
      if (inputRef.current) {
        inputRef.current.style.height = '34px'
      }
    }
  }


  const handleKeyDown = (e) => {
    if (mentionOpen && filteredDocs.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setHighlightIdx((prev) => (prev + 1) % filteredDocs.length)
        return
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setHighlightIdx((prev) => (prev - 1 + filteredDocs.length) % filteredDocs.length)
        return
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        selectDocumentMention(filteredDocs[highlightIdx].filename)
        return
      } else if (e.key === 'Escape') {
        setMentionOpen(false)
        return
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }

  return (

    <form onSubmit={handleSubmit} style={{ width: '100%', maxWidth: '960px', margin: '0 auto', position: 'relative' }}>
      
      {/* Hidden File Input for Document Attachment */}
      <input
        ref={fileInputRef}
        type="file"
        onChange={handleFileChange}
        accept=".pdf,.docx,.doc,.txt,.csv,.md,.json"
        style={{ display: 'none' }}
      />

      {/* Custom Cascading Multi-Section Mode Selector Floating Popover */}
      {modeDropdownOpen && (
        <div
          ref={modePopoverRef}
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 10px)',
            left: '8px',
            zIndex: 300,
            display: 'flex',
            alignItems: 'flex-end',
            gap: '6px',
            animation: 'fadeIn 0.16s cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          {/* Primary Parent Menu Card */}
          <div
            style={{
              width: '216px',
              background: '#171717',
              border: '1px solid #2e2e2e',
              borderTop: '1px solid rgba(255, 255, 255, 0.15)',
              borderRadius: '10px',
              padding: '6px',
              boxShadow: '0 18px 48px rgba(0, 0, 0, 0.85)',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
              backdropFilter: 'blur(20px)',
            }}
          >
            <div style={{
              padding: '6px 8px 3px',
              fontSize: '9px',
              fontFamily: "'JetBrains Mono', monospace",
              color: 'rgba(255, 255, 255, 0.65)',
              textTransform: 'uppercase',
              letterSpacing: '0.14em',
              fontWeight: 700,
            }}>
              Direct Reasoning
            </div>

            {/* Direct Core Modes */}
            {[ALL_MODES.quick, ALL_MODES.compact].map((m) => {
              const isSelected = m.id === mode
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onModeChange?.(m.id)
                    setModeDropdownOpen(false)
                    setHoveredDomainId(null)
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '7px 9px',
                    borderRadius: '6px',
                    background: isSelected ? '#262626' : 'transparent',
                    border: isSelected ? '1px solid #3e3e3e' : '1px solid transparent',
                    cursor: 'pointer',
                    color: '#ffffff',
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: '11.5px',
                    fontWeight: isSelected ? 600 : 500,
                    transition: 'all 0.14s ease',
                    textAlign: 'left',
                    width: '100%',
                  }}
                  onMouseEnter={(e) => {
                    setHoveredDomainId(null)
                    if (!isSelected) {
                      e.currentTarget.style.background = '#222222'
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isSelected) {
                      e.currentTarget.style.background = 'transparent'
                    }
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="material-symbols-outlined" style={{ fontSize: '15px', color: '#a1a1a1' }}>
                      {m.icon}
                    </span>
                    <span style={{ color: '#ffffff' }}>{m.name}</span>
                  </div>
                  {isSelected && (
                    <span className="material-symbols-outlined" style={{ fontSize: '14px', color: '#ffffff' }}>
                      check
                    </span>
                  )}
                </button>
              )
            })}

            {/* Divider */}
            <div style={{ height: '1px', background: '#262626', margin: '4px 2px' }} />

            <div style={{
              padding: '4px 8px 3px',
              fontSize: '9px',
              fontFamily: "'JetBrains Mono', monospace",
              color: '#737373',
              textTransform: 'uppercase',
              letterSpacing: '0.14em',
              fontWeight: 600,
            }}>
              Domain Modes
            </div>

            {/* Domain Sub-sections with Flyout Chevron Arrow (Grey text, white on hover) */}
            {DOMAINS.map((domain) => {
              const isHovered = hoveredDomainId === domain.id
              const containsActiveMode = domain.modeIds.includes(mode)

              return (
                <div
                  key={domain.id}
                  onMouseEnter={() => setHoveredDomainId(domain.id)}
                  onClick={() => setHoveredDomainId(domain.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '7px 9px',
                    borderRadius: '6px',
                    background: isHovered ? '#242424' : 'transparent',
                    border: isHovered ? '1px solid #383838' : '1px solid transparent',
                    cursor: 'pointer',
                    color: isHovered ? '#ffffff' : containsActiveMode ? domain.color : '#a1a1a1',
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: '11.5px',
                    fontWeight: isHovered ? 600 : 500,
                    transition: 'all 0.14s ease',
                    userSelect: 'none',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span
                      className="material-symbols-outlined"
                      style={{
                        fontSize: '15px',
                        color: '#a1a1a1',
                        opacity: isHovered || containsActiveMode ? 1 : 0.8,
                        transition: 'opacity 0.14s ease',
                      }}
                    >
                      {domain.icon}
                    </span>
                    <span style={{ whiteSpace: 'nowrap', color: isHovered ? '#ffffff' : '#a1a1a1', transition: 'color 0.14s ease' }}>
                      {domain.shortName}
                    </span>
                  </div>

                  <span
                    className="material-symbols-outlined"
                    style={{
                      fontSize: '14px',
                      color: isHovered ? '#ffffff' : '#666666',
                      transition: 'all 0.14s ease',
                    }}
                  >
                    chevron_right
                  </span>
                </div>
              )
            })}
          </div>

          {/* Secondary Submenu Flyout (Athena Matched Palette) */}
          {hoveredDomainId && (
            <div
              style={{
                width: '196px',
                background: '#171717',
                border: '1px solid #2e2e2e',
                borderTop: '1px solid rgba(255, 255, 255, 0.15)',
                borderRadius: '10px',
                padding: '6px',
                boxShadow: '0 18px 48px rgba(0, 0, 0, 0.9)',
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
                backdropFilter: 'blur(20px)',
                animation: 'fadeIn 0.14s cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            >
              {(() => {
                const dom = DOMAINS.find(d => d.id === hoveredDomainId)
                if (!dom) return null
                const modesForDom = dom.modeIds.map(id => ALL_MODES[id]).filter(Boolean)

                return (
                  <>
                    <div style={{
                      padding: '5px 8px 4px',
                      fontSize: '9px',
                      fontFamily: "'JetBrains Mono', monospace",
                      color: '#ffffff',
                      textTransform: 'uppercase',
                      letterSpacing: '0.14em',
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}>
                      <span className="material-symbols-outlined" style={{ fontSize: '13px', color: '#a1a1a1' }}>
                        {dom.icon}
                      </span>
                      <span style={{ color: '#ffffff' }}>{dom.shortName}</span>
                    </div>

                    <div style={{ height: '1px', background: '#262626', margin: '2px 2px 4px' }} />

                    {modesForDom.map((m) => {
                      const isSelected = m.id === mode
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            onModeChange?.(m.id)
                            setModeDropdownOpen(false)
                            setHoveredDomainId(null)
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '7px 9px',
                            borderRadius: '6px',
                            background: isSelected ? '#262626' : 'transparent',
                            border: isSelected ? '1px solid #3e3e3e' : '1px solid transparent',
                            cursor: 'pointer',
                            color: '#ffffff',
                            fontFamily: "'JetBrains Mono', monospace",
                            fontSize: '11.5px',
                            fontWeight: isSelected ? 600 : 500,
                            transition: 'all 0.14s ease',
                            textAlign: 'left',
                            width: '100%',
                          }}
                          onMouseEnter={(e) => {
                            if (!isSelected) {
                              e.currentTarget.style.background = '#222222'
                            }
                          }}
                          onMouseLeave={(e) => {
                            if (!isSelected) {
                              e.currentTarget.style.background = 'transparent'
                            }
                          }}
                        >
                          {/* Grey Material Symbol Icon */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span className="material-symbols-outlined" style={{ fontSize: '15px', color: '#a1a1a1' }}>
                              {m.icon}
                            </span>
                            <span style={{ color: '#ffffff' }}>{m.name}</span>
                          </div>

                          {isSelected && (
                            <span className="material-symbols-outlined" style={{ fontSize: '14px', color: '#ededed' }}>
                              check
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </>
                )
              })()}
            </div>
          )}
        </div>
      )}

      {/* Glassmorphic @ File Mention Auto-Complete Popover */}
      {mentionOpen && (
        <div
          ref={popoverRef}
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 12px)',
            left: '120px',
            width: '340px',
            maxHeight: '260px',
            background: '#1c1c1c',
            border: '1px solid #3e3e3e',
            borderRadius: '8px',
            padding: '8px',
            zIndex: 200,
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            overflowY: 'auto',
          }}
        >
          <div style={{
            padding: '6px 10px 4px',
            fontSize: '9px',
            fontFamily: "'JetBrains Mono', monospace",
            color: '#a1a1a1',
            textTransform: 'uppercase',
            letterSpacing: '0.15em',
            display: 'flex', alignItems: 'center', gap: '6px',
          }}>
            <span className="material-symbols-outlined" style={{ fontSize: '14px', color: '#a1a1a1' }}>alternate_email</span>
            Target Document Context ({filteredDocs.length})
          </div>

          {filteredDocs.length === 0 ? (
            <div style={{ padding: '12px', fontSize: '11px', color: '#a1a1a1', textAlign: 'center' }}>
              No matching files found
            </div>
          ) : (
            filteredDocs.map((doc, idx) => {
              const isSelected = idx === highlightIdx
              return (
                <button
                  key={doc.id || doc.filename}
                  type="button"
                  onClick={() => selectDocumentMention(doc.filename)}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    background: isSelected ? '#242424' : 'transparent',
                    border: isSelected ? '1px solid #3e3e3e' : '1px solid transparent',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '18px', color: '#a1a1a1' }}>
                    {doc.file_type === 'csv' ? 'table_chart' : doc.file_type === 'pdf' ? 'description' : 'article'}
                  </span>
                  <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    <span style={{
                      fontFamily: "'JetBrains Mono', monospace",
                      fontSize: '12px',
                      fontWeight: 600,
                      color: '#ededed',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}>
                      @{doc.filename}
                    </span>
                    <span style={{ fontSize: '9px', color: '#666', textTransform: 'uppercase' }}>
                      {doc.file_type} • Direct Target Search
                    </span>
                  </div>
                </button>
              )
            })
          )}
        </div>
      )}

      {/* Global CSS Animation Styles */}
      <style>{`
        @keyframes spinAttachment {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes slideUpAttachment {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes pulseUploadingRing {
          0% { box-shadow: 0 0 0 0 rgba(192, 193, 255, 0.4); }
          70% { box-shadow: 0 0 0 6px rgba(192, 193, 255, 0); }
          100% { box-shadow: 0 0 0 0 rgba(192, 193, 255, 0); }
        }
      `}</style>

      {/* ChatGPT-style Uploading & Attached Documents Pill Row (Floating Above Prompt Bar) */}
      {attachments.length > 0 && (
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '8px',
          padding: '0 4px',
          marginBottom: '10px',
          animation: 'slideUpAttachment 0.22s cubic-bezier(0.16, 1, 0.3, 1)',
        }}>
          {attachments.map((att) => {
            const info = getFileTypeInfo(att.name)
            const isUploading = att.status === 'uploading'
            const isError = att.status === 'error'

            return (
              <div
                key={att.id}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '7px 12px 7px 9px',
                  background: isError ? 'rgba(239, 68, 68, 0.12)' : '#181818',
                  border: isError ? '1px solid rgba(239, 68, 68, 0.4)' : isUploading ? '1px solid rgba(192, 193, 255, 0.35)' : '1px solid #2e2e2e',
                  borderTop: isError ? '1px solid rgba(239, 68, 68, 0.5)' : '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: '12px',
                  maxWidth: '340px',
                  position: 'relative',
                  backdropFilter: 'blur(20px)',
                  boxShadow: '0 10px 28px rgba(0, 0, 0, 0.75)',
                  transition: 'all 0.2s ease',
                }}
              >
                {/* File Icon / Circular Spinning Loader */}
                <div
                  style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '8px',
                    background: isError ? 'rgba(239, 68, 68, 0.2)' : info.bg,
                    border: `1px solid ${isError ? 'rgba(239, 68, 68, 0.3)' : 'rgba(255, 255, 255, 0.08)'}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    position: 'relative',
                  }}
                >
                  {isUploading ? (
                    <span
                      className="material-symbols-outlined"
                      style={{
                        fontSize: '18px',
                        color: '#c0c1ff',
                        animation: 'spinAttachment 0.9s linear infinite',
                      }}
                    >
                      progress_activity
                    </span>
                  ) : (
                    <span
                      className="material-symbols-outlined"
                      style={{
                        fontSize: '18px',
                        color: isError ? '#ef4444' : info.color,
                      }}
                    >
                      {isError ? 'error' : info.icon}
                    </span>
                  )}
                </div>

                {/* Details Column */}
                <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0, flex: 1 }}>
                  <span
                    title={att.name}
                    style={{
                      fontFamily: "'Inter', sans-serif",
                      fontSize: '12.5px',
                      fontWeight: 600,
                      color: '#ededed',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      lineHeight: 1.25,
                    }}
                  >
                    {att.name}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
                    <span
                      style={{
                        fontSize: '10px',
                        fontFamily: "'JetBrains Mono', monospace",
                        color: isError ? '#f87171' : '#888',
                        fontWeight: 500,
                      }}
                    >
                      {isError ? (att.error || 'Upload failed') : formatFileSize(att.size)}
                    </span>
                  </div>
                </div>

                {/* Remove / Cancel Button */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    removeAttachment(att.id, att.name)
                  }}
                  title="Remove attached document"
                  style={{
                    width: '22px',
                    height: '22px',
                    borderRadius: '50%',
                    background: 'transparent',
                    border: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: '#888',
                    padding: 0,
                    flexShrink: 0,
                    transition: 'all 0.15s ease',
                    marginLeft: '4px',
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.12)'
                    e.currentTarget.style.color = '#fff'
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.background = 'transparent'
                    e.currentTarget.style.color = '#888'
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>
                    close
                  </span>
                </button>
              </div>
            )
          })}
        </div>
      )}

      {/* Main Prompt Card */}
      <div
        className="prompt-card"
        style={{
          borderRadius: isMultiLine ? '20px' : '9999px',
          padding: isMultiLine ? '12px 14px 10px' : '8px 12px',
          transition: 'all 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {isMultiLine ? (
          /* Multi-line Stacked Layout (Prompt Written ABOVE Direct Reasoning & File Upload) */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '100%' }}>
            {/* Upper Prompt Text Area Input */}
            <textarea
              ref={inputRef}
              rows={1}
              value={value}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={placeholder}
              disabled={disabled}
              className="prompt-textarea-scrollbar"
              style={{
                width: '100%',
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: '#ededed',
                fontSize: '15px',
                fontFamily: "'Inter', sans-serif",
                resize: 'none',
                minHeight: '44px',
                maxHeight: '140px',
                overflowY: 'auto',
                lineHeight: 1.5,
                padding: '4px 6px',
              }}
            />

            {/* Bottom Actions Row (Controls strictly underneath prompt) */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
              {/* Left Action Buttons: Direct Reasoning + Upload File */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {/* Mode Selector Pill */}
                <div ref={modeTriggerRef} style={{ display: 'flex', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => setModeDropdownOpen(!modeDropdownOpen)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '6px 12px',
                      background: modeDropdownOpen ? '#242424' : 'rgba(36, 36, 36, 0.8)',
                      border: '1px solid #3e3e3e',
                      borderRadius: '100px',
                      color: '#ededed',
                      cursor: 'pointer',
                      fontSize: '11px',
                      fontFamily: "'JetBrains Mono', monospace",
                      fontWeight: 600,
                      outline: 'none',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: '15px', color: '#a1a1a1' }}>
                      {activeModeObj.icon}
                    </span>
                    <span>{activeModeObj.name}</span>
                    <span
                      className="material-symbols-outlined"
                      style={{
                        fontSize: '14px',
                        color: '#a1a1a1',
                        transform: modeDropdownOpen ? 'rotate(180deg)' : 'none',
                        transition: 'transform 0.15s ease',
                      }}
                    >
                      expand_more
                    </span>
                  </button>
                </div>

                {/* Upload File Button */}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingDoc || disabled}
                  title="Upload a document to workspace"
                  style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '50%',
                    background: 'rgba(36, 36, 36, 0.8)',
                    border: '1px solid #3e3e3e',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: uploadingDoc ? 'not-allowed' : 'pointer',
                    opacity: uploadingDoc ? 0.7 : 1,
                    transition: 'all 0.15s ease',
                    flexShrink: 0,
                  }}
                  onMouseEnter={e => {
                    if (!uploadingDoc) {
                      e.currentTarget.style.background = '#242424'
                      const icon = e.currentTarget.querySelector('.material-symbols-outlined')
                      if (icon) icon.style.color = '#ededed'
                    }
                  }}
                  onMouseLeave={e => {
                    if (!uploadingDoc) {
                      e.currentTarget.style.background = 'rgba(36, 36, 36, 0.8)'
                      const icon = e.currentTarget.querySelector('.material-symbols-outlined')
                      if (icon) icon.style.color = '#a1a1a1'
                    }
                  }}
                >
                  <span className="material-symbols-outlined" style={{
                    fontSize: '18px',
                    color: '#a1a1a1',
                    transition: 'color 0.15s ease',
                  }}>
                    {uploadingDoc ? 'sync' : 'attach_file'}
                  </span>
                </button>
              </div>

              {/* Right Action Button: Send Message */}
              <button
                type="submit"
                disabled={loading || disabled || !value?.trim()}
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '50%',
                  background: loading || !value?.trim() ? '#242424' : '#ededed',
                  border: '1px solid #3e3e3e',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: loading || !value?.trim() ? 'not-allowed' : 'pointer',
                  opacity: loading || !value?.trim() ? 0.5 : 1,
                  transition: 'all 0.15s ease',
                  flexShrink: 0,
                }}
              >
                <span className="material-symbols-outlined" style={{
                  fontSize: '19px', color: loading || !value?.trim() ? '#666' : '#000',
                  fontWeight: 600,
                }}>
                  {loading ? 'hourglass_top' : 'arrow_forward'}
                </span>
              </button>
            </div>
          </div>
        ) : (
          /* Single-line Row Layout */
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '4px 8px' }}>
            {/* Custom Mode Selector Trigger Button (Far Left) */}
            <div ref={modeTriggerRef} style={{ display: 'flex', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => setModeDropdownOpen(!modeDropdownOpen)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  background: modeDropdownOpen ? '#242424' : 'rgba(36, 36, 36, 0.8)',
                  border: '1px solid #3e3e3e',
                  borderRadius: '100px',
                  color: '#ededed',
                  cursor: 'pointer',
                  fontSize: '11px',
                  fontFamily: "'JetBrains Mono', monospace",
                  fontWeight: 600,
                  outline: 'none',
                  transition: 'all 0.15s ease',
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '15px', color: '#a1a1a1' }}>
                  {activeModeObj.icon}
                </span>
                <span>{activeModeObj.name}</span>
                <span
                  className="material-symbols-outlined"
                  style={{
                    fontSize: '14px',
                    color: '#a1a1a1',
                    transform: modeDropdownOpen ? 'rotate(180deg)' : 'none',
                    transition: 'transform 0.15s ease',
                  }}
                >
                  expand_more
                </span>
              </button>
            </div>

            {/* Add / Upload Document Button */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingDoc || disabled}
              title="Upload a document to workspace"
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                background: 'rgba(36, 36, 36, 0.8)',
                border: '1px solid #3e3e3e',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: uploadingDoc ? 'not-allowed' : 'pointer',
                opacity: uploadingDoc ? 0.7 : 1,
                transition: 'all 0.15s ease',
                flexShrink: 0,
              }}
              onMouseEnter={e => {
                if (!uploadingDoc) {
                  e.currentTarget.style.background = '#242424'
                  const icon = e.currentTarget.querySelector('.material-symbols-outlined')
                  if (icon) icon.style.color = '#ededed'
                }
              }}
              onMouseLeave={e => {
                if (!uploadingDoc) {
                  e.currentTarget.style.background = 'rgba(36, 36, 36, 0.8)'
                  const icon = e.currentTarget.querySelector('.material-symbols-outlined')
                  if (icon) icon.style.color = '#a1a1a1'
                }
              }}
            >
              <span className="material-symbols-outlined" style={{
                fontSize: '18px',
                color: '#a1a1a1',
                transition: 'color 0.15s ease',
              }}>
                {uploadingDoc ? 'sync' : 'attach_file'}
              </span>
            </button>

            {/* Text Area Input */}
            <textarea
              ref={inputRef}
              rows={1}
              value={value}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={placeholder}
              disabled={disabled}
              className="prompt-textarea-scrollbar"
              style={{
                flex: 1,
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: '#ededed',
                fontSize: '15px',
                fontFamily: "'Inter', sans-serif",
                resize: 'none',
                minHeight: '34px',
                maxHeight: '140px',
                lineHeight: 1.5,
                padding: '4px 8px',
              }}
            />

            {/* Send Message Button */}
            <button
              type="submit"
              disabled={loading || disabled || !value?.trim()}
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                background: loading || !value?.trim() ? '#242424' : '#ededed',
                border: '1px solid #3e3e3e',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: loading || !value?.trim() ? 'not-allowed' : 'pointer',
                opacity: loading || !value?.trim() ? 0.5 : 1,
                transition: 'all 0.15s ease',
                flexShrink: 0,
              }}
            >
              <span className="material-symbols-outlined" style={{
                fontSize: '20px', color: loading || !value?.trim() ? '#666' : '#000',
                fontWeight: 600,
              }}>
                {loading ? 'hourglass_top' : 'arrow_forward'}
              </span>
            </button>
          </div>
        )}
      </div>
    </form>
  )
}
