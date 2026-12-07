import { useState } from 'react'

export default function SettingsModal({ isOpen, onClose, onClearAllChats }) {
  const [defaultMode, setDefaultMode] = useState(() => localStorage.getItem('athena_response_mode') || 'quick')
  const [minScore, setMinScore] = useState(() => localStorage.getItem('athena_min_score') || '0.40')
  const [llmProvider, setLlmProvider] = useState(() => localStorage.getItem('athena_llm_provider') || 'Gemini')
  const [savedSuccess, setSavedSuccess] = useState(false)

  if (!isOpen) return null

  const handleSave = () => {
    try {
      localStorage.setItem('athena_response_mode', defaultMode)
      localStorage.setItem('athena_min_score', minScore)
      localStorage.setItem('athena_llm_provider', llmProvider)
      setSavedSuccess(true)
      setTimeout(() => {
        setSavedSuccess(false)
        onClose?.()
      }, 1000)
    } catch (e) {
      console.error('Error saving settings:', e)
    }
  }

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(0, 0, 0, 0.7)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1000,
    }}>
      <div
        className="modal-flat"
        style={{
          width: '100%',
          maxWidth: '480px',
          borderRadius: '8px',
          padding: '24px',
          background: '#1c1c1c',
          border: '1px solid #3e3e3e',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
          position: 'relative',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span className="material-symbols-outlined" style={{ fontSize: '20px', color: '#ededed' }}>settings</span>
            <h3 style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: '14px',
              fontWeight: 700,
              letterSpacing: '0.1em',
              color: '#ededed',
              margin: 0,
              textTransform: 'uppercase',
            }}>ATHENA Engine Settings</h3>
          </div>

          <button
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              borderRadius: '4px',
              width: '28px', height: '28px',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: '#666',
              cursor: 'pointer',
            }}
            onMouseEnter={e => e.currentTarget.style.color = '#ededed'}
            onMouseLeave={e => e.currentTarget.style.color = '#666'}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>close</span>
          </button>
        </div>

        <div style={{ height: '1px', background: '#242424' }} />

        {/* Setting 1: Default Mode */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label className="mono-label" style={{ color: '#a1a1a1' }}>
            Default Reasoning Mode
          </label>
          <select
            value={defaultMode}
            onChange={e => setDefaultMode(e.target.value)}
            className="input-flat"
          >
            <option value="quick" style={{ background: '#171717', color: '#ededed' }}>Quick (1–3 sentence fast lookup)</option>
            <option value="compact" style={{ background: '#171717', color: '#ededed' }}>Compact (Default 150–300 words)</option>
            <option value="detailed" style={{ background: '#171717', color: '#ededed' }}>Detailed (Full 6-section analysis)</option>
            <option value="research" style={{ background: '#171717', color: '#ededed' }}>Research (Literature & consensus analysis)</option>
            <option value="analyst" style={{ background: '#171717', color: '#ededed' }}>Analyst (Pure Markdown tables)</option>
            <option value="graph" style={{ background: '#171717', color: '#ededed' }}>Knowledge Graph (Interactive canvas)</option>
          </select>
        </div>

        {/* Setting 2: LLM Provider */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label className="mono-label" style={{ color: '#a1a1a1' }}>
            AI Reasoning Provider
          </label>
          <div style={{ display: 'flex', gap: '8px' }}>
            {['Gemini', 'OpenAI'].map(p => (
              <button
                key={p}
                type="button"
                onClick={() => setLlmProvider(p)}
                style={{
                  flex: 1,
                  padding: '8px 12px',
                  borderRadius: '6px',
                  background: llmProvider === p ? '#242424' : '#121212',
                  border: llmProvider === p ? '1px solid #3e3e3e' : '1px solid #242424',
                  color: llmProvider === p ? '#ededed' : '#a1a1a1',
                  cursor: 'pointer',
                  fontSize: '12px',
                  fontFamily: "'Inter', sans-serif",
                  fontWeight: llmProvider === p ? 600 : 400,
                  transition: 'all 0.15s ease',
                }}
              >
                {p === 'Gemini' ? 'Google Gemini 3.5 Flash Lite' : 'OpenAI GPT-4o'}
              </button>
            ))}
          </div>
        </div>

        {/* Setting 3: Min Chunk Relevance Score */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label className="mono-label" style={{ color: '#a1a1a1' }}>
              Min Chunk Relevance Threshold
            </label>
            <span style={{ fontSize: '12px', fontFamily: "'JetBrains Mono', monospace", color: '#ededed' }}>
              {minScore}
            </span>
          </div>
          <input
            type="range"
            min="0.20"
            max="0.80"
            step="0.05"
            value={minScore}
            onChange={e => setMinScore(e.target.value)}
            style={{ width: '100%', accentColor: '#ededed', cursor: 'pointer' }}
          />
        </div>

        {/* Setting 4: Data Management */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label className="mono-label" style={{ color: '#a1a1a1' }}>
            Data Management
          </label>
          <button
            type="button"
            onClick={() => {
              if (window.confirm('Are you sure you want to delete all saved chat sessions?')) {
                onClearAllChats?.()
                onClose?.()
              }
            }}
            style={{
              padding: '8px 12px',
              borderRadius: '6px',
              background: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              color: '#EF4444',
              cursor: 'pointer',
              fontSize: '11px',
              fontFamily: "'JetBrains Mono', monospace",
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
              transition: 'all 0.15s ease',
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>delete_forever</span>
            Clear All Chat History
          </button>
        </div>

        {/* Save Button */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
          <button
            type="button"
            onClick={handleSave}
            className="btn-flat btn-primary"
            style={{
              width: '100%',
              padding: '10px',
              fontSize: '12px',
            }}
          >
            {savedSuccess ? 'Settings Saved ✓' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  )
}
