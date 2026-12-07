import React from 'react'

/**
 * Lightweight, robust Markdown Renderer component for React.
 * Supports headers (#, ##, ###), bold (**text**), italics (*text*),
 * code blocks (```...```), inline code (`...`), bullet/numbered lists,
 * tables (| col1 | col2 |), blockquotes (> ...), and horizontal rules (---).
 */
export default function MarkdownRenderer({
  content = '',
  animate = false,
  onAnimationComplete = null,
  onLineRevealed = null,
}) {
  const allLines = React.useMemo(() => (content ? content.split('\n') : []), [content])
  const [visibleLineCount, setVisibleLineCount] = React.useState(animate ? 1 : allLines.length)
  const [isFinished, setIsFinished] = React.useState(!animate || allLines.length <= 1)

  // Manage progressive line-by-line reveal cadence
  React.useEffect(() => {
    if (!animate) {
      setIsFinished(true)
      setVisibleLineCount(allLines.length)
      return
    }

    const safeComplete = () => {
      setTimeout(() => {
        try {
          onAnimationComplete?.()
        } catch (err) {
          console.warn('[MarkdownRenderer] onAnimationComplete note:', err)
        }
      }, 0)
    }

    if (allLines.length <= 1) {
      setIsFinished(true)
      setVisibleLineCount(allLines.length)
      safeComplete()
      return
    }

    // Dynamic cadence: calm for short (~42ms), accelerated for long (~22ms)
    const lineCadence = Math.max(22, Math.min(45, Math.floor(1300 / allLines.length)))

    const timer = setInterval(() => {
      setVisibleLineCount((prev) => {
        let next = prev + 1
        // Skip through consecutive blank lines in one go
        while (next < allLines.length && !allLines[next]?.trim()) {
          next++
        }

        if (next >= allLines.length) {
          clearInterval(timer)
          setIsFinished(true)
          safeComplete()
          return allLines.length
        }

        setTimeout(() => {
          try {
            onLineRevealed?.()
          } catch (_) {}
        }, 0)

        return next
      })
    }, lineCadence)

    return () => clearInterval(timer)
  }, [animate, allLines, onAnimationComplete, onLineRevealed])

  // Click-to-complete skip handler
  const handleSkipAnimation = React.useCallback(() => {
    if (!isFinished) {
      setIsFinished(true)
      setVisibleLineCount(allLines.length)
      setTimeout(() => {
        try {
          onAnimationComplete?.()
        } catch (_) {}
      }, 0)
    }
  }, [isFinished, allLines.length, onAnimationComplete])

  // Active displayed slice of text
  const displayedContent = React.useMemo(() => {
    if (!animate || isFinished) return content
    const sliced = allLines.slice(0, visibleLineCount).join('\n')
    // Automatically close any code block fence opened during progressive slice
    const backticks = (sliced.match(/```/g) || []).length
    return backticks % 2 !== 0 ? sliced + '\n```' : sliced
  }, [content, animate, isFinished, allLines, visibleLineCount])

  if (!displayedContent) return null

  // Split by code blocks first
  const blocks = displayedContent.split(/(```[\s\S]*?```)/g)
  const lineClass = animate && !isFinished ? 'athena-line-revealed' : ''

  return (
    <div
      onClick={handleSkipAnimation}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        fontSize: '14px',
        lineHeight: 1.6,
        width: '100%',
        cursor: !isFinished && animate ? 'pointer' : 'default',
      }}
      title={!isFinished && animate ? 'Click to show full response' : undefined}
    >
      {blocks.map((block, idx) => {
        // Code Block
        if (block.startsWith('```') && block.endsWith('```')) {
          const lines = block.slice(3, -3).trim().split('\n')
          let language = ''
          let codeContent = block.slice(3, -3).trim()
          
          if (lines.length > 1 && !lines[0].includes(' ') && lines[0].length < 15) {
            language = lines[0].trim()
            codeContent = lines.slice(1).join('\n')
          }

          return (
            <div
              key={idx}
              className={lineClass}
              style={{
                background: 'rgba(0, 0, 0, 0.45)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '12px',
                margin: '8px 0',
                overflow: 'hidden',
              }}
            >
              {language && (
                <div style={{
                  padding: '6px 14px',
                  background: 'rgba(255, 255, 255, 0.04)',
                  borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: '10px',
                  color: 'rgba(192, 193, 255, 0.8)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                }}>
                  {language}
                </div>
              )}
              <pre style={{
                padding: '14px 16px',
                margin: 0,
                overflowX: 'auto',
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: '12px',
                color: '#e2e8f0',
                lineHeight: 1.6,
              }}>
                <code>{codeContent}</code>
              </pre>
            </div>
          )
        }

        // Regular Markdown Paragraphs, Lists & Tables
        const lines = block.split('\n')
        const elements = []
        let currentList = []
        let currentTable = []
        let elCounter = 0

        const flushList = () => {
          if (currentList.length > 0) {
            elements.push(renderList(currentList, `b${idx}-list-${elCounter++}`, lineClass))
            currentList = []
          }
        }

        const flushTable = () => {
          if (currentTable.length > 0) {
            elements.push(renderTable(currentTable, `b${idx}-table-${elCounter++}`, lineClass))
            currentTable = []
          }
        }

        lines.forEach((line) => {
          const trimmed = line.trim()

          // Table row detection
          if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
            flushList()
            currentTable.push(trimmed)
            return
          } else {
            flushTable()
          }

          // Bullet list item
          if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
            flushTable()
            currentList.push(trimmed.slice(2))
            return
          }
          
          // Numbered list item
          if (/^\d+\.\s/.test(trimmed)) {
            flushTable()
            currentList.push(trimmed.replace(/^\d+\.\s/, ''))
            return
          }

          flushList()

          if (!trimmed) return

          // Headers
          if (trimmed.startsWith('### ')) {
            elements.push(
              <h3 key={`b${idx}-h3-${elCounter++}`} className={lineClass} style={{ fontSize: '16px', fontWeight: 600, color: '#fff', marginTop: '12px', marginBottom: '4px' }}>
                {renderInlineMarkdown(trimmed.slice(4))}
              </h3>
            )
          } else if (trimmed.startsWith('## ')) {
            elements.push(
              <h2 key={`b${idx}-h2-${elCounter++}`} className={lineClass} style={{ fontSize: '18px', fontWeight: 600, color: '#fff', marginTop: '16px', marginBottom: '6px', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '4px' }}>
                {renderInlineMarkdown(trimmed.slice(3))}
              </h2>
            )
          } else if (trimmed.startsWith('# ')) {
            elements.push(
              <h1 key={`b${idx}-h1-${elCounter++}`} className={lineClass} style={{ fontSize: '22px', fontWeight: 700, color: '#fff', marginTop: '20px', marginBottom: '8px' }}>
                {renderInlineMarkdown(trimmed.slice(2))}
              </h1>
            )
          } else if (trimmed.startsWith('> ')) {
            elements.push(
              <blockquote key={`b${idx}-bq-${elCounter++}`} className={lineClass} style={{
                borderLeft: '3px solid rgba(192, 193, 255, 0.6)',
                paddingLeft: '14px',
                margin: '8px 0',
                color: 'rgba(255, 255, 255, 0.7)',
                fontStyle: 'italic',
              }}>
                {renderInlineMarkdown(trimmed.slice(2))}
              </blockquote>
            )
          } else if (trimmed === '---' || trimmed === '***') {
            elements.push(
              <hr key={`b${idx}-hr-${elCounter++}`} className={lineClass} style={{ border: 'none', height: '1px', background: 'rgba(255,255,255,0.08)', margin: '16px 0' }} />
            )
          } else {
            elements.push(
              <p key={`b${idx}-p-${elCounter++}`} className={lineClass} style={{ margin: '4px 0', color: 'rgba(255, 255, 255, 0.88)' }}>
                {renderInlineMarkdown(line)}
              </p>
            )
          }
        })

        flushList()
        flushTable()

        return <React.Fragment key={idx}>{elements}</React.Fragment>
      })}

      {!isFinished && animate && (
        <span
          className="line-loader-cursor"
          style={{
            display: 'inline-block',
            width: '6px',
            height: '14px',
            marginLeft: '4px',
            verticalAlign: '-1px',
            borderRadius: '2px',
            background: 'linear-gradient(135deg, #a78bfa, #60a5fa)',
            animation: 'cursorPulseGlow 0.7s ease-in-out infinite alternate',
          }}
        />
      )}
    </div>
  )
}

