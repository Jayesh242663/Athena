import { useState, useRef, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import AthenaLogo from '../components/AthenaLogo'
import { apiUrl } from '../utils/apiClient'

/* ─── Table Columns ─── */
const COLS = [
  { key: 'name',     label: 'Asset Name',        width: '30%'  },
  { key: 'protocol', label: 'Protocol',           width: '110px'},
  { key: 'status',   label: 'Status',             width: '64px', center: true },
  { key: 'output',   label: 'Analytical Output',  width: 'auto' },
  { key: 'date',     label: 'Timestamp',          width: '90px', right: true },
  { key: 'actions',  label: 'Actions',            width: '130px', center: true },
]

function colStyle(col, extra = {}) {
  return {
    flexShrink:   col.width === 'auto' ? 1  : 0,
    flexGrow:     col.width === 'auto' ? 1  : 0,
    flexBasis:    col.width === 'auto' ? 0  : col.width,
    minWidth:     col.width === 'auto' ? 0  : undefined,
    textAlign:    col.center ? 'center' : col.right ? 'right' : 'left',
    ...extra,
  }
}

export default function LibraryPage({ activeProjectId = null, projects = [] }) {
  const navigate = useNavigate()
  const { session } = useAuth()
  const fileInputRef = useRef(null)

  // State
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgressMsg, setUploadProgressMsg] = useState('')
  const [documents, setDocuments] = useState([])
  const [projectFilter, setProjectFilter] = useState(activeProjectId)
  
  // New State Features
  const [searchQuery, setSearchQuery] = useState('')
  const [formatFilter, setFormatFilter] = useState('all') // 'all' | 'pdf' | 'csv' | 'docx' | 'txt' | 'json'
  const [sortBy, setSortBy] = useState('date') // 'date' | 'name' | 'size'
  const [viewMode, setViewMode] = useState('table') // 'table' | 'grid'
  const [telemetry, setTelemetry] = useState(null)
  
  // Storage Metrics
  const [storageMetrics, setStorageMetrics] = useState(null)

  const getHeaders = () => {
    const headers = {}
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`
    }
    return headers
  }

  useEffect(() => {
    setProjectFilter(activeProjectId)
  }, [activeProjectId])

  // Fetch storage metrics from FastAPI backend
  const fetchStorageMetrics = async () => {
    try {
      const res = await fetch(apiUrl('/api/documents/storage-metrics'), {
        headers: getHeaders()
      })
      if (res.ok) {
        const data = await res.json()
        setStorageMetrics(data)
      }
    } catch (e) {
      console.error('Error fetching storage metrics:', e)
    }
  }

  // Fetch telemetry stats from FastAPI system status endpoint
  const fetchTelemetry = async () => {
    try {
      const res = await fetch(apiUrl('/api/system/status'), {
        headers: getHeaders()
      })
      if (res.ok) {
        const data = await res.json()
        setTelemetry(data.storage)
      }
    } catch (e) {
      console.error('Error fetching telemetry:', e)
    }
  }

  // Fetch ingested documents from local FastAPI backend
  const fetchDocuments = async (projId = projectFilter) => {
    try {
      const url = projId
        ? apiUrl(`/api/documents?project_id=${projId}`)
        : apiUrl('/api/documents')
      const res = await fetch(url, {
        headers: getHeaders()
      })
      if (res.ok) {
        const data = await res.json()
        setDocuments(data || [])
      }
    } catch (e) {
      console.log('Backend server offline or starting up:', e)
    }
  }

  useEffect(() => {
    fetchDocuments(projectFilter)
    fetchTelemetry()
    fetchStorageMetrics()
  }, [projectFilter, session?.access_token])

  // Multi-File Upload Handler
  const handleFileUploads = async (filesList) => {
    if (!filesList || filesList.length === 0) return
    const files = Array.from(filesList)
    setUploading(true)

    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      setUploadProgressMsg(`Ingesting [${i + 1}/${files.length}] "${file.name}" — Extracting Knowledge...`)
      
      const tempId = 'temp-' + Date.now() + '-' + i
      const fileExt = file.name.split('.').pop().toLowerCase()
      
      const pendingRow = {
        id: tempId,
        filename: file.name,
        file_type: fileExt,
        file_size: file.size,
        project_id: projectFilter,
        status: 'processing',
        protocol: 'LOCAL_INGEST',
        output: 'ANALYZING, CHUNKING & EXTRACTING KNOWLEDGE...',
        created_at: new Date().toISOString()
      }
      setDocuments(prev => [pendingRow, ...prev])

      try {
        const formData = new FormData()
        formData.append('file', file)
        if (projectFilter) {
          formData.append('project_id', projectFilter)
        }

        const response = await fetch(apiUrl('/api/documents/upload'), {
          method: 'POST',
          headers: getHeaders(),
          body: formData,
        })

        if (response.ok) {
          await fetchDocuments(projectFilter)
          await fetchTelemetry()
        } else {
          const errText = await response.text().catch(() => response.statusText)
          setDocuments(prev => prev.map(d => d.id === tempId ? { ...d, status: 'error', output: `ERROR: ${errText || 'Upload failed'}` } : d))
        }
      } catch (err) {
        setDocuments(prev => prev.map(d => d.id === tempId ? { ...d, status: 'error', output: 'ERROR: Could not reach backend' } : d))
        console.error(err)
      }
    }
    setUploading(false)
    setUploadProgressMsg('')
  }

  // Delete Document Handler
  const handleDeleteDocument = async (docId, filename, e) => {
    if (e) e.stopPropagation()
    const confirmDelete = window.confirm(`Are you sure you want to delete "${filename}"? This will remove its raw file, vector embeddings, and graph entities.`)
    if (!confirmDelete) return

    try {
      const res = await fetch(apiUrl(`/api/documents/${docId}`), {
        method: 'DELETE',
        headers: getHeaders(),
      })
      if (res.ok) {
        setDocuments(prev => prev.filter(d => d.id !== docId))
        await fetchTelemetry()
        await fetchStorageMetrics()
      } else {
        alert('Failed to delete document.')
      }
    } catch (e) {
      console.error('Error deleting document:', e)
      alert('Error reaching backend.')
    }
  }

  // Quick Action: Ask ATHENA About Document
  const handleAskAthena = (filename, e) => {
    if (e) e.stopPropagation()
    const query = `Provide a comprehensive executive summary of the document titled "${filename}", highlighting key topics, data metrics, and core conclusions.`
    try {
      sessionStorage.setItem('athena_graph_query', query)
      navigate('/')
    } catch (err) {
      console.error(err)
    }
  }

  // Quick Action: Analyze Data Charts
  const handleAnalyzeCharts = (doc, e) => {
    if (e) e.stopPropagation()
    if (doc) {
      sessionStorage.setItem('athena_visualizer_doc', JSON.stringify({
        id: doc.id,
        filename: doc.filename || doc.name,
        file_type: doc.file_type,
        file_size: doc.file_size
      }))
    }
    navigate('/charts')
  }

  // Quick Action: Download Document (Supabase Storage Signed URL or Authenticated Blob Stream)
  const handleDownload = async (docId, e) => {
    if (e) e.stopPropagation()
    try {
      const res = await fetch(apiUrl(`/api/documents/${docId}/download`), {
        headers: getHeaders()
      })
      if (res.ok) {
        const contentType = res.headers.get('content-type') || ''
        if (contentType.includes('application/json')) {
          const data = await res.json()
          if (data.download_url && /^https?:\/\//i.test(data.download_url)) {
            window.open(data.download_url, '_blank', 'noopener,noreferrer')
            return
          }
        } else {
          const blob = await res.blob()
          const objectUrl = URL.createObjectURL(blob)
          const link = document.createElement('a')
          link.href = objectUrl
          link.download = documents.find(d => d.id === docId)?.filename || 'document'
          document.body.appendChild(link)
          link.click()
          document.body.removeChild(link)
          URL.revokeObjectURL(objectUrl)
          return
        }
      }
      alert('Failed to download document.')
    } catch (err) {
      console.error('Download error:', err)
      alert('Error reaching backend for download.')
    }
  }


  const handleDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileUploads(e.dataTransfer.files)
    }
  }

  // Filtered & Sorted Documents
  const processedDocuments = useMemo(() => {
    let result = [...documents]

    // Search filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim()
      result = result.filter(d => (d.filename || '').toLowerCase().includes(q))
    }

    // Format filter
    if (formatFilter !== 'all') {
      if (formatFilter === 'images') {
        const imgExts = ['png', 'jpg', 'jpeg', 'webp', 'tiff', 'tif', 'bmp']
        result = result.filter(d => imgExts.includes((d.file_type || '').toLowerCase()))
      } else {
        result = result.filter(d => (d.file_type || '').toLowerCase() === formatFilter)
      }
    }

    // Sorting
    result.sort((a, b) => {
      if (sortBy === 'name') {
        return (a.filename || '').localeCompare(b.filename || '')
      }
      if (sortBy === 'size') {
        return (b.file_size || 0) - (a.file_size || 0)
      }
      // date (default)
      return new Date(b.created_at || 0) - new Date(a.created_at || 0)
    })

    return result
  }, [documents, searchQuery, formatFilter, sortBy])

  // Compute storage statistics
  const totalStorageBytes = useMemo(() => {
    return documents.reduce((acc, d) => acc + (d.file_size || 0), 0)
  }, [documents])

  const formatBytes = (bytes) => {
    if (!bytes || typeof bytes !== 'number') return '0 B'
    if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${bytes} B`
  }

  const getFileIcon = (ext) => {
    const clean = (ext || '').toLowerCase()
    if (clean === 'pdf') return 'description'
    if (clean === 'csv') return 'table_chart'
    if (clean === 'json' || clean === 'md') return 'code'
    if (clean === 'docx' || clean === 'doc') return 'article'
    if (['png', 'jpg', 'jpeg', 'webp', 'tiff', 'tif', 'bmp'].includes(clean)) return 'image'
    return 'draft'
  }

  return (
    <div style={{ position: 'relative', flex: 1, minHeight: '100vh', display: 'flex', flexDirection: 'column', background: '#171717' }}>

      {/* Hidden File Input */}
      <input
        type="file"
        ref={fileInputRef}
        multiple
        style={{ display: 'none' }}
        accept=".pdf,.docx,.txt,.md,.csv,.json,.png,.jpg,.jpeg,.webp,.tiff,.bmp"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleFileUploads(e.target.files)
          }
        }}
      />

      {/* Page Body */}
      <div style={{
        position: 'relative', zIndex: 1,
        flex: 1, display: 'flex', flexDirection: 'column',
        padding: '32px 32px 100px',
        maxWidth: '1280px',
        width: '100%',
        margin: '0 auto',
      }}>

        {/* ── Header ── */}
        <header style={{ marginBottom: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: '16px', flexWrap: 'wrap', gap: '16px' }}>

            {/* Title block & Project Filters */}
            <div>
              <h2 style={{ fontSize: '24px', fontWeight: 600, color: '#ededed', letterSpacing: '-0.02em', lineHeight: 1.15 }}>
                Document Repository
              </h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setProjectFilter(null)}
                  className="pill-badge"
                  style={{
                    cursor: 'pointer',
                    background: !projectFilter ? '#242424' : '#121212',
                    borderColor: !projectFilter ? '#3e3e3e' : '#242424',
                    color: !projectFilter ? '#ededed' : '#a1a1a1',
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>folder_open</span>
                  <span>All Workspace Files</span>
                </button>
                {projects.map(p => {
                  const isActive = projectFilter === p.id
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setProjectFilter(p.id)}
                      className="pill-badge"
                      style={{
                        cursor: 'pointer',
                        background: isActive ? '#242424' : '#121212',
                        borderColor: isActive ? '#3e3e3e' : '#242424',
                        color: isActive ? '#ededed' : '#a1a1a1',
                      }}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>folder</span>
                      <span>{p.name}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Quick Upload Trigger */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-flat btn-primary"
              style={{ fontSize: '12px', padding: '8px 16px' }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>upload_file</span>
              <span>Upload Documents</span>
            </button>
          </div>



          {/* Upload Progress Notification */}
          {uploading && (
            <div
              className="card"
              style={{
                borderRadius: '8px',
                padding: '12px 16px',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-mid)',
                marginTop: '12px',
              }}
            >
              <span className="material-symbols-outlined animate-spin" style={{ fontSize: '18px', color: '#ededed' }}>
                autorenew
              </span>
              <span style={{ fontSize: '12.5px', color: 'var(--color-primary)', fontFamily: "'JetBrains Mono', monospace" }}>
                {uploadProgressMsg || 'Ingesting documents & computing vector embeddings...'}
              </span>
            </div>
          )}

          {/* ── MINIMALIST STORAGE QUOTA TELEMETRY ── */}
          {storageMetrics && (
            <div style={{
              background: '#171717',
              border: '1px solid #242424',
              borderRadius: '6px',
              padding: '10px 14px',
              marginTop: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}>
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '11px',
                fontFamily: "'JetBrains Mono', monospace",
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="material-symbols-outlined" style={{ fontSize: '15px', color: '#a1a1a1' }}>
                    hard_drive
                  </span>
                  <span style={{ color: '#a1a1a1' }}>
                    Storage Quota: <strong style={{ color: '#ededed', fontWeight: 600 }}>{storageMetrics.total_mb_used} MB</strong> of {storageMetrics.max_quota_mb} MB ({storageMetrics.usage_percentage}%)
                  </span>
                </div>
                <span style={{ color: '#666', fontSize: '10px' }}>
                  Max {storageMetrics.max_file_size_mb} MB / file
                </span>
              </div>
              
              {/* Minimalist Hairline Progress Bar */}
              <div style={{
                height: '2px',
                width: '100%',
                background: '#242424',
                borderRadius: '1px',
                overflow: 'hidden',
              }}>
                <div style={{
                  height: '100%',
                  width: `${Math.min(100, storageMetrics.usage_percentage || 0)}%`,
                  background: storageMetrics.usage_percentage > 90 ? '#ef4444' : '#ededed',
                  borderRadius: '1px',
                  transition: 'width 0.3s ease',
                }} />
              </div>
            </div>
          )}
        </header>

        {/* ── SEARCH & FILTER TOOLBAR ── */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          flexWrap: 'wrap', gap: '12px', marginBottom: '16px',
        }}>
          {/* Search bar */}
          <div style={{ position: 'relative', flex: 1, minWidth: '240px', maxWidth: '420px' }}>
            <span className="material-symbols-outlined" style={{
              position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)',
              fontSize: '16px', color: '#666',
            }}>search</span>
            <input
              type="text"
              className="input-flat"
              placeholder="Search assets by filename..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ paddingLeft: '32px', fontSize: '12px' }}
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                style={{
                  position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)',
                  background: 'none', border: 'none', color: '#666', cursor: 'pointer', fontSize: '14px',
                }}
              >
                ×
              </button>
            )}
          </div>

          {/* Format Filter Pills & Sort Select & View Mode Switcher */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{
              display: 'flex', alignItems: 'center', gap: '3px',
              background: '#121212', padding: '3px', borderRadius: '6px', border: '1px solid #242424',
            }}>
              {['all', 'pdf', 'images', 'csv', 'docx', 'txt', 'json'].map(fmt => (
                <button
                  key={fmt}
                  onClick={() => setFormatFilter(fmt)}
                  style={{
                    padding: '3px 8px', borderRadius: '4px', border: 'none', cursor: 'pointer',
                    background: formatFilter === fmt ? '#242424' : 'transparent',
                    color: formatFilter === fmt ? '#ffffff' : '#666',
                    fontSize: '10px', fontFamily: 'JetBrains Mono', textTransform: 'uppercase',
                    fontWeight: formatFilter === fmt ? 600 : 400,
                  }}
                >
                  {fmt}
                </button>
              ))}
            </div>

            {/* Sort Select */}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="input-flat"
              style={{ padding: '4px 8px', fontSize: '11px', width: 'auto', fontFamily: 'JetBrains Mono' }}
            >
              <option value="date" style={{ background: '#171717' }}>Sort: Date (Newest)</option>
              <option value="name" style={{ background: '#171717' }}>Sort: Name (A-Z)</option>
              <option value="size" style={{ background: '#171717' }}>Sort: Size (Largest)</option>
            </select>

            {/* View Mode Switcher (Table vs Grid) */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: '2px',
              background: '#121212', padding: '3px', borderRadius: '6px', border: '1px solid #242424',
            }}>
              <button
                onClick={() => setViewMode('table')}
                title="Table View"
                style={{
                  padding: '4px', borderRadius: '4px', border: 'none', cursor: 'pointer',
                  background: viewMode === 'table' ? '#242424' : 'transparent',
                  color: viewMode === 'table' ? '#ffffff' : '#666', display: 'flex',
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>view_list</span>
              </button>
              <button
                onClick={() => setViewMode('grid')}
                title="Grid View"
                style={{
                  padding: '4px', borderRadius: '4px', border: 'none', cursor: 'pointer',
                  background: viewMode === 'grid' ? '#242424' : 'transparent',
                  color: viewMode === 'grid' ? '#ffffff' : '#666', display: 'flex',
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>grid_view</span>
              </button>
            </div>
          </div>
        </div>

        {/* ── MAIN ASSET DISPLAY (TABLE OR GRID) ── */}
        <div className="card" style={{
          borderRadius: '10px',
          display: 'flex', flexDirection: 'column',
          overflow: 'hidden',
          flex: 1,
        }}>
          
          {viewMode === 'table' ? (
            /* ══ TABLE VIEW MODE ══ */
            <>
              <div style={{
                display: 'flex', alignItems: 'center',
                padding: '10px 20px',
                borderBottom: '1px solid #242424',
                background: '#121212',
                gap: '12px',
              }}>
                {COLS.map(col => (
                  <div key={col.key} style={{
                    ...colStyle(col),
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: '9px', textTransform: 'uppercase',
                    letterSpacing: '0.12em', color: '#666',
                    paddingLeft: col.key === 'output' ? '16px' : 0,
                  }}>
                    {col.label}
                  </div>
                ))}
              </div>

              <div style={{ flex: 1, overflowY: 'auto' }}>
                {processedDocuments.length > 0 ? (
                  processedDocuments.map(doc => {
                    const rawName = doc.filename || doc.name || doc.id || 'Untitled'
                    const displayName = rawName.replace(/^[a-f0-9-]{36}_/, '')
                    const fileExt = (doc.file_type || displayName.split('.').pop() || 'txt').toLowerCase()

                    return (
                      <div
                        key={doc.id}
                        style={{
                          display: 'flex', alignItems: 'center',
                          padding: '12px 20px',
                          borderBottom: '1px solid #242424',
                          background: 'transparent',
                          transition: 'background 0.15s ease',
                          gap: '12px',
                        }}
                        className="table-row-hover"
                      >
                        {/* Asset Name */}
                        <div style={{ ...colStyle(COLS[0]), display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                          <div style={{
                            width: '30px', height: '30px', borderRadius: '6px',
                            background: '#242424', border: '1px solid #3e3e3e',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                          }}>
                            <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#a1a1a1' }}>
                              {getFileIcon(fileExt)}
                            </span>
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1, overflow: 'hidden' }}>
                            <span
                              title={displayName}
                              style={{
                                fontSize: '13px', fontWeight: 600, color: '#ededed',
                                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                display: 'block', maxWidth: '100%',
                              }}
                            >
                              {displayName}
                            </span>
                            <span style={{ fontSize: '10px', color: '#666', fontFamily: "'JetBrains Mono', monospace" }}>
                              {formatBytes(doc.file_size)}
                            </span>
                          </div>
                        </div>

                        {/* Protocol & OCR Badge */}
                        <div style={{ ...colStyle(COLS[1]), display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                          <span className="pill-badge" style={{ fontSize: '9px', textTransform: 'uppercase' }}>
                            {doc.protocol || 'LOCAL_INGEST'}
                          </span>
                          {doc.metadata?.ocr_applied && (
                            <span
                              className="pill-badge"
                              title={`Extracted via OCR (${doc.metadata?.ocr_engine || 'Auto'} • ${Math.round((doc.metadata?.ocr_confidence || 0.9) * 100)}% Confidence)`}
                              style={{
                                fontSize: '9px',
                                color: '#ededed',
                                borderColor: '#3e3e3e',
                                background: '#242424',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '2px',
                                padding: '2px 5px',
                              }}
                            >
                              <span className="material-symbols-outlined" style={{ fontSize: '10px' }}>document_scanner</span>
                              OCR
                            </span>
                          )}
                        </div>

                        {/* Status */}
                        <div style={{ ...colStyle(COLS[2]), display: 'flex', justifyContent: 'center' }}>
                          <span className={`status-dot ${doc.status === 'error' ? 'status-warning' : 'status-success'}`} />
                        </div>

                        {/* Output */}
                        <div style={{ ...colStyle(COLS[3]), display: 'flex', alignItems: 'center', paddingLeft: '16px', overflow: 'hidden' }}>
                          {doc.status === 'processing' ? (
                            <span style={{ fontFamily: 'JetBrains Mono', fontSize: '10px', color: '#a1a1a1' }}>
                              PROCESSING & VECTOR INDEXING...
                            </span>
                          ) : (
                            <span style={{ fontFamily: 'JetBrains Mono', fontSize: '10px', color: '#666666' }}>
                              INDEXED IN VECTOR STORE & GRAPH
                            </span>
                          )}
                        </div>

                        {/* Timestamp */}
                        <div style={colStyle(COLS[4])}>
                          <span style={{ fontFamily: 'JetBrains Mono', fontSize: '10px', color: '#666' }}>
                            {doc.created_at ? new Date(doc.created_at).toLocaleDateString('en-GB') : 'RECENT'}
                          </span>
                        </div>

                        {/* Quick Action Buttons */}
                        <div style={{ ...colStyle(COLS[5]), display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                          <button
                            type="button"
                            onClick={(e) => handleAskAthena(displayName, e)}
                            title="Ask Athena about this document"
                            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px', display: 'flex', alignItems: 'center', opacity: 0.8, transition: 'opacity 0.15s ease' }}
                            onMouseEnter={e => e.currentTarget.style.opacity = '1'}
                            onMouseLeave={e => e.currentTarget.style.opacity = '0.8'}
                          >
                            <AthenaLogo size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleAnalyzeCharts(doc, e)}
                            title="Generate Data Charts"
                            style={{ background: 'none', border: 'none', color: '#a1a1a1', cursor: 'pointer', padding: '4px', display: 'flex', transition: 'color 0.15s ease' }}
                            onMouseEnter={e => e.currentTarget.style.color = '#ededed'}
                            onMouseLeave={e => e.currentTarget.style.color = '#a1a1a1'}
                          >
                            <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>bar_chart</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDownload(doc.id, e)}
                            title="Download Raw Document"
                            style={{ background: 'none', border: 'none', color: '#a1a1a1', cursor: 'pointer', padding: '4px', display: 'flex', transition: 'color 0.15s ease' }}
                            onMouseEnter={e => e.currentTarget.style.color = '#ededed'}
                            onMouseLeave={e => e.currentTarget.style.color = '#a1a1a1'}
                          >
                            <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>download</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteDocument(doc.id, displayName, e)}
                            title="Delete Asset"
                            style={{ background: 'none', border: 'none', color: '#a1a1a1', cursor: 'pointer', padding: '4px', display: 'flex', transition: 'color 0.15s ease' }}
                            onMouseEnter={e => e.currentTarget.style.color = '#f87171'}
                            onMouseLeave={e => e.currentTarget.style.color = '#a1a1a1'}
                          >
                            <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>delete</span>
                          </button>
                        </div>
                      </div>
                    )
                  })
                ) : (
                  <div style={{ padding: '60px', textAlign: 'center', color: '#666', fontFamily: 'JetBrains Mono', fontSize: '12px' }}>
                    No matching ingested documents found. Upload files above to get started.
                  </div>
                )}
              </div>
            </>
          ) : (
            /* ══ GRID VIEW MODE ══ */
            <div className="library-grid">
              {processedDocuments.length > 0 ? (
                processedDocuments.map(doc => {
                  const rawName = doc.filename || doc.name || doc.id || 'Untitled'
                  const displayName = rawName.replace(/^[a-f0-9-]{36}_/, '')
                  const fileExt = (doc.file_type || displayName.split('.').pop() || 'txt').toLowerCase()

                  return (
                    <div
                      key={doc.id}
                      className="library-grid-card"
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                          <div style={{
                            width: '36px', height: '36px', borderRadius: '8px',
                            background: '#242424', border: '1px solid #3e3e3e',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                          }}>
                            <span className="material-symbols-outlined" style={{ fontSize: '20px', color: '#ededed' }}>
                              {getFileIcon(fileExt)}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            {doc.metadata?.ocr_applied && (
                              <span
                                className="pill-badge"
                                title={`Extracted via OCR (${doc.metadata?.ocr_engine || 'Auto'} • ${Math.round((doc.metadata?.ocr_confidence || 0.9) * 100)}% Confidence)`}
                                style={{
                                  fontSize: '9px',
                                  color: '#ededed',
                                  borderColor: '#3e3e3e',
                                  background: '#242424',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '2px',
                                  padding: '2px 5px',
                                }}
                              >
                                <span className="material-symbols-outlined" style={{ fontSize: '10px' }}>document_scanner</span>
                                OCR
                              </span>
                            )}
                            <span className="pill-badge" style={{ fontSize: '9px', textTransform: 'uppercase' }}>
                              {fileExt}
                            </span>
                          </div>
                        </div>

                        <h4 style={{
                          color: '#ededed', fontSize: '13px', fontWeight: 600,
                          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                          marginBottom: '4px',
                        }} title={displayName}>
                          {displayName}
                        </h4>
                        <p style={{ fontSize: '11px', color: '#666', fontFamily: 'JetBrains Mono' }}>
                          Size: {formatBytes(doc.file_size)}
                        </p>
                      </div>

                      <div style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'flex-end',
                        marginTop: '16px', paddingTop: '12px', borderTop: '1px solid #242424',
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <button
                            type="button"
                            onClick={(e) => handleAskAthena(displayName, e)}
                            title="Ask Athena"
                            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '2px', display: 'flex', alignItems: 'center', opacity: 0.8, transition: 'opacity 0.15s ease' }}
                            onMouseEnter={e => e.currentTarget.style.opacity = '1'}
                            onMouseLeave={e => e.currentTarget.style.opacity = '0.8'}
                          >
                            <AthenaLogo size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleAnalyzeCharts(doc, e)}
                            title="Generate Data Charts"
                            style={{ background: 'none', border: 'none', color: '#a1a1a1', cursor: 'pointer', padding: '2px', display: 'flex', transition: 'color 0.15s ease' }}
                            onMouseEnter={e => e.currentTarget.style.color = '#ededed'}
                            onMouseLeave={e => e.currentTarget.style.color = '#a1a1a1'}
                          >
                            <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>bar_chart</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDownload(doc.id, e)}
                            title="Download Raw Document"
                            style={{ background: 'none', border: 'none', color: '#a1a1a1', cursor: 'pointer', padding: '2px', display: 'flex', transition: 'color 0.15s ease' }}
                            onMouseEnter={e => e.currentTarget.style.color = '#ededed'}
                            onMouseLeave={e => e.currentTarget.style.color = '#a1a1a1'}
                          >
                            <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>download</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteDocument(doc.id, displayName, e)}
                            title="Delete Asset"
                            style={{ background: 'none', border: 'none', color: '#a1a1a1', cursor: 'pointer', padding: '2px', display: 'flex', transition: 'color 0.15s ease' }}
                            onMouseEnter={e => e.currentTarget.style.color = '#f87171'}
                            onMouseLeave={e => e.currentTarget.style.color = '#a1a1a1'}
                          >
                            <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>delete</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })
              ) : (
                <div style={{ padding: '60px', textAlign: 'center', color: '#666', fontFamily: 'JetBrains Mono', fontSize: '12px', gridColumn: '1 / -1' }}>
                  No matching ingested documents found.
                </div>
              )}
            </div>
          )}

          {/* Table Footer */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '10px 20px',
            borderTop: '1px solid #242424',
            background: '#121212',
          }}>
            <span style={{
              fontFamily: "'JetBrains Mono', monospace", fontSize: '9px',
              color: '#666', textTransform: 'uppercase', letterSpacing: '0.1em',
            }}>
              Showing {processedDocuments.length} of {documents.length} Ingested Assets
            </span>
          </div>

        </div>

      </div>

    </div>
  )
}
