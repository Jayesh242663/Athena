const runtimeConfig = typeof window !== 'undefined' ? (window.__ATHENA_CONFIG__ || {}) : {}
const rawApiBase =
  runtimeConfig.VITE_API_BASE_URL !== undefined
    ? runtimeConfig.VITE_API_BASE_URL
    : (import.meta.env?.VITE_API_BASE_URL || '')

export const API_BASE = rawApiBase.replace(/\/+$/, '')

export function apiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  return `${API_BASE}${normalizedPath}`
}

const USER_LOCAL_STORAGE_KEYS = [
  'athena_chat_sessions',
  'athena_active_project_id',
  'athena_user_domains',
  'athena_user_onboarded',
  'athena_response_config',
  'athena_active_personality',
  'athena_chart_history',
]

export function clearUserLocalStorage() {
  try {
    for (const key of USER_LOCAL_STORAGE_KEYS) {
      localStorage.removeItem(key)
    }
    const keysToRemove = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && (k.startsWith('athena_chart_annotations_') || k.startsWith('athena_user_onboarded_'))) {
        keysToRemove.push(k)
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k)
    }
  } catch {
    // Ignore storage access errors
  }
}
