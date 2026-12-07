import React from 'react'

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }

  componentDidCatch(error, errorInfo) {
    console.error('Athena ErrorBoundary caught an error:', error, errorInfo)
  }

  handleReload = () => {
    window.location.reload()
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '80vh',
          padding: '32px',
          textAlign: 'center',
          gap: '16px',
        }}>
          <div style={{
            width: '52px',
            height: '52px',
            borderRadius: '14px',
            background: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '8px',
          }}>
            <span className="material-symbols-outlined" style={{ fontSize: '28px', color: '#EF4444' }}>
              warning
            </span>
          </div>
          <h2 className="font-headline" style={{ fontSize: '22px', color: '#ededed', margin: 0 }}>
            Unable to load module
          </h2>
          <p style={{
            fontSize: '13px',
            color: 'rgba(255,255,255,0.5)',
            maxWidth: '440px',
            lineHeight: 1.6,
            margin: 0,
          }}>
            {this.state.error?.message?.includes('Failed to fetch')
              ? 'A module or page failed to load. This usually happens during development hot-reloading.'
              : this.state.error?.message || 'An unexpected error occurred while rendering this page.'}
          </p>
          <div style={{ display: 'flex', gap: '12px', marginTop: '12px' }}>
            <button
              onClick={this.handleReload}
              className="btn-primary"
              style={{
                padding: '8px 20px',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Reload Page
            </button>
            <button
              onClick={() => { this.setState({ hasError: false, error: null }); window.location.href = '/' }}
              className="btn-flat"
              style={{
                padding: '8px 20px',
                borderRadius: '8px',
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              Return to Home
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
