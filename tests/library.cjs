#!/usr/bin/env node
'use strict'

/*
 * QA funcional de la biblioteca de OpenBook en Chrome real y aislado.
 *
 * Uso:
 *   node tests/library.cjs [--headed]
 *   cd tests && npm install && npm test
 *
 * Dependencias:
 *   - Node 18 o superior.
 *   - playwright-core (tests/package.json). Usa el Chrome o Edge instalado en el
 *     sistema mediante channel; no descarga navegadores.
 *   - PDFs sintéticos en tests/fixtures, generados por tests/make-fixtures.cjs.
 *     Si faltan, esta suite los genera automáticamente.
 *
 * Variables opcionales:
 *   OPENBOOK_TEST_DIR        carpeta alternativa para los PDFs sintéticos
 *   OPENBOOK_PLAYWRIGHT      ruta opcional a playwright-core
 *   OPENBOOK_CHANNEL         canal del navegador (chrome por defecto; p. ej. msedge)
 *   OPENBOOK_QA_EVIDENCE     carpeta para capturas y last-report.json
 *
 * Cada escenario usa un perfil temporal nuevo. No se leen PDFs personales ni se
 * escribe dentro del repositorio: solo se generan fixtures si faltan en la
 * carpeta de fixtures y las capturas/informe van a una carpeta temporal.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const crypto = require('node:crypto')
const { pathToFileURL } = require('node:url')

const ROOT = path.resolve(__dirname, '..')
const APP_FILE_URL = pathToFileURL(path.join(ROOT, 'index.html')).href
const FIXTURE_DIR = process.env.OPENBOOK_TEST_DIR ? path.resolve(process.env.OPENBOOK_TEST_DIR) : path.join(__dirname, 'fixtures')
const FIXTURES = {
  cities: path.join(FIXTURE_DIR, 'Cities.pdf'),
  scan: path.join(FIXTURE_DIR, 'Lectura escaneada.pdf')
}
const HEADED = process.argv.includes('--headed')
const CHANNEL = process.env.OPENBOOK_CHANNEL || 'chrome'
const RUN_ID = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '')
const EVIDENCE_DIR = process.env.OPENBOOK_QA_EVIDENCE ? path.resolve(process.env.OPENBOOK_QA_EVIDENCE) : path.join(os.tmpdir(), 'openbook-library-evidence')
const THEME_NAMES = ['Oxford', 'Art déco', 'Editorial', 'Invernadero', 'Pixel Art', 'Industrial', 'Pastel', 'Tinta', 'Japandi', 'Observatorio']

function loadPlaywright() {
  const candidates = [
    process.env.OPENBOOK_PLAYWRIGHT ? path.resolve(process.env.OPENBOOK_PLAYWRIGHT) : null,
    'playwright-core'
  ].filter(Boolean)
  for (const candidate of candidates) {
    try { return require(candidate) } catch {}
  }
  throw new Error('No se encontró playwright-core. Ejecuta «npm install» dentro de tests/ o define OPENBOOK_PLAYWRIGHT.')
}

function ensureFixtures() {
  const missing = Object.entries(FIXTURES).filter(([, file]) => !fs.existsSync(file))
  if (!missing.length) return []
  const { writeFixtures } = require('./make-fixtures.cjs')
  return writeFixtures(FIXTURE_DIR, { overwrite: false }).written.map(item => item.name)
}

let chromium
try { chromium = loadPlaywright().chromium } catch (error) { console.error(error.message); process.exit(2) }
let generatedFixtures = []
try { generatedFixtures = ensureFixtures() } catch (error) { console.error(`No se pudieron generar los PDFs sintéticos en ${FIXTURE_DIR}: ${error.message}`); process.exit(2) }

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex')
const FIXTURE_HASH = {
  cities: sha256(fs.readFileSync(FIXTURES.cities)),
  scan: sha256(fs.readFileSync(FIXTURES.scan))
}
const FIXTURE_SIZE = {
  cities: fs.statSync(FIXTURES.cities).size,
  scan: fs.statSync(FIXTURES.scan).size
}
const CITIES_B64 = fs.readFileSync(FIXTURES.cities).toString('base64')
const SCAN_B64 = fs.readFileSync(FIXTURES.scan).toString('base64')
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const watchedFiles = ['index.html', 'app.js', 'project-db.js', 'style.css', 'themes.css']
const sourceHashes = () => Object.fromEntries(watchedFiles.map(file => [file, sha256(fs.readFileSync(path.join(ROOT, file))).slice(0, 12)]))

const report = { startedAt: new Date().toISOString(), runId: RUN_ID, sourceAtStart: sourceHashes(), fixtures: { dir: FIXTURE_DIR, synthetic: true, generatedThisRun: generatedFixtures }, groups: [], checks: 0, failures: [], observations: [], evidenceDir: EVIDENCE_DIR }
let currentGroup = null

function check(name, condition, detail = '') {
  report.checks++
  if (currentGroup) currentGroup.checks++
  if (condition) return true
  if (currentGroup) currentGroup.failures++
  const failure = { group: currentGroup?.name || 'general', name, detail: String(detail ?? '') }
  report.failures.push(failure)
  console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`)
  return false
}

function equal(name, actual, expected) {
  return check(name, JSON.stringify(actual) === JSON.stringify(expected), `esperado ${JSON.stringify(expected)}, obtenido ${JSON.stringify(actual)}`)
}

function observation(text) {
  report.observations.push(text)
  console.log(`  · observación: ${text}`)
}

async function group(name, fn) {
  currentGroup = { name, checks: 0, failures: 0, ms: 0 }
  const started = Date.now()
  console.log(`\n▶ ${name}`)
  try {
    await fn()
  } catch (error) {
    check('ejecución completa del grupo', false, `${error.name}: ${error.message}`)
  }
  currentGroup.ms = Date.now() - started
  const ok = currentGroup.failures === 0
  console.log(`${ok ? '✓' : '✗'} ${name} — ${currentGroup.checks} comprobaciones${ok ? '' : `, ${currentGroup.failures} fallos`} (${(currentGroup.ms / 1000).toFixed(1)} s)`)
  report.groups.push(currentGroup)
  currentGroup = null
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'openbook-library-qa-'))
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function poll(fn, { timeout = 10000, interval = 100 } = {}) {
  const started = Date.now()
  let lastError = null
  while (Date.now() - started < timeout) {
    try {
      const result = await fn()
      if (result) return result
    } catch (error) { lastError = error }
    await sleep(interval)
  }
  throw new Error(`Tiempo de espera agotado${lastError ? `: ${lastError.message}` : ''}`)
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function cssString(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\a ')}"`
}

function profileDir(name) {
  const dir = path.join(tmpRoot, name)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

async function launch(profileName, options = {}) {
  const context = await chromium.launchPersistentContext(profileDir(profileName), {
    channel: CHANNEL,
    headless: !HEADED,
    viewport: options.viewport || { width: 1440, height: 900 },
    locale: 'es-ES',
    acceptDownloads: true,
    ...(options.contextOptions || {})
  })
  if (options.init) await context.addInitScript(options.init)
  return context
}

async function attachRuntime(context) {
  const page = context.pages()[0] || await context.newPage()
  page.setDefaultTimeout(12000)
  const runtime = {
    page, context, errors: [], consoleErrors: [], failedRequests: [], requests: [], dialogs: [], confirm: 'accept',
    clearDialogs() { runtime.dialogs.length = 0 },
    clearNotice: () => clearNotice(page),
    notice: () => waitNotice(page),
    waitBooks: count => waitBooks(page, count)
  }
  page.on('pageerror', error => runtime.errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') runtime.consoleErrors.push(message.text()) })
  page.on('requestfailed', request => runtime.failedRequests.push(`${request.url()} (${request.failure()?.errorText || 'error'})`))
  page.on('request', request => runtime.requests.push(request.url()))
  page.on('dialog', async dialog => {
    runtime.dialogs.push({ type: dialog.type(), message: dialog.message() })
    try {
      if (dialog.type() === 'confirm' && runtime.confirm === 'dismiss') await dialog.dismiss()
      else await dialog.accept()
    } catch {}
  })
  return runtime
}

async function waitReady(page) {
  await page.waitForFunction(() => typeof db !== 'undefined' && !!db && !!document.querySelector('#connectFolder').onclick)
}

async function openApp(runtime, url = APP_FILE_URL) {
  await runtime.page.goto(url, { waitUntil: 'load' })
  await waitReady(runtime.page)
}

async function reloadApp(runtime) {
  await runtime.page.reload({ waitUntil: 'load' })
  await waitReady(runtime.page)
}

async function waitBooks(page, count) {
  await page.waitForFunction(n => document.querySelectorAll('#library .volume').length === n && !document.querySelector('#editor').open, count)
}

async function clearNotice(page) {
  await page.evaluate(() => {
    const notice = document.getElementById('notice')
    notice.hidden = true
    notice.textContent = ''
  })
}

async function waitNotice(page, timeout = 10000) {
  await page.waitForFunction(() => {
    const notice = document.getElementById('notice')
    return !notice.hidden && notice.textContent.trim().length > 0
  }, null, { timeout })
  return (await page.locator('#notice').innerText()).trim()
}

async function noticeIsHidden(page) {
  return page.evaluate(() => document.getElementById('notice').hidden)
}

async function getState(page) {
  return page.evaluate(async () => {
    const data = await dbGet('library', 'data')
    const keys = await new Promise((resolve, reject) => {
      const request = db.transaction('library').objectStore('library').getAllKeys()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const hex = buffer => [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, '0')).join('')
    const state = { shelves: Array.isArray(data?.shelves) ? data.shelves : [], keys, books: [], files: {}, notes: {} }
    for (const book of data?.books || []) {
      const file = await dbGet('files', book.id)
      const note = await dbGet('notes', book.id)
      const cover = typeof book.cover === 'string' ? book.cover : ''
      const match = cover.match(/^data:image\/(jpeg|png|webp);base64,/)
      let stored = null
      if (file) {
        stored = {
          size: file.size,
          type: file.type,
          digest: hex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))
        }
      }
      state.books.push({
        id: book.id, title: book.title, author: book.author, shelf: book.shelf, category: book.category,
        pose: book.pose, height: book.height, pageCount: book.pageCount, ratio: book.ratio, progress: book.progress,
        hasPdf: book.hasPdf, hasFileRef: !!book.file, custom: !!book.custom,
        coverFull: cover, coverKind: match ? match[1] : null, coverPrefix: cover.slice(0, 40)
      })
      state.files[book.id] = stored
      state.notes[book.id] = note || null
    }
    return state
  })
}

function findBook(state, predicate, label = 'libro') {
  const book = state.books.find(predicate)
  if (!book) throw new Error(`No se encontró ${label}`)
  return book
}

function checkBook(label, book, expected) {
  for (const [key, value] of Object.entries(expected)) {
    if (value === undefined) continue
    check(`${label}: ${key}`, JSON.stringify(book[key]) === JSON.stringify(value), `esperado ${JSON.stringify(value)}, obtenido ${JSON.stringify(book[key])}`)
  }
}

async function navInfo(page) {
  return page.evaluate(() => [...document.querySelectorAll('#filters button')].map(button => ({
    label: button.querySelector('span')?.textContent || '',
    count: Number(button.querySelector('small')?.textContent || 0),
    active: button.classList.contains('active'),
    kind: button.querySelector('svg') ? 'icon' : 'dot'
  })))
}

function navButton(page, label) {
  return page.locator('#filters button').filter({ has: page.locator('span', { hasText: new RegExp(`^${escapeRegExp(label)}$`) }) })
}

async function clickNav(page, label) {
  await navButton(page, label).click()
  const heading = label === 'Todos los libros' ? 'Mi biblioteca' : label
  await page.waitForFunction(expected => document.querySelector('h1').textContent === expected, heading)
}

async function navLabels(page) {
  return (await navInfo(page)).map(item => `${item.label}:${item.count}${item.active ? '*' : ''}`)
}

async function sectionInfo(page) {
  return page.evaluate(() => [...document.querySelectorAll('#library section')].map(section => {
    const heading = section.querySelector(':scope > h2')
    const name = [...heading.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent).join('')
    return {
      name,
      count: Number(heading.querySelector('small')?.textContent || 0),
      books: [...section.querySelectorAll('.volume')].map(button => ({ title: button.title, className: button.className })),
      rows: section.querySelectorAll(':scope > .row').length,
      stacks: section.querySelectorAll('.stack').length,
      emptyButton: !!section.querySelector(':scope > .row > .empty')
    }
  }))
}

async function sectionLocator(page, name) {
  const index = await page.evaluate(target => [...document.querySelectorAll('#library section')].findIndex(section => {
    const heading = section.querySelector(':scope > h2')
    const text = [...heading.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent).join('')
    return text === target
  }), name)
  if (index < 0) throw new Error(`No se encontró la sección «${name}»`)
  return page.locator('#library section').nth(index)
}

function volumeLocator(page, title, author = '', sectionName = null) {
  const selector = `.volume[title=${cssString(`${title} · ${author || 'Sin autor'}`)}]`
  return sectionName ? sectionLocator(page, sectionName).then(section => section.locator(selector).first()) : page.locator(`#library ${selector}`).first()
}

async function makeCover(page, { label = 'Portada QA', background = '#b44b29', mime = 'image/png' } = {}) {
  const dataUrl = await page.evaluate(({ label, background, mime }) => {
    const canvas = document.createElement('canvas')
    canvas.width = 240
    canvas.height = 320
    const context = canvas.getContext('2d')
    context.fillStyle = background
    context.fillRect(0, 0, 240, 320)
    context.strokeStyle = '#fff7e6'
    context.lineWidth = 6
    context.strokeRect(14, 14, 212, 292)
    context.fillStyle = '#fff7e6'
    context.font = 'bold 26px Georgia'
    context.fillText(label, 24, 80)
    context.font = '15px Georgia'
    context.fillText('Imagen de prueba', 24, 112)
    return canvas.toDataURL(mime)
  }, { label, background, mime })
  return { buffer: Buffer.from(dataUrl.split(',')[1], 'base64'), dataUrl }
}

async function importBook(runtime, options) {
  const { page } = runtime
  await page.click('#add')
  await page.waitForSelector('#editor[open]')
  if (options.fixture) {
    await page.setInputFiles('#pdf', options.fixture)
    await page.waitForFunction(() => document.querySelector('#coverStatus').textContent.startsWith('Primera página'))
  }
  if (options.title !== undefined) await page.fill('#title', options.title)
  if (options.author !== undefined) await page.fill('#author', options.author)
  if (options.shelf !== undefined) await page.selectOption('#shelf', { label: options.shelf })
  if (options.category !== undefined) await page.fill('#category', options.category)
  if (options.pose !== undefined) await page.selectOption('#pose', options.pose)
  if (options.height !== undefined) await page.locator('#height').fill(String(options.height))
  if (options.cover) {
    await page.setInputFiles('#image', { name: options.coverName || 'portada-qa.png', mimeType: options.coverMime || 'image/png', buffer: options.cover })
    await page.waitForFunction(() => document.querySelector('#coverStatus').textContent === 'Portada personalizada')
  }
  await page.click('#save')
  await page.waitForFunction(() => !document.querySelector('#editor').open)
  if (options.expectedCount !== undefined) await waitBooks(page, options.expectedCount)
}

async function openEditorForVolume(page, volume) {
  const slot = volume.locator('..')
  await slot.scrollIntoViewIfNeeded()
  await slot.hover()
  await slot.locator('.book-edit').click()
  await page.waitForSelector('#editor[open]')
}

const encodeFiles = files => files.map(file => ({ name: file.name, type: file.type || '', b64: Buffer.from(file.buffer).toString('base64') }))

async function dragEnter(page, files) {
  await page.evaluate(payload => {
    const transfer = new DataTransfer()
    for (const file of payload) {
      const binary = atob(file.b64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
      transfer.items.add(new File([bytes], file.name, { type: file.type }))
    }
    window.__qaDragTransfer = transfer
    window.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  }, encodeFiles(files))
}

async function dragLeave(page) {
  await page.evaluate(() => window.dispatchEvent(new DragEvent('dragleave', { bubbles: true, cancelable: true, dataTransfer: window.__qaDragTransfer })))
}

async function dropFiles(page, files, { enter = true } = {}) {
  if (enter) await dragEnter(page, files)
  await page.evaluate(() => {
    const transfer = window.__qaDragTransfer
    window.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }))
    window.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  })
}

const scanFile = name => ({ name: name || 'Lectura escaneada.pdf', type: 'application/pdf', buffer: fs.readFileSync(FIXTURES.scan) })
const brokenFile = (name = 'roto.pdf') => ({ name, type: 'application/pdf', buffer: Buffer.from('esto no es un PDF') })

async function openThemes(page) {
  await page.click('#themes')
  await page.waitForSelector('#chooser[open]')
  await page.waitForFunction(() => [...document.querySelectorAll('#gallery img')].every(image => image.complete && image.naturalWidth > 0))
  return page.evaluate(() => [...document.querySelectorAll('#gallery button')].map(button => {
    const image = button.querySelector('img')
    return {
      text: button.querySelector('span')?.textContent || '',
      src: image?.getAttribute('src') || '',
      loaded: !!image && image.naturalWidth > 0,
      pressed: button.getAttribute('aria-pressed'),
      selected: button.classList.contains('selected')
    }
  }))
}

async function pickTheme(page, number) {
  await page.click('#themes')
  await page.waitForSelector('#chooser[open]')
  const button = page.locator('#gallery button').nth(number - 1)
  await button.scrollIntoViewIfNeeded()
  await button.click()
  await page.waitForFunction(n => document.body.dataset.theme === String(n) && !document.querySelector('#chooser').open, number)
}

async function listRowMetrics(page) {
  return page.evaluate(() => [...document.querySelectorAll('#library .row')].map(row => {
    const style = getComputedStyle(row)
    const before = getComputedStyle(row, '::before')
    const after = getComputedStyle(row, '::after')
    return {
      paddingTop: parseFloat(style.paddingTop), paddingBottom: parseFloat(style.paddingBottom),
      borderTop: parseFloat(style.borderTopWidth), borderRight: parseFloat(style.borderRightWidth),
      borderBottom: parseFloat(style.borderBottomWidth), borderLeft: parseFloat(style.borderLeftWidth),
      marginTop: parseFloat(style.marginTop), marginBottom: parseFloat(style.marginBottom),
      radius: parseFloat(style.borderTopLeftRadius), backgroundColor: style.backgroundColor,
      backgroundImage: style.backgroundImage, boxShadow: style.boxShadow,
      before: before.display, after: after.display
    }
  }))
}

function compactListIssues(rows) {
  const issues = []
  rows.forEach((row, index) => {
    if (Math.abs(row.paddingTop - 15) > 0.6 || Math.abs(row.paddingBottom - 15) > 0.6) issues.push(`fila ${index}: padding ${row.paddingTop}/${row.paddingBottom}`)
    if (row.borderTop || row.borderRight || row.borderBottom || row.borderLeft) issues.push(`fila ${index}: borde ${row.borderTop}/${row.borderRight}/${row.borderBottom}/${row.borderLeft}`)
    if (row.marginTop || row.marginBottom) issues.push(`fila ${index}: margen ${row.marginTop}/${row.marginBottom}`)
    if (row.radius) issues.push(`fila ${index}: radio ${row.radius}`)
    if (row.backgroundColor !== 'rgba(0, 0, 0, 0)' || row.backgroundImage !== 'none') issues.push(`fila ${index}: fondo ${row.backgroundColor} / ${row.backgroundImage}`)
    if (row.boxShadow !== 'none') issues.push(`fila ${index}: sombra ${row.boxShadow}`)
    if (row.before !== 'none' || row.after !== 'none') issues.push(`fila ${index}: pseudoelementos ${row.before}/${row.after}`)
  })
  return issues
}

async function layoutMetrics(page) {
  return page.evaluate(() => {
    const rowOverflow = [...document.querySelectorAll('#library .row')].flatMap((row, index) => {
      const rowBox = row.getBoundingClientRect()
      return [...row.children].filter(element => !element.classList.contains('prop')).map(element => {
        const box = element.getBoundingClientRect()
        return { row: index, className: element.className, left: box.left - rowBox.left, right: rowBox.right - box.right, bottom: rowBox.bottom - box.bottom }
      }).filter(item => item.left < -2 || item.right < -2 || item.bottom < -2)
    })
    const headerOverflow = [...document.querySelectorAll('header > *')].map(element => {
      const box = element.getBoundingClientRect()
      return { name: element.id || element.className || element.tagName, left: box.left, right: box.right, width: box.width }
    }).filter(item => item.width > 0 && (item.left < -1 || item.right > innerWidth + 1))
    return { innerWidth, scrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth, rowOverflow, headerOverflow }
  })
}

async function clearLocalData(page) {
  await page.evaluate(async () => {
    localStorage.clear()
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(['library', 'files', 'notes'], 'readwrite')
      for (const name of transaction.objectStoreNames) transaction.objectStore(name).clear()
      transaction.oncomplete = resolve
      transaction.onerror = () => reject(transaction.error)
    })
  })
}

async function addBookmarkAndMemo(runtime, volume, memo) {
  const { page } = runtime
  await volume.click()
  await page.waitForFunction(() => !document.querySelector('#studio').hidden)
  await page.waitForSelector('.sn-page[data-page="1"] canvas', { state: 'attached', timeout: 20000 })
  await page.waitForSelector('#snBookmark', { state: 'visible' })
  await page.click('#snBookmark')
  await page.click('[data-sntab="notes"]')
  await page.waitForSelector('.sn-memo', { state: 'visible' })
  await page.fill('.sn-memo', memo)
  await page.click('#snBack')
  await page.waitForFunction(() => document.querySelector('#studio').hidden)
}

async function openStudioAndWait(runtime, volume) {
  const { page } = runtime
  await volume.click()
  await page.waitForFunction(() => !document.querySelector('#studio').hidden)
  await page.waitForSelector('.sn-page[data-page="1"] canvas', { state: 'attached', timeout: 20000 })
  await page.waitForSelector('#snBookmark', { state: 'visible' })
}

// ---------- Utilidades de carpeta simulada (OPFS) para el origen HTTP local ----------

const pickerStub = () => {
  window.__qaPickerMode = 'opfs'
  Object.defineProperty(window, 'showDirectoryPicker', {
    configurable: true,
    value: async () => {
      if (window.__qaPickerMode === 'abort') throw new DOMException('Selección cancelada', 'AbortError')
      return navigator.storage.getDirectory()
    }
  })
}

async function prepareOpfs(page, files) {
  await page.evaluate(async files => {
    const root = await navigator.storage.getDirectory()
    try { await root.removeEntry('datos-openbook', { recursive: true }) }
    catch (error) { if (error.name !== 'NotFoundError') throw error }
    const directory = await root.getDirectoryHandle('datos-openbook', { create: true })
    for (const [name, value] of Object.entries(files)) {
      const handle = await directory.getFileHandle(name, { create: true })
      const writable = await handle.createWritable()
      if (value.b64 !== undefined) {
        const binary = atob(value.b64)
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
        await writable.write(bytes)
      } else {
        await writable.write(value.text ?? '')
      }
      await writable.close()
    }
  }, files)
}

async function opfsSnapshot(page) {
  return page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    let directory
    try { directory = await root.getDirectoryHandle('datos-openbook') }
    catch (error) { if (error.name === 'NotFoundError') return null; throw error }
    const entries = {}
    const keys = []
    for await (const [name, handle] of directory.entries()) {
      keys.push(name)
      if (handle.kind !== 'file') continue
      const file = await handle.getFile()
      const buffer = await file.arrayBuffer()
      const digest = await crypto.subtle.digest('SHA-256', buffer)
      entries[name] = {
        size: file.size,
        digest: [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join(''),
        text: name.endsWith('.json') ? new TextDecoder().decode(buffer) : undefined
      }
    }
    return { keys: keys.sort(), entries }
  })
}

async function waitForBackup(page, predicate, label, timeout = 12000) {
  return poll(async () => {
    const snapshot = await opfsSnapshot(page)
    if (!snapshot || !snapshot.entries['biblioteca.json']) return null
    let catalog
    try { catalog = JSON.parse(snapshot.entries['biblioteca.json'].text) } catch { return null }
    return predicate(snapshot, catalog) ? snapshot : null
  }, { timeout, interval: 120 }).catch(() => { throw new Error(`La copia en carpeta no se actualizó: ${label}`) })
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8'
}

function startStaticServer() {
  const server = http.createServer((request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname)
      const relative = pathname.replace(/^\/+/, '') || 'index.html'
      const file = path.resolve(ROOT, relative)
      if (file !== ROOT && !file.startsWith(ROOT + path.sep)) { response.writeHead(403); response.end(); return }
      fs.readFile(file, (error, data) => {
        if (error) { response.writeHead(404); response.end('No encontrado'); return }
        response.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' })
        response.end(data)
      })
    } catch {
      response.writeHead(400); response.end()
    }
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/index.html` }))
  })
}

function checkRuntimeHealthy(runtime, label, expectedOriginPart) {
  check(`${label}: sin errores de página`, runtime.errors.length === 0, runtime.errors.join(' | '))
  check(`${label}: sin errores de consola`, runtime.consoleErrors.length === 0, runtime.consoleErrors.join(' | '))
  check(`${label}: sin peticiones fallidas`, runtime.failedRequests.length === 0, runtime.failedRequests.join(' | '))
  const external = runtime.requests.filter(url => !/^(data:|blob:|about:)/.test(url) && !url.startsWith(expectedOriginPart))
  check(`${label}: sin peticiones externas`, external.length === 0, external.slice(0, 5).join(' | '))
}

function logSourceInfo() {
  console.log('OpenBook QA funcional de biblioteca')
  console.log(`Chrome: ${CHANNEL} · ${HEADED ? 'con ventana' : 'headless'} · perfiles temporales en ${tmpRoot}`)
  console.log(`Fixtures sintéticos: ${FIXTURE_DIR}${generatedFixtures.length ? ` (generados ahora: ${generatedFixtures.join(', ')})` : ''}`)
  console.log(`Evidencias: ${EVIDENCE_DIR}`)
  console.log(`Huellas de código: ${Object.entries(report.sourceAtStart).map(([file, hash]) => `${file}=${hash}`).join(' ')}`)
}

// =====================================================================================
// Suite principal sobre file://
// =====================================================================================

async function suitePrincipal() {
  const main = { ctx: null, rt: null }
  try {
    await group('Biblioteca vacía y alta desde una estantería', async () => {
      main.ctx = await launch('principal', { viewport: { width: 1440, height: 900 } })
      main.rt = await attachRuntime(main.ctx)
      const { page } = main.rt
      await openApp(main.rt)
      equal('total inicial', (await page.locator('#total').innerText()).trim(), '0 libros')
      equal('título inicial', await page.locator('h1').innerText(), 'Mi biblioteca')
      equal('estantes por defecto', await navLabels(page), ['Todos los libros:0*', 'Leyendo:0', 'Por leer:0', 'Leídos:0'])
      equal('sin categorías al inicio', (await navInfo(page)).filter(item => item.kind === 'dot').length, 0)
      equal('sin libros', await page.locator('#library .volume').count(), 0)
      let sections = await sectionInfo(page)
      equal('tres estantes visibles', sections.map(section => `${section.name}:${section.count}:${section.emptyButton}`), ['Leyendo:0:true', 'Por leer:0:true', 'Leídos:0:true'])
      equal('tema inicial', await page.getAttribute('body', 'data-theme'), '4')
      equal('botón de temas', await page.getAttribute('#themes', 'title'), 'Tema: Invernadero')
      equal('botón de vista inicial', (await page.locator('#view').innerText()).trim(), 'Lista')
      check('vista inicial en estantes', !(await page.locator('#library').getAttribute('class')))
      const layout = await layoutMetrics(page)
      check('escritorio vacío sin desbordamiento horizontal', layout.scrollWidth === layout.innerWidth && layout.headerOverflow.length === 0, JSON.stringify(layout))

      // Alta desde una estantería vacía: respeta estante y categoría por defecto.
      await sectionLocator(page, 'Por leer').then(section => section.locator('.empty').click())
      await page.waitForSelector('#editor[open]')
      equal('estante precargado desde vacío', await page.inputValue('#shelf'), 'Por leer')
      equal('categoría precargada', await page.inputValue('#category'), 'General')
      equal('título vacío al añadir', await page.inputValue('#title'), '')
      equal('altura inicial', await page.inputValue('#height'), '95')
      equal('posición inicial', await page.inputValue('#pose'), 'face')
      check('sin botón de quitar al crear', await page.locator('#remove').isHidden())
      await page.click('#editor .close')
      await page.waitForFunction(() => !document.querySelector('#editor').open)
    })

    await group('Importación, duplicados y arrastre de PDF', async () => {
      const runtime = main.rt
      const { page } = runtime
      await page.click('#add')
      await page.waitForSelector('#editor[open]')
      await page.setInputFiles('#pdf', FIXTURES.cities)
      await page.waitForFunction(() => document.querySelector('#coverStatus').textContent.startsWith('Primera página'))
      equal('estado de portada del PDF', (await page.locator('#coverStatus').innerText()).trim(), 'Primera página · 4 pág.')
      equal('título detectado desde el nombre', await page.inputValue('#title'), 'Cities')
      equal('autor vacío sin metadatos', await page.inputValue('#author'), '')
      check('vista previa de portada JPEG', ((await page.getAttribute('#cover', 'src')) || '').startsWith('data:image/jpeg;base64,'))
      check('portada visible', await page.locator('#cover').isVisible())
      await page.fill('#title', 'Ciudades de prueba')
      await page.fill('#author', 'Autora QA')
      await page.fill('#category', 'Ensayos')
      await page.selectOption('#pose', 'spine')
      await page.locator('#height').fill('80')
      await page.click('#save')
      await page.waitForFunction(() => !document.querySelector('#editor').open)
      await waitBooks(page, 1)

      let state = await getState(page)
      let b1 = state.books[0]
      check('id de libro es UUID', UUID_RE.test(b1.id), b1.id)
      checkBook('Libro 1', b1, { title: 'Ciudades de prueba', author: 'Autora QA', shelf: 'Leyendo', category: 'Ensayos', pose: 'spine', height: 80, pageCount: 4, ratio: 0.773, coverKind: 'jpeg', hasPdf: true, hasFileRef: false, custom: false })
      check('PDF guardado íntegro (libro 1)', state.files[b1.id]?.digest === FIXTURE_HASH.cities && state.files[b1.id]?.size === FIXTURE_SIZE.cities && state.files[b1.id]?.type === 'application/pdf', JSON.stringify(state.files[b1.id]))
      equal('contadores tras primer alta', await navLabels(page), ['Todos los libros:1*', 'Leyendo:1', 'Por leer:0', 'Leídos:0', 'Ensayos:1'])
      equal('total tras primer alta', (await page.locator('#total').innerText()).trim(), '1 libro')
      const firstVolume = await volumeLocator(page, 'Ciudades de prueba', 'Autora QA')
      check('volumen en lomo', /(^|\s)spine(\s|$)/.test(await firstVolume.getAttribute('class')), await firstVolume.getAttribute('class'))
      equal('tamaño aplicado al lomo', await firstVolume.evaluate(element => element.style.getPropertyValue('--size')), '0.8')
      check('etiqueta PDF visible', await firstVolume.locator('.pdf-tag').count() === 1)
      check('aria-label del volumen', (await firstVolume.getAttribute('aria-label')) === 'Ciudades de prueba · Autora QA')
      check('portada del volumen cargada', await firstVolume.locator('img').evaluate(image => image.complete && image.naturalWidth > 0))
      const firstId = b1.id

      // Duplicado exacto del mismo PDF: debe permitirse como copia independiente.
      await page.click('#add')
      await page.waitForSelector('#editor[open]')
      await page.setInputFiles('#pdf', FIXTURES.cities)
      await page.waitForFunction(() => document.querySelector('#coverStatus').textContent.startsWith('Primera página'))
      await page.click('#save')
      await page.waitForFunction(() => !document.querySelector('#editor').open)
      await waitBooks(page, 2)
      state = await getState(page)
      const duplicated = state.books.filter(book => book.title === 'Cities')
      check('el duplicado crea un libro nuevo', state.books.length === 2 && duplicated.length === 1)
      check('ids distintos para el duplicado', state.books[0].id === firstId && state.books[1].id !== firstId && UUID_RE.test(state.books[1].id))
      const b2 = state.books[1]
      checkBook('Libro 2 (duplicado)', b2, { title: 'Cities', author: '', shelf: 'Leyendo', category: 'General', pose: 'face', height: 95, pageCount: 4, ratio: 0.773, coverKind: 'jpeg', hasPdf: true, custom: false })
      check('cada duplicado conserva su PDF', state.files[firstId]?.digest === FIXTURE_HASH.cities && state.files[b2.id]?.digest === FIXTURE_HASH.cities)
      equal('contadores con duplicado', await navLabels(page), ['Todos los libros:2*', 'Leyendo:2', 'Por leer:0', 'Leídos:0', 'Ensayos:1', 'General:1'])

      // Arrastre: entrada, salida y soltado real de un PDF escaneado.
      const scan = scanFile()
      await dragEnter(page, [scan])
      check('zona de soltar visible al arrastrar', await page.locator('#dropzone').isVisible())
      check('texto de zona de soltar', (await page.locator('#dropzone').innerText()).includes('Suelta tu PDF aquí'))
      await dragLeave(page)
      check('zona de soltar se oculta al salir', await page.locator('#dropzone').isHidden())
      await clearNotice(page)
      await dropFiles(page, [scan])
      await waitBooks(page, 3)
      check('zona de soltar oculta tras soltar', await page.locator('#dropzone').isHidden())
      const notice = await runtime.notice()
      equal('aviso de arrastre', notice, '1 de 1 PDF guardados. Pulsa una portada para abrir el editor de notas.')
      state = await getState(page)
      const b3 = findBook(state, book => book.title === 'Lectura escaneada', 'libro arrastrado')
      checkBook('Libro 3 (arrastrado)', b3, { title: 'Lectura escaneada', author: '', shelf: 'Leyendo', category: 'General', pose: 'face', height: 95, pageCount: 2, ratio: 0.844, coverKind: 'jpeg', hasPdf: true, custom: false })
      check('PDF escaneado guardado íntegro', state.files[b3.id]?.digest === FIXTURE_HASH.scan && state.files[b3.id]?.size === FIXTURE_SIZE.scan)
      equal('contadores tras arrastre', await navLabels(page), ['Todos los libros:3*', 'Leyendo:3', 'Por leer:0', 'Leídos:0', 'Ensayos:1', 'General:2'])

      // Soltar con un diálogo abierto no debe importar nada.
      await page.click('#add')
      await page.waitForSelector('#editor[open]')
      await clearNotice(page)
      await dropFiles(page, [scanFile('Ignorado con diálogo.pdf')])
      await sleep(450)
      equal('arrastre ignorado con diálogo abierto', await page.locator('#library .volume').count(), 3)
      check('zona de soltar oculta con diálogo', await page.locator('#dropzone').isHidden())
      await page.click('#editor .close')
      await page.waitForFunction(() => !document.querySelector('#editor').open)

      // Entradas no válidas por arrastre.
      await clearNotice(page)
      await dropFiles(page, [{ name: 'notas.txt', type: 'text/plain', buffer: Buffer.from('hola') }])
      await sleep(350)
      equal('soltar un TXT no añade libros', await page.locator('#library .volume').count(), 3)
      check('zona de soltar oculta tras TXT', await page.locator('#dropzone').isHidden())
      if (await noticeIsHidden(page)) observation('Soltar un archivo que no es PDF se ignora en silencio: no se muestra ningún aviso.')

      await clearNotice(page)
      await dropFiles(page, [brokenFile()])
      await page.waitForFunction(() => !document.getElementById('notice').hidden)
      equal('aviso con PDF corrupto', (await runtime.notice()), 'No se pudo importar el PDF.')
      equal('PDF corrupto no añade libros', await page.locator('#library .volume').count(), 3)

      // El estado de la base coincide con lo mostrado.
      state = await getState(page)
      check('tres libros persistidos y sin claves ajenas', state.books.length === 3 && state.keys.filter(key => !['data', 'directory'].includes(key)).length === 0, JSON.stringify(state.keys))
    })

    await group('Validación de entradas y creación de estantes', async () => {
      const runtime = main.rt
      const { page } = runtime
      await runtime.clearDialogs()
      await page.click('#add')
      await page.waitForSelector('#editor[open]')

      // Formulario vacío: la validación nativa impide enviar.
      await page.click('#save')
      await sleep(180)
      check('formulario vacío no se envía', await page.locator('#editor').evaluate(dialog => dialog.open))
      equal('formulario vacío no añade libros', await page.locator('#library .volume').count(), 3)

      // PDF falso sin cabecera.
      await page.setInputFiles('#pdf', { name: 'falso.pdf', mimeType: 'application/pdf', buffer: Buffer.from('esto no es un PDF') })
      await page.waitForFunction(() => document.querySelector('#coverStatus').textContent === 'El archivo elegido no es un PDF válido.')
      equal('entrada de PDF limpiada tras error', await page.inputValue('#pdf'), '')
      check('vista previa oculta sin PDF válido', await page.locator('#cover').isHidden())
      check('botón de abrir notas oculto sin PDF', await page.locator('#openPdf').isHidden())
      check('guardar habilitado tras error de PDF', !(await page.locator('#save').isDisabled()))
      await page.click('#save')
      await sleep(150)
      check('PDF inválido no se envía', await page.locator('#editor').evaluate(dialog => dialog.open))
      equal('PDF inválido no añade libros', await page.locator('#library .volume').count(), 3)

      // PDF con cabecera %PDF- pero corrupto.
      await page.setInputFiles('#pdf', { name: 'cabecera-rota.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\narchivo roto sin estructura') })
      await page.waitForFunction(() => document.querySelector('#coverStatus').textContent === 'No se pudo abrir el PDF. Elige otro archivo sin contraseña.')
      equal('entrada limpiada tras PDF corrupto', await page.inputValue('#pdf'), '')
      check('sin portada tras PDF corrupto', await page.locator('#cover').isHidden())

      // PDF válido para seguir con las validaciones de texto y portada.
      await page.setInputFiles('#pdf', FIXTURES.cities)
      await page.waitForFunction(() => document.querySelector('#coverStatus').textContent.startsWith('Primera página'))
      await page.fill('#title', '   ')
      await page.fill('#category', '   ')
      runtime.clearDialogs()
      await page.click('#save')
      await poll(() => runtime.dialogs.length > 0, { timeout: 3000 })
      equal('alerta por título y categoría vacíos', runtime.dialogs.at(-1), { type: 'alert', message: 'Completa el título, el estante y la categoría.' })
      check('diálogo sigue abierto tras texto vacío', await page.locator('#editor').evaluate(dialog => dialog.open))
      equal('texto vacío no añade libros', await page.locator('#library .volume').count(), 3)

      await page.fill('#title', 'Temporal')
      await page.fill('#category', 'General')
      const previewBefore = await page.getAttribute('#cover', 'src')
      await page.setInputFiles('#image', { name: 'nota.txt', mimeType: 'text/plain', buffer: Buffer.from('no es imagen') })
      await page.waitForFunction(() => document.querySelector('#coverStatus').textContent === 'La portada debe ser una imagen JPEG, PNG o WebP.')
      equal('entrada de portada limpiada tras TXT', await page.inputValue('#image'), '')
      equal('portada válida anterior se conserva', await page.getAttribute('#cover', 'src'), previewBefore)
      await page.setInputFiles('#image', { name: 'rota.png', mimeType: 'image/png', buffer: Buffer.from('bytes falsos') })
      await page.waitForFunction(() => document.querySelector('#coverStatus').textContent === 'La portada debe ser una imagen JPEG, PNG o WebP.')
      equal('entrada de portada limpiada tras PNG falso', await page.inputValue('#image'), '')
      await page.setInputFiles('#image', { name: 'grande.png', mimeType: 'image/png', buffer: Buffer.alloc(8 * 1024 * 1024 + 1) })
      await page.waitForFunction(() => document.querySelector('#coverStatus').textContent === 'La portada supera el máximo de 8 MB.')
      equal('entrada de portada limpiada tras archivo grande', await page.inputValue('#image'), '')
      await page.click('#editor .close')
      await page.waitForFunction(() => !document.querySelector('#editor').open)

      // Estantes: vacío, duplicado exacto y duplicado con acentos/mayúsculas.
      await runtime.clearDialogs()
      const attemptShelf = async value => {
        await page.click('#newShelf')
        await page.waitForSelector('#shelfDialog[open]')
        await page.fill('#shelfName', value)
        runtime.clearDialogs()
        await page.click('#createShelf button')
        await poll(() => runtime.dialogs.length > 0, { timeout: 3000 })
        const result = { dialog: runtime.dialogs.at(-1), open: await page.locator('#shelfDialog').evaluate(dialog => dialog.open) }
        if (result.open) {
          await page.click('#shelfDialog .close')
          await page.waitForFunction(() => !document.querySelector('#shelfDialog').open)
        }
        return result
      }
      let shelfTry = await attemptShelf('   ')
      equal('estante vacío rechazado con aviso', shelfTry.dialog, { type: 'alert', message: 'Elige un nombre nuevo para el estante.' })
      check('diálogo abierto tras estante vacío', shelfTry.open)
      shelfTry = await attemptShelf('Leyendo')
      equal('estante duplicado rechazado', shelfTry.dialog.message, 'Elige un nombre nuevo para el estante.')
      check('diálogo abierto tras duplicado', shelfTry.open)
      shelfTry = await attemptShelf('lÉYENDO')
      check('duplicado con acentos y mayúsculas rechazado', shelfTry.dialog.type === 'alert' && shelfTry.open)
      let state = await getState(page)
      runtime.clearDialogs()
      await page.click('#newShelf')
      await page.waitForSelector('#shelfDialog[open]')
      await page.fill('#shelfName', '  Favoritos  ')
      await page.click('#createShelf button')
      await page.waitForFunction(() => !document.querySelector('#shelfDialog').open)
      equal('estantes sin cambios tras rechazos', state.shelves, ['Leyendo', 'Por leer', 'Leídos'])

      state = await getState(page)
      equal('estante nuevo normalizado', state.shelves, ['Leyendo', 'Por leer', 'Leídos', 'Favoritos'])
      check('estante nuevo en navegación', await navButton(page, 'Favoritos').count() === 1)
      await page.waitForFunction(() => [...document.querySelectorAll('#filters button small')].some(small => small.textContent === '0' && small.parentElement.querySelector('span').textContent === 'Favoritos'))
      const favSection = await sectionLocator(page, 'Favoritos')
      check('estante nuevo vacío muestra Añadir PDF', await favSection.locator('.empty').count() === 1)
      await favSection.locator('.empty').click()
      await page.waitForSelector('#editor[open]')
      equal('alta desde estante nuevo usa su estante', await page.inputValue('#shelf'), 'Favoritos')
      await page.click('#editor .close')
      await page.waitForFunction(() => !document.querySelector('#editor').open)
    })

    await group('Edición de metadatos y portadas', async () => {
      const runtime = main.rt
      const { page } = runtime
      let state = await getState(page)
      const b1Before = findBook(state, book => book.title === 'Ciudades de prueba', 'libro 1')
      const b2Before = findBook(state, book => book.title === 'Cities', 'libro 2')

      // Editar libro 1 desde el lápiz: metadatos, estante, categoría, posición y altura.
      let volume = await volumeLocator(page, 'Ciudades de prueba', 'Autora QA')
      await openEditorForVolume(page, volume)
      equal('título precargado al editar', await page.inputValue('#title'), 'Ciudades de prueba')
      equal('autor precargado al editar', await page.inputValue('#author'), 'Autora QA')
      equal('estante precargado al editar', await page.inputValue('#shelf'), 'Leyendo')
      equal('categoría precargada al editar', await page.inputValue('#category'), 'Ensayos')
      equal('posición precargada al editar', await page.inputValue('#pose'), 'spine')
      equal('altura precargada al editar', await page.inputValue('#height'), '80')
      equal('estado de PDF guardado', (await page.locator('#coverStatus').innerText()).trim(), 'PDF local guardado')
      check('selector de archivo oculto al editar', await page.locator('#upload').isHidden())
      check('botón de abrir notas visible al editar', await page.locator('#openPdf').isVisible())
      check('botón de quitar visible al editar', await page.locator('#remove').isVisible())

      await page.fill('#title', 'Ciudades y árboles <b>QA</b>')
      await page.selectOption('#shelf', { label: 'Favoritos' })
      await page.fill('#category', 'Viajes')
      await page.selectOption('#pose', 'flat')
      await page.locator('#height').fill('65')
      await page.click('#save')
      await page.waitForFunction(() => !document.querySelector('#editor').open)
      await waitBooks(page, 3)

      state = await getState(page)
      const b1 = findBook(state, book => book.id === b1Before.id, 'libro 1 editado')
      checkBook('Libro 1 editado', b1, { title: 'Ciudades y árboles <b>QA</b>', author: 'Autora QA', shelf: 'Favoritos', category: 'Viajes', pose: 'flat', height: 65, pageCount: 4, ratio: 0.773, coverKind: 'jpeg', custom: false })
      check('PDF del libro 1 intacto tras editar', state.files[b1.id]?.digest === FIXTURE_HASH.cities)
      equal('contadores tras editar libro 1', await navLabels(page), ['Todos los libros:3*', 'Leyendo:2', 'Por leer:0', 'Leídos:0', 'Favoritos:1', 'Viajes:1', 'General:2'])
      const favSection = await sectionLocator(page, 'Favoritos')
      equal('libro apilado en estante nuevo', await favSection.locator('.stack .book-slot .volume.flat').count(), 1)
      const editedVolume = await volumeLocator(page, 'Ciudades y árboles <b>QA</b>', 'Autora QA', 'Favoritos')
      equal('título con HTML se muestra literal', (await editedVolume.locator(':scope > span').innerText()).trim(), 'Ciudades y árboles <b>QA</b>')
      equal('sin elementos HTML inyectados', await editedVolume.locator('b').count(), 0)
      check('título literal escapado en HTML', (await editedVolume.locator(':scope > span').innerHTML()).includes('&lt;b&gt;QA&lt;/b&gt;'))

      // Editar libro 2 con clic derecho: nueva portada PNG personalizada.
      const pngCover = await makeCover(page, { label: 'Portada QA', background: '#25483d' })
      volume = await volumeLocator(page, 'Cities', '')
      await volume.click({ button: 'right' })
      await page.waitForSelector('#editor[open]')
      equal('clic derecho abre la edición correcta', await page.inputValue('#title'), 'Cities')
      await page.fill('#title', 'Ciudades con portada')
      await page.fill('#author', 'Autora QA')
      await page.selectOption('#shelf', { label: 'Por leer' })
      await page.fill('#category', 'Viajes')
      await page.selectOption('#pose', 'face')
      await page.locator('#height').fill('100')
      await page.setInputFiles('#image', { name: 'portada-qa.png', mimeType: 'image/png', buffer: pngCover.buffer })
      await page.waitForFunction(() => document.querySelector('#coverStatus').textContent === 'Portada personalizada')
      check('vista previa muestra la portada PNG', ((await page.getAttribute('#cover', 'src')) || '').startsWith('data:image/png;base64,'))
      await page.click('#save')
      await page.waitForFunction(() => !document.querySelector('#editor').open)
      await waitBooks(page, 3)

      state = await getState(page)
      const b2 = findBook(state, book => book.id === b2Before.id, 'libro 2 editado')
      checkBook('Libro 2 editado', b2, { title: 'Ciudades con portada', author: 'Autora QA', shelf: 'Por leer', category: 'Viajes', pose: 'face', height: 100, pageCount: 4, ratio: 0.773, coverKind: 'png', custom: true })
      check('portada PNG personalizada guardada', b2.coverFull === pngCover.dataUrl, `prefijo ${b2.coverPrefix}`)
      check('PDF del libro 2 intacto tras cambiar portada', state.files[b2.id]?.digest === FIXTURE_HASH.cities)
      equal('contadores tras editar libro 2', await navLabels(page), ['Todos los libros:3*', 'Leyendo:1', 'Por leer:1', 'Leídos:0', 'Favoritos:1', 'Viajes:2', 'General:1'])
      const customVolume = await volumeLocator(page, 'Ciudades con portada', 'Autora QA', 'Por leer')
      check('miniatura personalizada visible en estantería', await customVolume.locator('img').evaluate(image => image.complete && image.naturalWidth === 240 && image.naturalHeight === 320))
      check('miniatura usa data URL PNG', ((await customVolume.locator('img').getAttribute('src')) || '').startsWith('data:image/png;base64,'))
      check('altura 100 aplicada', await customVolume.evaluate(element => element.style.getPropertyValue('--size') === '1'))

      // Cancelar edición no guarda cambios.
      const editedAgain = await volumeLocator(page, 'Ciudades y árboles <b>QA</b>', 'Autora QA', 'Favoritos')
      await openEditorForVolume(page, editedAgain)
      await page.fill('#title', 'No se debe guardar')
      await page.click('#editor .close')
      await page.waitForFunction(() => !document.querySelector('#editor').open)
      equal('cancelar edición no cambia la interfaz', await page.locator('#library .volume[title*="No se debe guardar"]').count(), 0)
      state = await getState(page)
      equal('cancelar edición no cambia la base', state.books.find(book => book.id === b1.id)?.title, 'Ciudades y árboles <b>QA</b>')

      // Portada inválida al editar: se rechaza y se conserva la anterior.
      const customBefore = await customVolume.locator('img').getAttribute('src')
      await openEditorForVolume(page, customVolume)
      await page.setInputFiles('#image', { name: 'falso.png', mimeType: 'image/png', buffer: Buffer.from('no es una imagen real') })
      await page.waitForFunction(() => document.querySelector('#coverStatus').textContent === 'La portada debe ser una imagen JPEG, PNG o WebP.')
      equal('entrada de portada inválida limpiada al editar', await page.inputValue('#image'), '')
      equal('vista previa conserva portada personalizada', await page.getAttribute('#cover', 'src'), customBefore)
      await page.click('#editor .close')
      await page.waitForFunction(() => !document.querySelector('#editor').open)
      state = await getState(page)
      check('portada personalizada intacta tras intento inválido', state.books.find(book => book.id === b2.id)?.coverFull === pngCover.dataUrl)
      await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-escritorio-biblioteca.png') })
    })

    await group('Filtros, búsqueda por título/autor y arrastre contextual', async () => {
      const runtime = main.rt
      const { page } = runtime
      let state = await getState(page)
      const b2 = findBook(state, book => book.title === 'Ciudades con portada')
      const b3 = findBook(state, book => book.title === 'Lectura escaneada' && book.shelf === 'Leyendo' && book.category === 'General')

      // Filtro por estante.
      await clickNav(page, 'Por leer')
      equal('título de estante activo', await page.locator('h1').innerText(), 'Por leer')
      equal('total con filtro de estante', (await page.locator('#total').innerText()).trim(), '1 libro')
      let sections = await sectionInfo(page)
      equal('solo se muestra el estante filtrado', sections.map(section => `${section.name}:${section.count}`), ['Por leer:1'])
      check('botón de estante activo', (await navInfo(page)).find(item => item.label === 'Por leer')?.active === true)

      // Arrastrar sobre un estante filtrado: va a ese estante y categoría General.
      await clearNotice(page)
      await dropFiles(page, [scanFile()])
      await waitBooks(page, 4)
      equal('aviso tras arrastre contextual a estante', await runtime.notice(), '1 de 1 PDF guardados. Pulsa una portada para abrir el editor de notas.')
      equal('el arrastre limpia el filtro', await page.locator('h1').innerText(), 'Mi biblioteca')
      state = await getState(page)
      const b4 = findBook(state, book => book.title === 'Lectura escaneada' && book.shelf === 'Por leer' && book.category === 'General', 'libro arrastrado a estante')
      checkBook('Libro 4 (arrastrado a Por leer)', b4, { shelf: 'Por leer', category: 'General', pose: 'face', height: 95 })
      check('PDF del libro 4 íntegro', state.files[b4.id]?.digest === FIXTURE_HASH.scan)
      equal('contadores tras arrastre a estante', await navLabels(page), ['Todos los libros:4*', 'Leyendo:1', 'Por leer:2', 'Leídos:0', 'Favoritos:1', 'Viajes:2', 'General:2'])

      // Filtro por categoría.
      await clickNav(page, 'Viajes')
      equal('título de categoría activa', await page.locator('h1').innerText(), 'Viajes')
      equal('total con filtro de categoría', (await page.locator('#total').innerText()).trim(), '2 libros')
      sections = await sectionInfo(page)
      equal('estantes con libros de la categoría', sections.map(section => `${section.name}:${section.count}`), ['Por leer:1', 'Favoritos:1'])
      check('botón de categoría activo', (await navInfo(page)).find(item => item.label === 'Viajes')?.active === true)
      check('sin estantes vacíos al filtrar categoría', sections.every(section => section.count > 0))

      // Lote mixto sobre categoría filtrada: un PDF roto y uno válido.
      await clearNotice(page)
      await dropFiles(page, [brokenFile(), scanFile()])
      await waitBooks(page, 5)
      equal('aviso de lote parcial', await runtime.notice(), '1 de 2 PDF guardados. Pulsa una portada para abrir el editor de notas.')
      equal('filtro limpio tras lote', await page.locator('h1').innerText(), 'Mi biblioteca')
      state = await getState(page)
      const b5 = findBook(state, book => book.title === 'Lectura escaneada' && book.shelf === 'Leyendo' && book.category === 'Viajes', 'libro arrastrado a categoría')
      checkBook('Libro 5 (arrastrado a Viajes)', b5, { shelf: 'Leyendo', category: 'Viajes', pose: 'face' })
      equal('contadores tras lote mixto', await navLabels(page), ['Todos los libros:5*', 'Leyendo:2', 'Por leer:2', 'Leídos:0', 'Favoritos:1', 'Viajes:3', 'General:2'])

      // Estante vacío filtrado y alta desde él.
      await clickNav(page, 'Leídos')
      equal('estante vacío: título', await page.locator('h1').innerText(), 'Leídos')
      equal('estante vacío: total', (await page.locator('#total').innerText()).trim(), '0 libros')
      sections = await sectionInfo(page)
      equal('estante vacío: sección con alta', sections.map(section => `${section.name}:${section.count}:${section.emptyButton}`), ['Leídos:0:true'])
      await (await sectionLocator(page, 'Leídos')).locator('.empty').click()
      await page.waitForSelector('#editor[open]')
      equal('alta desde estante vacío filtrado', await page.inputValue('#shelf'), 'Leídos')
      await page.click('#editor .close')
      await page.waitForFunction(() => !document.querySelector('#editor').open)

      await clickNav(page, 'Leyendo')
      equal('estante Leyendo: total', (await page.locator('#total').innerText()).trim(), '2 libros')
      sections = await sectionInfo(page)
      equal('estante Leyendo: contenido', sections.map(section => `${section.name}:${section.books.map(book => book.title).join('|')}`), ['Leyendo:Lectura escaneada · Sin autor|Lectura escaneada · Sin autor'])
      check('estante Leyendo: botón activo', (await navInfo(page)).find(item => item.label === 'Leyendo')?.active === true)

      // Búsqueda combinada con filtro de categoría.
      await clickNav(page, 'Viajes')
      await page.fill('#query', 'portada')
      equal('búsqueda dentro de categoría: total', (await page.locator('#total').innerText()).trim(), '1 libro')
      equal('búsqueda dentro de categoría: título', await page.locator('h1').innerText(), 'Viajes')
      sections = await sectionInfo(page)
      equal('búsqueda dentro de categoría: resultado', sections.map(section => `${section.name}:${section.books.map(book => book.title).join('|')}`), ['Por leer:Ciudades con portada · Autora QA'])
      check('contadores globales no cambian al buscar', (await navInfo(page)).find(item => item.label === 'Viajes')?.count === 3)
      await page.fill('#query', '')
      equal('al limpiar búsqueda vuelve la categoría', (await page.locator('#total').innerText()).trim(), '3 libros')

      await clickNav(page, 'Todos los libros')
      equal('todos: total', (await page.locator('#total').innerText()).trim(), '5 libros')
      equal('todos: filtro de búsqueda vacío', await page.inputValue('#query'), '')
      sections = await sectionInfo(page)
      equal('todos: estantes y recuentos', sections.map(section => `${section.name}:${section.count}`), ['Leyendo:2', 'Por leer:2', 'Leídos:0', 'Favoritos:1'])

      // Búsquedas: título, autor, sin acentos, mayúsculas, sin resultados y espacios.
      await page.fill('#query', 'ciudades')
      equal('búsqueda por título: total', (await page.locator('#total').innerText()).trim(), '2 libros')
      sections = await sectionInfo(page)
      equal('búsqueda por título: estantes visibles', sections.map(section => `${section.name}:${section.books.map(book => book.title).join('|')}`), ['Por leer:Ciudades con portada · Autora QA', 'Favoritos:Ciudades y árboles <b>QA</b> · Autora QA'])

      await page.fill('#query', 'arboles')
      equal('búsqueda sin acentos encuentra «árboles»', (await page.locator('#total').innerText()).trim(), '1 libro')
      sections = await sectionInfo(page)
      equal('búsqueda sin acentos: resultado', sections.map(section => `${section.name}:${section.count}`), ['Favoritos:1'])

      await page.fill('#query', 'AUTORA qa')
      equal('búsqueda por autor sin distinguir mayúsculas', (await page.locator('#total').innerText()).trim(), '2 libros')
      await page.fill('#query', 'escaneada')
      equal('búsqueda por título repetido', (await page.locator('#total').innerText()).trim(), '3 libros')
      sections = await sectionInfo(page)
      equal('búsqueda escaneada: estantes', sections.map(section => `${section.name}:${section.count}`), ['Leyendo:2', 'Por leer:1'])

      await page.fill('#query', 'zzzz-no-existe')
      equal('búsqueda sin resultados: total', (await page.locator('#total').innerText()).trim(), '0 libros')
      equal('búsqueda sin resultados: mensaje', (await page.locator('#library').innerText()).trim(), 'No se encontraron libros.')
      check('búsqueda sin resultados: sin secciones', await page.locator('#library section').count() === 0)

      await page.fill('#query', '   ')
      equal('búsqueda con espacios muestra todo', (await page.locator('#total').innerText()).trim(), '5 libros')
      equal('búsqueda con espacios: secciones', (await sectionInfo(page)).length, 4)
      await page.fill('#query', '')

      // Búsqueda combinada con estante.
      await clickNav(page, 'Por leer')
      await page.fill('#query', 'portada')
      equal('búsqueda dentro de estante', (await page.locator('#total').innerText()).trim(), '1 libro')
      await page.fill('#query', '')
      equal('estante Por leer tras limpiar búsqueda', (await page.locator('#total').innerText()).trim(), '2 libros')
      await page.fill('#query', 'escaneada')
      equal('búsqueda dentro de estante: coincidencia', (await page.locator('#total').innerText()).trim(), '1 libro')
      await clickNav(page, 'Todos los libros')
      equal('cambiar de filtro limpia la búsqueda', await page.inputValue('#query'), '')

      state = await getState(page)
      check('estado final de la biblioteca principal', state.books.length === 5 && state.books.find(book => book.id === b2.id)?.shelf === 'Por leer' && state.books.find(book => book.id === b3.id)?.category === 'General')
    })

    await group('Vista lista y los diez temas', async () => {
      const runtime = main.rt
      const { page } = runtime

      // Vista lista.
      await page.click('#view')
      await page.waitForSelector('#library.list')
      equal('botón de vista pasa a Estantes', (await page.locator('#view').innerText()).trim(), 'Estantes')
      equal('cinco filas de libros en lista', await page.locator('#library.list .book-slot').count(), 5)
      equal('sin pilas apiladas en vista lista', await page.locator('#library.list .stack').count(), 0)
      equal('cuatro secciones en lista', await page.locator('#library.list section').count(), 4)
      const listTitle = await page.locator('#library.list .volume.flat > span').innerText()
      equal('título visible en lista', listTitle.trim(), 'Ciudades y árboles <b>QA</b>')
      check('miniatura visible en lista', await page.locator('#library.list .volume.flat img').evaluate(image => image.complete && image.naturalWidth > 0))
      check('lápiz siempre visible en lista', await page.locator('#library.list .book-edit').first().evaluate(element => getComputedStyle(element).opacity === '1'))
      const listComputed = await page.locator('#library.list .volume.flat').first().evaluate(element => {
        const style = getComputedStyle(element)
        return { writingMode: style.writingMode, height: parseFloat(style.height), minHeight: parseFloat(style.minHeight), display: style.display }
      })
      check('libro apilado se dibuja como fila horizontal en lista', listComputed.writingMode === 'horizontal-tb' && listComputed.minHeight >= 75 && listComputed.display === 'grid', JSON.stringify(listComputed))
      check('vista lista sin desbordamiento', (await layoutMetrics(page)).scrollWidth === 1440)

      // Temas: galería, selección, persistencia en localStorage e inspector del tema 6.
      await page.click('#themes')
      await page.waitForSelector('#chooser[open]')
      await page.waitForFunction(() => [...document.querySelectorAll('#gallery img')].every(image => image.complete && image.naturalWidth > 0))
      let gallery = await openThemesInfo(page)
      equal('galería con diez temas', gallery.length, 10)
      check('imágenes de los diez temas cargadas', gallery.every(item => item.loaded && /^assets\/\d\d-400\.jpg$/.test(item.src)))
      equal('tema seleccionado inicialmente (4)', gallery.findIndex(item => item.selected), 3)
      check('tema inicial marcado con ✓ y aria-pressed', gallery[3].pressed === 'true' && gallery[3].text.endsWith('✓') && gallery.filter(item => item.pressed === 'true').length === 1)
      await page.click('#chooser .close')
      await page.waitForFunction(() => !document.querySelector('#chooser').open)

      let previous = 4
      for (let n = 1; n <= 10; n++) {
        await page.click('#themes')
        await page.waitForSelector('#chooser[open]')
        await page.waitForFunction(() => [...document.querySelectorAll('#gallery img')].every(image => image.complete && image.naturalWidth > 0))
        gallery = await page.evaluate(() => [...document.querySelectorAll('#gallery button')].map(button => {
          const image = button.querySelector('img')
          return { text: button.querySelector('span')?.textContent || '', src: image?.getAttribute('src') || '', loaded: !!image && image.naturalWidth > 0, pressed: button.getAttribute('aria-pressed'), selected: button.classList.contains('selected') }
        }))
        check(`tema ${n}: galería válida antes de elegir`, gallery.length === 10 && gallery.every(item => item.loaded) && gallery.every((item, index) => (index === previous - 1) === item.selected && (index === previous - 1) === (item.pressed === 'true')), `seleccionado=${gallery.findIndex(item => item.selected)}`)
        equal(`tema ${n}: nombre en galería`, gallery[n - 1].text.replace(/ ✓$/, ''), `${String(n).padStart(2, '0')} · ${THEME_NAMES[n - 1]}`)
        await page.locator('#gallery button').nth(n - 1).click()
        await page.waitForFunction(theme => document.body.dataset.theme === String(theme) && !document.querySelector('#chooser').open, n)
        check(`tema ${n}: aplicado y guardado`, (await page.getAttribute('body', 'data-theme')) === String(n) && (await page.evaluate(() => localStorage.getItem('theme'))) === String(n))
        equal(`tema ${n}: título del botón`, await page.getAttribute('#themes', 'title'), `Tema: ${THEME_NAMES[n - 1]}`)
        equal(`tema ${n}: aria-label del botón`, await page.getAttribute('#themes', 'aria-label'), `Temas · ${THEME_NAMES[n - 1]}`)
        check(`tema ${n}: aviso mostrado`, (await page.locator('#notice').innerText()).trim() === `Tema: ${THEME_NAMES[n - 1]}`)
        check(`tema ${n}: conserva libros y vista lista`, (await page.locator('#library .volume').count()) === 5 && (await page.locator('#library').getAttribute('class')) === 'list')
        const layout = await layoutMetrics(page)
        check(`tema ${n}: sin desbordamiento en escritorio`, layout.scrollWidth === layout.innerWidth && layout.rowOverflow.length === 0, JSON.stringify({ layout }))
        const metrics = await listRowMetrics(page)
        const issues = compactListIssues(metrics)
        check(`tema ${n}: filas de lista compactas (sin marco de estantería)`, issues.length === 0, issues.slice(0, 4).join('; '))

        if (n === 2) await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-lista-escritorio-tema-2.png') })
        if (n === 6) {
          check('tema 6: inspector visible en escritorio', await page.locator('#inspector').evaluate(element => !element.hidden && getComputedStyle(element).display !== 'none'))
          const inspectorTitle = (await page.locator('#inspector h2').textContent()).trim()
          check('tema 6: inspector muestra un libro visible', ['Ciudades y árboles <b>QA</b>', 'Ciudades con portada', 'Lectura escaneada'].includes(inspectorTitle), inspectorTitle)
          check('tema 6: inspector con portada', await page.locator('#inspector img').evaluate(image => image.complete && image.naturalWidth > 0))
          const leyendo = await sectionLocator(page, 'Leyendo')
          await leyendo.locator('.volume').first().focus()
          equal('tema 6: inspector sigue el foco', (await page.locator('#inspector h2').textContent()).trim(), 'Lectura escaneada')
          check('tema 6: inspector muestra estante y categoría', (await page.locator('#inspector').innerText()).includes('General · Leyendo'))
          await page.locator('#inspector button', { hasText: 'Editar libro' }).click()
          await page.waitForSelector('#editor[open]')
          equal('tema 6: inspector abre la edición', await page.inputValue('#title'), 'Lectura escaneada')
          await page.click('#editor .close')
          await page.waitForFunction(() => !document.querySelector('#editor').open)
          await page.screenshot({ path: path.join(EVIDENCE_DIR, '03-escritorio-tema-6-inspector.png') })
        }
        if (n === 10) await page.screenshot({ path: path.join(EVIDENCE_DIR, '04-lista-escritorio-tema-10.png') })
        previous = n
      }

      // Inspector oculto fuera del tema 6 y vista de estantes restaurada.
      check('inspector oculto fuera del tema 6', await page.locator('#inspector').evaluate(element => element.hidden))
      const allThemesNotice = await page.locator('#notice').innerText()
      check('último aviso de tema es Observatorio', allThemesNotice.trim() === 'Tema: Observatorio')
      await page.click('#view')
      await page.waitForFunction(() => !document.querySelector('#library').classList.contains('list'))
      equal('vuelve el botón Lista', (await page.locator('#view').innerText()).trim(), 'Lista')
      check('vuelve la pila de libros apilados', await page.locator('#library .stack .volume.flat').count() === 1 && await page.locator('#library .stack .book-slot').count() === 1)
      equal('cinco libros tras volver a estantes', await page.locator('#library .volume').count(), 5)
      check('tema 10 conservado tras cambiar vista', (await page.getAttribute('body', 'data-theme')) === '10')
      await page.screenshot({ path: path.join(EVIDENCE_DIR, '05-escritorio-tema-10.png') })
      checkRuntimeHealthy(main.rt, 'Escritorio', 'file:')
    })

    await group('Móvil 390×844 y 320×700, estante nuevo y temas', async () => {
      const runtime = main.rt
      const { page } = runtime
      await page.setViewportSize({ width: 390, height: 844 })
      await page.waitForTimeout(280)
      let metrics = await layoutMetrics(page)
      check('móvil 390: sin desbordamiento horizontal', metrics.scrollWidth === metrics.innerWidth && metrics.bodyScrollWidth <= metrics.innerWidth, JSON.stringify(metrics))
      equal('móvil 390: cabecera y controles dentro de pantalla', metrics.headerOverflow.length, 0)
      equal('móvil 390: cinco libros', await page.locator('#library .volume').count(), 5)
      check('móvil 390: búsqueda visible', await page.locator('#query').isVisible())
      check('móvil 390: botón Añadir PDF visible', await page.locator('#add').isVisible())

      const aside = await page.evaluate(() => {
        const element = document.querySelector('aside')
        const before = element.scrollLeft
        const newShelf = document.getElementById('newShelf').getBoundingClientRect()
        const connect = document.getElementById('connectFolder').getBoundingClientRect()
        element.scrollLeft = element.scrollWidth
        const afterConnect = document.getElementById('connectFolder').getBoundingClientRect()
        const max = element.scrollLeft
        element.scrollLeft = 0
        return { before, max, clientWidth: element.clientWidth, scrollWidth: element.scrollWidth, newShelfLeft: newShelf.left, connectInitialLeft: connect.left, connectAfterRight: afterConnect.right, innerWidth }
      })
      check('móvil 390: barra lateral desplazable horizontalmente', aside.scrollWidth > aside.clientWidth && aside.max > 0, JSON.stringify(aside))
      check('móvil 390: Vincular carpeta accesible al final del desplazamiento', aside.connectAfterRight <= aside.innerWidth + 1 && aside.connectAfterRight > 0, JSON.stringify(aside))
      if (aside.connectInitialLeft >= aside.innerWidth) observation('En 390 px, «Nuevo estante» y «Vincular carpeta» quedan fuera de la vista inicial de la barra lateral y requieren desplazamiento horizontal.')

      // Crear estante en móvil.
      await page.locator('#newShelf').scrollIntoViewIfNeeded()
      await page.click('#newShelf')
      await page.waitForSelector('#shelfDialog[open]')
      const shelfBox = await page.locator('#shelfDialog').boundingBox()
      check('móvil 390: diálogo de estante dentro de pantalla', shelfBox.x >= -1 && shelfBox.x + shelfBox.width <= 391 && shelfBox.y >= -1 && shelfBox.y + shelfBox.height <= 845, JSON.stringify(shelfBox))
      await page.fill('#shelfName', 'Móvil')
      await page.click('#createShelf button')
      await page.waitForFunction(() => !document.querySelector('#shelfDialog').open)
      let state = await getState(page)
      equal('móvil 390: estante creado y persistido', state.shelves, ['Leyendo', 'Por leer', 'Leídos', 'Favoritos', 'Móvil'])
      await navButton(page, 'Móvil').scrollIntoViewIfNeeded()
      await clickNav(page, 'Móvil')
      equal('móvil 390: filtro de estante nuevo', (await page.locator('#library .volume').count()), 0)
      check('móvil 390: estante vacío ofrece alta', await page.locator('#library .empty').count() === 1)
      await page.locator('#library .empty').click()
      await page.waitForSelector('#editor[open]')
      equal('móvil 390: alta desde estante nuevo', await page.inputValue('#shelf'), 'Móvil')
      await page.click('#editor .close')
      await page.waitForFunction(() => !document.querySelector('#editor').open)
      await navButton(page, 'Todos los libros').scrollIntoViewIfNeeded()
      await clickNav(page, 'Todos los libros')
      await page.waitForTimeout(100)

      // Diálogo de alta a 390 px.
      await page.click('#add')
      await page.waitForSelector('#editor[open]')
      const editorBox = await page.locator('#editor').boundingBox()
      check('móvil 390: diálogo de alta dentro de pantalla', editorBox.x >= -1 && editorBox.x + editorBox.width <= 391 && editorBox.y >= -1 && editorBox.y + editorBox.height <= 845, JSON.stringify(editorBox))
      await page.click('#editor .close')
      await page.waitForFunction(() => !document.querySelector('#editor').open)

      // Búsqueda en móvil.
      await page.fill('#query', 'portada')
      equal('móvil 390: búsqueda funcional', await page.locator('#library .volume').count(), 1)
      await page.fill('#query', '')
      equal('móvil 390: limpiar búsqueda', await page.locator('#library .volume').count(), 5)

      // Vista lista en móvil y temas con marco de estantería corregido.
      await page.click('#view')
      await page.waitForSelector('#library.list')
      check('móvil 390: lista sin desbordamiento', (await layoutMetrics(page)).scrollWidth === 390)
      for (const n of [1, 2, 5, 7]) {
        await pickTheme(page, n)
        const issues = compactListIssues(await listRowMetrics(page))
        check(`móvil 390: tema ${n} en lista compacta`, issues.length === 0, issues.slice(0, 4).join('; '))
        if (n === 5) await page.screenshot({ path: path.join(EVIDENCE_DIR, '06-movil-lista-tema-5.png') })
      }
      await page.click('#view')
      await page.waitForFunction(() => !document.querySelector('#library').classList.contains('list'))

      // Galería de temas en móvil: cabe, se desplaza y permite elegir el último.
      await page.click('#themes')
      await page.waitForSelector('#chooser[open]')
      await page.waitForFunction(() => [...document.querySelectorAll('#gallery img')].every(image => image.complete && image.naturalWidth > 0))
      const chooserBox = await page.locator('#chooser').boundingBox()
      check('móvil 390: galería de temas dentro de pantalla', chooserBox.x >= -1 && chooserBox.x + chooserBox.width <= 391 && chooserBox.y >= -1 && chooserBox.y + chooserBox.height <= 845, JSON.stringify(chooserBox))
      const chooserScroll = await page.locator('#chooser').evaluate(element => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight, overflowY: getComputedStyle(element).overflowY }))
      check('móvil 390: galería desplazable verticalmente', chooserScroll.scrollHeight > chooserScroll.clientHeight, JSON.stringify(chooserScroll))
      check('móvil 390: diez temas presentes', await page.locator('#gallery button').count() === 10)
      await page.screenshot({ path: path.join(EVIDENCE_DIR, '07-movil-temas.png') })
      await page.locator('#gallery button').nth(0).click()
      await page.waitForFunction(() => document.body.dataset.theme === '1' && !document.querySelector('#chooser').open)
      await page.screenshot({ path: path.join(EVIDENCE_DIR, '08-movil-estantes-tema-1.png') })

      // Tema 6 en móvil: inspector oculto por CSS y sin desbordamiento.
      await pickTheme(page, 6)
      const inspectorMobile = await page.locator('#inspector').evaluate(element => ({ hidden: element.hidden, display: getComputedStyle(element).display, width: element.getBoundingClientRect().width }))
      check('móvil 390: inspector del tema 6 no ocupa espacio', inspectorMobile.display === 'none' && inspectorMobile.width === 0, JSON.stringify(inspectorMobile))
      metrics = await layoutMetrics(page)
      check('móvil 390: tema 6 sin desbordamiento', metrics.scrollWidth === metrics.innerWidth && metrics.rowOverflow.length === 0, JSON.stringify(metrics))

      // Elegir el tema 10, que exige desplazar la galería.
      await page.click('#themes')
      await page.waitForSelector('#chooser[open]')
      await page.waitForFunction(() => [...document.querySelectorAll('#gallery img')].every(image => image.complete && image.naturalWidth > 0))
      const lastTheme = page.locator('#gallery button').nth(9)
      await lastTheme.scrollIntoViewIfNeeded()
      const lastPlacement = await page.evaluate(() => {
        const dialog = document.querySelector('#chooser').getBoundingClientRect()
        const button = document.querySelector('#gallery button:last-child').getBoundingClientRect()
        return { dialogTop: dialog.top, dialogBottom: dialog.bottom, buttonTop: button.top, buttonBottom: button.bottom }
      })
      check('móvil 390: último tema visible tras desplazar la galería', lastPlacement.buttonTop >= lastPlacement.dialogTop - 1 && lastPlacement.buttonBottom <= lastPlacement.dialogBottom + 1, JSON.stringify(lastPlacement))
      await lastTheme.click()
      await page.waitForFunction(() => document.body.dataset.theme === '10' && !document.querySelector('#chooser').open)
      check('móvil 390: tema 10 aplicado y guardado', (await page.evaluate(() => localStorage.getItem('theme'))) === '10')
      await page.screenshot({ path: path.join(EVIDENCE_DIR, '09-movil-tema-10.png') })

      // Ancho mínimo 320 px.
      await page.setViewportSize({ width: 320, height: 700 })
      await page.waitForTimeout(280)
      metrics = await layoutMetrics(page)
      check('móvil 320: sin desbordamiento horizontal', metrics.scrollWidth === 320 && metrics.headerOverflow.length === 0, JSON.stringify(metrics))
      equal('móvil 320: cinco libros', await page.locator('#library .volume').count(), 5)
      await page.click('#themes')
      await page.waitForSelector('#chooser[open]')
      const chooserSmall = await page.locator('#chooser').boundingBox()
      check('móvil 320: galería de temas dentro de pantalla', chooserSmall.x >= -1 && chooserSmall.x + chooserSmall.width <= 321 && chooserSmall.y >= -1 && chooserSmall.y + chooserSmall.height <= 701, JSON.stringify(chooserSmall))
      await page.screenshot({ path: path.join(EVIDENCE_DIR, '10-movil-320-temas.png') })
      await page.click('#chooser .close')
      await page.waitForFunction(() => !document.querySelector('#chooser').open)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.waitForTimeout(200)
      await page.screenshot({ path: path.join(EVIDENCE_DIR, '11-escritorio-vista-final.png') })
      checkRuntimeHealthy(main.rt, 'Sesión principal antes de reiniciar', 'file:')
    })

    await group('Persistencia tras cerrar y reabrir Chrome', async () => {
      const { page: oldPage } = main.rt
      await oldPage.setViewportSize({ width: 1440, height: 900 })
      await main.ctx.close()
      main.ctx = await launch('principal', { viewport: { width: 1440, height: 900 } })
      main.rt = await attachRuntime(main.ctx)
      const runtime = main.rt
      const { page } = runtime
      await openApp(runtime)
      await waitBooks(page, 5)
      check('persistencia: tema 10 tras reiniciar', (await page.getAttribute('body', 'data-theme')) === '10' && (await page.evaluate(() => localStorage.getItem('theme'))) === '10')
      equal('persistencia: botón de tema', await page.getAttribute('#themes', 'title'), 'Tema: Observatorio')
      equal('persistencia: estantes y contadores', await navLabels(page), ['Todos los libros:5*', 'Leyendo:2', 'Por leer:2', 'Leídos:0', 'Favoritos:1', 'Móvil:0', 'Viajes:3', 'General:2'])
      const state = await getState(page)
      equal('persistencia: cinco libros en IndexedDB', state.books.length, 5)
      equal('persistencia: estantes en IndexedDB', state.shelves, ['Leyendo', 'Por leer', 'Leídos', 'Favoritos', 'Móvil'])
      const b1 = findBook(state, book => book.title === 'Ciudades y árboles <b>QA</b>', 'libro 1 persistido')
      const b2 = findBook(state, book => book.title === 'Ciudades con portada', 'libro 2 persistido')
      checkBook('Persistencia libro 1', b1, { author: 'Autora QA', shelf: 'Favoritos', category: 'Viajes', pose: 'flat', height: 65, coverKind: 'jpeg' })
      checkBook('Persistencia libro 2', b2, { author: 'Autora QA', shelf: 'Por leer', category: 'Viajes', pose: 'face', height: 100, coverKind: 'png', custom: true })
      check('persistencia: PDF y portada personalizada íntegros', state.files[b1.id]?.digest === FIXTURE_HASH.cities && state.files[b2.id]?.digest === FIXTURE_HASH.cities && b2.coverFull.startsWith('data:image/png;base64,'))
      const restoredScanIds = state.books.filter(book => book.title === 'Lectura escaneada').map(book => state.files[book.id]?.digest)
      check('persistencia: tres PDF escaneados íntegros', restoredScanIds.length === 3 && restoredScanIds.every(digest => digest === FIXTURE_HASH.scan))
      const custom = await volumeLocator(page, 'Ciudades con portada', 'Autora QA', 'Por leer')
      check('persistencia: miniatura personalizada se dibuja', await custom.locator('img').evaluate(image => image.complete && image.naturalWidth === 240))
      check('persistencia: sin sección de estante inventada', await page.locator('#library section').count() === 5)
      check('vista estantes restaurada por defecto', !(await page.locator('#library').getAttribute('class')) && (await page.locator('#view').innerText()).trim() === 'Lista')
      if (!(await page.locator('#library').getAttribute('class'))) observation('La vista Lista no se conserva al recargar: tras reiniciar vuelve la vista de estantes (el tema y la colección sí persisten).')
      checkRuntimeHealthy(runtime, 'Persistencia', 'file:')
    })

    await group('Eliminación, cancelación y apuntes asociados', async () => {
      const runtime = main.rt
      const { page } = runtime
      let state = await getState(page)
      const b4 = findBook(state, book => book.title === 'Lectura escaneada' && book.shelf === 'Por leer' && book.category === 'General', 'libro 4')
      const target = await volumeLocator(page, 'Lectura escaneada', '', 'Por leer')
      await addBookmarkAndMemo(runtime, target, 'Recordatorio QA de biblioteca')
      state = await poll(async () => {
        const snapshot = await getState(page)
        const note = snapshot.notes[b4.id]
        return note && Array.isArray(note.bookmarks) && note.bookmarks.includes(1) && note.sideNotes === 'Recordatorio QA de biblioteca' ? snapshot : null
      }, { timeout: 8000 })

      // Cancelar la confirmación mantiene el libro y sus apuntes.
      runtime.confirm = 'dismiss'
      runtime.clearDialogs()
      let volume = await volumeLocator(page, 'Lectura escaneada', '', 'Por leer')
      await openEditorForVolume(page, volume)
      equal('botón de quitar en edición', (await page.locator('#remove').innerText()).trim(), 'Quitar libro')
      await page.click('#remove')
      await poll(() => runtime.dialogs.length > 0, { timeout: 3000 })
      equal('mensaje de confirmación de borrado', runtime.dialogs.at(-1), { type: 'confirm', message: '¿Quitar «Lectura escaneada» de la biblioteca? El archivo original no se elimina.' })
      await sleep(180)
      check('cancelar borrado mantiene el diálogo abierto', await page.locator('#editor').evaluate(dialog => dialog.open))
      equal('cancelar borrado mantiene los libros', await page.locator('#library .volume').count(), 5)
      await page.click('#editor .close')
      await page.waitForFunction(() => !document.querySelector('#editor').open)
      state = await getState(page)
      check('cancelar borrado conserva PDF y apuntes', state.books.some(book => book.id === b4.id) && !!state.files[b4.id] && Array.isArray(state.notes[b4.id]?.bookmarks))

      // Aceptar: se elimina el libro, su PDF y sus apuntes.
      runtime.confirm = 'accept'
      runtime.clearDialogs()
      await openEditorForVolume(page, await volumeLocator(page, 'Lectura escaneada', '', 'Por leer'))
      await page.click('#remove')
      await page.waitForFunction(() => !document.querySelector('#editor').open)
      await waitBooks(page, 4)
      state = await poll(async () => {
        const snapshot = await getState(page)
        return snapshot.books.length === 4 && !snapshot.books.some(book => book.id === b4.id) && !snapshot.files[b4.id] && !snapshot.notes[b4.id] ? snapshot : null
      }, { timeout: 6000 })
      check('borrado elimina libro, PDF y apuntes', !state.books.some(book => book.id === b4.id) && state.files[b4.id] == null && state.notes[b4.id] == null)
      check('borrado no deja claves de audio huérfanas', !state.keys.some(key => typeof key === 'string' && key.startsWith(`audio:${b4.id}:`)), JSON.stringify(state.keys))
      equal('contadores tras borrar', await navLabels(page), ['Todos los libros:4*', 'Leyendo:2', 'Por leer:1', 'Leídos:0', 'Favoritos:1', 'Móvil:0', 'Viajes:3', 'General:1'])
      const sections = await sectionInfo(page)
      equal('secciones tras borrar', sections.map(section => `${section.name}:${section.count}`), ['Leyendo:2', 'Por leer:1', 'Leídos:0', 'Favoritos:1', 'Móvil:0'])
      const remainingScanDigests = state.books.filter(book => book.title === 'Lectura escaneada').map(book => state.files[book.id]?.digest)
      check('los demás libros y PDF siguen intactos', remainingScanDigests.length === 2 && remainingScanDigests.every(digest => digest === FIXTURE_HASH.scan) && state.books.some(book => book.title === 'Ciudades con portada'))
      const b2 = findBook(state, book => book.title === 'Ciudades con portada')
      check('portada personalizada intacta tras borrar otro libro', b2.coverKind === 'png' && b2.custom === true)
      await page.screenshot({ path: path.join(EVIDENCE_DIR, '12-escritorio-tras-borrado.png') })
      checkRuntimeHealthy(runtime, 'Sesión principal', 'file:')
    })
  } finally {
    if (main.ctx) await main.ctx.close().catch(() => {})
  }
}

async function openThemesInfo(page) {
  return page.evaluate(() => [...document.querySelectorAll('#gallery button')].map(button => {
    const image = button.querySelector('img')
    return { text: button.querySelector('span')?.textContent || '', src: image?.getAttribute('src') || '', loaded: !!image && image.naturalWidth > 0, pressed: button.getAttribute('aria-pressed'), selected: button.classList.contains('selected') }
  }))
}

// =====================================================================================
// Suite de Chrome táctil (viewport móvil con hasTouch)
// =====================================================================================

async function suiteTactil() {
  await group('Móvil táctil (hover:none): editar libro visible y accesible', async () => {
    const context = await launch('tactil', { viewport: { width: 390, height: 844 }, contextOptions: { hasTouch: true, isMobile: true, deviceScaleFactor: 1 } })
    try {
      const runtime = await attachRuntime(context)
      const { page } = runtime
      await openApp(runtime)
      const cover = await makeCover(page, { label: 'Táctil', background: '#503425' })
      await importBook(runtime, { fixture: FIXTURES.cities, title: 'Ciudades táctil', author: 'Autora táctil', category: 'General', pose: 'face', height: 95, expectedCount: 1 })
      await page.waitForTimeout(200)
      const env = await page.evaluate(() => ({ hoverNone: matchMedia('(hover: none)').matches, pointerCoarse: matchMedia('(pointer: coarse)').matches, width: innerWidth, scrollWidth: document.documentElement.scrollWidth }))
      check('táctil: emulación sin hover y sin desbordamiento', env.hoverNone && env.scrollWidth === env.width, JSON.stringify(env))
      const editButton = page.locator('#library .book-edit')
      const editState = await editButton.evaluate(element => {
        const style = getComputedStyle(element)
        const box = element.getBoundingClientRect()
        return { opacity: style.opacity, visibility: style.visibility, width: box.width, height: box.height, pointerEvents: style.pointerEvents }
      })
      check('táctil: lápiz de edición visible sin hover', editState.opacity === '1' && editState.visibility === 'visible', JSON.stringify(editState))
      check('táctil: lápiz con área táctil suficiente (≥32 px)', editState.width >= 32 && editState.height >= 32, JSON.stringify(editState))
      await editButton.tap()
      await page.waitForSelector('#editor[open]', { timeout: 4000 }).catch(() => {})
      check('táctil: tocar el lápiz abre la edición', await page.locator('#editor').evaluate(dialog => dialog.open))
      check('táctil: tocar el lápiz no abre el lector', await page.locator('#studio').evaluate(element => element.hidden))
      if (await page.locator('#editor').evaluate(dialog => dialog.open)) {
        equal('táctil: edición carga el libro correcto', await page.inputValue('#title'), 'Ciudades táctil')
        const box = await page.locator('#editor').boundingBox()
        check('táctil: diálogo de edición dentro de pantalla', box.x >= -1 && box.x + box.width <= 391 && box.y >= -1 && box.y + box.height <= 845, JSON.stringify(box))
        await page.click('#editor .close')
        await page.waitForFunction(() => !document.querySelector('#editor').open)
      }
      check('táctil: sin errores de página', runtime.errors.length === 0, runtime.errors.join(' | '))
      check('táctil: sin errores de consola', runtime.consoleErrors.length === 0, runtime.consoleErrors.join(' | '))
    } finally {
      await context.close().catch(() => {})
    }
  })
}

// =====================================================================================
// Suites de copia en carpeta (origen HTTP local + showDirectoryPicker simulado con OPFS)
// =====================================================================================

async function suiteCopia(baseUrl) {
  await group('Copia en carpeta: vincular, reconectar y restaurar', async () => {
    const context = await launch('copia', { init: pickerStub, viewport: { width: 1440, height: 900 } })
    try {
      const runtime = await attachRuntime(context)
      const { page } = runtime
      await openApp(runtime, baseUrl)

      // Biblioteca de partida: estante nuevo, dos PDFs, portada personalizada y apuntes.
      await page.click('#newShelf')
      await page.fill('#shelfName', 'Favoritos')
      await page.click('#createShelf button')
      await page.waitForFunction(() => !document.querySelector('#shelfDialog').open)
      const png = await makeCover(page, { label: 'Copia QA', background: '#34424a' })
      await importBook(runtime, { fixture: FIXTURES.cities, title: 'Ciudades copia', author: 'Autora copia', shelf: 'Favoritos', category: 'Viajes', pose: 'face', height: 90, cover: png.buffer, expectedCount: 1 })
      await importBook(runtime, { fixture: FIXTURES.scan, title: 'Escaneo copia', author: 'B. Copia', shelf: 'Por leer', category: 'Ensayos', pose: 'spine', height: 80, expectedCount: 2 })
      let state = await getState(page)
      const c1 = findBook(state, book => book.title === 'Ciudades copia')
      const c2 = findBook(state, book => book.title === 'Escaneo copia')
      check('copia: portada PNG personalizada antes de vincular', c1.custom && c1.coverFull === png.dataUrl && state.files[c1.id]?.digest === FIXTURE_HASH.cities && state.files[c2.id]?.digest === FIXTURE_HASH.scan)
      equal('copia: estantes iniciales', state.shelves, ['Leyendo', 'Por leer', 'Leídos', 'Favoritos'])

      await addBookmarkAndMemo(runtime, await volumeLocator(page, 'Escaneo copia', 'B. Copia', 'Por leer'), 'Nota de copia QA')
      state = await poll(async () => {
        const snapshot = await getState(page)
        const note = snapshot.notes[c2.id]
        return note && note.bookmarks?.includes(1) && note.sideNotes === 'Nota de copia QA' ? snapshot : null
      }, { timeout: 8000 })
      const noteBefore = state.notes[c2.id]

      // Cancelar el selector no debe dejar rastro.
      await page.evaluate(() => { window.__qaPickerMode = 'abort' })
      runtime.clearDialogs()
      await clearNotice(page)
      await page.click('#connectFolder')
      await sleep(350)
      equal('copia: cancelar selector no muestra aviso', await noticeIsHidden(page), true)
      equal('copia: cancelar selector no cambia el botón', (await page.locator('#connectFolder span').innerText()).trim(), 'Vincular carpeta')
      check('copia: cancelar selector no crea datos-openbook', (await opfsSnapshot(page)) === null)
      equal('copia: cancelar selector no abre diálogos', runtime.dialogs.length, 0)
      await page.evaluate(() => { window.__qaPickerMode = 'opfs' })

      // Vincular carpeta.
      await clearNotice(page)
      await page.click('#connectFolder')
      await page.waitForFunction(() => document.querySelector('#connectFolder span').textContent.includes('vinculada'))
      equal('copia: aviso tras vincular', await runtime.notice(), 'Copia local en datos-openbook.')
      let backup = await waitForBackup(page, (snapshot, catalog) => catalog.books?.length === 2 && snapshot.keys.filter(key => key.endsWith('.pdf')).length === 2 && snapshot.keys.includes(`${c2.id}.json`), 'catálogo con dos PDF y apuntes')
      check('copia: claves esperadas en datos-openbook', backup.keys.every(key => ['biblioteca.json', `${c1.id}.pdf`, `${c2.id}.pdf`, `${c2.id}.json`].includes(key)), JSON.stringify(backup.keys))
      const backupCatalog = JSON.parse(backup.entries['biblioteca.json'].text)
      equal('copia: estantes en biblioteca.json', backupCatalog.shelves, ['Leyendo', 'Por leer', 'Leídos', 'Favoritos'])
      equal('copia: ids y orden en biblioteca.json', backupCatalog.books.map(book => book.id), [c1.id, c2.id])
      const backupC1 = backupCatalog.books.find(book => book.id === c1.id)
      const backupC2 = backupCatalog.books.find(book => book.id === c2.id)
      check('copia: metadatos y portada PNG en biblioteca.json', backupC1?.title === 'Ciudades copia' && backupC1?.author === 'Autora copia' && backupC1?.shelf === 'Favoritos' && backupC1?.category === 'Viajes' && backupC1?.pose === 'face' && backupC1?.height === 90 && backupC1?.custom === true && backupC1?.cover === png.dataUrl, JSON.stringify({ title: backupC1?.title, height: backupC1?.height, custom: backupC1?.custom }))
      check('copia: metadatos del segundo libro en biblioteca.json', backupC2?.title === 'Escaneo copia' && backupC2?.author === 'B. Copia' && backupC2?.shelf === 'Por leer' && backupC2?.category === 'Ensayos' && backupC2?.pose === 'spine' && backupC2?.height === 80 && backupC2?.hasPdf === true)
      check('copia: PDFs idénticos a los originales', backup.entries[`${c1.id}.pdf`]?.digest === FIXTURE_HASH.cities && backup.entries[`${c1.id}.pdf`]?.size === FIXTURE_SIZE.cities && backup.entries[`${c2.id}.pdf`]?.digest === FIXTURE_HASH.scan && backup.entries[`${c2.id}.pdf`]?.size === FIXTURE_SIZE.scan)
      const backupNote = JSON.parse(backup.entries[`${c2.id}.json`].text)
      check('copia: apuntes en JSON', Array.isArray(backupNote.bookmarks) && backupNote.bookmarks.includes(1) && backupNote.sideNotes === 'Nota de copia QA')
      await page.screenshot({ path: path.join(EVIDENCE_DIR, '13-copia-escritorio.png') })

      // Los cambios posteriores se sincronizan sin reescribir los PDF.
      const pdfDigestsBefore = [backup.entries[`${c1.id}.pdf`].digest, backup.entries[`${c2.id}.pdf`].digest]
      await openEditorForVolume(page, await volumeLocator(page, 'Ciudades copia', 'Autora copia', 'Favoritos'))
      await page.fill('#title', 'Ciudades copia editada')
      await page.click('#save')
      await page.waitForFunction(() => !document.querySelector('#editor').open)
      await waitBooks(page, 2)
      backup = await waitForBackup(page, (_snapshot, catalog) => catalog.books?.find(book => book.id === c1.id)?.title === 'Ciudades copia editada', 'título sincronizado')
      check('copia: edición sincronizada conserva PDF y apuntes', backup.entries[`${c1.id}.pdf`]?.digest === pdfDigestsBefore[0] && backup.entries[`${c2.id}.pdf`]?.digest === pdfDigestsBefore[1] && JSON.parse(backup.entries[`${c2.id}.json`].text).sideNotes === 'Nota de copia QA')

      // Reconexión automática al recargar con el mismo perfil.
      runtime.clearDialogs()
      await reloadApp(runtime)
      await waitBooks(page, 2)
      await page.waitForFunction(() => document.querySelector('#connectFolder span').textContent.includes('vinculada'), null, { timeout: 8000 })
      check('copia: reconecta al recargar sin diálogos', runtime.dialogs.length === 0, JSON.stringify(runtime.dialogs))
      equal('copia: libros tras reconectar', await page.locator('#library .volume').count(), 2)

      // Limpiar datos locales y restaurar desde la carpeta.
      await clearLocalData(page)
      await reloadApp(runtime)
      await waitBooks(page, 0)
      equal('restauración: tema vuelve a 4 sin datos locales', await page.getAttribute('body', 'data-theme'), '4')
      equal('restauración: botón vuelve a Vincular carpeta', (await page.locator('#connectFolder span').innerText()).trim(), 'Vincular carpeta')

      runtime.confirm = 'dismiss'
      runtime.clearDialogs()
      await clearNotice(page)
      await page.click('#connectFolder')
      await poll(() => runtime.dialogs.some(dialog => dialog.type === 'confirm'), { timeout: 4000 })
      equal('restauración: confirmación con recuento', runtime.dialogs.find(dialog => dialog.type === 'confirm'), { type: 'confirm', message: '¿Restaurar los 2 libros y sus apuntes desde esta carpeta?' })
      await sleep(250)
      equal('restauración: cancelar no restaura libros', await page.locator('#library .volume').count(), 0)
      equal('restauración: cancelar no cambia el botón', (await page.locator('#connectFolder span').innerText()).trim(), 'Vincular carpeta')
      check('restauración: cancelar conserva la copia', (await opfsSnapshot(page))?.entries['biblioteca.json'] && JSON.parse((await opfsSnapshot(page)).entries['biblioteca.json'].text).books.length === 2)
      runtime.confirm = 'accept'

      runtime.clearDialogs()
      await clearNotice(page)
      await page.click('#connectFolder')
      await page.waitForFunction(() => document.querySelector('#connectFolder span').textContent.includes('vinculada'), null, { timeout: 10000 })
      await waitBooks(page, 2)
      equal('restauración: aviso final', await runtime.notice(), 'Copia local en datos-openbook.')
      check('restauración: confirmación aceptada', runtime.dialogs.some(dialog => dialog.type === 'confirm' && dialog.message === '¿Restaurar los 2 libros y sus apuntes desde esta carpeta?'))
      state = await getState(page)
      equal('restauración: estantes restaurados', state.shelves, ['Leyendo', 'Por leer', 'Leídos', 'Favoritos'])
      equal('restauración: ids y orden restaurados', state.books.map(book => book.id), [c1.id, c2.id])
      const r1 = findBook(state, book => book.id === c1.id)
      const r2 = findBook(state, book => book.id === c2.id)
      checkBook('Restauración libro 1', r1, { title: 'Ciudades copia editada', author: 'Autora copia', shelf: 'Favoritos', category: 'Viajes', pose: 'face', height: 90, custom: true, coverKind: 'png', hasPdf: true })
      checkBook('Restauración libro 2', r2, { title: 'Escaneo copia', author: 'B. Copia', shelf: 'Por leer', category: 'Ensayos', pose: 'spine', height: 80, custom: false, coverKind: 'jpeg', hasPdf: true })
      check('restauración: portada PNG restaurada exacta', r1.coverFull === png.dataUrl)
      check('restauración: PDFs restaurados íntegros', state.files[c1.id]?.digest === FIXTURE_HASH.cities && state.files[c1.id]?.size === FIXTURE_SIZE.cities && state.files[c2.id]?.digest === FIXTURE_HASH.scan && state.files[c2.id]?.size === FIXTURE_SIZE.scan)
      check('restauración: apuntes restaurados', Array.isArray(r2 && state.notes[c2.id]?.bookmarks) && state.notes[c2.id].bookmarks.includes(1) && state.notes[c2.id].sideNotes === 'Nota de copia QA', JSON.stringify(state.notes[c2.id]))
      equal('restauración: contadores de navegación', await navLabels(page), ['Todos los libros:2*', 'Leyendo:0', 'Por leer:1', 'Leídos:0', 'Favoritos:1', 'Viajes:1', 'Ensayos:1'])
      const restoredCover = await volumeLocator(page, 'Ciudades copia editada', 'Autora copia', 'Favoritos')
      check('restauración: miniatura personalizada visible', await restoredCover.locator('img').evaluate(image => image.complete && image.naturalWidth === 240))
      await page.screenshot({ path: path.join(EVIDENCE_DIR, '14-copia-restaurada.png') })

      // Abrir el PDF restaurado en el lector.
      await openStudioAndWait(runtime, await volumeLocator(page, 'Escaneo copia', 'B. Copia', 'Por leer'))
      check('restauración: el PDF restaurado abre en el editor de notas', await page.locator('#studio').evaluate(element => !element.hidden))
      await page.click('#snBack')
      await page.waitForFunction(() => document.querySelector('#studio').hidden)

      // Borrar un libro restaurado actualiza el catálogo; los archivos antiguos permanecen.
      runtime.confirm = 'accept'
      await openEditorForVolume(page, await volumeLocator(page, 'Escaneo copia', 'B. Copia', 'Por leer'))
      await page.click('#remove')
      await page.waitForFunction(() => !document.querySelector('#editor').open)
      await waitBooks(page, 1)
      backup = await waitForBackup(page, (_snapshot, catalog) => Array.isArray(catalog.books) && catalog.books.length === 1 && catalog.books[0].id === c1.id, 'catálogo con un libro tras borrar')
      check('copia: borrado sincroniza biblioteca.json', backup.keys.includes('biblioteca.json') && JSON.parse(backup.entries['biblioteca.json'].text).books.length === 1)
      check('copia: archivos antiguos no se borran de la carpeta', backup.keys.includes(`${c2.id}.pdf`) && backup.keys.includes(`${c2.id}.json`) && backup.entries[`${c2.id}.pdf`].digest === FIXTURE_HASH.scan && backup.keys.includes(`${c1.id}.pdf`), JSON.stringify(backup.keys))
      state = await getState(page)
      check('copia: borrado local elimina solo el libro elegido', state.books.length === 1 && state.books[0].id === c1.id && state.files[c2.id] == null && !!state.files[c1.id])
      checkRuntimeHealthy(runtime, 'Copia', new URL(baseUrl).origin)
    } finally {
      await context.close().catch(() => {})
    }
  })
}

async function suiteCopiaMismatch(baseUrl) {
  await group('Copia: rechazo de una colección distinta', async () => {
    const context = await launch('copia-distinta', { init: pickerStub, viewport: { width: 1280, height: 800 } })
    try {
      const runtime = await attachRuntime(context)
      const { page } = runtime
      await openApp(runtime, baseUrl)
      await prepareOpfs(page, {
        'biblioteca.json': { text: JSON.stringify({ shelves: ['Leyendo'], books: [{ id: 'otro-1', title: 'Otra colección', author: '', shelf: 'Leyendo', category: 'General', pose: 'face', height: 95, hasPdf: true }] }) },
        'otro-1.pdf': { b64: CITIES_B64 }
      })
      await importBook(runtime, { fixture: FIXTURES.cities, title: 'Libro local', category: 'General', expectedCount: 1 })
      runtime.clearDialogs()
      await clearNotice(page)
      await page.click('#connectFolder')
      const notice = await runtime.notice()
      equal('colección distinta: aviso claro', notice, 'Esta carpeta contiene otra colección. Elige una carpeta diferente para conservar ambas.')
      equal('colección distinta: botón sin vincular', (await page.locator('#connectFolder span').innerText()).trim(), 'Vincular carpeta')
      check('colección distinta: no pide confirmación', !runtime.dialogs.some(dialog => dialog.type === 'confirm'), JSON.stringify(runtime.dialogs))
      const state = await getState(page)
      check('colección distinta: biblioteca local intacta', state.books.length === 1 && state.books[0].title === 'Libro local' && state.files[state.books[0].id]?.digest === FIXTURE_HASH.cities)
      const backup = await opfsSnapshot(page)
      const backupCatalog = JSON.parse(backup.entries['biblioteca.json'].text)
      check('colección distinta: copia ajena intacta', backupCatalog.books.length === 1 && backupCatalog.books[0].id === 'otro-1' && backupCatalog.books[0].title === 'Otra colección' && backup.entries['otro-1.pdf']?.digest === FIXTURE_HASH.cities, JSON.stringify(backup.keys))
      checkRuntimeHealthy(runtime, 'Colección distinta', new URL(baseUrl).origin)
    } finally {
      await context.close().catch(() => {})
    }
  })
}

async function suiteCopiaInvalida(baseUrl) {
  await group('Copia: entradas no válidas, tolerancia y normalización segura', async () => {
    const context = await launch('copia-invalida', { init: pickerStub, viewport: { width: 1280, height: 800 } })
    try {
      const runtime = await attachRuntime(context)
      const { page } = runtime
      await openApp(runtime, baseUrl)
      const validCatalog = {
        shelves: ['Leyendo'],
        books: [{ id: 'libro-1', title: 'Libro de copia', author: '', shelf: 'Leyendo', category: 'General', pose: 'face', height: 95, hasPdf: true }]
      }

      const attempt = async (name, files, expectedNotice, options = {}) => {
        await prepareOpfs(page, files)
        await clearNotice(page)
        runtime.clearDialogs()
        await page.click('#connectFolder')
        const notice = await runtime.notice()
        await page.waitForTimeout(160)
        equal(`${name}: aviso`, notice, expectedNotice)
        equal(`${name}: botón sigue en Vincular carpeta`, (await page.locator('#connectFolder span').innerText()).trim(), 'Vincular carpeta')
        const state = await getState(page)
        check(`${name}: no restaura nada ni deja datos parciales`, state.books.length === 0 && state.keys.length === 0, JSON.stringify({ books: state.books.length, keys: state.keys }))
        check(`${name}: sin error no controlado`, runtime.errors.length === 0, runtime.errors.join(' | '))
        if (options.unchanged) {
          const snapshot = await opfsSnapshot(page)
          for (const [file, content] of Object.entries(files)) {
            if (content.text !== undefined) {
              const expectedDigest = sha256(Buffer.from(content.text, 'utf8'))
              const same = file.endsWith('.json') ? snapshot.entries[file]?.text === content.text : snapshot.entries[file]?.digest === expectedDigest
              check(`${name}: no sobrescribe ${file}`, same)
            } else {
              check(`${name}: conserva ${file}`, snapshot.entries[file]?.digest === sha256(Buffer.from(content.b64, 'base64')))
            }
          }
        }
      }

      await attempt('JSON de catálogo corrupto', { 'biblioteca.json': { text: '{esto no es json' } }, 'La copia biblioteca.json no es válida.', { unchanged: true })
      await attempt('PDF ausente', { 'biblioteca.json': { text: JSON.stringify(validCatalog) } }, 'Falta el PDF de uno de los libros de la copia.', { unchanged: true })
      await attempt('PDF falso', { 'biblioteca.json': { text: JSON.stringify(validCatalog) }, 'libro-1.pdf': { text: 'hola, no soy un PDF' } }, 'El archivo de respaldo no es un PDF.', { unchanged: true })
      await attempt('posición inválida', { 'biblioteca.json': { text: JSON.stringify({ shelves: ['Leyendo'], books: [{ ...validCatalog.books[0], pose: 'volando' }] }) }, 'libro-1.pdf': { b64: CITIES_B64 } }, 'Catálogo no válido.')
      await attempt('estante inexistente', { 'biblioteca.json': { text: JSON.stringify({ shelves: ['Leyendo'], books: [{ ...validCatalog.books[0], shelf: 'Otro' }] }) }, 'libro-1.pdf': { b64: CITIES_B64 } }, 'Catálogo no válido.')
      await attempt('estantes con tipo inválido', { 'biblioteca.json': { text: JSON.stringify({ shelves: ['Leyendo', 7], books: [validCatalog.books[0]] }) }, 'libro-1.pdf': { b64: CITIES_B64 } }, 'Estantes no válidos.')
      await attempt('estante vacío', { 'biblioteca.json': { text: JSON.stringify({ shelves: ['   '], books: [validCatalog.books[0]] }) }, 'libro-1.pdf': { b64: CITIES_B64 } }, 'Estantes no válidos.')
      await attempt('books nulo', { 'biblioteca.json': { text: JSON.stringify({ shelves: ['Leyendo'], books: null }) } }, 'Catálogo no válido.', { unchanged: true })
      await attempt('id de libro inválido', { 'biblioteca.json': { text: JSON.stringify({ shelves: ['Leyendo'], books: [{ ...validCatalog.books[0], id: '../malo' }] }) } }, 'Catálogo no válido.')
      await attempt('apuntes con JSON corrupto', { 'biblioteca.json': { text: JSON.stringify(validCatalog) }, 'libro-1.pdf': { b64: CITIES_B64 }, 'libro-1.json': { text: '{mal' } }, 'Los apuntes de respaldo no son válidos.', { unchanged: true })
      await attempt('apuntes con marcadores inválidos', { 'biblioteca.json': { text: JSON.stringify(validCatalog) }, 'libro-1.pdf': { b64: CITIES_B64 }, 'libro-1.json': { text: JSON.stringify({ bookmarks: 'no' }) } }, 'Marcadores no válidos.', { unchanged: true })
      await attempt('apuntes sin lista de marcadores', { 'biblioteca.json': { text: JSON.stringify(validCatalog) }, 'libro-1.pdf': { b64: CITIES_B64 }, 'libro-1.json': { text: JSON.stringify({ sideNotes: 'x' }) } }, 'Marcadores no válidos.')
      await attempt('tamaño de PDF imposible', { 'biblioteca.json': { text: JSON.stringify(validCatalog) }, 'libro-1.pdf': { text: '' } }, 'El archivo de respaldo no es un PDF válido.', { unchanged: true })

      // Último caso: catálogo con datos peligrosos que deben normalizarse, no ejecutarse.
      await prepareOpfs(page, {
        'biblioteca.json': {
          text: JSON.stringify({
            shelves: ['Leyendo', 'Leyendo', '  Otra  '],
            books: [{
              id: 'saneado-1', title: 'Cubierta saneada', author: '<script>alerta</script>', shelf: 'Leyendo', category: 'General',
              pose: 'face', height: 250, hasPdf: true, cover: 'javascript:alert(1)', extra: 'no debe persistir', progress: 140
            }]
          })
        },
        'saneado-1.pdf': { b64: CITIES_B64 }
      })
      await clearNotice(page)
      runtime.clearDialogs()
      await page.click('#connectFolder')
      await page.waitForFunction(() => document.querySelector('#connectFolder span').textContent.includes('vinculada'), null, { timeout: 10000 })
      await waitBooks(page, 1)
      equal('normalización: aviso de copia', await runtime.notice(), 'Copia local en datos-openbook.')
      check('normalización: solo confirmación, sin alertas', runtime.dialogs.every(dialog => dialog.type === 'confirm'), JSON.stringify(runtime.dialogs))
      const state = await getState(page)
      equal('normalización: estantes duplicados y con espacios se normalizan', state.shelves, ['Leyendo', 'Otra'])
      const saneado = state.books[0]
      checkBook('Normalización segura', saneado, { title: 'Cubierta saneada', author: '<script>alerta</script>', shelf: 'Leyendo', category: 'General', pose: 'face', height: 100, progress: 100, coverKind: null, hasPdf: true })
      check('normalización: portada inválida descartada y PDF conservado', saneado.coverFull === '' && state.files[saneado.id]?.digest === FIXTURE_HASH.cities)
      check('normalización: campo extra no persistido', !('extra' in saneado))
      const volume = await volumeLocator(page, 'Cubierta saneada', '<script>alerta</script>')
      check('normalización: volumen sin portada usa estilo plano', /(^|\s)plain(\s|$)/.test((await volume.getAttribute('class')) || '') && await volume.locator('img').count() === 0, await volume.getAttribute('class'))
      equal('normalización: autor mostrado como texto literal', (await volume.locator(':scope > small').innerText()).trim(), '<script>alerta</script>')
      equal('normalización: sin scripts inyectados', await page.locator('#library script').count(), 0)
      await page.waitForTimeout(250)
      const rewritten = await opfsSnapshot(page)
      const rewrittenBook = JSON.parse(rewritten.entries['biblioteca.json'].text).books[0]
      const rewrittenCatalog = JSON.parse(rewritten.entries['biblioteca.json'].text)
      check('normalización: copia reescrita con datos seguros', rewrittenBook.height === 100 && rewrittenBook.progress === 100 && !('cover' in rewrittenBook) && !('extra' in rewrittenBook) && JSON.stringify(rewrittenCatalog.shelves) === JSON.stringify(['Leyendo', 'Otra']), JSON.stringify(rewrittenBook))
      checkRuntimeHealthy(runtime, 'Copia inválida', new URL(baseUrl).origin)
    } finally {
      await context.close().catch(() => {})
    }
  })
}

// =====================================================================================
// Ejecución
// =====================================================================================

async function main() {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true })
  logSourceInfo()
  let staticServer = null
  try {
    await suitePrincipal()
    await suiteTactil()
    staticServer = await startStaticServer()
    await suiteCopia(staticServer.url)
    await suiteCopiaMismatch(staticServer.url)
    await suiteCopiaInvalida(staticServer.url)
  } finally {
    if (staticServer) await new Promise(resolve => staticServer.server.close(resolve))
  }

  report.finishedAt = new Date().toISOString()
  report.sourceAtEnd = sourceHashes()
  report.changedDuringRun = Object.keys(report.sourceAtStart).filter(file => report.sourceAtStart[file] !== report.sourceAtEnd[file])

  const passedGroups = report.groups.filter(item => item.failures === 0).length
  console.log('\n================ RESUMEN ================')
  for (const item of report.groups) console.log(`${item.failures === 0 ? '✓' : '✗'} ${item.name}: ${item.checks - item.failures}/${item.checks} comprobaciones (${(item.ms / 1000).toFixed(1)} s)`)
  console.log(`Comprobaciones: ${report.checks} · Grupos: ${passedGroups}/${report.groups.length} sin fallos · Fallos: ${report.failures.length}`)
  if (report.observations.length) {
    console.log('\nObservaciones no bloqueantes:')
    for (const text of report.observations) console.log(`- ${text}`)
  }
  if (report.failures.length) {
    console.log('\nFallos:')
    for (const failure of report.failures) console.log(`- [${failure.group}] ${failure.name}${failure.detail ? ` — ${failure.detail}` : ''}`)
  }
  if (report.changedDuringRun.length) console.log(`\nAVISO: cambiaron archivos durante la ejecución: ${report.changedDuringRun.join(', ')}. Repite la suite sobre una versión estable.`)
  console.log(`\nEvidencias y last-report.json: ${EVIDENCE_DIR}`)
  fs.writeFileSync(path.join(EVIDENCE_DIR, 'last-report.json'), JSON.stringify(report, null, 2), 'utf8')

  try { fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }) } catch {}
  process.exitCode = report.failures.length ? 1 : 0
}

main().catch(error => {
  console.error(error)
  try { fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }) } catch {}
  process.exit(1)
})
