import { useState, useEffect, useRef } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import ChartEngine from '../components/ChartEngine'
import { useAuth } from '../context/AuthContext'
import AthenaLogo from '../components/AthenaLogo'
import { apiUrl } from '../utils/apiClient'


const CHART_TYPES = [
  { id: 'bar',            name: 'Bar Chart',        icon: 'bar_chart' },
  { id: 'horizontal_bar', name: 'Horizontal Bar',  icon: 'align_horizontal_left' },
  { id: 'stacked_bar',    name: 'Stacked Bar',     icon: 'stacked_bar_chart' },
  { id: 'line',           name: 'Line Chart',       icon: 'show_chart' },
  { id: 'area',           name: 'Area Chart',       icon: 'area_chart' },
  { id: 'pie',            name: 'Pie Chart',        icon: 'pie_chart' },
  { id: 'doughnut',       name: 'Doughnut Chart',   icon: 'donut_large' },
  { id: 'radar',          name: 'Radar Chart',      icon: 'radar' },
  { id: 'polar_area',     name: 'Polar Area',       icon: 'contrast' },
  { id: 'scatter',        name: 'Scatter Plot',     icon: 'scatter_plot' },
  { id: 'bubble',         name: 'Bubble Chart',     icon: 'bubble_chart' },
  { id: 'mixed',          name: 'Mixed Combo',      icon: 'multiline_chart' },
]

