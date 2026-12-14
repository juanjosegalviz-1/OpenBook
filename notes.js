(() => {
  const COLORS = ['#111827', '#2563eb', '#dc2626', '#16a34a', '#facc15', '#ec4899', '#f97316', '#8b5cf6']
  const SIZES = [1, 2, 4, 6, 8, 12, 16, 24]
  const SVGS = {
    search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0zm-2 6 6 6',
    translate:'M3 5h13M9 2v3m4 0Q11 14 3 17M6 9q2 4 6 6m0 6 5-12 5 12m-8-4h6',
    scan:'M3 8V4h5m8 0h5v4m0 8v4h-5m-8 0H3v-4M7 9h10m-10 4h10m-10 4h5',
    expand:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
    download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
    insert:'M12 4v16M4 12h16',
    image:'M3 4h18v16H3zM3 17l5-5 4 4 3-3 6 6M15 9a1 1 0 1 0 2 0 1 1 0 0 0-2 0',
    object:'M5 3l15 10-7 1-4 7z',
    arrow:'M4 20 20 4m-12 0h12v12',
    rect:'M3 5h18v14H3z',
    ellipse:'M21 12a9 7 0 1 1-18 0 9 7 0 1 1 18 0',
    settings:'M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7zM13 14h4v6h-4z',
    more:'M4 12h1m6 0h1m6 0h1',
    back: 'M15 18l-6-6 6-6',
    drawer: 'M4 6h16M4 12h16M4 18h10',
    undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
    redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
    star: 'M12 2l3.1 6.3 6.9 1-5 4.8 1.2 6.9-6.2-3.3L5.8 21 7 14.1 2 9.3l6.9-1z',
    edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
    moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
    print: 'M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z',
    hand: 'M18 11V6a2 2 0 0 0-4 0v4m0-4V4a2 2 0 0 0-4 0v6m0-4V5a2 2 0 0 0-4 0v9l-1.5-1.5a2 2 0 0 0-2.8 2.8L7.5 21a4 4 0 0 0 2.8 1.2H16a4 4 0 0 0 4-4v-7a2 2 0 0 0-2-2z',
    smart: 'M12 20h9M4 17l7-13 7 13M6.5 13h9',
    underline: 'M6 4v7a6 6 0 0 0 12 0V4M4 20h16',
    strike: 'M4 12h16M16 6.5c0-2-2-3.5-4.5-3.5S7 4.2 7 6.5c0 2.8 3 3.4 5 4.1M8 17.5c.8 1.7 2.4 2.5 4.5 2.5 2.6 0 4.5-1.3 4.5-3.5',
    pen: 'M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z',
    marker: 'M9 11l-6 6v3h3l6-6m2-2l5-5-3-3-5 5 3 3z',
    line: 'M4 20L20 4',
    text: 'M4 7V4h16v3M9 20h6M12 4v16',
    eraser: 'M20 20H7l-4-4a2 2 0 0 1 0-2.8l9.9-9.9a2 2 0 0 1 2.8 0l5.6 5.6a2 2 0 0 1 0 2.8L13 20',
    trash: 'M3 6h18M8 6V4h8v2m-1 0v14H9V6',
    tab: 'M14 3h7v7m0-7L10 14M5 5H4a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-1'
  }
  const svg = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SVGS[name]}"/></svg>`

  let state = null
  let pdfDoc = null
  let loadingTask = null
  let observer = null
  let thumbnails = null
  let narrator = null
  let objects, study, ocr
  const opacity = {pen:1,highlighter:.35,'smart-highlight':.36,underline:1,strike:1}
  let saveTimer = null
  let dirtySeq = 0
  let pageSlots = []
  let activeTool = 'hand'
  let activeColor = COLORS[4]
  let activeSize = 4
  let straightMode = false
  let currentTab = 'pages'
  let undoStack = []
  let redoStack = []
  // Las imágenes se comparten entre estados del historial en lugar de duplicar sus bytes.
  const undoImages = new Map()
  let pendingSelection = null
  let keepRendered = false

  const studio = document.getElementById('studio')
  studio.innerHTML = `
    <div class="sn-bar">
      <button type="button" id="snBack" title="Volver a la biblioteca (Esc)">${svg('back')}Biblioteca</button>
      <button type="button" id="snDrawerBtn" title="Páginas y apuntes">${svg('drawer')}</button>
      <div class="sn-title-wrap">
        <span class="sn-editor-name">Editor de notas</span>
        <span class="sn-doc-title" id="snTitle"></span>
        <span class="sn-badge" id="snSaveState">Guardado</span>
      </div>
      <button id="snSearch" title="Buscar en el PDF (Ctrl+F)">${svg('search')}<span>Buscar</span></button>
      <button id="snTranslate" title="Traducir el documento">${svg('translate')}Traducir</button>
      <button type="button" id="snListen" disabled aria-expanded="false"><svg viewBox="0 0 24 24"><path d="M3 15v-3a9 9 0 0 1 18 0v3M3 14h5v7H5a2 2 0 0 1-2-2zM21 14h-5v7h3a2 2 0 0 0 2-2z"/></svg>Escuchar</button>
      <button id="snExport" title="Descargar PDF anotado">${svg('download')}<span>Exportar</span></button>
      <button id="snMore" data-menu="snActions" title="Más opciones" aria-label="Más opciones">${svg('more')}</button>
    </div>
    <div class="sn-bar sn-navigation">
      <div class="sn-pager">
        <button type="button" id="snPrev" aria-label="Página anterior">‹</button>
        <input id="snPageInput" type="number" min="1" value="1" aria-label="Número de página">
        <span id="snPageTotal">/ 1</span>
        <button type="button" id="snNext" aria-label="Página siguiente">›</button>
      </div>
      <div class="sn-zoom">
        <button type="button" id="snZoomOut" aria-label="Alejar">−</button>
        <span id="snZoomLabel">100%</span>
        <button type="button" id="snZoomIn" aria-label="Acercar">+</button>
        <button type="button" id="snZoomFit" title="Ajustar al ancho">Ajustar</button>
      </div>
      <button type="button" id="snUndo" title="Deshacer (Ctrl+Z)" disabled>${svg('undo')}</button>
      <button type="button" id="snRedo" title="Rehacer (Ctrl+Y)" disabled>${svg('redo')}</button>
      <button type="button" id="snBookmark" title="Marcar página">${svg('star')}</button>
      <button type="button" id="snDarkBtn" title="Cambiar entre claro y oscuro">${svg('moon')}</button>
      <button id="snView" data-menu="snPaper" title="Apariencia y brillo">Aa</button>
      <button id="snFocus" title="Pantalla completa sin distracciones" aria-label="Pantalla completa">${svg('expand')}</button>
    </div>
    <button id="snExitFocus" hidden>Salir de pantalla completa · Esc</button>
    <div class="sn-menu" id="snActions" hidden>
      <button id="snOCR" title="Reconocer texto en páginas escaneadas">${svg('scan')}Reconocer texto (OCR)</button>
      <button type="button" id="snPrintBtn" title="Imprimir o guardar PDF anotado">${svg('print')}Imprimir</button>
      <button type="button" id="snEditBook" title="Editar libro">${svg('edit')}Editar</button>
      <button type="button" id="snRawPdf" title="Abrir PDF original en pestaña">${svg('tab')}Abrir original</button>
    </div>
    <div class="sn-menu" id="snPaper" hidden>
      <strong>Apariencia de las páginas</strong>
      <div class="sn-papers">
        <button data-paper="light">Claro</button><button data-paper="dark">Oscuro</button>
        <button data-paper="sepia">Sepia</button><button data-paper="comfort">Descanso</button>
      </div>
      <label>Brillo del papel <output id="snLight"></output>
        <input id="snBrightness" type="range" min="60" max="110" value="100"></label>
    </div>
    <div class="sn-menu" id="snInsertMenu" hidden>
      ${[['image','Imagen'],['label','Cuadro de texto'],['arrow','Flecha'],['rect','Rectángulo'],['ellipse','Elipse'],['object','Mover o editar']].map(([tool,name])=>`<button data-tool="${tool}">${svg(tool==='label'?'text':tool)}${name}</button>`).join('')}
    </div>
    <div class="sn-menu" id="snInkMenu" hidden>
      <strong>Color de la anotación</strong>
      <div class="sn-swatches" id="snSwatches"></div>
      <label>Color personalizado <input type="color" id="snColor" value="#facc15"></label>
      <div id="snWidth"><strong>Grosor</strong><div class="sn-sizes" id="snSizes"></div></div>
      <label id="snAlphaLabel">Opacidad <output id="snAlphaValue"></output><input id="snAlpha" type="range" min="5" max="100" value="100"></label>
    </div>
    <div class="sn-body">
      <div class="sn-drawer">
        <div class="sn-tabs">
          <button type="button" data-sntab="pages" class="active">Páginas</button>
          <button type="button" data-sntab="notes">Apuntes</button>
        </div>
        <div class="sn-drawer-pane" id="snDrawerPane"></div>
      </div>
      <div class="sn-stage" id="snStage">
        <div class="sn-tools" role="toolbar" aria-label="Herramientas del editor de notas">
          <button type="button" data-tool="hand" class="active" title="Leer y seleccionar texto">${svg('hand')}Leer</button>
          <button type="button" data-tool="smart-highlight" title="Resaltar texto del PDF al arrastrar">${svg('smart')}Resaltar</button>
          <button type="button" data-tool="underline" title="Subrayar texto del PDF al arrastrar">${svg('underline')}Subrayar</button>
          <button type="button" data-tool="strike" title="Tachar texto del PDF">${svg('strike')}Tachar</button>
          <span class="sn-sep"></span>
          <button type="button" data-tool="pen" title="Pluma libre">${svg('pen')}Pluma</button>
          <button type="button" data-tool="highlighter" title="Marcador libre">${svg('marker')}Marcador</button>
          <button type="button" id="snStraight" title="Trazos en línea recta (o mantén Shift)">${svg('line')}Recta</button>
          <button type="button" data-tool="text" title="Añadir nota de texto">${svg('text')}Nota</button>
          <button type="button" data-tool="eraser" title="Borrador de trazos y subrayados">${svg('eraser')}Borrar</button>
          <span class="sn-sep"></span>
          <button id="snInk" data-menu="snInkMenu" title="Color, grosor y opacidad"><i></i>${svg('settings')}</button>
          <button id="snInsert" data-menu="snInsertMenu">${svg('insert')}<span>Insertar</span></button>
          <span class="sn-sep"></span>
          <button type="button" id="snClearPage" title="Limpiar anotaciones de esta página">${svg('trash')}</button>
        </div>
        <div class="sn-pages" id="snPages"></div>
      </div>
    </div>
    <div class="sn-sel-pop" id="snSelPop" hidden>
      <button type="button" data-sel="highlight">Resaltar</button>
      <button type="button" data-sel="underline">Subrayar</button>
      <button type="button" data-sel="strike">Tachar</button>
      <button type="button" data-sel="note">Nota</button>
      <button type="button" data-sel="translate">Traducir</button>
      <button type="button" data-sel="listen">Escuchar desde aquí</button>
      <button type="button" data-sel="copy">Copiar</button>
    </div>
  `

  const el = id => document.getElementById(id)
  let openMenu
  function closeMenus(){
    if(!openMenu)return
    el(openMenu.dataset.menu).hidden=true
    openMenu.setAttribute('aria-expanded','false')
    openMenu=null
  }
  function hidePanels(){
    closeMenus()
    study?.close()
    ocr?.close()
    if(el('snListen').getAttribute('aria-expanded')==='true')el('voiceClose')?.click()
  }
  studio.querySelectorAll('[data-menu]').forEach(button=>{
    button.setAttribute('aria-expanded','false')
    button.setAttribute('aria-controls',button.dataset.menu)
    button.onclick=()=>{
      const wasOpen=openMenu===button
      hidePanels()
      if(wasOpen)return
      const menu=el(button.dataset.menu)
      openMenu=button
      button.setAttribute('aria-expanded','true')
      menu.hidden=false
      const rect=button.getBoundingClientRect()
      menu.style.left=Math.max(8,Math.min(rect.right-menu.offsetWidth,innerWidth-menu.offsetWidth-8))+'px'
      menu.style.top=Math.max(8,Math.min(rect.bottom+7,innerHeight-menu.offsetHeight-8))+'px'
    }
  })
  studio.addEventListener('pointerdown',e=>{
    if(!e.target.closest('.sn-menu,[data-menu]'))closeMenus()
  })
  window.addEventListener('resize',closeMenus)
  const smallScreen=matchMedia('(max-width:860px)')
  smallScreen.addEventListener('change',e=>{
    if(state)studio.classList.toggle('no-drawer',e.matches)
  })
  function openStudy(tab,selection){
    closeMenus()
    ocr?.close()
    narrator?.close()
    study?.open(tab,selection)
  }
  el('snListen').addEventListener('click',()=>{study?.close();ocr?.close();closeMenus()})
  el('snSearch').onclick=()=>openStudy('search')
  el('snTranslate').onclick=()=>{
    if(!study)return
    hidePanels()
    setTool('hand')
    study.translateBook()
  }
  el('snOCR').onclick=()=>{hidePanels();ocr?.open()}
  el('snColor').oninput=e=>setActiveColor(e.target.value)
  el('snAlpha').oninput=e=>{
    opacity[activeTool]=Number(e.target.value)/100
    el('snAlphaValue').value=e.target.value+' %'
  }

  function isCurrentSession(session, doc) {
    return !!state && state === session && !state.closing && (!doc || pdfDoc === doc)
  }

  function pageVisible(slot, minOverlap = 0) {
    if (!slot || !slot.wrap.isConnected) return false
    const stage = el('snStage')
    if (!stage) return false
    const box = stage.getBoundingClientRect()
    const rect = slot.wrap.getBoundingClientRect()
    const overlap = Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top)
    return overlap > minOverlap
  }

  function releaseSlot(slot, force = false) {
    if (!slot) return
    if (!force && (slot.rendering || keepRendered)) return
    const { pdfCanvas, inkCanvas } = slot
    if (pdfCanvas.width) pdfCanvas.width = 0
    if (pdfCanvas.height) pdfCanvas.height = 0
    if (inkCanvas.width) inkCanvas.width = 0
    if (inkCanvas.height) inkCanvas.height = 0
    slot.textLayer.replaceChildren()
    slot.renderedScale = 0
  }

  // Guarda qué punto de la página queda bajo la esquina del visor para conservarlo al cambiar el zoom.
  function captureScrollAnchor() {
    const stage = el('snStage')
    if (!stage || !pageSlots.length) return null
    const box = stage.getBoundingClientRect()
    let slot = null
    let best = Infinity
    for (const candidate of pageSlots) {
      if (!candidate.wrap.isConnected) continue
      const rect = candidate.wrap.getBoundingClientRect()
      const distance = rect.top <= box.top && rect.bottom >= box.top ? 0 :
        Math.min(Math.abs(rect.top - box.top), Math.abs(rect.bottom - box.top))
      if (distance < best) {
        best = distance
        slot = candidate
      }
    }
    if (!slot) return null
    const rect = slot.wrap.getBoundingClientRect()
    return {
      slot,
      fx: rect.width ? (box.left - rect.left) / rect.width : 0,
      fy: rect.height ? (box.top - rect.top) / rect.height : 0
    }
  }

  function restoreScrollAnchor(anchor) {
    if (!anchor || !anchor.slot || !anchor.slot.wrap.isConnected) return
    const stage = el('snStage')
    if (!stage) return
    const box = stage.getBoundingClientRect()
    const rect = anchor.slot.wrap.getBoundingClientRect()
    stage.scrollTop += (rect.top + anchor.fy * rect.height) - box.top
    if (rect.width && stage.scrollWidth > stage.clientWidth + 1) {
      stage.scrollLeft += (rect.left + anchor.fx * rect.width) - box.left
    }
  }

  function scrollToPageSlot(slot, instant) {
    if (!slot || !slot.wrap.isConnected) return
    const stage = el('snStage')
    if (!stage) return
    const box = stage.getBoundingClientRect()
    const rect = slot.wrap.getBoundingClientRect()
    const style = getComputedStyle(stage)
    const margin = parseFloat(getComputedStyle(slot.wrap).scrollMarginTop) || 0
    const top = stage.scrollTop + rect.top - box.top - margin
    const padLeft = parseFloat(style.paddingLeft) || 0
    const padRight = parseFloat(style.paddingRight) || 0
    const available = stage.clientWidth - padLeft - padRight
    let left = 0
    if (rect.width > available + 1) left = stage.scrollLeft + rect.left - box.left - padLeft
    left = Math.max(0, Math.min(left, Math.max(0, stage.scrollWidth - stage.clientWidth)))
    if (instant) {
      stage.scrollTop = top
      stage.scrollLeft = left
    } else {
      stage.scrollTo({ top, left, behavior: 'smooth' })
    }
  }

  function setupToolControls() {
    const swatches = el('snSwatches')
    COLORS.forEach(c => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'sn-swatch' + (c === activeColor ? ' active' : '')
      b.style.background = c
      b.title = 'Color'
      b.onclick = () => {
        setActiveColor(c)
      }
      swatches.append(b)
    })

    const sizes = el('snSizes')
    SIZES.forEach(sz => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'sn-size' + (sz === activeSize ? ' active' : '')
      b.title = `Grosor ${sz}px`
      const dot = document.createElement('i')
      const px = Math.min(16, Math.max(4, Math.round(sz * 1.1)))
      dot.style.width = px + 'px'
      dot.style.height = px + 'px'
      b.append(dot)
      b.onclick = () => {
        activeSize = sz
        sizes.querySelectorAll('.sn-size').forEach(x => x.classList.toggle('active', x === b))
      }
      sizes.append(b)
    })

    studio.querySelectorAll('[data-tool]').forEach(btn => {
      btn.onclick = () => setTool(btn.dataset.tool)
    })

    el('snStraight').onclick = () => {
      straightMode = !straightMode
      el('snStraight').classList.toggle('active', straightMode)
      if (activeTool !== 'pen' && activeTool !== 'highlighter') setTool('pen')
    }

    studio.querySelectorAll('[data-sntab]').forEach(btn => {
      btn.onclick = () => {
        currentTab = btn.dataset.sntab
        studio.querySelectorAll('[data-sntab]').forEach(x => x.classList.toggle('active', x === btn))
        renderDrawer()
      }
    })
  }
  setupToolControls()

  function hideSelectionPopover() {
    pendingSelection = null
    el('snSelPop').hidden = true
  }

  function showSelectionPopover(picked) {
    if (!picked) { hideSelectionPopover(); return }
    pendingSelection = picked
    const pop = el('snSelPop')
    pop.hidden = false
    const left = Math.min(window.innerWidth - pop.offsetWidth - 12, Math.max(12, picked.bounding.left + picked.bounding.width / 2 - pop.offsetWidth / 2))
    const top = Math.max(58, picked.bounding.top - pop.offsetHeight - 10)
    pop.style.left = `${left}px`
    pop.style.top = `${top}px`
  }

  function setTool(tool) {
    closeMenus()
    hideSelectionPopover()
    const sel = window.getSelection()
    if (sel) sel.removeAllRanges()
    activeTool = tool
    objects?.choose(tool)
    const insert=el('snInsertMenu').querySelector(`[data-tool="${tool}"]`)
    el('snInsert').classList.toggle('active',!!insert)
    el('snInsert').querySelector('span').textContent=insert?.textContent||'Insertar'
    el('snStraight').hidden=!['pen','highlighter'].includes(tool)
    el('snWidth').hidden=!['pen','highlighter','underline','strike'].includes(tool)
    el('snAlphaLabel').hidden=!(tool in opacity)
    el('snAlpha').value=Math.round((opacity[tool]??1)*100)
    el('snAlphaValue').value=el('snAlpha').value+' %'
    studio.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === tool))
    pageSlots.forEach(slot => {
      for(const name of [...slot.wrap.classList])if(name.startsWith('tool-'))slot.wrap.classList.remove(name)
      slot.wrap.classList.add('tool-'+tool)
    })
    if ((tool === 'smart-highlight' || tool === 'highlighter') && activeColor === COLORS[0]) {
      setActiveColor(COLORS[4])
    } else if ((tool === 'underline' || tool === 'strike') && activeColor === COLORS[4]) {
      setActiveColor(tool === 'strike' ? COLORS[2] : COLORS[1])
    }
  }

  function setActiveColor(color) {
    activeColor = color
    el('snColor').value=color
    el('snInk').style.setProperty('--pen',color)
    el('snSwatches').querySelectorAll('.sn-swatch').forEach(x => {
      x.classList.toggle('active', x.style.background === color || rgbMatch(x.style.background, color))
    })
  }

  function rgbMatch(cssColor, hex) {
    const tmp = document.createElement('span')
    tmp.style.color = hex
    return tmp.style.color && cssColor === tmp.style.color
  }

  function ensurePageData(num) {
    if (!state.data.pages[num]) state.data.pages[num] = { strokes: [], marks: [], texts: [] }
    if (!state.data.pages[num].strokes) state.data.pages[num].strokes = []
    if (!state.data.pages[num].marks) state.data.pages[num].marks = []
    if (!state.data.pages[num].texts) state.data.pages[num].texts = []
    return state.data.pages[num]
  }

  function snapshotData() {
    return JSON.stringify({ pages: state.data.pages, bookmarks: state.data.bookmarks },(key,value)=>{
      if(typeof value!=='string'||!value.startsWith('data:image/')||value.length<1024)return value
      if(!undoImages.has(value))undoImages.set(value,undoImages.size)
      return {imageRef:undoImages.get(value)}
    })
  }

  function pushUndo(before) {
    undoStack.push(before)
    if (undoStack.length > 50) undoStack.shift()
    redoStack = []
    updateUndoButtons()
  }

  function updateUndoButtons() {
    el('snUndo').disabled = !undoStack.length
    el('snRedo').disabled = !redoStack.length
  }

  function markDirty() {
    dirtySeq++
    const badge = el('snSaveState')
    badge.textContent = 'Guardando…'
    badge.classList.remove('saved')
    clearTimeout(saveTimer)
    saveTimer = setTimeout(flushSave, 280)
  }

  async function flushSave() {
    clearTimeout(saveTimer)
    if (!state || !state.onSave) return false
    const session = state
    const seq = dirtySeq
    let ok = false
    try { ok = await session.onSave(session.book.id, session.data) } catch { ok = false }
    if (state !== session) return ok
    if (seq === dirtySeq) {
      const badge = el('snSaveState')
      if (badge) {
        badge.textContent = ok ? 'Guardado' : 'Error al guardar'
        badge.classList.toggle('saved', !!ok)
      }
    }
    return ok
  }

  function applySnapshot(raw) {
    const images=[...undoImages.keys()]
    const parsed = JSON.parse(raw,(key,value)=>Number.isInteger(value?.imageRef)?images[value.imageRef]:value)
    state.data.pages = parsed.pages
    state.data.bookmarks = parsed.bookmarks
    pageSlots.forEach(slot => {
      drawInk(slot)
      renderTexts(slot)
      objects?.render(slot)
    })
    updateBookmarkButton()
    if (currentTab === 'notes') renderDrawer()
    else updateDrawerBookmarks()
    markDirty()
  }

  el('snUndo').onclick = () => {
    if (!undoStack.length) return
    redoStack.push(snapshotData())
    applySnapshot(undoStack.pop())
    updateUndoButtons()
  }

  el('snRedo').onclick = () => {
    if (!redoStack.length) return
    undoStack.push(snapshotData())
    applySnapshot(redoStack.pop())
    updateUndoButtons()
  }

  function drawMark(ctx, mark, w, h) {
    if (!mark.rects || !mark.rects.length) return
    ctx.save()
    if (mark.kind === 'highlight') {
      ctx.fillStyle = mark.color
      ctx.globalAlpha = mark.alpha ?? 0.36
      ctx.globalCompositeOperation = 'multiply'
      for (const [x, y, rw, rh] of mark.rects) {
        ctx.fillRect(x * w, y * h, rw * w, rh * h)
      }
    } else if (mark.kind === 'underline') {
      ctx.strokeStyle = mark.color
      ctx.lineCap = 'round'
      ctx.globalAlpha = mark.alpha ?? 1
      ctx.lineWidth = Math.max(1, (w / 760) * (mark.size || 2.3))
      for (const [x, y, rw, rh] of mark.rects) {
        const yy = (y + rh) * h - ctx.lineWidth * 0.4
        ctx.beginPath()
        ctx.moveTo(x * w, yy)
        ctx.lineTo((x + rw) * w, yy)
        ctx.stroke()
      }
    } else if (mark.kind === 'strike') {
      ctx.strokeStyle = mark.color
      ctx.lineCap = 'round'
      ctx.globalAlpha = mark.alpha ?? 1
      ctx.lineWidth = Math.max(1, (w / 760) * (mark.size || 2))
      for (const [x, y, rw, rh] of mark.rects) {
        const yy = (y + rh * 0.54) * h
        ctx.beginPath()
        ctx.moveTo(x * w, yy)
        ctx.lineTo((x + rw) * w, yy)
        ctx.stroke()
      }
    }
    ctx.restore()
  }

  function drawStroke(ctx, stroke, w, h) {
    const pts = stroke.points
    if (!pts || !pts.length) return
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = stroke.color
    const baseWidth = (stroke.size || 4) * (w / 760)
    if (stroke.tool === 'highlighter') {
      ctx.globalAlpha = stroke.alpha ?? 0.35
      ctx.globalCompositeOperation = 'multiply'
      ctx.lineWidth = Math.max(9, baseWidth * 3.4)
    } else {
      ctx.globalAlpha = stroke.alpha ?? 1
      ctx.lineWidth = Math.max(1.3, baseWidth)
    }
    ctx.beginPath()
    if (pts.length === 1) {
      ctx.arc(pts[0][0] * w, pts[0][1] * h, ctx.lineWidth / 2, 0, Math.PI * 2)
      ctx.fillStyle = stroke.color
      ctx.fill()
      ctx.restore()
      return
    }
    ctx.moveTo(pts[0][0] * w, pts[0][1] * h)
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = ((pts[i][0] + pts[i + 1][0]) / 2) * w
      const my = ((pts[i][1] + pts[i + 1][1]) / 2) * h
      ctx.quadraticCurveTo(pts[i][0] * w, pts[i][1] * h, mx, my)
    }
    const last = pts[pts.length - 1]
    ctx.lineTo(last[0] * w, last[1] * h)
    ctx.stroke()
    ctx.restore()
  }

  function drawInk(slot) {
    const canvas = slot.inkCanvas
    if (!canvas.width || !canvas.height) return
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const pData = state.data.pages[slot.num]
    if (!pData) return
    const visible=item=>state.data.dark&&item.color===COLORS[0]?{...item,color:'#e0e6ed'}:item
    for (const mark of pData.marks||[]) drawMark(ctx, visible(mark), canvas.width, canvas.height)
    for (const stroke of pData.strokes||[]) drawStroke(ctx, visible(stroke), canvas.width, canvas.height)
  }

  function renderTexts(slot) {
    const layer = slot.texts
    layer.replaceChildren()
    const pData = state.data.pages[slot.num]
    if (!pData || !pData.texts) return

    pData.texts.forEach(note => {
      const box = document.createElement('div')
      box.className = 'sn-text-box'
      box.style.left = `${note.x * 100}%`
      box.style.top = `${note.y * 100}%`
      box.style.setProperty('--note-x', `${note.x * 100}%`)
      if (note.color) box.style.borderColor = note.color

      const head = document.createElement('div')
      head.className = 'sn-text-head'
      if (note.color) head.style.background = note.color + '33'
      head.innerHTML = `<span>Nota</span><button type="button" title="Eliminar nota">×</button>`
      head.querySelector('button').onclick = e => {
        e.stopPropagation()
        const before = snapshotData()
        pData.texts = pData.texts.filter(t => t.id !== note.id)
        pushUndo(before)
        renderTexts(slot)
        if (currentTab === 'notes') renderDrawer()
        markDirty()
      }

      head.onpointerdown = e => {
        if (e.target.tagName === 'BUTTON') return
        e.preventDefault()
        e.stopPropagation()
        const before = snapshotData()
        const rect = slot.wrap.getBoundingClientRect()
        const startX = e.clientX
        const startY = e.clientY
        const origX = note.x
        const origY = note.y
        let moved = false
        try { head.setPointerCapture(e.pointerId) } catch {}
        const finish = () => {
          head.onpointermove = head.onpointerup = head.onpointercancel = null
          if (moved) {
            pushUndo(before)
            markDirty()
          }
        }
        head.onpointermove = ev => {
          if (!moved && Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) <= 2) return
          moved = true
          note.x = Math.min(0.86, Math.max(0.01, origX + (ev.clientX - startX) / rect.width))
          box.style.left = `${note.x * 100}%`
          box.style.setProperty('--note-x', `${note.x * 100}%`)
          const boxH = box.offsetHeight || 0
          const maxY = Math.max(0.01, Math.min(0.92, 1 - (boxH + 2) / Math.max(1, rect.height)))
          note.y = Math.min(maxY, Math.max(0.01, origY + (ev.clientY - startY) / rect.height))
          box.style.top = `${note.y * 100}%`
        }
        head.onpointerup = finish
        head.onpointercancel = finish
      }

      const ta = document.createElement('textarea')
      ta.placeholder = 'Escribe aquí…'
      ta.value = note.text || ''
      ta.oninput = () => {
        note.text = ta.value
        if (currentTab === 'notes') renderDrawer()
        markDirty()
      }

      box.append(head, ta)
      layer.append(box)
      if (note._focus) {
        delete note._focus
        ta.focus()
        try { ta.setSelectionRange(ta.value.length, ta.value.length) } catch {}
      }
    })
  }

  function mergeLineRects(clientRects, pageRect) {
    const norm = []
    for (const r of clientRects) {
      if (r.width < 2 || r.height < 2) continue
      const x = (r.left - pageRect.left) / pageRect.width
      const y = (r.top - pageRect.top) / pageRect.height
      const w = r.width / pageRect.width
      const h = r.height / pageRect.height
      if (x + w < 0 || y + h < 0 || x > 1 || y > 1) continue
      norm.push([
        Math.max(0, x),
        Math.max(0, y),
        Math.min(1, w),
        Math.min(1, h)
      ])
    }
    norm.sort((a, b) => a[1] - b[1] || a[0] - b[0])
    const merged = []
    for (const cur of norm) {
      const prev = merged[merged.length - 1]
      if (prev && Math.abs(prev[1] - cur[1]) < Math.max(prev[3], cur[3]) * 0.55) {
        const right = Math.max(prev[0] + prev[2], cur[0] + cur[2])
        const bottom = Math.max(prev[1] + prev[3], cur[1] + cur[3])
        prev[0] = Math.min(prev[0], cur[0])
        prev[1] = Math.min(prev[1], cur[1])
        prev[2] = right - prev[0]
        prev[3] = bottom - prev[1]
      } else {
        merged.push(cur)
      }
    }
    return merged.map(r => r.map(v => Number(v.toFixed(4))))
  }

  function commitTextMark(slot, kind, rects, quoteText) {
    if (!rects || !rects.length) return
    const before = snapshotData()
    const pData = ensurePageData(slot.num)
    pData.marks.push({
      id: crypto.randomUUID(),
      kind,
      color: activeColor,
      alpha:opacity[kind==='highlight'?'smart-highlight':kind],
      size:activeSize*.55,
      rects,
      quote: quoteText ? quoteText.slice(0, 120) : ''
    })
    pushUndo(before)
    drawInk(slot)
    if (currentTab === 'notes') renderDrawer()
    markDirty()
  }

  function capturePageSelection(slot) {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null
    const range = sel.getRangeAt(0)
    if (!slot.textLayer.contains(range.commonAncestorContainer)) return null
    const text = sel.toString().trim()
    if (!text) return null
    const pageRect = slot.wrap.getBoundingClientRect()
    const rects = mergeLineRects(range.getClientRects(), pageRect)
    if (!rects.length) return null
    const bounding = range.getBoundingClientRect()
    // Se clona en el inicio de la selección antes de que el menú la limpie.
    const rangeStart = range.cloneRange()
    rangeStart.collapse(true)
    return { slot, rects, text, bounding, range: rangeStart }
  }

  studio.querySelectorAll('[data-sel]').forEach(btn => {
    btn.onclick = () => {
      if (!state || state.closing || !pendingSelection) return
      const action = btn.dataset.sel
      if (action === 'listen') {
        const range = pendingSelection.range
        hidePanels()
        if (range) narrator?.listenAt(range)
        window.getSelection()?.removeAllRanges()
        hideSelectionPopover()
        return
      }
      const { slot, rects, text } = pendingSelection
      if (action === 'translate') {
        openStudy('translate',text)
      } else if (action === 'copy') {
        if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {})
      } else if (action === 'note') {
        const before = snapshotData()
        const pData = ensurePageData(slot.num)
        const first = rects[0]
        pData.texts.push({
          id: crypto.randomUUID(),
          x: Math.min(0.75, first[0]),
          y: Math.min(0.85, first[1] + first[3] + 0.01),
          color: activeColor,
          text: `«${text.slice(0, 140)}»\n`,
          _focus: true
        })
        pushUndo(before)
        renderTexts(slot)
        if (currentTab === 'notes') renderDrawer()
        markDirty()
      } else {
        const prevColor = activeColor
        if (action === 'highlight' && prevColor === COLORS[0]) activeColor = COLORS[4]
        if (action === 'underline' && prevColor === COLORS[4]) activeColor = COLORS[1]
        if (action === 'strike' && prevColor === COLORS[4]) activeColor = COLORS[2]
        commitTextMark(slot, action, rects, text)
        activeColor = prevColor
      }
      const sel = window.getSelection()
      if (sel) sel.removeAllRanges()
      hideSelectionPopover()
    }
  })

  function pointHitStroke(stroke, nx, ny, ratio) {
    const threshold = Math.max(0.018, (stroke.size || 4) * 0.004)
    let ax, ay
    for (const [px, py] of stroke.points) {
      const dx = px - nx
      const dy = (py - ny) / ratio
      if (dx * dx + dy * dy <= threshold * threshold) return true
      if (ax !== undefined) {
        const vx = dx-ax, vy = dy-ay
        const t = Math.max(0,Math.min(1,-(ax*vx+ay*vy)/(vx*vx+vy*vy||1)))
        if (Math.hypot(ax+t*vx,ay+t*vy)<=threshold) return true
      }
      ax=dx
      ay=dy
    }
    return false
  }

  function pointHitMark(mark, nx, ny) {
    for (const [x, y, w, h] of mark.rects) {
      if (nx >= x - 0.01 && nx <= x + w + 0.01 && ny >= y - 0.01 && ny <= y + h + 0.01) return true
    }
    return false
  }

  function eraseAt(slot, nx, ny, ratio) {
    const pData = state.data.pages[slot.num]
    if (!pData) return
    let changed = false
    if (pData.strokes && pData.strokes.length) {
      const next = pData.strokes.filter(s => !pointHitStroke(s, nx, ny, ratio))
      if (next.length !== pData.strokes.length) {
        pData.strokes = next
        changed = true
      }
    }
    if (pData.marks && pData.marks.length) {
      const nextMarks = pData.marks.filter(m => !pointHitMark(m, nx, ny))
      if (nextMarks.length !== pData.marks.length) {
        pData.marks = nextMarks
        changed = true
      }
    }
    if (changed) drawInk(slot)
  }

  function bindPageInteractions(slot) {
    const ink = slot.inkCanvas
    let activeStroke = null
    let beforeDraw = null
    let erasing = false
    let startPt = null

    ink.addEventListener('pointerdown', e => {
      if (activeTool !== 'pen' && activeTool !== 'highlighter' && activeTool !== 'eraser') return
      e.preventDefault()
      ink.setPointerCapture(e.pointerId)
      const rect = ink.getBoundingClientRect()
      const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
      const ny = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height))
      beforeDraw = snapshotData()

      if (activeTool === 'eraser') {
        erasing = true
        eraseAt(slot, nx, ny, rect.width / rect.height)
        return
      }

      const pData = ensurePageData(slot.num)
      startPt = [Number(nx.toFixed(4)), Number(ny.toFixed(4))]
      activeStroke = {
        tool: activeTool,
        alpha: opacity[activeTool],
        color: activeColor,
        size: activeSize,
        points: [startPt]
      }
      pData.strokes.push(activeStroke)
      drawInk(slot)
    })

    ink.addEventListener('pointermove', e => {
      if (!activeStroke && !erasing) return
      const rect = ink.getBoundingClientRect()
      const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
      const ny = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height))

      if (erasing) {
        eraseAt(slot, nx, ny, rect.width / rect.height)
        return
      }
      if (straightMode || e.shiftKey) {
        let endX = nx
        let endY = ny
        if (Math.abs(endY - startPt[1]) * rect.height < 14) endY = startPt[1]
        activeStroke.points = [startPt, [Number(endX.toFixed(4)), Number(endY.toFixed(4))]]
        drawInk(slot)
        return
      }
      const prev = activeStroke.points[activeStroke.points.length - 1]
      if (Math.hypot(nx - prev[0], ny - prev[1]) < 0.0025) return
      activeStroke.points.push([Number(nx.toFixed(4)), Number(ny.toFixed(4))])
      drawInk(slot)
    })

    const finishPointer = () => {
      if (activeStroke) {
        // Un marcador casi horizontal sigue la línea impresa. No altera dibujos libres.
        const pts = activeStroke.points
        const end = pts[pts.length-1]
        const box = ink.getBoundingClientRect()
        const dx = Math.abs(startPt[0]-end[0])*box.width
        if (activeStroke.tool==='highlighter' && dx>25 &&
            pts.every(pt=>Math.abs(pt[1]-startPt[1])*box.height<Math.min(20,dx*.12))){
          const client=pt=>({x:box.left+pt[0]*box.width,y:box.top+pt[1]*box.height})
          const match=window.snapUnderline(slot,client(startPt),client(end))
          if(match){
            const page=ensurePageData(slot.num)
            page.strokes.pop()
            page.marks.push({id:crypto.randomUUID(),kind:'highlight',color:activeStroke.color,
              alpha:activeStroke.alpha,rects:match.rects,quote:match.text.slice(0,120)})
            if(currentTab==='notes')renderDrawer()
          }else{
            activeStroke.points=[startPt,[end[0],startPt[1]]]
          }
          drawInk(slot)
        }
        activeStroke = null
        startPt = null
        pushUndo(beforeDraw)
        markDirty()
      } else if (erasing) {
        erasing = false
        if (beforeDraw !== snapshotData()) {
          pushUndo(beforeDraw)
          if (currentTab === 'notes') renderDrawer()
          markDirty()
        }
      }
      beforeDraw = null
    }
    ink.addEventListener('pointerup', finishPointer)
    ink.addEventListener('pointercancel', finishPointer)

    let start
    let longPressTimer = null
    let longPressStart = null
    let lastTouchSelectAt = 0
    const cancelLongPress = () => {
      if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null }
      longPressStart = null
    }
    const caretRangeAtPoint = (x, y) => {
      let range = null
      if (document.caretRangeFromPoint) range = document.caretRangeFromPoint(x, y)
      else if (document.caretPositionFromPoint) {
        const pos = document.caretPositionFromPoint(x, y)
        if (pos) { range = document.createRange(); range.setStart(pos.offsetNode, pos.offset); range.collapse(true) }
      }
      if (!range || !slot.textLayer.contains(range.startContainer)) return null
      return range
    }
    const snapSelection = (dragStart, dragEnd, aligned) => {
      const pageRect = slot.wrap.getBoundingClientRect()
      let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
      for (const [x, y, w, h] of aligned.rects) {
        left = Math.min(left, pageRect.left + x * pageRect.width)
        top = Math.min(top, pageRect.top + y * pageRect.height)
        right = Math.max(right, pageRect.left + (x + w) * pageRect.width)
        bottom = Math.max(bottom, pageRect.top + (y + h) * pageRect.height)
      }
      if (!Number.isFinite(left) || !Number.isFinite(top)) return null
      let range = caretRangeAtPoint(dragStart.x, dragStart.y)
      if (range) {
        range = range.cloneRange()
        range.collapse(true)
      }
      return {
        slot,
        rects: aligned.rects,
        text: aligned.text,
        bounding: { left, top, right, bottom, width: right - left, height: bottom - top },
        range
      }
    }
    const selectWordAt = (x, y) => {
      const sel = window.getSelection()
      if (!sel) return null
      const range = caretRangeAtPoint(x, y)
      if (!range || range.startContainer.nodeType !== 3) return null
      const node = range.startContainer
      const value = node.nodeValue || ''
      let at = Math.min(Math.max(range.startOffset, 0), Math.max(0, value.length - 1))
      const isWord = ch => !!ch && !/\s/.test(ch)
      if (!isWord(value[at])) {
        let left = at, right = at
        while (left >= 0 && !isWord(value[left])) left--
        while (right < value.length && !isWord(value[right])) right++
        if (left >= 0 && (right >= value.length || at - left <= right - at)) at = left
        else if (right < value.length) at = right
        else return null
      }
      let from = at, to = at + 1
      while (from > 0 && isWord(value[from - 1])) from--
      while (to < value.length && isWord(value[to])) to++
      const wordRange = document.createRange()
      wordRange.setStart(node, from)
      wordRange.setEnd(node, to)
      sel.removeAllRanges()
      sel.addRange(wordRange)
      return capturePageSelection(slot)
    }
    const lineTool = () => activeTool === 'underline' || activeTool === 'smart-highlight' || activeTool === 'strike'
    slot.textLayer.addEventListener('pointerdown', e => {
      start = { x:e.clientX, y:e.clientY }
      cancelLongPress()
      if (lineTool()) {
        try { slot.textLayer.setPointerCapture(e.pointerId) } catch {}
      } else if (activeTool === 'hand' && e.pointerType === 'touch') {
        // Pulsación larga táctil: selecciona una palabra y abre el menú silencioso.
        longPressStart = { x: e.clientX, y: e.clientY, pointerId: e.pointerId }
        longPressTimer = setTimeout(() => {
          longPressTimer = null
          if (!isCurrentSession(state) || activeTool !== 'hand' || !slot.wrap.isConnected) return
          const picked = selectWordAt(longPressStart.x, longPressStart.y)
          if (picked) {
            lastTouchSelectAt = performance.now()
            showSelectionPopover(picked)
          }
        }, 480)
      }
    })
    slot.textLayer.addEventListener('pointermove', e => {
      if (longPressTimer && longPressStart && e.pointerId === longPressStart.pointerId &&
          Math.hypot(e.clientX - longPressStart.x, e.clientY - longPressStart.y) > 8) cancelLongPress()
    })
    slot.textLayer.addEventListener('contextmenu', e => {
      if (activeTool === 'hand' && lastTouchSelectAt && performance.now() - lastTouchSelectAt < 1200) e.preventDefault()
    })
    slot.textLayer.addEventListener('pointercancel', () => { start = null; cancelLongPress() })
    slot.textLayer.addEventListener('pointerup', e => {
      const tool = activeTool
      cancelLongPress()
      const dragStart = start
      const dragEnd = { x: e.clientX, y: e.clientY }
      const dragged = !!dragStart && Math.hypot(dragEnd.x - dragStart.x, dragEnd.y - dragStart.y) >= 5
      const aligned = dragStart && (lineTool() || (tool === 'hand' && dragged)) &&
        window.snapUnderline(slot, dragStart, dragEnd)
      start = null
      setTimeout(() => {
        if (!slot.wrap.isConnected || !state) return
        const selection = capturePageSelection(slot)
        // Subrayar prioriza el ajuste al renglón; Resaltar y Tachar usan la
        // selección real (multilínea) y recurren al ajuste por coordenadas en táctil.
        let picked = tool === 'underline' ? (aligned || selection)
          : (selection || ((tool === 'smart-highlight' || tool === 'strike') ? aligned : null))
        // En zooms pequeños Chrome puede no crear selección al arrastrar con ratón;
        // se usa el mismo ajuste por coordenadas para ofrecer el menú en modo Leer.
        if (!picked && tool === 'hand' && aligned) picked = snapSelection(dragStart, dragEnd, aligned)
        if (!picked) {
          if (tool === 'underline' && !slot.textLayer.textContent.trim())
            window.notify('Página sin texto seleccionable. Usa Marcador o Pluma con Recta.')
          hideSelectionPopover()
          return
        }
        if (activeTool === 'smart-highlight' || activeTool === 'underline' || activeTool === 'strike') {
          const kind = activeTool === 'smart-highlight' ? 'highlight' : activeTool
          commitTextMark(slot, kind, picked.rects, picked.text)
          const sel = window.getSelection()
          if (sel) sel.removeAllRanges()
          return
        }
        if (activeTool === 'hand') showSelectionPopover(picked)
      }, 10)
    })

    slot.texts.addEventListener('click', e => {
      if (activeTool !== 'text' || e.target !== slot.texts) return
      const rect = slot.texts.getBoundingClientRect()
      const nx = Math.min(0.75, Math.max(0.02, (e.clientX - rect.left) / rect.width))
      const ny = Math.min(0.85, Math.max(0.02, (e.clientY - rect.top) / rect.height))
      const before = snapshotData()
      const pData = ensurePageData(slot.num)
      pData.texts.push({
        id: crypto.randomUUID(),
        x: Number(nx.toFixed(4)),
        y: Number(ny.toFixed(4)),
        color: activeColor,
        text: '',
        _focus: true
      })
      pushUndo(before)
      renderTexts(slot)
      if (currentTab === 'notes') renderDrawer()
      markDirty()
    })
  }

  function renderPdfPage(slot) {
    if (!state || !pdfDoc || state.closing || !slot || !slot.wrap.isConnected) return Promise.resolve()
    if (slot.renderPromise) return slot.renderPromise
    if (slot.renderedScale === state.data.zoom) return Promise.resolve()
    const session = state
    const doc = pdfDoc
    const scale = state.data.zoom
    slot.rendering = true
    const task = (async () => {
      let page = null
      try {
        page = await doc.getPage(slot.num)
        if (!isCurrentSession(session, doc)) return
        const cssVp = page.getViewport({ scale })
        const dpr = Math.min(2, window.devicePixelRatio || 1, Math.sqrt(5000000/(cssVp.width*cssVp.height)))
        const renderVp = page.getViewport({ scale: scale * dpr })

        slot.pdfCanvas.width = Math.max(1, Math.round(renderVp.width))
        slot.pdfCanvas.height = Math.max(1, Math.round(renderVp.height))

        slot.inkCanvas.width = Math.max(1, Math.round(cssVp.width * dpr))
        slot.inkCanvas.height = Math.max(1, Math.round(cssVp.height * dpr))

        const ctx = slot.pdfCanvas.getContext('2d')
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, slot.pdfCanvas.width, slot.pdfCanvas.height)
        await page.render({ canvasContext: ctx, viewport: renderVp }).promise
        if (!isCurrentSession(session, doc)) return
        slot.renderedScale = scale
        if (state.data.zoom !== scale) return

        slot.textLayer.replaceChildren()
        slot.textLayer.style.setProperty('--scale-factor', String(scale))
        try {
          const textContent = session.data.ocr?.[slot.num] || await page.getTextContent()
          if (!isCurrentSession(session, doc) || state.data.zoom !== scale) return
          await window.pdfjsLib.renderTextLayer({
            textContentSource: textContent,
            container: slot.textLayer,
            viewport: cssVp,
            textDivs: []
          }).promise
        } catch {}
        if (!isCurrentSession(session, doc) || state.data.zoom !== scale) return
        drawInk(slot)
      } catch (err) {
        if (!err || err.name !== 'RenderingCancelledException') {
          if (isCurrentSession(session, doc)) console.warn('Página no disponible', err)
        }
      } finally {
        try { page?.cleanup?.() } catch {}
        slot.rendering = false
        slot.renderPromise = null
        if (!isCurrentSession(session, doc)) return
        if (state.data.zoom !== scale) {
          if (keepRendered || pageVisible(slot)) renderPdfPage(slot)
          else releaseSlot(slot)
          return
        }
        if (!keepRendered && !pageVisible(slot)) releaseSlot(slot)
      }
    })()
    slot.renderPromise = task
    return task
  }

  async function renderThumbnail(num, canvas) {
    const doc = pdfDoc
    if (!doc || canvas.dataset.done) return
    canvas.dataset.done = '1'
    let page = null
    try {
      page = await doc.getPage(num)
      if (doc !== pdfDoc || !canvas.isConnected) return
      const base = page.getViewport({ scale: 1 })
      const vp = page.getViewport({ scale: 180 / base.width })
      canvas.width = Math.max(1, Math.round(vp.width))
      canvas.height = Math.max(1, Math.round(vp.height))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: ctx, viewport: vp }).promise
    } catch {}
    finally { try { page?.cleanup?.() } catch {} }
  }

  function renderDrawer() {
    const pane = el('snDrawerPane')
    thumbnails?.disconnect()
    pane.replaceChildren()
    if (!state) return

    if (currentTab === 'pages') {
      thumbnails = new IntersectionObserver(entries=>{
        if (!state || state.closing) return
        for(const entry of entries){
          if(!entry.isIntersecting)continue
          const card=entry.target
          thumbnails.unobserve(card)
          renderThumbnail(Number(card.dataset.thumb),card.querySelector('canvas'))
        }
      },{root:pane,rootMargin:'250px'})
      pageSlots.forEach(slot => {
        const card = document.createElement('button')
        card.type = 'button'
        card.className = 'sn-thumb' + (slot.num === state.data.lastPage ? ' active' : '')
        card.dataset.thumb = slot.num
        const c = document.createElement('canvas')
        const lbl = document.createElement('span')
        lbl.textContent = `Página ${slot.num}`
        card.append(c, lbl)
        if (state.data.bookmarks.includes(slot.num)) {
          const bm = document.createElement('span')
          bm.className = 'sn-bm-mark'
          bm.textContent = '★'
          card.append(bm)
        }
        card.onclick = () => goToPage(slot.num)
        pane.append(card)
        thumbnails.observe(card)
      })
      return
    }

    const memoWrap = document.createElement('div')
    memoWrap.className = 'sn-memo-box'
    const memoLabel = document.createElement('label')
    memoLabel.textContent = 'Cuaderno de apuntes'
    const memo = document.createElement('textarea')
    memo.className = 'sn-memo'
    memo.placeholder = 'Resumen, ideas clave o citas de este PDF…'
    memo.value = state.data.sideNotes || ''
    memo.oninput = () => {
      state.data.sideNotes = memo.value
      markDirty()
    }
    memoWrap.append(memoLabel, memo)
    pane.append(memoWrap)

    const list = document.createElement('div')
    list.className = 'sn-notes-list'

    if (state.data.bookmarks.length) {
      const h = document.createElement('label')
      h.textContent = 'Marcadores'
      h.style.cssText = 'font-size:12px;font-weight:700;text-transform:uppercase;opacity:.7;margin-top:8px'
      list.append(h)
      state.data.bookmarks.slice().sort((a, b) => a - b).forEach(num => {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'sn-note-item'
        const strong = document.createElement('strong')
        strong.textContent = `★ Página ${num}`
        const detail = document.createElement('span')
        detail.textContent = 'Ir a página marcada'
        b.append(strong, detail)
        b.onclick = () => goToPage(num)
        list.append(b)
      })
    }

    const items = []
    Object.entries(state.data.pages).forEach(([num, pData]) => {
      ;(pData.marks || []).forEach(m => {
        if (m.quote) {
          const label = m.kind === 'underline' ? 'Subrayado' : m.kind === 'strike' ? 'Tachado' : 'Resaltado'
          items.push({ num: Number(num), tag: `${label} · Pág. ${num}`, text: m.quote })
        }
      })
      ;(pData.texts || []).forEach(t => {
        if (t.text && t.text.trim()) items.push({ num: Number(num), tag: `Nota · Pág. ${num}`, text: t.text.trim() })
      })
    })
    if (items.length) {
      const h = document.createElement('label')
      h.textContent = 'Subrayados y notas'
      h.style.cssText = 'font-size:12px;font-weight:700;text-transform:uppercase;opacity:.7;margin-top:8px'
      list.append(h)
      items.sort((a, b) => a.num - b.num).forEach(item => {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'sn-note-item'
        const strong = document.createElement('strong')
        strong.textContent = item.tag
        const s = document.createElement('span')
        s.textContent = item.text.slice(0, 90)
        b.append(strong, s)
        b.onclick = () => goToPage(item.num)
        list.append(b)
      })
    }
    pane.append(list)
  }

  function updateDrawerBookmarks() {
    if (!state) return
    el('snDrawerPane').querySelectorAll('.sn-thumb').forEach(card => {
      const marked = state.data.bookmarks.includes(Number(card.dataset.thumb))
      const star = card.querySelector('.sn-bm-mark')
      if (marked && !star) {
        const bm = document.createElement('span')
        bm.className = 'sn-bm-mark'
        bm.textContent = '★'
        card.append(bm)
      } else if (!marked && star) {
        star.remove()
      }
    })
  }

  function updateBookmarkButton() {
    if (!state) return
    const active = state.data.bookmarks.includes(state.data.lastPage)
    el('snBookmark').classList.toggle('active', active)
    el('snBookmark').title = active ? 'Quitar marcador' : 'Marcar esta página'
  }

  function setCurrentPage(num) {
    if (!state || !pdfDoc || state.closing) return
    const target = Math.round(Number(num))
    if (!Number.isFinite(target)) return
    const clamped = Math.min(pdfDoc.numPages, Math.max(1, target))
    if (state.data.lastPage !== clamped) markDirty()
    state.data.lastPage = clamped
    study?.syncBook()
    el('snPageInput').value = clamped
    el('snPrev').disabled = clamped <= 1
    el('snNext').disabled = clamped >= pdfDoc.numPages
    updateBookmarkButton()
    el('snDrawerPane').querySelectorAll('.sn-thumb').forEach(t => {
      t.classList.toggle('active', Number(t.dataset.thumb) === clamped)
    })
  }

  function goToPage(num) {
    if(smallScreen.matches)studio.classList.add('no-drawer')
    if (!state || !pdfDoc || state.closing) return
    const target = Math.round(Number(num))
    if (!Number.isFinite(target)) return
    const clamped = Math.min(pdfDoc.numPages, Math.max(1, target))
    const slot = pageSlots[clamped - 1]
    if (!slot) return
    const previous = state.data.lastPage
    const from = pageSlots[previous - 1]
    let instant = Math.abs(clamped - previous) > 1
    if (!instant && from && from !== slot) {
      const a = from.wrap.getBoundingClientRect()
      const b = slot.wrap.getBoundingClientRect()
      instant = Math.abs(b.top - a.top) > window.innerHeight * 1.4
    }
    setCurrentPage(clamped)
    scrollToPageSlot(slot, instant)
    renderPdfPage(slot)
    markDirty()
  }

  async function applyZoom(nextZoom) {
    if (!state || !pdfDoc || state.closing) return
    const session = state
    const doc = pdfDoc
    const prevZoom = Number(state.data.zoom) || 1
    const zoom = Math.min(2.2, Math.max(0.05, Number(Number(nextZoom).toFixed(2))))
    if (!Number.isFinite(zoom) || zoom === prevZoom) return
    hideSelectionPopover()
    const anchor = captureScrollAnchor()
    const visibleBefore = new Set(pageSlots.filter(s => pageVisible(s)))
    state.data.zoom = zoom
    el('snZoomLabel').textContent = `${Math.round(zoom * 100)}%`
    const ratio = zoom / prevZoom
    for (const slot of pageSlots) {
      const width = parseFloat(slot.wrap.style.width) || slot.wrap.getBoundingClientRect().width
      const height = parseFloat(slot.wrap.style.height) || slot.wrap.getBoundingClientRect().height
      if (!width || !height) continue
      slot.wrap.style.width = `${Math.round(width * ratio)}px`
      slot.wrap.style.height = `${Math.round(height * ratio)}px`
      slot.renderedScale = 0
      if (!visibleBefore.has(slot)) releaseSlot(slot)
    }
    restoreScrollAnchor(anchor)
    if (!isCurrentSession(session, doc)) return
    const current = pageSlots[(state.data.lastPage || 1) - 1]
    if (current) renderPdfPage(current)
    pageSlots.forEach(s => {
      if (pageVisible(s)) renderPdfPage(s)
    })
    markDirty()
  }

  async function fitWidth() {
    if (!state || !pdfDoc || state.closing) return
    const session = state
    const doc = pdfDoc
    try {
      const page = await doc.getPage(state.data.lastPage || 1)
      if (!isCurrentSession(session, doc)) return
      const base = page.getViewport({ scale: 1 })
      page.cleanup()
      const available = Math.max(300, el('snStage').clientWidth - 64)
      await applyZoom(Math.min(1.6, available / base.width))
    } catch (err) {
      if (isCurrentSession(session, doc)) console.warn('Página no disponible', err)
    }
  }

  el('snPrev').onclick = () => goToPage(state.data.lastPage - 1)
  el('snNext').onclick = () => goToPage(state.data.lastPage + 1)
  el('snPageInput').onchange = () => goToPage(Number(el('snPageInput').value) || 1)
  el('snZoomIn').onclick = () => applyZoom(state.data.zoom + 0.15)
  el('snZoomOut').onclick = () => applyZoom(state.data.zoom - 0.15)
  el('snZoomFit').onclick = fitWidth
  el('snDrawerBtn').onclick = () => studio.classList.toggle('no-drawer')
  el('snStage').addEventListener('scroll', hideSelectionPopover)

  function applyPaper(mode,save=true){
    const data=state.data
    const wasDark=data.dark
    data.paper=mode
    data.dark=mode==='dark'
    studio.dataset.paper=mode
    studio.classList.toggle('sn-dark',data.dark)
    el('snDarkBtn').classList.toggle('active',data.dark)
    el('snDarkBtn').setAttribute('aria-pressed',data.dark)
    el('snDarkBtn').title=data.dark?'Cambiar a modo claro':'Cambiar a modo oscuro'
    el('snPaper').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.paper===mode))
    el('snBrightness').value=data.brightness??100
    el('snLight').value=el('snBrightness').value+' %'
    studio.style.setProperty('--paper-light',el('snBrightness').value+'%')
    if(wasDark!==data.dark)pageSlots.forEach(s=>{if(s.renderedScale)drawInk(s)})
    if(save)markDirty()
  }
  el('snDarkBtn').onclick=()=>applyPaper(state.data.dark?'light':'dark')
  el('snPaper').querySelectorAll('button').forEach(b=>b.onclick=()=>applyPaper(b.dataset.paper))
  el('snBrightness').oninput=e=>{
    state.data.brightness=Number(e.target.value)
    applyPaper(state.data.paper)
  }
  function focusMode(on){
    hidePanels()
    studio.classList.toggle('sn-focus',on)
    el('snExitFocus').hidden=!on
    if(on){
      setTool('hand')
      studio.requestFullscreen?.().catch(()=>{})
    }else if(document.fullscreenElement===studio)document.exitFullscreen().catch(()=>{})
  }
  el('snFocus').onclick=()=>focusMode(true)
  el('snExitFocus').onclick=()=>focusMode(false)
  document.addEventListener('fullscreenchange',()=>{
    if(!document.fullscreenElement&&studio.classList.contains('sn-focus'))focusMode(false)
  })
  el('snExport').onclick=async()=>{
    if(!pdfDoc||state.closing)return
    const session=state
    const button=el('snExport')
    button.disabled=true
    try{
      await window.exportNotes({
        blob:session.blob,title:session.book.title,pages:session.data.pages,objects,
        drawMark,drawStroke,active:()=>isCurrentSession(session),
        progress:(n,total)=>button.querySelector('span').textContent=`${n}/${total}`
      })
    }catch(error){
      if(isCurrentSession(session))window.notify(`No se pudo exportar: ${error.message}`)
    }finally{
      button.disabled=false
      button.querySelector('span').textContent='Exportar'
    }
  }

  el('snPrintBtn').onclick = async () => {
    hidePanels()
    if (!state || !pdfDoc || state.closing) return
    const session = state
    keepRendered = true
    try {
      for (const s of pageSlots) {
        if (!isCurrentSession(session)) return
        await renderPdfPage(s)
      }
      if (!isCurrentSession(session)) return
      window.print()
    } finally {
      keepRendered = false
      if (isCurrentSession(session)) pageSlots.forEach(s => { if (!pageVisible(s)) releaseSlot(s) })
    }
  }

  el('snBookmark').onclick = () => {
    const before = snapshotData()
    const p = state.data.lastPage
    const i = state.data.bookmarks.indexOf(p)
    if (i >= 0) state.data.bookmarks.splice(i, 1)
    else state.data.bookmarks.push(p)
    pushUndo(before)
    updateBookmarkButton()
    if (currentTab === 'notes') renderDrawer()
    else updateDrawerBookmarks()
    markDirty()
  }

  el('snClearPage').onclick = () => {
    const pData = state.data.pages[state.data.lastPage]
    if (!pData || (!pData.strokes?.length && !pData.marks?.length && !pData.texts?.length && !pData.objects?.length)) return
    if (!confirm(`¿Borrar todas las anotaciones de la página ${state.data.lastPage}?`)) return
    const before = snapshotData()
    pData.strokes = []
    pData.marks = []
    pData.texts = []
    pData.objects = []
    pushUndo(before)
    const slot = pageSlots[state.data.lastPage - 1]
    if (slot) {
      drawInk(slot)
      renderTexts(slot)
      objects?.render(slot)
    }
    if (currentTab === 'notes') renderDrawer()
    markDirty()
  }

  el('snEditBook').onclick = async () => {
    const cb = state.onEditBook
    const book = state.book
    await closeStudio()
    if (cb) cb(book)
  }

  el('snRawPdf').onclick = () => {
    if (!state || !state.blob) return
    const url = URL.createObjectURL(state.blob)
    window.open(url, '_blank', 'noopener')
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  }

  async function closeStudio() {
    if (!state || state.closing) return
    state.closing=true
    closeMenus()
    if(studio.classList.contains('sn-focus'))focusMode(false)
    objects?.destroy()
    objects=null
    study?.destroy()
    study=null
    ocr?.destroy()
    ocr=null
    narrator?.destroy()
    narrator=null
    thumbnails?.disconnect()
    el('snListen').disabled=true
    hideSelectionPopover()
    if (!await flushSave()) window.notify('No se pudieron guardar los apuntes. Revisa el espacio disponible.')
    if (observer) {
      observer.disconnect()
      observer = null
    }
    pageSlots.forEach(s => releaseSlot(s, true))
    pageSlots = []
    undoStack=[]
    redoStack=[]
    undoImages.clear()
    if (pdfDoc) {
      try { await pdfDoc.destroy() } catch {}
      pdfDoc = null
    }
    if (loadingTask) {
      try { await loadingTask.destroy() } catch {}
      loadingTask = null
    }
    const onClose = state.onClose
    state = null
    studio.hidden = true
    el('snPages').replaceChildren()
    el('snDrawerPane').replaceChildren()
    if (onClose) onClose()
  }

  el('snBack').onclick = closeStudio
  // beforeunload inicia la transacción de IndexedDB a tiempo de completarse al recargar o cerrar.
  window.addEventListener('beforeunload',()=>{if(state&&!state.closing)flushSave()})
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&state&&!state.closing)flushSave()})
  window.addEventListener('pagehide',()=>{if(state&&!state.closing)flushSave()})

  document.addEventListener('keydown', e => {
    if (studio.hidden || !state) return
    const tag = document.activeElement && document.activeElement.tagName
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){
      e.preventDefault()
      openStudy('search')
      return
    }
    if(e.key==='Escape'){
      if(openMenu){closeMenus();return}
      if(pendingSelection){hideSelectionPopover();return}
      if(studio.classList.contains('sn-focus')){focusMode(false);return}
      if([...studio.children].some(x=>x.matches('.narrator,.study-panel,.ocr-panel')&&!x.hidden)){
        hidePanels()
        return
      }
    }
    if(e.defaultPrevented||document.activeElement?.isContentEditable)return
    const active = document.activeElement
    const type = String(active?.type || '').toLowerCase()
    const textEntry = tag === 'TEXTAREA' || tag === 'SELECT' ||
      (tag === 'INPUT' && !['range', 'color', 'checkbox', 'radio', 'button', 'submit', 'reset', 'file'].includes(type))
    if (e.key === 'Escape' && !textEntry) {
      closeStudio()
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !textEntry) {
      e.preventDefault()
      if (e.shiftKey) el('snRedo').click()
      else el('snUndo').click()
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !textEntry) {
      e.preventDefault()
      el('snRedo').click()
    }
  })

  window.openPdfStudio = async function (book, blob, savedNotes, callbacks) {
    if (state?.closing) return
    if (state) await closeStudio()
    undoStack = []
    redoStack = []
    dirtySeq = 0
    hideSelectionPopover()
    updateUndoButtons()

    const defaultData = {
      lastPage: 1,
      zoom: 1.1,
      dark: false,
      bookmarks: [],
      sideNotes: '',
      pages: {}
    }
    state = {
      book,
      blob,
      data: Object.assign(defaultData, savedNotes || {}),
      onSave: callbacks && callbacks.onSave,
      onEditBook: callbacks && callbacks.onEditBook,
      onClose: callbacks && callbacks.onClose
    }
    if (!state.data.pages) state.data.pages = {}
    if (!Array.isArray(state.data.bookmarks)) state.data.bookmarks = []
    state.data.zoom = Math.min(2.2, Math.max(0.05, Number(state.data.zoom) || 1.1))

    applyPaper(state.data.paper || (state.data.dark?'dark':'light'),false)
    setTool('hand')
    setActiveColor(COLORS[4])
    studio.classList.toggle('no-drawer', window.innerWidth < 860)
    el('snTitle').textContent = book.title
    el('snSaveState').textContent = 'Guardado'
    el('snSaveState').classList.add('saved')
    el('snPages').innerHTML = '<p class="sn-loading">Abriendo el editor de notas…</p>'
    const session = state
    el('snStage').scrollTop = 0
    studio.hidden = false

    try {
      const task = await window.pdfCover.openDocument(blob)
      if(session!==state||session.closing)return task.destroy()
      loadingTask = task
      const doc = await task.promise
      if(session!==state||session.closing)return
      pdfDoc = doc
      const total = pdfDoc.numPages
      el('snPageTotal').textContent = `/ ${total}`
      el('snPageInput').max = total
      el('snZoomLabel').textContent = `${Math.round(state.data.zoom * 100)}%`

      const pagesWrap = el('snPages')
      pagesWrap.replaceChildren()
      pageSlots = []
      const common={studio,doc,data:session.data,save:()=>{if(!isCurrentSession(session))return false;return flushSave()},notify:window.notify}
      objects=window.createObjects?.({ ...common,getPage:ensurePageData,before:snapshotData,
        commit:before=>{if(isCurrentSession(session)){pushUndo(before);markDirty()}}
      })

      const firstPage = await pdfDoc.getPage(1)
      if(session!==state||session.closing)return
      const firstVp = firstPage.getViewport({ scale: 1 })
      firstPage.cleanup()
      if (window.innerWidth <= 860) {
        const fit = Math.floor((el('snStage').clientWidth - 22) / firstVp.width * 100) / 100
        state.data.zoom = Math.max(0.05, Math.min(savedNotes?.zoom || 1.45, fit))
        el('snZoomLabel').textContent = `${Math.round(state.data.zoom * 100)}%`
      } else if (!savedNotes || !savedNotes.zoom) {
        const avail = Math.max(320, el('snStage').clientWidth - 72)
        state.data.zoom = Math.min(1.45, Math.max(0.05, Number((avail / firstVp.width).toFixed(2))))
        el('snZoomLabel').textContent = `${Math.round(state.data.zoom * 100)}%`
      }

      for (let num = 1; num <= total; num++) {
        if(session!==state||session.closing)return
        const page = await doc.getPage(num)
        if(session!==state||session.closing)return
        const vp = page.getViewport({ scale: state.data.zoom })
        page.cleanup()

        const wrap = document.createElement('div')
        wrap.className = `sn-page tool-${activeTool}`
        wrap.style.width = `${Math.round(vp.width)}px`
        wrap.style.height = `${Math.round(vp.height)}px`
        wrap.dataset.page = num

        const pdfCanvas = document.createElement('canvas')
        pdfCanvas.className = 'sn-pdf'
        const inkCanvas = document.createElement('canvas')
        inkCanvas.className = 'sn-ink'
        const textLayer = document.createElement('div')
        textLayer.className = 'sn-text-layer'
        const texts = document.createElement('div')
        texts.className = 'sn-texts'
        const tag = document.createElement('span')
        tag.className = 'sn-page-tag'
        tag.textContent = `${num}`

        wrap.append(pdfCanvas, inkCanvas, textLayer, texts, tag)
        pagesWrap.append(wrap)

        const slot = { num, wrap, pdfCanvas, inkCanvas, textLayer, texts, renderedScale: 0, rendering: false, renderPromise: null }
        pageSlots.push(slot)
        bindPageInteractions(slot)
        renderTexts(slot)
        objects?.render(slot)
      }

      const visiblePages=new Set()
      observer = new IntersectionObserver(entries => {
        if(session!==state||session.closing)return
        entries.forEach(entry => {
          const num = Number(entry.target.dataset.page)
          const slot = pageSlots[num - 1]
          if (!slot) return
          if (entry.isIntersecting) {
            renderPdfPage(slot)
            visiblePages.add(slot)
          } else {
            visiblePages.delete(slot)
            releaseSlot(slot)
          }
        })
        const bounds=el('snStage').getBoundingClientRect()
        let bestArea=0
        let current
        for(const s of visiblePages){
          const r=s.wrap.getBoundingClientRect()
          const area=Math.min(r.bottom,bounds.bottom)-Math.max(r.top,bounds.top)
          if(area>bestArea){bestArea=area;current=s.num}
        }
        if(current)setCurrentPage(current)
      }, { root: el('snStage'), threshold: [0.05, 0.45, 0.8] })

      pageSlots.forEach(s => observer.observe(s.wrap))
      setCurrentPage(state.data.lastPage || 1)
      renderDrawer()
      state.data.bookId=book.id

      const reveal = async num => {
        if (!isCurrentSession(session, doc)) return false
        const target = Math.round(Number(num))
        if (!Number.isFinite(target)) return false
        const clamped = Math.min(doc.numPages, Math.max(1, target))
        const slot = pageSlots[clamped - 1]
        if (!slot || !slot.wrap.isConnected) return false
        if (!pageVisible(slot)) {
          setCurrentPage(clamped)
          scrollToPageSlot(slot, true)
        }
        for (let attempt = 0; attempt < 2; attempt++) {
          if (slot.renderedScale === state.data.zoom && !slot.renderPromise) break
          await (slot.renderPromise || renderPdfPage(slot))
          if (!isCurrentSession(session, doc)) return false
        }
        return slot.wrap.isConnected
      }

      if (session !== state || session.closing) return
      study=window.createStudy?.({...common,jump:goToPage,visiblePages,stopVoice:()=>narrator?.close(),
        listenTranslated:num=>narrator?.listenTranslated(num),getText:async num=>{
        const content=session.data.ocr?.[num]||await (await doc.getPage(num)).getTextContent()
        return window.readingMap(content).text
      }})
      ocr=window.createOCR?.({...common,refresh:async num=>{
        if(!isCurrentSession(session))return
        study?.refreshPage(num)
        const slot=pageSlots[num-1]
        if(!slot)return
        if(slot.renderPromise)await slot.renderPromise
        if(!isCurrentSession(session))return
        slot.renderedScale=0
        if(pageVisible(slot))await renderPdfPage(slot)
      }})
      narrator=window.createNarrator(doc,state.data,book.title,markDirty,flushSave,reveal,study)
      el('snListen').disabled=false

      const startSlot = pageSlots[(state.data.lastPage || 1) - 1]
      if (startSlot) {
        if ((state.data.lastPage || 1) > 1) scrollToPageSlot(startSlot, true)
        if (session !== state || session.closing) return
        await renderPdfPage(startSlot)
      }
    } catch (err) {
      if(session===state&&!session.closing)el('snPages').textContent=`No se pudo abrir el PDF: ${err.message}`
    }
  }
})()
