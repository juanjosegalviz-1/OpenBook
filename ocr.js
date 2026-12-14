/*!
 * OpenBook · OCR local con Tesseract.js (inglés y español)
 * Script clásico, sin módulos, pensado para abrir index.html con doble clic (file://).
 *
 * API:
 *   const ocr = window.createOCR({ studio, doc, data, save, notify, refresh })
 *   ocr.open()      muestra el panel
 *   ocr.close()     oculta el panel (si hay OCR en marcha, sigue en segundo plano)
 *   ocr.destroy()   cierra y libera el panel y el motor
 *
 * El motor (Tesseract.js + tesseract.js-core + tessdata_fast) y sus licencias
 * viven en vendor/ocr/. No se descarga nada durante la ejecución.
 */
(function (global) {
  'use strict';

  var VERSION = '1.0.0';
  var TARGET_LONG_SIDE = 2300;
  var MAX_PIXELS = 8500000;
  var MIN_SCALE = 1.4;
  var MAX_SCALE = 3.4;
  var CORE_FILES = {
    simd: 'core/tesseract-core-simd-lstm.wasm.js',
    fallback: 'core/tesseract-core-lstm.wasm.js'
  };
  var LANGUAGE_NAMES = { eng: 'inglés', spa: 'español' };

  var BASE = (function () {
    try {
      var current = document.currentScript;
      if (current && current.src) return new URL('vendor/ocr/', current.src).href;
    } catch (ignored) {}
    try {
      return new URL('vendor/ocr/', document.baseURI).href;
    } catch (ignored) {
      return 'vendor/ocr/';
    }
  })();

  var scriptCache = Object.create(null);
  var coreSources = Object.create(null);
  var preferFallbackCore = false;
  var languageCache = Object.create(null);
  var activePanel = null;
  var instanceSequence = 0;
  var runSequence = 0;

  function cancelledError() {
    var error = new Error('OCR cancelado');
    error.name = 'OCRCancelled';
    return error;
  }

  function isCancelled(error) {
    return !!error && (error.name === 'OCRCancelled' || error.name === 'RenderingCancelledException');
  }

  function loadScriptAsset(url) {
    if (scriptCache[url]) return scriptCache[url];
    var promise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = url;
      script.async = true;
      script.onload = function () {
        script.remove();
        resolve();
      };
      script.onerror = function () {
        script.remove();
        reject(new Error('No se pudo cargar ' + url.split('/').pop()));
      };
      (document.head || document.documentElement).appendChild(script);
    });
    scriptCache[url] = promise;
    promise.catch(function () {
      if (scriptCache[url] === promise) delete scriptCache[url];
    });
    return promise;
  }

  function loadWorkerSource() {
    if (typeof global.__OpenBookOCRWorkerScript === 'string') {
      return Promise.resolve(global.__OpenBookOCRWorkerScript);
    }
    return loadScriptAsset(BASE + 'worker-source.js').then(function () {
      if (typeof global.__OpenBookOCRWorkerScript !== 'string') {
        throw new Error('El worker OCR empaquetado no está disponible.');
      }
      return global.__OpenBookOCRWorkerScript;
    });
  }

  function loadCore(kind) {
    if (coreSources[kind]) return Promise.resolve(coreSources[kind]);
    return loadScriptAsset(BASE + CORE_FILES[kind]).then(function () {
      if (typeof global.TesseractCore !== 'function') {
        throw new Error('El motor OCR empaquetado no se pudo inicializar.');
      }
      var source = String(global.TesseractCore);
      coreSources[kind] = source;
      return source;
    });
  }

  function decodeBase64(value) {
    var binary = atob(value);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function loadLanguage(code) {
    if (languageCache[code]) return Promise.resolve(languageCache[code]);
    return loadScriptAsset(BASE + 'lang/' + code + '.js').then(function () {
      var encoded = global.__OpenBookOCRLangs && global.__OpenBookOCRLangs[code];
      if (typeof encoded !== 'string' || !encoded) {
        throw new Error('Faltan los datos de idioma «' + code + '».');
      }
      var bytes = decodeBase64(encoded);
      languageCache[code] = bytes;
      return bytes;
    });
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, Number(value) || 0));
  }

  function roundCoord(value) {
    return Math.round(value * 10000) / 10000;
  }

  function distance(a, b) {
    return Math.hypot(b.x - a.x, b.y - a.y);
  }

  function pdfPoint(viewport, x, y) {
    if (viewport && typeof viewport.convertToPdfPoint === 'function') {
      var point = viewport.convertToPdfPoint(x, y);
      return { x: point[0], y: point[1] };
    }
    // Respaldo para versiones de PDF.js sin convertToPdfPoint.
    var m = viewport.transform;
    var det = m[0] * m[3] - m[1] * m[2];
    if (!det) return { x: x, y: y };
    var px = x - m[4];
    var py = y - m[5];
    return {
      x: (m[3] * px - m[2] * py) / det,
      y: (-m[1] * px + m[0] * py) / det
    };
  }

  function buildTextContent(result, viewport, language) {
    var items = [];
    var styleName = 'ocr0';
    var styles = {
      ocr0: { fontFamily: 'sans-serif', ascent: 0.8, descent: -0.2, vertical: false }
    };
    var blocks = (result && result.blocks) || [];
    var textLanguage = language.indexOf('spa') !== -1 ? 'es' : 'en';

    for (var b = 0; b < blocks.length; b++) {
      var block = blocks[b];
      if (!block || !block.paragraphs) continue;
      for (var p = 0; p < block.paragraphs.length; p++) {
        var paragraph = block.paragraphs[p];
        if (!paragraph || !paragraph.lines) continue;
        for (var l = 0; l < paragraph.lines.length; l++) {
          var line = paragraph.lines[l];
          if (!line || !line.bbox) continue;
          var words = (line.words || []).filter(function (word) {
            return word && word.bbox && word.text && String(word.text).trim();
          });
          if (!words.length) continue;

          var lineHeight = Math.max(1, Number(line.bbox.y1) - Number(line.bbox.y0));
          var baseline = line.baseline && isFinite(Number(line.baseline.y0))
            ? Number(line.baseline.y0)
            : Number(line.bbox.y1) - lineHeight * 0.2;

          for (var w = 0; w < words.length; w++) {
            var word = words[w];
            var box = word.bbox;
            var x0 = Number(box.x0);
            var x1 = Number(box.x1);
            var y0 = Number(box.y0);
            var y1 = Number(box.y1);
            if (![x0, x1, y0, y1, baseline].every(isFinite) || x1 <= x0) continue;

            var start = pdfPoint(viewport, x0, baseline);
            var onePixel = pdfPoint(viewport, x0 + 1, baseline);
            var above = pdfPoint(viewport, x0, baseline - lineHeight);
            var end = pdfPoint(viewport, x1, baseline);

            var ux = onePixel.x - start.x;
            var uy = onePixel.y - start.y;
            var unit = Math.hypot(ux, uy);
            if (!unit) continue;
            ux /= unit;
            uy /= unit;
            var fontHeight = distance(start, above);
            var width = distance(start, end);
            if (!isFinite(fontHeight) || fontHeight <= 0 || !isFinite(width)) continue;

            var lastInLine = w === words.length - 1;
            var text = String(word.text).replace(/\s+/g, ' ').trim();
            if (!text) continue;

            items.push({
              str: text,
              dir: 'ltr',
              width: roundCoord(width),
              height: roundCoord(fontHeight),
              transform: [
                roundCoord(ux * fontHeight),
                roundCoord(uy * fontHeight),
                roundCoord(-uy * fontHeight),
                roundCoord(ux * fontHeight),
                roundCoord(start.x),
                roundCoord(start.y)
              ],
              fontName: styleName,
              hasEOL: lastInLine
            });

            // Un hueco real entre palabras conserva los espacios al copiar y
            // evita estirar la palabra anterior para absorber el espacio.
            if (!lastInLine) {
              var nextBox = words[w + 1].bbox;
              var gapStart = pdfPoint(viewport, x1, baseline);
              var gapEnd = pdfPoint(viewport, Math.max(x1, Number(nextBox.x0)), baseline);
              items.push({
                str: ' ',
                dir: 'ltr',
                width: roundCoord(distance(gapStart, gapEnd)),
                height: roundCoord(fontHeight),
                transform: [
                  roundCoord(ux * fontHeight),
                  roundCoord(uy * fontHeight),
                  roundCoord(-uy * fontHeight),
                  roundCoord(ux * fontHeight),
                  roundCoord(gapStart.x),
                  roundCoord(gapStart.y)
                ],
                fontName: styleName,
                hasEOL: false
              });
            }
          }
        }
      }
    }

    return { items: items, styles: styles, lang: textLanguage };
  }

  function spawnEngine(coreSource, workerSource) {
    var boot = 'var _scriptName = self.location.href;\n' +
      'var TesseractCore = (' + coreSource + ');\n' + workerSource;
    var workerUrl = URL.createObjectURL(new Blob([boot], { type: 'application/javascript' }));
    var worker;
    try {
      worker = new Worker(workerUrl);
    } catch (error) {
      URL.revokeObjectURL(workerUrl);
      throw error;
    }

    var pending = Object.create(null);
    var sequence = 0;
    var dead = false;
    var engine = null;

    function rejectAll(message) {
      Object.keys(pending).forEach(function (key) {
        var entry = pending[key];
        delete pending[key];
        try { entry.reject(new Error(message)); } catch (ignored) {}
      });
    }

    function fail(message) {
      if (dead) return;
      dead = true;
      if (engine) engine.dead = true;
      rejectAll(message || 'El motor OCR se detuvo.');
      try { worker.terminate(); } catch (ignored) {}
      try { URL.revokeObjectURL(workerUrl); } catch (ignored) {}
    }

    worker.onmessage = function (event) {
      var message = event.data || {};
      if (message.status === 'progress') {
        var progressEntry = pending[message.action + '|' + message.jobId];
        if (progressEntry && typeof progressEntry.progress === 'function') {
          try { progressEntry.progress(message.data || {}); } catch (ignored) {}
        }
        return;
      }
      var key = message.action + '|' + message.jobId;
      var entry = pending[key];
      if (!entry) return;
      delete pending[key];
      if (message.status === 'resolve') {
        entry.resolve(message.data);
      } else {
        var reason = message.data;
        if (reason && typeof reason.message === 'string') {
          entry.reject(new Error(reason.message));
        } else {
          entry.reject(new Error(String(reason || 'El motor OCR devolvió un error.')));
        }
      }
    };
    worker.onerror = function (event) {
      fail(event && event.message ? event.message : 'El motor OCR no pudo iniciarse.');
    };
    worker.onmessageerror = function () {
      fail('No se pudo comunicar con el motor OCR.');
    };

    engine = {
      dead: false,
      languageSet: new Set(),
      activeLanguage: '',
      terminate: function () {
        if (dead) return;
        dead = true;
        engine.dead = true;
        rejectAll('OCR cancelado');
        try { worker.terminate(); } catch (ignored) {}
        try { URL.revokeObjectURL(workerUrl); } catch (ignored) {}
      },
      call: function (action, payload, onProgress) {
        if (dead) return Promise.reject(new Error('El motor OCR no está disponible.'));
        var jobId = 'j' + (++sequence);
        return new Promise(function (resolve, reject) {
          pending[action + '|' + jobId] = { resolve: resolve, reject: reject, progress: onProgress };
          try {
            worker.postMessage({ workerId: 'openbook-ocr', jobId: jobId, action: action, payload: payload });
          } catch (error) {
            delete pending[action + '|' + jobId];
            reject(error);
          }
        });
      }
    };

    engine.load = function (phase) {
      return engine.call('load', {
        options: { lstmOnly: true, corePath: '', logging: false }
      }, function (progress) {
        if (phase) phase('Cargando motor OCR…', progress && progress.progress);
      });
    };

    engine.prepare = function (codes, phase) {
      engine.dead = dead;
      var missing = codes.filter(function (code) { return !engine.languageSet.has(code); });
      var chain = Promise.resolve();

      if (missing.length) {
        chain = Promise.all(missing.map(loadLanguage)).then(function (assets) {
          if (phase) phase('Cargando idioma…', 0);
          return engine.call('loadLanguage', {
            langs: missing.map(function (code, index) {
              return { code: code, data: assets[index] };
            }),
            options: {
              langPath: '',
              dataPath: '',
              cachePath: '',
              cacheMethod: 'none',
              gzip: true,
              lstmOnly: true
            }
          }, function (progress) {
            if (phase) phase('Cargando idioma…', progress && progress.progress);
          }).then(function () {
            missing.forEach(function (code) { engine.languageSet.add(code); });
          });
        });
      }

      var languageKey = codes.join('+');
      return chain.then(function () {
        if (engine.activeLanguage === languageKey) return;
        if (phase) phase('Preparando reconocimiento…', 0);
        return engine.call('initialize', {
          langs: languageKey,
          oem: 1,
          config: {}
        }, function (progress) {
          if (phase) phase('Preparando reconocimiento…', progress && progress.progress);
        }).then(function () {
          engine.activeLanguage = languageKey;
        });
      });
    };

    engine.recognize = function (image, options, onProgress) {
      return engine.call('recognize', {
        image: image,
        options: options || {},
        output: { text: true, blocks: true }
      }, onProgress);
    };

    return engine;
  }

  function createOCR(options) {
    options = options || {};
    var host = options.studio;
    if (typeof host === 'string') host = document.querySelector(host);
    if (!host) host = document.body || document.documentElement;
    var doc = options.doc || null;
    var data = options.data || {};
    var save = typeof options.save === 'function' ? options.save : null;
    var notify = typeof options.notify === 'function' ? options.notify : null;
    var refresh = typeof options.refresh === 'function' ? options.refresh : null;

    var instanceId = ++instanceSequence;
    var panelId = 'openbook-ocr-' + instanceId;
    var destroyed = false;
    var panel = document.createElement('section');
    var style = document.createElement('style');
    var engine = null;
    var run = null;
    var lastFocus = null;

    panel.className = 'openbook-ocr-panel ocr-panel';
    panel.id = panelId;
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Reconocimiento de texto OCR');
    panel.innerHTML =
      '<div class="ob-ocr-head">' +
        '<div class="ob-ocr-title"><strong>Reconocer texto (OCR)</strong>' +
          '<span>Tesseract local · sin conexión</span></div>' +
        '<button type="button" class="ob-ocr-close" data-ocr="close" aria-label="Cerrar el panel OCR">×</button>' +
      '</div>' +
      '<p class="ob-ocr-hint">Convierte las páginas escaneadas en texto seleccionable para leer, subrayar y buscar.</p>' +
      '<div class="ob-ocr-fields">' +
        '<label>Idioma<select data-ocr="lang">' +
          '<option value="spa">Español</option>' +
          '<option value="eng">English</option>' +
          '<option value="spa+eng">Español + English</option>' +
        '</select></label>' +
        '<label>Páginas<select data-ocr="scope">' +
          '<option value="current">Página actual</option>' +
          '<option value="missing">Todas las páginas sin texto</option>' +
        '</select></label>' +
      '</div>' +
      '<div class="ob-ocr-actions">' +
        '<button type="button" class="ob-ocr-primary" data-ocr="start">Iniciar OCR</button>' +
        '<button type="button" class="ob-ocr-cancel" data-ocr="cancel" hidden>Cancelar</button>' +
      '</div>' +
      '<progress data-ocr="progress" max="100" value="0" aria-label="Progreso del OCR" hidden></progress>' +
      '<div class="ob-ocr-status" data-ocr="status" role="status" aria-live="polite">Listo para reconocer.</div>' +
      '<ol class="ob-ocr-pages" data-ocr="pages" hidden></ol>';

    style.id = panelId + '-style';
    style.textContent =
      '.openbook-ocr-panel{' +
        'position:absolute;right:16px;top:65px;width:min(390px,calc(100% - 32px));' +
        'max-height:calc(100% - 84px);overflow:auto;z-index:16;display:grid;gap:12px;' +
        'padding:18px;background:#fff;color:#162137;border:1px solid #818da644;' +
        'border-radius:18px;box-shadow:0 14px 50px #091d3e40;' +
        'font:13px/1.45 "Segoe UI",system-ui,sans-serif;box-sizing:border-box' +
      '}' +
      '.openbook-ocr-panel[hidden],.openbook-ocr-panel [hidden]{display:none!important}' +
      '#studio.sn-dark .openbook-ocr-panel{background:#232731;color:#eef3ff;color-scheme:dark;border-color:#465066}' +
      '.ob-ocr-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}' +
      '.ob-ocr-title{display:grid;gap:2px}' +
      '.ob-ocr-title strong{font-size:17px;line-height:1.2}' +
      '.ob-ocr-title span{font-size:11px;font-weight:500;opacity:.62;text-transform:uppercase;letter-spacing:.06em}' +
      '.ob-ocr-close{font:inherit;font-size:24px;line-height:1;border:0;background:transparent;color:inherit;' +
        'cursor:pointer;padding:0 4px;border-radius:6px}' +
      '.ob-ocr-close:hover{background:#00000010}#studio.sn-dark .ob-ocr-close:hover{background:#ffffff18}' +
      '.ob-ocr-hint{margin:0;font-size:12px;line-height:1.5;opacity:.78}' +
      '.ob-ocr-fields{display:grid;grid-template-columns:1fr 1fr;gap:10px}' +
      '.ob-ocr-fields label{display:grid;gap:4px;font-size:12px;font-weight:650;min-width:0}' +
      '.ob-ocr-fields select{width:100%;padding:8px;border:1px solid #939dad88;border-radius:8px;' +
        'background:transparent;color:inherit;font:inherit;font-weight:400;box-sizing:border-box}' +
      '.ob-ocr-actions{display:flex;align-items:center;gap:8px}' +
      '.ob-ocr-actions button{flex:1;padding:9px 12px;border-radius:9px;border:1px solid transparent;' +
        'font:inherit;font-weight:650;cursor:pointer}' +
      '.ob-ocr-primary{background:#2563eb;color:#fff}' +
      '.ob-ocr-primary:hover:not(:disabled){background:#1d4ed8}' +
      '.ob-ocr-cancel{background:transparent;color:inherit;border-color:#939dad88!important}' +
      '.ob-ocr-actions button:disabled{opacity:.45;cursor:default}' +
      '.openbook-ocr-panel progress{width:100%;height:9px;accent-color:#2563eb;border:0;border-radius:99px;' +
        'overflow:hidden;background:#dfe5ee}' +
      '.openbook-ocr-panel progress::-webkit-progress-bar{background:#dfe5ee;border-radius:99px}' +
      '.openbook-ocr-panel progress::-webkit-progress-value{background:#2563eb;border-radius:99px}' +
      '#studio.sn-dark .openbook-ocr-panel progress,#studio.sn-dark .openbook-ocr-panel progress::-webkit-progress-bar{background:#3c4558}' +
      '.ob-ocr-status{font-size:12px;line-height:1.5;min-height:18px;opacity:.9}' +
      '.ob-ocr-pages{list-style:none;margin:0;padding:0;display:grid;gap:4px;max-height:150px;' +
        'overflow:auto;font-size:12px}' +
      '.ob-ocr-pages li{display:flex;justify-content:space-between;gap:10px;padding:5px 7px;' +
        'border-radius:7px;background:#f2f5f9}' +
      '#studio.sn-dark .ob-ocr-pages li{background:#1b1f27}' +
      '.ob-ocr-pages li[data-state="running"]{box-shadow:inset 0 0 0 1px #2563eb88}' +
      '.ob-ocr-pages li[data-state="done"] .ob-ocr-page-detail{color:#15803d}' +
      '#studio.sn-dark .ob-ocr-pages li[data-state="done"] .ob-ocr-page-detail{color:#86efac}' +
      '.ob-ocr-pages li[data-state="error"] .ob-ocr-page-detail{color:#b91c1c}' +
      '.ob-ocr-page-name{font-weight:650;white-space:nowrap}' +
      '.ob-ocr-page-detail{text-align:right;opacity:.8;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '@media(max-width:1180px){.openbook-ocr-panel{top:105px;max-height:calc(100% - 120px)}}' +
      '@media(max-width:860px){.openbook-ocr-panel{top:10px;max-height:calc(100% - 20px)}}' +
      '@media(max-width:520px){.ob-ocr-fields{grid-template-columns:1fr}}' +
      '@media print{.openbook-ocr-panel{display:none!important}}';

    var refs = {
      close: panel.querySelector('[data-ocr="close"]'),
      lang: panel.querySelector('[data-ocr="lang"]'),
      scope: panel.querySelector('[data-ocr="scope"]'),
      start: panel.querySelector('[data-ocr="start"]'),
      cancel: panel.querySelector('[data-ocr="cancel"]'),
      progress: panel.querySelector('[data-ocr="progress"]'),
      status: panel.querySelector('[data-ocr="status"]'),
      pages: panel.querySelector('[data-ocr="pages"]')
    };

    function say(message) {
      try {
        if (notify) notify(message);
        else if (typeof global.notify === 'function') global.notify(message);
      } catch (ignored) {}
    }

    function numPages() {
      var total = doc && Number(doc.numPages);
      return isFinite(total) && total > 0 ? total : 0;
    }

    function currentPage() {
      var total = numPages();
      var page = Math.round(Number(data.lastPage) || 1);
      return total ? clamp(page, 1, total) : Math.max(1, page);
    }

    function refreshScopeLabel() {
      var option = refs.scope.options[0];
      if (option) option.textContent = 'Página actual (' + currentPage() + ')';
    }

    function setStatus(message) {
      refs.status.textContent = message;
    }

    function setProgress(value, indeterminate) {
      refs.progress.hidden = false;
      if (indeterminate || value === null || !isFinite(Number(value))) {
        refs.progress.removeAttribute('value');
      } else {
        refs.progress.value = clamp(Number(value), 0, 100);
      }
    }

    function setBusy(busy) {
      refs.start.disabled = !!busy;
      refs.lang.disabled = !!busy;
      refs.scope.disabled = !!busy;
      refs.cancel.hidden = !busy;
      refs.cancel.disabled = false;
    }

    function clearPageList() {
      refs.pages.replaceChildren();
      refs.pages.hidden = true;
    }

    function pageRow(number) {
      var row = refs.pages.querySelector('li[data-page="' + number + '"]');
      if (row) return row;
      row = document.createElement('li');
      row.dataset.page = String(number);
      var name = document.createElement('span');
      name.className = 'ob-ocr-page-name';
      name.textContent = 'Página ' + number;
      var detail = document.createElement('span');
      detail.className = 'ob-ocr-page-detail';
      detail.textContent = 'En espera';
      row.append(name, detail);
      refs.pages.append(row);
      refs.pages.hidden = false;
      return row;
    }

    function updatePageRow(number, state, detail) {
      var row = pageRow(number);
      row.dataset.state = state || '';
      row.querySelector('.ob-ocr-page-detail').textContent = detail || '';
    }

    function stopEngine() {
      if (!engine) return;
      var current = engine;
      engine = null;
      try { current.terminate(); } catch (ignored) {}
    }

    function cancel() {
      if (!run) {
        stopEngine();
        return;
      }
      run.cancelled = true;
      setStatus('Cancelando…');
      refs.cancel.disabled = true;
      if (run.renderTask) {
        try { run.renderTask.cancel(); } catch (ignored) {}
      }
      stopEngine();
    }

    async function findPagesWithoutText(instance) {
      var total = numPages();
      var pages = [];
      setProgress(null, true);
      for (var number = 1; number <= total; number++) {
        if (instance.cancelled) throw cancelledError();
        setStatus('Analizando páginas sin texto… ' + number + ' de ' + total);
        var stored = data.ocr && data.ocr[number];
        if (stored && Array.isArray(stored.items)) continue;
        var page = null;
        try {
          page = await doc.getPage(number);
          var content = await page.getTextContent();
          var hasText = (content.items || []).some(function (item) {
            return item && typeof item.str === 'string' && item.str.trim();
          });
          if (!hasText) pages.push(number);
        } catch (ignored) {
          // Si no se puede leer la capa de texto, conviene intentar OCR.
          pages.push(number);
        } finally {
          try { if (page) page.cleanup(); } catch (ignored) {}
        }
        if (instance.cancelled) throw cancelledError();
        await new Promise(function (resolve) { setTimeout(resolve, 0); });
      }
      return pages;
    }

    function canvasToBlob(canvas) {
      return new Promise(function (resolve, reject) {
        if (!canvas.toBlob) {
          resolve(null);
          return;
        }
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob);
          else reject(new Error('No se pudo preparar la imagen de la página.'));
        }, 'image/png');
      });
    }

    async function renderPageForOCR(instance, number) {
      var page = await doc.getPage(number);
      if (instance.cancelled) {
        try { page.cleanup(); } catch (ignored) {}
        throw cancelledError();
      }
      var canvas = null;
      try {
        var base = page.getViewport({ scale: 1 });
        var longSide = Math.max(base.width, base.height);
        var scale = clamp(TARGET_LONG_SIDE / longSide, MIN_SCALE, MAX_SCALE);
        if (base.width * base.height * scale * scale > MAX_PIXELS) {
          scale = Math.sqrt(MAX_PIXELS / (base.width * base.height));
        }
        var viewport = page.getViewport({ scale: scale });
        canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        var context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('El navegador no pudo preparar el lienzo de OCR.');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        var renderTask = page.render({ canvasContext: context, viewport: viewport });
        instance.renderTask = renderTask;
        await renderTask.promise;
        instance.renderTask = null;
        if (instance.cancelled) throw cancelledError();

        var blob = await canvasToBlob(canvas);
        var bytes;
        if (blob) {
          bytes = new Uint8Array(await blob.arrayBuffer());
        } else {
          var dataUrl = canvas.toDataURL('image/png');
          bytes = decodeBase64(dataUrl.split(',')[1] || '');
        }
        return { bytes: bytes, viewport: viewport, scale: scale };
      } catch (error) {
        if (instance.cancelled && isCancelled(error)) throw cancelledError();
        throw error;
      } finally {
        instance.renderTask = null;
        try { page.cleanup(); } catch (ignored) {}
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      }
    }

    async function ensureEngine(instance, codes, phase) {
      if (engine && !engine.dead) {
        try {
          await engine.prepare(codes, phase);
        } catch (error) {
          stopEngine();
          throw error;
        }
        if (instance.cancelled) throw cancelledError();
        return engine;
      }

      stopEngine();
      var workerSource = await loadWorkerSource();
      if (instance.cancelled) throw cancelledError();

      var coreSource;
      var candidate;
      try {
        if (phase) phase('Preparando motor OCR…', null);
        coreSource = await loadCore(preferFallbackCore ? 'fallback' : 'simd');
        if (instance.cancelled) throw cancelledError();
        candidate = spawnEngine(coreSource, workerSource);
        engine = candidate;
        await candidate.load(phase);
      } catch (error) {
        if (instance.cancelled || isCancelled(error)) {
          stopEngine();
          throw cancelledError();
        }
        stopEngine();
        preferFallbackCore = true;
        if (phase) phase('Cargando motor compatible…', null);
        coreSource = await loadCore('fallback');
        if (instance.cancelled) throw cancelledError();
        candidate = spawnEngine(coreSource, workerSource);
        engine = candidate;
        await candidate.load(phase);
      }

      if (instance.cancelled) {
        stopEngine();
        throw cancelledError();
      }

      try {
        await candidate.prepare(codes, phase);
      } catch (error) {
        stopEngine();
        throw error;
      }
      if (instance.cancelled) {
        stopEngine();
        throw cancelledError();
      }
      return candidate;
    }

    async function persist() {
      if (!save) return;
      var result = await save();
      if (result === false) {
        throw new Error('No se pudieron guardar los datos OCR. Revisa el espacio disponible.');
      }
    }

    async function refreshPage(instance, number) {
      if (!refresh) return;
      try {
        await refresh(number);
      } catch (error) {
        if (!instance.refreshWarned) {
          instance.refreshWarned = true;
          say('OCR guardado. No se pudo refrescar la página; vuelve a abrirla para ver el texto.');
        }
      }
    }

    async function start() {
      if (run || destroyed) return;
      if (!doc || typeof doc.getPage !== 'function' || !numPages()) {
        setStatus('Abre un PDF antes de usar el OCR.');
        say('Abre un PDF antes de usar el OCR.');
        return;
      }
      if (!data || typeof data !== 'object') data = {};
      if (!data.ocr || typeof data.ocr !== 'object') data.ocr = {};

      var instance = {
        cancelled: false,
        renderTask: null,
        refreshWarned: false,
        pages: [],
        index: 0
      };
      run = instance;
      clearPageList();
      setBusy(true);
      setProgress(0);
      setStatus('Preparando OCR…');
      var scope = refs.scope.value;
      var language = refs.lang.value;
      var codes = language.split('+');
      var total = 0;
      var done = 0;

      try {
        var pages;
        if (scope === 'missing') {
          pages = await findPagesWithoutText(instance);
        } else {
          pages = [currentPage()];
        }
        if (instance.cancelled) throw cancelledError();
        if (!pages.length) {
          setProgress(0);
          setStatus('Todas las páginas ya tienen texto u OCR.');
          say('No hay páginas sin texto para reconocer.');
          return;
        }

        instance.pages = pages;
        total = pages.length;
        pages.forEach(function (number) { updatePageRow(number, 'waiting', 'En espera'); });
        setStatus(total === 1 ? 'Preparando la página…' : 'Preparando ' + total + ' páginas…');

        var phase = function (label, fraction) {
          if (run !== instance || instance.cancelled) return;
          if (label === 'Preparando motor OCR…' || label === 'Cargando motor compatible…') {
            setStatus(label);
            setProgress(null, true);
          } else if (label === 'Cargando idioma…' || label === 'Preparando reconocimiento…') {
            setStatus(label + (fraction != null && isFinite(fraction) ? ' ' + Math.round(fraction * 100) + '%' : '…'));
            setProgress(null, true);
          }
        };

        await ensureEngine(instance, codes, phase);
        if (instance.cancelled) throw cancelledError();

        for (var i = 0; i < pages.length; i++) {
          if (instance.cancelled) break;
          var number = pages[i];
          instance.index = i;
          updatePageRow(number, 'running', 'Preparando…');
          setStatus('Página ' + number + ' de ' + (numPages() || number) + ' · preparando…');
          setProgress(total ? (i / total) * 100 : 0);

          var rendered = await renderPageForOCR(instance, number);
          if (instance.cancelled) throw cancelledError();
          updatePageRow(number, 'running', 'Reconociendo…');

          var pageProgress = 0;
          var result = await engine.recognize(rendered.bytes, {
            user_defined_dpi: String(Math.round(72 * rendered.scale))
          }, function (progress) {
            if (run !== instance || instance.cancelled) return;
            pageProgress = clamp(progress && progress.progress, 0, 1);
            var overall = total ? ((i + pageProgress) / total) * 100 : pageProgress * 100;
            setProgress(overall);
            setStatus('Página ' + number + ' de ' + (numPages() || number) + ' · reconociendo… ' +
              Math.round(pageProgress * 100) + '%');
          });

          if (instance.cancelled) throw cancelledError();
          var content = buildTextContent(result, rendered.viewport, language);
          var wordCount = content.items.filter(function (item) {
            return item.str && item.str.trim();
          }).length;
          if (wordCount) {
            data.ocr[number] = content;
            await refreshPage(instance, number);
            await persist();
          }
          done++;
          updatePageRow(number, 'done', wordCount ? wordCount + ' palabras' : 'Sin texto');
          setProgress(total ? ((i + 1) / total) * 100 : 100);
          setStatus('Página ' + number + ' lista · ' + done + ' de ' + total);
          await new Promise(function (resolve) { setTimeout(resolve, 0); });
        }

        if (instance.cancelled) {
          setStatus('OCR cancelado. Se conservaron las páginas terminadas.');
        } else {
          setProgress(100);
          setStatus('OCR completado · ' + done + (done === 1 ? ' página' : ' páginas') + '.');
          say('OCR completado: ' + done + (done === 1 ? ' página' : ' páginas') + '.');
        }
      } catch (error) {
        if (instance.cancelled || isCancelled(error)) {
          setStatus('OCR cancelado. Se conservaron las páginas terminadas.');
        } else {
          var message = error && error.message ? error.message : 'No se pudo completar el OCR.';
          setStatus('OCR detenido: ' + message);
          say('OCR detenido: ' + message);
        }
      } finally {
        if (run === instance) {
          run = null;
          setBusy(false);
          if (panel.hidden) stopEngine();
        }
      }
    }

    function open() {
      if (destroyed) return api;
      if (activePanel && activePanel !== api) activePanel.close();
      activePanel = api;
      refreshScopeLabel();
      if (panel.hidden) lastFocus = document.activeElement;
      panel.hidden = false;
      if (!doc || !numPages()) {
        setStatus('Abre un PDF antes de usar el OCR.');
      } else if (!run) {
        setStatus('Listo para reconocer.');
      }
      try { refs.start.focus({ preventScroll: true }); } catch (ignored) {}
      return api;
    }

    function close() {
      if (destroyed && !panel.isConnected) return api;
      panel.hidden = true;
      if (!run) stopEngine();
      if (activePanel === api) activePanel = null;
      if (lastFocus && lastFocus !== document.body && document.contains(lastFocus)) {
        try { lastFocus.focus({ preventScroll: true }); } catch (ignored) {}
      }
      return api;
    }

    function destroy() {
      if (destroyed) return;
      cancel();
      destroyed = true;
      panel.hidden = true;
      stopEngine();
      document.removeEventListener('keydown', onKeyDown, true);
      panel.remove();
      style.remove();
      if (activePanel === api) activePanel = null;
    }

    function onKeyDown(event) {
      if (panel.hidden || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }

    refs.close.addEventListener('click', close);
    refs.start.addEventListener('click', start);
    refs.cancel.addEventListener('click', cancel);
    refs.scope.addEventListener('focus', refreshScopeLabel);
    panel.addEventListener('pointerdown', function (event) {
      // El panel no debe iniciar trazos ni selecciones en la página.
      event.stopPropagation();
    });
    document.addEventListener('keydown', onKeyDown, true);

    (host === document.body ? document.body : host).append(panel);
    (document.head || document.documentElement).append(style);

    var api = {
      open: open,
      close: close,
      destroy: destroy
    };
    return api;
  }

  global.createOCR = createOCR;
})(typeof window !== 'undefined' ? window : this);

