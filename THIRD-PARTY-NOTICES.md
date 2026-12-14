# Avisos de terceros de OpenBook

Este documento recopila los componentes de terceros incluidos en OpenBook, su procedencia conocida y las licencias aplicables, con referencia a los textos completos conservados en el repositorio. **No asigna ni concede licencia alguna sobre el código propio de OpenBook ni otorga derechos sobre obras de terceros**; cada componente y cada obra pertenecen a sus respectivos autores y se rigen por su propia licencia o régimen. Este resumen no sustituye los textos legales completos de `vendor/`.

## Resumen de componentes

| Componente | Versión y ubicación | Licencia | Texto o aviso local |
| --- | --- | --- | --- |
| PDF.js (`pdfjs-dist`, legacy build) | 4.2.67 · `vendor/pdfjs/` | Apache-2.0 | `vendor/pdfjs/LICENSE`, `vendor/pdfjs/NOTICE.md` |
| pdf-lib | 1.17.1 · `vendor/pdf-lib/` | MIT | `vendor/pdf-lib/LICENSE.md`, `vendor/pdf-lib/NOTICE.md` |
| @pdf-lib/standard-fonts (incluido en `pdf-lib.min.js`) | 1.0.0 · `vendor/pdf-lib/` | MIT | `vendor/pdf-lib/LICENSE-standard-fonts.md` |
| @pdf-lib/upng (incluido en `pdf-lib.min.js`) | 1.0.1 · `vendor/pdf-lib/` | MIT | `vendor/pdf-lib/LICENSE-upng.txt` |
| pako (incluido en `pdf-lib.min.js`) | 1.0.11 y 1.0.10 según `yarn.lock` de pdf-lib · `vendor/pdf-lib/` | MIT; contenido de `lib/zlib` bajo licencia Zlib | `vendor/pdf-lib/LICENSE-pako.txt`, `vendor/pdf-lib/LICENSE-pako-zlib.txt` |
| tslib (incluido en `pdf-lib.min.js`) | 1.11.1 · `vendor/pdf-lib/` | Apache-2.0 | `vendor/pdf-lib/LICENSE-tslib.txt` |
| Tesseract.js (worker) | 7.0.0 · `vendor/ocr/` | Apache-2.0 | `vendor/ocr/LICENSE-tesseract.js.txt` |
| tesseract.js-core (LSTM) | 7.0.0 · `vendor/ocr/core/` | Apache-2.0 | `vendor/ocr/LICENSE-tesseract.js-core.txt` |
| Tesseract OCR | incluido en el núcleo · `vendor/ocr/` | Apache-2.0 | `vendor/ocr/LICENSE-tesseract.txt` |
| tessdata_fast (inglés y español) | modelos empaquetados · `vendor/ocr/lang/` | Apache-2.0 | `vendor/ocr/LICENSE-tessdata.txt` |
| Leptonica | incluida en el núcleo · `vendor/ocr/` | BSD-2-Clause | `vendor/ocr/LICENSE-leptonica.txt` |
| Componentes del bundle del worker de Tesseract.js | buffer, ieee754, regenerator-runtime, zlib.js, bmp-js, is-url, idb-keyval y wasm-feature-detect | MIT, BSD-3-Clause y Apache-2.0 según componente | `vendor/ocr/LICENSE-third-party.txt`, `vendor/ocr/worker.min.js.LICENSE.txt` |
| meSpeak / eSpeak | meSpeak 2.0.7 · `vendor/mespeak/` | GPLv3 | `vendor/mespeak/LICENSE.txt`, `vendor/mespeak/COPYING`, `vendor/mespeak/NOTICE.md` |
| Bergamot Translator | paquete 0.4.9 · `vendor/translation/` | MPL-2.0 | `vendor/translation/LICENSE-MPL-2.0.txt`, `vendor/translation/NOTICE.md` |
| Modelo Firefox Translations inglés → español | arquitectura `base-memory`, 2024-02-16 · `vendor/translation/` | MPL-2.0 | `vendor/translation/LICENSE-MPL-2.0.txt`, `vendor/translation/NOTICE.md` |

