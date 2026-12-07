import { useState, useRef, useEffect, useMemo } from 'react'
import { Canvas, useThree, useFrame } from '@react-three/fiber'
import { OrbitControls, Html } from '@react-three/drei'
import { useNavigate } from 'react-router-dom'
import * as THREE from 'three'
import { useAuth } from '../context/AuthContext'
import AthenaLogo from '../components/AthenaLogo'
import { apiUrl } from '../utils/apiClient'


/* ─── Entity Colors & Configuration (Athena Bespoke Identity) ─── */
const TYPE_COLORS = {
  Concept: '#2dd4bf',       // Ice Teal (Semantic Mesh)
  Organization: '#e5b869',  // Athena Auric Gold
  Person: '#f07167',        // Cinnabar Coral
  Model: '#a370f7',         // Amethyst Quartz
  Product: '#52b788',       // Alpine Sage
  Technology: '#4361ee',    // Electric Cobalt
  Event: '#94a3b8',         // Titanium Slate
  Location: '#e5b869',      // Athena Gold
}

function seededRandom(seed) {
  let x = Math.sin(seed++) * 10000
  return x - Math.floor(x)
}

function computeDegrees(nodes, edges) {
  const degrees = {}
  Object.keys(nodes).forEach(id => { degrees[id] = 0 })
  edges.forEach(e => {
    if (degrees[e.from] !== undefined) degrees[e.from]++
    if (degrees[e.to] !== undefined) degrees[e.to]++
  })
  return degrees
}

const EMPTY_GRAPH = { nodes: {}, edges: [] }

/* ─── 3D Node Mesh Component ─── */
function Node3D({ id, node, isSelected, isHovered, isDimmed, setSelected, setHovered, nodeRef, onContextMenu }) {
  const groupRef = useRef()
  const baseSize = node.size || 0.6
  const targetScale = isSelected ? 1.35 : isHovered ? 1.2 : 1.0

  useFrame((state, delta) => {
    if (groupRef.current && state.camera && nodeRef.current) {
      const elapsed = state.clock.getElapsedTime()
      const pulse = (isSelected || isHovered) ? Math.sin(elapsed * 6.0) * 0.05 : 0
      
      const dist = state.camera.position.distanceTo(nodeRef.current.position)
      const distScale = Math.max(1.0, Math.pow(dist / 28.0, 0.65))
      
      const currentScale = groupRef.current.scale.x
      const nextScale = THREE.MathUtils.lerp(currentScale, (targetScale + pulse) * distScale, delta * 12)
      groupRef.current.scale.setScalar(nextScale)
    }
  })

  const nodeColor = node.color || '#c0c1ff'
  const opacityMult = isDimmed ? 0.12 : 1.0

  return (
    <group ref={nodeRef} position={node.pos}>
      <group ref={groupRef}>
        {/* Core sphere */}
        <mesh
          onClick={(e) => {
            e.stopPropagation()
            setSelected(id)
          }}
          onContextMenu={(e) => {
            e.stopPropagation()
            e.nativeEvent.preventDefault()
            onContextMenu(id, e.nativeEvent.clientX, e.nativeEvent.clientY)
          }}
          onPointerOver={(e) => {
            e.stopPropagation()
            setHovered(id)
          }}
          onPointerOut={() => {
            setHovered(null)
          }}
          style={{ cursor: 'pointer' }}
        >
          <sphereGeometry args={[baseSize, 24, 24]} />
          <meshPhongMaterial
            color={nodeColor}
            emissive={nodeColor}
            emissiveIntensity={(isSelected ? 1.5 : isHovered ? 1.1 : 0.75) * opacityMult}
            specular={new THREE.Color(0xffffff)}
            shininess={100}
            transparent={isDimmed}
            opacity={opacityMult}
          />
        </mesh>

        {/* Inner bright halo */}
        <mesh>
          <sphereGeometry args={[baseSize * 1.75, 16, 16]} />
          <meshBasicMaterial
            color={nodeColor}
            transparent
            opacity={(isSelected ? 0.5 : isHovered ? 0.38 : 0.24) * opacityMult}
            depthWrite={false}
          />
        </mesh>

        {/* Outer aura bloom */}
        <mesh>
          <sphereGeometry args={[baseSize * 2.8, 16, 16]} />
          <meshBasicMaterial
            color={nodeColor}
            transparent
            opacity={(isSelected ? 0.25 : 0.12) * opacityMult}
            depthWrite={false}
          />
        </mesh>
      </group>

      {(isSelected || isHovered || node.primary) && !isDimmed && (
        <Html
          distanceFactor={22}
          center
          position={[0, baseSize + 1.4, 0]}
          style={{ pointerEvents: 'none', userSelect: 'none' }}
        >
          <div style={{
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: node.primary ? '10px' : '8px',
            fontWeight: node.primary ? 600 : 400,
            color: isSelected ? '#ffffff' : 'rgba(255, 255, 255, 0.9)',
            background: 'rgba(5, 6, 18, 0.94)',
            border: isSelected ? `1px solid ${nodeColor}` : '1px solid rgba(255,255,255,0.2)',
            borderRadius: '5px',
            padding: '4px 8px',
            whiteSpace: 'nowrap',
            boxShadow: `0 4px 14px rgba(0,0,0,0.9), 0 0 14px ${nodeColor}60`,
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
          }}>
            {node.label}
          </div>
        </Html>
      )}
    </group>
  )
}

