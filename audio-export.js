/*!
 * OpenBook · exportSpeech — voz a WAV, 100 % local
 *
 * API
 *   window.exportSpeech({ chunks, lang, rate, signal, onProgress }) -> Promise<Blob>
 *   - chunks: array de strings; cada fragmento con texto se sintetiza por separado.
 *   - lang: BCP-47. Base: es, en, fr, de, it, pt. Región opcional:
 *       es-ES -> es; es-419 / es-MX / es-US... -> es-la
 *       en-US / en-CA -> en-us; en-GB / en-AU... -> en
 *       pt-BR -> pt; pt-PT -> pt-pt
 *   - rate: número 0.6–2 (factor sobre 175 palabras/min). Por defecto 1.
 *   - signal: AbortSignal opcional. Aborta entre fragmentos (y tras cada síntesis).
 *   - onProgress(done, total, seconds): tiempo acumulado de audio tras cada fragmento.
 *
 * REQUISITOS
 *   - Navegador con Promise, Blob, async/await y <script> clásico.
 *   - Carpetas audio-export.js y vendor/mespeak/ juntas. Funciona en file:// y http(s).
 *     Si mueves el vendor, define window.__openbookMespeakBase antes de cargar este archivo.
 *   - No usa fetch/XHR, CDN, Worker, AudioContext ni build. Los assets se cargan
 *     con etiquetas <script> la primera vez (motor ~1,5 MB; voz 8–115 KB).
 *   - El motor es meSpeak 2.0.7 / eSpeak. Su licencia es GPLv3: ver
 *     vendor/mespeak/LICENSE.txt y vendor/mespeak/NOTICE.md. Distribuir este
 *     conjunto con OpenBook hace que la distribución combinada quede bajo GPLv3.
 *
 * LÍMITES (para proteger la memoria del navegador; se aborta con error claro)
 *   - 400 fragmentos como máximo.
 *   - 150.000 caracteres en total; 20.000 por fragmento.
 *   - 128 MiB de PCM de salida (≈50 min a 1x, ≈84 min a 0.6x; 22050 Hz, mono, 16 bits).
 *   - El motor Emscripten reserva ~50 MiB de heap; el Blob de salida va aparte.
 *   - El motor se reinicia solo cada 80 síntesis (workaround interno de eSpeak).
 *
 * La salida es un WAV PCM estándar (RIFF/WAVE). El Blob se construye por partes
 * para no duplicar todo el audio en un único ArrayBuffer.
 */