function parseTableRow(rowStr) {
  const cells = rowStr.split('|').map(c => c.trim())
  if (cells[0] === '') cells.shift()
  if (cells[cells.length - 1] === '') cells.pop()
  return cells
}

function renderTable(tableLines, key, className = '') {
  if (tableLines.length === 0) return null

  const headers = parseTableRow(tableLines[0])
  
  // Filter out alignment delimiter lines (| :--- | :--- | or | --- |)
  const bodyRows = tableLines.slice(1)
    .filter(row => !/^\|[\s:\-]+\|/.test(row.trim()) && !/^\|[\s\-|\:]+$/.test(row.trim()))
    .map(parseTableRow)

  return (
    <div key={key} className={className} style={{
      width: '100%',
      overflowX: 'auto',
      margin: '12px 0',
      borderRadius: '12px',
      border: '1px solid rgba(255, 255, 255, 0.12)',
      background: 'rgba(5, 6, 18, 0.6)',
      boxShadow: '0 8px 32px rgba(0, 0, 0, 0.4)',
    }}>
      <table style={{
        width: '100%',
        borderCollapse: 'collapse',
        textAlign: 'left',
        fontSize: '13px',
      }}>
        <thead>
          <tr style={{
            background: 'rgba(255, 255, 255, 0.06)',
            borderBottom: '1px solid rgba(255, 255, 255, 0.15)',
          }}>
            {headers.map((h, i) => (
              <th key={i} style={{
                padding: '10px 16px',
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: '10px',
                fontWeight: 600,
                color: '#c0c1ff',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                whiteSpace: 'nowrap',
              }}>
                {renderInlineMarkdown(h)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {bodyRows.map((row, rIdx) => (
            <tr key={rIdx} style={{
              background: rIdx % 2 === 0 ? 'transparent' : 'rgba(255, 255, 255, 0.02)',
              borderBottom: rIdx === bodyRows.length - 1 ? 'none' : '1px solid rgba(255, 255, 255, 0.05)',
              transition: 'background 0.15s ease',
            }}>
              {row.map((cell, cIdx) => (
                <td key={cIdx} style={{
                  padding: '10px 16px',
                  color: 'rgba(255, 255, 255, 0.88)',
                  whiteSpace: 'nowrap',
                }}>
                  {renderInlineMarkdown(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function renderList(items, keyPrefix, className = '') {
  return (
    <ul key={keyPrefix} className={className} style={{ paddingLeft: '20px', margin: '6px 0', display: 'flex', flexDirection: 'column', gap: '4px' }}>
      {items.map((item, idx) => (
        <li key={idx} style={{ color: 'rgba(255, 255, 255, 0.85)' }}>
          {renderInlineMarkdown(item)}
        </li>
      ))}
    </ul>
  )
}

function renderInlineMarkdown(text) {
  if (!text) return ''

  const parts = text.split(/(`[^`]+`)/g)

  return parts.map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={i} style={{
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: '12px',
          background: 'rgba(192, 193, 255, 0.12)',
          border: '1px solid rgba(192, 193, 255, 0.25)',
          borderRadius: '5px',
          padding: '2px 6px',
          color: '#e2e8f0',
        }}>
          {part.slice(1, -1)}
        </code>
      )
    }

    const boldParts = part.split(/(\*\*[^*]+\*\*)/g)
    return boldParts.map((bPart, bIdx) => {
      if (bPart.startsWith('**') && bPart.endsWith('**')) {
        return <strong key={bIdx} style={{ fontWeight: 600, color: '#ffffff' }}>{renderAthenaBrandText(bPart.slice(2, -2))}</strong>
      }

      const italicParts = bPart.split(/(\*[^*]+\*)/g)
      return italicParts.map((iPart, iIdx) => {
        if (iPart.startsWith('*') && iPart.endsWith('*')) {
          return <em key={iIdx} style={{ fontStyle: 'italic', color: 'rgba(255, 255, 255, 0.9)' }}>{renderAthenaBrandText(iPart.slice(1, -1))}</em>
        }
        return renderAthenaBrandText(iPart)
      })
    })
  })
}

function renderAthenaBrandText(str) {
  if (typeof str !== 'string' || !str) return str

  const regex = /(\bATHENA\b|\bAthena\b|\bathena\b|Λ\s*T\s*H\s*Ξ\s*N\s*Λ|ΛTHΞNΛ)/gi
  const parts = str.split(regex)

  if (parts.length === 1) return str

  return parts.map((part, idx) => {
    if (/^(\bATHENA\b|\bAthena\b|\bathena\b|Λ\s*T\s*H\s*Ξ\s*N\s*Λ|ΛTHΞNΛ)$/i.test(part)) {
      return (
        <span
          key={idx}
          style={{
            fontFamily: "'Inter', sans-serif",
            fontWeight: 700,
            letterSpacing: '0.18em',
            color: '#FFFFFF',
            display: 'inline-block',
            padding: '0 2px',
          }}
        >
          Λ T H Ξ N Λ
        </span>
      )
    }
    return part
  })
}
