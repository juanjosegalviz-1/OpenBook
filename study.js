/* Buscar y traducir dentro del editor de notas. */
(() => {
  'use strict'

  const LANGUAGES = [
    ['en', 'Inglés'], ['es', 'Español'], ['fr', 'Francés'], ['de', 'Alemán'],
    ['it', 'Italiano'], ['pt', 'Portugués'], ['nl', 'Neerlandés'], ['sv', 'Sueco'],
    ['da', 'Danés'], ['no', 'Noruego'], ['fi', 'Finés'], ['pl', 'Polaco'],
    ['cs', 'Checo'], ['sk', 'Eslovaco'], ['hu', 'Húngaro'], ['ro', 'Rumano'],
    ['bg', 'Búlgaro'], ['el', 'Griego'], ['tr', 'Turco'], ['ru', 'Ruso'],
    ['uk', 'Ucraniano'], ['ar', 'Árabe'], ['he', 'Hebreo'], ['fa', 'Persa'],
    ['hi', 'Hindi'], ['bn', 'Bengalí'], ['ta', 'Tamil'], ['ur', 'Urdu'],
    ['ja', 'Japonés'], ['ko', 'Coreano'], ['zh', 'Chino simplificado'],
    ['zh-Hant', 'Chino tradicional'], ['vi', 'Vietnamita'], ['th', 'Tailandés'],
    ['id', 'Indonesio'], ['ms', 'Malayo'], ['fil', 'Filipino'], ['sw', 'Suajili']
  ]
  const NAMES = new Map(LANGUAGES)
  const SPEECH_LOCALES = {
    en: 'en-US', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', pt: 'pt-BR',
    nl: 'nl-NL', sv: 'sv-SE', da: 'da-DK', no: 'nb-NO', fi: 'fi-FI', pl: 'pl-PL',
    cs: 'cs-CZ', sk: 'sk-SK', hu: 'hu-HU', ro: 'ro-RO', bg: 'bg-BG', el: 'el-GR',
    tr: 'tr-TR', ru: 'ru-RU', uk: 'uk-UA', ar: 'ar-SA', he: 'he-IL', fa: 'fa-IR',
    hi: 'hi-IN', bn: 'bn-IN', ta: 'ta-IN', ur: 'ur-PK', ja: 'ja-JP', ko: 'ko-KR',
    zh: 'zh-CN', 'zh-Hant': 'zh-TW', vi: 'vi-VN', th: 'th-TH', id: 'id-ID',
    ms: 'ms-MY', fil: 'fil-PH', sw: 'sw-KE'
  }
  const MAX_CHUNK = 1200
  const MAX_RESULTS = 400
  const MAX_SELECTION_CACHE = 30
  const MAX_SPEECH = 220

  const languageName = code => NAMES.get(code) || String(code || '').toUpperCase()
  const pairKey = (source, target) => `${source}>${target}`
  const fold = value => String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

  function normalizeCode(code) {
    if (!code) return ''
    const raw = String(code).replace('_', '-')
    if (NAMES.has(raw)) return raw
    const lower = raw.toLowerCase()
    if (lower === 'und') return ''
    if (lower === 'zh-hant' || lower === 'zh-tw' || lower === 'zh-hk') return 'zh-Hant'
    if (NAMES.has(lower)) return lower
    const base = lower.split('-')[0]
    return base === 'und' ? '' : base
  }

  function validLanguage(code) {
    return typeof code === 'string' && /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/.test(code)
  }

  function abortError() {
    try { return new DOMException('La operación se canceló.', 'AbortError') }
    catch { const error = new Error('La operación se canceló.'); error.name = 'AbortError'; return error }
  }

  function isAbort(error) {
    return !!error && (error.name === 'AbortError' || /abort/i.test(String(error.message || '')))
  }

  function throwIfAborted(signal) {
    if (signal && signal.aborted) throw abortError()
  }

  function humanError(error) {
    return String((error && error.message) || error || 'No se pudo completar la operación.')
  }

  function formatSeconds(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return ''
    if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`
    const minutes = Math.floor(seconds / 60)
    const rest = Math.round(seconds % 60)
    return `${minutes} min${rest ? ` ${rest} s` : ''}`
  }

  function splitLine(line) {
    const parts = []
    let rest = line
    while (rest.length > MAX_CHUNK) {
      let cut = Math.max(
        rest.lastIndexOf('. ', MAX_CHUNK),
        rest.lastIndexOf('? ', MAX_CHUNK),
        rest.lastIndexOf('! ', MAX_CHUNK),
        rest.lastIndexOf('; ', MAX_CHUNK)
      )
      if (cut < MAX_CHUNK * 0.45) cut = rest.lastIndexOf(' ', MAX_CHUNK)
      if (cut < MAX_CHUNK * 0.45) cut = MAX_CHUNK - 1
      parts.push(rest.slice(0, cut + 1))
      rest = rest.slice(cut + 1).trimStart()
    }
    if (rest) parts.push(rest)
    return parts
  }

  function splitForTranslation(text) {
    const clean = String(text || '').replace(/\r\n?/g, '\n')
      .replace(/[ \t]+\n/g, '\n').trim()
    if (!clean) return []
    const chunks = []
    let buffer = ''
    const flush = () => {
      if (buffer.trim()) chunks.push(buffer.trim())
      buffer = ''
    }
    for (const rawLine of clean.split('\n')) {
      const line = rawLine.trimEnd()
      if (!line) {
        if (buffer) buffer += '\n'
        continue
      }
      for (const piece of (line.length > MAX_CHUNK ? splitLine(line) : [line])) {
        if (buffer && buffer.length + piece.length + 1 > MAX_CHUNK) flush()
        buffer += (buffer ? '\n' : '') + piece
      }
    }
    flush()
    return chunks
  }

  function splitForSpeech(text) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim()
    if (!clean) return []
    const sentences = clean.match(/[^.!?…]+[.!?…]+[»”"']?|[^.!?…]+$/g) || [clean]
    const chunks = []
    let buffer = ''
    const flush = () => {
      if (buffer.trim()) chunks.push(buffer.trim())
      buffer = ''
    }
    for (const raw of sentences) {
      let sentence = raw.trim()
      while (sentence.length > MAX_SPEECH) {
        let cut = sentence.lastIndexOf(' ', MAX_SPEECH)
        if (cut < MAX_SPEECH * 0.45) cut = MAX_SPEECH - 1
        const part = sentence.slice(0, cut + 1).trim()
        if (part) chunks.push(part)
        sentence = sentence.slice(cut + 1).trimStart()
      }
      if (!sentence) continue
      if (buffer && buffer.length + sentence.length + 1 > MAX_SPEECH) flush()
      buffer += (buffer ? ' ' : '') + sentence
    }
    flush()
    return chunks
  }

  function contentToText(value) {
    if (typeof value === 'string') return value
    if (value && Array.isArray(value.items)) {
      let out = ''
      for (const item of value.items) {
        if (!item || typeof item.str !== 'string') continue
        out += item.str
        if (item.hasEOL) out += '\n'
        else if (item.str && !/\s$/.test(item.str)) out += ' '
      }
      return out.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').trim()
    }
    return value == null ? '' : String(value)
  }

  window.createStudy = function createStudy(options) {
    const opts = options || {}
    const studio = typeof opts.studio === 'string'
      ? document.querySelector(opts.studio)
      : opts.studio
    if (!studio) throw new Error('createStudy: no se encontró el contenedor del estudio.')
    if (studio.__studyInstance && typeof studio.__studyInstance.destroy === 'function') {
      try { studio.__studyInstance.destroy() } catch {}
    }

    const doc = opts.doc || null
    const data = opts.data && typeof opts.data === 'object' ? opts.data : {}
    const save = typeof opts.save === 'function' ? opts.save : null
    const jump = typeof opts.jump === 'function' ? opts.jump : null
    const getText = typeof opts.getText === 'function' ? opts.getText : null
    const notify = typeof opts.notify === 'function' ? opts.notify : () => {}

    let destroyed = false
    let root = null
    let refs = null
    let pageReads = new Map()
    let readerId = 0
    let saveWarned = false
    let api = null
    let returnFocus = null
    let bookBar = null
    let bookView = 'translated'
    let bookPair = ''
    let skipFrom = 0
    const sheets = new Map()
    const pageReady = new EventTarget()

    // La voz comparte la cola y la caché de la hoja, incluso al saltar de página.
    async function spokenPage(page, pair, signal) {
      const text = getCachedPage(pair, page)
      if (text !== null) return text
      signal?.throwIfAborted()
      const job = state.job
      if (job?.kind !== 'document' || job.controller.signal.aborted) {
        throw Error('Pulsa Reanudar para traducir la siguiente página.')
      }
      job.requested = page
      return new Promise((resolve, reject) => {
        function finish() {
          const value = getCachedPage(pair, page)
          if (value === null && state.job === job && !signal?.aborted && !destroyed) return
          pageReady.removeEventListener('change', finish)
          signal?.removeEventListener('abort', finish)
          if (value === null) reject(Error('La traducción se detuvo antes de llegar a esta página.'))
          else resolve(value)
        }
        pageReady.addEventListener('change', finish)
        signal?.addEventListener('abort', finish, {once:true})
      })
    }

    const store = ensureTranslationStore()
    const saved = savedPair()
    let initialSource = saved ? saved.source : window.bookTranslator ? 'en' : ''
    let initialTarget = saved ? saved.target : 'es'
    if (!NAMES.has(initialTarget)) initialTarget = 'es'
    if (initialSource && initialSource === initialTarget) {
      initialTarget = initialSource === 'en' ? 'es' : 'en'
    }

    const state = {
      tab: 'search',
      view: 'original',
      page: clampPage(data.lastPage),
      selectionText: '',
      selectionTranslation: '',
      selectionPair: '',
      selectionTriedFor: '',
      selectionSource: '',
      documentSource: '',
      running: false,
      job: null,
      afterJobAuto: false,
      statusText: '',
      error: '',
      saveIssue: false,
      search: {
        running: false,
        token: 0,
        query: '',
        done: false,
        results: [],
        summary: '',
        scanned: 0,
        nonEmpty: 0,
        readErrors: 0,
        totalMatches: 0,
        truncated: 0
      },
      speech: {
        active: false,
        paused: false,
        id: 0,
        queue: [],
        index: 0,
        utterance: null
      }
    }

    function totalPages() {
      const total = Number(doc && doc.numPages)
      return Number.isFinite(total) && total > 0 ? Math.floor(total) : 0
    }

    function clampPage(value) {
      const total = totalPages()
      const number = Math.round(Number(value))
      if (!total) return 1
      if (!Number.isFinite(number)) return 1
      return Math.min(total, Math.max(1, number))
    }

    function lastPdfPage() {
      const number = Math.round(Number(data.lastPage))
      return Number.isFinite(number) && number > 0 ? number : 0
    }

    function ensureTranslationStore() {
      if (!data.translations || typeof data.translations !== 'object' || Array.isArray(data.translations)) {
        data.translations = {}
      }
      const value = data.translations
      if (!value.pages || typeof value.pages !== 'object' || Array.isArray(value.pages)) value.pages = {}
      if (!value.selections || typeof value.selections !== 'object' || Array.isArray(value.selections)) value.selections = {}
      value.version = 1
      return value
    }

    function savedPair() {
      const last = store.last
      if (!last || !validLanguage(last.source) || !validLanguage(last.target)) return null
      if (last.source === last.target) return null
      return { source: last.source, target: last.target }
    }

    function pagesFor(pair) {
      let pages = store.pages[pair]
      if (!pages || typeof pages !== 'object' || Array.isArray(pages)) {
        pages = {}
        store.pages[pair] = pages
      }
      return pages
    }

    function hasCachedPage(pair, page) {
      return Object.prototype.hasOwnProperty.call(pagesFor(pair), String(page))
    }

    function getCachedPage(pair, page) {
      if (!pair) return null
      const value = pagesFor(pair)[String(page)]
      return typeof value === 'string' ? value : null
    }

    function countCached(pair) {
      if (!pair) return 0
      const total = totalPages()
      let count = 0
      for (let page = 1; page <= total; page++) {
        if (hasCachedPage(pair, page)) count++
      }
      return count
    }

    function getSelectionKey(pair, text) {
      let hash = 2166136261
      const value = `${pair}\u0000${text}`
      for (let index = 0; index < value.length; index++) {
        hash ^= value.charCodeAt(index)
        hash = Math.imul(hash, 16777619)
      }
      return `${pair}:${text.length}:${(hash >>> 0).toString(36)}`
    }

    function getSelectionCache(pair, text) {
      if (!pair || !text) return ''
      const entry = store.selections[getSelectionKey(pair, text)]
      return entry && typeof entry.text === 'string' ? entry.text : ''
    }

    function putSelectionCache(pair, text, translated) {
      store.selections[getSelectionKey(pair, text)] = { text: translated, at: Date.now() }
      const entries = Object.entries(store.selections)
      if (entries.length <= MAX_SELECTION_CACHE) return
      entries.sort((a, b) => Number((b[1] && b[1].at) || 0) - Number((a[1] && a[1].at) || 0))
      for (const entry of entries.slice(MAX_SELECTION_CACHE)) delete store.selections[entry[0]]
    }

    async function persist() {
      if (!save) return
      store.updated = Date.now()
      try {
        const result = await save()
        if (result === false) throw new Error('No se pudo guardar.')
        state.saveIssue = false
      } catch {
        state.saveIssue = true
        if (!saveWarned) {
          saveWarned = true
          notify('No se pudo guardar la traducción. Revisa el espacio disponible.')
        }
      }
    }

    function hasDetector() {
      return !!(window.LanguageDetector && typeof window.LanguageDetector.create === 'function')
    }

    async function detectLanguage(text, signal) {
      const Detector = window.LanguageDetector
      if (!Detector || typeof Detector.create !== 'function') return ''
      if (!String(text || '').trim()) return ''
      try {
        if (typeof Detector.availability === 'function') {
          const availability = await Detector.availability()
          if (availability === 'unavailable') return ''
        }
        throwIfAborted(signal)
        const detector = await Detector.create({ signal })
        try {
          throwIfAborted(signal)
          const results = await detector.detect(String(text).slice(0, 3000))
          const best = Array.isArray(results) ? results[0] : null
          return best ? normalizeCode(best.detectedLanguage) : ''
        } finally {
          try { detector.destroy() } catch {}
        }
      } catch (error) {
        if (isAbort(error)) throw error
        return ''
      }
    }

    async function readPage(page) {
      const num = Math.round(Number(page))
      if (!Number.isFinite(num) || num < 1 || (totalPages() && num > totalPages())) return ''
      if (pageReads.has(num)) {
        return pageReads.get(num)
      }
      const task = (async () => {
        let value = ''
        if (getText) {
          value = await getText(num)
        } else if (doc && typeof doc.getPage === 'function') {
          const pdfPage = await doc.getPage(num)
          try {
            const content = await pdfPage.getTextContent({ includeMarkedContent: false })
            value = contentToText(content)
          } finally {
            try { pdfPage.cleanup() } catch {}
          }
        }
        return contentToText(value)
      })()
      pageReads.set(num, task)
      try {
        const text = await task
        if (text.trim()) pageReads.set(num, text)
        else pageReads.delete(num)
        return text
      } catch (error) {
        pageReads.delete(num)
        throw error
      }
    }

    function ensureOption(select, code) {
      if (!code) return
      if ([...select.options].some(option => option.value === code)) return
      const option = document.createElement('option')
      option.value = code
      option.textContent = languageName(code)
      select.append(option)
    }

    function fillLanguageSelects() {
      refs.source.append(new Option('Detectar automáticamente', ''))
      for (const [code, name] of LANGUAGES) refs.source.append(new Option(name, code))
      for (const [code, name] of LANGUAGES) refs.target.append(new Option(name, code))
      ensureOption(refs.source, initialSource)
      ensureOption(refs.target, initialTarget)
      refs.source.value = initialSource
      refs.target.value = initialTarget
    }

    function currentSource() {
      if (!refs) return initialSource
      if (refs.source.value) return refs.source.value
      return state.selectionText ? state.selectionSource : state.documentSource
    }

    function currentTarget() {
      return refs ? refs.target.value : initialTarget
    }

    function currentPair() {
      const source = currentSource()
      const target = currentTarget()
      return source && target ? pairKey(source, target) : ''
    }

    function translatedForCurrent() {
      if (state.selectionText) {
        const pair = currentPair()
        if (!pair) return ''
        if (state.selectionPair === pair && state.selectionTranslation) return state.selectionTranslation
        const cached = getSelectionCache(pair, state.selectionText)
        if (cached) {
          state.selectionTranslation = cached
          state.selectionPair = pair
        }
        return cached
      }
      const pair = currentPair()
      return pair ? (getCachedPage(pair, state.page) || '') : ''
    }

    function ensurePanel() {
      if (destroyed) return false
      if (root && root.isConnected) return true
      root = null
      refs = null
      studio.querySelectorAll('.study-panel').forEach(node => node.remove())
      root = document.createElement('aside')
      root.className = 'study-panel'
      root.id = 'studyPanel'
      root.hidden = true
      root.tabIndex = -1
      root.setAttribute('role', 'region')
      root.setAttribute('aria-label', 'Buscar y traducir')
      root.innerHTML = `
        <header class="study-head">
          <div class="study-heading">
            <strong>Estudiar</strong>
            <span class="study-meta" id="studyMeta"></span>
          </div>
          <button type="button" class="study-icon" id="studyClose" title="Cerrar panel" aria-label="Cerrar panel">×</button>
        </header>
        <div class="study-tabs" role="tablist" aria-label="Herramientas de estudio">
          <button type="button" role="tab" id="studyTabSearch" aria-controls="studySearchPane" aria-selected="true">Buscar</button>
          <button type="button" role="tab" id="studyTabTranslate" aria-controls="studyTranslatePane" aria-selected="false">Traducir</button>
        </div>
        <div class="study-body">
          <section class="study-pane" id="studySearchPane" role="tabpanel" aria-labelledby="studyTabSearch">
            <form class="study-search" id="studySearchForm" role="search">
              <input id="studyQuery" type="search" autocomplete="off" placeholder="Buscar en todo el PDF" aria-label="Buscar en todo el PDF">
              <button type="submit" class="study-btn study-primary">Buscar</button>
            </form>
            <div class="study-progress" id="studySearchProgress" hidden>
              <div class="study-progress-line">
                <span id="studySearchStatus" role="status"></span>
                <button type="button" class="study-link" id="studySearchCancel">Detener</button>
              </div>
              <progress id="studySearchBar" max="1" value="0"></progress>
            </div>
            <p class="study-note" id="studySearchHint" role="status"></p>
            <div class="study-results" id="studyResults"></div>
          </section>
          <section class="study-pane" id="studyTranslatePane" role="tabpanel" aria-labelledby="studyTabTranslate" hidden>
            <div class="study-pair">
              <label>Original<select id="studySource"></select></label>
              <label>Traducir a<select id="studyTarget"></select></label>
            </div>
            <p class="study-note study-engine-note">Inglés → español ya incluido. Otros pares pueden requerir descargar el modelo.</p>
            <div class="study-actions">
              <button type="button" class="study-btn study-primary" id="studyTranslateBtn">Traducir documento</button>
              <button type="button" class="study-btn" id="studyCancelBtn" hidden>Cancelar</button>
            </div>
            <p class="study-status" id="studyTlStatus" role="status"></p>
            <div class="study-progress" id="studyTlProgress" hidden>
              <progress id="studyTlBar" max="1" value="0"></progress>
              <small id="studyTlEstimate"></small>
            </div>
            <p class="study-error" id="studyTlError" role="alert" hidden></p>
            <div class="study-selection" id="studySelection" hidden>
              <div class="study-selection-head">
                <strong>Selección</strong>
                <button type="button" class="study-link" id="studyClearSelection">Ver documento</button>
              </div>
              <blockquote id="studySelectionText"></blockquote>
            </div>
            <div class="study-reader-head">
              <div class="study-views" role="group" aria-label="Vista de lectura">
                <button type="button" data-study-view="original">Original</button>
                <button type="button" data-study-view="translated">Traducido</button>
                <button type="button" data-study-view="bilingual">Bilingüe</button>
              </div>
              <div class="study-page-nav">
                <button type="button" id="studyPrev" aria-label="Página anterior">‹</button>
                <span id="studyPageLabel">1 / 1</span>
                <button type="button" id="studyNext" aria-label="Página siguiente">›</button>
              </div>
            </div>
            <div class="study-reader" id="studyReader"></div>
            <div class="study-reader-actions">
              <button type="button" id="studySpeakBtn">Escuchar</button>
              <button type="button" id="studyPauseBtn" disabled>Pausa</button>
              <button type="button" id="studyStopBtn" disabled>Detener</button>
              <button type="button" class="study-right" id="studyJumpBtn">Ir al PDF</button>
            </div>
            <div class="study-reader-actions study-secondary">
              <button type="button" id="studyDownloadBtn">Descargar traducción</button>
            </div>
            <p class="study-note" id="studyTlHint" hidden></p>
          </section>
        </div>`
      studio.append(root)

      const byId = id => root.querySelector(`#${id}`)
      refs = {
        close: byId('studyClose'),
        meta: byId('studyMeta'),
        tabSearch: byId('studyTabSearch'),
        tabTranslate: byId('studyTabTranslate'),
        searchPane: byId('studySearchPane'),
        translatePane: byId('studyTranslatePane'),
        searchForm: byId('studySearchForm'),
        query: byId('studyQuery'),
        searchProgress: byId('studySearchProgress'),
        searchStatus: byId('studySearchStatus'),
        searchCancel: byId('studySearchCancel'),
        searchBar: byId('studySearchBar'),
        searchHint: byId('studySearchHint'),
        results: byId('studyResults'),
        source: byId('studySource'),
        target: byId('studyTarget'),
        translateBtn: byId('studyTranslateBtn'),
        cancel: byId('studyCancelBtn'),
        tlStatus: byId('studyTlStatus'),
        tlProgress: byId('studyTlProgress'),
        tlBar: byId('studyTlBar'),
        tlEstimate: byId('studyTlEstimate'),
        tlError: byId('studyTlError'),
        selection: byId('studySelection'),
        selectionText: byId('studySelectionText'),
        clearSelection: byId('studyClearSelection'),
        views: [...root.querySelectorAll('[data-study-view]')],
        prev: byId('studyPrev'),
        next: byId('studyNext'),
        pageLabel: byId('studyPageLabel'),
        reader: byId('studyReader'),
        speak: byId('studySpeakBtn'),
        pause: byId('studyPauseBtn'),
        stop: byId('studyStopBtn'),
        jump: byId('studyJumpBtn'),
        download: byId('studyDownloadBtn'),
        tlHint: byId('studyTlHint')
      }

      fillLanguageSelects()
      bindPanel()
      state.page = clampPage(state.page)
      setTab(state.tab, { stopSpeech: false })
      refs.meta.textContent = totalPages() ? `${totalPages()} páginas` : 'PDF no disponible'
      return true
    }

    function bindPanel() {
      refs.close.onclick = () => close()
      refs.tabSearch.onclick = () => setTab('search')
      refs.tabTranslate.onclick = () => setTab('translate')
      refs.searchForm.addEventListener('submit', runSearch)
      refs.searchCancel.onclick = () => cancelSearch()
      refs.query.addEventListener('input', () => {
        if (!refs.query.value.trim()) resetSearch()
      })
      refs.source.onchange = onLanguageChange
      refs.target.onchange = onLanguageChange
      refs.translateBtn.onclick = () => {
        if (state.running) return
        if (state.selectionText) void startSelectionTranslation()
        else translateBook(true)
      }
      refs.cancel.onclick = () => {
        state.afterJobAuto = false
        cancelTranslation()
      }
      refs.clearSelection.onclick = () => clearSelection()
      for (const button of refs.views) {
        button.onclick = () => setView(button.dataset.studyView)
      }
      refs.prev.onclick = () => setReaderPage(state.page - 1)
      refs.next.onclick = () => setReaderPage(state.page + 1)
      refs.speak.onclick = startSpeech
      refs.pause.onclick = pauseSpeech
      refs.stop.onclick = stopSpeech
      refs.jump.onclick = () => jumpToPdfPage(state.page)
      refs.download.onclick = downloadTranslation
      root.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return
        const tag = event.target && event.target.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA') return
        event.stopPropagation()
        if (tag === 'SELECT') return
        close()
      })
    }

    function setTab(tab, options) {
      if (!refs) return
      const next = tab === 'translate' ? 'translate' : 'search'
      const stop = !options || options.stopSpeech !== false
      if (state.tab !== next) {
        if (stop) stopSpeech()
        state.tab = next
      }
      refs.tabSearch.classList.toggle('active', next === 'search')
      refs.tabTranslate.classList.toggle('active', next === 'translate')
      refs.tabSearch.setAttribute('aria-selected', String(next === 'search'))
      refs.tabTranslate.setAttribute('aria-selected', String(next === 'translate'))
      refs.tabSearch.tabIndex = next === 'search' ? 0 : -1
      refs.tabTranslate.tabIndex = next === 'translate' ? 0 : -1
      refs.searchPane.hidden = next !== 'search'
      refs.translatePane.hidden = next !== 'translate'
      if (next === 'search') {
        renderSearchPane()
      } else {
        renderTranslate()
        void renderReader()
      }
    }

    function open(tab, selection) {
      if (destroyed) return
      const wasHidden = !root || root.hidden
      if (!ensurePanel()) return
      if (wasHidden) {
        const active = document.activeElement
        returnFocus = active && active !== document.body ? active : null
      }
      const next = tab === 'translate' ? 'translate' : 'search'
      root.hidden = false
      root.setAttribute('aria-hidden', 'false')
      refs.meta.textContent = totalPages() ? `${totalPages()} páginas` : 'PDF no disponible'
      if (next === 'search') {
        setTab('search')
        if (wasHidden) setTimeout(() => {
          if (!destroyed && root && !root.hidden) refs.query.focus({ preventScroll: true })
        }, 0)
        return
      }

      const text = typeof selection === 'string' ? selection.trim() : ''
      if (text) {
        const same = text === state.selectionText
        if (!same) {
          stopSpeech()
          if (state.running && state.job) {
            if (state.job.kind === 'selection') cancelTranslation()
            state.afterJobAuto = true
          }
          state.selectionText = text
          state.selectionTranslation = ''
          state.selectionPair = ''
          state.selectionSource = ''
          state.selectionTriedFor = ''
          state.statusText = ''
          state.error = ''
          state.view = 'translated'
          const lastPage = lastPdfPage()
          if (lastPage) state.page = clampPage(lastPage)
        } else {
          const pair = currentPair()
          if (pair) {
            const cached = getSelectionCache(pair, text)
            if (cached) {
              state.selectionTranslation = cached
              state.selectionPair = pair
            }
          }
        }
        setTab('translate')
        if (same) renderTranslate()
        maybeAutoSelection()
      } else {
        if (state.selectionText) clearSelection(false)
        const lastPage = lastPdfPage()
        if (lastPage) state.page = clampPage(lastPage)
        state.statusText = ''
        state.error = ''
        setTab('translate')
      }
      if (wasHidden) setTimeout(() => {
        if (!destroyed && root && !root.hidden) root.focus({ preventScroll: true })
      }, 0)
    }

    function close() {
      const hadFocus = !!root && root.contains(document.activeElement)
      if (root) {
        if (root.contains(document.activeElement) && document.activeElement.blur) document.activeElement.blur()
        root.hidden = true
        root.setAttribute('aria-hidden', 'true')
      }
      stopSpeech()
      const previous = returnFocus
      returnFocus = null
      if (hadFocus && previous && previous.isConnected && typeof previous.focus === 'function') {
        try { previous.focus({ preventScroll: true }) } catch {}
      }
    }

    function leaveBook() {
      if (bookBar) opts.stopVoice?.()
      bookBar?.remove()
      bookBar = null
      skipFrom = 0
      studio.classList.remove('sn-reading-translation')
      for (const sheet of sheets.values()) sheet.remove()
      sheets.clear()
    }

    function translateBook(fromPanel = false) {
      if (destroyed || !ensurePanel()) return
      if (!fromPanel && (bookBar || state.job?.kind === 'selection')) {
        open('translate')
        return
      }
      clearSelection(false)
      close()
      state.page = clampPage(lastPdfPage())
      state.view = bookView
      state.error = ''
      skipFrom = state.page
      bookPair = currentPair()
      if (!bookBar) {
        opts.stopVoice?.()
        bookBar = document.createElement('div')
        bookBar.className = 'sn-tools sn-language'
        bookBar.innerHTML = `
          <button id="snOriginal" title="Volver al PDF y a las anotaciones">Original</button>
          <button id="snTranslated">Traducido</button>
          <button id="snBilingual">Bilingüe</button>
          <span class="sn-sep"></span>
          <button id="snLangOptions" title="Idiomas y descarga">Idiomas</button>
          <span id="snLangStatus" role="status"></span>
          <button id="snLangStop">Cancelar</button>`
        studio.querySelector('#snStage').prepend(bookBar)
        studio.classList.add('sn-reading-translation')
        bookBar.querySelector('#snOriginal').onclick = leaveBook
        for (const [id, view] of [['snTranslated','translated'],['snBilingual','bilingual']]) {
          bookBar.querySelector('#'+id).onclick = () => {
            bookView = view
            setView(view)
            syncBook()
          }
        }
        bookBar.querySelector('#snLangOptions').onclick = () => open('translate')
        bookBar.querySelector('#snLangStop').onclick = () => {
          if (state.running) cancelTranslation()
          else translateBook(true)
        }
      }
      if (!state.running && countCached(bookPair) < totalPages()) void startDocumentTranslation()
      else renderTranslate()
      syncBook()
    }

    // Solo se montan las hojas visibles. El PDF, sus coordenadas y las marcas
    // originales permanecen intactos debajo de la vista de lectura.
    function syncBook() {
      if (!bookBar || destroyed) return
      const visible = opts.visiblePages
      const current = clampPage(lastPdfPage())
      const pages = bookPair ? pagesFor(bookPair) : {}
      if (skipFrom && current !== skipFrom) skipFrom = 0
      if (skipFrom) {
        let next = current
        while (next < totalPages() && pages[next] === '') next++
        if (pages[next]) {
          skipFrom = 0
          if (next !== current) { jumpToPdfPage(next); return }
        }
      }
      const done = Object.keys(pages).length
      const stop = bookBar.querySelector('#snLangStop')
      stop.hidden = !state.running && done === totalPages()
      stop.textContent = state.running ? 'Cancelar' : 'Reanudar'
      bookBar.querySelector('#snTranslated').classList.toggle('active',bookView === 'translated')
      bookBar.querySelector('#snBilingual').classList.toggle('active',bookView === 'bilingual')
      bookBar.querySelector('#snLangStatus').textContent = state.error ? 'Revisar idiomas' :
        pages[current] === '' ? 'Sin texto · usa OCR' :
        state.running && !pages[current] ? `Traduciendo pág. ${current}…` :
        `${done} / ${totalPages()}${state.running ? '…' : ''}`
      for (const [slot, sheet] of sheets) {
        if (!visible.has(slot) || !pages[slot.num] || sheet.dataset.view !== bookView || sheet.dataset.pair !== bookPair) {
          sheet.remove()
          sheets.delete(slot)
        }
      }
      for (const slot of visible) {
        const text = pages[slot.num]
        if (!text || sheets.has(slot)) continue
        const sheet = document.createElement('div')
        sheet.className = 'sn-translation'
        sheet.dataset.view = bookView
        sheet.dataset.pair = bookPair
        sheet.lang = bookPair.split('>')[1]
        const copy = document.createElement('span')
        copy.className = 'sn-translated-copy'
        copy.textContent = text
        sheet.append(copy)
        if (bookView === 'bilingual') {
          const original = document.createElement('div')
          original.className = 'sn-original-copy'
          original.lang = bookPair.split('>')[0]
          sheet.prepend(original)
          readPage(slot.num).then(value => { original.textContent = value })
            .catch(() => { original.textContent = 'No se pudo leer el original.' })
        }
        slot.wrap.append(sheet)
        sheets.set(slot, sheet)
      }
    }

    function destroy() {
      if (destroyed) return
      leaveBook()
      close()
      destroyed = true
      if (state.job) {
        try { state.job.controller.abort() } catch {}
        destroyJobTranslator(state.job)
        state.job = null
      }
      state.running = false
      state.search.token++
      state.search.running = false
      readerId++
      pageReads.clear()
      if (root) {
        root.remove()
        root = null
        refs = null
      }
      if (studio.__studyInstance === api) {
        try { delete studio.__studyInstance } catch { studio.__studyInstance = null }
      }
    }

    function onLanguageChange() {
      leaveBook()
      stopSpeech()
      state.error = ''
      state.statusText = ''
      state.afterJobAuto = false
      if (refs.source.value === '') {
        state.documentSource = ''
        state.selectionSource = ''
      }
      state.selectionTriedFor = ''
      renderTranslate()
      void renderReader({ reset: true })
    }

    function clearSelection(render) {
      if (!state.selectionText && !state.selectionTranslation) return
      if (state.running && state.job && state.job.kind === 'selection') {
        state.afterJobAuto = false
        cancelTranslation()
      }
      stopSpeech()
      state.selectionText = ''
      state.selectionTranslation = ''
      state.selectionPair = ''
      state.selectionSource = ''
      state.selectionTriedFor = ''
      state.statusText = ''
      state.error = ''
      state.page = clampPage(lastPdfPage() || state.page)
      if (render !== false) {
        renderTranslate()
        void renderReader({ reset: true })
      }
    }

    function setView(view) {
      if (!['original', 'translated', 'bilingual'].includes(view)) return
      if (state.view === view) return
      stopSpeech()
      state.view = view
      renderTranslate()
      void renderReader({ reset: true })
    }

    function setReaderPage(value) {
      if (state.selectionText) return
      const total = totalPages()
      if (!total) return
      const next = Math.min(total, Math.max(1, Math.round(Number(value)) || 1))
      stopSpeech()
      if (next === state.page) {
        void renderReader()
        return
      }
      state.page = next
      void renderReader({ reset: true })
    }

    function jumpToPdfPage(page) {
      if (!jump) {
        notify('No se puede navegar a la página desde este panel.')
        return
      }
      try {
        const result = jump(page)
        if (result && typeof result.catch === 'function') {
          result.catch(() => notify('No se pudo ir a esa página del PDF.'))
        }
      } catch {
        notify('No se pudo ir a esa página del PDF.')
      }
    }

    function renderPageControls() {
      if (!refs) return
      const total = totalPages()
      refs.pageLabel.textContent = state.selectionText ? 'Selección' : `${state.page} / ${total || '—'}`
      refs.prev.disabled = !!state.selectionText || state.page <= 1
      refs.next.disabled = !!state.selectionText || state.page >= total
      refs.jump.disabled = !total
    }

    function updateViewButtons() {
      if (!refs) return
      for (const button of refs.views) {
        const active = button.dataset.studyView === state.view
        button.classList.toggle('active', active)
        button.setAttribute('aria-pressed', String(active))
      }
    }

    function defaultStatus() {
      if (!totalPages()) return 'No hay un PDF abierto.'
      if (state.selectionText) {
        const pair = currentPair()
        if (pair && getSelectionCache(pair, state.selectionText)) return 'Selección traducida. Puedes escucharla o descargarla.'
        return 'Traduce el fragmento seleccionado con el modelo local de Chrome.'
      }
      const pair = currentPair()
      if (!pair) return 'Elige los idiomas y pulsa «Traducir documento».'
      const total = totalPages()
      const done = countCached(pair)
      if (done >= total) return `Traducción completa · ${total} páginas.`
      if (done) return `${done} de ${total} páginas traducidas. Reanuda cuando quieras.`
      return 'Sin traducción guardada para este par de idiomas.'
    }

    function setStatus(text) {
      state.statusText = text || ''
      if (refs) refs.tlStatus.textContent = state.statusText || defaultStatus()
    }

    function renderTranslate() {
      if (!refs) return
      syncBook()
      const total = totalPages()
      const selection = !!state.selectionText
      const pair = currentPair()
      const done = pair ? countCached(pair) : 0
      const complete = !selection && total > 0 && done >= total
      const source = currentSource()
      const target = currentTarget()
      const same = !!source && !!target && source === target
      const selectionText = selection ? translatedForCurrent() : ''

      refs.selection.hidden = !selection
      refs.selectionText.textContent = selection ? state.selectionText : ''
      refs.translateBtn.disabled = state.running || !total || same
      refs.cancel.hidden = !state.running
      refs.source.disabled = state.running
      refs.target.disabled = state.running

      if (state.running) {
        refs.translateBtn.textContent = 'Traduciendo…'
      } else if (selection) {
        refs.translateBtn.textContent = selectionText ? 'Traducir de nuevo' : 'Traducir selección'
      } else if (complete) {
        refs.translateBtn.textContent = 'Ver en el libro'
      } else if (done) {
        refs.translateBtn.textContent = 'Reanudar traducción'
      } else {
        refs.translateBtn.textContent = 'Traducir documento'
      }

      refs.tlStatus.textContent = state.statusText || defaultStatus()
      refs.tlError.hidden = !state.error
      refs.tlError.textContent = state.error
      refs.download.disabled = selection
        ? !selectionText.trim()
        : !(pair && done > 0)

      let hint = ''
      if (!total) hint = 'No hay un PDF abierto.'
      else if (state.saveIssue) hint = 'La traducción está en memoria, pero no se pudo guardar la caché.'
      else {
        const detected = selection ? state.selectionSource : state.documentSource
        if (refs.source.value === '' && !hasDetector() && !detected) {
          hint = 'Este Chrome no puede detectar el idioma. Elige el idioma original en la lista.'
        } else if (same) {
          hint = 'Elige un idioma de destino distinto al original.'
        } else if (refs.source.value === '' && detected) {
          hint = `Idioma detectado: ${languageName(detected)}.`
        }
      }
      refs.tlHint.hidden = !hint
      refs.tlHint.textContent = hint

      updateViewButtons()
      renderPageControls()
      renderProgress()
      renderSpeechControls()
    }

    function estimateText() {
      const job = state.job
      if (!job || !state.running) return ''
      if (job.kind === 'selection') return 'Traducción de la selección…'
      if (job.modelLoaded != null) {
        return `Descargando modelo local… ${Math.max(0, Math.min(100, Math.round(job.modelLoaded * 100)))} %`
      }
      if (!job.started) return 'Preparando el traductor local…'
      const remaining = totalPages() - (job.pair ? countCached(job.pair) : 0)
      if (remaining <= 0 || !job.processed) return ''
      const elapsed = (performance.now() - job.started) / 1000
      return `≈ ${formatSeconds(elapsed / job.processed * remaining)} restantes`
    }

    function renderProgress() {
      if (!refs) return
      const selection = !!state.selectionText
      const pair = (state.job && state.job.pair) || currentPair()
      const total = totalPages()
      const done = pair ? countCached(pair) : 0
      const show = state.running || (!selection && total > 0 && done > 0)
      refs.tlProgress.hidden = !show
      if (!show) {
        refs.tlEstimate.textContent = ''
        return
      }
      refs.tlBar.max = Math.max(1, total)
      const job = state.job
      if (job && job.kind === 'selection') {
        refs.tlBar.removeAttribute('value')
      } else if (job && !job.started) {
        refs.tlBar.removeAttribute('value')
      } else {
        refs.tlBar.value = Math.min(total || 1, done)
      }
      refs.tlEstimate.textContent = estimateText() || (state.running ? '' : `${done} / ${total} páginas`)
    }

    function renderSearchPane() {
      if (!refs) return
      if (!totalPages()) {
        refs.searchHint.textContent = 'No hay un PDF abierto.'
      } else if (!state.search.running && !state.search.done) {
        refs.searchHint.textContent = 'Busca una palabra o frase en todas las páginas, incluido el texto reconocido por OCR.'
      } else if (state.search.summary) {
        refs.searchHint.textContent = state.search.summary
      }
      renderSearchResults()
    }

    function renderSearchResults() {
      if (!refs) return
      refs.results.replaceChildren()
      if (!state.search.results.length) {
        if (state.search.done && state.search.nonEmpty > 0) {
          const empty = document.createElement('p')
          empty.className = 'study-empty'
          empty.textContent = 'Sin coincidencias.'
          refs.results.append(empty)
        }
        return
      }
      const fragment = document.createDocumentFragment()
      for (const result of state.search.results) {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'study-result'
        const head = document.createElement('span')
        head.className = 'study-result-head'
        const page = document.createElement('span')
        page.textContent = `Página ${result.page}`
        const count = document.createElement('span')
        count.textContent = result.count === 1 ? '1 coincidencia' : `${result.count} coincidencias`
        head.append(page, count)
        const snippet = document.createElement('span')
        snippet.className = 'study-snippet'
        appendHighlighted(snippet, result.snippet, state.search.query)
        button.append(head, snippet)
        button.onclick = () => {
          refs.results.querySelectorAll('.study-result').forEach(node => node.classList.remove('active'))
          button.classList.add('active')
          stopSpeech()
          state.page = clampPage(result.page)
          jumpToPdfPage(result.page)
          void renderReader()
        }
        fragment.append(button)
      }
      refs.results.append(fragment)
    }

    function appendHighlighted(container, text, query) {
      const source = String(text || '')
      const needle = String(query || '')
      const at = needle ? source.toLocaleLowerCase().indexOf(needle.toLocaleLowerCase()) : -1
      if (at < 0 || !needle) {
        container.textContent = source
        return
      }
      container.append(document.createTextNode(source.slice(0, at)))
      const mark = document.createElement('mark')
      mark.textContent = source.slice(at, at + needle.length)
      container.append(mark, document.createTextNode(source.slice(at + needle.length)))
    }

    function resetSearch() {
      state.search.token++
      state.search.running = false
      state.search.done = false
      state.search.query = ''
      state.search.results = []
      state.search.summary = ''
      state.search.totalMatches = 0
      state.search.truncated = 0
      if (!refs) return
      refs.searchProgress.hidden = true
      refs.searchCancel.hidden = true
      refs.searchStatus.textContent = ''
      refs.results.replaceChildren()
      refs.searchHint.classList.remove('is-error')
      refs.searchHint.textContent = totalPages()
        ? 'Busca una palabra o frase en todas las páginas, incluido el texto reconocido por OCR.'
        : 'No hay un PDF abierto.'
    }

    function cancelSearch() {
      if (!state.search.running) return
      state.search.token++
      state.search.running = false
      state.search.done = false
      state.search.summary = 'Búsqueda detenida.'
      if (!refs) return
      refs.searchProgress.hidden = true
      refs.searchCancel.hidden = true
      refs.searchHint.textContent = state.search.summary
      refs.searchHint.classList.remove('is-error')
    }

    async function runSearch(event) {
      if (event) event.preventDefault()
      if (!refs || destroyed) return
      const query = String(refs.query.value || '').replace(/\s+/g, ' ').trim()
      if (!query) {
        resetSearch()
        return
      }
      const total = totalPages()
      if (!total) {
        refs.searchHint.textContent = 'No hay un PDF abierto.'
        return
      }

      if (state.search.running) {
        state.search.token++
        state.search.running = false
      }
      const token = ++state.search.token
      const needle = fold(query)
      const results = []
      let nextPage = 1
      let scanned = 0
      let nonEmpty = 0
      let readErrors = 0
      let totalMatches = 0
      let truncated = 0

      state.search.running = true
      state.search.done = false
      state.search.query = query
      state.search.results = []
      state.search.summary = ''
      state.search.totalMatches = 0
      state.search.truncated = 0
      state.search.nonEmpty = 0
      state.search.readErrors = 0
      state.search.scanned = 0
      refs.results.replaceChildren()
      refs.searchHint.textContent = ''
      refs.searchHint.classList.remove('is-error')
      refs.searchProgress.hidden = false
      refs.searchCancel.hidden = false
      refs.searchStatus.textContent = `Buscando… 0 de ${total} páginas`
      refs.searchBar.max = Math.max(1, total)
      refs.searchBar.value = 0

      const worker = async () => {
        while (token === state.search.token && !destroyed) {
          const page = nextPage++
          if (page > total) return
          let text = ''
          let failed = false
          try {
            text = await readPage(page)
          } catch {
            failed = true
          }
          if (token !== state.search.token || destroyed) return
          scanned++
          if (failed) readErrors++
          if (text.trim()) nonEmpty++
          const flat = text.replace(/\s+/g, ' ').trim()
          if (flat) {
            const haystack = fold(flat)
            let at = haystack.indexOf(needle)
            if (at >= 0) {
              let count = 0
              while (at >= 0) {
                count++
                at = haystack.indexOf(needle, at + Math.max(1, needle.length))
              }
              totalMatches += count
              if (results.length < MAX_RESULTS) {
                const start = Math.max(0, haystack.indexOf(needle) - 70)
                const end = Math.min(flat.length, start + needle.length + 180)
                results.push({
                  page,
                  count,
                  snippet: `${start ? '… ' : ''}${flat.slice(start, end)}${end < flat.length ? ' …' : ''}`
                })
              } else {
                truncated += count
              }
            }
          }
          if (token === state.search.token && refs) {
            refs.searchStatus.textContent = `Buscando… ${scanned} de ${total} páginas`
            refs.searchBar.value = scanned
          }
        }
      }

      await Promise.all(Array.from({ length: Math.min(4, total) }, worker))
      if (token !== state.search.token || destroyed) return

      state.search.running = false
      state.search.done = true
      state.search.scanned = scanned
      state.search.nonEmpty = nonEmpty
      state.search.readErrors = readErrors
      state.search.totalMatches = totalMatches
      state.search.truncated = truncated
      state.search.results = results.sort((a, b) => a.page - b.page)
      refs.searchProgress.hidden = true
      refs.searchCancel.hidden = true

      let summary = ''
      if (!nonEmpty) {
        summary = readErrors === total
          ? 'No se pudo leer el texto del PDF.'
          : 'Este PDF no tiene texto seleccionable. Si es un escaneo, reconoce el texto con OCR y vuelve a buscar.'
        state.search.summary = summary
        refs.searchHint.textContent = summary
        refs.searchHint.classList.toggle('is-error', readErrors === total)
        notify(summary)
      } else if (!totalMatches) {
        summary = `Sin coincidencias de «${query}» en ${nonEmpty} ${nonEmpty === 1 ? 'página con texto' : 'páginas con texto'}.`
        state.search.summary = summary
        refs.searchHint.textContent = summary
      } else {
        summary = `${totalMatches} ${totalMatches === 1 ? 'coincidencia' : 'coincidencias'} en ${results.length} ${results.length === 1 ? 'página' : 'páginas'}`
        if (truncated) summary += ` · ${truncated} ${truncated === 1 ? 'coincidencia más' : 'coincidencias más'} sin listar`
        if (readErrors) summary += ` · ${readErrors} ${readErrors === 1 ? 'página ilegible' : 'páginas ilegibles'}`
        summary += '.'
        state.search.summary = summary
        refs.searchHint.textContent = summary
      }
      renderSearchResults()
    }

    async function sampleDocumentText(signal) {
      let sample = ''
      const limit = Math.min(totalPages(), 8)
      for (let page = 1; page <= limit; page++) {
        throwIfAborted(signal)
        let text = ''
        try { text = await readPage(page) } catch {}
        if (text.trim()) sample += `${sample ? '\n\n' : ''}${text}`
        if (sample.length >= 2500) break
      }
      return sample.slice(0, 3000)
    }

    async function resolveSource(text, kind, job) {
      const manual = refs.source.value
      if (manual) return manual
      const cached = kind === 'selection' ? state.selectionSource : state.documentSource
      if (cached) return cached
      if (!hasDetector()) {
        throw new Error('Este Chrome no puede detectar el idioma. Elige el idioma original en la lista.')
      }
      setStatus('Detectando el idioma…')
      renderProgress()
      const detected = await detectLanguage(text, job.controller.signal)
      throwIfAborted(job.controller.signal)
      if (!detected) {
        throw new Error('No se pudo detectar el idioma. Elige el idioma original en la lista.')
      }
      if (kind === 'selection') state.selectionSource = detected
      else state.documentSource = detected
      return detected
    }

    function destroyJobTranslator(job) {
      if (!job || !job.translator) return
      try { job.translator.destroy() } catch {}
      job.translator = null
    }

    async function ensureTranslator(job, source, target) {
      const engine = window.bookTranslator || window.Translator
      if (!engine || typeof engine.create !== 'function') {
        throw new Error('La traducción local no está disponible. Actualiza Chrome o activa las funciones de IA integradas.')
      }
      if (source === target) throw new Error('El idioma original y el de destino son iguales. Elige otro distinto.')
      const pair = pairKey(source, target)
      job.pair = pair
      setStatus(`Preparando el traductor local (${languageName(source)} → ${languageName(target)})…`)
      renderProgress()

      if (typeof engine.availability === 'function') {
        let availability = ''
        try {
          availability = await engine.availability({ sourceLanguage: source, targetLanguage: target })
        } catch {}
        throwIfAborted(job.controller.signal)
        if (availability === 'unavailable') {
          throw new Error(`El par ${languageName(source)} → ${languageName(target)} no está disponible en este dispositivo. Prueba otro par o descarga el paquete de idioma en Chrome.`)
        }
        if (availability === 'downloadable' || availability === 'downloading') {
          setStatus('El modelo de traducción se descargará localmente…')
          renderProgress()
        }
      }

      setStatus('Preparando el traductor local…')
      let translator
      try {
        translator = await engine.create({
          sourceLanguage: source,
          targetLanguage: target,
          signal: job.controller.signal,
          monitor(monitor) {
            monitor.addEventListener('downloadprogress', event => {
              if (destroyed || state.job !== job) return
              const loaded = Number(event.loaded)
              const total = Number(event.total)
              job.modelLoaded = Number.isFinite(loaded)
                ? Math.max(0, Math.min(1, Number.isFinite(total) && total > 1 ? loaded / total : loaded))
                : null
              setStatus(`Descargando modelo local… ${Math.round((job.modelLoaded || 0) * 100)} %`)
              renderProgress()
            })
          }
        })
      } catch (error) {
        if (isAbort(error)) throw error
        throw new Error(`No se pudo preparar el traductor local: ${humanError(error)}`)
      }
      throwIfAborted(job.controller.signal)
      job.modelLoaded = null
      job.translator = translator
      job.started = performance.now()
      job.processed = 0
      job.startDone = job.pair ? countCached(job.pair) : 0
      return translator
    }

    async function translateText(translator, text, signal) {
      const chunks = splitForTranslation(text)
      if (!chunks.length) return ''
      const output = []
      for (const chunk of chunks) {
        throwIfAborted(signal)
        let translated
        try {
          translated = await translator.translate(chunk, { signal })
        } catch (error) {
          if (isAbort(error) || (signal && signal.aborted)) throw abortError()
          throw error
        }
        throwIfAborted(signal)
        if (Array.isArray(translated)) translated = translated.join('\n')
        const value = String(translated == null ? '' : translated).trim()
        if (!value) throw new Error('El traductor no devolvió texto para un fragmento. No se guardará una traducción vacía.')
        output.push(value)
      }
      return output.join('\n').trim()
    }

    async function startDocumentTranslation() {
      if (destroyed || state.running) return
      const total = totalPages()
      if (!doc || !total) {
        state.error = 'No hay un PDF abierto.'
        renderTranslate()
        return
      }
      const job = {
        kind: 'document',
        controller: new AbortController(),
        pair: '',
        translator: null,
        modelLoaded: null,
        started: 0,
        processed: 0,
        startDone: 0,
        readErrors: 0
      }
      state.job = job
      state.running = true
      state.error = ''
      state.statusText = 'Preparando la traducción…'
      renderTranslate()

      try {
        let source = refs.source.value
        if (!source) {
          let sample = ''
          if (!state.documentSource) sample = await sampleDocumentText(job.controller.signal)
          source = await resolveSource(sample, 'document', job)
        }
        const target = currentTarget()
        if (!target) throw new Error('Elige el idioma de destino.')
        if (source === target) throw new Error('El idioma original y el de destino son iguales. Elige otro distinto.')
        const pair = pairKey(source, target)
        job.pair = pair
        bookPair = pair
        pagesFor(pair)
        store.last = { source, target }
        await persist()
        state.statusText = `Preparando ${languageName(source)} → ${languageName(target)}…`
        renderTranslate()

        const translator = await ensureTranslator(job, source, target)
        throwIfAborted(job.controller.signal)
        const pages = pagesFor(pair)
        setStatus(`Traduciendo… 0 de ${total} páginas`)
        renderProgress()

        const first = clampPage(lastPdfPage())
        const pending = new Set(Array.from({length:total}, (_,i) => (first-1+i)%total+1))
        while (pending.size) {
          throwIfAborted(job.controller.signal)
          const current = clampPage(lastPdfPage())
          const page = pending.has(job.requested) ? job.requested :
            pending.has(current) ? current : pending.values().next().value
          pending.delete(page)
          if (hasCachedPage(pair, page)) {
            const cached = getCachedPage(pair, page)
            if (cached && cached.trim()) continue
            if (cached === '') {
              // Una página vacía puede haber recibido OCR después: solo se relee si estaba vacía.
              let current = ''
              try { current = await readPage(page) } catch {}
              throwIfAborted(job.controller.signal)
              if (!current.trim()) continue
            }
            delete pages[String(page)]
            await persist()
          }
          setStatus(`Traduciendo la página ${page} de ${total}…`)
          renderProgress()
          let raw = ''
          let readFailed = false
          try {
            raw = await readPage(page)
          } catch {
            readFailed = true
          }
          throwIfAborted(job.controller.signal)
          job.processed++
          if (readFailed) {
            job.readErrors++
            renderProgress()
            continue
          }
          let translated = ''
          if (raw.trim()) translated = await translateText(translator, raw, job.controller.signal)
          throwIfAborted(job.controller.signal)
          pages[String(page)] = translated
          syncBook()
          pageReady.dispatchEvent(new Event('change'))
          await persist()
          renderProgress()
          if (state.tab === 'translate' && state.page === page && state.view !== 'original') {
            void renderReader()
          }
        }

        const done = countCached(pair)
        const hasText = Object.keys(pages).some(key => typeof pages[key] === 'string' && pages[key].trim())
        if (job.readErrors && done < total) {
          state.error = `Algunas páginas no se pudieron leer (${job.readErrors}). Pulsa «Reanudar traducción» para reintentarlas.`
          setStatus(`${done} de ${total} páginas traducidas.`)
        } else if (!hasText) {
          for (const key of Object.keys(pages)) {
            if (!String(pages[key] || '').trim()) delete pages[key]
          }
          await persist()
          throw new Error('Este PDF no tiene texto que traducir. Si es un escaneo, ejecuta OCR primero.')
        } else {
          if (!state.selectionText) state.view = 'translated'
          setStatus(`Traducción completa · ${total} páginas.`)
          if (root && root.hidden && !bookBar) notify('Traducción completada.')
        }
      } catch (error) {
        if (isAbort(error)) {
          setStatus('Traducción cancelada. Puedes reanudarla cuando quieras.')
        } else {
          state.error = humanError(error)
          state.statusText = ''
        }
      } finally {
        destroyJobTranslator(job)
        state.running = false
        state.job = null
        pageReady.dispatchEvent(new Event('change'))
        if (!destroyed) {
          if (state.error && bookBar) {
            leaveBook()
            root.hidden = false
            root.setAttribute('aria-hidden','false')
            setTab('translate')
          }
          renderTranslate()
          if (state.tab === 'translate') void renderReader()
        }
        if (state.afterJobAuto) {
          state.afterJobAuto = false
          setTimeout(() => { if (!destroyed) maybeAutoSelection() }, 0)
        }
      }
    }

    async function startSelectionTranslation() {
      if (destroyed || state.running) return
      const text = state.selectionText
      if (!text) {
        translateBook(true)
        return
      }
      const job = {
        kind: 'selection',
        controller: new AbortController(),
        selectionText: text,
        pair: '',
        translator: null,
        modelLoaded: null,
        started: 0,
        processed: 0,
        startDone: 0,
        readErrors: 0
      }
      state.job = job
      state.running = true
      state.error = ''
      state.statusText = 'Preparando la traducción de la selección…'
      renderTranslate()

      try {
        let source = refs.source.value
        if (!source) {
          const sample = text.slice(0, 3000)
          source = await resolveSource(sample, 'selection', job)
        }
        const target = currentTarget()
        if (!target) throw new Error('Elige el idioma de destino.')
        if (source === target) throw new Error('El idioma original y el de destino son iguales. Elige otro distinto.')
        const pair = pairKey(source, target)
        job.pair = pair
        store.last = { source, target }
        await persist()

        const cached = getSelectionCache(pair, text)
        if (cached) {
          if (state.selectionText === text) {
            state.selectionTranslation = cached
            state.selectionPair = pair
            state.view = 'translated'
            setStatus('Selección recuperada de la caché.')
          }
          return
        }

        state.statusText = `Preparando ${languageName(source)} → ${languageName(target)}…`
        renderTranslate()
        const translator = await ensureTranslator(job, source, target)
        throwIfAborted(job.controller.signal)
        setStatus('Traduciendo la selección…')
        renderProgress()
        const translated = await translateText(translator, text, job.controller.signal)
        putSelectionCache(pair, text, translated)
        await persist()
        if (state.selectionText === text) {
          state.selectionTranslation = translated
          state.selectionPair = pair
          state.view = 'translated'
          setStatus('Selección traducida.')
          if (root && root.hidden) notify('Selección traducida.')
        }
      } catch (error) {
        if (isAbort(error)) {
          setStatus('Traducción de la selección cancelada.')
        } else {
          state.error = humanError(error)
          state.statusText = ''
        }
      } finally {
        destroyJobTranslator(job)
        state.running = false
        state.job = null
        if (!destroyed) {
          renderTranslate()
          if (state.tab === 'translate') void renderReader()
        }
        if (state.afterJobAuto) {
          state.afterJobAuto = false
          setTimeout(() => { if (!destroyed) maybeAutoSelection() }, 0)
        }
      }
    }

    function maybeAutoSelection() {
      if (destroyed || !root || root.hidden || state.tab !== 'translate') return
      if (state.running || !state.selectionText) return
      const text = state.selectionText
      if (state.selectionTriedFor === text) return
      state.selectionTriedFor = text
      void startSelectionTranslation()
    }

    function cancelTranslation() {
      if (!state.running || !state.job) return
      try { state.job.controller.abort() } catch {}
      if (!state.afterJobAuto) setStatus('Cancelando la traducción…')
    }

    async function renderReader(options) {
      if (!refs) return
      const id = ++readerId
      const reset = !!(options && options.reset)
      const total = totalPages()
      updateViewButtons()
      renderPageControls()
      if (!total) {
        refs.reader.replaceChildren(emptyMessage('No hay un PDF abierto.'))
        renderSpeechControls()
        return
      }

      const selection = !!state.selectionText
      const page = state.page
      let original = selection ? state.selectionText : ''
      let loadFailed = false
      if (!selection) {
        refs.reader.setAttribute('aria-busy', 'true')
        refs.reader.replaceChildren(emptyMessage('Cargando texto…'))
        try {
          original = await readPage(page)
        } catch {
          loadFailed = true
          original = ''
        }
        if (id !== readerId || destroyed) return
      }

      const pair = currentPair()
      const translated = selection ? translatedForCurrent() : (pair ? getCachedPage(pair, page) : null)

      const blocks = []
      if (state.view === 'original') {
        blocks.push(textBlock('Original', original, noTextMessage(original, loadFailed)))
      } else if (state.view === 'translated') {
        blocks.push(textBlock('Traducción', translated, missingTranslationMessage(selection, original, loadFailed)))
      } else {
        blocks.push(textBlock('Original', original, noTextMessage(original, loadFailed)))
        blocks.push(textBlock('Traducción', translated, missingTranslationMessage(selection, original, loadFailed)))
      }
      refs.reader.replaceChildren(...blocks)
      refs.reader.removeAttribute('aria-busy')
      if (reset) refs.reader.scrollTop = 0
      renderSpeechControls()
    }

    function noTextMessage(original, loadFailed) {
      if (loadFailed) return 'No se pudo leer el texto de esta página.'
      return original && original.trim()
        ? ''
        : 'Esta página no tiene texto seleccionable. Si es un escaneo, ejecuta OCR.'
    }

    function missingTranslationMessage(selection, original, loadFailed) {
      if (loadFailed) return 'No se pudo leer el texto de esta página.'
      if (selection) return 'Sin traducción para esta selección. Pulsa «Traducir selección».'
      if (!original || !original.trim()) return 'Esta página no tiene texto que traducir.'
      const pair = currentPair()
      return pair
        ? 'Sin traducción para esta página. Usa «Reanudar traducción» o «Traducir documento».'
        : 'Elige los idiomas y traduce el documento.'
    }

    function emptyMessage(text) {
      const element = document.createElement('p')
      element.className = 'study-empty'
      element.textContent = text
      return element
    }

    function textBlock(label, text, missing) {
      const section = document.createElement('section')
      section.className = 'study-block'
      const heading = document.createElement('h4')
      heading.textContent = label
      const body = document.createElement('div')
      body.className = 'study-text'
      const value = typeof text === 'string' ? text.trim() : ''
      if (value) body.textContent = value
      else {
        body.classList.add('is-empty')
        body.textContent = missing || 'Sin texto.'
      }
      section.append(heading, body)
      return section
    }

    function renderSpeechControls() {
      if (!refs) return
      const speech = state.speech
      const translated = state.selectionText ? translatedForCurrent() : (currentPair() ? (getCachedPage(currentPair(), state.page) || '') : '')
      const canSpeak = typeof window.speechSynthesis !== 'undefined' &&
        typeof window.SpeechSynthesisUtterance !== 'undefined' &&
        state.view !== 'original' && !!translated.trim()
      refs.speak.disabled = !canSpeak
      refs.speak.title = state.view === 'original'
        ? 'Cambia a Traducido o Bilingüe para escuchar la traducción.'
        : canSpeak ? 'Escuchar la traducción de esta página' : 'No hay traducción que escuchar.'
      refs.pause.disabled = !speech.active
      refs.pause.textContent = speech.paused ? 'Reanudar' : 'Pausa'
      refs.stop.disabled = !speech.active
    }

    function findVoice(language) {
      const synth = window.speechSynthesis
      if (!synth || typeof synth.getVoices !== 'function') return null
      const base = String(language || '').toLowerCase().split('-')[0]
      const voices = synth.getVoices() || []
      return voices.find(voice => voice.localService && String(voice.lang || '').toLowerCase().replace('_', '-').startsWith(base)) ||
        voices.find(voice => String(voice.lang || '').toLowerCase().replace('_', '-').startsWith(base)) || null
    }

    function startSpeech() {
      if (bookBar && !state.selectionText && opts.listenTranslated) {
        close()
        opts.listenTranslated(state.page)
        return
      }
      if (typeof window.speechSynthesis === 'undefined' || typeof window.SpeechSynthesisUtterance === 'undefined') {
        notify('Este navegador no puede reproducir voz.')
        return
      }
      if (state.view === 'original') {
        notify('Cambia a la vista Traducido o Bilingüe para escuchar la traducción.')
        return
      }
      const text = translatedForCurrent()
      if (!text.trim()) {
        notify('No hay traducción que escuchar en esta página.')
        return
      }
      const chunks = splitForSpeech(text)
      if (!chunks.length) return
      stopSpeech()
      const speech = state.speech
      const id = ++speech.id
      const language = currentTarget()
      const voice = findVoice(language)
      speech.active = true
      speech.paused = false
      speech.queue = chunks
      speech.index = 0
      speech.utterance = null

      const next = () => {
        if (!speech.active || speech.id !== id) return
        if (speech.index >= speech.queue.length) {
          speech.active = false
          speech.paused = false
          speech.utterance = null
          renderSpeechControls()
          return
        }
        const chunk = speech.queue[speech.index++]
        const utterance = new SpeechSynthesisUtterance(chunk)
        utterance.lang = SPEECH_LOCALES[language] || language || 'es'
        if (voice) utterance.voice = voice
        utterance.rate = 1
        utterance.pitch = 1
        utterance.onend = () => {
          if (speech.active && speech.id === id) next()
        }
        utterance.onerror = event => {
          if (!speech.active || speech.id !== id) return
          if (event && (event.error === 'interrupted' || event.error === 'canceled')) return
          speech.active = false
          speech.paused = false
          speech.utterance = null
          renderSpeechControls()
          notify('No se pudo reproducir la traducción con la voz del dispositivo.')
        }
        speech.utterance = utterance
        window.speechSynthesis.speak(utterance)
        renderSpeechControls()
      }
      next()
    }

    function pauseSpeech() {
      const speech = state.speech
      if (!speech.active || typeof window.speechSynthesis === 'undefined') return
      if (speech.paused) {
        window.speechSynthesis.resume()
        speech.paused = false
      } else {
        window.speechSynthesis.pause()
        speech.paused = true
      }
      renderSpeechControls()
    }

    function stopSpeech() {
      const speech = state.speech
      const wasActive = speech.active || !!speech.utterance
      speech.id++
      speech.active = false
      speech.paused = false
      speech.queue = []
      speech.index = 0
      speech.utterance = null
      if (wasActive && typeof window.speechSynthesis !== 'undefined') {
        try { window.speechSynthesis.cancel() } catch {}
      }
      renderSpeechControls()
    }

    function downloadTranslation() {
      try {
        const pair = currentPair()
        let content = ''
        let name = 'traduccion.txt'
        if (state.selectionText) {
          const translated = translatedForCurrent()
          if (!translated.trim()) {
            notify('Todavía no hay una traducción de la selección.')
            return
          }
          content = `Selección\n\n${state.selectionText}\n\n---\n\n${translated}\n`
          name = `traduccion-seleccion-${pair ? pair.replace('>', '-') : 'texto'}.txt`
        } else {
          if (!pair) return notify('Todavía no hay una traducción guardada.')
          const pages = pagesFor(pair)
          const parts = []
          for (let page = 1; page <= totalPages(); page++) {
            const value = pages[String(page)]
            if (typeof value === 'string' && value.trim()) parts.push(`— Página ${page} —\n${value}`)
          }
          if (!parts.length) return notify('Todavía no hay una traducción guardada.')
          const [source, target] = pair.split('>')
          content = `${languageName(source)} → ${languageName(target)}\n\n${parts.join('\n\n')}\n`
          name = `traduccion-${pair.replace('>', '-')}.txt`
        }
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = name
        anchor.rel = 'noopener'
        anchor.style.display = 'none'
        document.body.append(anchor)
        anchor.click()
        anchor.remove()
        setTimeout(() => URL.revokeObjectURL(url), 30000)
      } catch {
        notify('No se pudo descargar la traducción.')
      }
    }

    function refreshPage(num) {
      pageReads.delete(num)
      for (const pages of Object.values(store.pages)) delete pages[num]
      syncBook()
      if (refs && !root.hidden && state.tab === 'translate') {
        renderTranslate()
        if (state.page === num) void renderReader()
      }
    }
    api = { open, close, destroy, refreshPage, translateBook, syncBook, spokenPage,
      get activePair() { return bookBar ? bookPair : '' }
    }
    studio.__studyInstance = api
    return api
  }
})()