## PDF.js y `vendor/pdf-cover.js`

- **PDF.js** (`pdfjs-dist` 4.2.67, compilación *legacy*, corregida para CVE-2024-4367) se distribuye en `vendor/pdfjs/pdf.min.js` y `vendor/pdfjs/pdf.worker.min.js`, con aviso de copyright de Mozilla Foundation y licencia Apache-2.0. El texto completo está en `vendor/pdfjs/LICENSE`; origen, huellas SHA-256, transformación reproducible desde el tarball oficial npm y script de reconstrucción se documentan en `vendor/pdfjs/NOTICE.md` y `vendor/pdfjs/rebuild-classic.cjs`.
- `vendor/pdf-cover.js` es el archivo de integración de OpenBook que carga PDF.js localmente y utiliza su worker de respaldo para funcionar desde `file://`. No es un componente de terceros y este documento no le asigna licencia.

## pdf-lib y dependencias empaquetadas (`vendor/pdf-lib/`)

- **pdf-lib 1.17.1** se distribuye minificado en `vendor/pdf-lib/pdf-lib.min.js` bajo licencia MIT, con copyright de Andrew Dillon (2019). El texto completo está en `vendor/pdf-lib/LICENSE.md`.
- `vendor/pdf-lib/pdf-lib.min.js` es byte a byte igual a `dist/pdf-lib.min.js` del tarball oficial de pdf-lib 1.17.1 en npm (SHA-256 `0F9A5CAD07941F0826586C94E089D89B918C46E5C17CF2D5A3C6F666E3BC694F`). No se modificó el archivo ejecutable.
- El `package.json` y el `yarn.lock` oficiales de la etiqueta `v1.17.1` de <https://github.com/Hopding/pdf-lib> fijan las dependencias que la compilación UMD de Rollup empaqueta en `pdf-lib.min.js`:
  - **@pdf-lib/standard-fonts 1.0.0**: MIT, Copyright (c) 2018 Andrew Dillon · `vendor/pdf-lib/LICENSE-standard-fonts.md`.
  - **@pdf-lib/upng 1.0.1**: MIT, Copyright (c) 2017 Photopea · `vendor/pdf-lib/LICENSE-upng.txt`.
  - **pako 1.0.11 y 1.0.10** (fijadas por el `yarn.lock` oficial para pdf-lib y sus dependencias): MIT para todos los archivos excepto `lib/zlib`, cuyo contenido se distribuye bajo licencia Zlib · `vendor/pdf-lib/LICENSE-pako.txt` y `vendor/pdf-lib/LICENSE-pako-zlib.txt`. Titulares: Vitaly Puzrin, Andrei Tuputcyn, Jean-loup Gailly, Mark Adler y Andrey Tupitsin, según los avisos conservados.
  - **tslib 1.11.1** (`^1.11.1`): Apache-2.0, Copyright (c) Microsoft Corporation · `vendor/pdf-lib/LICENSE-tslib.txt`. El bloque de copyright de Microsoft Corporation con licencia Apache-2.0 incrustado en `pdf-lib.min.js` coincide con el encabezado de `tslib.js` de la versión 1.11.1 fijada por pdf-lib.
- Las fuentes oficiales verificadas (repositorios, npm y tarballs), los textos completos y los detalles de conservación están en `vendor/pdf-lib/NOTICE.md` y en los archivos de licencia de `vendor/pdf-lib/`.

## OCR local (`vendor/ocr/`)

Procedencia declarada en `vendor/ocr/NOTICE.md`:

- Tesseract.js: <https://github.com/naptha/tesseract.js>
- tesseract.js-core: <https://github.com/naptha/tesseract.js-core>
- Tesseract OCR: <https://github.com/tesseract-ocr/tesseract>
- tessdata_fast: <https://github.com/tesseract-ocr/tessdata_fast>
- Leptonica: <https://github.com/DanBloomberg/leptonica>

Detalles conservados en el repositorio:

