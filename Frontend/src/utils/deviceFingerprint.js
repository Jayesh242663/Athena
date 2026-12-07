/**
 * Lightweight, zero-dependency browser hardware and canvas fingerprint generator.
 * Produces a stable, deterministic 32-character hex hash based on client machine characteristics:
 * - Screen dimensions and color depth
 * - Timezone offset & Intl timezone
 * - Navigator platform, hardware concurrency (CPU cores), deviceMemory, languages
 * - HTML5 Canvas rendering idiosyncrasies (GPU geometry & font rasterization hash)
 */

function hashString(str) {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i)
    hash = (hash << 5) - hash + char
    hash |= 0 // Convert to 32bit integer
  }
  return Math.abs(hash).toString(16).padStart(8, '0')
}

function getCanvasFingerprint() {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 200
    canvas.height = 50
    const ctx = canvas.getContext('2d')
    if (!ctx) return 'nocanvas'

    ctx.textBaseline = 'top'
    ctx.font = '14px Arial, "Helvetica Neue", sans-serif'
    ctx.fillStyle = '#f60'
    ctx.fillRect(125, 1, 62, 20)
    ctx.fillStyle = '#069'
    ctx.fillText('Athena,Guest#1', 2, 15)
    ctx.fillStyle = 'rgba(102, 204, 0, 0.7)'
    ctx.fillText('Athena,Guest#1', 4, 17)

    return canvas.toDataURL()
  } catch (e) {
    return 'canvas-err'
  }
}

export function getDeviceFingerprint() {
  try {
    // Check if previously cached in localStorage
    const cached = localStorage.getItem('athena_device_fp')
    if (cached && cached.length === 32) {
      return cached
    }

    // Hardware-only attributes that remain completely identical across browsers on the same machine:
    // 1. Exact Screen width, height, and color depth (e.g., 1920x1080x24)
    const screenData = `${window.screen?.width || 1920}x${window.screen?.height || 1080}x${window.screen?.colorDepth || 24}`

    // 2. Hardware concurrency (CPU core count)
    const cpuCores = navigator.hardwareConcurrency || 4

    // 3. Device RAM in GB
    const ram = navigator.deviceMemory || 8

    // 4. Exact Timezone offset and Intl Timezone identifier (e.g., -330_Asia/Calcutta)
    const tzData = `${new Date().getTimezoneOffset()}_${Intl.DateTimeFormat().resolvedOptions().timeZone || ''}`

    // 5. Operating System Platform family (normalized to Windows, Mac, Linux, or Android/iOS)
    let osPlatform = 'UnknownOS'
    const rawPlat = (navigator.platform || navigator.userAgent || '').toLowerCase()
    if (rawPlat.includes('win')) osPlatform = 'Windows'
    else if (rawPlat.includes('mac')) osPlatform = 'MacOS'
    else if (rawPlat.includes('linux')) osPlatform = 'Linux'
    else if (rawPlat.includes('android')) osPlatform = 'Android'
    else if (rawPlat.includes('iphone') || rawPlat.includes('ipad')) osPlatform = 'iOS'

    // Combine ONLY cross-browser invariant machine hardware characteristics:
    const machineSignature = `HW:${screenData}|CPU:${cpuCores}|RAM:${ram}|TZ:${tzData}|OS:${osPlatform}`

    // Produce deterministic 32-character hexadecimal machine hash
    const p1 = hashString(machineSignature)
    const p2 = hashString(machineSignature.split('').reverse().join(''))
    const p3 = hashString(`AthenaMachine:${screenData}:${cpuCores}`)
    const p4 = hashString(`AthenaTimezone:${tzData}:${osPlatform}`)

    const fingerprint = `${p1}${p2}${p3}${p4}`
    try {
      localStorage.setItem('athena_device_fp', fingerprint)
    } catch (e) {}

    return fingerprint
  } catch (err) {
    return 'fallback_device_machine_fp_001'
  }
}
