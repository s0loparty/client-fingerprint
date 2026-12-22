export interface FingerprintOptions {
  /** Optional public namespace within the current origin, e.g. "poll:42". */
  scope?: string
}

export type Signal = 'canvas' | 'webgl' | 'audio' | 'intl' | 'navigator'

export type FingerprintResult = { version: 1 } & (
  | { status: 'complete' | 'partial'; visitorId: string; missing: Signal[] }
  | { status: 'unavailable'; visitorId: null; reason: 'environment' | 'crypto' | 'signals' }
)

async function digest(bytes: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('')
}

function canvasSignal() {
  const canvas = document.createElement('canvas')
  canvas.width = 240
  canvas.height = 60
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const gradient = ctx.createLinearGradient(0, 0, 240, 60)
  gradient.addColorStop(0, '#127b75')
  gradient.addColorStop(1, '#e1a34b')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 240, 60)
  ctx.fillStyle = '#16223d'
  ctx.font = '17px serif'
  ctx.fillText('Quick vote · Яблоко 🍏', 4.5, 23)
  ctx.font = '15px sans-serif'
  ctx.fillText('AaΩ 0123 — Жж ✓', 12, 46.5)
  const pixels = ctx.getImageData(0, 0, 240, 60).data
  return pixels.some(Boolean) ? digest(pixels.buffer) : null
}

function renderTriangle(gl: WebGLRenderingContext) {
  const program = gl.createProgram()
  const buffer = gl.createBuffer()
  if (!program || !buffer) return null

  function attach(type: number, source: string) {
    const shader = gl.createShader(type)
    if (!shader || !program) return false
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
    return true
  }

  if (!attach(gl.VERTEX_SHADER, `
    attribute vec2 point;
    varying mediump vec2 uv;
    void main() {
      uv = point * 0.5 + 0.5;
      gl_Position = vec4(point, 0., 1.);
    }`) || !attach(gl.FRAGMENT_SHADER, `
    precision mediump float;
    varying mediump vec2 uv;
    void main() { gl_FragColor = vec4(uv, uv.x * uv.y, 1.); }`)) return null

  gl.bindAttribLocation(program, 0, 'point')
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-.91, -.76, .13, .94, .89, -.65]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  const pixels = new Uint8Array(32 * 32 * 4)
  gl.readPixels(0, 0, 32, 32, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  return pixels.some(Boolean) ? digest(pixels.buffer) : null
}

function gpuName(value: string) {
  return value.toLowerCase()
    .replace(/\b(?:direct3d|opengl|vulkan|vs_|ps_)\S*.*$/, '')
    .replace(/\b(?:driver|version)\b.*$|\b\d+\.\d+(?:\.\d+)*\b/g, '')
    .replace(/[(),\s]+/g, ' ').trim()
}

async function webglSignal() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const gl = canvas.getContext('webgl', { antialias: false })
  if (!gl) return null
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)
    const details = [
      gpuName(gl.getParameter(info?.UNMASKED_VENDOR_WEBGL ?? gl.VENDOR) || ''),
      gpuName(gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) || ''),
      gl.getSupportedExtensions()?.sort(),
      gl.getParameter(gl.MAX_TEXTURE_SIZE),
      gl.getParameter(gl.MAX_VERTEX_ATTRIBS),
      precision?.precision,
    ]
    const tile = await renderTriangle(gl)
    return tile && !gl.isContextLost() ? [...details, tile] : null
  } finally {
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

async function audioSignal() {
  const context = new OfflineAudioContext(1, 5000, 44100)
  const tone = context.createOscillator()
  tone.type = 'triangle'
  tone.frequency.value = 1000
  const compressor = context.createDynamicsCompressor()
  tone.connect(compressor).connect(context.destination)
  tone.start()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<null>(resolve => {
      timer = setTimeout(() => resolve(null), 800)
    })
    const buffer = await Promise.race([context.startRendering(), timeout])
    if (!buffer) return null
    const tail = buffer.getChannelData(0).subarray(4500, 5000)
    const sum = tail.reduce((total, x) => total + Math.abs(x), 0)
    return Number.isFinite(sum) && sum > 0 ? sum.toFixed(3) : null
  } finally {
    clearTimeout(timer)
    tone.disconnect()
    compressor.disconnect()
  }
}

function intlSignal() {
  const date = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions()
  return [date.timeZone, date.locale, date.calendar, date.numberingSystem,
    date.hourCycle, new Intl.NumberFormat().format(1234567.891)]
}

function navigatorSignal() {
  const nav = navigator as Navigator & { deviceMemory?: number }
  const values = [nav.hardwareConcurrency, nav.deviceMemory, nav.language]
  return values.some(Boolean) ? values : null
}

const probes = {
  canvas: canvasSignal, webgl: webglSignal, audio: audioSignal,
  intl: intlSignal, navigator: navigatorSignal,
} satisfies Record<Signal, () => unknown>

/** Compute a local, origin- and namespace-scoped hint. Never use as proof of identity. */
export async function getGuestFingerprint({ scope }: FingerprintOptions = {}): Promise<FingerprintResult> {
  if (scope !== undefined && (typeof scope !== 'string' || !scope.trim())) {
    throw new TypeError('scope must be a non-empty string')
  }
  if (typeof window === 'undefined' || !window.origin || window.origin === 'null') {
    return { version: 1, status: 'unavailable', visitorId: null, reason: 'environment' }
  }
  if (!globalThis.crypto?.subtle || typeof TextEncoder === 'undefined') {
    return { version: 1, status: 'unavailable', visitorId: null, reason: 'crypto' }
  }

  // Preserve the same order regardless of asynchronous completion or probe failures.
  const names = Object.keys(probes) as Signal[]
  const values = await Promise.all(names.map(async name => {
    try { return await probes[name]() }
    catch { return null }
  }))
  const missing = names.filter((_, i) => values[i] === null)
  // Locale and hardware settings alone frequently coincide across visitors.
  if (names.length - missing.length < 2 ||
      (missing.includes('canvas') && missing.includes('webgl') && missing.includes('audio'))) {
    return { version: 1, status: 'unavailable', visitorId: null, reason: 'signals' }
  }

  const input = JSON.stringify(['client-fingerprint', 1, window.origin, scope ?? null, values])
  try {
    const visitorId = await digest(new TextEncoder().encode(input).buffer)
    return { version: 1, status: missing.length ? 'partial' : 'complete', visitorId, missing }
  } catch {
    return { version: 1, status: 'unavailable', visitorId: null, reason: 'crypto' }
  }
}