/* ─── Flying Camera Controller ─── */
function CameraController({ targetPosition, maxGraphRadius }) {
  const { camera, controls } = useThree()

  useEffect(() => {
    if (!camera || !targetPosition) return
    const duration = 750
    const startTime = Date.now()

    const startPos = camera.position.clone()
    const targetVec = new THREE.Vector3(...targetPosition)
    const startTarget = controls ? controls.target.clone() : new THREE.Vector3(0,0,0)
    
    // Offset camera slightly from target position
    const desiredPos = targetVec.clone().add(new THREE.Vector3(0, 5, 22))

    let animationFrameId
    const anim = () => {
      const elapsed = Date.now() - startTime
      const progress = Math.min(1, elapsed / duration)
      const easeProgress = 1 - Math.pow(1 - progress, 3)

      camera.position.lerpVectors(startPos, desiredPos, easeProgress)
      if (controls) {
        controls.target.lerpVectors(startTarget, targetVec, easeProgress)
        controls.update()
      }
      camera.updateProjectionMatrix()

      if (progress < 1) {
        animationFrameId = requestAnimationFrame(anim)
      }
    }
    animationFrameId = requestAnimationFrame(anim)

    return () => cancelAnimationFrame(animationFrameId)
  }, [targetPosition, camera, controls])

  return null
}

/* ─── Main 3D Graph Component ─── */
function InteractiveGraph3D({
  graphData, selected, setSelected, hovered, setHovered,
  hiddenTypes, onContextMenu, hoverEdge, setHoverEdge,
}) {
  const { camera } = useThree()
  const nodeRefs = useRef({})
  const lineRefs = useRef([])

  const nodes = graphData.nodes || {}
  const edges = graphData.edges || []

  // Compute 1-hop connected nodes for Spotlight/Dimming effect
  const connectedNodeIds = useMemo(() => {
    if (!selected) return null
    const connected = new Set([selected])
    edges.forEach(e => {
      if (e.from === selected) connected.add(e.to)
      if (e.to === selected) connected.add(e.from)
    })
    return connected
  }, [selected, edges])

  const nodePositionsRef = useRef({})

  useEffect(() => {
    nodePositionsRef.current = Object.fromEntries(
      Object.entries(nodes).map(([id, node]) => [id, new THREE.Vector3(...(node.pos || [0,0,0]))])
    )
  }, [nodes])

  useFrame((state) => {
    const time = state.clock.getElapsedTime()

    if (camera) {
      const distance = camera.position.length()
      const scale = 18 / distance
      document.documentElement.style.setProperty('--grid-zoom-scale', scale)
    }

    Object.entries(nodes).forEach(([id, node]) => {
      const base = node.pos || [0,0,0]
      const targetVec = nodePositionsRef.current[id]
      if (!targetVec) return

      const isCore = id === 'core'
      const offsetSpeed = isCore ? 0.2 : 0.45
      const amp = isCore ? 0.05 : 0.22

      const ox = Math.sin(time * offsetSpeed + base[0] * 0.4) * amp
      const oy = Math.cos(time * 0.85 * offsetSpeed + base[1] * 0.4) * amp
      const oz = Math.sin(time * 0.65 * offsetSpeed + base[2] * 0.4) * amp

      targetVec.set(base[0] + ox, base[1] + oy, base[2] + oz)

      const meshGroup = nodeRefs.current[id]
      if (meshGroup) {
        meshGroup.position.copy(targetVec)
      }
    })

    edges.forEach((edge, i) => {
      const line = lineRefs.current[i]
      if (line && line.geometry && line.geometry.attributes.position) {
        const srcPos = nodePositionsRef.current[edge.from]
        const dstPos = nodePositionsRef.current[edge.to]
        if (srcPos && dstPos) {
          const array = line.geometry.attributes.position.array
          array[0] = srcPos.x
          array[1] = srcPos.y
          array[2] = srcPos.z
          array[3] = dstPos.x
          array[4] = dstPos.y
          array[5] = dstPos.z
          line.geometry.attributes.position.needsUpdate = true
        }
      }
    })
  })

  const nodeList = Object.entries(nodes).filter(([_, n]) => !hiddenTypes.has(n.type))

  return (
    <group>
      {edges.map((edge, i) => {
        const src = nodes[edge.from]
        const dst = nodes[edge.to]
        if (!src || !dst) return null
        if (hiddenTypes.has(src.type) || hiddenTypes.has(dst.type)) return null

        const isConnectedToSelected = !connectedNodeIds || (connectedNodeIds.has(edge.from) && connectedNodeIds.has(edge.to))
        const isActive = selected === edge.from || selected === edge.to
        const isHoveredEdge = hovered === edge.from || hovered === edge.to

        const lineColor = isActive ? '#ffffff' : isHoveredEdge ? (src.color || '#c0c1ff') : (src.color || '#818cf8')
        const opacity = !isConnectedToSelected ? 0.05 : isActive ? 0.85 : isHoveredEdge ? 0.6 : 0.28

        const srcVec = nodePositionsRef.current[edge.from] || new THREE.Vector3(...(src.pos || [0,0,0]))
        const dstVec = nodePositionsRef.current[edge.to] || new THREE.Vector3(...(dst.pos || [0,0,0]))
        const midPos = [(srcVec.x + dstVec.x) / 2, (srcVec.y + dstVec.y) / 2 + 0.6, (srcVec.z + dstVec.z) / 2]

        return (
          <group key={i}>
            <line ref={(el) => { lineRefs.current[i] = el }}>
              <bufferGeometry>
                <bufferAttribute
                  attach="attributes-position"
                  args={[new Float32Array([...(src.pos || [0,0,0]), ...(dst.pos || [0,0,0])]), 3]}
                />
              </bufferGeometry>
              <lineBasicMaterial
                color={lineColor}
                linewidth={1}
                transparent
                opacity={opacity}
              />
            </line>

            {/* Edge relationship label on hover or connected selection */}
            {(isActive || isHoveredEdge) && (
              <Html distanceFactor={24} center position={midPos} style={{ pointerEvents: 'none', userSelect: 'none' }}>
                <div style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: '8px',
                  color: '#c0c1ff',
                  background: 'rgba(5, 6, 18, 0.9)',
                  border: '1px solid rgba(192, 193, 255, 0.3)',
                  borderRadius: '4px',
                  padding: '2px 6px',
                  whiteSpace: 'nowrap',
                }}>
                  {edge.relation || 'relates_to'}
                </div>
              </Html>
            )}
          </group>
        )
      })}

      {nodeList.map(([id, node]) => {
        const isDimmed = connectedNodeIds && !connectedNodeIds.has(id)
        return (
          <Node3D
            key={id}
            id={id}
            node={node}
            isSelected={selected === id}
            isHovered={hovered === id}
            isDimmed={isDimmed}
            setSelected={setSelected}
            setHovered={setHovered}
            nodeRef={(el) => { nodeRefs.current[id] = el }}
            onContextMenu={onContextMenu}
          />
        )
      })}
    </group>
  )
}

