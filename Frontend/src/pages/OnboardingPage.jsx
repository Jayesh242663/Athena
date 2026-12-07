import React, { useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import AthenaLogo from '../components/AthenaLogo'
import InteractiveDottedGrid from '../components/InteractiveDottedGrid'
import { DOMAINS, getModesForDomains, saveStoredUserDomains, getStoredUserDomains } from '../config/domainModes'
import { getSupabase, isSupabaseConfigured } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'

export default function OnboardingPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user } = useAuth()
  const isEditing = location.state?.editMode || false

  // Selected domains state
  const [selectedDomains, setSelectedDomains] = useState(() => {
    const existing = getStoredUserDomains()
    if (existing && existing.length > 0) return existing
    return ['analysis']
  })

  const [activeHoverId, setActiveHoverId] = useState(null)
  const [isSaving, setIsSaving] = useState(false)

  // Compute live unlocked modes
  const unlockedModes = getModesForDomains(selectedDomains)

  // Currently focused domain for the live inspector card
  const focusedDomain = DOMAINS.find(d => d.id === (activeHoverId || selectedDomains[0] || 'analysis')) || DOMAINS[0]

  const toggleDomain = (domainId) => {
    setSelectedDomains(prev => {
      if (prev.includes(domainId)) {
        if (prev.length === 1) return prev // keep at least one active
        return prev.filter(id => id !== domainId)
      } else {
        return [...prev, domainId]
      }
    })
  }

  const selectAll = () => {
    setSelectedDomains(DOMAINS.map(d => d.id))
  }

  const handleComplete = async () => {
    if (selectedDomains.length === 0) return
    setIsSaving(true)

    try {
      // 1. Save domains and onboarding flags to localStorage
      saveStoredUserDomains(selectedDomains)
      localStorage.setItem('athena_user_onboarded', 'true')
      if (user?.id) {
        localStorage.setItem(`athena_user_onboarded_${user.id}`, 'true')
      }

      // 2. Set default response mode if current one is not in unlocked modes
      const currentMode = localStorage.getItem('athena_response_mode')
      if (!currentMode || !unlockedModes.some(m => m.id === currentMode)) {
        localStorage.setItem('athena_response_mode', unlockedModes[0]?.id || 'quick')
      }

      // 3. Persist to Supabase metadata if logged in
      if (isSupabaseConfigured() && user) {
        try {
          const client = getSupabase()
          await client.auth.updateUser({
            data: {
              domains: selectedDomains,
              primary_domain: selectedDomains[0],
              onboarded: true,
            }
          })
        } catch (e) {
          console.warn('[Onboarding] Could not sync domains to Supabase:', e)
        }
      }
    } finally {
      setIsSaving(false)
      navigate('/', { replace: true })
    }
  }

  // Domain visual styling configuration matching the matte reference pill aesthetic (no glow)
  const getPillTheme = (domain, isSelected, isHovered) => {
    const hex = domain.color || '#38bdf8'

    if (isSelected) {
      return {
        background: `color-mix(in srgb, ${hex} 15%, #161820)`,
        border: `1.5px solid color-mix(in srgb, ${hex} 45%, transparent)`,
        color: hex,
        boxShadow: 'none',
        transform: isHovered ? 'translateY(-1px)' : 'none',
        opacity: 1,
      }
    }

    if (isHovered) {
      return {
        background: `color-mix(in srgb, ${hex} 8%, #161820)`,
        border: `1.5px solid color-mix(in srgb, ${hex} 25%, transparent)`,
        color: `color-mix(in srgb, ${hex} 80%, #ffffff)`,
        boxShadow: 'none',
        transform: 'translateY(-1px)',
        opacity: 0.9,
      }
    }

    return {
      background: '#161820',
      border: '1.5px solid rgba(255, 255, 255, 0.07)',
      color: 'rgba(255, 255, 255, 0.45)',
      boxShadow: 'none',
      transform: 'none',
      opacity: 0.7,
    }
  }

  return (
    <div style={{
      position: 'relative',
      minHeight: '100vh',
      width: '100%',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '48px 24px',
      background: '#0e1015',
      color: '#ededed',
      overflowX: 'hidden',
      fontFamily: "'Inter', sans-serif",
    }}>
      {/* Background Interactive Fluid Dotted Grid */}
      <InteractiveDottedGrid />

      {/* Main Center Stage Container */}
      <div style={{
        position: 'relative',
        zIndex: 10,
        width: '100%',
        maxWidth: '820px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '36px',
        animation: 'fadeIn 0.5s cubic-bezier(0.16, 1, 0.3, 1)',
      }}>

        {/* Brand Header */}
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '5px 12px',
            borderRadius: '9999px',
            background: 'rgba(255, 255, 255, 0.03)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            backdropFilter: 'blur(12px)',
          }}>
            <AthenaLogo variant="mark" size={14} />
            <span style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: '10px',
              letterSpacing: '0.2em',
              textTransform: 'uppercase',
              color: 'rgba(255, 255, 255, 0.7)',
              fontWeight: 600,
            }}>
              ATHENA INTELLIGENCE
            </span>
          </div>

          <h1 style={{
            fontSize: 'clamp(28px, 4.5vw, 40px)',
            fontWeight: 700,
            letterSpacing: '-0.03em',
            margin: '4px 0 0',
            color: '#ffffff',
            lineHeight: 1.15,
          }}>
            {isEditing ? 'Customize Workspace Domains' : 'Choose your focus areas'}
          </h1>

          <p style={{
            fontSize: '13.5px',
            color: 'rgba(255, 255, 255, 0.5)',
            maxWidth: '520px',
            margin: 0,
            lineHeight: 1.5,
          }}>
            Select one or more disciplines. Athena unlocks specialized system prompt reasoning modes tuned for your domain.
          </p>
        </div>

        {/* ══ THE PILL CAPSULE SELECTION MATRIX (Inspired by reference image) ══ */}
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '14px',
          maxWidth: '720px',
          padding: '12px 8px',
        }}>
          {DOMAINS.map((domain) => {
            const isSelected = selectedDomains.includes(domain.id)
            const isHovered = activeHoverId === domain.id
            const pillStyle = getPillTheme(domain, isSelected, isHovered)

            return (
              <button
                key={domain.id}
                type="button"
                onClick={() => toggleDomain(domain.id)}
                onMouseEnter={() => setActiveHoverId(domain.id)}
                onMouseLeave={() => setActiveHoverId(null)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '12px 22px',
                  borderRadius: '9999px',
                  cursor: 'pointer',
                  userSelect: 'none',
                  outline: 'none',
                  fontFamily: "'Inter', sans-serif",
                  fontSize: '14px',
                  fontWeight: isSelected ? 600 : 500,
                  letterSpacing: '-0.01em',
                  transition: 'all 0.22s cubic-bezier(0.16, 1, 0.3, 1)',
                  ...pillStyle,
                }}
              >
                {/* Pill Icon */}
                <span
                  className="material-symbols-outlined"
                  style={{
                    fontSize: '18px',
                    color: isSelected ? domain.color : isHovered ? domain.color : 'rgba(255, 255, 255, 0.45)',
                    transition: 'color 0.2s',
                    flexShrink: 0,
                  }}
                >
                  {domain.icon}
                </span>

                {/* Pill Title */}
                <span>{domain.name}</span>

                {/* Status Dot / Check Badge */}
                <div style={{
                  width: '18px',
                  height: '18px',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: isSelected ? `${domain.color}25` : 'rgba(255, 255, 255, 0.05)',
                  border: `1px solid ${isSelected ? domain.color : 'rgba(255, 255, 255, 0.1)'}`,
                  color: isSelected ? domain.color : 'transparent',
                  marginLeft: '2px',
                  transition: 'all 0.2s',
                  flexShrink: 0,
                }}>
                  {isSelected ? (
                    <span className="material-symbols-outlined" style={{ fontSize: '13px', fontWeight: 800 }}>
                      check
                    </span>
                  ) : (
                    <span style={{ width: '4px', height: '4px', borderRadius: '50%', background: 'rgba(255, 255, 255, 0.25)' }} />
                  )}
                </div>
              </button>
            )
          })}
        </div>

        {/* Quick Multi-select Shortcut */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginTop: '-14px', marginBottom: '8px' }}>
          <button
            type="button"
            onClick={selectAll}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'rgba(255, 255, 255, 0.4)',
              fontSize: '11.5px',
              fontFamily: "'JetBrains Mono', monospace",
              cursor: 'pointer',
              textDecoration: 'underline',
              padding: '4px 8px',
              transition: 'color 0.2s',
            }}
            onMouseEnter={(e) => e.target.style.color = '#ffffff'}
            onMouseLeave={(e) => e.target.style.color = 'rgba(255, 255, 255, 0.4)'}
          >
            Select All ({DOMAINS.length} Domains)
          </button>
        </div>

        {/* ══ LAUNCH ACTION BUTTON ══ */}
        <button
          type="button"
          onClick={handleComplete}
          disabled={isSaving || selectedDomains.length === 0}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '10px',
            padding: '15px 36px',
            borderRadius: '9999px',
            background: '#ffffff',
            color: '#0a0a0a',
            fontSize: '14.5px',
            fontWeight: 600,
            cursor: selectedDomains.length === 0 ? 'not-allowed' : 'pointer',
            opacity: selectedDomains.length === 0 ? 0.4 : 1,
            boxShadow: '0 6px 28px rgba(255, 255, 255, 0.18)',
            minWidth: '260px',
          }}
          className="btn-primary"
        >
          {isSaving ? (
            <>
              <div style={{
                width: '14px',
                height: '14px',
                border: '2px solid rgba(0,0,0,0.3)',
                borderTopColor: '#000000',
                borderRadius: '50%',
                animation: 'spin 0.6s linear infinite',
              }} />
              <span>Configuring Workspace...</span>
            </>
          ) : (
            <>
              <span>{isEditing ? 'Save & Return to Workspace' : 'Launch Athena Workspace'}</span>
              <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>
                arrow_forward
              </span>
            </>
          )}
        </button>

      </div>
    </div>
  )
}
