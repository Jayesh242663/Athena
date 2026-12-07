import { createClient } from '@supabase/supabase-js'
import { apiUrl, API_BASE } from './utils/apiClient'

let supabaseInstance = null
let isConfiguredState = false
let currentConfigKey = ''
let initPromise = null

export const isValidSupabaseConfig = (url, key) => {
  return Boolean(
    url &&
    key &&
    !url.includes('placeholder-project') &&
    !key.includes('placeholder')
  )
}

function createOrReuseClient(url, key, isConfigured = false) {
  const configKey = `${url}_${key}`
  if (supabaseInstance && currentConfigKey === configKey) {
    isConfiguredState = isConfigured
    return supabaseInstance
  }

  supabaseInstance = createClient(url, key, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
    }
  })
  currentConfigKey = configKey
  isConfiguredState = isConfigured
  return supabaseInstance
}

// Prefer runtime container config (env-config.js) with fallback to build-time Vite env vars
const runtimeConfig = typeof window !== 'undefined' ? (window.__ATHENA_CONFIG__ || {}) : {}
const staticUrl = runtimeConfig.VITE_SUPABASE_URL || import.meta.env.VITE_SUPABASE_URL || ''
const staticKey = runtimeConfig.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || ''

if (isValidSupabaseConfig(staticUrl, staticKey)) {
  createOrReuseClient(staticUrl, staticKey, true)
}

/**
 * Dynamically fetches Supabase configuration from Backend (/api/auth/config)
 * and initializes or updates the Supabase client instance as a singleton.
 */
export function initSupabaseFromBackend(backendBaseUrl = API_BASE) {
  if (supabaseInstance && isConfiguredState) {
    return Promise.resolve({ supabase: supabaseInstance, isConfigured: true })
  }

  if (initPromise) {
    return initPromise
  }

  initPromise = (async () => {
    try {
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 2500)

      let res = null
      try {
        const target = backendBaseUrl
          ? `${backendBaseUrl.replace(/\/+$/, '')}/api/auth/config`
          : apiUrl('/api/auth/config')
        res = await fetch(target, { signal: controller.signal })
      } catch {
        res = null
      } finally {
        clearTimeout(timeoutId)
      }

      if (res && res.ok) {
        const config = await res.json()
        const url = config.supabase_url || staticUrl
        const key = config.supabase_anon_key || staticKey
        if (isValidSupabaseConfig(url, key)) {
          createOrReuseClient(url, key, true)
          return { supabase: supabaseInstance, isConfigured: true }
        } else if (config.is_configured && staticKey) {
          createOrReuseClient(url, staticKey, true)
          return { supabase: supabaseInstance, isConfigured: true }
        }
      }
    } catch (err) {
      console.warn('[ATHENA Supabase] Backend auth config fetch warning:', err.message)
    }

    if (!supabaseInstance) {
      createOrReuseClient(
        'https://placeholder-project.supabase.co',
        'placeholder-anon-key',
        false
      )
    }

    return { supabase: supabaseInstance, isConfigured: isConfiguredState }
  })().finally(() => {
    // Only reset if configuration failed, so future attempts can retry
    if (!isConfiguredState) {
      initPromise = null
    }
  })

  return initPromise
}

export function getSupabase() {
  if (!supabaseInstance) {
    createOrReuseClient(
      'https://placeholder-project.supabase.co',
      'placeholder-anon-key',
      false
    )
  }
  return supabaseInstance
}

export const isSupabaseConfigured = () => isConfiguredState
export const supabase = getSupabase()

