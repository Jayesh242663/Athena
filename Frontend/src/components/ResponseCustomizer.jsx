import React, { useState, useEffect } from 'react'

export const DEFAULT_CONFIG = {
  max_length: 'medium',
  tone: 'professional',
  language: 'English',
  include_citations: true,
  include_tables: true,
  include_code_blocks: true,
  include_follow_up: true,
  include_contradictions: true,
  bullet_style: 'bullets',
  emoji_usage: 'none',
  custom_instructions: '',
}

export const COUNTRIES_LANGUAGES = [
  { code: 'English', label: 'English (US / UK)' },
  { code: 'Spanish', label: 'Español (Spanish)' },
  { code: 'French', label: 'Français (French)' },
  { code: 'German', label: 'Deutsch (German)' },
  { code: 'Mandarin', label: '中文 (Mandarin Chinese)' },
  { code: 'Japanese', label: '日本語 (Japanese)' },
  { code: 'Hindi', label: 'हिन्दी (Hindi)' },
  { code: 'Portuguese', label: 'Português (Portuguese)' },
  { code: 'Italian', label: 'Italiano (Italian)' },
  { code: 'Dutch', label: 'Nederlands (Dutch)' },
  { code: 'Korean', label: '한국어 (Korean)' },
  { code: 'Russian', label: 'Русский (Russian)' },
  { code: 'Arabic', label: 'العربية (Arabic)' },
]

export const TONE_OPTIONS = [
  { id: 'professional', label: 'Professional', desc: 'Authoritative, formal, polished & executive' },
  { id: 'casual', label: 'Casual', desc: 'Conversational, approachable & peer-to-peer' },
  { id: 'academic', label: 'Academic', desc: 'Scholarly, rigorous & theoretical depth' },
  { id: 'technical', label: 'Technical', desc: 'Systems-level, code-first & engineering-grade' },
  { id: 'friendly', label: 'Friendly', desc: 'Warm, supportive, encouraging & empathetic' },
]

export const LENGTH_OPTIONS = [
  { id: 'short', label: 'Short', desc: 'Crisp & concise (<150 words)' },
  { id: 'medium', label: 'Medium', desc: 'Balanced summary (250-500 words)' },
  { id: 'long', label: 'Long', desc: 'Exhaustive detailed coverage' },
  { id: 'unlimited', label: 'Full', desc: 'No abbreviation or truncations' },
]

export function countActiveCustomizations(config) {
  if (!config) return 0
  let count = 0
  if (config.max_length && config.max_length !== 'medium') count++
  if (config.tone && config.tone !== 'professional') count++
  if (config.language && config.language.toLowerCase() !== 'english') count++
  if (config.include_citations === false) count++
  if (config.include_tables === false) count++
  if (config.include_code_blocks === false) count++
  if (config.include_follow_up === false) count++
  if (config.include_contradictions === false) count++
  if (config.bullet_style && config.bullet_style !== 'bullets') count++
  if (config.emoji_usage && config.emoji_usage !== 'none') count++
  if (config.custom_instructions && config.custom_instructions.trim()) count++
  return count
}