/* ─── Top-Down Minimap Canvas ─── */
function MinimapOverview({ graphData, selected }) {
  const nodes = graphData.nodes || {}
  const nodeList = Object.values(nodes)

  return (
    <div style={{
      position: 'absolute',
      bottom: '24px',
      right: '346px',
      width: '150px',
      height: '120px',
      borderRadius: '12px',
      background: 'rgba(18, 18, 18, 0.85)',
      backdropFilter: 'blur(16px)',
      WebkitBackdropFilter: 'blur(16px)',
      border: '1px solid rgba(255, 255, 255, 0.1)',
      overflow: 'hidden',
      zIndex: 25,
      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.5)',
    }}>
      <div style={{
        position: 'absolute', top: '6px', left: '8px',
        fontSize: '8px', fontFamily: "'JetBrains Mono', monospace",
        color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.12em',
      }}>
        Minimap (Top View)
      </div>
      <Canvas camera={{ position: [0, 80, 0], fov: 45 }}>
        <ambientLight intensity={1.5} />
        {nodeList.map((n, i) => {
          const [x, , z] = n.pos || [0,0,0]
          const isSel = n.id === selected
          return (
            <mesh key={i} position={[x * 0.7, 0, z * 0.7]}>
              <sphereGeometry args={[isSel ? 2.5 : 1.2, 8, 8]} />
              <meshBasicMaterial color={isSel ? '#ffffff' : n.color || '#38bdf8'} />
            </mesh>
          )
        })}
      </Canvas>
    </div>
  )
}

