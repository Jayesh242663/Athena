import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend,
  Filler
} from 'chart.js'
import { Line, Bar } from 'react-chartjs-2'

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend,
  Filler
)

// Shared options matching spatial liquid design guidelines
const chartOptions = (yTitle) => ({
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: {
      display: false
    },
    tooltip: {
      backgroundColor: 'rgba(5, 6, 12, 0.9)',
      titleFont: { family: "'JetBrains Mono', monospace", size: 10 },
      bodyFont: { family: "'Inter', sans-serif", size: 11 },
      borderColor: 'rgba(255, 255, 255, 0.1)',
      borderWidth: 1,
      padding: 10,
      cornerRadius: 8,
      displayColors: false
    }
  },
  scales: {
    x: {
      grid: {
        color: 'rgba(255, 255, 255, 0.035)',
        drawTicks: false
      },
      ticks: {
        color: 'rgba(255, 255, 255, 0.35)',
        font: { family: "'JetBrains Mono', monospace", size: 9 },
        padding: 8
      }
    },
    y: {
      title: {
        display: !!yTitle,
        text: yTitle,
        color: 'rgba(255, 255, 255, 0.25)',
        font: { family: "'JetBrains Mono', monospace", size: 8, weight: 'bold' }
      },
      grid: {
        color: 'rgba(255, 255, 255, 0.035)',
        drawTicks: false
      },
      ticks: {
        color: 'rgba(255, 255, 255, 0.35)',
        font: { family: "'JetBrains Mono', monospace", size: 9 },
        padding: 8
      }
    }
  }
})

// Line chart: Node Count Over Time
const lineData = {
  labels: ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00', '24:00'],
  datasets: [
    {
      label: 'Total Nodes',
      data: [1420, 2180, 2450, 3100, 3950, 4800, 5204],
      borderColor: '#ededed',
      backgroundColor: (context) => {
        const ctx = context.chart.ctx
        const gradient = ctx.createLinearGradient(0, 0, 0, 200)
        gradient.addColorStop(0, 'rgba(255, 255, 255, 0.15)')
        gradient.addColorStop(1, 'rgba(255, 255, 255, 0.0)')
        return gradient
      },
      fill: true,
      tension: 0.38,
      pointBackgroundColor: '#ededed',
      pointBorderColor: '#1c1c1c',
      pointHoverBackgroundColor: '#fff',
      pointHoverBorderColor: '#ededed',
      pointRadius: 3,
      pointHoverRadius: 6,
      borderWidth: 1.5
    }
  ]
}

// Bar chart: Ingestion Throughput speeds
const barData = {
  labels: ['Docx', 'PDF', 'CSV', 'JSON', 'Markdown', 'TXT', 'HTML'],
  datasets: [
    {
      label: 'Throughput (MB/s)',
      data: [12.4, 28.5, 45.2, 58.1, 18.3, 8.9, 14.2],
      backgroundColor: 'rgba(255, 255, 255, 0.1)',
      borderColor: 'rgba(255, 255, 255, 0.3)',
      borderWidth: 1,
      borderRadius: 4,
      hoverBackgroundColor: 'rgba(255, 255, 255, 0.25)',
      hoverBorderColor: '#ededed'
    }
  ]
}

export default function SystemMetrics() {
  return (
    <div style={{
      width: '100%',
      maxWidth: '1200px',
      margin: '0 auto',
      display: 'flex',
      flexDirection: 'column',
      gap: '24px'
    }}>
      {/* Visual Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span className="status-dot status-active" style={{ width: '6px', height: '6px' }} />
        <span style={{
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: '9px',
          color: 'rgba(255, 255, 255, 0.4)',
          textTransform: 'uppercase',
          letterSpacing: '0.24em'
        }}>System Performance Metrics</span>
      </div>

      {/* Grid wrapper */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(450px, 1fr))',
        gap: '24px',
        width: '100%'
      }}>
        {/* Total Node Growth (Line Chart) */}
        <div className="liquid-glass glass-bevel" style={{
          borderRadius: '20px',
          padding: '24px 20px',
          background: 'rgba(255,255,255,0.015)'
        }}>
          <div style={{ marginBottom: '16px' }}>
            <h3 style={{ fontSize: '13px', color: '#fff', fontWeight: 600 }}>
              Database Node Growth
            </h3>
            <p style={{ fontSize: '10px', color: 'rgba(255,255,255,0.3)', fontFamily: "'JetBrains Mono', monospace", marginTop: '2px' }}>
              REPLICATION SCHEMA PROGRESSION over 24H
            </p>
          </div>
          <div style={{ height: '220px', width: '100%' }}>
            <Line data={lineData} options={chartOptions('NODES')} />
          </div>
        </div>

        {/* Throughput speeds (Bar Chart) */}
        <div className="liquid-glass glass-bevel" style={{
          borderRadius: '20px',
          padding: '24px 20px',
          background: 'rgba(255,255,255,0.015)'
        }}>
          <div style={{ marginBottom: '16px' }}>
            <h3 style={{ fontSize: '13px', color: '#fff', fontWeight: 600 }}>
              Ingest Throughput Rates
            </h3>
            <p style={{ fontSize: '10px', color: 'rgba(255,255,255,0.3)', fontFamily: "'JetBrains Mono', monospace", marginTop: '2px' }}>
              DATA STRUCTURE PROCESSING BANDWIDTH
            </p>
          </div>
          <div style={{ height: '220px', width: '100%' }}>
            <Bar data={barData} options={chartOptions('MB / SEC')} />
          </div>
        </div>
      </div>
    </div>
  )
}