(() => {
  'use strict'

  const MAX_CHUNKS = 400
  const MAX_TOTAL_CHARS = 150000
  const MAX_CHUNK_CHARS = 20000
  const MAX_PCM_BYTES = 128 * 1024 * 1024
  const BASE_SPEED = 175
  const MIN_SPEED = 80
  const MAX_SPEED = 450
  const PCM_MIME = 'audio/wav'

  const SCRIPT_SRC = (document.currentScript && document.currentScript.src) || ''
  const MESPEAK_BASE = (() => {
    const override = window.__openbookMespeakBase
    if (override) return String(override).replace(/\/?$/, '/')
    if (SCRIPT_SRC) {
      return SCRIPT_SRC.replace(/[?#].*$/, '').replace(/[^/]*$/, '') + 'vendor/mespeak/'
    }
    try {
      return new URL('vendor/mespeak/', document.baseURI).href
    } catch (e) {
      return 'vendor/mespeak/'
    }
  })()

  const LATAM = {
    '419': 1, MX: 1, US: 1, AR: 1, BO: 1, CL: 1, CO: 1, CR: 1, CU: 1, DO: 1,
    EC: 1, GT: 1, HN: 1, NI: 1, PA: 1, PY: 1, PE: 1, PR: 1, SV: 1, UY: 1, VE: 1
  }
  const PORTUGAL = { PT: 1, AO: 1, MZ: 1, CV: 1, GW: 1, ST: 1, TL: 1, MO: 1 }

  const VOICES = {
    es: { file: 'es.js', label: 'español (España)' },
    'es-la': { file: 'es-la.js', label: 'español (Latinoamérica)' },
    en: { file: 'en.js', label: 'inglés (británico)' },
    'en-us': { file: 'en-us.js', label: 'inglés (EE. UU.)' },
    fr: { file: 'fr.js', label: 'francés' },
    de: { file: 'de.js', label: 'alemán' },
    it: { file: 'it.js', label: 'italiano' },
    pt: { file: 'pt.js', label: 'portugués (Brasil)' },
    'pt-pt': { file: 'pt-pt.js', label: 'portugués (Portugal)' }
  }

  const scriptLoads = new Map()
  const voiceLoads = new Map()
  let coreLoad = null
  let queue = Promise.resolve()

  function abortError() {
    if (typeof DOMException === 'function') {
      try { return new DOMException('Exportación de audio cancelada.', 'AbortError') } catch (e) {}
    }
    const error = new Error('Exportación de audio cancelada.')
    error.name = 'AbortError'
    return error
  }

  function checkAbort(signal) {
    if (signal && signal.aborted) throw abortError()
  }

  function loadScript(url, what) {
    if (scriptLoads.has(url)) return scriptLoads.get(url)
    const promise = new Promise((resolve, reject) => {
      if (typeof document === 'undefined') {
        reject(new Error(`exportSpeech: no hay document para cargar ${what}.`))
        return
      }
      const script = document.createElement('script')
      let settled = false
      const finish = (error) => {
        if (settled) return
        settled = true
        script.onload = null
        script.onerror = null
        if (script.parentNode) script.parentNode.removeChild(script)
        if (error) reject(error)
        else resolve()
      }
      script.async = true
      script.charset = 'utf-8'
      script.src = url
      script.onload = () => finish(null)
      script.onerror = () => finish(new Error(
        `exportSpeech: no se pudo cargar ${what} (${url}). ` +
        'Comprueba que vendor/mespeak/ está junto a audio-export.js y que el navegador permite scripts locales.'
      ))
      ;(document.head || document.documentElement).appendChild(script)
    })
    scriptLoads.set(url, promise)
    promise.catch(() => { scriptLoads.delete(url) })
    return promise
  }

  function ensureCore() {
    if (coreLoad) return coreLoad
    const load = window.meSpeakCore
      ? Promise.resolve()
      : loadScript(MESPEAK_BASE + 'mespeak-core.js', 'el motor meSpeak')
    coreLoad = load.then(() => {
      const core = window.meSpeakCore
      if (!core || typeof core.speak !== 'function') {
        throw new Error(
          'exportSpeech: el motor meSpeak no se inicializó. ' +
          'Comprueba que vendor/mespeak/mespeak-core.js es accesible.'
        )
      }
      if (typeof core.loadVoiceData !== 'function') {
        throw new Error(
          'exportSpeech: window.meSpeakCore no es el core incluido en vendor/mespeak ' +
          '(falta loadVoiceData). Retira otros scripts de meSpeak de la página.'
        )
      }
      return core
    })
    coreLoad.catch(() => { coreLoad = null })
    return coreLoad
  }

  function ensureVoice(spec) {
    const existing = voiceLoads.get(spec.key)
    if (existing) return existing
    const promise = ensureCore()
      .then(() => loadScript(MESPEAK_BASE + 'voices/' + spec.file, `la voz ${spec.label}`))
      .then(() => {
        const registry = window.__openbookMespeakVoices
        const data = registry && registry[spec.key]
        if (!data || typeof data.voice_id !== 'string') {
          throw new Error(
            `exportSpeech: el módulo de voz ${spec.file} no contiene la voz "${spec.key}". ` +
            'Vuelve a copiar vendor/mespeak/voices/.'
          )
        }
        const core = window.meSpeakCore
        try {
          core.loadVoiceData(data)
        } catch (e) {
          throw new Error(
            `exportSpeech: no se pudo inicializar la voz ${spec.label} ` +
            `(${e && e.message ? e.message : String(e)}).`
          )
        }
        return data.voice_id
      })
    voiceLoads.set(spec.key, promise)
    promise.catch(() => {
      if (voiceLoads.get(spec.key) === promise) voiceLoads.delete(spec.key)
    })
    return promise
  }

  function resolveLanguage(raw) {
    if (raw === undefined || raw === null || raw === '') {
      throw new RangeError('exportSpeech: falta lang (es, en, fr, de, it o pt, con región opcional).')
    }
    if (typeof raw !== 'string') {
      throw new TypeError('exportSpeech: lang debe ser una cadena BCP-47.')
    }
    const lang = raw.trim().toLowerCase().replace(/_/g, '-')
    const parts = lang.split('-')
    const base = parts[0]
    let region = ''
    for (let i = 1; i < parts.length; i++) {
      if (/^[a-z]{2}$/.test(parts[i]) || /^\d{3}$/.test(parts[i])) {
        region = parts[i].toUpperCase()
        break
      }
    }
    let key
    if (base === 'es') key = region && LATAM[region] ? 'es-la' : 'es'
    else if (base === 'en') key = !region || region === 'US' || region === 'CA' ? 'en-us' : 'en'
    else if (base === 'pt') key = PORTUGAL[region] ? 'pt-pt' : 'pt'
    else if (base === 'fr' || base === 'de' || base === 'it') key = base
    else {
      throw new RangeError(
        `exportSpeech: idioma no soportado "${raw}". Usa es, en, fr, de, it o pt, ` +
        'con región opcional (p. ej. es-419, en-GB, pt-PT).'
      )
    }
    return { key, file: VOICES[key].file, label: VOICES[key].label }
  }

  function resolveRate(value) {
    if (value === undefined || value === null) value = 1
    const rate = Number(value)
    if (!isFinite(rate) || rate < 0.6 || rate > 2) {
      throw new RangeError('exportSpeech: rate debe ser un número entre 0.6 y 2.')
    }
    const speed = Math.round(BASE_SPEED * rate)
    return Math.max(MIN_SPEED, Math.min(MAX_SPEED, speed))
  }

  function validateChunks(chunks) {
    if (!Array.isArray(chunks)) {
      throw new TypeError('exportSpeech: chunks debe ser un array de strings.')
    }
    if (!chunks.length) {
      throw new RangeError('exportSpeech: chunks está vacío; no hay nada que sintetizar.')
    }
    if (chunks.length > MAX_CHUNKS) {
      throw new RangeError(
        `exportSpeech: ${chunks.length} fragmentos superan el máximo de ${MAX_CHUNKS}. ` +
        'Une fragmentos cortos o divide la exportación.'
      )
    }
    let totalChars = 0
    let hasText = false
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i]
      if (typeof chunk !== 'string') {
        throw new TypeError(`exportSpeech: el fragmento ${i + 1} no es una cadena.`)
      }
      if (chunk.length > MAX_CHUNK_CHARS) {
        throw new RangeError(
          `exportSpeech: el fragmento ${i + 1} tiene ${chunk.length} caracteres; ` +
          `el máximo por fragmento es ${MAX_CHUNK_CHARS}. Divídelo.`
        )
      }
      totalChars += chunk.length
      if (!hasText && /\S/.test(chunk)) hasText = true
    }
    if (totalChars > MAX_TOTAL_CHARS) {
      throw new RangeError(
        `exportSpeech: el texto tiene ${totalChars} caracteres y el límite es ${MAX_TOTAL_CHARS}. ` +
        'Divide el texto en varias exportaciones.'
      )
    }
    if (!hasText) {
      throw new RangeError('exportSpeech: no hay texto que sintetizar; todos los fragmentos están vacíos.')
    }
  }

  function synth(core, text, voiceId, speed) {
    // eSpeak interpreta como opción cualquier argumento que empiece por "-".
    // Un espacio inicial evita que un fragmento como "-Hola" se pierda.
    const input = text.charAt(0) === '-' ? ' ' + text : text
    return core.speak([
      '-w', 'wav.wav',
      '-a', '100',
      '-g', '0',
      '-p', '50',
      '-s', String(speed),
      '-b', '1',
      '-v', voiceId,
      '--path=/espeak',
      input
    ])
  }

  function tag(bytes, offset) {
    return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3])
  }

  function u16(bytes, offset) {
    return bytes[offset] | (bytes[offset + 1] << 8)
  }

  function u32(bytes, offset) {
    return (
      bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)
    ) >>> 0
  }

  function parseWav(source) {
    let bytes
    if (source instanceof ArrayBuffer) bytes = new Uint8Array(source)
    else if (ArrayBuffer.isView(source)) bytes = new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
    else throw new Error('formato de retorno desconocido.')

    if (bytes.length < 44 || tag(bytes, 0) !== 'RIFF' || tag(bytes, 8) !== 'WAVE') {
      throw new Error('no es un WAV RIFF/WAVE válido.')
    }

    let format = null
    let dataOffset = -1
    let dataSize = -1
    let offset = 12

    while (offset + 8 <= bytes.length) {
      const id = tag(bytes, offset)
      let size = u32(bytes, offset + 4)
      const body = offset + 8
      const available = bytes.length - body
      if (size > available) {
        if (id !== 'data') break
        size = available
      }
      if (id === 'fmt ') {
        if (size < 16) throw new Error('el bloque fmt es demasiado corto.')
        format = {
          audioFormat: u16(bytes, body),
          channels: u16(bytes, body + 2),
          sampleRate: u32(bytes, body + 4),
          byteRate: u32(bytes, body + 8),
          blockAlign: u16(bytes, body + 12),
          bitsPerSample: u16(bytes, body + 14)
        }
      } else if (id === 'data') {
        dataOffset = body
        dataSize = size
        if (format) break
      }
      offset = body + size + (size & 1)
    }

    if (!format || dataOffset < 0 || dataSize < 0) {
      throw new Error('faltan los bloques fmt o data.')
    }
    if (format.audioFormat !== 1) {
      throw new Error('el WAV no es PCM lineal (formato ' + format.audioFormat + ').')
    }
    if (!format.channels || !format.sampleRate || !format.blockAlign) {
      throw new Error('el bloque fmt tiene valores no válidos.')
    }
    if ([8, 16, 24, 32].indexOf(format.bitsPerSample) === -1) {
      throw new Error('profundidad de bits no soportada: ' + format.bitsPerSample + '.')
    }
    if (dataSize % format.blockAlign) dataSize -= dataSize % format.blockAlign
    if (dataSize < 0) throw new Error('el WAV declara un tamaño de datos no válido.')

    return {
      format,
      pcm: bytes.subarray(dataOffset, dataOffset + dataSize)
    }
  }

  function sameFormat(a, b) {
    return a.audioFormat === b.audioFormat &&
      a.channels === b.channels &&
      a.sampleRate === b.sampleRate &&
      a.byteRate === b.byteRate &&
      a.blockAlign === b.blockAlign &&
      a.bitsPerSample === b.bitsPerSample
  }

  function wavHeader(format, dataSize) {
    const header = new ArrayBuffer(44)
    const bytes = new Uint8Array(header)
    const view = new DataView(header)
    const ascii = (offset, text) => {
      for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i)
    }
    ascii(0, 'RIFF')
    view.setUint32(4, 36 + dataSize, true)
    ascii(8, 'WAVE')
    ascii(12, 'fmt ')
    view.setUint32(16, 16, true)
    view.setUint16(20, format.audioFormat, true)
    view.setUint16(22, format.channels, true)
    view.setUint32(24, format.sampleRate, true)
    view.setUint32(28, format.byteRate, true)
    view.setUint16(32, format.blockAlign, true)
    view.setUint16(34, format.bitsPerSample, true)
    ascii(36, 'data')
    view.setUint32(40, dataSize, true)
    return header
  }

  function mib(bytes) {
    return (bytes / (1024 * 1024)).toFixed(1) + ' MiB'
  }

  function makeBlob(parts, type, what) {
    try {
      return type ? new Blob(parts, { type }) : new Blob(parts)
    } catch (e) {
      throw new Error(
        `exportSpeech: el navegador no pudo crear ${what} ` +
        `(${e && e.message ? e.message : String(e)}). Reduce el texto o divídelo.`
      )
    }
  }

  function yieldToUI() {
    if (document.visibilityState === 'hidden') return Promise.resolve()
    return new Promise(resolve => setTimeout(resolve, 0))
  }

  async function runExport({ chunks, lang, rate, signal, onProgress } = {}) {
    validateChunks(chunks)
    const list = chunks.slice()
    const spec = resolveLanguage(lang)
    const speed = resolveRate(rate)
    if (onProgress !== undefined && onProgress !== null && typeof onProgress !== 'function') {
      throw new TypeError('exportSpeech: onProgress debe ser una función.')
    }
    checkAbort(signal)

    const core = await ensureCore()
    checkAbort(signal)
    const voiceId = await ensureVoice(spec)
    checkAbort(signal)

    const parts = []
    let format = null
    let totalPcm = 0
    const total = list.length

    for (let i = 0; i < total; i++) {
      checkAbort(signal)
      const text = list[i]
      if (/\S/.test(text)) {
        let wav
        try {
          wav = synth(core, text, voiceId, speed)
        } catch (e) {
          throw new Error(
            `exportSpeech: falló la síntesis del fragmento ${i + 1}: ` +
            (e && e.message ? e.message : String(e))
          )
        }
        checkAbort(signal)
        let parsed
        try {
          parsed = parseWav(wav)
        } catch (e) {
          throw new Error(
            `exportSpeech: el motor devolvió un WAV no válido en el fragmento ${i + 1}: ` +
            (e && e.message ? e.message : String(e))
          )
        }
        const bytes = parsed.pcm.byteLength
        if (bytes > 0) {
          if (!format) format = parsed.format
          else if (!sameFormat(format, parsed.format)) {
            throw new Error(
              `exportSpeech: formato WAV inconsistente en el fragmento ${i + 1}. ` +
              'No se puede concatenar el audio.'
            )
          }
          if (totalPcm + bytes > MAX_PCM_BYTES) {
            throw new RangeError(
              `exportSpeech: el audio generado supera el límite de ${mib(MAX_PCM_BYTES)} ` +
              `(${mib(totalPcm + bytes)} necesarios). Reduce el texto o divídelo en varias exportaciones.`
            )
          }
          parts.push(makeBlob([parsed.pcm], '', `el bloque de audio del fragmento ${i + 1}`))
          totalPcm += bytes
        }
      }
      if (typeof onProgress === 'function') onProgress(i + 1, total, format ? totalPcm / format.byteRate : 0)
      await yieldToUI()
    }

    if (!format || !parts.length || totalPcm <= 0) {
      throw new Error('exportSpeech: el motor no generó audio para los fragmentos dados.')
    }
    checkAbort(signal)
    if (totalPcm > 0xffffffff - 36) {
      throw new RangeError('exportSpeech: el WAV supera el tamaño máximo de 4 GiB.')
    }
    return makeBlob([wavHeader(format, totalPcm), ...parts], PCM_MIME, 'el WAV final')
  }

  const exportSpeech = async ({ chunks, lang, rate, signal, onProgress } = {}) => {
    if (signal && signal.aborted) throw abortError()
    const run = queue.then(() => runExport({ chunks, lang, rate, signal, onProgress }))
    queue = run.then(() => undefined, () => undefined)
    return run
  }

  window.exportSpeech = exportSpeech
})()