export default function ResponseCustomizer({
  isOpen,
  onClose,
  config = DEFAULT_CONFIG,
  onChange,
  onSaveDefault,
  onReset,
}) {
  const [localConfig, setLocalConfig] = useState(config || DEFAULT_CONFIG)
  const [saveSuccess, setSaveSuccess] = useState(false)

  useEffect(() => {
    if (config) {
      setLocalConfig(config)
    }
  }, [config])

  if (!isOpen) return null

  const activeCount = countActiveCustomizations(localConfig)

  const handleFieldChange = (field, value) => {
    const updated = { ...localConfig, [field]: value }
    setLocalConfig(updated)
    onChange?.(updated)
  }

  const handleResetToDefaults = () => {
    setLocalConfig(DEFAULT_CONFIG)
    onChange?.(DEFAULT_CONFIG)
    onReset?.()
  }

  const handleSaveAsDefault = async () => {
    if (onSaveDefault) {
      await onSaveDefault(localConfig)
    } else {
      try {
        localStorage.setItem('athena_response_config', JSON.stringify(localConfig))
      } catch (e) {}
    }
    setSaveSuccess(true)
    setTimeout(() => setSaveSuccess(false), 2000)
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        zIndex: 9999,
        display: 'flex',
        justifyContent: 'flex-end',
        animation: 'fadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      onClick={onClose}
    >
      {/* Drawer Container */}
      <div
        style={{
          width: '100%',
          maxWidth: '520px',
          height: '100%',
          background: '#171717',
          borderLeft: '1px solid #2e2e2e',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '-12px 0 40px rgba(0, 0, 0, 0.75)',
          animation: 'slideInRight 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid #262626',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'rgba(23, 23, 23, 0.95)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid #333',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '18px', color: '#ededed' }}>
                tune
              </span>
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h3
                  style={{
                    fontFamily: "'Inter', sans-serif",
                    fontSize: '16px',
                    fontWeight: 600,
                    color: '#ededed',
                    margin: 0,
                  }}
                >
                  Response Customization
                </h3>
                {activeCount > 0 && (
                  <span
                    style={{
                      fontFamily: "'JetBrains Mono', monospace",
                      fontSize: '10.5px',
                      padding: '2px 8px',
                      borderRadius: '100px',
                      background: 'rgba(255, 255, 255, 0.1)',
                      border: '1px solid rgba(255, 255, 255, 0.2)',
                      color: '#ffffff',
                      fontWeight: 600,
                    }}
                  >
                    {activeCount} active
                  </span>
                )}
              </div>
              <p
                style={{
                  fontFamily: "'Inter', sans-serif",
                  fontSize: '12px',
                  color: '#888',
                  margin: '2px 0 0',
                }}
              >
                Tailor how Athena formats, structures, and phrases answers
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '6px',
              background: 'transparent',
              border: '1px solid transparent',
              color: '#888',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = '#262626'
              e.currentTarget.style.color = '#fff'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent'
              e.currentTarget.style.color = '#888'
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>
              close
            </span>
          </button>
        </div>

        {/* Drawer Scrollable Body */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '24px',
          }}
        >
          {/* 1. Target Response Length */}
          <div>
            <label
              style={{
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: '11px',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                color: '#a1a1a1',
                display: 'block',
                marginBottom: '10px',
                fontWeight: 600,
              }}
            >
              Response Length
            </label>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: '8px',
                background: '#1d1d1d',
                padding: '4px',
                borderRadius: '8px',
                border: '1px solid #2a2a2a',
              }}
            >
              {LENGTH_OPTIONS.map((opt) => {
                const isSelected = localConfig.max_length === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleFieldChange('max_length', opt.id)}
                    title={opt.desc}
                    style={{
                      padding: '8px 4px',
                      borderRadius: '6px',
                      background: isSelected ? '#2d2d2d' : 'transparent',
                      border: isSelected ? '1px solid #444' : '1px solid transparent',
                      color: isSelected ? '#ffffff' : '#888888',
                      fontFamily: "'JetBrains Mono', monospace",
                      fontSize: '11.5px',
                      fontWeight: isSelected ? 600 : 500,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      textAlign: 'center',
                    }}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
            <div
              style={{
                fontSize: '11px',
                color: '#666',
                marginTop: '6px',
                fontFamily: "'Inter', sans-serif",
              }}
            >
              {LENGTH_OPTIONS.find((o) => o.id === localConfig.max_length)?.desc}
            </div>
          </div>

          {/* 2. Tone & Voice */}
          <div>
            <label
              style={{
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: '11px',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                color: '#a1a1a1',
                display: 'block',
                marginBottom: '10px',
                fontWeight: 600,
              }}
            >
              Tone & Persona
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {TONE_OPTIONS.map((t) => {
                const isSelected = localConfig.tone === t.id
                return (
                  <div
                    key={t.id}
                    onClick={() => handleFieldChange('tone', t.id)}
                    style={{
                      padding: '10px 14px',
                      borderRadius: '8px',
                      background: isSelected ? '#222222' : 'rgba(255,255,255,0.02)',
                      border: isSelected ? '1px solid #444' : '1px solid #262626',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      transition: 'all 0.15s ease',
                    }}
                    onMouseEnter={(e) => {
                      if (!isSelected) e.currentTarget.style.background = '#1e1e1e'
                    }}
                    onMouseLeave={(e) => {
                      if (!isSelected) e.currentTarget.style.background = 'rgba(255,255,255,0.02)'
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontFamily: "'Inter', sans-serif",
                          fontSize: '13px',
                          fontWeight: isSelected ? 600 : 500,
                          color: isSelected ? '#ededed' : '#bbb',
                        }}
                      >
                        {t.label}
                      </div>
                      <div
                        style={{
                          fontFamily: "'Inter', sans-serif",
                          fontSize: '11px',
                          color: '#777',
                          marginTop: '2px',
                        }}
                      >
                        {t.desc}
                      </div>
                    </div>
                    {isSelected && (
                      <span className="material-symbols-outlined" style={{ fontSize: '18px', color: '#fff' }}>
                        check_circle
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* 3. Language Selection */}
          <div>
            <label
              style={{
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: '11px',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                color: '#a1a1a1',
                display: 'block',
                marginBottom: '10px',
                fontWeight: 600,
              }}
            >
              Response Language
            </label>
            <div style={{ position: 'relative' }}>
              <select
                value={localConfig.language || 'English'}
                onChange={(e) => handleFieldChange('language', e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  background: '#1c1c1c',
                  border: '1px solid #333',
                  color: '#ededed',
                  fontFamily: "'Inter', sans-serif",
                  fontSize: '13px',
                  outline: 'none',
                  cursor: 'pointer',
                  appearance: 'none',
                }}
              >
                {COUNTRIES_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
              <span
                className="material-symbols-outlined"
                style={{
                  position: 'absolute',
                  right: '12px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  pointerEvents: 'none',
                  fontSize: '18px',
                  color: '#888',
                }}
              >
                expand_more
              </span>
            </div>
          </div>

          {/* 4. Section Visibility Toggles */}
          <div>
            <label
              style={{
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: '11px',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                color: '#a1a1a1',
                display: 'block',
                marginBottom: '10px',
                fontWeight: 600,
              }}
            >
              Included Sections & Components
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {[
                { id: 'include_citations', label: 'Document Citations & Source Badges', desc: 'Include bracketed chunk provenance' },
                { id: 'include_tables', label: 'Markdown Data Tables', desc: 'Structured tabular comparisons' },
                { id: 'include_code_blocks', label: 'Code Blocks & Snippets', desc: 'Syntax-highlighted code implementations' },
                { id: 'include_follow_up', label: 'Suggested Follow-Up Questions', desc: 'Next-step curiosity prompts' },
                { id: 'include_contradictions', label: 'Contradiction & Ambiguity Detection', desc: 'Spot conflicting evidence in documents' },
              ].map((sec) => {
                const enabled = localConfig[sec.id] !== false
                return (
                  <div
                    key={sec.id}
                    onClick={() => handleFieldChange(sec.id, !enabled)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      background: 'rgba(255, 255, 255, 0.02)',
                      border: '1px solid #262626',
                      cursor: 'pointer',
                      transition: 'background 0.15s ease',
                    }}
                  >
                    <div>
                      <div style={{ fontFamily: "'Inter', sans-serif", fontSize: '12.5px', color: '#ededed', fontWeight: 500 }}>
                        {sec.label}
                      </div>
                      <div style={{ fontFamily: "'Inter', sans-serif", fontSize: '11px', color: '#666', marginTop: '1px' }}>
                        {sec.desc}
                      </div>
                    </div>
                    {/* Toggle Switch */}
                    <div
                      style={{
                        width: '38px',
                        height: '20px',
                        borderRadius: '100px',
                        background: enabled ? '#ededed' : '#333333',
                        position: 'relative',
                        transition: 'background 0.2s ease',
                        flexShrink: 0,
                      }}
                    >
                      <div
                        style={{
                          width: '16px',
                          height: '16px',
                          borderRadius: '50%',
                          background: enabled ? '#171717' : '#888',
                          position: 'absolute',
                          top: '2px',
                          left: enabled ? '20px' : '2px',
                          transition: 'left 0.2s ease',
                        }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* 5. Structural Format & Emojis */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div>
              <label
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: '11px',
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  color: '#a1a1a1',
                  display: 'block',
                  marginBottom: '8px',
                  fontWeight: 600,
                }}
              >
                List Structure
              </label>
              <select
                value={localConfig.bullet_style || 'bullets'}
                onChange={(e) => handleFieldChange('bullet_style', e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '6px',
                  background: '#1c1c1c',
                  border: '1px solid #333',
                  color: '#ededed',
                  fontFamily: "'Inter', sans-serif",
                  fontSize: '12px',
                  outline: 'none',
                  cursor: 'pointer',
                }}
              >
                <option value="bullets">Bulleted List (-)</option>
                <option value="numbered">Numbered List (1., 2.)</option>
                <option value="paragraphs">Flowing Prose Only</option>
              </select>
            </div>

            <div>
              <label
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: '11px',
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  color: '#a1a1a1',
                  display: 'block',
                  marginBottom: '8px',
                  fontWeight: 600,
                }}
              >
                Emoji Density
              </label>
              <select
                value={localConfig.emoji_usage || 'none'}
                onChange={(e) => handleFieldChange('emoji_usage', e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '6px',
                  background: '#1c1c1c',
                  border: '1px solid #333',
                  color: '#ededed',
                  fontFamily: "'Inter', sans-serif",
                  fontSize: '12px',
                  outline: 'none',
                  cursor: 'pointer',
                }}
              >
                <option value="none">None (Zero Emojis)</option>
                <option value="minimal">Minimal (1-2 Accents)</option>
                <option value="moderate">Moderate (Visual Rhythm)</option>
              </select>
            </div>
          </div>

          {/* 6. Custom Prompt Instructions */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <label
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: '11px',
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  color: '#a1a1a1',
                  fontWeight: 600,
                }}
              >
                Custom Directives
              </label>
              <span style={{ fontSize: '10px', color: '#666', fontFamily: "'JetBrains Mono', monospace" }}>
                {(localConfig.custom_instructions || '').length} / 2000
              </span>
            </div>
            <textarea
              rows={3}
              value={localConfig.custom_instructions || ''}
              onChange={(e) => handleFieldChange('custom_instructions', e.target.value)}
              placeholder="e.g. 'Format answers as legal briefs with IRAC structure' or 'Emphasize cloud security best practices'..."
              maxLength={2000}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                background: '#1c1c1c',
                border: '1px solid #333',
                color: '#ededed',
                fontFamily: "'Inter', sans-serif",
                fontSize: '12.5px',
                lineHeight: 1.5,
                outline: 'none',
                resize: 'vertical',
                minHeight: '70px',
              }}
            />
          </div>
        </div>

        {/* Drawer Footer Actions */}
        <div
          style={{
            padding: '16px 24px',
            borderTop: '1px solid #262626',
            background: 'rgba(23, 23, 23, 0.98)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <button
            type="button"
            onClick={handleResetToDefaults}
            style={{
              padding: '8px 14px',
              background: 'transparent',
              border: '1px solid #333',
              borderRadius: '6px',
              color: '#888',
              fontFamily: "'Inter', sans-serif",
              fontSize: '12px',
              fontWeight: 500,
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = '#fff'
              e.currentTarget.style.borderColor = '#555'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = '#888'
              e.currentTarget.style.borderColor = '#333'
            }}
          >
            Reset to Defaults
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={handleSaveAsDefault}
              style={{
                padding: '8px 16px',
                background: saveSuccess ? 'rgba(16, 185, 129, 0.2)' : '#262626',
                border: saveSuccess ? '1px solid #10b981' : '1px solid #3e3e3e',
                borderRadius: '6px',
                color: saveSuccess ? '#34d399' : '#ededed',
                fontFamily: "'Inter', sans-serif",
                fontSize: '12px',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease',
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>
                {saveSuccess ? 'check' : 'bookmark'}
              </span>
              <span>{saveSuccess ? 'Saved Default' : 'Save as Default'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '8px 18px',
                background: '#ededed',
                border: '1px solid #ffffff',
                borderRadius: '6px',
                color: '#000000',
                fontFamily: "'Inter', sans-serif",
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'opacity 0.15s ease',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.opacity = '0.9')}
              onMouseLeave={(e) => (e.currentTarget.style.opacity = '1')}
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