export default function GraphPage({ activeProjectId = null }) {
  const navigate = useNavigate()
  const { session } = useAuth()
  const [selected, setSelected] = useState('core')
  const [hovered, setHovered] = useState(null)
  const [graphData, setGraphData] = useState({ nodes: {}, edges: [] })
  const [isLoading, setIsLoading] = useState(true)
  const [documents, setDocuments] = useState([])
  const [selectedDocId, setSelectedDocId] = useState('')
  const [isBuilding, setIsBuilding] = useState(false)
  const [backendStats, setBackendStats] = useState({ total_nodes: 0, total_edges: 0 })

  // Search & Camera Flying State
  const [nodeSearch, setNodeSearch] = useState('')
  const [showSearchDropdown, setShowSearchDropdown] = useState(false)
  const [flyTargetPos, setFlyTargetPos] = useState(null)

  // Filter & Interaction States
  const [hiddenTypes, setHiddenTypes] = useState(new Set())
  const [hoverEdge, setHoverEdge] = useState(null)
  const [exportDropdownOpen, setExportDropdownOpen] = useState(false)

  // Context Menu State
  const [contextMenu, setContextMenu] = useState(null) // { nodeId, x, y }

  const canvasRef = useRef(null)

  const getHeaders = () => {
    const headers = {}
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`
    }
    return headers
  }

  // Dynamic maximum graph radius
  const maxGraphRadius = useMemo(() => {
    const nodeEntries = Object.values(graphData.nodes || {})
    let maxDist = 15
    nodeEntries.forEach(n => {
      if (n.pos) {
        const [x, y, z] = n.pos
        const dist = Math.sqrt(x * x + y * y + z * z)
        if (dist > maxDist) maxDist = dist
      }
    })
    return maxDist
  }, [graphData])

  // Extract unique entity types present in the current graph
  const activeEntityTypes = useMemo(() => {
    const types = new Set()
    Object.values(graphData.nodes || {}).forEach(n => {
      if (n.type) types.add(n.type)
    })
    return Array.from(types)
  }, [graphData])

  // Search results for Search bar
  const searchResults = useMemo(() => {
    if (!nodeSearch || !nodeSearch.trim()) return []
    const query = nodeSearch.trim().toLowerCase()
    return Object.entries(graphData.nodes || {})
      .filter(([_, n]) => (n.label || '').toLowerCase().includes(query))
      .slice(0, 8)
  }, [nodeSearch, graphData])

  // Fetch list of documents
  const fetchDocumentList = async (projId = activeProjectId) => {
    try {
      const url = projId
        ? apiUrl(`/api/documents?project_id=${projId}`)
        : apiUrl('/api/documents')
      const res = await fetch(url, {
        headers: getHeaders()
      })
      if (res.ok) {
        const docs = await res.json()
        setDocuments(docs || [])
      }
    } catch (e) {
      console.log('Error fetching doc list:', e)
    }
  }


  // Fetch backend topology
  const fetchBackendGraph = async (docIdFilter = selectedDocId, projId = activeProjectId) => {
    setIsBuilding(true)
    try {
      const params = new URLSearchParams()
      if (docIdFilter) params.append('doc_id', docIdFilter)
      if (projId) params.append('project_id', projId)

      const url = params.toString()
        ? apiUrl(`/api/graph/topology?${params.toString()}`)
        : apiUrl('/api/graph/topology')
        
      const res = await fetch(url, {
        headers: getHeaders()
      })
      if (res.ok) {

        const data = await res.json()
        setBackendStats({ total_nodes: data.total_nodes, total_edges: data.total_edges })

        if (data.nodes && data.nodes.length > 0) {
          const newNodes = {}
          const newEdges = []
          newNodes['core'] = {
            pos: [0, 0, 0],
            size: 1.8,
            color: '#ffffff',
            label: 'Athena_Core_Nexus',
            type: 'Concept',
            primary: true,
            cluster: 'core',
          }

          const totalNodes = data.nodes.length
          const dynamicVolumeFactor = 1.0 + Math.sqrt(totalNodes) * 0.35

          data.nodes.forEach((n, idx) => {
            const shellIndex = Math.floor(idx / 8)
            const radius = (10.5 + shellIndex * 3.2) * dynamicVolumeFactor + (idx % 4) * 1.2
            const theta = (idx / totalNodes) * Math.PI * 2 * (1 + shellIndex * 0.5)
            const phi = Math.sin(idx * 1.3) * Math.PI * 0.42

            const x = radius * Math.cos(theta) * Math.cos(phi)
            const y = radius * Math.sin(phi) + (idx % 2 === 0 ? 1.8 : -1.8)
            const z = radius * Math.sin(theta) * Math.cos(phi)

            const color = TYPE_COLORS[n.type] || '#c0c1ff'

            newNodes[n.id] = {
              pos: [x, y, z],
              size: 0.6,
              color: color,
              label: `${n.label} (${n.type || 'Entity'})`,
              type: n.type || 'Concept',
              source_docs: n.source_docs || [],
              cluster: 'document_extraction'
            }

            if (idx % 2 === 0) {
              newEdges.push({ from: 'core', to: n.id, relation: 'connects_to', strength: 0.8 })
            }
          })

          data.edges.forEach((e) => {
            if (newNodes[e.from] && newNodes[e.to]) {
              newEdges.push({ from: e.from, to: e.to, strength: e.strength || 0.75, relation: e.relation || 'relates_to' })
            }
          })

          // Compute degrees and dynamic node sizes
          const degrees = computeDegrees(newNodes, newEdges)
          Object.keys(newNodes).forEach(id => {
            const deg = degrees[id] || 1
            newNodes[id].degree = deg
            newNodes[id].size = id === 'core' ? 1.8 : 0.4 + Math.min(deg * 0.2, 1.2)
          })

          setGraphData({ nodes: newNodes, edges: newEdges })
          if (data.nodes[0]) setSelected(data.nodes[0].id)
        } else {
          setGraphData(EMPTY_GRAPH)
        }
      } else {
        setGraphData(EMPTY_GRAPH)
      }
    } catch (e) {
      console.log('Error fetching graph:', e)
      setGraphData(EMPTY_GRAPH)
    } finally {
      setIsLoading(false)
      setTimeout(() => setIsBuilding(false), 500)
    }
  }

  useEffect(() => {
    fetchDocumentList(activeProjectId)
    fetchBackendGraph(selectedDocId, activeProjectId)
  }, [activeProjectId])

  const handleDocFilterChange = (e) => {
    const docId = e.target.value
    setSelectedDocId(docId)
    fetchBackendGraph(docId)
  }



  const handleFocusNode = (nodeId) => {
    const n = graphData.nodes[nodeId]
    if (n && n.pos) {
      setSelected(nodeId)
      setFlyTargetPos(n.pos)
      setShowSearchDropdown(false)
      setNodeSearch('')
    }
  }

  const toggleEntityTypeFilter = (type) => {
    setHiddenTypes(prev => {
      const next = new Set(prev)
      if (next.has(type)) next.delete(type)
      else next.add(type)
      return next
    })
  }

  const handleAskAthenaAboutEntity = (entityLabel) => {
    const query = `Tell me everything about ${entityLabel || 'this entity'} from the documents`
    try {
      sessionStorage.setItem('athena_graph_query', query)
      navigate('/')
    } catch (e) {
      console.error(e)
    }
  }

  // Export Options
  const handleExportJSON = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(graphData, null, 2))
    const link = document.createElement('a')
    link.href = dataStr
    link.setAttribute('download', 'athena-graph-topology.json')
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setExportDropdownOpen(false)
  }

  const handleExportCSV = () => {
    let csv = "ID,Label,Type,Degree,X,Y,Z\n"
    Object.entries(graphData.nodes || {}).forEach(([id, n]) => {
      const [x,y,z] = n.pos || [0,0,0]
      csv += `"${id}","${n.label}","${n.type || ''}",${n.degree || 0},${x},${y},${z}\n`
    })
    const dataStr = "data:text/csv;charset=utf-8," + encodeURIComponent(csv)
    const link = document.createElement('a')
    link.href = dataStr
    link.setAttribute('download', 'athena-graph-entities.csv')
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setExportDropdownOpen(false)
  }

  const handleContextMenu = (nodeId, x, y) => {
    setContextMenu({ nodeId, x, y })
  }

  const selectedNode = (graphData.nodes && graphData.nodes[selected]) || null

  // Compute inspector relationship breakdown
  const inspectorRelationships = useMemo(() => {
    if (!selected || !graphData.edges) return []
    const relCounts = {}
    graphData.edges.forEach(e => {
      if (e.from === selected || e.to === selected) {
        const r = e.relation || 'relates_to'
        relCounts[r] = (relCounts[r] || 0) + 1
      }
    })
    return Object.entries(relCounts).map(([rel, count]) => `${rel} (${count})`)
  }, [selected, graphData])

  const INSPECTOR_W = 310
  const INSPECTOR_RIGHT = 24

  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: '#121212' }}>
      <div style={{ position: 'absolute', inset: 0, background: '#121212', pointerEvents: 'none' }} />

      {/* ── Minimalist Loading Screen ── */}
      {isLoading && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: '#121212',
          zIndex: 1000,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '16px',
        }}>
          {/* Minimalist Hairline Spinner */}
          <div style={{
            width: '24px',
            height: '24px',
            borderRadius: '50%',
            border: '2px solid #2e2e2e',
            borderTopColor: '#ededed',
            animation: 'spinClockwise 0.8s linear infinite',
          }} />

          {/* Minimalist Telemetry Label */}
          <span style={{
            fontSize: '11px',
            fontFamily: "'JetBrains Mono', monospace",
            color: '#a1a1a1',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
          }}>
            Loading knowledge graph...
          </span>
        </div>
      )}

      {/* ── Empty Graph State Overlay (Monochromatic Flat Theme) ── */}
      {!isLoading && Object.keys(graphData.nodes || {}).length === 0 && (
        <div style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          zIndex: 30,
          textAlign: 'center',
          background: '#171717',
          border: '1px solid #2e2e2e',
          borderRadius: '10px',
          padding: '32px 36px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '16px',
          maxWidth: '420px',
          boxShadow: '0 20px 48px rgba(0, 0, 0, 0.75)',
        }}>
          <div style={{
            width: '44px',
            height: '44px',
            borderRadius: '8px',
            background: '#242424',
            border: '1px solid #3e3e3e',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <span className="material-symbols-outlined" style={{ fontSize: '22px', color: '#ededed' }}>
              account_tree
            </span>
          </div>
          <div>
            <h3 style={{ fontSize: '14px', fontWeight: 600, color: '#ededed', marginBottom: '6px', fontFamily: "'Inter', sans-serif" }}>
              No Knowledge Graph Available
            </h3>
            <p style={{ fontSize: '11px', color: '#a1a1a1', lineHeight: 1.5, fontFamily: "'Inter', sans-serif" }}>
              Upload or ingest documents in the Library to automatically extract entities and view the 3D topology.
            </p>
          </div>
          <button
            onClick={() => navigate('/library')}
            style={{
              background: '#ededed',
              color: '#121212',
              border: 'none',
              borderRadius: '6px',
              padding: '7px 16px',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontFamily: "'Inter', sans-serif",
              transition: 'background 0.15s ease',
            }}
            onMouseEnter={e => e.currentTarget.style.background = '#ffffff'}
            onMouseLeave={e => e.currentTarget.style.background = '#ededed'}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>folder_open</span>
            Go to Library
          </button>
        </div>
      )}

      {/* ── Context Menu Overlay ── */}
      {contextMenu && (
        <>
          <div
            style={{ position: 'fixed', inset: 0, zIndex: 999 }}
            onClick={() => setContextMenu(null)}
            onContextMenu={(e) => { e.preventDefault(); setContextMenu(null) }}
          />
          <div className="graph-context-menu" style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}>
            <button
              className="graph-context-menu-item"
              onClick={() => {
                handleFocusNode(contextMenu.nodeId)
                setContextMenu(null)
              }}
            >
              <span className="material-symbols-outlined">filter_center_focus</span>
              Focus Camera Here
            </button>
            <button
              className="graph-context-menu-item"
              onClick={() => {
                setSelected(contextMenu.nodeId)
                setContextMenu(null)
              }}
            >
              <span className="material-symbols-outlined">center_focus_strong</span>
              Highlight Subgraph
            </button>
            <button
              className="graph-context-menu-item"
              onClick={() => {
                const node = graphData.nodes[contextMenu.nodeId]
                if (node) navigator.clipboard.writeText(node.label || contextMenu.nodeId)
                setContextMenu(null)
              }}
            >
              <span className="material-symbols-outlined">content_copy</span>
              Copy Entity Name
            </button>
            <button
              className="graph-context-menu-item"
              onClick={() => {
                const node = graphData.nodes[contextMenu.nodeId]
                handleAskAthenaAboutEntity(node?.label)
                setContextMenu(null)
              }}
            >
              <span className="material-symbols-outlined">chat</span>
              Ask Λ T H Ξ N Λ
            </button>
          </div>
        </>
      )}

      {/* ── Top Header Control Bar ── */}
      <header style={{
        position: 'absolute',
        top: '20px',
        left: 'var(--sidebar-offset, 308px)',
        right: `${INSPECTOR_W + INSPECTOR_RIGHT + 16}px`,
        zIndex: 30,
        borderRadius: '8px',
        background: '#171717',
        border: '1px solid #2e2e2e',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '8px 16px',
        transition: 'left 0.4s cubic-bezier(0.23, 1, 0.32, 1)',
      }}>
        {/* Document Selector & Entity Search */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#a1a1a1' }}>description</span>
            <select
              value={selectedDocId}
              onChange={handleDocFilterChange}
              style={{
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.15)',
                borderRadius: '8px',
                color: '#fff',
                padding: '5px 10px',
                fontSize: '11px',
                fontFamily: "'JetBrains Mono', monospace",
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              <option value="" style={{ background: '#171717', color: '#ededed' }}>
                All Ingested Documents
              </option>
              {documents.map((doc) => (
                <option key={doc.id} value={doc.id} style={{ background: '#171717', color: '#ededed' }}>
                  {doc.filename}
                </option>
              ))}
            </select>
          </div>

          <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.3)', fontFamily: "'JetBrains Mono', monospace" }}>|</span>

          {/* Node Search Bar */}
          <div style={{ position: 'relative' }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: '8px',
              padding: '4px 10px',
              gap: '6px',
            }}>
              <span className="material-symbols-outlined" style={{ fontSize: '15px', color: '#a1a1a1' }}>search</span>
              <input
                type="text"
                placeholder="Find entity in graph..."
                value={nodeSearch}
                onFocus={() => setShowSearchDropdown(true)}
                onChange={(e) => {
                  setNodeSearch(e.target.value)
                  setShowSearchDropdown(true)
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  outline: 'none',
                  color: '#fff',
                  fontSize: '11px',
                  fontFamily: "'Inter', sans-serif",
                  width: '220px',
                }}
              />
              {nodeSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setNodeSearch('')
                    setShowSearchDropdown(false)
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#666',
                    cursor: 'pointer',
                    padding: 0,
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>close</span>
                </button>
              )}
            </div>

            {/* Search Dropdown */}
            {showSearchDropdown && searchResults.length > 0 && (
              <div style={{
                position: 'absolute',
                top: 'calc(100% + 6px)',
                left: 0,
                width: '280px',
                background: '#1c1c1c',
                border: '1px solid #3e3e3e',
                borderRadius: '8px',
                padding: '4px',
                zIndex: 200,
                boxShadow: '0 8px 24px rgba(0,0,0,0.8)',
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
              }}>
                {searchResults.map(([id, n]) => (
                  <button
                    key={id}
                    onClick={() => handleFocusNode(id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '6px 8px',
                      borderRadius: '4px',
                      background: 'transparent',
                      border: 'none',
                      color: '#ededed',
                      fontSize: '11px',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                    onMouseEnter={e => e.currentTarget.style.background = '#282828'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: n.color || '#fff', flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Layout Modes & Export Options */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>


          {/* Export Menu */}
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => setExportDropdownOpen(!exportDropdownOpen)}
              style={{
                background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)',
                borderRadius: '8px', color: 'rgba(255,255,255,0.85)', padding: '5px 10px',
                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px',
                fontFamily: "'JetBrains Mono', monospace", fontSize: '10px',
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>download</span>
              Export
            </button>

            {exportDropdownOpen && (
              <div style={{
                position: 'absolute', top: 'calc(100% + 6px)', right: 0, width: '130px',
                background: '#1c1c1c', border: '1px solid #3e3e3e', borderRadius: '8px',
                padding: '4px', zIndex: 200, boxShadow: '0 8px 24px rgba(0,0,0,0.8)',
                display: 'flex', flexDirection: 'column', gap: '2px',
              }}>
                <button
                  onClick={handleExportJSON}
                  style={{ background: 'transparent', border: 'none', color: '#ededed', padding: '6px 8px', borderRadius: '4px', fontSize: '11px', textAlign: 'left', cursor: 'pointer' }}
                  onMouseEnter={e => e.currentTarget.style.background = '#282828'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                >
                  Export JSON
                </button>
                <button
                  onClick={handleExportCSV}
                  style={{ background: 'transparent', border: 'none', color: '#ededed', padding: '6px 8px', borderRadius: '4px', fontSize: '11px', textAlign: 'left', cursor: 'pointer' }}
                  onMouseEnter={e => e.currentTarget.style.background = '#282828'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                >
                  Export CSV
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ── Entity Type Legend Panel (Bottom Left) ── */}
      <div style={{
        position: 'absolute',
        bottom: '24px',
        left: 'var(--sidebar-offset, 308px)',
        zIndex: 25,
        background: '#171717',
        border: '1px solid #2e2e2e',
        borderRadius: '8px',
        padding: '8px 12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        maxWidth: '220px',
        transition: 'left 0.4s cubic-bezier(0.23, 1, 0.32, 1)',
      }}>
        <div style={{
          fontSize: '9px', fontFamily: "'JetBrains Mono', monospace",
          color: '#a1a1a1', textTransform: 'uppercase', letterSpacing: '0.14em',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
          <span>Entity Types</span>
          <span style={{ fontSize: '8px', color: '#666' }}>Filter</span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {Object.entries(TYPE_COLORS).map(([type, color]) => {
            const isHidden = hiddenTypes.has(type)
            return (
              <button
                key={type}
                onClick={() => toggleEntityTypeFilter(type)}
                style={{
                  background: isHidden ? 'transparent' : '#1c1c1c',
                  border: isHidden ? '1px dashed #3e3e3e' : '1px solid #2e2e2e',
                  borderRadius: '4px',
                  padding: '3px 7px',
                  display: 'flex', alignItems: 'center', gap: '5px',
                  cursor: 'pointer',
                  opacity: isHidden ? 0.4 : 1,
                  transition: 'all 0.15s ease',
                }}
              >
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: color }} />
                <span style={{
                  fontSize: '10px', color: isHidden ? '#666' : '#ededed',
                  fontFamily: "'Inter', sans-serif", textDecoration: isHidden ? 'line-through' : 'none',
                }}>
                  {type}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* ── Top-Down Minimap Overview (Bottom Right) ── */}
      <MinimapOverview graphData={graphData} selected={selected} />

      {/* ── 3D Cosmos Graph Viewport ── */}
      <main style={{ position: 'absolute', inset: 0, zIndex: 1 }}>
        <Canvas
          ref={canvasRef}
          gl={{ preserveDrawingBuffer: true }}
          camera={{ position: [0, 0, Math.max(35, maxGraphRadius * 2.2)], fov: 50, near: 0.1, far: 20000 }}
        >
          <fog attach="fog" args={['#121212', 3000, 20000]} />
          <ambientLight intensity={0.85} />
          <directionalLight position={[20, 25, 15]} intensity={2.4} color="#ffffff" />
          <pointLight position={[-20, -15, 10]} intensity={1.5} color="#ededed" />
          <pointLight position={[15, -20, -10]} intensity={1.2} color="#ffffff" />

          <CameraController targetPosition={flyTargetPos} maxGraphRadius={maxGraphRadius} />

          <InteractiveGraph3D
            graphData={graphData}
            selected={selected}
            setSelected={setSelected}
            hovered={hovered}
            setHovered={setHovered}
            hiddenTypes={hiddenTypes}
            onContextMenu={handleContextMenu}
            hoverEdge={hoverEdge}
            setHoverEdge={setHoverEdge}
          />
          <OrbitControls
            enableDamping
            dampingFactor={0.06}
            minDistance={1.5}
            maxDistance={Math.max(150, maxGraphRadius * 8.0)}
            maxPolarAngle={Math.PI}
            minPolarAngle={0}
          />
        </Canvas>
      </main>

      {/* ── Node Inspector Panel ── */}
      <aside style={{
        position: 'absolute', right: `${INSPECTOR_RIGHT}px`, top: '86px', bottom: '24px',
        width: `${INSPECTOR_W}px`, zIndex: 20, borderRadius: '8px', background: '#171717',
        border: '1px solid #2e2e2e', display: 'flex', flexDirection: 'column', overflow: 'hidden',
      }}>
        <div style={{ padding: '14px 16px', borderBottom: '1px solid #242424' }}>
          <h3 style={{ color: '#ededed', fontSize: '13px', fontWeight: 600, marginBottom: '2px' }}>
            Entity Inspector
          </h3>
          <p style={{ fontSize: '10px', color: '#666666', fontFamily: "'JetBrains Mono', monospace" }}>
            {selectedDocId ? 'Single Document Filter' : 'Merged Multi-Doc Graph'}
          </p>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Selected entity card */}
          <section>
            <p style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '9px', color: '#666666', textTransform: 'uppercase', letterSpacing: '0.14em', marginBottom: '8px' }}>
              Selected Entity
            </p>
            {selectedNode && (
              <div style={{
                padding: '12px', borderRadius: '8px', background: '#1c1c1c',
                border: '1px solid #2e2e2e',
                display: 'flex', flexDirection: 'column', gap: '10px',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: selectedNode.color || '#ededed' }} />
                    <h4 style={{ color: '#ededed', fontSize: '12px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '140px' }}>
                      {selectedNode.label}
                    </h4>
                  </div>
                  {/* Entity Type Pill */}
                  <span style={{
                    fontSize: '9px', fontFamily: "'JetBrains Mono', monospace",
                    padding: '2px 6px', borderRadius: '4px',
                    background: '#242424',
                    color: '#a1a1a1',
                    border: '1px solid #2e2e2e',
                  }}>
                    {selectedNode.type || 'Concept'}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '11px', color: '#a1a1a1' }}>
                  <span>Degree: <strong style={{ color: '#ededed' }}>{selectedNode.degree || 1} connections</strong></span>
                </div>

                {/* Source Documents List Badges */}
                {selectedNode.source_docs && selectedNode.source_docs.length > 0 && (
                  <div style={{ paddingTop: '8px', borderTop: '1px solid #242424' }}>
                    <p style={{ fontSize: '9px', color: '#666666', fontFamily: "'JetBrains Mono', monospace", marginBottom: '4px' }}>
                      Source Documents:
                    </p>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      {selectedNode.source_docs.map((doc, idx) => (
                        <span key={idx} style={{
                          fontSize: '9px', color: '#a1a1a1', background: '#242424',
                          border: '1px solid #2e2e2e', padding: '2px 6px', borderRadius: '4px',
                          fontFamily: "'JetBrains Mono', monospace",
                        }}>
                          {doc}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Ask Athena Button */}
                <button
                  onClick={() => handleAskAthenaAboutEntity(selectedNode.label)}
                  style={{
                    width: '100%', padding: '7px 10px', borderRadius: '6px',
                    background: '#242424', border: '1px solid #2e2e2e',
                    color: '#ededed', fontSize: '11px', fontFamily: "'Inter', sans-serif", fontWeight: 500,
                    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                    transition: 'all 0.15s ease', marginTop: '4px',
                  }}
                  onMouseEnter={e => { e.currentTarget.style.background = '#2e2e2e'; e.currentTarget.style.borderColor = '#3e3e3e' }}
                  onMouseLeave={e => { e.currentTarget.style.background = '#242424'; e.currentTarget.style.borderColor = '#2e2e2e' }}
                >
                  <AthenaLogo size={14} />
                  Ask Athena
                </button>
              </div>
            )}
          </section>

          {/* Connected Relationships Breakdown */}
          <section>
            <p style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '9px', color: '#666666', textTransform: 'uppercase', letterSpacing: '0.14em', marginBottom: '8px' }}>
              Connected Relationships ({inspectorRelationships.length})
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {(graphData.edges || [])
                .filter(e => e.from === selected || e.to === selected)
                .slice(0, 10)
                .map((edge, i) => {
                  const otherId = edge.from === selected ? edge.to : edge.from
                  const other = graphData.nodes[otherId]
                  return (
                    <button key={i}
                      onClick={() => setSelected(otherId)}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        padding: '6px 8px', borderRadius: '6px',
                        background: '#1c1c1c',
                        border: '1px solid #242424',
                        cursor: 'pointer', textAlign: 'left',
                        transition: 'all 0.15s ease', width: '100%',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = '#242424'; e.currentTarget.style.borderColor = '#2e2e2e' }}
                      onMouseLeave={e => { e.currentTarget.style.background = '#1c1c1c'; e.currentTarget.style.borderColor = '#242424' }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1, minWidth: 0 }}>
                        <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: other?.color || '#a1a1a1', flexShrink: 0 }} />
                        <span style={{ fontSize: '11px', color: '#ededed', fontFamily: "'Inter', sans-serif", overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {other?.label || otherId}
                        </span>
                      </div>
                      <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '9px', color: '#a1a1a1', flexShrink: 0, marginLeft: '6px' }}>
                        {edge.relation || 'relates_to'}
                      </span>
                    </button>
                  )
                })}
            </div>
          </section>
        </div>
      </aside>
    </div>
  )
}
