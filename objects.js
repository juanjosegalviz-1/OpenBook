/* objects.js — imágenes, flechas, formas y textos sobre las páginas del editor.
   Módulo clásico. No toca las demás herramientas: la capa solo captura el puntero
   cuando la herramienta activa pertenece a este módulo.

   window.createObjects({ studio, getPage, before, commit, notify })
     → { render(slot), choose(tool), destroy(), paint(num, ctx) }

   Los objetos viven en pData.objects con coordenadas normalizadas (0..1):
     { id, type:'image'|'arrow'|'rect'|'ellipse'|'label', ...estilo }
     imagen: x,y,w,h,src · flecha: x1,y1,x2,y2 · formas: x,y,w,h
     texto: x,y,text,size,bg · común: color,stroke,opacity */
;(() => {
  'use strict'

  const TYPES = ['image', 'arrow', 'rect', 'ellipse', 'label']
  const TOOLS = [...TYPES, 'object']
  const COLORS = ['#111827', '#2563eb', '#dc2626', '#16a34a', '#f59e0b', '#ec4899', '#8b5cf6', '#ffffff']
  const BACKGROUNDS = [
    { value: '', title: 'Sin fondo' },
    { value: '#fef08a', title: 'Amarillo' },
    { value: '#ffffff', title: 'Blanco' },
    { value: '#dbeafe', title: 'Azul' },
    { value: '#111827', title: 'Oscuro' }
  ]
  const TITLES = {
    image: 'Imagen',
    arrow: 'Flecha',
    rect: 'Rectángulo',
    ellipse: 'Óvalo',
    label: 'Texto'
  }
  const FONT = '600 %spx "Segoe UI", system-ui, sans-serif'
  const BASE_WIDTH = 760
  const MAX_IMAGE_SIDE = 1800
  const MAX_IMAGE_BYTES = 16 * 1024 * 1024
  // Mismos límites y formatos que acepta project-db.js al guardar y restaurar.
  const MAX_IMAGE_CHARS = 24 * 1024 * 1024
  const MAX_SOURCE_PIXELS = 50000000
  const SAVED_IMAGE_RE = /^data:image\/(?:png|jpeg|webp|gif);base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
  const OUTPUT_IMAGE_RE = /^data:image\/(?:png|jpeg|webp);base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
  const INPUT_MIMES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp']
  const MIN_SIZE = 0.012

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
  const number = (value, fallback) => {
    const n = Number(value)
    return Number.isFinite(n) ? n : fallback
  }
  const pct = value => `${(clamp(number(value, 0), 0, 1) * 100).toFixed(4)}%`

  function uid() {
    try {
      if (globalThis.crypto && globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID()
    } catch {}
    return 'ob-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9)
  }

  window.createObjects = function createObjects(config) {
    const { studio, getPage, before, commit, notify } = config || {}
    if (!studio || typeof studio.append !== 'function') {
      throw new Error('createObjects: falta el contenedor { studio }.')
    }

    const say = message => {
      if (typeof notify !== 'function') return
      try { notify(message) } catch {}
    }
    const safeBefore = () => {
      try {
        const snapshot = typeof before === 'function' ? before() : null
        return typeof snapshot === 'string' ? snapshot : null
      } catch (err) {
        console.warn('objects: no se pudo tomar la instantánea.', err)
        return null
      }
    }
    const safeCommit = snapshot => {
      if (snapshot == null || typeof commit !== 'function') return
      try { commit(snapshot) } catch (err) { console.warn('objects: no se pudo registrar el cambio.', err) }
    }

    function pageFor(num, create) {
      const n = Number(num)
      if (!Number.isFinite(n)) return null
      let page = null
      try { page = typeof getPage === 'function' ? getPage(n) : null } catch { page = null }
      if (!page || typeof page !== 'object') return null
      if (create && !Array.isArray(page.objects)) page.objects = []
      return page
    }

    function findObject(num, id) {
      const page = pageFor(num, false)
      if (!page || !Array.isArray(page.objects)) return null
      const obj = page.objects.find(item => item && item.id === id)
      return obj ? { obj, page } : null
    }

    const layers = new Map()
    const imageCache = new Map()
    const rangeSnaps = new Map()

    let tool = ''
    let placing = null
    let selection = null
    let editing = null
    let gesture = null
    let lastLabelPress = null

    const defaults = {
      color: '#dc2626',
      stroke: 3,
      opacity: 1,
      textColor: '#111827',
      textSize: 16,
      textBg: '#fef08a'
    }

    let panel = null
    let ui = null
    let fileInput = null
    let resizeObserver = null

    /* ── utilidades de imagen ───────────────────────────────────────────── */

    function isSavedImageSrc(src) {
      if (typeof src !== 'string' || src.length > MAX_IMAGE_CHARS) return false
      if (!/^data:image\/(?:png|jpeg|webp|gif);base64,/.test(src)) return false
      return SAVED_IMAGE_RE.test(src)
    }

    function formatError(message) {
      const error = new Error(message)
      error.userMessage = true
      return error
    }

    // Detecta el formato por la firma real de los bytes, no por la extensión ni el MIME declarado.
    function signatureOf(bytes) {
      if (!bytes || bytes.length < 12) return ''
      if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
          bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'png'
      if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
      const tag = index => String.fromCharCode(bytes[index], bytes[index + 1], bytes[index + 2], bytes[index + 3])
      if (tag(0) === 'RIFF' && tag(8) === 'WEBP') return 'webp'
      return ''
    }

    async function validateImageBlob(file) {
      if (!file || typeof file.slice !== 'function') throw formatError('La imagen no es válida.')
      if (!file.size || file.size > MAX_IMAGE_BYTES) {
        throw formatError(`La imagen supera el máximo de ${Math.round(MAX_IMAGE_BYTES / 1048576)} MB.`)
      }
      const declared = String(file.type || '').toLowerCase()
      if (declared && !INPUT_MIMES.includes(declared)) {
        throw formatError('Formato de imagen no admitido. Usa PNG, JPEG o WebP.')
      }
      const head = new Uint8Array(await file.slice(0, 12).arrayBuffer())
      const kind = signatureOf(head)
      if (!kind) throw formatError('Formato de imagen no admitido. Usa PNG, JPEG o WebP.')
      return kind
    }

    function ensureImage(src) {
      if (!src) return Promise.reject(new Error('Imagen sin datos.'))
      if (!isSavedImageSrc(src)) return Promise.reject(new Error('La imagen guardada no es válida.'))
      if (imageCache.has(src)) return imageCache.get(src)
      const task = new Promise((resolve, reject) => {
        const img = new Image()
        img.decoding = 'async'
        img.onload = () => {
          if (img.naturalWidth || img.width) resolve(img)
          else reject(new Error('La imagen no tiene dimensiones.'))
        }
        img.onerror = () => reject(new Error('No se pudo decodificar la imagen.'))
        img.src = src
      })
      imageCache.set(src, task)
      task.catch(() => {
        if (imageCache.get(src) === task) imageCache.delete(src)
      })
      return task
    }

    function fileToDataURL(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || ''))
        reader.onerror = () => reject(reader.error || new Error('No se pudo leer la imagen.'))
        reader.readAsDataURL(file)
      })
    }

    function encodeCanvas(canvas) {
      const qualities = [0.92, 0.82, 0.7]
      for (const quality of qualities) {
        let out = ''
        try { out = canvas.toDataURL('image/webp', quality) } catch {}
        if (out && out.startsWith('data:image/webp;') && out.length <= MAX_IMAGE_CHARS && OUTPUT_IMAGE_RE.test(out)) return out
        // Si el navegador no sabe codificar WebP, toDataURL devuelve PNG; se valida abajo.
        if (out && out.startsWith('data:image/png;') && out.length <= MAX_IMAGE_CHARS && OUTPUT_IMAGE_RE.test(out)) return out
      }
      let png = ''
      try { png = canvas.toDataURL('image/png') } catch {}
      if (png && png.length <= MAX_IMAGE_CHARS && OUTPUT_IMAGE_RE.test(png)) return png
      throw formatError('No se pudo preparar la imagen para guardarla.')
    }

    async function prepareImage(source) {
      let raw = ''
      if (typeof source === 'string') {
        if (!isSavedImageSrc(source)) throw formatError('La imagen no es válida.')
        raw = source
      } else {
        const kind = await validateImageBlob(source)
        const dataUrl = await fileToDataURL(source)
        const comma = dataUrl.indexOf(',')
        if (comma < 0) throw formatError('La imagen no es válida.')
        raw = `data:image/${kind};base64,` + dataUrl.slice(comma + 1)
      }
      const img = await ensureImage(raw)
      const naturalW = Number(img.naturalWidth || img.width || 0)
      const naturalH = Number(img.naturalHeight || img.height || 0)
      if (!(naturalW > 0 && naturalH > 0) || naturalW * naturalH > MAX_SOURCE_PIXELS) {
        throw formatError('La imagen es demasiado grande.')
      }
      const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(naturalW, naturalH))
      const width = Math.max(1, Math.round(naturalW * scale))
      const height = Math.max(1, Math.round(naturalH * scale))
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw formatError('El navegador no pudo preparar la imagen.')
      ctx.drawImage(img, 0, 0, width, height)
      const out = encodeCanvas(canvas)
      canvas.width = canvas.height = 0
      ensureImage(out).catch(() => {})
      return { src: out, width, height }
    }

    /* ── capa DOM ───────────────────────────────────────────────────────── */

    function layerFactor(layer) {
      const width = layer.clientWidth || layer.getBoundingClientRect().width || BASE_WIDTH
      return Math.max(0.05, width / BASE_WIDTH)
    }

    function findNode(layer, id) {
      if (!layer) return null
      const children = layer.children || []
      for (let index = 0; index < children.length; index++) {
        const node = children[index]
        if (node.dataset && node.dataset.obId === id) return node
      }
      return null
    }

    function addHandles(node, dirs) {
      for (const dir of dirs) {
        const handle = document.createElement('span')
        handle.className = 'ob-handle'
        handle.dataset.dir = dir
        handle.setAttribute('aria-hidden', 'true')
        node.append(handle)
      }
    }

    function applyStyleVars(node, obj) {
      const color = obj.color || (obj.type === 'label' ? '#111827' : '#dc2626')
      const bg = obj.bg && obj.bg !== 'transparent' && obj.bg !== 'none' ? obj.bg : 'transparent'
      node.style.setProperty('--ob-color', color)
      node.style.setProperty('--ob-stroke', String(number(obj.stroke, 3)))
      node.style.setProperty('--ob-size', String(number(obj.size, 16)))
      node.style.setProperty('--ob-bg', bg)
      node.style.setProperty('--ob-opacity', String(clamp(number(obj.opacity, 1), 0, 1)))
    }

    function applyBox(node, obj) {
      node.style.left = pct(number(obj.x, 0))
      node.style.top = pct(number(obj.y, 0))
      node.style.width = pct(number(obj.w, 0.2))
      node.style.height = pct(number(obj.h, 0.2))
    }

    // El texto nunca necesita salir por el borde derecho de la página.
    function labelMaxWidth(obj) {
      return clamp((1 - clamp(number(obj.x, 0), 0, 0.95)) * 100 - 2, 8, 80)
    }

    function layoutArrow(node, obj, layer) {
      const W = Math.max(1, layer.clientWidth || layer.getBoundingClientRect().width || 1)
      const H = Math.max(1, layer.clientHeight || layer.getBoundingClientRect().height || 1)
      const k = layerFactor(layer)
      const stroke = Math.max(1, number(obj.stroke, 3) * k)
      const x1 = clamp(number(obj.x1, 0), 0, 1) * W
      const y1 = clamp(number(obj.y1, 0), 0, 1) * H
      const x2 = clamp(number(obj.x2, 0), 0, 1) * W
      const y2 = clamp(number(obj.y2, 0), 0, 1) * H
      const dx = x2 - x1
      const dy = y2 - y1
      const length = Math.hypot(dx, dy)
      const angle = Math.atan2(dy, dx)
      const headLength = Math.max(8, stroke * 3.4)
      const headWidth = Math.max(7, stroke * 2.8)
      const line = node.querySelector('.ob-arrow-line')
      const head = node.querySelector('.ob-arrow-head')
      if (line) {
        line.style.left = x1 + 'px'
        line.style.top = (y1 - stroke / 2) + 'px'
        line.style.width = length + 'px'
        line.style.height = stroke + 'px'
        line.style.transform = `rotate(${angle}rad)`
      }
      if (head) {
        head.style.width = headLength + 'px'
        head.style.height = headWidth + 'px'
        head.style.left = (x2 - headLength) + 'px'
        head.style.top = (y2 - headWidth / 2) + 'px'
        head.style.transform = `rotate(${angle}rad)`
      }
      const p1 = node.querySelector('.ob-handle[data-dir="p1"]')
      const p2 = node.querySelector('.ob-handle[data-dir="p2"]')
      if (p1) {
        p1.style.left = pct(obj.x1)
        p1.style.top = pct(obj.y1)
      }
      if (p2) {
        p2.style.left = pct(obj.x2)
        p2.style.top = pct(obj.y2)
      }
    }

    function buildNode(obj, num, layer) {
      if (!obj || !TYPES.includes(obj.type)) return null
      if (!obj.id) obj.id = uid()
      const node = document.createElement('div')
      node.className = `ob-node ob-${obj.type}`
      node.dataset.obId = obj.id
      if (selection && selection.num === num && selection.id === obj.id) node.classList.add('is-selected')

      if (obj.type === 'image') {
        if (!isSavedImageSrc(obj.src)) return null
        const img = document.createElement('img')
        img.className = 'ob-img'
        img.alt = ''
        img.decoding = 'async'
        img.draggable = false
        img.src = obj.src
        node.append(img)
        applyBox(node, obj)
        applyStyleVars(node, obj)
        addHandles(node, ['nw', 'ne', 'sw', 'se'])
        ensureImage(obj.src).catch(() => {})
        return node
      }

      if (obj.type === 'label') {
        const box = document.createElement('div')
        box.className = 'ob-label-box'
        const text = document.createElement('span')
        text.className = 'ob-label-text'
        text.textContent = String(obj.text || '')
        box.append(text)
        node.append(box)
        node.style.left = pct(number(obj.x, 0))
        node.style.top = pct(number(obj.y, 0))
        node.style.maxWidth = labelMaxWidth(obj) + '%'
        applyStyleVars(node, obj)
        return node
      }

      if (obj.type === 'arrow') {
        const values = [obj.x1, obj.y1, obj.x2, obj.y2]
        if (values.some(value => !Number.isFinite(Number(value)))) return null
        const line = document.createElement('span')
        line.className = 'ob-arrow-line'
        const head = document.createElement('span')
        head.className = 'ob-arrow-head'
        node.append(line, head)
        applyStyleVars(node, obj)
        addHandles(node, ['p1', 'p2'])
        layoutArrow(node, obj, layer)
        return node
      }

      node.classList.add('ob-shape', obj.type === 'ellipse' ? 'ob-ellipse' : 'ob-rect')
      const box = document.createElement('span')
      box.className = 'ob-shape-box'
      node.append(box)
      applyBox(node, obj)
      applyStyleVars(node, obj)
      addHandles(node, ['nw', 'ne', 'sw', 'se'])
      return node
    }

    function renderPage(num) {
      num = Number(num)
      const layer = layers.get(num)
      if (!layer || !layer.isConnected) return
      const page = pageFor(num, false)
      const objects = page && Array.isArray(page.objects) ? page.objects : []
      if (selection && selection.num === num && !objects.some(obj => obj && obj.id === selection.id)) {
        selection = null
        hidePanel()
      }
      const fragment = document.createDocumentFragment()
      for (const obj of objects) {
        const node = buildNode(obj, num, layer)
        if (node) fragment.append(node)
      }
      layer.replaceChildren(fragment)
      refreshLayerMetrics(layer)
      if (selection && selection.num === num) syncPanel()
    }

    function refreshLayerMetrics(layer) {
      if (!layer || !layer.isConnected) return
      const k = layerFactor(layer)
      layer.style.setProperty('--ob-k', k.toFixed(4))
      const num = Number(layer.dataset.obPage)
      const arrows = layer.querySelectorAll('.ob-arrow')
      for (const node of arrows) {
        const found = findObject(num, node.dataset.obId)
        if (found) layoutArrow(node, found.obj, layer)
      }
      if (selection && selection.num === num) schedulePosition()
    }

    function applyLayerState(layer) {
      if (!layer) return
      const active = TOOLS.includes(tool)
      layer.classList.toggle('is-active', active)
      layer.classList.toggle('ob-tool-object', tool === 'object')
      layer.classList.toggle('ob-tool-draw', tool === 'arrow' || tool === 'rect' || tool === 'ellipse')
      layer.classList.toggle('ob-tool-label', tool === 'label')
      layer.classList.toggle('ob-tool-image', tool === 'image')
      layer.classList.toggle('is-placing', tool === 'image' && !!placing)
    }

    function applyLayerStateAll() {
      for (const layer of layers.values()) applyLayerState(layer)
    }

    function ensureLayer(slot) {
      const num = Number(slot.num)
      if (!Number.isFinite(num) || !slot.wrap) return null
      if (!slot.wrap.dataset.page) slot.wrap.dataset.page = String(num)
      let layer = layers.get(num)
      if (layer && (!layer.isConnected || layer.parentElement !== slot.wrap)) {
        if (resizeObserver && layer.parentElement) resizeObserver.unobserve(layer.parentElement)
        layer.remove()
        layers.delete(num)
        layer = null
      }
      if (!layer) {
        layer = document.createElement('div')
        layer.className = 'ob-layer'
        layer.dataset.obPage = String(num)
        layer.addEventListener('pointerdown', event => onLayerPointerDown(event, num, layer))
        layer.addEventListener('dblclick', event => onLayerDoubleClick(event, num, layer))
        slot.wrap.append(layer)
        layers.set(num, layer)
        if (resizeObserver) resizeObserver.observe(slot.wrap)
      }
      layer.dataset.obPage = String(num)
      applyLayerState(layer)
      return layer
    }

    function render(slot) {
      if (!slot || !slot.wrap) return null
      if (editing && editing.node && !editing.node.isConnected) dropEditing()
      ensureChrome()
      const layer = ensureLayer(slot)
      if (!layer) return null
      renderPage(slot.num)
      return layer
    }

    /* ── selección y panel ──────────────────────────────────────────────── */

    function currentSelection() {
      if (!selection) return null
      const found = findObject(selection.num, selection.id)
      if (!found) {
        selection = null
        hidePanel()
        return null
      }
      return {
        num: selection.num,
        obj: found.obj,
        layer: layers.get(selection.num) || null
      }
    }

    function syncDefaults(obj) {
      defaults.opacity = clamp(number(obj.opacity, 1), 0, 1)
      if (obj.type === 'label') {
        defaults.textColor = obj.color || defaults.textColor
        defaults.textSize = number(obj.size, defaults.textSize)
        defaults.textBg = obj.bg || ''
      } else if (obj.type !== 'image') {
        defaults.color = obj.color || defaults.color
        defaults.stroke = number(obj.stroke, defaults.stroke)
      }
    }

    function select(num, id) {
      const found = findObject(num, id)
      if (!found) return
      const previous = selection
      selection = { num: Number(num), id }
      syncDefaults(found.obj)
      if (previous && previous.num !== selection.num) renderPage(previous.num)
      renderPage(selection.num)
      syncPanel()
    }

    function clearSelection() {
      if (!selection) {
        hidePanel()
        return
      }
      const previous = selection
      selection = null
      hidePanel()
      renderPage(previous.num)
    }

    function updateNode(found) {
      if (!found) return
      const layer = found.layer || layers.get(found.num)
      const node = findNode(layer, found.obj.id)
      if (!node) return
      const obj = found.obj
      applyStyleVars(node, obj)
      if (obj.type === 'arrow') {
        layoutArrow(node, obj, layer)
      } else if (obj.type === 'label') {
        node.style.left = pct(number(obj.x, 0))
        node.style.top = pct(number(obj.y, 0))
        node.style.maxWidth = labelMaxWidth(obj) + '%'
        const text = node.querySelector('.ob-label-text')
        if (text && (!editing || editing.id !== obj.id) && text.textContent !== String(obj.text || '')) {
          text.textContent = String(obj.text || '')
        }
      } else {
        applyBox(node, obj)
      }
      schedulePosition()
    }

    function syncPanel() {
      if (!panel) return
      const found = currentSelection()
      if (!found || tool !== 'object') {
        hidePanel()
        return
      }
      const obj = found.obj
      const isLabel = obj.type === 'label'
      const isImage = obj.type === 'image'
      ui.kind.textContent = TITLES[obj.type] || 'Objeto'
      ui.edit.hidden = !isLabel
      ui.rows.colors.hidden = isImage
      ui.rows.stroke.hidden = isImage || isLabel
      ui.rows.opacity.hidden = false
      ui.rows.size.hidden = !isLabel
      ui.rows.bg.hidden = !isLabel

      ui.stroke.value = String(Math.round(number(obj.stroke, 3)))
      ui.strokeOut.textContent = String(Math.round(number(obj.stroke, 3)))
      ui.opacity.value = String(Math.round(clamp(number(obj.opacity, 1), 0, 1) * 100))
      ui.opacityOut.textContent = Math.round(clamp(number(obj.opacity, 1), 0, 1) * 100) + '%'
      ui.size.value = String(Math.round(number(obj.size, 16)))
      ui.sizeOut.textContent = String(Math.round(number(obj.size, 16)))

      const color = String(obj.color || (isLabel ? '#111827' : '#dc2626')).toLowerCase()
      ui.colors.querySelectorAll('.ob-swatch').forEach(button => {
        button.classList.toggle('active', button.dataset.color.toLowerCase() === color)
      })
      const bg = String(obj.bg || '').toLowerCase()
      ui.bgs.querySelectorAll('.ob-bgsw').forEach(button => {
        button.classList.toggle('active', String(button.dataset.bg || '').toLowerCase() === bg)
      })
      panel.hidden = false
      schedulePosition()
    }

    function hidePanel() {
      if (panel) panel.hidden = true
      flushRanges()
    }

    function flushRanges() {
      if (!rangeSnaps.size) return
      for (const snapshot of rangeSnaps.values()) safeCommit(snapshot)
      rangeSnaps.clear()
    }

    let positionQueued = false
    function schedulePosition() {
      if (positionQueued || !panel || panel.hidden) return
      positionQueued = true
      requestAnimationFrame(() => {
        positionQueued = false
        positionPanel()
      })
    }

    function selectionRect(num, obj) {
      const layer = layers.get(num)
      if (!layer) return null
      if (obj.type === 'arrow') {
        const box = layer.getBoundingClientRect()
        const x1 = clamp(number(obj.x1, 0), 0, 1) * box.width
        const y1 = clamp(number(obj.y1, 0), 0, 1) * box.height
        const x2 = clamp(number(obj.x2, 0), 0, 1) * box.width
        const y2 = clamp(number(obj.y2, 0), 0, 1) * box.height
        return {
          left: box.left + Math.min(x1, x2),
          top: box.top + Math.min(y1, y2),
          right: box.left + Math.max(x1, x2),
          bottom: box.top + Math.max(y1, y2),
          width: Math.abs(x2 - x1),
          height: Math.abs(y2 - y1)
        }
      }
      const node = findNode(layer, obj.id)
      return node ? node.getBoundingClientRect() : null
    }

    function panelSafeTop() {
      let top = 8
      studio.querySelectorAll('.sn-bar, .sn-tools').forEach(node => {
        const rect = node.getBoundingClientRect()
        if (rect.height > 0) top = Math.max(top, rect.bottom + 8)
      })
      return top
    }

    function positionPanel() {
      if (!panel || panel.hidden) return
      const found = currentSelection()
      if (!found) return
      const rect = selectionRect(found.num, found.obj)
      if (!rect) return
      const width = panel.offsetWidth
      const height = panel.offsetHeight
      const safeTop = panelSafeTop()
      const maxTop = Math.max(8, window.innerHeight - height - 8)
      const minTop = Math.min(safeTop, maxTop)
      let left = rect.left + rect.width / 2 - width / 2
      let top = rect.top - height - 12
      if (top < minTop) top = rect.bottom + 12
      if (top < minTop) top = minTop
      left = clamp(left, 8, Math.max(8, window.innerWidth - width - 8))
      top = clamp(top, minTop, maxTop)
      panel.style.left = Math.round(left) + 'px'
      panel.style.top = Math.round(top) + 'px'
    }

    /* ── panel compacto ─────────────────────────────────────────────────── */

    function wireRange(input, apply) {
      const arm = () => {
        // Al tocar el control, el texto en edición se confirma antes de guardar la instantánea.
        if (editing) finishEditing(false)
        if (!rangeSnaps.has(input)) rangeSnaps.set(input, safeBefore())
      }
      input.addEventListener('pointerdown', arm)
      input.addEventListener('keydown', arm)
      input.addEventListener('input', () => {
        arm()
        const found = currentSelection()
        if (!found) return
        apply(found, Number(input.value))
        syncPanel()
      })
      input.addEventListener('change', () => {
        const snapshot = rangeSnaps.get(input)
        rangeSnaps.delete(input)
        if (snapshot != null) safeCommit(snapshot)
      })
    }

    function ensureChrome() {
      if (!panel) {
        panel = document.createElement('div')
        panel.className = 'ob-panel'
        panel.hidden = true
        panel.innerHTML = `
          <div class="ob-head">
            <span class="ob-kind"></span>
            <button type="button" class="ob-edit" data-ob="edit" title="Editar el texto">Editar</button>
            <button type="button" class="ob-del" data-ob="delete" title="Eliminar el objeto (Supr)">Eliminar</button>
          </div>
          <div class="ob-row ob-colors" data-row="colors" aria-label="Color del objeto"></div>
          <label class="ob-row" data-row="stroke"><span>Grosor</span><input type="range" min="1" max="14" step="1" data-ob="stroke" aria-label="Grosor"><output></output></label>
          <label class="ob-row" data-row="opacity"><span>Opacidad</span><input type="range" min="0" max="100" step="1" data-ob="opacity" aria-label="Opacidad"><output></output></label>
          <label class="ob-row" data-row="size"><span>Tamaño</span><input type="range" min="10" max="48" step="1" data-ob="size" aria-label="Tamaño del texto"><output></output></label>
          <div class="ob-row" data-row="bg"><span>Fondo</span><div class="ob-bgs" aria-label="Fondo del texto"></div></div>
        `
        ui = {
          kind: panel.querySelector('.ob-kind'),
          edit: panel.querySelector('[data-ob="edit"]'),
          delete: panel.querySelector('[data-ob="delete"]'),
          colors: panel.querySelector('[data-row="colors"]'),
          bgs: panel.querySelector('.ob-bgs'),
          stroke: panel.querySelector('[data-ob="stroke"]'),
          strokeOut: panel.querySelector('[data-row="stroke"] output'),
          opacity: panel.querySelector('[data-ob="opacity"]'),
          opacityOut: panel.querySelector('[data-row="opacity"] output'),
          size: panel.querySelector('[data-ob="size"]'),
          sizeOut: panel.querySelector('[data-row="size"] output'),
          rows: {}
        }
        panel.querySelectorAll('[data-row]').forEach(row => { ui.rows[row.dataset.row] = row })
        ui.colors.innerHTML = COLORS.map(color =>
          `<button type="button" class="ob-swatch" data-color="${color}" style="--c:${color}" title="${color}" aria-label="Color ${color}"></button>`
        ).join('')
        ui.bgs.innerHTML = BACKGROUNDS.map(item =>
          `<button type="button" class="ob-bgsw${item.value ? '' : ' is-none'}" data-bg="${item.value}" title="${item.title}" aria-label="${item.title}" style="--ob-bg-value:${item.value || 'transparent'}"></button>`
        ).join('')

        ui.colors.addEventListener('click', event => {
          const button = event.target.closest('[data-color]')
          if (!button) return
          const found = currentSelection()
          if (!found) return
          const value = button.dataset.color
          if (found.obj.color === value) return
          const snapshot = safeBefore()
          found.obj.color = value
          if (found.obj.type === 'label') defaults.textColor = found.obj.color
          else defaults.color = found.obj.color
          updateNode(found)
          syncPanel()
          safeCommit(snapshot)
        })

        ui.bgs.addEventListener('click', event => {
          const button = event.target.closest('[data-bg]')
          if (!button) return
          const found = currentSelection()
          if (!found || found.obj.type !== 'label') return
          const snapshot = safeBefore()
          const value = button.dataset.bg || ''
          found.obj.bg = value
          defaults.textBg = value
          // El fondo oscuro pide tinta clara y los fondos claros piden tinta oscura.
          if (value === '#111827' && found.obj.color === '#111827') {
            found.obj.color = '#ffffff'
            defaults.textColor = '#ffffff'
          } else if (value && value !== '#111827' && found.obj.color === '#ffffff') {
            found.obj.color = '#111827'
            defaults.textColor = '#111827'
          }
          updateNode(found)
          syncPanel()
          safeCommit(snapshot)
        })

        ui.delete.addEventListener('click', deleteSelection)
        ui.edit.addEventListener('click', () => {
          const found = currentSelection()
          if (found && found.obj.type === 'label') beginLabelEdit(found.num, found.obj.id)
        })

        wireRange(ui.stroke, (found, value) => {
          if (found.obj.type === 'image' || found.obj.type === 'label') return
          found.obj.stroke = clamp(value, 1, 14)
          defaults.stroke = found.obj.stroke
          updateNode(found)
        })
        wireRange(ui.opacity, (found, value) => {
          found.obj.opacity = clamp(value / 100, 0, 1)
          defaults.opacity = found.obj.opacity
          updateNode(found)
        })
        wireRange(ui.size, (found, value) => {
          if (found.obj.type !== 'label') return
          found.obj.size = clamp(value, 10, 48)
          defaults.textSize = found.obj.size
          updateNode(found)
        })

        fileInput = document.createElement('input')
        fileInput.type = 'file'
        fileInput.accept = 'image/png,image/jpeg,image/webp'
        fileInput.className = 'ob-file'
        fileInput.hidden = true
        fileInput.addEventListener('change', onPickFile)
      }
      if (panel.parentElement !== studio) studio.append(panel)
      if (!fileInput) {
        fileInput = document.createElement('input')
        fileInput.type = 'file'
        fileInput.accept = 'image/png,image/jpeg,image/webp'
        fileInput.className = 'ob-file'
        fileInput.hidden = true
        fileInput.addEventListener('change', onPickFile)
      }
      if (fileInput.parentElement !== studio) studio.append(fileInput)
    }

    async function onPickFile() {
      const file = fileInput && fileInput.files ? fileInput.files[0] : null
      if (fileInput) fileInput.value = ''
      if (!file || tool !== 'image') return
      try {
        const prepared = await prepareImage(file)
        if (tool !== 'image' || studio.hidden) return
        placing = prepared
        applyLayerStateAll()
        say('Haz clic o arrastra sobre la página para colocar la imagen.')
      } catch (err) {
        if (!err?.userMessage) console.warn('objects:', err)
        say(err?.userMessage ? err.message : 'No se pudo abrir la imagen.')
      }
    }

    function deleteSelection() {
      const found = currentSelection()
      if (!found) return
      const page = pageFor(found.num, false)
      if (!page || !Array.isArray(page.objects)) return
      const index = page.objects.indexOf(found.obj)
      if (index < 0) return
      const snapshot = safeBefore()
      page.objects.splice(index, 1)
      selection = null
      hidePanel()
      renderPage(found.num)
      safeCommit(snapshot)
    }

    /* ── edición de texto ───────────────────────────────────────────────── */

    function normalizeText(value) {
      return String(value || '')
        .replace(/\u00a0/g, ' ')
        .replace(/\r/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    }

    function dropEditing() {
      if (!editing) return
      const current = editing
      editing = null
      if (!current.el) return
      current.el.removeEventListener('input', current.onInput)
      current.el.removeEventListener('keydown', current.onKey)
      current.el.removeEventListener('blur', current.onBlur)
      current.el.removeAttribute('contenteditable')
      current.node?.classList.remove('is-editing')
    }

    function finishEditing(cancel) {
      if (!editing) return
      const current = editing
      dropEditing()
      const found = findObject(current.num, current.id)
      let changed = false
      if (found) {
        const page = pageFor(current.num, false)
        const raw = current.el && current.el.isConnected ? current.el.innerText : current.text
        const text = cancel ? current.original : normalizeText(raw)
        if (cancel) {
          if (current.created) {
            if (page && Array.isArray(page.objects)) {
              const index = page.objects.indexOf(found.obj)
              if (index >= 0) page.objects.splice(index, 1)
            }
          } else {
            found.obj.text = current.original
          }
        } else if (!text) {
          if (page && Array.isArray(page.objects)) {
            const index = page.objects.indexOf(found.obj)
            if (index >= 0) page.objects.splice(index, 1)
          }
          changed = !current.created
        } else {
          found.obj.text = text
          changed = current.created || text !== current.original
        }
      }
      renderPage(current.num)
      if (changed) safeCommit(current.snap)
    }

    // Al cerrar el editor se conserva lo escrito, sin registrar un paso de deshacer.
    function settleEditingOnDestroy() {
      if (!editing) return
      const current = editing
      const found = findObject(current.num, current.id)
      if (found) {
        const page = pageFor(current.num, false)
        const raw = current.el && current.el.isConnected ? current.el.innerText : current.text
        const text = normalizeText(raw)
        const remove = () => {
          if (!page || !Array.isArray(page.objects)) return
          const index = page.objects.indexOf(found.obj)
          if (index >= 0) page.objects.splice(index, 1)
        }
        if (current.cancelled) {
          if (current.created) remove()
          else found.obj.text = current.original
        } else if (!text) {
          remove()
        } else {
          found.obj.text = text
        }
      }
      dropEditing()
    }

    function beginLabelEdit(num, id, snapshotFromCreate) {
      finishEditing(false)
      let found = findObject(num, id)
      if (!found || found.obj.type !== 'label') return
      if (tool === 'object' && (!selection || selection.num !== Number(num) || selection.id !== id)) {
        select(num, id)
        found = findObject(num, id)
      }
      const layer = layers.get(Number(num))
      const node = findNode(layer, id)
      if (!node) return
      const el = node.querySelector('.ob-label-text')
      if (!el) return
      const original = String(found.obj.text || '')
      const snapshot = snapshotFromCreate != null ? snapshotFromCreate : safeBefore()
      node.classList.add('is-editing')
      el.contentEditable = 'true'
      el.spellcheck = false
      el.textContent = original
      const state = {
        num: Number(num),
        id,
        obj: found.obj,
        node,
        el,
        original,
        text: original,
        snap: snapshot,
        created: snapshotFromCreate != null,
        cancelled: false,
        onInput: null,
        onKey: null,
        onBlur: null
      }
      state.onInput = () => {
        state.text = el.innerText
        // Se refleja en pData mientras se escribe para no perder el texto si se cierra el editor.
        if (state.obj) state.obj.text = state.text
        schedulePosition()
      }
      state.onKey = event => {
        event.stopPropagation()
        if (event.key === 'Escape') {
          event.preventDefault()
          state.cancelled = true
          el.blur()
        } else if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault()
          el.blur()
        }
      }
      state.onBlur = () => finishEditing(state.cancelled)
      editing = state
      el.addEventListener('input', state.onInput)
      el.addEventListener('keydown', state.onKey)
      el.addEventListener('blur', state.onBlur)
      el.focus()
      const range = document.createRange()
      range.selectNodeContents(el)
      if (snapshotFromCreate == null) range.collapse(false)
      const sel = window.getSelection()
      if (sel) {
        sel.removeAllRanges()
        sel.addRange(range)
      }
    }

    /* ── gestos ─────────────────────────────────────────────────────────── */

    function pointIn(layer, event) {
      const rect = layer.getBoundingClientRect()
      const width = Math.max(1, rect.width)
      const height = Math.max(1, rect.height)
      return {
        x: clamp((event.clientX - rect.left) / width, 0, 1),
        y: clamp((event.clientY - rect.top) / height, 0, 1),
        width,
        height
      }
    }

    function endGesture() {
      if (!gesture) return
      const current = gesture
      gesture = null
      window.removeEventListener('pointermove', current.move)
      window.removeEventListener('pointerup', current.finish)
      window.removeEventListener('pointercancel', current.finish)
      try { current.layer.releasePointerCapture(current.pointerId) } catch {}
    }

    function beginPointer(event, layer, handlers) {
      endGesture()
      const pointerId = event.pointerId
      const move = ev => {
        if (ev.pointerId !== pointerId) return
        if (ev.cancelable) ev.preventDefault()
        if (handlers.move) handlers.move(ev)
      }
      const finish = ev => {
        if (ev && ev.pointerId !== pointerId) return
        endGesture()
        if (handlers.end) handlers.end(ev)
      }
      gesture = { pointerId, layer, move, finish }
      window.addEventListener('pointermove', move, { passive: false })
      window.addEventListener('pointerup', finish)
      window.addEventListener('pointercancel', finish)
      try { layer.setPointerCapture(pointerId) } catch {}
    }

    function geometryOf(obj) {
      if (obj.type === 'arrow') {
        return {
          x1: number(obj.x1, 0),
          y1: number(obj.y1, 0),
          x2: number(obj.x2, 0),
          y2: number(obj.y2, 0)
        }
      }
      return {
        x: number(obj.x, 0),
        y: number(obj.y, 0),
        w: number(obj.w, 0),
        h: number(obj.h, 0)
      }
    }

    function startMove(event, num, layer, obj) {
      const snapshot = safeBefore()
      const start = pointIn(layer, event)
      const initial = geometryOf(obj)
      let moved = false
      beginPointer(event, layer, {
        move(ev) {
          const point = pointIn(layer, ev)
          let dx = point.x - start.x
          let dy = point.y - start.y
          if (!moved && (Math.abs(dx) * point.width > 2 || Math.abs(dy) * point.height > 2)) {
            moved = true
            lastLabelPress = null
          }
          if (!moved) return
          if (obj.type === 'arrow') {
            const minX = Math.min(initial.x1, initial.x2)
            const maxX = Math.max(initial.x1, initial.x2)
            const minY = Math.min(initial.y1, initial.y2)
            const maxY = Math.max(initial.y1, initial.y2)
            dx = clamp(dx, -minX, 1 - maxX)
            dy = clamp(dy, -minY, 1 - maxY)
            obj.x1 = initial.x1 + dx
            obj.y1 = initial.y1 + dy
            obj.x2 = initial.x2 + dx
            obj.y2 = initial.y2 + dy
          } else if (obj.type === 'label') {
            obj.x = clamp(initial.x + dx, 0, 0.9)
            obj.y = clamp(initial.y + dy, 0, 1)
          } else {
            obj.x = clamp(initial.x + dx, 0, Math.max(0, 1 - initial.w))
            obj.y = clamp(initial.y + dy, 0, Math.max(0, 1 - initial.h))
          }
          updateNode({ num, obj, layer })
        },
        end() {
          if (!moved) return
          renderPage(num)
          safeCommit(snapshot)
        }
      })
    }

    function startResize(event, num, layer, obj, dir) {
      lastLabelPress = null
      const snapshot = safeBefore()
      const initial = geometryOf(obj)
      let changed = false
      beginPointer(event, layer, {
        move(ev) {
          const point = pointIn(layer, ev)
          if (obj.type === 'arrow') {
            if (dir === 'p1') {
              obj.x1 = point.x
              obj.y1 = point.y
            } else {
              obj.x2 = point.x
              obj.y2 = point.y
            }
          } else {
            const right = initial.x + initial.w
            const bottom = initial.y + initial.h
            const anchorX = dir.includes('w') ? right : initial.x
            const anchorY = dir.includes('n') ? bottom : initial.y
            let x = Math.min(point.x, anchorX)
            let y = Math.min(point.y, anchorY)
            let w = Math.abs(point.x - anchorX)
            let h = Math.abs(point.y - anchorY)
            if (obj.type === 'image' && !ev.shiftKey) {
              const aspect = initial.h > 0 ? initial.w / initial.h : 1
              if (w / Math.max(h, 0.0001) > aspect) w = h * aspect
              else h = w / aspect
              x = dir.includes('w') ? anchorX - w : anchorX
              y = dir.includes('n') ? anchorY - h : anchorY
            }
            w = clamp(w, MIN_SIZE, 1)
            h = clamp(h, MIN_SIZE, 1)
            x = clamp(x, 0, Math.max(0, 1 - w))
            y = clamp(y, 0, Math.max(0, 1 - h))
            obj.x = x
            obj.y = y
            obj.w = w
            obj.h = h
          }
          changed = true
          updateNode({ num, obj, layer })
        },
        end() {
          if (!changed) return
          renderPage(num)
          safeCommit(snapshot)
        }
      })
    }

    function startCreate(event, num, layer, type) {
      const snapshot = safeBefore()
      const start = pointIn(layer, event)
      const temp = type === 'arrow'
        ? {
            id: uid(),
            type,
            x1: start.x,
            y1: start.y,
            x2: start.x,
            y2: start.y,
            color: defaults.color,
            stroke: defaults.stroke,
            opacity: defaults.opacity
          }
        : {
            id: uid(),
            type,
            x: start.x,
            y: start.y,
            w: MIN_SIZE,
            h: MIN_SIZE,
            color: defaults.color,
            stroke: defaults.stroke,
            opacity: defaults.opacity
          }
      const preview = buildNode(temp, num, layer)
      if (!preview) return
      preview.classList.add('is-preview')
      layer.append(preview)
      let moved = false
      beginPointer(event, layer, {
        move(ev) {
          const point = pointIn(layer, ev)
          if (!moved && (Math.abs(point.x - start.x) * point.width > 3 || Math.abs(point.y - start.y) * point.height > 3)) {
            moved = true
          }
          if (!moved) return
          if (type === 'arrow') {
            temp.x2 = point.x
            temp.y2 = point.y
          } else {
            temp.x = Math.min(start.x, point.x)
            temp.y = Math.min(start.y, point.y)
            temp.w = Math.abs(point.x - start.x)
            temp.h = Math.abs(point.y - start.y)
          }
          updateNode({ num, obj: temp, layer })
        },
        end(ev) {
          preview.remove()
          if (!moved || (ev && ev.type === 'pointercancel')) return
          const W = layer.clientWidth || 1
          const H = layer.clientHeight || 1
          const valid = type === 'arrow'
            ? Math.hypot((temp.x2 - temp.x1) * W, (temp.y2 - temp.y1) * H) > 8
            : temp.w * W > 6 && temp.h * H > 6
          if (!valid) return
          const page = pageFor(num, true)
          if (!page) return
          page.objects.push(temp)
          renderPage(num)
          safeCommit(snapshot)
        }
      })
    }

    function startLabel(event, num, layer) {
      const snapshot = safeBefore()
      const point = pointIn(layer, event)
      const page = pageFor(num, true)
      if (!page) return
      const obj = {
        id: uid(),
        type: 'label',
        x: clamp(point.x, 0.02, 0.75),
        y: clamp(point.y, 0.02, 0.9),
        text: '',
        color: defaults.textColor,
        size: defaults.textSize,
        bg: defaults.textBg,
        opacity: defaults.opacity
      }
      page.objects.push(obj)
      renderPage(num)
      beginLabelEdit(num, obj.id, snapshot)
    }

    function startPlace(event, num, layer) {
      const snapshot = safeBefore()
      const start = pointIn(layer, event)
      const preview = document.createElement('div')
      preview.className = 'ob-place-preview'
      preview.style.left = pct(start.x)
      preview.style.top = pct(start.y)
      preview.style.width = '0%'
      preview.style.height = '0%'
      layer.append(preview)
      let moved = false
      beginPointer(event, layer, {
        move(ev) {
          const point = pointIn(layer, ev)
          if (!moved && (Math.abs(point.x - start.x) * point.width > 3 || Math.abs(point.y - start.y) * point.height > 3)) {
            moved = true
          }
          if (!moved) return
          preview.style.left = pct(Math.min(start.x, point.x))
          preview.style.top = pct(Math.min(start.y, point.y))
          preview.style.width = pct(Math.abs(point.x - start.x))
          preview.style.height = pct(Math.abs(point.y - start.y))
        },
        end(ev) {
          preview.remove()
          const prepared = placing
          placing = null
          applyLayerStateAll()
          if (!prepared || (ev && ev.type === 'pointercancel')) return
          const point = pointIn(layer, ev)
          const W = layer.clientWidth || 1
          const H = layer.clientHeight || 1
          const ratio = (prepared.height / Math.max(1, prepared.width)) * (W / H)
          const dragged = moved && Math.abs(point.x - start.x) * W > 8 && Math.abs(point.y - start.y) * H > 8
          let x
          let y
          let w
          let h
          if (dragged) {
            const boxX = Math.min(start.x, point.x)
            const boxY = Math.min(start.y, point.y)
            const boxW = Math.abs(point.x - start.x)
            const boxH = Math.abs(point.y - start.y)
            w = boxW
            h = w * ratio
            if (h > boxH) {
              h = boxH
              w = h / ratio
            }
            x = boxX + (boxW - w) / 2
            y = boxY + (boxH - h) / 2
          } else {
            w = 0.36
            h = w * ratio
            if (h > 0.72) {
              h = 0.72
              w = h / ratio
            }
            if (w > 0.9) {
              w = 0.9
              h = w * ratio
            }
            x = start.x - w / 2
            y = start.y - h / 2
          }
          w = clamp(w, 0.04, 1)
          h = clamp(h, 0.04, 1)
          x = clamp(x, 0.01, Math.max(0.01, 1 - w - 0.01))
          y = clamp(y, 0.01, Math.max(0.01, 1 - h - 0.01))
          const page = pageFor(num, true)
          if (!page) return
          page.objects.push({
            id: uid(),
            type: 'image',
            x,
            y,
            w,
            h,
            src: prepared.src,
            opacity: defaults.opacity
          })
          renderPage(num)
          safeCommit(snapshot)
          say('Imagen colocada.')
        }
      })
    }

    function onLayerPointerDown(event, num, layer) {
      if (!TOOLS.includes(tool) || event.button !== 0) return
      if (editing) {
        if (editing.el && editing.el.contains(event.target)) return
        finishEditing(false)
        // El clic que cierra la edición no debe crear otro objeto encima.
        if (tool !== 'object') return
      }
      const target = event.target && event.target.closest ? event.target : null
      if (tool === 'object') {
        const node = target ? target.closest('.ob-node') : null
        const found = node ? findObject(num, node.dataset.obId) : null
        if (!found) {
          lastLabelPress = null
          clearSelection()
          return
        }
        const now = performance.now()
        const isLabel = found.obj.type === 'label'
        if (isLabel && lastLabelPress && lastLabelPress.id === found.obj.id &&
            lastLabelPress.num === Number(num) && now - lastLabelPress.time < 450) {
          lastLabelPress = null
          event.preventDefault()
          event.stopPropagation()
          beginLabelEdit(num, found.obj.id)
          return
        }
        lastLabelPress = isLabel ? { id: found.obj.id, num: Number(num), time: now } : null
        event.preventDefault()
        event.stopPropagation()
        const handle = target.closest('.ob-handle')
        const dir = handle ? handle.dataset.dir : null
        select(num, found.obj.id)
        if (dir) startResize(event, num, layer, found.obj, dir)
        else startMove(event, num, layer, found.obj)
        return
      }
      lastLabelPress = null
      if (tool === 'arrow' || tool === 'rect' || tool === 'ellipse') {
        event.preventDefault()
        event.stopPropagation()
        startCreate(event, num, layer, tool)
        return
      }
      if (tool === 'label') {
        event.preventDefault()
        event.stopPropagation()
        startLabel(event, num, layer)
        return
      }
      if (tool === 'image') {
        if (!placing) {
          if (!studio.hidden) {
            try {
              fileInput.value = ''
              fileInput.click()
            } catch {}
          }
          return
        }
        event.preventDefault()
        event.stopPropagation()
        startPlace(event, num, layer)
      }
    }

    function onLayerDoubleClick(event, num, layer) {
      if (tool !== 'object') return
      const target = event.target && event.target.closest ? event.target : null
      const node = target ? target.closest('.ob-label') : null
      if (!node) return
      event.preventDefault()
      event.stopPropagation()
      if (editing && editing.num === Number(num) && editing.id === node.dataset.obId) return
      beginLabelEdit(num, node.dataset.obId)
    }

    /* ── imágenes desde el portapapeles ─────────────────────────────────── */

    function stageBounds() {
      const stage = studio.querySelector('.sn-stage')
      const rect = stage ? stage.getBoundingClientRect() : null
      if (rect && rect.width > 0 && rect.height > 0) {
        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
      }
      return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
    }

    function bestPage() {
      const bounds = stageBounds()
      let best = null
      let bestArea = 0
      for (const [num, layer] of layers) {
        if (!layer.isConnected) continue
        const rect = layer.getBoundingClientRect()
        const width = Math.max(0, Math.min(rect.right, bounds.right) - Math.max(rect.left, bounds.left))
        const height = Math.max(0, Math.min(rect.bottom, bounds.bottom) - Math.max(rect.top, bounds.top))
        const area = width * height
        if (area > bestArea) {
          bestArea = area
          best = { num, layer, rect }
        }
      }
      return bestArea > 64 ? best : null
    }

    function visibleCenter(layer) {
      const rect = layer.getBoundingClientRect()
      const bounds = stageBounds()
      const left = Math.max(rect.left, bounds.left)
      const right = Math.min(rect.right, bounds.right)
      const top = Math.max(rect.top, bounds.top)
      const bottom = Math.min(rect.bottom, bounds.bottom)
      return {
        x: clamp(((left + right) / 2 - rect.left) / Math.max(1, rect.width), 0, 1),
        y: clamp(((top + bottom) / 2 - rect.top) / Math.max(1, rect.height), 0, 1)
      }
    }

    function placePrepared(prepared) {
      const target = bestPage()
      if (!target) {
        say('No hay una página visible para colocar la imagen.')
        return
      }
      const { num, layer } = target
      const W = layer.clientWidth || 1
      const H = layer.clientHeight || 1
      const ratio = (prepared.height / Math.max(1, prepared.width)) * (W / H)
      let w = 0.4
      let h = w * ratio
      if (h > 0.7) {
        h = 0.7
        w = h / ratio
      }
      if (w > 0.85) {
        w = 0.85
        h = w * ratio
      }
      w = clamp(w, 0.04, 1)
      h = clamp(h, 0.04, 1)
      const center = visibleCenter(layer)
      const x = clamp(center.x - w / 2, 0.01, Math.max(0.01, 1 - w - 0.01))
      const y = clamp(center.y - h / 2, 0.01, Math.max(0.01, 1 - h - 0.01))
      const snapshot = safeBefore()
      const page = pageFor(num, true)
      if (!page) return
      page.objects.push({
        id: uid(),
        type: 'image',
        x,
        y,
        w,
        h,
        src: prepared.src,
        opacity: defaults.opacity
      })
      renderPage(num)
      safeCommit(snapshot)
      say('Imagen pegada.')
    }

    async function onPaste(event) {
      if (studio.hidden) return
      const active = document.activeElement
      const target = event.target
      const typing = node => !!node && (
        node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT' ||
        node.isContentEditable || (node.closest && !!node.closest('[contenteditable="true"]'))
      )
      if (typing(active) || typing(target)) return
      const data = event.clipboardData
      if (!data) return
      let file = null
      let unsupported = false
      const items = data.items || []
      for (let index = 0; index < items.length; index++) {
        const item = items[index]
        if (!item || item.kind !== 'file' || !/^image\//i.test(item.type || '')) continue
        if (/^image\/(?:png|jpeg|jpg|webp)$/i.test(item.type)) {
          file = item.getAsFile()
          if (file) break
        } else unsupported = true
      }
      if (!file && data.files) {
        const files = data.files
        for (let index = 0; index < files.length; index++) {
          if (!files[index] || !/^image\//i.test(files[index].type || '')) continue
          if (/^image\/(?:png|jpeg|jpg|webp)$/i.test(files[index].type)) {
            file = files[index]
            break
          }
          unsupported = true
        }
      }
      if (!file) {
        if (unsupported) {
          event.preventDefault()
          say('Formato de imagen no admitido. Usa PNG, JPEG o WebP.')
        }
        return
      }
      event.preventDefault()
      try {
        const prepared = await prepareImage(file)
        if (studio.hidden) return
        placePrepared(prepared)
      } catch (err) {
        if (!err?.userMessage) console.warn('objects:', err)
        say(err?.userMessage ? err.message : 'No se pudo pegar la imagen.')
      }
    }

    function onKeyDown(event) {
      if (editing) {
        // Durante la edición, Ctrl+Z / Ctrl+Y pertenecen al texto, no al documento.
        if ((event.ctrlKey || event.metaKey) && (event.key === 'z' || event.key === 'Z' || event.key === 'y' || event.key === 'Y')) {
          event.stopPropagation()
        }
        return
      }
      if (studio.hidden) return
      if (!selection || tool !== 'object') return
      if (event.key !== 'Delete' && event.key !== 'Backspace') return
      const active = event.target
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable)) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      deleteSelection()
    }

    /* ── herramienta ────────────────────────────────────────────────────── */

    function choose(next) {
      ensureChrome()
      finishEditing(false)
      lastLabelPress = null
      const wanted = typeof next === 'string' ? next : ''
      if (wanted !== 'object' && selection) clearSelection()
      if (wanted !== 'image') placing = null

      if (wanted === 'image') {
        placing = null
        tool = 'image'
        applyLayerStateAll()
        if (!studio.hidden) {
          try {
            fileInput.value = ''
            fileInput.click()
          } catch {}
        }
        return
      }

      tool = TOOLS.includes(wanted) ? wanted : ''
      applyLayerStateAll()
      if (tool === 'object') syncPanel()
    }

    /* ── exportación ────────────────────────────────────────────────────── */

    function wrapLines(ctx, text, maxWidth) {
      const lines = []
      const paragraphs = String(text || '').replace(/\r/g, '').split('\n')
      for (const paragraph of paragraphs) {
        let line = ''
        for (const word of paragraph.split(/(\s+)/)) {
          if (!word) continue
          if (/^\s+$/.test(word)) {
            if (line) line += ' '
            continue
          }
          const candidate = line ? line + word : word
          if (ctx.measureText(candidate).width <= maxWidth) {
            line = candidate
            continue
          }
          if (line) {
            lines.push(line)
            line = ''
          }
          if (ctx.measureText(word).width <= maxWidth) {
            line = word
            continue
          }
          let chunk = ''
          for (const char of word) {
            if (chunk && ctx.measureText(chunk + char).width > maxWidth) {
              lines.push(chunk)
              chunk = char
            } else {
              chunk += char
            }
          }
          line = chunk
        }
        lines.push(line)
      }
      return lines.length ? lines : ['']
    }

    function roundedRect(ctx, x, y, w, h, radius) {
      const r = Math.max(0, Math.min(radius, w / 2, h / 2))
      ctx.beginPath()
      ctx.moveTo(x + r, y)
      ctx.arcTo(x + w, y, x + w, y + h, r)
      ctx.arcTo(x + w, y + h, x, y + h, r)
      ctx.arcTo(x, y + h, x, y, r)
      ctx.arcTo(x, y, x + w, y, r)
      ctx.closePath()
    }

    function paintShape(ctx, obj, W, H, k) {
      const x = number(obj.x, 0) * W
      const y = number(obj.y, 0) * H
      const w = number(obj.w, 0) * W
      const h = number(obj.h, 0) * H
      const lw = Math.max(1, number(obj.stroke, 3) * k)
      if (w <= 0 || h <= 0) return
      ctx.lineWidth = lw
      ctx.strokeStyle = obj.color || '#dc2626'
      if (obj.type === 'rect') {
        ctx.strokeRect(x + lw / 2, y + lw / 2, Math.max(0, w - lw), Math.max(0, h - lw))
      } else {
        const rx = Math.max(0, w / 2 - lw / 2)
        const ry = Math.max(0, h / 2 - lw / 2)
        if (!rx || !ry) return
        ctx.beginPath()
        ctx.ellipse(x + w / 2, y + h / 2, rx, ry, 0, 0, Math.PI * 2)
        ctx.stroke()
      }
    }

    function paintArrow(ctx, obj, W, H, k) {
      const x1 = clamp(number(obj.x1, 0), 0, 1) * W
      const y1 = clamp(number(obj.y1, 0), 0, 1) * H
      const x2 = clamp(number(obj.x2, 0), 0, 1) * W
      const y2 = clamp(number(obj.y2, 0), 0, 1) * H
      const dx = x2 - x1
      const dy = y2 - y1
      const length = Math.hypot(dx, dy)
      if (length < 0.5) return
      const angle = Math.atan2(dy, dx)
      const lw = Math.max(1, number(obj.stroke, 3) * k)
      const headLength = Math.max(8 * k, lw * 3.4)
      const headWidth = Math.max(7 * k, lw * 2.8)
      const color = obj.color || '#dc2626'
      const ux = Math.cos(angle)
      const uy = Math.sin(angle)
      const nx = -uy
      const ny = ux
      ctx.strokeStyle = color
      ctx.fillStyle = color
      ctx.lineWidth = lw
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2 - ux * headLength * 0.8, y2 - uy * headLength * 0.8)
      ctx.stroke()
      const baseX = x2 - ux * headLength
      const baseY = y2 - uy * headLength
      ctx.beginPath()
      ctx.moveTo(x2, y2)
      ctx.lineTo(baseX + nx * headWidth / 2, baseY + ny * headWidth / 2)
      ctx.lineTo(baseX - nx * headWidth / 2, baseY - ny * headWidth / 2)
      ctx.closePath()
      ctx.fill()
    }

    function paintLabel(ctx, obj, W, H, k) {
      const text = String(obj.text || '')
      if (!text) return
      const size = Math.max(1, number(obj.size, 16) * k)
      const padX = size * 0.55
      const padY = size * 0.28
      const lineHeight = size * 1.3
      const x = clamp(number(obj.x, 0), 0, 1) * W
      const y = clamp(number(obj.y, 0), 0, 1) * H
      const maxBoxWidth = W * labelMaxWidth(obj) / 100
      ctx.font = FONT.replace('%s', String(size))
      ctx.textBaseline = 'top'
      const lines = wrapLines(ctx, text, Math.max(1, maxBoxWidth - padX * 2))
      let textWidth = 0
      for (const line of lines) textWidth = Math.max(textWidth, ctx.measureText(line).width)
      const boxWidth = Math.min(maxBoxWidth, textWidth + padX * 2)
      const boxHeight = lines.length * lineHeight + padY * 2
      if (obj.bg && obj.bg !== 'transparent') {
        ctx.fillStyle = obj.bg
        roundedRect(ctx, x, y, boxWidth, boxHeight, size * 0.35)
        ctx.fill()
      }
      ctx.fillStyle = obj.color || '#111827'
      for (let index = 0; index < lines.length; index++) {
        ctx.fillText(lines[index], x + padX, y + padY + index * lineHeight + (lineHeight - size) / 2)
      }
    }

    async function paint(num, ctx) {
      if (!ctx || !ctx.canvas) throw new Error('paint(num, ctx): falta un contexto de lienzo válido.')
      const W = Number(ctx.canvas.width)
      const H = Number(ctx.canvas.height)
      if (!(W > 0 && H > 0)) return
      const page = pageFor(num, false)
      const source = page && Array.isArray(page.objects) ? page.objects : []
      const list = source
        .filter(obj => obj && TYPES.includes(obj.type))
        .map(obj => ({ ...obj }))
      const decoded = new Map()
      const imageSources = [...new Set(list.filter(obj => obj.type === 'image' && isSavedImageSrc(obj.src)).map(obj => obj.src))]
      await Promise.all(imageSources.map(async src => {
        try { decoded.set(src, await ensureImage(src)) } catch {}
      }))
      const k = W / BASE_WIDTH
      ctx.save()
      try {
        for (const obj of list) {
          const alpha = clamp(number(obj.opacity, 1), 0, 1)
          if (alpha <= 0) continue
          ctx.globalAlpha = alpha
          if (obj.type === 'image') {
            const img = decoded.get(obj.src)
            if (!img) continue
            const x = number(obj.x, 0) * W
            const y = number(obj.y, 0) * H
            const w = number(obj.w, 0) * W
            const h = number(obj.h, 0) * H
            if (w > 0 && h > 0) ctx.drawImage(img, x, y, w, h)
          } else if (obj.type === 'arrow') {
            paintArrow(ctx, obj, W, H, k)
          } else if (obj.type === 'label') {
            paintLabel(ctx, obj, W, H, k)
          } else {
            paintShape(ctx, obj, W, H, k)
          }
        }
      } finally {
        ctx.restore()
      }
    }

    /* ── ciclo de vida ──────────────────────────────────────────────────── */

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(entries => {
        for (const entry of entries) {
          const wrap = entry.target
          const layer = layers.get(Number(wrap.dataset.page))
          if (layer && layer.parentElement === wrap) refreshLayerMetrics(layer)
        }
      })
    }

    document.addEventListener('paste', onPaste)
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('scroll', schedulePosition, true)
    window.addEventListener('resize', schedulePosition)

    function destroy() {
      settleEditingOnDestroy()
      dropEditing()
      endGesture()
      document.removeEventListener('paste', onPaste)
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('scroll', schedulePosition, true)
      window.removeEventListener('resize', schedulePosition)
      if (resizeObserver) {
        resizeObserver.disconnect()
        resizeObserver = null
      }
      for (const layer of layers.values()) layer.remove()
      layers.clear()
      selection = null
      placing = null
      tool = ''
      lastLabelPress = null
      imageCache.clear()
      rangeSnaps.clear()
      if (panel) panel.remove()
      panel = null
      ui = null
      if (fileInput) fileInput.remove()
      fileInput = null
    }

    return { render, choose, destroy, paint }
  }
})()
