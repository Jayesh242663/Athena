import React, { useEffect, useRef } from 'react'

/**
 * InteractiveDottedGrid
 * High-performance 2D Canvas that renders ATHENA's monochromatic dotted matrix
 * with a silky-smooth elastic fluid distortion field around the mouse cursor.
 */
export default function InteractiveDottedGrid({
  dotSpacing = 24,
  dotRadius = 1.1,
  distortionRadius = 70,
  distortionStrength = 16,
  baseColor = 'rgba(255, 255, 255, 0.08)',
  activeColor = 'rgba(255, 255, 255, 0.38)',
  style = {},
  className = '',
}) {
  const canvasRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return

    let animationFrameId
    let width = 0
    let height = 0
    let dpr = window.devicePixelRatio || 1

    // Raw mouse coordinates
    const targetMouse = {
      x: -9999,
      y: -9999,
      active: false,
    }

    // Fluid interpolated mouse position for organic smoothing
    const smoothMouse = {
      x: -9999,
      y: -9999,
      active: false,
    }

    // Grid of dots
    let dots = []

    function initGrid() {
      const rect = canvas.getBoundingClientRect()
      width = rect.width || window.innerWidth
      height = rect.height || window.innerHeight

      canvas.width = width * dpr
      canvas.height = height * dpr
      ctx.scale(dpr, dpr)

      dots = []
      const cols = Math.ceil(width / dotSpacing) + 2
      const rows = Math.ceil(height / dotSpacing) + 2

      const offsetX = (width - (cols - 1) * dotSpacing) / 2
      const offsetY = (height - (rows - 1) * dotSpacing) / 2

      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          const originX = offsetX + i * dotSpacing
          const originY = offsetY + j * dotSpacing
          dots.push({
            originX,
            originY,
            x: originX,
            y: originY,
            vx: 0,
            vy: 0,
            brightness: 0,
          })
        }
      }
    }

    initGrid()

    const handleMouseMove = (e) => {
      const rect = canvas.getBoundingClientRect()
      targetMouse.x = e.clientX - rect.left
      targetMouse.y = e.clientY - rect.top
      targetMouse.active = true

      // On first entrance, jump smoothMouse close to avoid flying across the screen
      if (!smoothMouse.active) {
        smoothMouse.x = targetMouse.x
        smoothMouse.y = targetMouse.y
        smoothMouse.active = true
      }
    }

    const handleMouseLeave = () => {
      targetMouse.active = false
    }

    const handleResize = () => {
      initGrid()
    }

    window.addEventListener('mousemove', handleMouseMove, { passive: true })
    window.addEventListener('resize', handleResize, { passive: true })
    document.addEventListener('mouseleave', handleMouseLeave)

    // Animation Loop
    function render() {
      ctx.clearRect(0, 0, width, height)

      // Smoothly interpolate mouse position (fluid momentum)
      if (targetMouse.active) {
        smoothMouse.x += (targetMouse.x - smoothMouse.x) * 0.14
        smoothMouse.y += (targetMouse.y - smoothMouse.y) * 0.14
        smoothMouse.active = true
      } else {
        // Slowly drift away when inactive
        smoothMouse.x += (-9999 - smoothMouse.x) * 0.08
        smoothMouse.y += (-9999 - smoothMouse.y) * 0.08
        if (Math.abs(smoothMouse.x - (-9999)) < 50) {
          smoothMouse.active = false
        }
      }

      const distRadiusSq = distortionRadius * distortionRadius

      for (let i = 0; i < dots.length; i++) {
        const dot = dots[i]

        // Calculate distance from smooth cursor to resting origin
        const dx = dot.originX - smoothMouse.x
        const dy = dot.originY - smoothMouse.y
        const distSq = dx * dx + dy * dy

        let targetX = dot.originX
        let targetY = dot.originY
        let targetBrightness = 0

        if (distSq < distRadiusSq && smoothMouse.active) {
          const dist = Math.sqrt(distSq)
          const normDist = dist / distortionRadius
          
          // Smoothstep Hermite curve: 3x^2 - 2x^3 (zero derivative at boundaries = ultra silky)
          const smoothFactor = 1 - (3 * normDist * normDist - 2 * normDist * normDist * normDist)
          const push = smoothFactor * distortionStrength

          if (dist > 0.001) {
            targetX = dot.originX + (dx / dist) * push
            targetY = dot.originY + (dy / dist) * push
          }
          targetBrightness = smoothFactor
        }

        // Soft, critical-damped spring physics
        const spring = 0.075
        const damping = 0.84

        dot.vx = (dot.vx + (targetX - dot.x) * spring) * damping
        dot.vy = (dot.vy + (targetY - dot.y) * spring) * damping

        dot.x += dot.vx
        dot.y += dot.vy

        // Smooth luminous fade
        dot.brightness += (targetBrightness - dot.brightness) * 0.1

        // Render dot
        ctx.beginPath()
        const r = dotRadius + dot.brightness * 0.7
        ctx.arc(dot.x, dot.y, r, 0, Math.PI * 2)

        if (dot.brightness > 0.03) {
          ctx.fillStyle = activeColor
          ctx.globalAlpha = 0.35 + dot.brightness * 0.65
        } else {
          ctx.fillStyle = baseColor
          ctx.globalAlpha = 1
        }
        ctx.fill()
      }

      ctx.globalAlpha = 1
      animationFrameId = requestAnimationFrame(render)
    }

    render()

    return () => {
      cancelAnimationFrame(animationFrameId)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('resize', handleResize)
      document.removeEventListener('mouseleave', handleMouseLeave)
    }
  }, [dotSpacing, dotRadius, distortionRadius, distortionStrength, baseColor, activeColor])

  return (
    <canvas
      ref={canvasRef}
      className={`interactive-dotted-canvas ${className}`}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
        ...style,
      }}
    />
  )
}
