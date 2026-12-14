/*!
 * pdfCover — miniaturas JPEG de la primera página de un PDF.
 * Funciona con file:// (sin servidor, sin CDN, sin build).
 *
 * Uso:
 *   const dataURL = await pdfCover(file);
 *
 * Requiere (se cargan solos si no están en el HTML):
 *   vendor/pdfjs/pdf.min.js         (pdfjs-dist 4.2.67, legacy build, envoltura clásica)
 *   vendor/pdfjs/pdf.worker.min.js  (fake worker en el hilo principal)
 *
 * El worker se carga SIEMPRE con una etiqueta <script> local: en file://
 * `new Worker(file://…)` está bloqueado, y PDF.js resuelve esto con su
 * "fake worker", que carga el mismo archivo como script clásico.
 */
(function (global) {
  "use strict";

  var MAX_WIDTH = 540;      // ancho máximo del JPEG (px CSS)
  var MAX_PIXELS = 2500000; // tope de memoria para páginas muy altas
  var JPEG_QUALITY = 0.85;

  var PDFJS_DIR = (function () {
    var script = document.currentScript;
    if (script && script.src) {
      return script.src.replace(/[^\/?#]*([?#].*)?$/, "") + "pdfjs/";
    }
    return new URL("vendor/pdfjs/", document.baseURI).href;
  })();

  var LIB_URL = PDFJS_DIR + "pdf.min.js";
  var WORKER_URL = PDFJS_DIR + "pdf.worker.min.js";

  var libPromise = null;
  var workerPromise = null;

  function loadScript(url, isReady, failMessage) {
    return new Promise(function (resolve, reject) {
      if (isReady()) {
        resolve();
        return;
      }
      var script = document.createElement("script");
      script.src = url;
      script.async = true;
      script.onload = function () {
        if (isReady()) resolve();
        else reject(new Error(failMessage));
      };
      script.onerror = function () {
        reject(new Error("pdfCover: no se pudo cargar " + url));
      };
      (document.head || document.documentElement).appendChild(script);
    });
  }

  function ensurePdfjs() {
    if (!libPromise) {
      libPromise = new Promise(function (resolve, reject) {
        if (typeof global.pdfjsLib !== "undefined") {
          resolve();
          return;
        }
        var script = document.createElement("script");
        script.src = LIB_URL;
        script.async = true;
        script.onload = function () {
          if (typeof global.pdfjsLib !== "undefined") {
            resolve();
            return;
          }
          // pdfjs-dist 4.x legacy se inicializa con top-level await y expone
          // pdfjsLibReady/pdfjsLibPromise; esperamos a que resuelva.
          var ready = global.pdfjsLibReady || global.pdfjsLibPromise;
          if (ready && typeof ready.then === "function") {
            ready.then(function () {
              if (typeof global.pdfjsLib !== "undefined") resolve();
              else reject(new Error(global.pdfjsLibError || "pdfCover: PDF.js se cargó pero no expuso window.pdfjsLib"));
            }, function (error) {
              reject(new Error("pdfCover: PDF.js no se pudo inicializar: " + (error && error.message ? error.message : error)));
            });
            return;
          }
          reject(new Error(global.pdfjsLibError || "pdfCover: PDF.js se cargó pero no expuso window.pdfjsLib"));
        };
        script.onerror = function () {
          reject(new Error("pdfCover: no se pudo cargar " + LIB_URL));
        };
        (document.head || document.documentElement).appendChild(script);
      });
    }
    return libPromise;
  }

  function ensureWorker() {
    if (!workerPromise) {
      workerPromise = loadScript(
        WORKER_URL,
        function () {
          return !!(global.pdfjsWorker && global.pdfjsWorker.WorkerMessageHandler);
        },
        "pdfCover: el worker de PDF.js no se registró"
      );
    }
    return workerPromise;
  }

  function readBytes(source) {
    if (!source) {
      return Promise.reject(new Error("pdfCover: falta el archivo"));
    }
    if (typeof source.arrayBuffer === "function") {
      return source.arrayBuffer().then(function (buffer) {
        return new Uint8Array(buffer);
      });
    }
    if (source instanceof ArrayBuffer) {
      return Promise.resolve(new Uint8Array(source));
    }
    if (global.ArrayBuffer.isView(source)) {
      return Promise.resolve(
        new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
      );
    }
    return Promise.reject(
      new Error("pdfCover: se esperaba un File, Blob, ArrayBuffer o Uint8Array")
    );
  }

  function assertPdf(bytes) {
    if (!bytes.length) {
      throw new Error("pdfCover: el archivo está vacío");
    }
    var head = new Uint8Array(bytes.subarray(0, 1024));
    var text = "";
    for (var i = 0; i < head.length; i += 1) {
      text += String.fromCharCode(head[i]);
    }
    if (text.indexOf("%PDF-") === -1) {
      throw new Error("pdfCover: el archivo no es un PDF válido");
    }
  }

  function computeViewport(page) {
    var base = page.getViewport({ scale: 1 });
    var scale = Math.min(1, MAX_WIDTH / base.width);
    var viewport = page.getViewport({ scale: scale });

    var pixels = viewport.width * viewport.height;
    if (pixels > MAX_PIXELS) {
      scale *= Math.sqrt(MAX_PIXELS / pixels);
      viewport = page.getViewport({ scale: scale });
    }
    return viewport;
  }

  async function openDocument(source) {
    var bytes = await readBytes(source);
    assertPdf(bytes);

    await ensurePdfjs();
    await ensureWorker();

    var pdfjsLib = global.pdfjsLib;
    if (!pdfjsLib) {
      throw new Error("pdfCover: PDF.js no está disponible");
    }
    pdfjsLib.GlobalWorkerOptions.workerSrc = WORKER_URL;

    return pdfjsLib.getDocument({
      data: bytes,
      isEvalSupported: false, // sin new Function (CSP / file://)
      verbosity: 0
    });
  }

  async function inspectPdf(source) {
    var loadingTask = await openDocument(source);
    var pdf = null;
    var canvas = null;

    try {
      pdf = await loadingTask.promise;

      if (!pdf.numPages) {
        throw new Error("pdfCover: el PDF no tiene páginas");
      }

      var title = "";
      var author = "";
      try {
        var meta = await pdf.getMetadata();
        if (meta && meta.info) {
          title = typeof meta.info.Title === "string" ? meta.info.Title.trim() : "";
          author = typeof meta.info.Author === "string" ? meta.info.Author.trim() : "";
        }
      } catch (ignored) {}

      var page = await pdf.getPage(1);
      var base = page.getViewport({ scale: 1 });
      var ratio = base.height > 0 ? base.width / base.height : 0.69;
      var viewport = computeViewport(page);

      canvas = document.createElement("canvas");
      canvas.width = Math.min(MAX_WIDTH, Math.max(1, Math.round(viewport.width)));
      canvas.height = Math.max(1, Math.round(viewport.height));

      var ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("pdfCover: el navegador no dio un contexto 2D");
      }

      // Fondo blanco: el JPEG no tiene canal alfa y las páginas suelen ser
      // transparentes donde no dibujan nada.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport: viewport }).promise;

      var dataURL;
      try {
        dataURL = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
      } catch (err) {
        throw new Error("pdfCover: no se pudo exportar el lienzo a JPEG");
      }
      if (!dataURL || dataURL.indexOf("data:image/jpeg") !== 0) {
        throw new Error("pdfCover: el navegador no generó el JPEG");
      }

      page.cleanup();
      return {
        cover: dataURL,
        title: title,
        author: author,
        pageCount: pdf.numPages,
        ratio: ratio
      };
    } finally {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      if (pdf) {
        try { await pdf.destroy(); } catch (ignored) {}
      } else {
        try { await loadingTask.destroy(); } catch (ignored) {}
      }
    }
  }

  async function pdfCover(source) {
    var result = await inspectPdf(source);
    return result.cover;
  }

  global.pdfCover = pdfCover;
  global.pdfCover.inspect = inspectPdf;
  global.pdfCover.openDocument = openDocument;
  global.pdfCover.ensure = function () {
    return Promise.all([ensurePdfjs(), ensureWorker()]).then(function () {
      return true;
    });
  };

  // Calienta el worker mientras el usuario elige el archivo.
  ensureWorker().catch(function () {});
})(typeof window !== "undefined" ? window : this);
