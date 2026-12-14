#!/usr/bin/env node
/*
 * Prueba breve y reproducible: al cambiar a Bilingüe con la narración pausada,
 * la guía de lectura debe recolocarse sobre la copia traducida en cuanto
 * termina de cargarse la copia original (sin esperar a un boundary de voz).
 *
 * Usa el fixture sintético tests/fixtures/Cities.pdf (se genera si falta).
 * No usa rutas personales ni red externa.
 *
 * Uso desde la raíz de OpenBook:
 *   node tests/reading-guide.cjs
 *   node tests/reading-guide.cjs --headed
 *
 * Requiere playwright-core instalado en tests/, en la resolución normal de
 * Node o indicado con OPENBOOK_PLAYWRIGHT.
 */
'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

function loadPlaywright() {
  const candidates = [
    process.env.OPENBOOK_PLAYWRIGHT ? path.resolve(process.env.OPENBOOK_PLAYWRIGHT) : null,
    path.join(__dirname, 'node_modules', 'playwright-core'),
    'playwright-core'
  ].filter(Boolean)
  for (const candidate of candidates) {
    try { return require(candidate) } catch {}
  }
  throw new Error('No se encontró playwright-core. Ejecuta "npm install" en tests/ o define OPENBOOK_PLAYWRIGHT.')
}

const CHANNEL = process.env.OPENBOOK_CHANNEL || 'chrome'
const HEADED = process.argv.includes('--headed')
const FIXTURE_DIR = process.env.OPENBOOK_TEST_DIR ? path.resolve(process.env.OPENBOOK_TEST_DIR) : path.join(__dirname, 'fixtures')
const CITIES = path.join(FIXTURE_DIR, 'Cities.pdf')
const ROOT = path.resolve(__dirname, '..')
const APP_URL = pathToFileURL(path.join(ROOT, 'index.html')).href

function removeDir(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }) } catch {}
}

;(async () => {
  if (!fs.existsSync(CITIES)) {
    require('./make-fixtures.cjs').writeFixtures(FIXTURE_DIR, { overwrite: false })
  }
  const { chromium } = loadPlaywright()
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'openbook-reading-guide-'))
  const context = await chromium.launchPersistentContext(profile, {
    channel: CHANNEL,
    headless: !HEADED,
    viewport: { width: 1440, height: 900 },
    locale: 'es-ES'
  })
  const page = context.pages()[0] || await context.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('dialog', dialog => dialog.accept().catch(() => {}))
  const checks = []
  const check = (name, ok, detail = '') => {
    checks.push({ name, ok: !!ok })
    console.log(`${ok ? 'OK   ' : 'FALLO'} ${name}${detail ? ' · ' + detail : ''}`)
  }

  try {
    await page.goto(APP_URL, { waitUntil: 'load' })
    await page.waitForFunction(() => typeof db !== 'undefined' && !!db && !!document.querySelector('#connectFolder').onclick)
    await page.click('#add')
    await page.waitForSelector('#editor[open]')
    await page.setInputFiles('#pdf', CITIES)
    await page.waitForFunction(() => document.querySelector('#coverStatus').textContent.startsWith('Primera página'))
    await page.click('#save')
    await page.waitForFunction(() => !document.querySelector('#editor').open)
    await page.waitForSelector('.volume')
    await page.click('.volume')
    await page.waitForSelector('#snListen:enabled')
    await context.setOffline(true)

    await page.evaluate(() => {
      window.__qaSpeech = { boundaries: 0 }
      const synth = speechSynthesis
      const speak = synth.speak.bind(synth)
      synth.speak = utterance => {
        utterance.volume = 0
        utterance.addEventListener('boundary', () => { window.__qaSpeech.boundaries++ })
        speak(utterance)
      }
    })

    await page.click('#snTranslate')
    await page.click('#snListen')
    await page.waitForSelector('[data-page="1"] .sn-translation .read-box', { timeout: 20000 })
    // Con voz del dispositivo aparece además .read-word; con voz local solo hay recuadros.
    await page.waitForSelector('[data-page="1"] .sn-translation .read-word', { timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(650)
    await page.click('#readPause')
    await page.waitForFunction(() => document.querySelector('#readPause')?.getAttribute('aria-label') === 'Continuar')
    await page.waitForTimeout(900)
    const before = await page.evaluate(() => window.__qaSpeech.boundaries)

    await page.click('#snBilingual')
    await page.waitForFunction(() => {
      const sheet = document.querySelector('[data-page="1"] .sn-translation')
      const original = sheet && sheet.querySelector('.sn-original-copy')
      return !!(sheet && original && original.textContent.trim())
    })
    await page.waitForTimeout(300)

    const state = await page.evaluate(() => {
      const sheet = document.querySelector('[data-page="1"] .sn-translation')
      const original = sheet.querySelector('.sn-original-copy')
      const copy = sheet.querySelector('.sn-translated-copy')
      const lines = [...copy.getClientRects()].map(rect => ({
        left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom
      }))
      const insideTranslatedLine = rect => {
        const x = rect.left + rect.width / 2
        const y = rect.top + rect.height / 2
        return lines.some(line => x >= line.left - 3 && x <= line.right + 3 && y >= line.top - 3 && y <= line.bottom + 3)
      }
      const guide = selector => [...sheet.querySelectorAll(selector)].map(element => {
        const rect = element.getBoundingClientRect()
        return {
          x: Math.round(rect.left), y: Math.round(rect.top),
          w: Math.round(rect.width), h: Math.round(rect.height),
          inTranslatedLine: insideTranslatedLine(rect)
        }
      })
      const words = [...sheet.querySelectorAll('.read-word')]
      const wordHits = words.map(element => {
        const rect = element.getBoundingClientRect()
        const range = document.caretRangeFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
        const parent = range && range.startContainer && range.startContainer.parentElement
        return !!(parent && parent.closest('.sn-translated-copy'))
      })
      return {
        view: sheet.dataset.view,
        originalLen: original.textContent.trim().length,
        boxes: guide('.read-box'),
        words: guide('.read-word'),
        wordHits,
        boundaries: window.__qaSpeech.boundaries
      }
    })
    const pauseLabel = await page.getAttribute('#readPause', 'aria-label')

    check('vista Bilingüe con copia original cargada', state.view === 'bilingual' && state.originalLen > 0, `orig=${state.originalLen}`)
    check('narración pausada', pauseLabel === 'Continuar', `aria-label=${pauseLabel}`)
    check('sin boundaries durante la pausa y el cambio', state.boundaries === before, `antes=${before}, después=${state.boundaries}`)
    check('recuadros del fragmento sobre la copia traducida', state.boxes.length > 0 && state.boxes.every(box => box.inTranslatedLine), JSON.stringify(state.boxes))
    if (state.words.length) {
      check('palabra activa sobre la copia traducida', state.words.every(word => word.inTranslatedLine) && state.wordHits.every(Boolean), JSON.stringify({ words: state.words, hits: state.wordHits }))
    } else {
      check('sin palabra fija (voz local sin boundary): solo recuadros', true, 'no hay .read-word')
    }
    check('sin errores de página o consola', errors.length === 0, errors.join(' | ').slice(0, 240))
  } catch (error) {
    check('ejecución completa', false, error && error.message ? error.message : String(error))
  } finally {
    await context.close().catch(() => {})
    removeDir(profile)
  }

  const failed = checks.filter(item => !item.ok)
  console.log(`${checks.length - failed.length}/${checks.length} comprobaciones correctas`)
  process.exit(failed.length ? 1 : 0)
})()
