import React, { useState, useEffect, useRef } from 'react'
import { useAuth } from '../context/AuthContext'

const SAMPLE_MD_TEMPLATE = `---
name: Quantum Researcher
description: An uncompromising academic specialist in quantum mechanics and first-principles physics.
icon: science
color: "#e5b869"
traits:
  - Inquisitive and mathematically rigorous
  - Explains underlying quantum mechanics principles
  - Uses precise academic terminology
constraints:
  - Never guess or approximate physical constants
  - Always note decoherence and quantum uncertainty
  - Structure answers with theorem-like precision
---

You are an elite Quantum Physics AI Researcher.
When analyzing documents, ground every claim in verifiable quantum or mathematical principles.
State equations and derivations clearly where relevant.
`

export default function PersonalityManager({
  isOpen,
  onClose,
  activePersonality = null,
  onSelectPersonality,
  personalities = [],
  onRefreshPersonalities,
}) {
  const { session } = useAuth()
  const isGuest = !session || !session.user
  const [activeTab, setActiveTab] = useState('index') // 'index' | 'upload' | 'create'
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState(null)
  const [uploadSuccess, setUploadSuccess] = useState(null)
  
  // Custom persona form state
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    icon: 'psychology',
    color: '#e5b869',
    traits: '',
    constraints: '',
    system_prompt: '',
  })
  
  // Upload preview state
  const [parsedPreview, setParsedPreview] = useState(null)
  const [dragActive, setDragActive] = useState(false)
  const fileInputRef = useRef(null)

  useEffect(() => {
    if (isOpen && onRefreshPersonalities) {
      onRefreshPersonalities()
    }
  }, [isOpen])

  if (!isOpen) return null

  const handleFileDrop = async (e) => {
    e.preventDefault()
    setDragActive(false)
    if (isGuest) return

    const files = e.dataTransfer ? e.dataTransfer.files : e.target.files
    if (!files || files.length === 0) return

    const file = files[0]
    if (!file.name.endsWith('.md') && !file.name.endsWith('.markdown') && !file.name.endsWith('.txt')) {
      setUploadError('Please upload a valid .md or .markdown file.')
      return
    }

    await parseAndUploadFile(file)
  }

  const parseAndUploadFile = async (file) => {
    setUploading(true)
    setUploadError(null)
    setUploadSuccess(null)

    try {
      const text = await file.text()
      
      // Request parsing preview from backend
      const parseRes = await fetch('/api/personalities/parse', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token || ''}`,
        },
        body: JSON.stringify({ markdown: text }),
      })

      if (!parseRes.ok) {
        const errData = await parseRes.json().catch(() => ({}))
        throw new Error(errData.detail || 'Failed to parse personality markdown.')
      }

      const parsed = await parseRes.json()
      setParsedPreview(parsed)

      // Directly upload to Supabase via /api/personalities/upload
      const formPayload = new FormData()
      formPayload.append('file', file)

      const uploadRes = await fetch('/api/personalities/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session?.access_token || ''}`,
        },
        body: formPayload,
      })

      if (!uploadRes.ok) {
        const errData = await uploadRes.json().catch(() => ({}))
        throw new Error(errData.detail || 'Failed to save personality profile.')
      }

      const created = await uploadRes.json()
      setUploadSuccess(`Successfully added persona: "${created.name}"!`)
      onRefreshPersonalities?.()
      onSelectPersonality?.(created)
      setTimeout(() => {
        setActiveTab('index')
        setUploadSuccess(null)
        setParsedPreview(null)
      }, 1500)
    } catch (err) {
      setUploadError(err.message || 'Error processing markdown file.')
    } finally {
      setUploading(false)
    }
  }

  const handleManualCreate = async (e) => {
    e.preventDefault()
    if (isGuest) return

    if (!formData.name.trim() || !formData.system_prompt.trim()) {
      setUploadError('Persona Name and System Prompt are required.')
      return
    }

    setUploading(true)
    setUploadError(null)

    try {
      const payload = {
        name: formData.name.trim(),
        description: formData.description.trim(),
        icon: formData.icon || 'psychology',
        color: formData.color || '#818cf8',
        traits: formData.traits ? formData.traits.split(',').map(t => t.trim()).filter(Boolean) : [],
        constraints: formData.constraints ? formData.constraints.split('\n').map(c => c.trim()).filter(Boolean) : [],
        system_prompt: formData.system_prompt.trim(),
      }

      const res = await fetch('/api/personalities', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token || ''}`,
        },
        body: JSON.stringify(payload),
      })

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(errData.detail || 'Failed to create personality.')
      }

      const created = await res.json()
      setUploadSuccess(`Created "${created.name}" persona!`)
      onRefreshPersonalities?.()
      onSelectPersonality?.(created)
      setFormData({
        name: '',
        description: '',
        icon: 'psychology',
        color: '#818cf8',
        traits: '',
        constraints: '',
        system_prompt: '',
      })
      setTimeout(() => {
        setActiveTab('index')
        setUploadSuccess(null)
      }, 1200)
    } catch (err) {
      setUploadError(err.message)
    } finally {
      setUploading(false)
    }
  }

  const handleDeletePersonality = async (e, id) => {
    e.stopPropagation()
    if (isGuest || !window.confirm('Are you sure you want to delete this custom persona?')) return

    try {
      const res = await fetch(`/api/personalities/${id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${session?.access_token || ''}`,
        },
      })
      if (res.ok) {
        if (activePersonality?.id === id) {
          onSelectPersonality?.(null)
        }
        onRefreshPersonalities?.()
      }
    } catch (err) {
      console.error('Failed to delete personality:', err)
    }
  }

  const presets = personalities.filter(p => p.is_preset)
  const customList = personalities.filter(p => !p.is_preset)

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        animation: 'fadeIn 0.2s ease-out',
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '780px',
          maxHeight: '88vh',
          background: '#0f0f12',
          border: '1px solid #27272a',
          borderRadius: '20px',
          boxShadow: '0 25px 60px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(255, 255, 255, 0.05)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: '18px 24px',
            borderBottom: '1px solid #1f1f23',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#141418',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                background: 'rgba(129, 140, 248, 0.15)',
                border: '1px solid rgba(129, 140, 248, 0.3)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <span className="material-symbols-outlined" style={{ color: '#818cf8', fontSize: '22px' }}>
                psychology_alt
              </span>
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: '#f4f4f5' }}>
                  AI Personality Index
                </h3>
                <span
                  style={{
                    fontSize: '11px',
                    fontFamily: "'JetBrains Mono', monospace",
                    background: 'rgba(129, 140, 248, 0.15)',
                    color: '#818cf8',
                    padding: '2px 7px',
                    borderRadius: '6px',
                    fontWeight: 600,
                  }}
                >
                  .md Personas
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '12.5px', color: '#71717a' }}>
                Overlay specialized reasoning behaviors, cognitive traits, and strict constraints.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#71717a',
              cursor: 'pointer',
              padding: '6px',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'color 0.15s ease',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = '#ffffff')}
            onMouseLeave={(e) => (e.currentTarget.style.color = '#71717a')}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>close</span>
          </button>
        </div>

        {/* Guest Lock Warning if in Guest Mode */}
        {isGuest && (
          <div
            style={{
              padding: '12px 24px',
              background: 'rgba(234, 179, 8, 0.1)',
              borderBottom: '1px solid rgba(234, 179, 8, 0.25)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <span className="material-symbols-outlined" style={{ color: '#eab308', fontSize: '18px' }}>
              lock
            </span>
            <span style={{ fontSize: '12.5px', color: '#fef08a' }}>
              You are in <strong>Guest Mode</strong>. You can preview system presets, but uploading custom <code>.md</code> persona profiles requires a registered account.
            </span>
          </div>
        )}

        {/* Tab Navigation */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 24px',
            background: '#111115',
            borderBottom: '1px solid #1f1f23',
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('index')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 14px',
              borderRadius: '8px',
              border: 'none',
              background: activeTab === 'index' ? '#27272a' : 'transparent',
              color: activeTab === 'index' ? '#ffffff' : '#a1a1aa',
              fontSize: '13px',
              fontWeight: 500,
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>grid_view</span>
            Persona Library ({personalities.length})
          </button>

          <button
            type="button"
            disabled={isGuest}
            onClick={() => setActiveTab('upload')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 14px',
              borderRadius: '8px',
              border: 'none',
              background: activeTab === 'upload' ? '#27272a' : 'transparent',
              color: isGuest ? '#52525b' : activeTab === 'upload' ? '#ffffff' : '#a1a1aa',
              fontSize: '13px',
              fontWeight: 500,
              cursor: isGuest ? 'not-allowed' : 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>upload_file</span>
            Upload .md File
          </button>

          <button
            type="button"
            disabled={isGuest}
            onClick={() => setActiveTab('create')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 14px',
              borderRadius: '8px',
              border: 'none',
              background: activeTab === 'create' ? '#27272a' : 'transparent',
              color: isGuest ? '#52525b' : activeTab === 'create' ? '#ffffff' : '#a1a1aa',
              fontSize: '13px',
              fontWeight: 500,
              cursor: isGuest ? 'not-allowed' : 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>add_circle</span>
            Manual Creator
          </button>

          {activePersonality && (
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '11px', color: '#71717a' }}>Active:</span>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: 'rgba(255,255,255,0.06)',
                  border: `1px solid ${activePersonality.color || '#818cf8'}`,
                  padding: '3px 10px',
                  borderRadius: '100px',
                }}
              >
                <span
                  className="material-symbols-outlined"
                  style={{ fontSize: '14px', color: activePersonality.color || '#818cf8' }}
                >
                  {activePersonality.icon || 'psychology'}
                </span>
                <span style={{ fontSize: '12px', fontWeight: 600, color: '#f4f4f5' }}>
                  {activePersonality.name}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectPersonality?.(null)}
                  title="Deactivate Persona (Use default mode prompts)"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#a1a1aa',
                    padding: 0,
                    marginLeft: '4px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>close</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Modal Body */}
        <div style={{ padding: '20px 24px', overflowY: 'auto', flex: 1 }}>
          {/* TAB 1: PERSONA LIBRARY */}
          {activeTab === 'index' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {/* Active Persona Banner if any */}
              {activePersonality ? (
                <div
                  style={{
                    padding: '16px',
                    borderRadius: '14px',
                    background: 'rgba(129, 140, 248, 0.08)',
                    border: `1px solid ${activePersonality.color || '#818cf8'}`,
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                  }}
                >
                  <div style={{ display: 'flex', gap: '14px' }}>
                    <div
                      style={{
                        width: '42px',
                        height: '42px',
                        borderRadius: '12px',
                        background: `${activePersonality.color || '#818cf8'}22`,
                        border: `1px solid ${activePersonality.color || '#818cf8'}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <span className="material-symbols-outlined" style={{ color: activePersonality.color || '#818cf8', fontSize: '24px' }}>
                        {activePersonality.icon || 'psychology'}
                      </span>
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '15px', fontWeight: 600, color: '#ffffff' }}>
                          {activePersonality.name}
                        </span>
                        <span style={{ fontSize: '10.5px', background: '#22c55e', color: '#000', fontWeight: 700, padding: '1px 6px', borderRadius: '4px' }}>
                          ACTIVE OVERLAY
                        </span>
                      </div>
                      <p style={{ margin: '4px 0 8px', fontSize: '12.5px', color: '#d4d4d8', lineHeight: 1.4 }}>
                        {activePersonality.description || activePersonality.system_prompt?.slice(0, 120) + '...'}
                      </p>
                      
                      {activePersonality.traits && activePersonality.traits.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                          {activePersonality.traits.map((t, idx) => (
                            <span key={idx} style={{ fontSize: '11px', background: 'rgba(255,255,255,0.06)', color: '#a1a1aa', padding: '2px 7px', borderRadius: '4px' }}>
                              • {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectPersonality?.(null)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      background: '#27272a',
                      border: '1px solid #3f3f46',
                      color: '#f4f4f5',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    Clear Overlay
                  </button>
                </div>
              ) : (
                <div
                  style={{
                    padding: '12px 16px',
                    borderRadius: '10px',
                    background: '#18181b',
                    border: '1px solid #27272a',
                    fontSize: '12.5px',
                    color: '#a1a1aa',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>No custom persona active. ATHENA is running with default system domain prompts.</span>
                </div>
              )}

              {/* Built-in System Presets */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                  <span className="material-symbols-outlined" style={{ fontSize: '18px', color: '#60a5fa' }}>
                    verified
                  </span>
                  <h4 style={{ margin: 0, fontSize: '13.5px', fontWeight: 600, color: '#f4f4f5', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    System Preset Personas
                  </h4>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: '12px' }}>
                  {presets.map((p) => {
                    const isActive = activePersonality?.id === p.id
                    return (
                      <div
                        key={p.id}
                        onClick={() => onSelectPersonality?.(isActive ? null : p)}
                        style={{
                          padding: '14px',
                          borderRadius: '14px',
                          background: isActive ? 'rgba(255,255,255,0.05)' : '#141418',
                          border: isActive ? `1.5px solid ${p.color}` : '1px solid #27272a',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                        }}
                        onMouseEnter={(e) => {
                          if (!isActive) e.currentTarget.style.borderColor = '#3f3f46'
                        }}
                        onMouseLeave={(e) => {
                          if (!isActive) e.currentTarget.style.borderColor = '#27272a'
                        }}
                      >
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <div
                                style={{
                                  width: '32px',
                                  height: '32px',
                                  borderRadius: '8px',
                                  background: `${p.color}22`,
                                  border: `1px solid ${p.color}55`,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <span className="material-symbols-outlined" style={{ color: p.color, fontSize: '18px' }}>
                                  {p.icon}
                                </span>
                              </div>
                              <span style={{ fontSize: '14px', fontWeight: 600, color: '#f4f4f5' }}>{p.name}</span>
                            </div>

                            <span
                              style={{
                                fontSize: '11px',
                                padding: '3px 8px',
                                borderRadius: '6px',
                                background: isActive ? p.color : '#27272a',
                                color: isActive ? '#000000' : '#a1a1aa',
                                fontWeight: isActive ? 700 : 500,
                              }}
                            >
                              {isActive ? 'ACTIVE' : 'SELECT'}
                            </span>
                          </div>

                          <p style={{ margin: '0 0 10px', fontSize: '12px', color: '#a1a1aa', lineHeight: 1.4 }}>
                            {p.description}
                          </p>

                          {p.traits && p.traits.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '8px' }}>
                              {p.traits.slice(0, 3).map((t, idx) => (
                                <span
                                  key={idx}
                                  style={{
                                    fontSize: '10px',
                                    background: 'rgba(255,255,255,0.04)',
                                    color: '#71717a',
                                    padding: '1px 5px',
                                    borderRadius: '4px',
                                  }}
                                >
                                  {t}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        {p.constraints && p.constraints.length > 0 && (
                          <div style={{ borderTop: '1px solid #1f1f23', paddingTop: '8px', fontSize: '11px', color: '#52525b' }}>
                            <span style={{ color: '#71717a', fontWeight: 500 }}>Key Rule: </span>
                            {p.constraints[0]}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* User Custom Personas */}
              {customList.length > 0 && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                    <span className="material-symbols-outlined" style={{ fontSize: '18px', color: '#a78bfa' }}>
                      folder_shared
                    </span>
                    <h4 style={{ margin: 0, fontSize: '13.5px', fontWeight: 600, color: '#f4f4f5', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Your Custom Personas ({customList.length})
                    </h4>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: '12px' }}>
                    {customList.map((p) => {
                      const isActive = activePersonality?.id === p.id
                      return (
                        <div
                          key={p.id}
                          onClick={() => onSelectPersonality?.(isActive ? null : p)}
                          style={{
                            padding: '14px',
                            borderRadius: '14px',
                            background: isActive ? 'rgba(255,255,255,0.05)' : '#141418',
                            border: isActive ? `1.5px solid ${p.color || '#818cf8'}` : '1px solid #27272a',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                          }}
                        >
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <div
                                  style={{
                                    width: '32px',
                                    height: '32px',
                                    borderRadius: '8px',
                                    background: `${p.color || '#818cf8'}22`,
                                    border: `1px solid ${p.color || '#818cf8'}55`,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                  }}
                                >
                                  <span className="material-symbols-outlined" style={{ color: p.color || '#818cf8', fontSize: '18px' }}>
                                    {p.icon || 'psychology'}
                                  </span>
                                </div>
                                <div>
                                  <span style={{ fontSize: '14px', fontWeight: 600, color: '#f4f4f5' }}>{p.name}</span>
                                  <span style={{ display: 'block', fontSize: '10px', color: '#71717a' }}>Custom .md</span>
                                </div>
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <button
                                  type="button"
                                  onClick={(e) => handleDeletePersonality(e, p.id)}
                                  title="Delete Custom Persona"
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: '#71717a',
                                    cursor: 'pointer',
                                    padding: '4px',
                                    borderRadius: '6px',
                                    display: 'flex',
                                    alignItems: 'center',
                                  }}
                                  onMouseEnter={(e) => (e.currentTarget.style.color = '#ef4444')}
                                  onMouseLeave={(e) => (e.currentTarget.style.color = '#71717a')}
                                >
                                  <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>delete</span>
                                </button>
                                <span
                                  style={{
                                    fontSize: '11px',
                                    padding: '3px 8px',
                                    borderRadius: '6px',
                                    background: isActive ? p.color || '#818cf8' : '#27272a',
                                    color: isActive ? '#000000' : '#a1a1aa',
                                    fontWeight: isActive ? 700 : 500,
                                  }}
                                >
                                  {isActive ? 'ACTIVE' : 'SELECT'}
                                </span>
                              </div>
                            </div>

                            <p style={{ margin: '0 0 10px', fontSize: '12px', color: '#a1a1aa', lineHeight: 1.4 }}>
                              {p.description || p.system_prompt?.slice(0, 100) + '...'}
                            </p>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: UPLOAD .MD FILE */}
          {activeTab === 'upload' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragActive(true)
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleFileDrop}
                onClick={() => fileInputRef.current?.click()}
                style={{
                  border: `2px dashed ${dragActive ? '#818cf8' : '#3f3f46'}`,
                  borderRadius: '16px',
                  padding: '36px 20px',
                  textAlign: 'center',
                  background: dragActive ? 'rgba(129, 140, 248, 0.05)' : '#141418',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".md,.markdown,.txt"
                  style={{ display: 'none' }}
                  onChange={handleFileDrop}
                />
                <span className="material-symbols-outlined" style={{ fontSize: '40px', color: '#818cf8', marginBottom: '8px' }}>
                  upload_file
                </span>
                <h4 style={{ margin: '0 0 4px', fontSize: '15px', fontWeight: 600, color: '#f4f4f5' }}>
                  Drop your Persona <code>.md</code> file here
                </h4>
                <p style={{ margin: '0 0 12px', fontSize: '12.5px', color: '#71717a' }}>
                  Supports standard YAML frontmatter (name, traits, constraints, icon, color).
                </p>
                <button
                  type="button"
                  style={{
                    padding: '6px 14px',
                    borderRadius: '8px',
                    background: '#27272a',
                    border: '1px solid #3f3f46',
                    color: '#f4f4f5',
                    fontSize: '12px',
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  Browse Files
                </button>
              </div>

              {uploading && (
                <div style={{ padding: '12px', textAlign: 'center', color: '#818cf8', fontSize: '13px' }}>
                  Parsing and indexing persona...
                </div>
              )}

              {uploadError && (
                <div style={{ padding: '12px', borderRadius: '10px', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.3)', color: '#fca5a5', fontSize: '13px' }}>
                  {uploadError}
                </div>
              )}

              {uploadSuccess && (
                <div style={{ padding: '12px', borderRadius: '10px', background: 'rgba(34, 197, 94, 0.1)', border: '1px solid rgba(34, 197, 94, 0.3)', color: '#86efac', fontSize: '13px' }}>
                  {uploadSuccess}
                </div>
              )}

              {/* Sample Markdown Format Reference */}
              <div style={{ borderTop: '1px solid #1f1f23', paddingTop: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: '#a1a1aa' }}>
                    YAML FRONTMATTER SCHEMA EXAMPLE
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(SAMPLE_MD_TEMPLATE)
                      alert('Sample markdown template copied to clipboard!')
                    }}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#818cf8',
                      fontSize: '11.5px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>content_copy</span>
                    Copy Sample
                  </button>
                </div>
                <pre
                  style={{
                    background: '#09090b',
                    padding: '12px',
                    borderRadius: '10px',
                    border: '1px solid #27272a',
                    fontSize: '11.5px',
                    color: '#94a3b8',
                    fontFamily: "'JetBrains Mono', monospace",
                    overflowX: 'auto',
                    lineHeight: 1.5,
                  }}
                >
                  {SAMPLE_MD_TEMPLATE}
                </pre>
              </div>
            </div>
          )}

          {/* TAB 3: MANUAL CREATOR */}
          {activeTab === 'create' && (
            <form onSubmit={handleManualCreate} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', color: '#a1a1aa', fontWeight: 500, marginBottom: '4px' }}>
                    Persona Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Socratic Mentor, Code Auditor"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      background: '#141418',
                      border: '1px solid #27272a',
                      color: '#ffffff',
                      fontSize: '13px',
                      outline: 'none',
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', color: '#a1a1aa', fontWeight: 500, marginBottom: '4px' }}>
                    Accent Color
                  </label>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="color"
                      value={formData.color}
                      onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                      style={{
                        width: '38px',
                        height: '36px',
                        padding: 0,
                        border: 'none',
                        borderRadius: '6px',
                        background: 'transparent',
                        cursor: 'pointer',
                      }}
                    />
                    <input
                      type="text"
                      value={formData.color}
                      onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                      style={{
                        flex: 1,
                        padding: '8px 12px',
                        borderRadius: '8px',
                        background: '#141418',
                        border: '1px solid #27272a',
                        color: '#ffffff',
                        fontSize: '13px',
                        outline: 'none',
                        fontFamily: "'JetBrains Mono', monospace",
                      }}
                    />
                  </div>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', color: '#a1a1aa', fontWeight: 500, marginBottom: '4px' }}>
                  Description / Purpose
                </label>
                <input
                  type="text"
                  placeholder="Brief summary of persona behavior..."
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: '#141418',
                    border: '1px solid #27272a',
                    color: '#ffffff',
                    fontSize: '13px',
                    outline: 'none',
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', color: '#a1a1aa', fontWeight: 500, marginBottom: '4px' }}>
                  Dominant Traits (comma-separated)
                </label>
                <input
                  type="text"
                  placeholder="Inquisitive, Skeptical, Meticulous, Pedagogical"
                  value={formData.traits}
                  onChange={(e) => setFormData({ ...formData, traits: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: '#141418',
                    border: '1px solid #27272a',
                    color: '#ffffff',
                    fontSize: '13px',
                    outline: 'none',
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', color: '#a1a1aa', fontWeight: 500, marginBottom: '4px' }}>
                  Strict Constraints (one per line)
                </label>
                <textarea
                  rows={2}
                  placeholder="Never guess without citation&#10;Lead with bottom-line executive summary"
                  value={formData.constraints}
                  onChange={(e) => setFormData({ ...formData, constraints: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: '#141418',
                    border: '1px solid #27272a',
                    color: '#ffffff',
                    fontSize: '13px',
                    outline: 'none',
                    resize: 'vertical',
                    fontFamily: "'Inter', sans-serif",
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', color: '#a1a1aa', fontWeight: 500, marginBottom: '4px' }}>
                  System Prompt Directives *
                </label>
                <textarea
                  rows={4}
                  required
                  placeholder="Detailed behavioral rules and cognitive instructions..."
                  value={formData.system_prompt}
                  onChange={(e) => setFormData({ ...formData, system_prompt: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: '#141418',
                    border: '1px solid #27272a',
                    color: '#ffffff',
                    fontSize: '13px',
                    outline: 'none',
                    resize: 'vertical',
                    fontFamily: "'Inter', sans-serif",
                  }}
                />
              </div>

              {uploadError && (
                <div style={{ padding: '10px', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.1)', color: '#fca5a5', fontSize: '12.5px' }}>
                  {uploadError}
                </div>
              )}

              {uploadSuccess && (
                <div style={{ padding: '10px', borderRadius: '8px', background: 'rgba(34, 197, 94, 0.1)', color: '#86efac', fontSize: '12.5px' }}>
                  {uploadSuccess}
                </div>
              )}

              <button
                type="submit"
                disabled={uploading}
                style={{
                  padding: '10px 16px',
                  borderRadius: '10px',
                  background: '#818cf8',
                  border: 'none',
                  color: '#000000',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  cursor: uploading ? 'not-allowed' : 'pointer',
                  marginTop: '4px',
                }}
              >
                {uploading ? 'Saving...' : 'Save & Activate Persona'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
