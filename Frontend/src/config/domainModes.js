/**
 * Athena Cognitive Intelligence Platform — Domain & Mode Configuration
 * Multi-domain system prompt mappings and metadata.
 */

export const ALL_MODES = {
  // Core Base Modes
  quick: {
    id: 'quick',
    name: 'Quick',
    icon: 'bolt',
    color: '#f59e0b',
    desc: '1–3 sentence direct lookup'
  },
  compact: {
    id: 'compact',
    name: 'Compact',
    icon: 'menu_book',
    color: '#38bdf8',
    desc: 'Focused 150–300 word summary'
  },
  detailed: {
    id: 'detailed',
    name: 'Detailed',
    icon: 'search',
    color: '#c0c1ff',
    desc: 'Comprehensive 6-section analysis'
  },
  research: {
    id: 'research',
    name: 'Research',
    icon: 'psychology',
    color: '#c084fc',
    desc: 'Literature & consensus analysis'
  },
  analyst: {
    id: 'analyst',
    name: 'Analyst',
    icon: 'monitoring',
    color: '#ededed',
    desc: 'Pure Markdown metric tables'
  },

  // Education Domain Modes
  explainer: {
    id: 'explainer',
    name: 'Explainer',
    icon: 'school',
    color: '#38bdf8',
    desc: 'Step-by-step intuitive teaching & analogies'
  },
  quiz: {
    id: 'quiz',
    name: 'Quiz',
    icon: 'quiz',
    color: '#f472b6',
    desc: 'Assessment MCQs & conceptual questions'
  },
  'study-notes': {
    id: 'study-notes',
    name: 'Study Notes',
    icon: 'note_alt',
    color: '#34d399',
    desc: 'Cheat sheets, glossaries & key flashpoints'
  },

  // Business Domain Modes
  executive: {
    id: 'executive',
    name: 'Executive',
    icon: 'badge',
    color: '#fbbf24',
    desc: 'C-Suite briefing with KPI scorecard'
  },
  strategy: {
    id: 'strategy',
    name: 'Strategy',
    icon: 'insights',
    color: '#f97316',
    desc: 'SWOT framework & milestone roadmap'
  },

  // Coding Domain Modes
  'code-review': {
    id: 'code-review',
    name: 'Code Review',
    icon: 'code',
    color: '#60a5fa',
    desc: 'Code quality, security audit & refactoring'
  },
  debug: {
    id: 'debug',
    name: 'Debug',
    icon: 'bug_report',
    color: '#ef4444',
    desc: 'Root cause forensics & minimal bug fixes'
  },
  architect: {
    id: 'architect',
    name: 'Architect',
    icon: 'account_tree',
    color: '#a78bfa',
    desc: 'Mermaid diagrams & system trade-off matrices'
  },
  docs: {
    id: 'docs',
    name: 'Docs',
    icon: 'description',
    color: '#4ade80',
    desc: 'API specs, signatures & parameter recipes'
  },

  // Creative Domain Modes
  brainstorm: {
    id: 'brainstorm',
    name: 'Brainstorm',
    icon: 'lightbulb',
    color: '#fb923c',
    desc: 'Divergent concept clusters & angle generation'
  },
  critique: {
    id: 'critique',
    name: 'Critique',
    icon: 'rate_review',
    color: '#ec4899',
    desc: 'Nuanced editorial craft & voice assessment'
  },
  narrative: {
    id: 'narrative',
    name: 'Narrative',
    icon: 'auto_stories',
    color: '#818cf8',
    desc: 'Compelling storytelling & thematic journeys'
  },

  // Legal Domain Modes
  brief: {
    id: 'brief',
    name: 'Legal Brief',
    icon: 'gavel',
    color: '#e2e8f0',
    desc: 'Formal legal brief with issues & holdings'
  },
  'case-analysis': {
    id: 'case-analysis',
    name: 'Case Analysis',
    icon: 'balance',
    color: '#cbd5e1',
    desc: 'IRAC methodology (Issue, Rule, Analysis, Conclusion)'
  },
  compliance: {
    id: 'compliance',
    name: 'Compliance',
    icon: 'verified_user',
    color: '#10b981',
    desc: 'Regulatory gap analysis & audit scorecards'
  }
}

