# PDF.js (`pdfjs-dist` 4.2.67, compilación *legacy*)

Este directorio contiene `pdfjs-dist` 4.2.67 (compilación *legacy*, minificada) de Mozilla Foundation, redistribuido bajo Apache License 2.0. La información se verificó el 2026-12-14 con las fuentes oficiales indicadas. Este aviso no asigna licencia al código propio de OpenBook.

## Componente y licencia

- **Componente:** PDF.js (`pdfjs-dist` 4.2.67), Copyright Mozilla Foundation y colaboradores.
- **Licencia:** Apache-2.0. Texto completo en `LICENSE` (SHA-256 `0D542E0C8804E39AA7F37EB00DA5A762149DC682D7829451287E11B938E94594`, idéntico al de `pdfjs-dist` 3.11.174 y al del tarball oficial 4.2.67).
- **Origen oficial:**
  - Repositorio: <https://github.com/mozilla/pdf.js>, etiqueta <https://github.com/mozilla/pdf.js/releases/tag/v4.2.67> (commit `49b388101a53f1ff81390fab8336d02acf06a582`, publicado el 2024-04-29).
  - Paquete npm: <https://www.npmjs.com/package/pdfjs-dist/v/4.2.67>.
  - Tarball oficial: <https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-4.2.67.tgz>.
  - Integridad npm: `sha512-rJmuBDFpD7cqC8WIkQUEClyB4UAH05K4AsyewToMTp2gSy3Rrx8c1ydAVqlJlGv3yZSOrhEERQU/4ScQQFlLHA==`; `shasum` SHA-1 `dd2a65a4b00d95cd4bc2c1f6a27c5e9eb31d512a`.
  - Tamaño y SHA-256 del tarball: `10050647` bytes, `c26bcf57ef942ba267cd7b3897a610d375428ed2e8cc223d659e6e5478b8c80c`.

## Corrección de seguridad

- **CVE-2024-4367 / GHSA-wgrm-67xf-hhpq** (ejecución arbitraria de JavaScript al abrir un PDF malicioso): versiones afectadas `<= 4.1.392`; corregido en `4.2.67` (PR oficial <https://github.com/mozilla/pdf.js/pull/18015>, confirmado en el aviso de Mozilla <https://www.mozilla.org/security/advisories/mfsa2024-21/>). La corrección elimina la generación dinámica de código para glifos de fuentes.
- OpenBook mantiene además `isEvalSupported: false` en `vendor/pdf-cover.js` como defensa en profundidad y la CSP actual no permite `'unsafe-eval'`.
- Esta versión 4.2.67 no figura como afectada por GHSA-hq66-cqwq-w95j / CVE-2026-16633 (introducido en `5.6.83` y corregido en `6.2.108`).
- **Vigencia de la rama:** en la fecha de verificación la última versión publicada de `pdfjs-dist` es `6.5.438`. La rama 4.x ya no recibe mantenimiento oficial. Se eligió 4.2.67 por ser la primera versión oficial corregida y la de menor riesgo de integración con `file://`, CSP, `isEvalSupported:false`, `renderTextLayer`, *fake worker* y decodificación JPEG 2000 embebida sin recursos externos. Una actualización a 6.x requiere revisar API de capa de texto, CSS y carga de WASM bajo `file://`.

## Archivos y transformación reproducible

Los archivos ejecutables no son los `.mjs` originales sin cambios: `pdfjs-dist` 4.x solo publica módulos ES, que Chrome bloquea con `file://` (CORS de módulos). Para conservar la carga mediante `<script>` clásico y el *fake worker* de OpenBook se envuelve el límite del módulo y se sustituye la sentencia `export{...}` final por una asignación a `globalThis`; no se altera la lógica de PDF.js.

| Archivo | Origen oficial en el tarball 4.2.67 | SHA-256 original | SHA-256 distribuido | Bytes |
| --- | --- | --- | --- | --- |
| `pdf.min.js` | `legacy/build/pdf.min.mjs` | `410b149eae133506e6c3f2764e95d5d444fa706bbc450d6e63060ea7605c707d` | `54f7338cc1cb5d7d5e8e4d2b93539692d50ee2a9886d3943cb7b854e2a8a7da3` | 381313 |
| `pdf.worker.min.js` | `legacy/build/pdf.worker.min.mjs` | `094d2c8f779f6bc19d81bca80711748a63b4a95ffa79a5b67f9fcc6cd8c85e3b` | `0c2fb67407374d3aa263e514b27f3076c6d70e181bafd72a72e06983e23c54d1` | 1380413 |

- `pdf.min.js`: IIFE clásica estricta; como el build oficial 4.2.67 usa *top-level await* de webpack (imports dinámicos solo para Node), se arranca en una IIFE `async` que expone `globalThis.pdfjsLib` al resolver y publica `globalThis.pdfjsLibReady` / `globalThis.pdfjsLibPromise`. `vendor/pdf-cover.js` espera esa promesa antes de usar la API. Se eliminó el comentario `sourceMappingURL` porque el mapa no se distribuye. No se modificó ninguna otra instrucción.
- `pdf.worker.min.js`: IIFE clásica estricta que expone `globalThis.pdfjsWorker = { WorkerMessageHandler }`, que es la ruta de *fake worker* en hilo principal que ya usaba OpenBook con 3.11.174.
- **Script reproducible:** `rebuild-classic.cjs` (Node.js >= 18 y `tar`; sin dependencias npm). Descarga el tarball oficial (o usa `--tarball <ruta>`), verifica tamaño, SHA-256 e integridad SHA-512 de npm, extrae y comprueba las huellas de entrada, regenera ambos archivos y `LICENSE`, y falla si las huellas de salida no coinciden con las fijadas arriba. Uso: `node vendor/pdfjs/rebuild-classic.cjs` (o `--out <directorio>` para no sobrescribir).
- El aviso de copyright Apache-2.0 de Mozilla se conserva en la cabecera de ambos archivos; solo se antepuso una línea identificativa de la envoltura clásica.

## Conservación

Para redistribuir este directorio deben conservarse `pdf.min.js`, `pdf.worker.min.js`, `LICENSE`, este `NOTICE.md` y, en el repositorio fuente, `rebuild-classic.cjs`. `vendor/pdf-cover.js` es código propio de integración de OpenBook y no forma parte de `pdfjs-dist`.
