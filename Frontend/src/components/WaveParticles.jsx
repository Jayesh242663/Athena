import { useRef, useMemo } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { createNoise2D } from 'simplex-noise'

function ParticleField({ isTemporaryChat = false }) {
  const pointsRef = useRef()
  const noise2D = useMemo(() => createNoise2D(), [])

  // Grid dimensions
  const countX = 70
  const countY = 40
  const total = countX * countY

  // Create initial attributes
  const { positions, colors } = useMemo(() => {
    const positions = new Float32Array(total * 3)
    const colors = new Float32Array(total * 3)

    // Curated Athena Intelligence color palette
    const colorTeal   = new THREE.Color('#2dd4bf') // Ice Teal
    const colorGold   = new THREE.Color('#e5b869') // Athena Auric Gold
    const colorSilver = new THREE.Color('#94a3b8') // Titanium Slate
    const colorWhite  = new THREE.Color('#f8fafc') // Pure Luminous

    let index = 0
    for (let x = 0; x < countX; x++) {
      for (let y = 0; y < countY; y++) {
        const u = x / (countX - 1)
        const v = y / (countY - 1)

        // Space particles across a grid
        const px = (u - 0.5) * 60
        const pz = (v - 0.5) * 35
        const py = 0

        positions[index * 3]     = px
        positions[index * 3 + 1] = py
        positions[index * 3 + 2] = pz

        let finalCol = new THREE.Color()
        if (isTemporaryChat) {
          // Pure luminous silver-white in temporary chat mode
          finalCol.copy(colorSilver).lerp(colorWhite, u)
        } else {
          // Athena intelligent wave gradient flow (Teal -> Gold -> Titanium White)
          if (u < 0.45) {
            finalCol.copy(colorTeal).lerp(colorGold, u / 0.45)
          } else {
            finalCol.copy(colorGold).lerp(colorWhite, (u - 0.45) / 0.55)
          }
        }

        colors[index * 3]     = finalCol.r
        colors[index * 3 + 1] = finalCol.g
        colors[index * 3 + 2] = finalCol.b

        index++
      }
    }
    return { positions, colors }
  }, [total, countX, countY, isTemporaryChat])

  const timeRef = useRef(0)

  // Displace heights in real-time with organic wave noise
  useFrame((state, delta) => {
    timeRef.current += delta
    const time = timeRef.current
    const posAttr = pointsRef.current.geometry.attributes.position
    const array = posAttr.array

    let index = 0
    for (let x = 0; x < countX; x++) {
      for (let y = 0; y < countY; y++) {
        const px = array[index * 3]
        const pz = array[index * 3 + 2]

        // Layer 1: Broad, slow ambient swell
        const swell = noise2D(px * 0.02 + time * 0.1, pz * 0.035 - time * 0.08) * 3.8

        // Layer 2: Fast secondary ripples
        const ripples = noise2D(px * 0.07 - time * 0.22, pz * 0.08 + time * 0.18) * 1.4

        // Layer 3: Dynamic high-frequency sine ripple
        const sineWave = Math.sin(px * 0.1 + pz * 0.07 + time * 0.75) * 0.8

        // Set displacement height (Y)
        array[index * 3 + 1] = swell + ripples + sineWave

        index++
      }
    }
    posAttr.needsUpdate = true
  })

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          args={[positions, 3]}
        />
        <bufferAttribute
          attach="attributes-color"
          args={[colors, 3]}
        />
      </bufferGeometry>
      <pointsMaterial
        size={0.16}
        sizeAttenuation={true}
        vertexColors={true}
        transparent={true}
        opacity={isTemporaryChat ? 0.9 : 0.85}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </points>
  )
}

export default function WaveParticles({ isTemporaryChat = false }) {
  return (
    <div
      className="wave-particles-container"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100%',
        height: '100vh',
        pointerEvents: 'none',
        zIndex: 0,
        opacity: isTemporaryChat ? 0.12 : 0.22,
        transform: isTemporaryChat ? 'scale(0.98)' : 'scale(1)',
        transition: 'opacity 0.6s cubic-bezier(0.23, 1, 0.32, 1), transform 0.6s cubic-bezier(0.23, 1, 0.32, 1)',
        maskImage: 'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.7) 60%, rgba(0,0,0,0) 100%)',
        WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.7) 60%, rgba(0,0,0,0) 100%)',
      }}
    >
      <Canvas
        camera={{ position: [0, 24, 38], fov: 40 }}
        onCreated={({ gl }) => {
          gl.setClearColor(new THREE.Color('#000000'), 0)
        }}
      >
        <ambientLight intensity={isTemporaryChat ? 1.0 : 1.5} />
        <ParticleField isTemporaryChat={isTemporaryChat} />
      </Canvas>
    </div>
  )
}

