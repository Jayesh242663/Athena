import { useState, useEffect } from 'react'
import { DOMAINS, getModesForDomains, getStoredUserDomains, saveStoredUserDomains } from '../config/domainModes'
import { useAuth } from '../context/AuthContext'
import InteractiveDottedGrid from '../components/InteractiveDottedGrid'
import { apiUrl } from '../utils/apiClient'
import {
  DEFAULT_CONFIG,
  COUNTRIES_LANGUAGES,
  TONE_OPTIONS,
  LENGTH_OPTIONS,
} from '../components/ResponseCustomizer'

export default function SettingsPage({ onClearAllChats }) {
  const { session } = useAuth()
  const [activeTab, setActiveTab] = useState('general')

  // ── 1. General & Preferences State ──
  const [userDomains, setUserDomains] = useState(() => getStoredUserDomains() || ['analysis'])
  const [defaultMode, setDefaultMode] = useState(() => localStorage.getItem('athena_response_mode') || 'quick')
  const [streamResponse, setStreamResponse] = useState(() => localStorage.getItem('athena_stream_response') !== 'false')
  const [autoSaveSessions, setAutoSaveSessions] = useState(() => localStorage.getItem('athena_autosave_sessions') !== 'false')
  const [responseConfig, setResponseConfig] = useState(() => {
    try {
      const saved = localStorage.getItem('athena_response_config')
      return saved ? { ...DEFAULT_CONFIG, ...JSON.parse(saved) } : DEFAULT_CONFIG
    } catch (e) {
      return DEFAULT_CONFIG
    }
  })

  // ── 2. AI Engine & Models State ──
  const [llmProvider, setLlmProvider] = useState(() => localStorage.getItem('athena_llm_provider') || 'Gemini')
  const [llmTemperature, setLlmTemperature] = useState(0.2)
  const [geminiApiKey, setGeminiApiKey] = useState('')
  const [openaiApiKey, setOpenaiApiKey] = useState('')
  const [showGeminiKey, setShowGeminiKey] = useState(false)
  const [showOpenaiKey, setShowOpenaiKey] = useState(false)
  const [testStatus, setTestStatus] = useState(null)

  // Persona Profiles
  const [personalitiesList, setPersonalitiesList] = useState([])
  const [activeTestPersona, setActiveTestPersona] = useState(null)
  const [personaUploadLoading, setPersonaUploadLoading] = useState(false)
  const [activeChatPersona, setActiveChatPersona] = useState(() => {
    try {
      const saved = localStorage.getItem('athena_active_personality')
      return saved ? JSON.parse(saved) : null
    } catch (e) {
      return null
    }
  })

  // ── 3. Retrieval & Vision State ──
  const [minScore, setMinScore] = useState(() => localStorage.getItem('athena_min_score') || '0.40')
  const [topK, setTopK] = useState(8)
  const [ocrEngine, setOcrEngine] = useState(() => localStorage.getItem('athena_ocr_engine') || 'auto')
  const [ocrLanguage, setOcrLanguage] = useState(() => localStorage.getItem('athena_ocr_language') || 'eng')
  const [ocrConfidenceThreshold, setOcrConfidenceThreshold] = useState(0.60)

  // ── 4. System & Storage State ──
  const [cacheTTL, setCacheTTL] = useState(600)
  const [healthData, setHealthData] = useState(null)
  const [loadingHealth, setLoadingHealth] = useState(false)
  const [performanceStats, setPerformanceStats] = useState(null)
  const [loadingPerfStats, setLoadingPerfStats] = useState(false)

  // UI Feedback
  const [toast, setToast] = useState(null)
  const [confirmModal, setConfirmModal] = useState(null)
  const [typedConfirm, setTypedConfirm] = useState('')
  const [savedAnim, setSavedAnim] = useState(false)

  const getHeaders = () => {
    const headers = { 'Content-Type': 'application/json' }
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`
    }
    return headers
  }

  const showToast = (msg, type = 'info') => {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 3000)
  }

  // ── Data Fetching ──
  useEffect(() => {
    fetchBackendSettings()
    fetchOcrSettings()
    fetchPersonalities()
    fetchSystemHealth()
    fetchPerformanceStats()
  }, [session?.access_token])

  const fetchBackendSettings = async () => {
    try {
      const res = await fetch(apiUrl('/api/settings'), { headers: getHeaders() })
      if (res.ok) {
        const data = await res.json()
        if (data.llm_provider) {
          const providerCap = data.llm_provider.toLowerCase() === 'openai' ? 'OpenAI' : 'Gemini'
          setLlmProvider(providerCap)
          localStorage.setItem('athena_llm_provider', providerCap)
        }
        if (data.llm_temperature !== undefined) setLlmTemperature(data.llm_temperature)
        if (data.llm_top_k !== undefined) setTopK(data.llm_top_k)
        if (data.min_chunk_relevance_score !== undefined) setMinScore(data.min_chunk_relevance_score.toFixed(2))
        if (data.response_cache_ttl !== undefined) setCacheTTL(data.response_cache_ttl)
      }

      const resConf = await fetch(apiUrl('/api/settings/response-config'), { headers: getHeaders() })
      if (resConf.ok) {
        const confData = await resConf.json()
        if (confData?.response_config) {
          setResponseConfig(prev => ({ ...prev, ...confData.response_config }))
          localStorage.setItem('athena_response_config', JSON.stringify(confData.response_config))
        }
      }
    } catch (e) {
      console.log('Error loading backend settings:', e)
    }
  }

  const fetchOcrSettings = async () => {
    try {
      const res = await fetch(apiUrl('/api/settings/ocr'), { headers: getHeaders() })
      if (res.ok) {
        const data = await res.json()
        if (data.ocr_engine) {
          setOcrEngine(data.ocr_engine)
          localStorage.setItem('athena_ocr_engine', data.ocr_engine)
        }
        if (data.ocr_language) {
          setOcrLanguage(data.ocr_language)
          localStorage.setItem('athena_ocr_language', data.ocr_language)
        }
        if (data.ocr_confidence_threshold !== undefined) {
          setOcrConfidenceThreshold(data.ocr_confidence_threshold)
        }
      }
    } catch (e) {
      console.log('Error loading OCR settings:', e)
    }
  }

  const fetchPersonalities = async () => {
    try {
      const res = await fetch(apiUrl('/api/personalities'), { headers: getHeaders() })
      if (res.ok) {
        const data = await res.json()
        setPersonalitiesList(data || [])
        if (data && data.length > 0 && !activeTestPersona) {
          setActiveTestPersona(data[0])
        }
      }
    } catch (e) {
      console.error('Failed to load personalities:', e)
    }
  }

  const fetchSystemHealth = async () => {
    setLoadingHealth(true)
    try {
      const res = await fetch(apiUrl('/api/settings/health'), { headers: getHeaders() })
      if (res.ok) {
        const data = await res.json()
        setHealthData(data)
      }
    } catch (e) {
      console.log('Error loading health data:', e)
    } finally {
      setLoadingHealth(false)
    }
  }

  const fetchPerformanceStats = async () => {
    setLoadingPerfStats(true)
    try {
      const res = await fetch(apiUrl('/api/performance/stats'), { headers: getHeaders() })
      if (res.ok) {
        const data = await res.json()
        setPerformanceStats(data)
      }
    } catch (e) {
      console.log('Error loading performance stats:', e)
    } finally {
      setLoadingPerfStats(false)
    }
  }

  // ── Actions ──
  const handleSaveSettings = async () => {
    try {
      // LocalStorage persistence
      localStorage.setItem('athena_response_mode', defaultMode)
      localStorage.setItem('athena_min_score', minScore)
      localStorage.setItem('athena_llm_provider', llmProvider)
      localStorage.setItem('athena_llm_temperature', String(llmTemperature))
      localStorage.setItem('athena_stream_response', String(streamResponse))
      localStorage.setItem('athena_autosave_sessions', String(autoSaveSessions))
      localStorage.setItem('athena_response_config', JSON.stringify(responseConfig))
      localStorage.setItem('athena_ocr_engine', ocrEngine)
      localStorage.setItem('athena_ocr_language', ocrLanguage)
      localStorage.setItem('athena_ocr_confidence_threshold', String(ocrConfidenceThreshold))
      localStorage.setItem('athena_cache_ttl', String(cacheTTL))

      const primaryMod = llmProvider === 'Gemini' ? 'gemini-3.5-flash-lite' : 'gpt-4o'

      window.dispatchEvent(new CustomEvent('athena_response_config_updated', { detail: responseConfig }))

      // Backend sync
      const payload = {
        LLM_PROVIDER: llmProvider.toLowerCase(),
        LLM_MODEL_NAME: primaryMod,
        LLM_TEMPERATURE: parseFloat(llmTemperature),
        LLM_TOP_K: parseInt(topK, 10),
        MIN_CHUNK_RELEVANCE_SCORE: parseFloat(minScore),
        RESPONSE_CACHE_TTL: parseInt(cacheTTL, 10),
        OCR_ENGINE: ocrEngine,
        OCR_LANGUAGE: ocrLanguage,
        OCR_CONFIDENCE_THRESHOLD: parseFloat(ocrConfidenceThreshold),
      }

      if (geminiApiKey.trim()) payload.GEMINI_API_KEY = geminiApiKey.trim()
      if (openaiApiKey.trim()) payload.OPENAI_API_KEY = openaiApiKey.trim()

      const res = await fetch(apiUrl('/api/settings'), {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify(payload)
      })

      const resConf = await fetch(apiUrl('/api/settings/response-config'), {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify(responseConfig)
      }).catch(err => {
        console.error('Failed to sync response_config:', err)
        return null
      })

      const resOcr = await fetch(apiUrl('/api/settings/ocr'), {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify({
          ocr_engine: ocrEngine,
          ocr_language: ocrLanguage,
          ocr_confidence_threshold: parseFloat(ocrConfidenceThreshold)
        })
      }).catch(err => {
        console.error('Failed to sync OCR settings:', err)
        return null
      })

      if (res.ok || (res.status === 403 && resConf?.ok && resOcr?.ok)) {
        setSavedAnim(true)
        showToast('Settings saved & synchronized ✓', 'success')
        setTimeout(() => setSavedAnim(false), 1200)
        fetchSystemHealth()
      } else {
        const errData = await res.json().catch(() => null)
        showToast(errData?.detail || 'Failed to save settings.', 'error')
      }
    } catch (e) {
      showToast(`Error saving settings: ${e.message}`, 'error')
    }
  }

  const handleTestConnection = async () => {
    setTestStatus({ loading: true })
    try {
      const res = await fetch(apiUrl('/api/settings/test-connection'), {
        method: 'POST',
        headers: getHeaders()
      })
      const data = await res.json()
      if (res.ok && data.success) {
        setTestStatus({ loading: false, success: true, latency_ms: data.latency_ms, provider: data.provider })
        showToast(`Connected to ${data.provider} (${data.latency_ms}ms) ✓`, 'success')
      } else {
        setTestStatus({ loading: false, success: false, error: data.error || 'Connection failed' })
        showToast(`Connection error: ${data.error || 'Check API credentials'}`, 'error')
      }
    } catch (e) {
      setTestStatus({ loading: false, success: false, error: e.message })
      showToast(`Network error: ${e.message}`, 'error')
    }
  }

  const handleActivatePersona = (persona) => {
    setActiveChatPersona(persona)
    if (persona) {
      localStorage.setItem('athena_active_personality', JSON.stringify(persona))
      window.dispatchEvent(new CustomEvent('athena_personality_updated', { detail: persona }))
      showToast(`Activated persona "${persona.name}" ✓`, 'success')
    } else {
      localStorage.removeItem('athena_active_personality')
      window.dispatchEvent(new CustomEvent('athena_personality_updated', { detail: null }))
      showToast('Switched to Standard Athena', 'info')
    }
  }

  const handleDeletePersona = async (persona) => {
    if (!persona || persona.id?.startsWith('preset_')) return

    try {
      const res = await fetch(apiUrl(`/api/personalities/${persona.id}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session?.access_token || ''}` },
      })

      if (res.ok) {
        if (activeChatPersona?.id === persona.id) {
          handleActivatePersona(null)
        }
        showToast(`Deleted persona "${persona.name}" ✓`, 'success')
        fetchPersonalities()
      } else {
        const errData = await res.json().catch(() => null)
        showToast(errData?.detail || 'Failed to delete persona.', 'error')
      }
    } catch (e) {
      showToast(`Error deleting persona: ${e.message}`, 'error')
    }
  }

  const handlePurgeCache = async () => {
    try {
      const res = await fetch(apiUrl('/api/settings/purge-cache'), {
        method: 'POST',
        headers: getHeaders()
      })
      if (res.ok) {
        const data = await res.json()
        showToast(`Cache cleared! Purged ${data.purged_entries} entries.`, 'success')
      }
    } catch (e) {
      showToast('Failed to purge cache', 'error')
    }
  }

  const handleExportSettings = () => {
    const config = {
      userDomains,
      defaultMode,
      llmProvider,
      llmTemperature,
      minScore,
      topK,
      cacheTTL,
      streamResponse,
      autoSaveSessions,
      responseConfig,
      activeChatPersona,
      ocrEngine,
      ocrLanguage,
      ocrConfidenceThreshold,
      exportTimestamp: new Date().toISOString()
    }
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `athena_settings_${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    showToast('Settings exported to JSON ✓', 'success')
  }

  const handleImportSettings = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (event) => {
      try {
        const imported = JSON.parse(event.target.result)
        if (imported.userDomains) {
          setUserDomains(imported.userDomains)
          saveStoredUserDomains(imported.userDomains)
        }
        if (imported.defaultMode) setDefaultMode(imported.defaultMode)
        if (imported.llmProvider) setLlmProvider(imported.llmProvider)
        if (imported.llmTemperature !== undefined) setLlmTemperature(imported.llmTemperature)
        if (imported.minScore) setMinScore(imported.minScore)
        if (imported.topK !== undefined) setTopK(imported.topK)
        if (imported.cacheTTL !== undefined) setCacheTTL(imported.cacheTTL)
        if (imported.streamResponse !== undefined) setStreamResponse(imported.streamResponse)
        if (imported.autoSaveSessions !== undefined) setAutoSaveSessions(imported.autoSaveSessions)
        if (imported.responseConfig) setResponseConfig(imported.responseConfig)
        if (imported.activeChatPersona !== undefined) {
          setActiveChatPersona(imported.activeChatPersona)
          localStorage.setItem('athena_active_personality', JSON.stringify(imported.activeChatPersona))
          window.dispatchEvent(new CustomEvent('athena_personality_updated', { detail: imported.activeChatPersona }))
        }
        if (imported.ocrEngine) setOcrEngine(imported.ocrEngine)
        if (imported.ocrLanguage) setOcrLanguage(imported.ocrLanguage)
        if (imported.ocrConfidenceThreshold !== undefined) setOcrConfidenceThreshold(imported.ocrConfidenceThreshold)
        showToast('Settings loaded! Click Save to apply.', 'success')
      } catch (err) {
        showToast('Invalid settings JSON file.', 'error')
      }
    }
    reader.readAsText(file)
  }

  const executeDangerousAction = async () => {
    if (typedConfirm.toUpperCase() !== 'RESET') {
      showToast('Type RESET to confirm.', 'error')
      return
    }

    const action = confirmModal?.actionType
    setConfirmModal(null)
    setTypedConfirm('')

    try {
      if (action === 'clear_chats') {
        onClearAllChats?.()
        showToast('All chat sessions cleared.', 'success')
      } else if (action === 'purge_vectors') {
        const res = await fetch(apiUrl('/api/settings/purge-vectors'), {
          method: 'POST',
          headers: getHeaders()
        })
        if (res.ok) showToast('Vector index purged ✓', 'success')
      } else if (action === 'purge_graph') {
        const res = await fetch(apiUrl('/api/settings/purge-graph'), {
          method: 'POST',
          headers: getHeaders()
        })
        if (res.ok) showToast('Knowledge graph reset ✓', 'success')
      } else if (action === 'factory_reset') {
        const res = await fetch(apiUrl('/api/settings/factory-reset'), {
          method: 'POST',
          headers: getHeaders()
        })
        if (res.ok) {
          onClearAllChats?.()
          showToast('Factory reset complete.', 'success')
        }
      }
      fetchSystemHealth()
    } catch (e) {
      showToast(`Action failed: ${e.message}`, 'error')
    }
  }

  const getTempLabel = (val) => {
    if (val <= 0.2) return 'Precise & Deterministic'
    if (val <= 0.5) return 'Balanced Synthesis'
    if (val <= 0.8) return 'Creative Reasoning'
    return 'Exploratory'
  }

  const primaryModelName = llmProvider === 'Gemini' ? 'gemini-3.5-flash-lite' : 'gpt-4o'
  const primaryProviderLabel = llmProvider === 'Gemini' ? 'GEMINI' : 'OPENAI'
  const tabs = [
    { id: 'general', label: 'General', icon: 'tune' },
    { id: 'ai', label: 'AI Models & Personas', icon: 'psychology' },
    { id: 'retrieval', label: 'Retrieval & Vision', icon: 'manage_search' },
    { id: 'system', label: 'System & Storage', icon: 'dns' },
  ]

  const sectionStyle = {
    background: 'rgba(21, 21, 21, 0.88)',
    border: '1px solid rgba(255, 255, 255, 0.07)',
    borderRadius: '16px',
    padding: '20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  }

  const subPanelStyle = {
    background: 'rgba(255, 255, 255, 0.02)',
    border: '1px solid rgba(255, 255, 255, 0.06)',
    borderRadius: '14px',
    padding: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  }

  const mutedCardStyle = {
    background: 'rgba(255, 255, 255, 0.015)',
    border: '1px solid rgba(255, 255, 255, 0.05)',
    borderRadius: '14px',
    padding: '14px',
  }

  return (
    <div style={{ position: 'relative', flex: 1, minHeight: '100vh', background: '#171717', color: '#ededed', overflowX: 'hidden' }}>
      <InteractiveDottedGrid
        style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 0 }}
      />

      {toast && (
        <div className={`settings-toast ${toast.type || 'info'}`}>
          <span
            className="material-symbols-outlined"
            style={{
              fontSize: '13px',
              color: toast.type === 'error' ? '#f87171' : toast.type === 'success' ? '#34d399' : '#60a5fa',
              flexShrink: 0,
            }}
          >
            {toast.type === 'error' ? 'error' : toast.type === 'success' ? 'check_circle' : 'info'}
          </span>
          <span className="settings-toast-msg">{toast.msg}</span>
        </div>
      )}

      {confirmModal && (
        <div className="settings-modal-overlay">
          <div className="modal-flat settings-modal">
            <div className="settings-modal-header">
              <span className="material-symbols-outlined" style={{ fontSize: '20px', color: '#ef4444' }}>warning</span>
              <h3 className="settings-modal-title">{confirmModal.title}</h3>
            </div>
            <p className="settings-modal-desc">
              {confirmModal.description || 'This operation is permanent. Type RESET below to confirm.'}
            </p>
            <input
              type="text"
              placeholder="Type RESET"
              value={typedConfirm}
              onChange={e => setTypedConfirm(e.target.value)}
              className="input-flat"
              style={{
                fontFamily: "'JetBrains Mono', monospace",
                textAlign: 'center',
                letterSpacing: '0.2em',
                borderColor: 'rgba(239, 68, 68, 0.5)',
                color: '#ffffff',
                textTransform: 'uppercase',
              }}
              autoFocus
            />
            <div className="settings-modal-actions">
              <button type="button" onClick={() => { setConfirmModal(null); setTypedConfirm('') }} className="btn-flat btn-ghost">
                Cancel
              </button>
              <button type="button" onClick={executeDangerousAction} className="settings-modal-confirm-btn">
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      <main style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', padding: '28px 28px 76px', gap: '18px', width: '100%', maxWidth: '1180px', margin: '0 auto' }}>
        <header className="settings-page-header" style={{ paddingBottom: '18px' }}>
          <div className="settings-page-header-left">
            <h1 className="settings-page-title" style={{ fontSize: '22px', fontWeight: 600, margin: 0 }}>Settings</h1>
            <p className="settings-page-subtitle" style={{ maxWidth: '720px' }}>
              Minimal control surface for behavior, models, retrieval, and storage.
            </p>
          </div>

          <div className="settings-page-actions">
            <button type="button" onClick={handleExportSettings} className="btn-flat" style={{ fontSize: '12px', padding: '6px 12px' }} title="Export configuration JSON">
              <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>download</span>
              Export
            </button>
            <label style={{ display: 'inline-flex', margin: 0 }}>
              <input type="file" accept=".json" onChange={handleImportSettings} style={{ display: 'none' }} />
              <div className="btn-flat" style={{ fontSize: '12px', padding: '6px 12px', cursor: 'pointer' }} title="Import configuration JSON">
                <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>upload</span>
                Import
              </div>
            </label>
            <button type="button" onClick={handleSaveSettings} className={`btn-flat btn-primary ${savedAnim ? 'save-success-anim' : ''}`} style={{ fontWeight: 600, fontSize: '12.5px', padding: '6px 16px' }}>
              <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>save</span>
              Save Changes
            </button>
          </div>
        </header>

        <div className="settings-tab-bar" style={{ display: 'flex', gap: '6px' }}>
          {tabs.map(tab => (
            <button
              key={tab.id}
              type="button"
              className={`settings-tab-btn ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
              style={{ padding: '8px 14px', fontSize: '12px' }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {activeTab === 'general' && (
            <div className="settings-section" style={sectionStyle}>
              <div className="settings-section-header" style={{ marginBottom: 0, paddingBottom: '12px' }}>
                <div className="settings-section-title">
                  <span className="material-symbols-outlined" style={{ fontSize: '18px', color: 'var(--color-secondary)' }}>tune</span>
                  <h3 className="settings-section-title-text">General & Preferences</h3>
                </div>
                <span className="pill-badge">WORKSPACE</span>
              </div>

              <div style={subPanelStyle}>
                <div className="settings-label-row">
                  <label className="settings-label">Active Intelligence Domains</label>
                  <span style={{ fontSize: '11px', fontFamily: "'JetBrains Mono', monospace", color: 'var(--color-muted)' }}>{userDomains.length} active</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {DOMAINS.map(d => {
                    const isSelected = userDomains.includes(d.id)
                    const hex = d.color || '#38bdf8'
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          let nextDomains = []
                          if (isSelected) {
                            if (userDomains.length === 1) return
                            nextDomains = userDomains.filter(id => id !== d.id)
                          } else {
                            nextDomains = [...userDomains, d.id]
                          }
                          setUserDomains(nextDomains)
                          saveStoredUserDomains(nextDomains)
                          const nextModes = getModesForDomains(nextDomains)
                          if (!nextModes.some(m => m.id === defaultMode)) {
                            setDefaultMode(nextModes[0].id)
                            localStorage.setItem('athena_response_mode', nextModes[0].id)
                          }
                          showToast(`Domains: ${nextDomains.join(', ')}`, 'info')
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 12px',
                          borderRadius: '9999px',
                          background: isSelected ? `color-mix(in srgb, ${hex} 12%, #14161f)` : 'rgba(255, 255, 255, 0.025)',
                          border: isSelected ? `1px solid color-mix(in srgb, ${hex} 45%, transparent)` : '1px solid var(--border-mid)',
                          color: isSelected ? hex : 'var(--color-secondary)',
                          cursor: 'pointer',
                          fontSize: '12px',
                          fontWeight: isSelected ? 600 : 400,
                        }}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: '14px', color: isSelected ? hex : 'var(--color-muted)' }}>{d.icon}</span>
                        <span>{d.shortName}</span>
                        {isSelected && <span className="material-symbols-outlined" style={{ fontSize: '12px' }}>check</span>}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div style={subPanelStyle}>
                <label className="settings-label">Default Reasoning Mode</label>
                <div className="segmented-control" style={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
                  {getModesForDomains(userDomains).map(m => (
                    <button
                      key={m.id}
                      type="button"
                      className={`segmented-option ${defaultMode === m.id ? 'active' : ''}`}
                      onClick={() => {
                        setDefaultMode(m.id)
                        localStorage.setItem('athena_response_mode', m.id)
                        showToast(`Mode: ${m.name}`, 'info')
                      }}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>{m.icon}</span>
                      <span>{m.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div style={subPanelStyle}>
                <label className="settings-label">Interaction Preferences</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div className="settings-toggle-row">
                    <div className="settings-toggle-info">
                      <span className="material-symbols-outlined settings-toggle-icon">stream</span>
                      <div>
                        <div className="settings-toggle-text-title">Stream Tokens Live</div>
                        <div className="settings-toggle-text-desc">Render responses as they are generated</div>
                      </div>
                    </div>
                    <label className="toggle-switch">
                      <input type="checkbox" checked={streamResponse} onChange={e => setStreamResponse(e.target.checked)} />
                      <span className="toggle-slider" />
                    </label>
                  </div>

                  <div className="settings-toggle-row">
                    <div className="settings-toggle-info">
                      <span className="material-symbols-outlined settings-toggle-icon">save</span>
                      <div>
                        <div className="settings-toggle-text-title">Auto-Save Conversations</div>
                        <div className="settings-toggle-text-desc">Persist sessions to local history</div>
                      </div>
                    </div>
                    <label className="toggle-switch">
                      <input type="checkbox" checked={autoSaveSessions} onChange={e => setAutoSaveSessions(e.target.checked)} />
                      <span className="toggle-slider" />
                    </label>
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px' }}>
                <div style={subPanelStyle}>
                  <label className="settings-label">Response Length</label>
                  <div className="segmented-control" style={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
                    {LENGTH_OPTIONS.map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`segmented-option ${responseConfig.max_length === opt.id ? 'active' : ''}`}
                        onClick={() => setResponseConfig(prev => ({ ...prev, max_length: opt.id }))}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={subPanelStyle}>
                  <label className="settings-label">Response Language</label>
                  <select
                    value={responseConfig.language || 'English'}
                    onChange={e => setResponseConfig(prev => ({ ...prev, language: e.target.value }))}
                    className="input-flat"
                    style={{ height: '38px', fontSize: '12.5px' }}
                  >
                    {COUNTRIES_LANGUAGES.map(lang => (
                      <option key={lang.code} value={lang.code}>{lang.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={subPanelStyle}>
                <label className="settings-label">Stylistic Tone</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px' }}>
                  {TONE_OPTIONS.map(t => {
                    const isSelected = responseConfig.tone === t.id
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setResponseConfig(prev => ({ ...prev, tone: t.id }))}
                        style={{
                          textAlign: 'left',
                          padding: '10px 12px',
                          borderRadius: '12px',
                          background: isSelected ? 'rgba(255, 255, 255, 0.07)' : 'rgba(255, 255, 255, 0.02)',
                          border: isSelected ? '1px solid rgba(255,255,255,0.16)' : '1px solid rgba(255,255,255,0.06)',
                          cursor: 'pointer',
                          color: '#fff',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                          <span style={{ fontSize: '12.5px', fontWeight: isSelected ? 600 : 500 }}>{t.label}</span>
                          {isSelected && <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>check</span>}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--color-muted)', marginTop: '4px' }}>{t.desc}</div>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div style={subPanelStyle}>
                <label className="settings-label">Section Inclusions</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' }}>
                  {[
                    { id: 'include_citations', label: 'Citations' },
                    { id: 'include_tables', label: 'Tables' },
                    { id: 'include_code_blocks', label: 'Code Blocks' },
                    { id: 'include_contradictions', label: 'Contradictions' },
                  ].map(sec => {
                    const enabled = responseConfig[sec.id] !== false
                    return (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => setResponseConfig(prev => ({ ...prev, [sec.id]: !enabled }))}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '10px 12px',
                          borderRadius: '12px',
                          background: 'rgba(255, 255, 255, 0.02)',
                          border: '1px solid rgba(255,255,255,0.06)',
                          color: '#ededed',
                          cursor: 'pointer',
                        }}
                      >
                        <span style={{ fontSize: '12px' }}>{sec.label}</span>
                        <span className="material-symbols-outlined" style={{ fontSize: '16px', color: enabled ? '#34d399' : '#666' }}>
                          {enabled ? 'check_box' : 'check_box_outline_blank'}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div style={subPanelStyle}>
                <label className="settings-label">Custom Directives</label>
                <textarea
                  rows={2}
                  value={responseConfig.custom_instructions || ''}
                  onChange={e => setResponseConfig(prev => ({ ...prev, custom_instructions: e.target.value }))}
                  placeholder="Short directive overlay for every response"
                  maxLength={1000}
                  className="input-flat"
                  style={{ resize: 'vertical', minHeight: '66px', fontSize: '12px' }}
                />
              </div>
            </div>
          )}

          {activeTab === 'ai' && (
            <div className="settings-section" style={sectionStyle}>
              <div className="settings-section-header" style={{ marginBottom: 0, paddingBottom: '12px' }}>
                <div className="settings-section-title">
                  <span className="material-symbols-outlined" style={{ fontSize: '18px', color: 'var(--color-secondary)' }}>psychology</span>
                  <h3 className="settings-section-title-text">AI Models & Personas</h3>
                </div>
                <span className="pill-badge badge-green">{primaryProviderLabel}</span>
              </div>

              <div style={subPanelStyle}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                  <div>
                    <label className="settings-label" style={{ marginBottom: '4px' }}>Primary Engine</label>
                    <div style={{ fontSize: '11.5px', color: 'var(--color-muted)' }}>Model: {primaryModelName}</div>
                  </div>
                  <div className="segmented-control" style={{ display: 'flex', gap: '3px' }}>
                    {[
                      { id: 'Gemini', label: 'Gemini 3.5 Flash Lite' },
                      { id: 'OpenAI', label: 'GPT-4o' },
                    ].map(option => (
                      <button
                        key={option.id}
                        type="button"
                        className={`segmented-option ${llmProvider === option.id ? 'active' : ''}`}
                        onClick={() => setLlmProvider(option.id)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
                  <div>
                    <div className="settings-label-row">
                      <label className="settings-label">Temperature</label>
                      <span style={{ fontSize: '11px', color: 'var(--color-muted)', fontFamily: "'JetBrains Mono', monospace" }}>
                        {llmTemperature.toFixed(2)} · {getTempLabel(llmTemperature)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={llmTemperature}
                      onChange={e => setLlmTemperature(parseFloat(e.target.value))}
                      style={{ width: '100%', marginTop: '8px' }}
                    />
                  </div>

                  <div>
                    <label className="settings-label">Connection Test</label>
                    <button type="button" onClick={handleTestConnection} className="btn-flat" style={{ width: '100%', marginTop: '8px' }}>
                      <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>play_arrow</span>
                      {testStatus?.loading ? 'Testing...' : 'Test Primary Model'}
                    </button>
                    {testStatus && !testStatus.loading && (
                      <div style={{ fontSize: '11px', color: testStatus.success ? '#34d399' : '#f87171', marginTop: '8px' }}>
                        {testStatus.success ? `${testStatus.provider} · ${testStatus.latency_ms}ms` : testStatus.error}
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
                  <div>
                    <label className="settings-label">Gemini API Key</label>
                    <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                      <input type={showGeminiKey ? 'text' : 'password'} value={geminiApiKey} onChange={e => setGeminiApiKey(e.target.value)} className="input-flat" placeholder="AIza..." style={{ flex: 1 }} />
                      <button type="button" className="btn-flat" onClick={() => setShowGeminiKey(v => !v)} style={{ padding: '0 12px' }}>
                        <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>{showGeminiKey ? 'visibility_off' : 'visibility'}</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="settings-label">OpenAI API Key</label>
                    <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                      <input type={showOpenaiKey ? 'text' : 'password'} value={openaiApiKey} onChange={e => setOpenaiApiKey(e.target.value)} className="input-flat" placeholder="sk-..." style={{ flex: 1 }} />
                      <button type="button" className="btn-flat" onClick={() => setShowOpenaiKey(v => !v)} style={{ padding: '0 12px' }}>
                        <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>{showOpenaiKey ? 'visibility_off' : 'visibility'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div style={subPanelStyle}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                  <div>
                    <label className="settings-label" style={{ marginBottom: '4px' }}>Persona Profiles</label>
                    <div style={{ fontSize: '11.5px', color: 'var(--color-muted)' }}>Pick a compact persona or upload your own .md profile.</div>
                  </div>
                  <label style={{ display: 'inline-flex', margin: 0 }}>
                    <input
                      type="file"
                      accept=".md,.markdown,.txt"
                      disabled={!session?.access_token || personaUploadLoading}
                      onChange={async (e) => {
                        const file = e.target.files?.[0]
                        if (!file) return
                        setPersonaUploadLoading(true)
                        try {
                          const formData = new FormData()
                          formData.append('file', file)
                          const res = await fetch(apiUrl('/api/personalities/upload'), {
                            method: 'POST',
                            headers: { Authorization: `Bearer ${session?.access_token || ''}` },
                            body: formData,
                          })
                          if (res.ok) {
                            showToast(`Uploaded ${file.name} ✓`, 'success')
                            fetchPersonalities()
                          } else {
                            showToast('Upload failed', 'error')
                          }
                        } catch (err) {
                          showToast(`Error: ${err.message}`, 'error')
                        } finally {
                          setPersonaUploadLoading(false)
                          e.target.value = ''
                        }
                      }}
                      style={{ display: 'none' }}
                    />
                    <div className="btn-flat" style={{ cursor: session?.access_token ? 'pointer' : 'not-allowed', opacity: session?.access_token ? 1 : 0.5, fontSize: '11px', padding: '4px 10px' }} title={session?.access_token ? 'Upload custom .md persona' : 'Log in to upload personas'}>
                      <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>upload_file</span>
                      Upload Persona
                    </div>
                  </label>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                  <button
                    type="button"
                    onClick={() => handleActivatePersona(null)}
                    style={{
                      ...mutedCardStyle,
                      textAlign: 'left',
                      cursor: 'pointer',
                      background: !activeChatPersona ? 'rgba(255, 255, 255, 0.06)' : mutedCardStyle.background,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 600 }}>Standard Athena</span>
                      {!activeChatPersona && <span style={{ fontSize: '9px', fontWeight: 700, color: '#4ade80', background: 'rgba(34,197,94,0.14)', padding: '1px 6px', borderRadius: '999px' }}>ACTIVE</span>}
                    </div>
                    <p style={{ margin: 0, fontSize: '11px', color: 'var(--color-muted)', lineHeight: 1.4 }}>Balanced reasoning without a specialized overlay.</p>
                  </button>

                  {personalitiesList.map(p => {
                    const isActive = activeChatPersona?.id === p.id
                    const isPreset = p.id?.startsWith('preset_')
                    return (
                      <div
                        key={p.id}
                        style={{
                          ...mutedCardStyle,
                          cursor: 'pointer',
                          borderColor: isActive ? `${p.color || '#818cf8'}66` : mutedCardStyle.border,
                          background: isActive ? 'rgba(129, 140, 248, 0.08)' : mutedCardStyle.background,
                        }}
                        onClick={() => handleActivatePersona(isActive ? null : p)}
                      >
                        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
                              <span className="material-symbols-outlined" style={{ fontSize: '16px', color: p.color || '#818cf8' }}>{p.icon || 'psychology'}</span>
                              <span style={{ fontSize: '13px', fontWeight: 600 }}>{p.name}</span>
                            </div>
                            <p style={{ margin: 0, fontSize: '11px', color: 'var(--color-muted)', lineHeight: 1.4 }}>{p.description || 'Behavioral persona overlay'}</p>
                          </div>
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexShrink: 0 }}>
                            {isActive && <span style={{ fontSize: '9px', fontWeight: 700, color: p.color || '#818cf8', background: `${p.color || '#818cf8'}22`, padding: '1px 6px', borderRadius: '999px' }}>ACTIVE</span>}
                            {!isPreset && session?.access_token && (
                              <button type="button" onClick={(e) => { e.stopPropagation(); handleDeletePersona(p) }} className="btn-flat" style={{ padding: '3px 8px', fontSize: '10px' }} title="Delete persona">
                                <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>delete</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'retrieval' && (
            <div className="settings-section" style={sectionStyle}>
              <div className="settings-section-header" style={{ marginBottom: 0, paddingBottom: '12px' }}>
                <div className="settings-section-title">
                  <span className="material-symbols-outlined" style={{ fontSize: '18px', color: 'var(--color-secondary)' }}>manage_search</span>
                  <h3 className="settings-section-title-text">Retrieval & Vision</h3>
                </div>
                <span className="pill-badge">RAG</span>
              </div>

              <div style={subPanelStyle}>
                <div className="settings-label-row">
                  <label className="settings-label">Chunk Similarity Threshold</label>
                  <span style={{ fontSize: '11px', color: 'var(--color-muted)', fontFamily: "'JetBrains Mono', monospace" }}>{minScore}</span>
                </div>
                <input type="range" min="0.05" max="0.95" step="0.01" value={parseFloat(minScore)} onChange={e => setMinScore(parseFloat(e.target.value).toFixed(2))} style={{ width: '100%' }} />
              </div>

              <div style={subPanelStyle}>
                <div className="settings-label-row">
                  <label className="settings-label">Top-K Context Chunks</label>
                  <span style={{ fontSize: '11px', color: 'var(--color-muted)', fontFamily: "'JetBrains Mono', monospace" }}>{topK}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button type="button" className="btn-flat" onClick={() => setTopK(v => Math.max(1, v - 1))}>-</button>
                  <div className="input-flat" style={{ minWidth: '72px', textAlign: 'center', padding: '8px 12px', fontFamily: "'JetBrains Mono', monospace" }}>{topK}</div>
                  <button type="button" className="btn-flat" onClick={() => setTopK(v => v + 1)}>+</button>
                </div>
              </div>

              <div style={subPanelStyle}>
                <label className="settings-label">OCR Engine Strategy</label>
                <select value={ocrEngine} onChange={e => setOcrEngine(e.target.value)} className="input-flat" style={{ height: '38px' }}>
                  <option value="auto">Auto (Smart Fallback)</option>
                  <option value="tesseract">Local Tesseract</option>
                  <option value="vision_api">Multimodal Vision API</option>
                </select>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                  <div>
                    <label className="settings-label">Document Language</label>
                    <select value={ocrLanguage} onChange={e => setOcrLanguage(e.target.value)} className="input-flat" style={{ marginTop: '6px', height: '38px' }}>
                      <option value="eng">English</option>
                      <option value="spa">Spanish</option>
                      <option value="fra">French</option>
                      <option value="deu">German</option>
                      <option value="hin">Hindi</option>
                      <option value="jpn">Japanese</option>
                      <option value="chi_sim">Chinese (Simplified)</option>
                    </select>
                  </div>
                  <div>
                    <div className="settings-label-row">
                      <label className="settings-label">Fallback Confidence</label>
                      <span style={{ fontSize: '11px', color: 'var(--color-muted)', fontFamily: "'JetBrains Mono', monospace" }}>{ocrConfidenceThreshold.toFixed(2)}</span>
                    </div>
                    <input type="range" min="0.1" max="0.95" step="0.01" value={ocrConfidenceThreshold} onChange={e => setOcrConfidenceThreshold(parseFloat(e.target.value))} style={{ width: '100%', marginTop: '8px' }} />
                  </div>
                </div>
                <div style={{ fontSize: '11px', color: 'var(--color-muted)' }}>Automatic fallback switches engine when confidence drops below the threshold.</div>
              </div>
            </div>
          )}

          {activeTab === 'system' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div className="settings-section" style={sectionStyle}>
                <div className="settings-section-header" style={{ marginBottom: 0, paddingBottom: '12px' }}>
                  <div className="settings-section-title">
                    <span className="material-symbols-outlined" style={{ fontSize: '18px', color: 'var(--color-secondary)' }}>dns</span>
                    <h3 className="settings-section-title-text">System Health & Telemetry</h3>
                  </div>
                  <button type="button" onClick={() => { fetchSystemHealth(); fetchPerformanceStats() }} className="btn-flat" style={{ padding: '3px 10px', fontSize: '11px' }}>
                    <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>refresh</span>
                    {loadingHealth || loadingPerfStats ? 'Refreshing...' : 'Refresh'}
                  </button>
                </div>

                <div className="settings-health-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                  <div className="settings-health-card">
                    <span className="mono-label" style={{ fontSize: '9px' }}>ENGINE UPTIME</span>
                    <span style={{ fontSize: '15px', fontWeight: 600, color: '#ededed', fontFamily: "'JetBrains Mono', monospace" }}>{healthData ? `${Math.floor(healthData.uptime_seconds / 60)}m ${healthData.uptime_seconds % 60}s` : 'Active'}</span>
                    <span style={{ fontSize: '10px', color: 'var(--color-muted)' }}>Python v{healthData?.python_version || '3.x'}</span>
                  </div>
                  <div className="settings-health-card">
                    <span className="mono-label" style={{ fontSize: '9px' }}>DOCS & CHUNKS</span>
                    <span style={{ fontSize: '15px', fontWeight: 600, color: '#ededed', fontFamily: "'JetBrains Mono', monospace" }}>{healthData?.documents_count || 0} Docs / {healthData?.chunks_count || 0} Chunks</span>
                    <span style={{ fontSize: '10px', color: 'var(--color-muted)' }}>Local Vector Index</span>
                  </div>
                  <div className="settings-health-card">
                    <span className="mono-label" style={{ fontSize: '9px' }}>KNOWLEDGE GRAPH</span>
                    <span style={{ fontSize: '15px', fontWeight: 600, color: '#ededed', fontFamily: "'JetBrains Mono', monospace" }}>{healthData?.graph_nodes || 0} Nodes / {healthData?.graph_edges || 0} Edges</span>
                    <span style={{ fontSize: '10px', color: 'var(--color-muted)' }}>NetworkX Topology</span>
                  </div>
                  <div className="settings-health-card">
                    <span className="mono-label" style={{ fontSize: '9px' }}>AVERAGE LATENCY</span>
                    <span style={{ fontSize: '15px', fontWeight: 600, color: '#38bdf8', fontFamily: "'JetBrains Mono', monospace" }}>{performanceStats?.avg_latency_ms ? (performanceStats.avg_latency_ms / 1000).toFixed(2) + 's' : '0.00s'}</span>
                    <span style={{ fontSize: '10px', color: 'var(--color-muted)' }}>{performanceStats?.total_queries || 0} queries profiled</span>
                  </div>
                </div>
              </div>

              <div className="settings-section" style={sectionStyle}>
                <div className="settings-section-header" style={{ marginBottom: 0, paddingBottom: '12px' }}>
                  <div className="settings-section-title">
                    <span className="material-symbols-outlined" style={{ fontSize: '18px', color: 'var(--color-secondary)' }}>inventory_2</span>
                    <h3 className="settings-section-title-text">Cache & Backup</h3>
                  </div>
                  <button type="button" onClick={handlePurgeCache} className="btn-flat" style={{ padding: '3px 10px', fontSize: '11px', color: '#ef4444', borderColor: 'rgba(239,68,68,0.3)' }}>
                    Purge Cache
                  </button>
                </div>

                <div style={subPanelStyle}>
                  <div className="settings-label-row">
                    <label className="settings-label">Response Cache TTL</label>
                    <span style={{ fontSize: '11px', color: 'var(--color-muted)', fontFamily: "'JetBrains Mono', monospace" }}>{cacheTTL === 0 ? 'Off' : `${Math.round(cacheTTL / 60)} min`}</span>
                  </div>
                  <div className="segmented-control" style={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
                    {[
                      { label: 'Off', val: 0 },
                      { label: '5 Min', val: 300 },
                      { label: '10 Min', val: 600 },
                      { label: '30 Min', val: 1800 },
                    ].map(opt => (
                      <button key={opt.val} type="button" className={`segmented-option ${cacheTTL === opt.val ? 'active' : ''}`} onClick={() => setCacheTTL(opt.val)}>
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="settings-danger-zone">
                <div className="settings-danger-header">
                  <span className="material-symbols-outlined" style={{ color: '#ef4444', fontSize: '18px' }}>warning</span>
                  <div>
                    <h3 className="settings-danger-title" style={{ fontSize: '13px' }}>Danger Zone</h3>
                    <div className="settings-danger-subtitle">Permanent cleanup actions for local chat, vector, and graph data.</div>
                  </div>
                </div>

                <div className="settings-danger-list" style={{ marginTop: '10px' }}>
                  <div className="settings-danger-item">
                    <div className="settings-danger-item-info">
                      <span className="material-symbols-outlined settings-danger-item-icon">delete_forever</span>
                      <div>
                        <div className="settings-danger-item-title">Clear Chats</div>
                        <div className="settings-danger-item-desc">Remove stored conversation sessions</div>
                      </div>
                    </div>
                    <button type="button" className="settings-danger-btn" onClick={() => setConfirmModal({ title: 'Clear Chat History', actionType: 'clear_chats', description: 'Deletes all stored chat sessions from your browser local storage.' })}>
                      Clear
                    </button>
                  </div>

                  <div className="settings-danger-item">
                    <div className="settings-danger-item-info">
                      <span className="material-symbols-outlined settings-danger-item-icon">layers_clear</span>
                      <div>
                        <div className="settings-danger-item-title">Purge Vectors</div>
                        <div className="settings-danger-item-desc">Remove indexed document embeddings</div>
                      </div>
                    </div>
                    <button type="button" className="settings-danger-btn" onClick={() => setConfirmModal({ title: 'Purge Vector Index', actionType: 'purge_vectors', description: 'Clears all indexed document embeddings from local storage.' })}>
                      Purge
                    </button>
                  </div>

                  <div className="settings-danger-item">
                    <div className="settings-danger-item-info">
                      <span className="material-symbols-outlined settings-danger-item-icon">account_tree</span>
                      <div>
                        <div className="settings-danger-item-title">Reset Graph</div>
                        <div className="settings-danger-item-desc">Wipe graph nodes and edges</div>
                      </div>
                    </div>
                    <button type="button" className="settings-danger-btn" onClick={() => setConfirmModal({ title: 'Reset Knowledge Graph', actionType: 'purge_graph', description: 'Wipes all extracted entity nodes and relationships from the knowledge graph.' })}>
                      Reset
                    </button>
                  </div>

                  <div className="settings-danger-item" style={{ borderColor: 'rgba(239, 68, 68, 0.25)', background: 'rgba(239, 68, 68, 0.04)' }}>
                    <div className="settings-danger-item-info">
                      <span className="material-symbols-outlined settings-danger-item-icon">restart_alt</span>
                      <div>
                        <div className="settings-danger-item-title" style={{ fontWeight: 600 }}>Factory Reset</div>
                        <div className="settings-danger-item-desc">Wipes all user data, vectors, graph state, and chat history</div>
                      </div>
                    </div>
                    <button type="button" className="settings-danger-btn destructive" onClick={() => setConfirmModal({ title: 'Factory Reset All', actionType: 'factory_reset', description: 'Wipes all raw files, DB rows, vector chunks, graph topology, and chat histories permanently.' })}>
                      Reset All
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
