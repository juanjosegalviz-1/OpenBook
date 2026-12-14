/* OpenBook · traducción real sin conexión para inglés → español.
 *
 * Expone window.bookTranslator con la misma forma que la API Translator de
 * Chrome:
 *
 *   await bookTranslator.availability({sourceLanguage:'en', targetLanguage:'es'})
 *   const t = await bookTranslator.create({sourceLanguage:'en', targetLanguage:'es'})
 *   await t.translate('Hello world', {signal})
 *   t.destroy()
 *
 * El par en→es usa Bergamot (WASM) con el modelo base-memory de Firefox
 * Translations, incluido en vendor/translation/ y cargado bajo demanda desde
 * archivos locales. Los demás pares se delegan al Translator nativo del
 * navegador; window.Translator nunca se modifica.
 *
 * Todo funciona con file://: los binarios viajan como texto base64 dentro de
 * <script> locales (fetch/XHR están bloqueados para file://) y se descomprimen
 * con DecompressionStream antes de entrar en el motor.
 *
 * Incluir una sola vez: <script src="local-translator.js"></script>
 */
(function () {
  'use strict'

  const HERE = document.currentScript && document.currentScript.src
  const ROOT = new URL('vendor/translation/', HERE || document.baseURI)
  const SCRIPTS = {
    model: 'assets/model-en-es.js',
    lex: 'assets/lex-en-es.js',
    vocab: 'assets/vocab-en-es.js',
    wasm: 'assets/wasm.js',
    glue: 'assets/glue.js',
  }
  const BATCH_SIZE = 8
  const BATCH_CHARS = 1400
  const BLOCK_CHARS = 800
  const BLOCK_WORDS = 110

  const MAX_LENGTH_BREAK = 128
  const MODEL_CONFIG = [
    'beam-size: 2',
    'normalize: 1.0',
    'word-penalty: 0',
    'cpu-threads: 0',
    'gemm-precision: int8shiftAlphaAll',
    'skip-cost: true',
    'alignment: soft',
    'quiet: true',
    'quiet-translation: true',
    'max-length-break: ' + MAX_LENGTH_BREAK,
    'mini-batch-words: 1024',
    'workspace: 128',
    'max-length-factor: 2.0',
  ].join('\n') + '\n'

  const GEMM_FALLBACK = {
    int8_prepare_a: 'int8PrepareAFallback',
    int8_prepare_b: 'int8PrepareBFallback',
    int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
    int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
    int8_prepare_bias: 'int8PrepareBiasFallback',
    int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
    int8_select_columns_of_b: 'int8SelectColumnsOfBFallback',
  }

  const store = window.__bookTranslatorAssets || (window.__bookTranslatorAssets = {})
  const scriptLoads = new Map()
  let enginePromise = null

  const domError = (name, message) =>
    typeof DOMException === 'function' ? new DOMException(message, name) : Object.assign(new Error(message), { name })
  const abortReason = signal =>
    signal && signal.reason !== undefined ? signal.reason : domError('AbortError', 'La traducción se canceló.')
  const checkAbort = signal => {
    if (signal && signal.aborted) throw abortReason(signal)
  }

  function loadScript(file) {
    const url = new URL(file, ROOT).href
    if (scriptLoads.has(url)) return scriptLoads.get(url)
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = url
      script.async = true
      script.onload = () => {
        script.remove()
        resolve()
      }
      script.onerror = () => {
        script.remove()
        reject(domError('NetworkError', 'No se pudo cargar ' + file + '. Revisa vendor/translation/.'))
      }
      ;(document.head || document.documentElement).append(script)
    })
    promise.catch(() => scriptLoads.delete(url))
    scriptLoads.set(url, promise)
    return promise
  }

  async function asset(name) {
    if (typeof store[name] === 'string') return store[name]
    await loadScript(SCRIPTS[name])
    const value = store[name]
    if (typeof value !== 'string' || !value) {
      throw domError('DataError', 'El recurso de traducción ' + name + ' está vacío o dañado.')
    }
    return value
  }

  function base64Bytes(text) {
    const binary = atob(text)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 65536) {
      const end = Math.min(i + 65536, binary.length)
      for (let j = i; j < end; j++) bytes[j] = binary.charCodeAt(j)
    }
    return bytes
  }

  async function gunzip(bytes) {
    if (typeof DecompressionStream !== 'function') {
      throw domError('NotSupportedError', 'Este Chrome no puede descomprimir el modelo local (DecompressionStream).')
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  }

  async function binary(name) {
    const text = await asset(name)
    return gunzip(base64Bytes(text))
  }

  function aligned(Module, bytes, alignment) {
    const view = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const memory = new Module.AlignedMemory(view.byteLength, alignment)
    memory.getByteArrayView().set(view)
    return memory
  }

  async function initEngine([wasmBytes,modelBytes,lexBytes,vocabBytes]) {
    let readyResolve
    let readyReject
    const ready = new Promise((resolve, reject) => {
      readyResolve = resolve
      readyReject = reject
    })
    const Module = (self.Module = {
      wasmBinary: wasmBytes,
      print: function () {},
      printErr: function () {
        console.warn('[bergamot]', ...arguments)
      },
      onRuntimeInitialized: function () {
        readyResolve()
      },
      onAbort: function (what) {
        readyReject(new Error('El motor de traducción se detuvo: ' + what))
      },
    })

    Module.instantiateWasm = function (info, accept) {
      const wasmGemm = {}
      Object.keys(GEMM_FALLBACK).forEach(function (symbol) {
        wasmGemm[symbol] = function () {
          return Module.asm[GEMM_FALLBACK[symbol]].apply(null, arguments)
        }
      })
      const imports = Object.assign({}, info, { wasm_gemm: wasmGemm })
      WebAssembly.instantiate(wasmBytes, imports).then(
        function (result) {
          accept(result.instance)
        },
        function (error) {
          readyReject(error)
        }
      )
      return {}
    }

    loadGlue(Module)
    await ready

    const service = new Module.BlockingService({ cacheSize: 0 })
    const modelMemory = aligned(Module, modelBytes, 256)
    const lexMemory = aligned(Module, lexBytes, 64)
    const vocabMemory = aligned(Module, vocabBytes, 64)
    const vocabs = new Module.AlignedMemoryList()
    vocabs.push_back(vocabMemory)
    const model = new Module.TranslationModel(MODEL_CONFIG, modelMemory, lexMemory, vocabs, null)

    // Las memorias siguen vivas: TranslationModel trabaja sobre ellas.
    return { Module, service, model, memories: [modelMemory, lexMemory, vocabMemory] }
  }

  // BlockingService es síncrono. Aislarlo mantiene el visor y Cancelar disponibles
  // incluso cuando se traducen cientos de páginas seguidas desde file://.
  async function launchWorker() {
    const [glue,...buffers]=await Promise.all([asset('glue'),binary('wasm'),binary('model'),binary('lex'),binary('vocab')])
    const source=`
      const MODEL_CONFIG=${JSON.stringify(MODEL_CONFIG)}, GEMM_FALLBACK=${JSON.stringify(GEMM_FALLBACK)}
      function loadGlue(Module){\n${glue}\n}
      ${aligned}
      ${initEngine}
      ${translateBatch}
      let engine
      onmessage=async ({data:{id,payload}})=>{
        try{
          if(!engine)engine=initEngine(payload)
          const {Module,service,model}=await engine
          postMessage({id,result:id===0?null:translateBatch(Module,service,model,payload)})
        }catch(e){postMessage({id,error:e.message||String(e)})}
      }`
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
    const worker=new Worker(url)
    URL.revokeObjectURL(url)
    const pending=new Map()
    let sequence=0
    function request(payload,transfer=[]){
      const id=sequence++
      return new Promise((resolve,reject)=>{
        pending.set(id,{resolve,reject})
        worker.postMessage({id,payload},transfer)
      })
    }
    worker.onmessage=({data:{id,result,error}})=>{
      const call=pending.get(id)
      pending.delete(id)
      if(error)call.reject(new Error(error))
      else call.resolve(result)
    }
    worker.onerror=e=>{
      for(const call of pending.values())call.reject(new Error(e.message||'Error del traductor local.'))
      pending.clear()
      worker.terminate()
      enginePromise=null
    }
    for(const key of Object.keys(SCRIPTS))delete store[key]
    scriptLoads.clear()
    try {await request(buffers,buffers.map(b=>b.buffer))}
    catch(error){worker.terminate();throw error}
    return request
  }

  function startEngine() {
    if (!enginePromise) {
      enginePromise = launchWorker().catch(function (error) {
        enginePromise = null
        throw error
      })
    }
    return enginePromise
  }

  function splitLong(text) {
    const pieces = []
    let rest = text
    while (rest.length > BLOCK_CHARS) {
      let cut = rest.lastIndexOf(' ', BLOCK_CHARS)
      if (cut < BLOCK_CHARS * 0.5) {
        cut = rest.lastIndexOf(', ', BLOCK_CHARS)
        if (cut > 0) cut += 1
      }
      if (cut <= 0) cut = BLOCK_CHARS
      pieces.push(rest.slice(0, cut).trim())
      rest = rest.slice(cut).trim()
    }
    if (rest) pieces.push(rest)
    return pieces.length ? pieces : [text]
  }

  function sentenceParts(text) {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' })
      return Array.from(segmenter.segment(text), function (part) {
        return part.segment
      })
    }
    return text.match(/\s+|[^.!?…\s][^.!?…]*[.!?…]*/g) || [text]
  }

  const words = text => text.split(/\s+/).filter(Boolean).length

  // Conserva el contexto de cada párrafo: traduce frases juntas mientras quepan
  // en el límite del modelo, en vez de aislarlas una por una.
  function paragraphBlocks(text) {
    const blocks = []
    let current = ''
    sentenceParts(text).forEach(function (part) {
      const clean = part.trim()
      if (!clean) return
      splitLong(clean).forEach(function (piece) {
        if (!current) {
          current = piece
        } else if (words(current) + words(piece) <= BLOCK_WORDS && current.length + piece.length + 1 <= BLOCK_CHARS) {
          current += ' ' + piece
        } else {
          blocks.push(current)
          current = piece
        }
      })
    })
    if (current) blocks.push(current)
    return blocks
  }

  function paragraphs(text) {
    return text.split(/(\r?\n[ \t]*\r?\n+)/)
  }

  function makeBatches(texts) {
    const batches = []
    let index = 0
    while (index < texts.length) {
      const batch = []
      const positions = []
      let chars = 0
      while (index < texts.length && batch.length < BATCH_SIZE) {
        const text = texts[index]
        if (batch.length && chars + text.length > BATCH_CHARS) break
        batch.push(text)
        positions.push(index)
        chars += text.length
        index++
      }
      batches.push({ batch, positions })
    }
    return batches
  }

  function translateBatch(Module, service, model, texts) {
    const input = new Module.VectorString()
    const options = new Module.VectorResponseOptions()
    let responses
    try {
      for (let i = 0; i < texts.length; i++) {
        input.push_back(texts[i])
        options.push_back({ alignment: false, html: false, qualityScores: false })
      }
      responses = service.translate(model, input, options)
      const output = []
      for (let i = 0; i < texts.length; i++) {
        const response = responses.get(i)
        try { output.push(response.getTranslatedText().trim()) }
        finally { response.delete() }
      }
      return output
    } finally {
      if (responses) responses.delete()
      input.delete()
      options.delete()
    }
  }

  async function translateText(eng, text, signal) {
    const source = String(text == null ? '' : text)
    if (!source.trim()) return source
    const plans = []
    const inputs = []
    paragraphs(source).forEach(function (token) {
      if (!token) return
      if (/^\r?\n[ \t]*\r?\n+$/.test(token)) {
        plans.push({ raw: token })
        return
      }
      const lead = token.match(/^\s*/)[0]
      const trail = token.match(/\s*$/)[0]
      const core = token.slice(lead.length, token.length - trail.length)
      if (!core) {
        plans.push({ raw: token })
        return
      }
      const blocks = paragraphBlocks(core.replace(/\s+/g, ' '))
      plans.push({ lead: lead, trail: trail, start: inputs.length, count: blocks.length })
      Array.prototype.push.apply(inputs, blocks)
    })
    if (!inputs.length) return source

    const translated = new Array(inputs.length)
    const batches = makeBatches(inputs)
    for (let b = 0; b < batches.length; b++) {
      checkAbort(signal)
      const results = await eng(batches[b].batch)
      checkAbort(signal)
      for (let i = 0; i < results.length; i++) translated[batches[b].positions[i]] = results[i]
      // Deja respirar a la pestaña entre lotes de un texto largo.
      if (b + 1 < batches.length) await new Promise(function (resolve) { setTimeout(resolve, 0) })
    }

    return plans.map(function (plan) {
      if (plan.raw !== undefined) return plan.raw
      const text = translated.slice(plan.start, plan.start + plan.count).join(' ')
      return plan.lead + text + plan.trail
    }).join('')
  }

  function normalizeLanguage(tag) {
    return String(tag == null ? '' : tag).trim().toLowerCase().split(/[-_]/)[0]
  }

  function isEnglishSpanish(sourceLanguage, targetLanguage) {
    return normalizeLanguage(sourceLanguage) === 'en' && normalizeLanguage(targetLanguage) === 'es'
  }

  function legacyAvailability(value) {
    if (value === 'readily') return 'available'
    if (value === 'after-download') return 'downloadable'
    if (value === 'no') return 'unavailable'
    return value
  }

  async function availability(options) {
    const opts = options || {}
    if (isEnglishSpanish(opts.sourceLanguage, opts.targetLanguage)) return 'available'
    const native = window.Translator
    if (!native || typeof native.availability !== 'function') return 'unavailable'
    try {
      return legacyAvailability(await native.availability(opts))
    } catch (error) {
      return 'unavailable'
    }
  }

  async function delegateCreate(options) {
    const native = window.Translator
    if (!native || typeof native.create !== 'function') {
      throw domError('NotSupportedError', 'Este navegador no ofrece traducción para ese par de idiomas.')
    }
    const translator = await native.create(options)
    if (!translator || typeof translator.translate !== 'function') {
      throw domError('NotSupportedError', 'El traductor nativo no devolvió una sesión válida.')
    }
    return {
      translate: function (text, settings) {
        return translator.translate(text, settings)
      },
      destroy: function () {
        if (typeof translator.destroy === 'function') translator.destroy()
      },
    }
  }

  async function create(options) {
    const opts = options || {}
    const signal = opts.signal
    if (signal && signal.aborted) throw abortReason(signal)
    if (!isEnglishSpanish(opts.sourceLanguage, opts.targetLanguage)) return delegateCreate(opts)

    let destroyed = false
    let tail = Promise.resolve()
    startEngine().catch(function () {})

    function translate(text, settings) {
      const local = settings || {}
      if (destroyed) {
        return Promise.reject(domError('InvalidStateError', 'El traductor ya se destruyó.'))
      }
      if (local.signal && local.signal.aborted) return Promise.reject(abortReason(local.signal))
      const run = async function () {
        if (destroyed) throw domError('InvalidStateError', 'El traductor ya se destruyó.')
        checkAbort(local.signal)
        const eng = await startEngine()
        checkAbort(local.signal)
        if (destroyed) throw domError('InvalidStateError', 'El traductor ya se destruyó.')
        return translateText(eng, text, local.signal)
      }
      const result = tail.then(run, run)
      tail = result.catch(function () {})
      return result
    }

    return {
      translate: translate,
      destroy: function () {
        destroyed = true
      },
    }
  }

  window.bookTranslator = {
    availability: availability,
    create: create,
    prefetch: function () {
      return startEngine().then(function () {})
    },
  }
})()
