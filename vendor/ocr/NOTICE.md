# Avisos y procedencia · vendor/ocr

Este directorio contiene un OCR local para OpenBook basado en Tesseract. Todos
los componentes se distribuyen bajo licencias permisivas y se incluyen sus
textos completos.

## Componentes

| Componente | Versión | Licencia | Archivos |
| --- | --- | --- | --- |
| Tesseract.js (browser worker) | 7.0.0 | Apache-2.0 | `worker.min.js`, `worker-source.js` |
| tesseract.js-core (LSTM) | 7.0.0 | Apache-2.0 | `core/tesseract-core-simd-lstm.wasm.js`, `core/tesseract-core-lstm.wasm.js` |
| Tesseract OCR | incluido en el núcleo | Apache-2.0 | `LICENSE-tesseract.txt` |
| Leptonica (incluida en el núcleo) | incluida | BSD-2-Clause | `LICENSE-leptonica.txt` |
| tessdata_fast · inglés | revisión actual | Apache-2.0 | `lang/eng.js` |
| tessdata_fast · español | revisión actual | Apache-2.0 | `lang/spa.js` |

Origen:

- https://github.com/naptha/tesseract.js
- https://github.com/naptha/tesseract.js-core
- https://github.com/tesseract-ocr/tesseract
- https://github.com/tesseract-ocr/tessdata_fast
- https://github.com/DanBloomberg/leptonica

## Huellas SHA-256

Archivos originales de los modelos descargados de `tessdata_fast`:

```
eng.traineddata  7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2
spa.traineddata  6f2e04d02774a18f01bed44b1111f2cd7f3ba7ac9dc4373cd3f898a40ea6b464
```

Archivos empaquetados:

```
worker.min.js                               (dist de tesseract.js 7.0.0)
worker-source.js                            8ed09ab77f9b5a9336000270d92c16e33ee337d5aaee746e1c43e09a2b1cc58c
core/tesseract-core-simd-lstm.wasm.js       c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38
core/tesseract-core-lstm.wasm.js            eef5f8b2f8e20e150680b20adaec4a60babafee3adbe8a94583c81fee46e8680
lang/eng.js                                 324d651b3bb4c926324170f01399e04d2fa1de5fa1237d4d71a026e373cb0a3a
lang/spa.js                                 8c6c59dbc2a726d4fb29793760b74f0420dd499f71efcac02ea225b9509e7de2
```

## Cambios de empaquetado

No se ha alterado la lógica del worker ni de los núcleos.

- `worker-source.js` es `worker.min.js` convertido en una cadena JavaScript
  (`self.__OpenBookOCRWorkerScript`) para poder construir un `Blob` y crear el
  worker desde `file://`, donde los workers con URL de archivo están bloqueados.
- `lang/eng.js` y `lang/spa.js` contienen el `.traineddata.gz` original en
  base64. `ocr.js` lo decodifica a `Uint8Array` y lo entrega al worker; el worker
  detecta la cabecera gzip y lo descomprime con su propio código.
- Los dos núcleos son los archivos `wasm.js` oficiales, con el WebAssembly
  embebido. Se elige SIMD y se usa el núcleo sin SIMD como respaldo.
- `ocr.js` construye el resultado de texto en espacio PDF y gestiona el panel;
  no forma parte del proyecto Tesseract.js.

## Licencias

- `LICENSE-tesseract.js.txt`: Tesseract.js, Apache-2.0.
- `LICENSE-tesseract.js-core.txt`: tesseract.js-core, Apache-2.0.
- `LICENSE-tesseract.txt`: Tesseract OCR, Apache-2.0.
- `LICENSE-tessdata.txt`: tessdata_fast, Apache-2.0.
- `LICENSE-leptonica.txt`: Leptonica, BSD-2-Clause.
- `LICENSE-third-party.txt`: buffer (MIT), ieee754 (BSD-3-Clause),
  regenerator-runtime (MIT), zlib.js (MIT), bmp-js (MIT), is-url (MIT) y avisos
  de idb-keyval y wasm-feature-detect (Apache-2.0).

## Sin red en ejecución

`ocr.js` no llama a `fetch`, `XMLHttpRequest` ni a servicios externos. Solo
inserta etiquetas `<script>` que apuntan a archivos de este directorio, crea un
worker Blob y le envía los datos de idioma ya empaquetados. Tesseract se
inicializa con `cacheMethod: 'none'`, de modo que tampoco consulta IndexedDB.