- **Tesseract.js 7.0.0** (worker) y **tesseract.js-core 7.0.0** (núcleos LSTM SIMD y de respaldo): Apache-2.0.
- **Tesseract OCR** y **tessdata_fast** (modelos `eng` y `spa`): Apache-2.0.
- **Leptonica**: BSD-2-Clause.
- El bundle del worker incorpora **buffer** (MIT), **ieee754** (BSD-3-Clause), **regenerator-runtime** (MIT), **zlib.js** (MIT), **bmp-js** (MIT), **is-url** (MIT), **idb-keyval** (Apache-2.0) y **wasm-feature-detect** (Apache-2.0). Sus avisos y textos están en `vendor/ocr/LICENSE-third-party.txt` y `vendor/ocr/worker.min.js.LICENSE.txt`.
- Los textos completos de Apache-2.0 y BSD-2-Clause están en los archivos `LICENSE-*.txt` de `vendor/ocr/`.
- `vendor/ocr/NOTICE.md` documenta las huellas SHA-256 de los modelos originales y de los archivos empaquetados, así como los cambios de empaquetado: `worker-source.js` serializa el worker para crear un Blob desde `file://`, los modelos de idioma se guardan en base64 y los núcleos WASM son los oficiales. La lógica del worker y de los núcleos no fue alterada según ese aviso.
- `vendor/ocr/README.md` se conserva como documentación local del módulo de OCR.

## meSpeak / eSpeak (`vendor/mespeak/`)

Procedencia y condiciones declaradas en `vendor/mespeak/NOTICE.md`:

- **meSpeak 2.0.7**, de Norbert Landsteiner, basado en **eSpeak** y **speak.js**.
- Página oficial y descarga: <https://www.masswerk.at/mespeak/> y <https://www.masswerk.at/mespeak/mespeak.zip>. Fecha de obtención indicada: 2026-12-13.
- Paquete npm de referencia con el mismo motor y datos de voz (envoltorio anterior de meSpeak): `mespeak@2.0.2`, <https://registry.npmjs.org/mespeak/-/mespeak-2.0.2.tgz>.
- **meSpeak y eSpeak se distribuyen bajo GNU General Public License, versión 3 (GPLv3).** Los textos completos están en `vendor/mespeak/LICENSE.txt` y `vendor/mespeak/COPYING`.
- El núcleo distribuido `vendor/mespeak/mespeak-core.js` es el núcleo oficial minificado con una modificación documentada en `vendor/mespeak/src/openbook-loadVoiceData.patch`: expone `loadVoiceData` para cargar las voces mediante etiquetas `<script>` locales. El código fuente completo sin modificar se conserva en `vendor/mespeak/src/mespeak-core.full.js`, y las voces de `vendor/mespeak/voices/` proceden de los archivos JSON oficiales.
- El aviso de meSpeak advierte de que distribuir este bundle junto con el resto de OpenBook somete la distribución combinada a GPLv3 y exige conservar `LICENSE.txt`, el aviso, el código fuente completo y el parche, además de poner a disposición de los destinatarios el código fuente correspondiente. Este documento recoge ese aviso de terceros y no decide ni asigna la licencia del código propio de OpenBook.

## Traducción local (`vendor/translation/`)

Procedencia y condiciones declaradas en `vendor/translation/NOTICE.md`:

- **Bergamot Translator** (paquete `browsermt/bergamot-translator` 0.4.9; el binario se identifica como `v0.4.5+4917c11`, `gitHead 8cc5d0495479c9ec56eafafd6bcd7fb5b929ca98`): **MPL-2.0**. Texto completo en `vendor/translation/LICENSE-MPL-2.0.txt`.
- **Modelo Firefox Translations inglés → español**, arquitectura `base-memory`, entrenado por Mozilla el 2024-02-16, procedente de `mozilla/firefox-translations-models`, commit `ce0a251b3cb4e8af97986fc557b99976369cf9ca`, ruta `models/base-memory/enes`: **MPL-2.0**.
- `bergamot-translator-worker.js` es el glue de Emscripten sin modificaciones; `assets/glue.js` contiene su texto serializado para crear un Worker local desde `file://`. Los recursos del modelo se empaquetan como texto base64 comprimido en `assets/*.js` y se descomprimen en memoria.
- `vendor/translation/NOTICE.md` conserva tamaños, huellas SHA-256 y detalles de empaquetado; `vendor/translation/model-metadata.json` conserva los metadatos y métricas publicadas del modelo.