export default function DataVisualizerPage({ activeProjectId = null, projects = [] }) {
  const navigate = useNavigate()

  // Wizard state: Step 1 = Document selection, Step 2 = AI suggestions, Step 3 = Render Chart
  const [step, setStep] = useState(1)
  const [documents, setDocuments] = useState([])
  const [loadingDocs, setLoadingDocs] = useState(true)
  const [docProjectFilter, setDocProjectFilter] = useState(activeProjectId)
  
  const [selectedDoc, setSelectedDoc] = useState(null)
  const [analysisData, setAnalysisData] = useState(null)
  const [analyzing, setAnalyzing] = useState(false)
  
  const [activeConfig, setActiveConfig] = useState(null)
  const [chartPayload, setChartPayload] = useState(null)
  const [generatingChart, setGeneratingChart] = useState(false)
  const [colorTheme, setColorTheme] = useState('default') // 'default' | 'ocean' | 'sunset' | 'monochrome' | 'neon'

  // Custom configurator mode state (Feature 6: Multi-Y-Axis Selection)
  const [isCustom, setIsCustom] = useState(false)
  const [yAxisDropdownOpen, setYAxisDropdownOpen] = useState(false)
  const yAxisRef = useRef(null)

  const [customConfig, setCustomConfig] = useState({
    title: 'Custom Analytical Graph',
    chart_type: 'bar',
    x_axis: '',
    y_axis: [],
    aggregation: 'sum',
    description: 'User-customized data aggregation graph.'
  })

  // Feature 7: Chart Comparison Mode
  const [comparisonMode, setComparisonMode] = useState(false)
  const [compareChartType, setCompareChartType] = useState('doughnut')

  // Feature 8: Expanded Exports Dropdown & Toast Notification
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [toastMessage, setToastMessage] = useState(null)
  const exportRef = useRef(null)

  // Feature 9: Chart History Gallery State
  const [historyOpen, setHistoryOpen] = useState(false)
  const [chartHistory, setChartHistory] = useState([])

  // Feature 12: Responsive Chart Viewport Sizing Controls
  const [chartSize, setChartSize] = useState('standard') // 'compact' | 'standard' | 'fullscreen'

  // Click outside listener for dropdowns
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (yAxisRef.current && !yAxisRef.current.contains(e.target)) {
        setYAxisDropdownOpen(false)
      }
      if (exportRef.current && !exportRef.current.contains(e.target)) {
        setExportMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Load Chart History from localStorage on mount
  useEffect(() => {
    try {
      const savedHistory = localStorage.getItem('athena_chart_history')
      if (savedHistory) {
        setChartHistory(JSON.parse(savedHistory))
      }
    } catch (e) {
      console.error('Error loading chart history:', e)
    }
  }, [])

  const saveHistoryEntry = (payload, config) => {
    try {
      const entry = {
        id: 'hist-' + Date.now(),
        title: config.title || 'Data Visualization',
        docId: selectedDoc?.id,
        filename: selectedDoc?.filename || 'Document',
        config,
        payload,
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      }
      const updated = [entry, ...chartHistory.filter(h => h.id !== entry.id)].slice(0, 20)
      setChartHistory(updated)
      localStorage.setItem('athena_chart_history', JSON.stringify(updated))
    } catch (e) {
      console.error('Error saving chart history entry:', e)
    }
  }

  const handleClearHistory = () => {
    setChartHistory([])
    localStorage.removeItem('athena_chart_history')
    showToast('Chart history cleared')
  }

  const handleLoadHistoryItem = (item) => {
    setActiveConfig(item.config)
    setChartPayload(item.payload)
    setSelectedDoc({ id: item.docId, filename: item.filename })
    setHistoryOpen(false)
    setStep(3)
    showToast(`Loaded: ${item.title}`)
  }

  const showToast = (msg) => {
    setToastMessage(msg)
    setTimeout(() => setToastMessage(null), 3000)
  }

  const { session } = useAuth()

  const getHeaders = () => {
    const headers = { 'Content-Type': 'application/json' }
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`
    }
    return headers
  }

  useEffect(() => {
    setDocProjectFilter(activeProjectId)
  }, [activeProjectId])

  // Fetch local ingested documents from FastAPI backend
  const fetchDocuments = async (projId = docProjectFilter) => {
    setLoadingDocs(true)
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
      console.error('Error fetching documents for visualizer:', e)
    } finally {
      setLoadingDocs(false)
    }
  }

  useEffect(() => {
    fetchDocuments(docProjectFilter)
  }, [docProjectFilter, session?.access_token])

  // Auto-analyze document when navigated from Library page "Analyze Data Charts" button
  useEffect(() => {
    try {
      const pendingDocStr = sessionStorage.getItem('athena_visualizer_doc')
      if (pendingDocStr) {
        const pendingDoc = JSON.parse(pendingDocStr)
        sessionStorage.removeItem('athena_visualizer_doc')
        if (pendingDoc && pendingDoc.id) {
          handleSelectDocument(pendingDoc)
        }
      }
    } catch (e) {
      console.error('Error auto-selecting visualizer document:', e)
    }
  }, [])

  // Handle document selection & fetch AI graph suggestions
  const handleSelectDocument = async (doc) => {
    setSelectedDoc(doc)
    setStep(2)
    setAnalyzing(true)
    setAnalysisData(null)
    setChartPayload(null)

    try {
      const res = await fetch(apiUrl(`/api/graph/analyze/${doc.id}`), {
        headers: getHeaders()
      })
      if (res.ok) {
        const data = await res.json()
        setAnalysisData(data)
        // Pre-fill custom config with first column defaults
        if (data.data_profile?.columns) {
          const cols = data.data_profile.columns
          const numCols = data.data_profile.numeric_columns || []
          setCustomConfig(prev => ({
            ...prev,
            title: `Custom Graph — ${doc.filename}`,
            x_axis: cols[0] || '',
            y_axis: numCols.length > 0 ? [numCols[0]] : (cols.length > 1 ? [cols[1]] : [cols[0]]),
          }))
        }
      } else {
        alert('Could not analyze document data structure. Make sure backend is running.')
      }
    } catch (e) {
      console.error('Error analyzing document graphs:', e)
      alert('Error reaching backend API server.')
    } finally {
      setAnalyzing(false)
    }
  }

  // Handle generating Chart dataset payload
  const handleRenderGraph = async (config) => {
    if (!selectedDoc || !config) return
    setActiveConfig(config)
    setGeneratingChart(true)
    setStep(3)

    try {
      const res = await fetch(apiUrl('/api/graph/generate'), {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          doc_id: selectedDoc.id,

          config: config,
        })
      })

      if (res.ok) {
        const data = await res.json()
        setChartPayload(data)
        saveHistoryEntry(data, config)
      } else {
        alert('Failed to generate chart dataset.')
      }
    } catch (e) {
      console.error('Error generating graph data:', e)
    } finally {
      setGeneratingChart(false)
    }
  }

  // Feature 10: Real-Time Live Aggregation Switcher
  const handleLiveAggregationChange = (aggMethod) => {
    if (!activeConfig) return
    const updatedConfig = { ...activeConfig, aggregation: aggMethod }
    setActiveConfig(updatedConfig)
    handleRenderGraph(updatedConfig)
    showToast(`Aggregated by ${aggMethod.toUpperCase()}`)
  }

  // Feature 6: Toggle Multi-Y-Axis Selection
  const handleToggleYAxisMetric = (colName) => {
    setCustomConfig(prev => {
      const current = prev.y_axis || []
      let updated = []
      if (current.includes(colName)) {
        updated = current.filter(c => c !== colName)
      } else {
        if (current.length >= 4) {
          showToast('Maximum 4 Y-axis metrics allowed')
          return prev
        }
        updated = [...current, colName]
      }
      return { ...prev, y_axis: updated }
    })
  }

  // Feature 8: Expanded Exports (PNG, SVG, CSV, JSON, Clipboard Copy)
  const exportChartAsPNG = () => {
    const canvas = document.querySelector('canvas')
    if (!canvas) return
    const link = document.createElement('a')
    link.download = `${selectedDoc?.filename || 'athena'}_chart.png`
    link.href = canvas.toDataURL('image/png')
    link.click()
    setExportMenuOpen(false)
    showToast('PNG image downloaded')
  }

  const exportChartAsSVG = () => {
    const canvas = document.querySelector('canvas')
    if (!canvas) return
    const imgData = canvas.toDataURL('image/png')
    const svgString = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}">
      <image href="${imgData}" width="${canvas.width}" height="${canvas.height}"/>
    </svg>`
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.download = `${selectedDoc?.filename || 'athena'}_chart.svg`
    link.href = url
    link.click()
    URL.revokeObjectURL(url)
    setExportMenuOpen(false)
    showToast('SVG vector exported')
  }

  const exportChartAsCSV = () => {
    if (!chartPayload || !chartPayload.labels) return
    let csv = `Category,${(chartPayload.datasets || []).map(d => `"${d.label}"`).join(',')}\n`
    chartPayload.labels.forEach((lbl, idx) => {
      const rowVals = (chartPayload.datasets || []).map(d => d.data[idx] !== undefined ? d.data[idx] : '')
      csv += `"${lbl}",${rowVals.join(',')}\n`
    })
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.download = `${selectedDoc?.filename || 'athena'}_data.csv`
    link.href = url
    link.click()
    URL.revokeObjectURL(url)
    setExportMenuOpen(false)
    showToast('CSV dataset downloaded')
  }

  const exportChartAsJSON = () => {
    if (!chartPayload) return
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(chartPayload, null, 2))
    const link = document.createElement('a')
    link.download = `${selectedDoc?.filename || 'athena'}_chart.json`
    link.href = dataStr
    link.click()
    setExportMenuOpen(false)
    showToast('JSON payload downloaded')
  }

  const copyChartToClipboard = async () => {
    const canvas = document.querySelector('canvas')
    if (!canvas) return
    try {
      canvas.toBlob(async (blob) => {
        if (blob) {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
          showToast('Copied chart image to clipboard ✓')
        }
      })
    } catch (e) {
      console.error('Clipboard copy failed:', e)
      showToast('Could not copy image to clipboard')
    }
    setExportMenuOpen(false)
  }

  // Feature 13: Ask Λ T H Ξ N Λ About This Chart Integration
  const handleAskAthenaAboutChart = () => {
    if (!activeConfig) return
    const chartName = activeConfig.title || 'Chart'
    const docName = selectedDoc?.filename || 'Document'
    const agg = (activeConfig.aggregation || 'sum').toUpperCase()
    const metrics = Array.isArray(activeConfig.y_axis) ? activeConfig.y_axis.join(', ') : activeConfig.y_axis

    const query = `Analyze the ${activeConfig.chart_type} chart titled "${chartName}" derived from "${docName}". The chart plots ${metrics} grouped by ${activeConfig.x_axis} using ${agg} aggregation. Describe key patterns, outliers, and insights.`

    try {
      sessionStorage.setItem('athena_graph_query', query)
      navigate('/')
    } catch (e) {
      console.error('Error navigating to chat:', e)
    }
  }

  return (
    <div style={{ position: 'relative', flex: 1, minHeight: '100vh', paddingBottom: '80px', background: '#171717' }}>
      
      {/* Toast Floating Notification */}
      {toastMessage && (
        <div style={{
          position: 'fixed', bottom: '24px', right: '24px', zIndex: 100,
          background: '#1c1c1c', border: '1px solid #3e3e3e',
          borderRadius: '8px', padding: '10px 16px', color: '#ededed',
          fontFamily: "'JetBrains Mono', monospace", fontSize: '11px',
          boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
          display: 'flex', alignItems: 'center', gap: '8px',
          animation: 'fadeIn 0.2s ease',
        }}>
          <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#ededed' }}>check_circle</span>
          <span>{toastMessage}</span>
        </div>
      )}

      <main style={{
        position: 'relative', zIndex: 1,
        display: 'flex', flexDirection: 'column',
        padding: '32px 32px 100px',
        gap: '24px',
        width: '100%',
        maxWidth: '1360px',
        margin: '0 auto',
      }}>

        {/* ══ HEADER & WIZARD BREADCRUMBS ══ */}
        <header style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          flexWrap: 'wrap',
          gap: '20px',
          borderBottom: '1px solid #242424',
          paddingBottom: '20px',
        }}>
          <div>
            <h1 style={{ fontSize: '24px', color: '#ededed', fontWeight: 600, letterSpacing: '-0.02em' }}>
              Document Data Visualizer
            </h1>
            <p style={{ fontSize: '13px', color: '#a1a1a1', marginTop: '4px' }}>
              Select an ingested document to analyze numeric data trends and construct professional interactive charts.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {/* Feature 9: Saved Charts Gallery Trigger */}
            <button
              onClick={() => setHistoryOpen(!historyOpen)}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px',
                padding: '6px 14px', borderRadius: '6px', cursor: 'pointer',
                background: historyOpen ? '#242424' : '#121212',
                border: historyOpen ? '1px solid #3e3e3e' : '1px solid #242424',
                color: historyOpen ? '#ffffff' : '#a1a1a1',
                fontSize: '11px', fontFamily: "'JetBrains Mono', monospace",
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>auto_stories</span>
              <span>Saved Gallery ({chartHistory.length})</span>
            </button>

            {/* Step Breadcrumb Indicators */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              background: '#121212',
              padding: '6px 14px',
              borderRadius: '6px',
              border: '1px solid #242424',
            }}>
              <button
                onClick={() => setStep(1)}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  fontFamily: "'JetBrains Mono', monospace", fontSize: '11px',
                  color: step === 1 ? '#ededed' : '#a1a1a1',
                  fontWeight: step === 1 ? 600 : 400,
                  display: 'flex', alignItems: 'center', gap: '4px',
                }}
              >
                <span>1. Select Document</span>
              </button>
              <span style={{ color: '#444', fontSize: '11px' }}>/</span>
              <button
                onClick={() => selectedDoc && setStep(2)}
                disabled={!selectedDoc}
                style={{
                  background: 'none', border: 'none', cursor: selectedDoc ? 'pointer' : 'default',
                  fontFamily: "'JetBrains Mono', monospace", fontSize: '11px',
                  color: step === 2 ? '#ededed' : '#a1a1a1',
                  fontWeight: step === 2 ? 600 : 400,
                  opacity: selectedDoc ? 1 : 0.4,
                }}
              >
                <span>2. Graph Suggestions</span>
              </button>
              <span style={{ color: '#444', fontSize: '11px' }}>/</span>
              <span style={{
                fontFamily: "'JetBrains Mono', monospace", fontSize: '11px',
                color: step === 3 ? '#ededed' : '#666',
                fontWeight: step === 3 ? 600 : 400,
              }}>
                3. Render Chart
              </span>
            </div>
          </div>
        </header>

        {/* ════════════════════════════════════════════════════════════════ */}
        {/* FEATURE 9: SAVED CHARTS GALLERY OVERLAY PANEL */}
        {/* ════════════════════════════════════════════════════════════════ */}
        {historyOpen && (
          <div className="card" style={{ padding: '24px', background: '#18181f', border: '1px solid #2e2e3a' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span className="material-symbols-outlined" style={{ fontSize: '20px', color: '#ededed' }}>auto_stories</span>
                <h3 style={{ fontSize: '16px', fontWeight: 600, color: '#ffffff' }}>Saved Visualizations Gallery</h3>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                {chartHistory.length > 0 && (
                  <button
                    onClick={handleClearHistory}
                    style={{
                      background: 'none', border: 'none', color: '#f87171', cursor: 'pointer',
                      fontSize: '11px', fontFamily: "'JetBrains Mono', monospace",
                    }}
                  >
                    Clear History
                  </button>
                )}
                <button
                  onClick={() => setHistoryOpen(false)}
                  style={{
                    background: 'none', border: 'none', color: '#a1a1a1', cursor: 'pointer', fontSize: '18px',
                  }}
                >
                  ×
                </button>
              </div>
            </div>

            {chartHistory.length === 0 ? (
              <div style={{ padding: '30px', textAlign: 'center', color: '#666', fontFamily: 'JetBrains Mono', fontSize: '12px' }}>
                No saved chart snapshots found. Generated charts will automatically save to your local history.
              </div>
            ) : (
              <div className="chart-history-gallery">
                {chartHistory.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => handleLoadHistoryItem(item)}
                    className="chart-history-card"
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                        <span className="mono-label" style={{ fontSize: '9px', color: '#a1a1a1' }}>
                          {item.config?.chart_type?.toUpperCase() || 'BAR'}
                        </span>
                        <span style={{ fontSize: '9px', color: '#666', fontFamily: 'JetBrains Mono' }}>
                          {item.createdAt}
                        </span>
                      </div>
                      <h4 style={{ color: '#ffffff', fontSize: '13px', fontWeight: 600, marginBottom: '6px', lineHeight: 1.3 }}>
                        {item.title}
                      </h4>
                      <p style={{ fontSize: '11px', color: '#a1a1a1' }}>
                        File: {item.filename}
                      </p>
                    </div>

                    <div style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      marginTop: '12px', paddingTop: '10px', borderTop: '1px solid rgba(255,255,255,0.06)',
                    }}>
                      <span style={{ fontSize: '10px', color: '#ededed', fontFamily: 'JetBrains Mono' }}>
                        Re-render Chart →
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════ */}
        {/* STEP 1: DOCUMENT SELECTION GRID */}
        {/* ════════════════════════════════════════════════════════════════ */}
        {step === 1 && (
          <section>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h3 style={{ fontSize: '15px', color: '#ededed', fontWeight: 600 }}>
                  Select an Ingested Document ({documents.length} Available)
                </h3>

                {/* Project Filter Tabs */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setDocProjectFilter(null)}
                    className="pill-badge"
                    style={{
                      cursor: 'pointer',
                      background: !docProjectFilter ? '#242424' : '#121212',
                      borderColor: !docProjectFilter ? '#3e3e3e' : '#242424',
                      color: !docProjectFilter ? '#ededed' : '#a1a1a1',
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>folder_open</span>
                    <span>All Workspace Files</span>
                  </button>
                  {projects.map(p => {
                    const isActive = docProjectFilter === p.id
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setDocProjectFilter(p.id)}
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

              <NavLink to="/library" className="btn-flat" style={{ textDecoration: 'none' }}>
                <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>upload_file</span>
                Upload New File
              </NavLink>
            </div>

            {loadingDocs ? (
              <div style={{ padding: '60px 20px', textAlign: 'center', background: '#1c1c1c', borderRadius: '16px', border: '1px solid #2e2e2e' }}>
                <div className="chart-skeleton-bars" style={{ marginBottom: '16px' }}>
                  <div className="chart-skeleton-bar" />
                  <div className="chart-skeleton-bar" />
                  <div className="chart-skeleton-bar" />
                  <div className="chart-skeleton-bar" />
                  <div className="chart-skeleton-bar" />
                  <div className="chart-skeleton-bar" />
                </div>
                <p style={{ fontFamily: 'JetBrains Mono', fontSize: '12px', color: '#a1a1a1' }}>
                  Ingesting persistent workspace documents...
                </p>
              </div>
            ) : documents.length === 0 ? (
              <div className="card" style={{ padding: '48px 32px', textAlign: 'center', background: '#1c1c1c', border: '1px solid #2e2e2e' }}>
                <div className="chart-skeleton-bars" style={{ height: '70px', marginBottom: '16px' }}>
                  <div className="chart-skeleton-bar" />
                  <div className="chart-skeleton-bar" />
                  <div className="chart-skeleton-bar" />
                  <div className="chart-skeleton-bar" />
                </div>
                <h4 style={{ color: '#ededed', fontSize: '16px', marginBottom: '6px', fontWeight: 600 }}>
                  No Ingested Documents Found
                </h4>
                <p style={{ color: '#a1a1a1', fontSize: '13px', maxWidth: '420px', margin: '0 auto 20px', lineHeight: 1.6 }}>
                  Upload CSV, PDF, or text files in the Library to automatically analyze metrics and construct interactive Chart.js graphs.
                </p>
                <NavLink to="/library" className="btn-flat btn-primary" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>upload_file</span>
                  <span>Go to Library</span>
                </NavLink>
              </div>
            ) : (
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                gap: '12px',
              }}>
                {documents.map((doc) => {
                  const isCsv = doc.file_type?.toLowerCase() === 'csv' || doc.filename?.toLowerCase()?.endsWith('.csv')
                  return (
                    <div
                      key={doc.id}
                      onClick={() => handleSelectDocument(doc)}
                      className="card-interactive"
                      style={{
                        padding: '20px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        minHeight: '150px',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                          <div style={{
                            width: '32px', height: '32px', borderRadius: '6px',
                            background: '#242424',
                            border: '1px solid #3e3e3e',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                          }}>
                            <span className="material-symbols-outlined" style={{ fontSize: '18px', color: '#a1a1a1' }}>
                              {isCsv ? 'table_chart' : 'description'}
                            </span>
                          </div>
                          <span className="mono-label" style={{ fontSize: '9px', color: '#666' }}>
                            {doc.file_type || 'TXT'}
                          </span>
                        </div>

                        <h4 style={{
                          color: '#ededed', fontSize: '13px', fontWeight: 600,
                          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                          marginBottom: '4px',
                        }}>
                          {doc.filename}
                        </h4>
                        <p style={{ fontSize: '11px', color: '#666', fontFamily: "'JetBrains Mono', monospace" }}>
                          Size: {(doc.file_size / 1024).toFixed(1)} KB
                        </p>
                      </div>

                      <div style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        marginTop: '14px', paddingTop: '10px', borderTop: '1px solid #242424',
                      }}>
                        <span style={{ fontSize: '11px', color: '#ededed', fontFamily: "'JetBrains Mono', monospace" }}>
                          Analyze Data Graphs
                        </span>
                        <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#ededed' }}>
                          arrow_forward
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {/* ════════════════════════════════════════════════════════════════ */}
        {/* STEP 2: AI GRAPH SUGGESTIONS & CUSTOM CONFIGURATOR */}
        {/* ════════════════════════════════════════════════════════════════ */}
        {step === 2 && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            
            {/* Top Selected File Pill & Data Profile Summary */}
            <div className="card" style={{
              padding: '16px 20px',
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <button
                  onClick={() => setStep(1)}
                  className="btn-flat"
                  style={{ fontSize: '11px', padding: '4px 8px' }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>arrow_back</span>
                  Change Document
                </button>
                <div>
                  <h4 style={{ color: '#ededed', fontSize: '14px', fontWeight: 600 }}>{selectedDoc?.filename}</h4>
                  {analysisData && (
                    <span style={{ fontSize: '10px', color: '#666', fontFamily: 'JetBrains Mono' }}>
                      {analysisData.data_profile?.rows_count} Rows | Categorical: {analysisData.data_profile?.categorical_columns?.join(', ')} | Numeric: {analysisData.data_profile?.numeric_columns?.join(', ')}
                    </span>
                  )}
                </div>
              </div>

              {/* Mode Toggle: AI Suggestions vs Custom Graph */}
              <div style={{
                display: 'flex', gap: '4px', background: '#121212',
                padding: '3px', borderRadius: '6px', border: '1px solid #242424',
              }}>
                <button
                  onClick={() => setIsCustom(false)}
                  style={{
                    padding: '5px 12px', borderRadius: '4px', border: 'none', cursor: 'pointer',
                    background: !isCustom ? '#242424' : 'transparent',
                    color: !isCustom ? '#ededed' : '#a1a1a1',
                    fontFamily: "'JetBrains Mono', monospace", fontSize: '10px', fontWeight: 600,
                    display: 'flex', alignItems: 'center', gap: '4px',
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>auto_awesome</span>
                  <span>AI Suggestions</span>
                </button>
                <button
                  onClick={() => setIsCustom(true)}
                  style={{
                    padding: '5px 12px', borderRadius: '4px', border: 'none', cursor: 'pointer',
                    background: isCustom ? '#242424' : 'transparent',
                    color: isCustom ? '#ededed' : '#a1a1a1',
                    fontFamily: "'JetBrains Mono', monospace", fontSize: '10px', fontWeight: 600,
                    display: 'flex', alignItems: 'center', gap: '4px',
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>settings</span>
                  <span>Custom Configurator</span>
                </button>
              </div>
            </div>

            {/* AI SUGGESTIONS TAB */}
            {!isCustom && (
              <div>
                {analyzing ? (
                  <div style={{
                    padding: '64px 20px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '14px',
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
                      fontFamily: "'JetBrains Mono', monospace",
                      fontSize: '11px',
                      color: '#a1a1a1',
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                    }}>
                      Synthesizing visualization suggestions...
                    </span>
                  </div>
                ) : (
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
                    gap: '16px',
                  }}>
                    {analysisData?.suggestions?.map((sug, idx) => {
                      const chartTypeMeta = CHART_TYPES.find(ct => ct.id === sug.chart_type) || CHART_TYPES[0]
                      return (
                        <div
                          key={sug.id || idx}
                          onClick={() => handleRenderGraph(sug)}
                          className="card-interactive"
                          style={{
                            padding: '20px',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            minHeight: '190px',
                          }}
                        >
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <div style={{
                                  width: '30px', height: '30px', borderRadius: '6px',
                                  background: '#242424',
                                  border: '1px solid #3e3e3e',
                                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                                }}>
                                  <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#ededed' }}>
                                    {chartTypeMeta.icon}
                                  </span>
                                </div>
                                <span className="mono-label" style={{ color: '#ededed' }}>
                                  {chartTypeMeta.name}
                                </span>
                              </div>

                              <span className={`pill-badge ${sug.priority === 'high' ? 'badge-green' : 'badge-blue'}`}>
                                {sug.priority || 'medium'} priority
                              </span>
                            </div>

                            <h4 style={{ color: '#ededed', fontSize: '14px', fontWeight: 600, marginBottom: '6px', lineHeight: 1.35 }}>
                              {sug.title}
                            </h4>
                            <p style={{ fontSize: '12px', color: '#a1a1a1', lineHeight: 1.5, marginBottom: '14px' }}>
                              {sug.description}
                            </p>
                          </div>

                          <div style={{
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                            paddingTop: '10px', borderTop: '1px solid #242424',
                          }}>
                            <span style={{ fontSize: '10px', color: '#666', fontFamily: "'JetBrains Mono', monospace" }}>
                              X: {sug.x_axis} | Y: {Array.isArray(sug.y_axis) ? sug.y_axis.join(', ') : sug.y_axis}
                            </span>
                            <span style={{ fontSize: '11px', color: '#ededed', fontFamily: 'JetBrains Mono', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                              Render Graph <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>arrow_forward</span>
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* CUSTOM GRAPH CONFIGURATOR TAB (Feature 6: Multi-Y-Axis Selection) */}
            {isCustom && (
              <div className="card" style={{ padding: '28px', maxWidth: '720px', margin: '0 auto', width: '100%' }}>
                <h3 style={{ color: '#ededed', fontSize: '16px', fontWeight: 600, marginBottom: '4px' }}>
                  Construct Custom Chart
                </h3>
                <p style={{ color: '#a1a1a1', fontSize: '12px', marginBottom: '20px' }}>
                  Manually select single X-axis, multi-metric Y-axes, aggregation logic, and chart type for {selectedDoc?.filename}.
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {/* Chart Title */}
                  <div>
                    <label className="mono-label" style={{ display: 'block', marginBottom: '6px', color: '#a1a1a1' }}>
                      GRAPH TITLE
                    </label>
                    <input
                      type="text"
                      className="input-flat"
                      value={customConfig.title}
                      onChange={(e) => setCustomConfig(prev => ({ ...prev, title: e.target.value }))}
                    />
                  </div>

                  {/* Chart Type Selector Grid */}
                  <div>
                    <label className="mono-label" style={{ display: 'block', marginBottom: '6px', color: '#a1a1a1' }}>
                      CHART TYPE ({CHART_TYPES.length} TYPES AVAILABLE)
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '6px' }}>
                      {CHART_TYPES.map((ct) => (
                        <button
                          key={ct.id}
                          type="button"
                          onClick={() => setCustomConfig(prev => ({ ...prev, chart_type: ct.id }))}
                          style={{
                            padding: '8px', borderRadius: '6px', cursor: 'pointer',
                            background: customConfig.chart_type === ct.id ? '#242424' : '#121212',
                            border: customConfig.chart_type === ct.id ? '1px solid #3e3e3e' : '1px solid #242424',
                            color: customConfig.chart_type === ct.id ? '#ededed' : '#a1a1a1',
                            display: 'flex', alignItems: 'center', gap: '6px', textAlign: 'left',
                            fontSize: '11px', fontFamily: 'Inter',
                          }}
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: '15px', color: customConfig.chart_type === ct.id ? '#ededed' : '#666' }}>
                            {ct.icon}
                          </span>
                          <span>{ct.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* X Axis Column dropdown */}
                  <div>
                    <label className="mono-label" style={{ display: 'block', marginBottom: '6px', color: '#a1a1a1' }}>
                      X-AXIS (CATEGORIES / TIME)
                    </label>
                    <select
                      value={customConfig.x_axis}
                      onChange={(e) => setCustomConfig(prev => ({ ...prev, x_axis: e.target.value }))}
                      className="input-flat"
                      style={{ fontFamily: 'JetBrains Mono', fontSize: '12px' }}
                    >
                      {analysisData?.data_profile?.columns?.map(col => (
                        <option key={col} value={col} style={{ background: '#171717' }}>{col}</option>
                      ))}
                    </select>
                  </div>

                  {/* FEATURE 6: Multi-Y-Axis Metric Checkbox Dropdown */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                      <label className="mono-label" style={{ color: '#a1a1a1' }}>
                        Y-AXIS METRICS (SELECT 1 TO 4 COLUMNS)
                      </label>
                      <span style={{ fontSize: '10px', color: '#38bdf8', fontFamily: 'JetBrains Mono' }}>
                        {(customConfig.y_axis || []).length} Selected
                      </span>
                    </div>

                    <div className="y-axis-dropdown" ref={yAxisRef}>
                      <button
                        type="button"
                        onClick={() => setYAxisDropdownOpen(!yAxisDropdownOpen)}
                        className="input-flat"
                        style={{
                          textAlign: 'left', cursor: 'pointer',
                          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                          fontFamily: "'JetBrains Mono', monospace", fontSize: '12px',
                        }}
                      >
                        <span style={{ color: (customConfig.y_axis || []).length > 0 ? '#ffffff' : '#666' }}>
                          {(customConfig.y_axis || []).length > 0
                            ? customConfig.y_axis.join(', ')
                            : 'Select Y-Axis Metrics...'}
                        </span>
                        <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#a1a1a1' }}>
                          {yAxisDropdownOpen ? 'expand_less' : 'expand_more'}
                        </span>
                      </button>

                      {yAxisDropdownOpen && (
                        <div className="y-axis-dropdown-panel">
                          {(analysisData?.data_profile?.columns || []).map(col => {
                            const isSelected = (customConfig.y_axis || []).includes(col)
                            return (
                              <div
                                key={col}
                                onClick={() => handleToggleYAxisMetric(col)}
                                className={`y-axis-dropdown-item ${isSelected ? 'selected' : ''}`}
                              >
                                <span className="material-symbols-outlined" style={{ fontSize: '16px', color: isSelected ? '#ededed' : '#666' }}>
                                  {isSelected ? 'check_box' : 'check_box_outline_blank'}
                                </span>
                                <span>{col}</span>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Aggregation type */}
                  <div>
                    <label className="mono-label" style={{ display: 'block', marginBottom: '6px', color: '#a1a1a1' }}>
                      AGGREGATION METHOD
                    </label>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {['sum', 'avg', 'count', 'min', 'max'].map((agg) => (
                        <button
                          key={agg}
                          type="button"
                          onClick={() => setCustomConfig(prev => ({ ...prev, aggregation: agg }))}
                          style={{
                            flex: 1, padding: '6px 0', borderRadius: '4px', cursor: 'pointer',
                            background: customConfig.aggregation === agg ? '#242424' : '#121212',
                            border: customConfig.aggregation === agg ? '1px solid #3e3e3e' : '1px solid #242424',
                            color: customConfig.aggregation === agg ? '#ededed' : '#666',
                            fontSize: '11px', fontFamily: 'JetBrains Mono', textTransform: 'uppercase',
                          }}
                        >
                          {agg}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Submit Button */}
                  <button
                    type="button"
                    onClick={() => handleRenderGraph(customConfig)}
                    className="btn-flat btn-primary"
                    style={{ width: '100%', padding: '10px', marginTop: '8px' }}
                  >
                    Generate Custom Chart
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* ════════════════════════════════════════════════════════════════ */}
        {/* STEP 3: PROFESSIONAL CHART RENDERING VIEW */}
        {/* ════════════════════════════════════════════════════════════════ */}
        {step === 3 && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            
            {/* Toolbar Header */}
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              flexWrap: 'wrap', gap: '12px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  onClick={() => setStep(2)}
                  className="btn-flat"
                  style={{ fontSize: '11px', padding: '6px 12px' }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>arrow_back</span>
                  Back to Suggestions
                </button>

                <button
                  onClick={() => setStep(1)}
                  className="btn-flat"
                  style={{ fontSize: '11px', padding: '6px 12px' }}
                >
                  Select New Document
                </button>
              </div>

              {/* Toolbar Controls Right: Ask Athena, Aggregation, Comparison, Viewport Sizing, Export Dropdown */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                
                {/* Feature 13: Ask Athena About This Chart Button */}
                <button
                  onClick={handleAskAthenaAboutChart}
                  className="btn-flat"
                  style={{ fontSize: '11px', padding: '6px 12px', background: '#242424', border: '1px solid #3e3e3e', color: '#ededed', display: 'flex', alignItems: 'center', gap: '6px' }}
                  title="Ask Athena to analyze trends in this chart"
                >
                  <AthenaLogo size={14} />
                  <span>Ask Athena</span>
                </button>

                {/* Feature 7: Chart Comparison Mode Toggle */}
                <button
                  type="button"
                  onClick={() => setComparisonMode(!comparisonMode)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '5px', padding: '6px 10px',
                    borderRadius: '6px', cursor: 'pointer',
                    background: comparisonMode ? '#242424' : '#121212',
                    border: comparisonMode ? '1px solid #3e3e3e' : '1px solid #242424',
                    color: comparisonMode ? '#ededed' : '#a1a1a1',
                    fontSize: '11px', fontFamily: "'JetBrains Mono', monospace",
                  }}
                  title="Compare two charts side-by-side"
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>grid_view</span>
                  <span>{comparisonMode ? 'Single View' : 'Compare'}</span>
                </button>

                {/* FEATURE 8: Expanded Exports Dropdown Menu */}
                <div className="export-dropdown" ref={exportRef}>
                  <button
                    onClick={() => setExportMenuOpen(!exportMenuOpen)}
                    className="btn-flat btn-primary"
                    style={{ fontSize: '11px', padding: '6px 12px' }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>download</span>
                    <span>Export</span>
                    <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>expand_more</span>
                  </button>

                  {exportMenuOpen && (
                    <div className="export-dropdown-menu">
                      <button onClick={exportChartAsPNG} className="export-dropdown-item">
                        <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#ededed' }}>image</span>
                        <span>Export PNG Image</span>
                      </button>
                      <button onClick={exportChartAsSVG} className="export-dropdown-item">
                        <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#ededed' }}>polyline</span>
                        <span>Export SVG Vector</span>
                      </button>
                      <button onClick={exportChartAsCSV} className="export-dropdown-item">
                        <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#ededed' }}>table_chart</span>
                        <span>Export CSV Data</span>
                      </button>
                      <button onClick={exportChartAsJSON} className="export-dropdown-item">
                        <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#ededed' }}>code</span>
                        <span>Export JSON Payload</span>
                      </button>
                      <div style={{ height: '1px', background: '#2e2e2e', margin: '4px 0' }} />
                      <button onClick={copyChartToClipboard} className="export-dropdown-item">
                        <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#ededed' }}>content_copy</span>
                        <span>Copy Image to Clipboard</span>
                      </button>
                    </div>
                  )}
                </div>

              </div>
            </div>

            {/* Chart Engine Viewport */}
            {generatingChart ? (
              <div style={{ padding: '60px 20px', textAlign: 'center', background: '#1c1c1c', borderRadius: '8px', border: '1px solid #2e2e2e' }}>
                <div className="chart-skeleton-bars" style={{ marginBottom: '16px' }}>
                  <div className="chart-skeleton-bar" />
                  <div className="chart-skeleton-bar" />
                  <div className="chart-skeleton-bar" />
                  <div className="chart-skeleton-bar" />
                  <div className="chart-skeleton-bar" />
                  <div className="chart-skeleton-bar" />
                </div>
                <p style={{ fontFamily: 'JetBrains Mono', fontSize: '12px', color: '#a1a1a1' }}>
                  Aggregating document datasets & synthesizing Chart.js viewport...
                </p>
              </div>
            ) : chartPayload ? (
              
              /* FEATURE 7: Side-by-Side Chart Comparison Mode Container */
              comparisonMode ? (
                <div className="chart-comparison-grid">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span className="mono-label" style={{ fontSize: '10px', color: '#a1a1a1' }}>PANEL A — PRIMARY CHART</span>
                    </div>
                    <ChartEngine
                      chartData={chartPayload}
                      colorTheme={colorTheme}
                      docId={selectedDoc?.id || 'default_doc'}
                      chartSize={chartSize}
                      compactMode={true}
                    />
                  </div>

                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span className="mono-label" style={{ fontSize: '10px', color: '#a1a1a1' }}>PANEL B — COMPARISON PERSPECTIVE</span>
                      <select
                        value={compareChartType}
                        onChange={(e) => setCompareChartType(e.target.value)}
                        className="input-flat"
                        style={{ padding: '2px 6px', fontSize: '10px', width: 'auto', fontFamily: 'JetBrains Mono' }}
                      >
                        {CHART_TYPES.map(ct => (
                          <option key={ct.id} value={ct.id} style={{ background: '#171717' }}>{ct.name}</option>
                        ))}
                      </select>
                    </div>
                    <ChartEngine
                      chartData={chartPayload}
                      colorTheme={colorTheme}
                      docId={selectedDoc?.id || 'default_doc'}
                      forceChartType={compareChartType}
                      chartSize={chartSize}
                      compactMode={true}
                    />
                  </div>
                </div>
              ) : (
                <ChartEngine
                  chartData={chartPayload}
                  colorTheme={colorTheme}
                  docId={selectedDoc?.id || 'default_doc'}
                  chartSize={chartSize}
                />
              )

            ) : (
              <div style={{ padding: '60px', textAlign: 'center', color: '#666', fontFamily: 'JetBrains Mono', fontSize: '12px' }}>
                Unable to load chart dataset. Please retry selection.
              </div>
            )}
          </section>
        )}

      </main>
    </div>
  )
}
