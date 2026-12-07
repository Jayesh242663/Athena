import React, { useState, useRef, useEffect, useMemo } from 'react'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  RadialLinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js'
import {
  Bar,
  Line,
  Pie,
  Doughnut,
  Radar,
  PolarArea,
  Scatter,
  Bubble,
} from 'react-chartjs-2'

// Register all Chart.js modules
ChartJS.register(
  CategoryScale,
  LinearScale,
  RadialLinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler
)

// Curated Color Themes for Athena Intelligence Engine
const COLOR_THEMES = {
  default: [
    { fill: 'rgba(229, 184, 105, 0.70)', border: '#e5b869' },   // Athena Auric Gold
    { fill: 'rgba(45, 212, 191, 0.70)',  border: '#2dd4bf' },   // Ice Teal (Semantic)
    { fill: 'rgba(67, 97, 238, 0.70)',   border: '#4361ee' },   // Electric Cobalt
    { fill: 'rgba(82, 183, 136, 0.70)',  border: '#52b788' },   // Alpine Sage
    { fill: 'rgba(240, 113, 103, 0.70)', border: '#f07167' },   // Cinnabar Coral
    { fill: 'rgba(163, 112, 247, 0.70)', border: '#a370f7' },   // Amethyst Quartz
    { fill: 'rgba(228, 228, 231, 0.70)', border: '#e4e4e7' },   // Titanium Silver
    { fill: 'rgba(148, 163, 184, 0.70)', border: '#94a3b8' },   // Muted Slate
  ],
  athena: [
    { fill: 'rgba(229, 184, 105, 0.75)', border: '#e5b869' },   // Athena Gold
    { fill: 'rgba(45, 212, 191, 0.75)',  border: '#2dd4bf' },   // Ice Teal
    { fill: 'rgba(67, 97, 238, 0.75)',   border: '#4361ee' },   // Cobalt
    { fill: 'rgba(82, 183, 136, 0.75)',  border: '#52b788' },   // Alpine Sage
    { fill: 'rgba(240, 113, 103, 0.75)', border: '#f07167' },   // Cinnabar
  ],
  monochrome: [
    { fill: 'rgba(243, 244, 246, 0.70)', border: '#f3f4f6' },
    { fill: 'rgba(212, 212, 216, 0.70)', border: '#d4d4d8' },
    { fill: 'rgba(161, 161, 170, 0.70)', border: '#a1a1aa' },
    { fill: 'rgba(113, 113, 122, 0.70)', border: '#71717a' },
    { fill: 'rgba(82, 82, 91, 0.70)',    border: '#52525b' },
    { fill: 'rgba(39, 39, 42, 0.70)',    border: '#27272a' },
  ],
  intelligence: [
    { fill: 'rgba(45, 212, 191, 0.75)',  border: '#2dd4bf' },   // Vector Ice Teal
    { fill: 'rgba(67, 97, 238, 0.75)',   border: '#4361ee' },   // Neural Cobalt
    { fill: 'rgba(163, 112, 247, 0.75)', border: '#a370f7' },   // Latent Amethyst
    { fill: 'rgba(229, 184, 105, 0.75)', border: '#e5b869' },   // Synthesis Gold
    { fill: 'rgba(82, 183, 136, 0.75)',  border: '#52b788' },   // Ground Truth Sage
  ]
}