export const DOMAINS = [
  {
    id: 'education',
    name: 'Education & Learning',
    shortName: 'Education',
    icon: 'school',
    color: '#38bdf8',
    badge: 'ACADEMIC',
    tagline: 'Teaching, studying, concept mastery & testing',
    description: 'Transform complex literature into intuitive step-by-step explainers, study notes, and assessment quizzes.',
    modeIds: ['quick', 'explainer', 'quiz', 'study-notes', 'research']
  },
  {
    id: 'analysis',
    name: 'Research & Data Analysis',
    shortName: 'Analysis',
    icon: 'analytics',
    color: '#c0c1ff',
    badge: 'INTELLIGENCE',
    tagline: 'Deep document synthesis, metrics & cross-evidence',
    description: 'Multi-source citation verification, knowledge graph synthesis, quantitative tables, and literature comparison.',
    modeIds: ['quick', 'compact', 'detailed', 'analyst', 'research']
  },
  {
    id: 'business',
    name: 'Business & Strategy',
    shortName: 'Business',
    icon: 'trending_up',
    color: '#fbbf24',
    badge: 'EXECUTIVE',
    tagline: 'Leadership briefings, KPI analysis & strategic roadmaps',
    description: 'Produce high-impact C-suite executive briefings, market analyses, SWOT evaluations, and tactical roadmaps.',
    modeIds: ['quick', 'executive', 'analyst', 'strategy', 'compact']
  },
  {
    id: 'coding',
    name: 'Software & Engineering',
    shortName: 'Coding',
    icon: 'terminal',
    color: '#4ade80',
    badge: 'TECHNICAL',
    tagline: 'System architecture, code review & debugging',
    description: 'Generate Mermaid topology diagrams, perform forensic root-cause debugging, review code, and generate API specs.',
    modeIds: ['quick', 'code-review', 'debug', 'architect', 'docs']
  },
  {
    id: 'creative',
    name: 'Creative & Content Synthesis',
    shortName: 'Creative',
    icon: 'palette',
    color: '#ec4899',
    badge: 'IDEATION',
    tagline: 'Brainstorming, storytelling & nuanced critique',
    description: 'Explore divergent thematic clusters, refine draft voice and pacing with editorial scorecards, and weave narrative arcs.',
    modeIds: ['quick', 'brainstorm', 'critique', 'narrative', 'compact']
  },
  {
    id: 'legal',
    name: 'Legal & Governance',
    shortName: 'Legal',
    icon: 'gavel',
    color: '#94a3b8',
    badge: 'COMPLIANCE',
    tagline: 'Legal briefs, case breakdowns & regulatory checklists',
    description: 'Draft structured legal briefs, execute IRAC case law analyses, and conduct regulatory compliance audits.',
    modeIds: ['quick', 'brief', 'case-analysis', 'compliance', 'research']
  }
]

export const DEFAULT_DOMAINS = ['analysis']

/**
 * Returns a deduplicated array of mode objects for an array of domain IDs.
 * Always ensures 'quick' is the first default fallback mode.
 */
export function getModesForDomains(domainIds = []) {
  if (!Array.isArray(domainIds) || domainIds.length === 0) {
    domainIds = DEFAULT_DOMAINS
  }

  const collectedModeIds = new Set()
  
  // Add 'quick' first as baseline
  collectedModeIds.add('quick')

  domainIds.forEach(domId => {
    const dom = DOMAINS.find(d => d.id === domId)
    if (dom) {
      dom.modeIds.forEach(mId => collectedModeIds.add(mId))
    }
  })

  const result = []
  collectedModeIds.forEach(mId => {
    if (ALL_MODES[mId]) {
      result.push(ALL_MODES[mId])
    }
  })

  return result.length > 0 ? result : [ALL_MODES.quick, ALL_MODES.compact, ALL_MODES.detailed]
}

/**
 * Get stored user domains from localStorage
 */
export function getStoredUserDomains() {
  try {
    const raw = localStorage.getItem('athena_user_domains')
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
      }
    }
    // Backward compatibility for single domain string
    const single = localStorage.getItem('athena_user_domain')
    if (single) {
      return [single]
    }
  } catch {
    // Fallback on parse error
  }
  return null
}

/**
 * Save user domains to localStorage
 */
export function saveStoredUserDomains(domains) {
  try {
    const arr = Array.isArray(domains) ? domains : [domains]
    localStorage.setItem('athena_user_domains', JSON.stringify(arr))
    localStorage.setItem('athena_user_domain', arr[0] || 'analysis')
    window.dispatchEvent(new CustomEvent('athena_domains_updated', { detail: arr }))
  } catch (e) {
    console.error('Error saving domains to localStorage:', e)
  }
}