## Recursos gráficos y marcas

- `assets/` contiene capturas de los diez temas, texturas e ilustraciones de tema, iconos (`openbook.svg`, `openbook.ico`) y portadas de demostración. Los SVG decorativos de la raíz (`gato.svg`, `globo.svg`, `lampara.svg`, `planta.svg`) también forman parte del proyecto.
- En el repositorio **no consta procedencia ni licencia documentada** para estas imágenes y recursos gráficos, ni metadatos EXIF/XMP en los JPEG. Este documento no afirma que sean de terceros ni les asigna licencia alguna; tampoco otorga derechos sobre ellas.
- Varias imágenes representan obras literarias de terceros: las catorce portadas de demostración sin referencia en el código (`1984.jpg`, `aleph.jpg`, `cien.jpg`, `cron.jpg`, `detect.jpg`, `don.jpg`, `ensayo.jpg`, `fic.jpg`, `meta.jpg`, `night.jpg`, `pedro.jpg`, `quij.jpg`, `ray.jpg`, `sombra.jpg`) y la ilustración de estantería `leaves.jpg`, que incluye una portada estilizada de *1984*. Los títulos, personajes y marcas asociados pertenecen a sus respectivos titulares. Su procedencia y permisos deben verificarse antes de publicarlas.
- Los nombres de productos, proyectos y marcas mencionados pertenecen a sus respectivos titulares.

## Licencias y fuentes conservadas en el repositorio

Se comprobó que los siguientes archivos están presentes y que los avisos de `vendor/` enlazan a ellos:

- `vendor/pdfjs/LICENSE` (Apache-2.0)
- `vendor/pdf-lib/LICENSE.md` (MIT, pdf-lib), `LICENSE-standard-fonts.md` y `LICENSE-upng.txt` (MIT), `LICENSE-pako.txt` (MIT), `LICENSE-pako-zlib.txt` (Zlib), `LICENSE-tslib.txt` (Apache-2.0) y `NOTICE.md` (procedencia y verificación)
- `vendor/ocr/LICENSE-tesseract.js.txt`, `LICENSE-tesseract.js-core.txt`, `LICENSE-tesseract.txt`, `LICENSE-tessdata.txt` (Apache-2.0)
- `vendor/ocr/LICENSE-leptonica.txt` (BSD-2-Clause)
- `vendor/ocr/LICENSE-third-party.txt` y `worker.min.js.LICENSE.txt` (avisos de componentes del worker)
- `vendor/mespeak/LICENSE.txt`, `COPYING`, `NOTICE.md`, `src/mespeak-core.full.js`, `src/openbook-loadVoiceData.patch` (GPLv3 y código fuente correspondiente del bundle)
- `vendor/translation/LICENSE-MPL-2.0.txt`, `NOTICE.md`, `model-metadata.json` (MPL-2.0 y procedencia del modelo)

Al preparar una release o redistribuir el proyecto deben conservarse las rutas y los textos anteriores, junto con este documento. Si se elimina o sustituye un componente de terceros, este aviso debe actualizarse en consecuencia.

## Pendientes de verificación documental

- **Licencia del código propio:** no existe un archivo `LICENSE` raíz en el proyecto. Este documento no la establece; debe decidirla y documentarla el titular antes de publicar o redistribuir. El aviso de meSpeak sobre GPLv3 afecta a la distribución combinada según su propio texto.
- **Recursos gráficos:** confirmar autoría, procedencia y permisos de las imágenes de `assets/` (en particular `leaves.jpg` y las catorce portadas de demostración) o retirarlas antes de publicar o redistribuir el proyecto.