export default function ChartEngine({
  chartData,
  colorTheme = 'default',
  docId = 'default_doc',
  forceChartType = null,
  compactMode = false,
  chartSize = 'standard',
  onDrillDown = null,
  onChartRef = null,
}) {
  const chartRef = useRef(null)

  // Chart type override state
  const [overrideType, setOverrideType] = useState(null)
  
  // Data Table View Toggle State
  const [showDataTable, setShowDataTable] = useState(false)

  // Spotlight drill-down state
  const [spotlightIndex, setSpotlightIndex] = useState(null)

  // Forward chartRef to parent if requested
  useEffect(() => {
    if (chartRef.current && onChartRef) {
      onChartRef(chartRef.current)
    }
  }, [onChartRef, chartData])


  // Annotations State with localStorage persistence
  const storageKey = useMemo(() => `athena_chart_annotations_${docId}_${chartData?.title || 'chart'}`, [docId, chartData])
  const [annotations, setAnnotations] = useState([])
  const [isAnnotating, setIsAnnotating] = useState(false)
  const [annotationInput, setAnnotationInput] = useState('')
  const [selectedPointIndex, setSelectedPointIndex] = useState(null)

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      if (saved) {
        setAnnotations(JSON.parse(saved))
      } else {
        setAnnotations([])
      }
    } catch (e) {
      console.error('Error loading annotations:', e)
    }
  }, [storageKey])

  const saveAnnotations = (newAnnotations) => {
    setAnnotations(newAnnotations)
    try {
      localStorage.setItem(storageKey, JSON.stringify(newAnnotations))
    } catch (e) {
      console.error('Error saving annotations:', e)
    }
  }

  const safeChartData = chartData || {}
  const {
    title,
    chart_type = safeChartData?.type || 'bar',
    labels = [],
    datasets = [],
    aggregation = 'sum',
  } = safeChartData

  const activeType = (forceChartType || overrideType || chart_type || safeChartData?.type || 'bar').toLowerCase()
  const activePalette = COLOR_THEMES[colorTheme] || COLOR_THEMES.default

  // Apply Theme Palette & Spotlight Filter to Datasets (must stay above early returns)
  const themedDatasets = useMemo(() => {
    return datasets.map((ds, idx) => {
      const color = activePalette[idx % activePalette.length]
      if (['pie', 'doughnut', 'polar_area'].includes(activeType)) {
        const bg = labels.map((_, i) => spotlightIndex !== null && i !== spotlightIndex ? 'rgba(255,255,255,0.06)' : activePalette[i % activePalette.length].fill)
        const border = labels.map((_, i) => spotlightIndex !== null && i !== spotlightIndex ? 'rgba(255,255,255,0.1)' : activePalette[i % activePalette.length].border)
        return {
          ...ds,
          backgroundColor: bg,
          borderColor: border,
        }
      }
      return {
        ...ds,
        backgroundColor: color.fill,
        borderColor: color.border,
      }
    })
  }, [datasets, activePalette, activeType, labels, spotlightIndex])

  if (!chartData) {
    return (
      <div style={{
        padding: '40px', textAlign: 'center', color: 'rgba(255,255,255,0.4)',
        fontFamily: "'JetBrains Mono', monospace", fontSize: '12px'
      }}>
        No graph data available for rendering.
      </div>
    )
  }

  // Render backend compatibility error banner
  if (chartData.error) {
    return (
      <div
        className="liquid-glass glass-bevel"
        style={{
          borderRadius: '20px',
          padding: '48px 32px',
          background: 'rgba(20, 10, 25, 0.85)',
          border: '1px solid rgba(251, 146, 60, 0.4)',
          textAlign: 'center',
          boxShadow: '0 20px 60px rgba(0,0,0,0.6), 0 0 30px rgba(251, 146, 60, 0.15)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '16px',
        }}
      >
        <div style={{
          width: '54px', height: '54px', borderRadius: '50%',
          background: 'rgba(251, 146, 60, 0.15)',
          border: '1px solid rgba(251, 146, 60, 0.4)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <span className="material-symbols-outlined" style={{ fontSize: '30px', color: '#fb923c' }}>
            warning
          </span>
        </div>

        <h3 style={{ fontSize: '18px', fontWeight: 600, color: '#ffffff', fontFamily: "'Inter', sans-serif" }}>
          Cannot Generate {chartData.chart_type?.toUpperCase() || ''} Chart for This Data
        </h3>

        <p style={{
          fontSize: '13px', color: 'rgba(255, 255, 255, 0.7)',
          maxWidth: '520px', lineHeight: 1.6, fontWeight: 300,
        }}>
          {chartData.message || 'This document data is not compatible with the selected graph type.'}
        </p>

        {chartData.suggestion && (
          <div className="pill-badge badge-green" style={{ marginTop: '4px', gap: '6px' }}>
            <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>lightbulb</span>
            <span>{chartData.suggestion}</span>
          </div>
        )}
      </div>
    )
  }

  const handleDownloadPNG = () => {
    if (!chartRef.current) return
    try {
      const base64 = chartRef.current.toBase64Image('image/png', 1.0)
      const link = document.createElement('a')
      link.href = base64
      link.download = `${(title || 'athena-chart').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    } catch (err) {
      console.error('Error exporting chart to PNG:', err)
    }
  }

  // Dynamic Viewport Container Height based on chartSize prop and compactMode
  const viewportHeight = compactMode
    ? '260px'
    : ({
        compact: '300px',
        standard: '440px',
        fullscreen: 'calc(100vh - 240px)',
      }[chartSize] || '440px')

  // Click on chart handler
  const handleChartClick = (event) => {
    if (!chartRef.current) return
    const chart = chartRef.current
    const elements = chart.getElementsAtEventForMode(event.nativeEvent, 'nearest', { intersect: true }, true)
    if (elements.length > 0) {
      const el = elements[0]
      if (isAnnotating) {
        setSelectedPointIndex(el.index)
      } else {
        const targetIndex = el.index
        setSpotlightIndex(prev => prev === targetIndex ? null : targetIndex)
        if (onDrillDown) {
          onDrillDown(labels[targetIndex], targetIndex)
        }
      }
    }
  }

  const handleAddAnnotation = () => {
    if (selectedPointIndex === null || !annotationInput.trim()) return
    const newNote = {
      id: 'ann-' + Date.now(),
      labelIndex: selectedPointIndex,
      labelText: labels[selectedPointIndex] || `Point ${selectedPointIndex}`,
      text: annotationInput.trim(),
    }
    saveAnnotations([...annotations, newNote])
    setAnnotationInput('')
    setSelectedPointIndex(null)
  }

  const handleRemoveAnnotation = (id) => {
    saveAnnotations(annotations.filter(a => a.id !== id))
  }

  // Handle table row hover highlighting on chart
  const handleTableRowHover = (index) => {
    if (!chartRef.current) return
    const chart = chartRef.current
    if (index !== null) {
      chart.setActiveElements(
        themedDatasets.map((_, dsIdx) => ({ datasetIndex: dsIdx, index }))
      )
      chart.tooltip?.setActiveElements(
        themedDatasets.map((_, dsIdx) => ({ datasetIndex: dsIdx, index }))
      )
    } else {
      chart.setActiveElements([])
      chart.tooltip?.setActiveElements([])
    }
    chart.update()
  }

  // Dark glass theme configuration for Chart.js
  const commonOptions = {
    responsive: true,
    maintainAspectRatio: false,
    onClick: handleChartClick,
    animation: {
      duration: 750,
      easing: 'easeOutQuart',
    },
    plugins: {
      legend: {
        position: 'bottom',
        labels: {
          color: 'rgba(255, 255, 255, 0.75)',
          font: {
            family: "'Inter', sans-serif",
            size: compactMode ? 10 : 11,
            weight: 500,
          },
          padding: compactMode ? 10 : 18,
          usePointStyle: true,
          pointStyle: 'circle',
        },
      },
      tooltip: {
        backgroundColor: '#1c1c1c',
        titleColor: '#ededed',
        bodyColor: '#a1a1a1',
        borderColor: '#3e3e3e',
        borderWidth: 1,
        padding: 10,
        boxPadding: 4,
        usePointStyle: true,
        titleFont: { family: "'JetBrains Mono', monospace", size: 11, weight: 'bold' },
        bodyFont: { family: "'Inter', sans-serif", size: 11 },
        callbacks: {
          label: (context) => {
            let label = context.dataset.label || ''
            if (label) label += ': '
            const val = context.parsed.y !== undefined ? context.parsed.y : (context.parsed.r !== undefined ? `(${context.parsed.x}, ${context.parsed.y}, r=${context.parsed.r})` : context.parsed)
            if (typeof val === 'number') {
              if (val >= 1_000_000) label += `${(val / 1_000_000).toFixed(2)}M`
              else if (val >= 1_000) label += `${(val / 1_000).toFixed(1)}K`
              else label += val.toLocaleString()
            } else {
              label += val
            }
            return label
          },
        },
      },
    },
    scales: {
      x: {
        grid: {
          color: 'rgba(255, 255, 255, 0.05)',
          borderColor: 'rgba(255, 255, 255, 0.12)',
        },
        ticks: {
          color: 'rgba(255, 255, 255, 0.6)',
          font: { family: "'Inter', sans-serif", size: compactMode ? 9 : 10 },
        },
      },
      y: {
        grid: {
          color: 'rgba(255, 255, 255, 0.05)',
          borderColor: 'rgba(255, 255, 255, 0.12)',
        },
        ticks: {
          color: 'rgba(255, 255, 255, 0.6)',
          font: { family: "'JetBrains Mono', monospace", size: compactMode ? 9 : 10 },
          callback: (val) => {
            if (typeof val === 'number') {
              if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`
              if (val >= 1_000) return `${(val / 1_000).toFixed(0)}K`
              return val.toLocaleString()
            }
            return val
          },
        },
      },
    },
  }

  const data = {
    labels: labels,
    datasets: themedDatasets,
  }

  const renderIncompatibilityNotice = (typeName, reason, suggestion) => (
    <div style={{
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      textAlign: 'center',
      padding: '30px',
      gap: '12px',
      background: 'rgba(255, 255, 255, 0.02)',
      borderRadius: '16px',
      border: '1.5px dashed rgba(251, 146, 60, 0.35)',
    }}>
      <span className="material-symbols-outlined" style={{ fontSize: '32px', color: '#fb923c' }}>
        warning
      </span>
      <h4 style={{ fontSize: '15px', color: '#ffffff', fontWeight: 600 }}>
        Cannot generate {typeName} for this data
      </h4>
      <p style={{ fontSize: '12px', color: 'rgba(255, 255, 255, 0.65)', maxWidth: '460px', lineHeight: 1.6 }}>
        {reason}
      </p>
      {suggestion && (
        <span style={{
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: '10px',
          color: '#c0c1ff',
          background: 'rgba(255, 255, 255, 0.05)',
          padding: '4px 12px',
          borderRadius: '100px',
          border: '1px solid rgba(255, 255, 255, 0.1)',
        }}>
          💡 {suggestion}
        </span>
      )}
    </div>
  )

  const renderChartComponent = () => {
    switch (activeType) {
      case 'horizontal_bar':
        const hBarOptions = { ...commonOptions, indexAxis: 'y' }
        return <Bar ref={chartRef} data={data} options={hBarOptions} />

      case 'stacked_bar':
        const stackedOptions = {
          ...commonOptions,
          scales: {
            x: { ...commonOptions.scales.x, stacked: true },
            y: { ...commonOptions.scales.y, stacked: true },
          },
        }
        return <Bar ref={chartRef} data={data} options={stackedOptions} />

      case 'line':
        return <Line ref={chartRef} data={data} options={commonOptions} />

      case 'area':
        const areaData = {
          labels,
          datasets: themedDatasets.map(d => ({ ...d, fill: true, tension: 0.35 }))
        }
        return <Line ref={chartRef} data={areaData} options={commonOptions} />

      case 'pie':
        return <Pie ref={chartRef} data={data} options={{ responsive: true, maintainAspectRatio: false, plugins: commonOptions.plugins, onClick: handleChartClick }} />

      case 'doughnut':
        return <Doughnut ref={chartRef} data={data} options={{ responsive: true, maintainAspectRatio: false, plugins: commonOptions.plugins, cutout: '65%', onClick: handleChartClick }} />

      case 'radar':
        if (labels.length < 3) {
          return renderIncompatibilityNotice(
            'Radar Chart',
            `Radar charts require at least 3 category attributes to construct a polygon profile. This dataset currently has ${labels.length} category label${labels.length === 1 ? '' : 's'}.`,
            'Select a Bar, Horizontal Bar, or Doughnut chart instead.'
          )
        }
        const radarOptions = {
          responsive: true,
          maintainAspectRatio: false,
          onClick: handleChartClick,
          plugins: commonOptions.plugins,
          scales: {
            r: {
              angleLines: { color: 'rgba(255, 255, 255, 0.1)' },
              grid: { color: 'rgba(255, 255, 255, 0.08)' },
              pointLabels: { color: 'rgba(255, 255, 255, 0.7)', font: { size: 10 } },
              ticks: { color: 'rgba(255, 255, 255, 0.4)', backdropColor: 'transparent' },
            },
          },
        }
        return <Radar ref={chartRef} data={data} options={radarOptions} />

      case 'polar_area':
        const polarOptions = {
          responsive: true,
          maintainAspectRatio: false,
          onClick: handleChartClick,
          plugins: commonOptions.plugins,
          scales: {
            r: {
              grid: { color: 'rgba(255, 255, 255, 0.08)' },
              ticks: { color: 'rgba(255, 255, 255, 0.4)', backdropColor: 'transparent' },
            },
          },
        }
        return <PolarArea ref={chartRef} data={data} options={polarOptions} />

      case 'scatter':
      case 'bubble':
        const hasCoords = themedDatasets[0]?.data?.length > 0 && typeof themedDatasets[0].data[0] === 'object' && themedDatasets[0].data[0] !== null && 'x' in themedDatasets[0].data[0]
        if (!hasCoords) {
          return renderIncompatibilityNotice(
            activeType === 'bubble' ? 'Bubble Chart' : 'Scatter Plot',
            `${activeType === 'bubble' ? 'Bubble' : 'Scatter'} charts require numeric (x, y) coordinate pairs. This dataset contains category string labels instead of coordinate pairs.`,
            'Select a Bar, Horizontal Bar, Line, or Doughnut chart instead.'
          )
        }
        return activeType === 'bubble' ? <Bubble ref={chartRef} data={data} options={commonOptions} /> : <Scatter ref={chartRef} data={data} options={commonOptions} />

      case 'mixed':
        if (themedDatasets.length < 2) {
          return renderIncompatibilityNotice(
            'Mixed Combo Chart',
            'Mixed (Bar + Line) combo charts require at least 2 metric series to overlay line trends on bar benchmarks. This dataset only contains 1 metric.',
            'Select a Bar or Line chart, or choose multiple metrics in Custom Configuration.'
          )
        }
        return <Bar ref={chartRef} data={data} options={commonOptions} />

      case 'bar':
      default:
        return <Bar ref={chartRef} data={data} options={commonOptions} />
    }
  }

  const CHART_TYPE_MODES = [
    { id: 'bar',            name: 'Bar',          icon: 'bar_chart' },
    { id: 'horizontal_bar', name: 'H-Bar',        icon: 'align_horizontal_left' },
    { id: 'stacked_bar',    name: 'Stacked',      icon: 'stacked_bar_chart' },
    { id: 'line',           name: 'Line',         icon: 'show_chart' },
    { id: 'area',           name: 'Area',         icon: 'area_chart' },
    { id: 'doughnut',       name: 'Doughnut',     icon: 'donut_large' },
    { id: 'pie',            name: 'Pie',          icon: 'pie_chart' },
    { id: 'radar',          name: 'Radar',        icon: 'radar' },
    { id: 'polar_area',     name: 'Polar',        icon: 'contrast' },
    { id: 'scatter',        name: 'Scatter',      icon: 'scatter_plot' },
    { id: 'bubble',         name: 'Bubble',       icon: 'bubble_chart' },
    { id: 'mixed',          name: 'Mixed',        icon: 'multiline_chart' },
  ]

  return (
    <div className="chart-glass-container" style={{ padding: compactMode ? '16px' : '28px' }}>
      {/* Header & Quick Type Switcher Ribbon */}
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: compactMode ? '10px' : '14px',
        width: '100%',
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span className="material-symbols-outlined" style={{ fontSize: compactMode ? '16px' : '20px', color: '#ededed' }}>
                insert_chart
              </span>
              <h3 style={{
                fontSize: compactMode ? '13px' : '15px',
                fontWeight: 600,
                color: '#ededed',
                fontFamily: "'Inter', sans-serif",
                margin: 0,
              }}>
                {title || 'Athena Data Visualization'}
              </h3>

              {/* Active Graph Type Badge */}
              <span style={{
                fontSize: '9px',
                fontFamily: "'JetBrains Mono', monospace",
                fontWeight: 600,
                padding: '2px 8px',
                borderRadius: '4px',
                background: '#242424',
                border: '1px solid #3e3e3e',
                color: '#ededed',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}>
                <span className="material-symbols-outlined" style={{ fontSize: '11px' }}>
                  {CHART_TYPE_MODES.find(m => m.id === activeType)?.icon || 'bar_chart'}
                </span>
                {CHART_TYPE_MODES.find(m => m.id === activeType)?.name || activeType} Chart
              </span>
            </div>
            <span style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: '9px',
              color: '#a1a1a1',
              textTransform: 'uppercase',
              letterSpacing: '0.14em',
              marginTop: '4px',
              display: 'block',
            }}>
              {labels.length > 0 ? `${labels.length} CATEGORIES` : 'SERIES DATA'}
            </span>
          </div>

          {/* Action buttons (Table, Annotate, Export PNG) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {!compactMode && (
              <>
                {/* Toggle Annotate Tool */}
                <button
                  type="button"
                  onClick={() => {
                    setIsAnnotating(!isAnnotating)
                    setSelectedPointIndex(null)
                  }}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '5px', padding: '5px 10px',
                    borderRadius: '6px', cursor: 'pointer',
                    background: isAnnotating ? '#242424' : '#1c1c1c',
                    border: isAnnotating ? '1px solid #3e3e3e' : '1px solid #242424',
                    color: isAnnotating ? '#ededed' : '#a1a1a1',
                    fontSize: '10px', fontFamily: "'JetBrains Mono', monospace",
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>edit_note</span>
                  {isAnnotating ? 'Done' : 'Annotate'}
                </button>

                {/* Toggle Data Table Preview */}
                <button
                  type="button"
                  onClick={() => setShowDataTable(!showDataTable)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '5px', padding: '5px 10px',
                    borderRadius: '6px', cursor: 'pointer',
                    background: showDataTable ? '#242424' : '#1c1c1c',
                    border: showDataTable ? '1px solid #3e3e3e' : '1px solid #242424',
                    color: showDataTable ? '#ededed' : '#a1a1a1',
                    fontSize: '10px', fontFamily: "'JetBrains Mono', monospace",
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>table_view</span>
                  {showDataTable ? 'Hide Table' : 'Data Table'}
                </button>
              </>
            )}

            {/* Download Chart as PNG */}
            <button
              type="button"
              onClick={handleDownloadPNG}
              title="Download Chart as PNG"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: compactMode ? '5px 8px' : '5px 10px',
                borderRadius: '6px',
                cursor: 'pointer',
                background: '#1c1c1c',
                border: '1px solid #242424',
                color: '#ededed',
                fontSize: '10px',
                fontFamily: "'JetBrains Mono', monospace",
                transition: 'all 0.15s ease',
                gap: '4px',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.color = '#ffffff'
                e.currentTarget.style.backgroundColor = '#242424'
              }}
              onMouseLeave={e => {
                e.currentTarget.style.color = '#ededed'
                e.currentTarget.style.backgroundColor = '#1c1c1c'
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>download</span>
              <span>PNG</span>
            </button>
          </div>
        </div>

        {/* 12 Quick Graph Type Selector Ribbon */}
        {!forceChartType && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            overflowX: 'auto',
            width: '100%',
            padding: '4px',
            background: '#121212',
            borderRadius: '6px',
            border: '1px solid #242424',
            scrollbarWidth: 'thin',
            WebkitOverflowScrolling: 'touch',
          }}>
            <span style={{
              fontSize: '8.5px',
              fontFamily: "'JetBrains Mono', monospace",
              color: '#666',
              textTransform: 'uppercase',
              letterSpacing: '0.1em',
              paddingRight: '6px',
              paddingLeft: '4px',
              whiteSpace: 'nowrap',
              borderRight: '1px solid #242424',
              marginRight: '2px',
            }}>
              Types
            </span>
            {CHART_TYPE_MODES.map((typeObj) => {
              const isSelected = activeType === typeObj.id
              return (
                <button
                  key={typeObj.id}
                  type="button"
                  onClick={() => setOverrideType(typeObj.id)}
                  title={`Switch view to ${typeObj.name} Chart`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: compactMode ? '3px 8px' : '4px 8px',
                    borderRadius: '4px',
                    background: isSelected ? '#242424' : 'transparent',
                    border: isSelected ? '1px solid #3e3e3e' : '1px solid transparent',
                    color: isSelected ? '#ededed' : '#a1a1a1',
                    fontSize: compactMode ? '9.5px' : '10px',
                    fontFamily: "'JetBrains Mono', monospace",
                    fontWeight: isSelected ? 600 : 400,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    transition: 'all 0.15s ease',
                    flexShrink: 0,
                  }}
                  onMouseEnter={e => {
                    if (!isSelected) {
                      e.currentTarget.style.backgroundColor = '#1c1c1c'
                      e.currentTarget.style.color = '#ededed'
                    }
                  }}
                  onMouseLeave={e => {
                    if (!isSelected) {
                      e.currentTarget.style.backgroundColor = 'transparent'
                      e.currentTarget.style.color = '#a1a1a1'
                    }
                  }}
                >
                  <span className="material-symbols-outlined" style={{
                    fontSize: compactMode ? '13px' : '14px',
                    color: isSelected ? '#ededed' : 'inherit',
                  }}>
                    {typeObj.icon}
                  </span>
                  <span>{typeObj.name}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      <div className="chart-glass-divider" />

      {/* Spotlight Drill-Down Reset Banner */}
      {spotlightIndex !== null && (
        <div style={{
          background: '#1c1c1c',
          border: '1px solid #2e2e2e',
          borderRadius: '6px',
          padding: '6px 12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: '11px',
          color: '#ededed',
          fontFamily: "'JetBrains Mono', monospace",
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span className="material-symbols-outlined" style={{ fontSize: '14px', color: '#a1a1a1' }}>filter_alt</span>
            <span>Spotlight Filter: <strong>"{labels[spotlightIndex]}"</strong></span>
          </div>
          <button
            type="button"
            onClick={() => setSpotlightIndex(null)}
            style={{
              background: 'none', border: 'none', color: '#a1a1a1', cursor: 'pointer',
              fontSize: '10px', textDecoration: 'underline', fontFamily: 'inherit',
            }}
          >
            Reset Filter ×
          </button>
        </div>
      )}

      {/* Annotating Banner & Inline Input */}
      {isAnnotating && (
        <div style={{
          background: '#1c1c1c',
          border: '1px solid #2e2e2e',
          borderRadius: '6px',
          padding: '8px 12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', color: '#a1a1a1' }}>
            <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#ededed' }}>touch_app</span>
            <span>Click any data point on the chart to attach a note.</span>
          </div>

          {selectedPointIndex !== null && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '10px', color: '#ededed', fontFamily: 'JetBrains Mono' }}>
                Note for "{labels[selectedPointIndex] || `Point ${selectedPointIndex}`}":
              </span>
              <input
                type="text"
                placeholder="Type note & press Enter..."
                value={annotationInput}
                onChange={(e) => setAnnotationInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddAnnotation()}
                style={{
                  background: '#121212',
                  border: '1px solid #242424',
                  borderRadius: '4px',
                  color: '#ededed',
                  padding: '4px 8px',
                  fontSize: '11px',
                  outline: 'none',
                  width: '180px',
                }}
                autoFocus
              />
              <button
                type="button"
                onClick={handleAddAnnotation}
                style={{
                  background: '#242424',
                  border: '1px solid #3e3e3e',
                  borderRadius: '4px',
                  color: '#ededed',
                  padding: '4px 10px',
                  fontSize: '10px',
                  cursor: 'pointer',
                  fontFamily: 'JetBrains Mono',
                }}
              >
                Save
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Chart Canvas Viewport */}
      <div style={{ position: 'relative', width: '100%', height: viewportHeight, transition: 'height 0.3s ease' }}>
        {renderChartComponent()}

        {/* Annotations Layer Overlay List */}
        {annotations.length > 0 && (
          <div style={{
            position: 'absolute',
            bottom: '10px',
            right: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            zIndex: 10,
          }}>
            {annotations.map((ann) => (
              <div key={ann.id} className="chart-annotation">
                <span className="material-symbols-outlined" style={{ fontSize: '12px', color: '#ededed' }}>sticky_note_2</span>
                <strong>{ann.labelText}:</strong>
                <span>{ann.text}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveAnnotation(ann.id)}
                  style={{
                    background: 'none', border: 'none', color: 'rgba(255,255,255,0.5)',
                    cursor: 'pointer', fontSize: '12px', padding: '0 2px', display: 'flex',
                  }}
                  title="Remove annotation"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Data Table Preview Panel */}
      {showDataTable && !compactMode && (
        <div style={{ marginTop: '12px' }}>
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            marginBottom: '8px', fontSize: '10px', fontFamily: "'JetBrains Mono', monospace",
            color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.12em',
          }}>
            <span>Aggregated Dataset Preview</span>
            <span style={{ fontSize: '9px', color: '#666' }}>Hover row to highlight chart bar</span>
          </div>

          <div className="chart-data-table-wrapper">
            <table className="chart-data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Category (X-Axis)</th>
                  {themedDatasets.map((ds, idx) => (
                    <th key={idx}>{ds.label || `Series ${idx + 1}`}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {labels.map((lbl, idx) => (
                  <tr
                    key={idx}
                    onMouseEnter={() => handleTableRowHover(idx)}
                    onMouseLeave={() => handleTableRowHover(null)}
                    style={{ background: spotlightIndex === idx ? 'rgba(56, 189, 248, 0.15)' : 'transparent' }}
                  >
                    <td style={{ color: 'rgba(255,255,255,0.3)', width: '30px' }}>{idx + 1}</td>
                    <td style={{ fontWeight: 600, color: '#ffffff' }}>{lbl}</td>
                    {themedDatasets.map((ds, dsIdx) => {
                      const val = ds.data ? ds.data[idx] : undefined
                      return (
                        <td key={dsIdx}>
                          {typeof val === 'number' ? val.toLocaleString() : (typeof val === 'object' ? JSON.stringify(val) : (val !== undefined ? String(val) : '—'))}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
