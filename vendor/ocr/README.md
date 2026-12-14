# OCR local · OpenBook

Motor de reconocimiento de texto para los PDF escaneados de OpenBook. Funciona
sin servidor, sin CDN y sin conexión: todo vive en esta carpeta y se carga desde
`file://` al abrir `index.html` con doble clic en Chrome o Edge.

- Tesseract.js **7.0.0** (worker) y tesseract.js-core **7.0.0** (LSTM).
- Idiomas empaquetados: **inglés** (`eng`) y **español** (`spa`), datos
  `tessdata_fast`.
- Núcleo SIMD y núcleo de respaldo para equipos sin SIMD.
- Tamaño total de `vendor/ocr`: **11,6 MB** aproximadamente.

## Uso

`ocr.js` está en la raíz del proyecto y se carga como script clásico:

```html
<script src="ocr.js"></script>
```

```js
const ocr = window.createOCR({
  studio,                 // contenedor del editor (#studio)
  doc,                    // PDFDocumentProxy de PDF.js
  data,                   // datos de notas del libro (se usa data.lastPage y data.ocr)
  save: flushSave,        // guarda los datos; se llama después de cada página
  notify,                 // mensajes de estado
  refresh: async num => { // vuelve a pintar la capa de texto de esa página
    // ...
  }
})

ocr.open()     // muestra el panel
ocr.close()    // lo oculta; el botón Cancelar detiene el OCR
ocr.destroy()  // lo elimina y libera el worker
```

### Panel

- **Idioma**: Español, English o Español + English.
- **Páginas**:
  - **Página actual**: usa `data.lastPage` (limitado al número real de páginas).
  - **Todas las páginas sin texto**: recorre el PDF, omite las páginas que ya
    tienen texto seleccionable en PDF.js y las que ya tienen `data.ocr[n]`.
- **Progreso y cancelación**: la barra avanza por página y por reconocimiento.
  Cancelar conserva las páginas que ya se habían guardado.
- Al abrir otra instancia del panel, la anterior se cierra automáticamente.

### Datos generados

Después de cada página se llama a `save()` y a `refresh(num)`, en ese orden. El
resultado queda en:

```js
data.ocr[num] = {
  items: [
    {
      str,        // palabra o espacio
      dir,        // 'ltr'
      width,      // ancho en unidades PDF
      height,     // alto de línea en unidades PDF
      transform,  // [a,b,c,d,e,f] en espacio PDF
      fontName,   // 'ocr0'
      hasEOL      // true en la última palabra de cada línea
    }
  ],
  styles: {
    ocr0: { fontFamily: 'sans-serif', ascent: 0.8, descent: -0.2, vertical: false }
  },
  lang: 'es' | 'en'
}
```

Es equivalente a un resultado de `page.getTextContent()` de PDF.js y se puede
pasar directamente a la capa de texto:

```js
await pdfjsLib.renderTextLayer({
  textContentSource: data.ocr[num],
  container: slot.textLayer,
  viewport: page.getViewport({ scale }),
  textDivs: []
}).promise
```

Las coordenadas `transform`, `width` y `height` están en espacio de usuario PDF.
Tesseract trabaja en píxeles sobre un lienzo renderizado a escala; cada palabra
se convierte con `viewport.convertToPdfPoint`, por lo que la capa sigue siendo
correcta al cambiar el zoom. En páginas con `/Rotate`, el resultado queda en el
mismo espacio PDF que devuelve `getTextContent()`; el visor debe aplicar la
rotación estándar de PDF.js a la capa de texto.

Los `items` son palabras (más un ítem de espacio entre ellas), no líneas
completas. Así los rectángulos de selección, `snapUnderline`, el lector y
`readingMap` conservan la posición real de cada palabra.

## Controles y selectores

El panel se inserta dentro de `studio` (o en `body` si no se pasa):

- `.openbook-ocr-panel`: panel completo.
- `[data-ocr="close"]`: botón ×.
- `[data-ocr="lang"]`: selector de idioma.
- `[data-ocr="scope"]`: selector de páginas.
- `[data-ocr="start"]`: botón **Iniciar OCR**.
- `[data-ocr="cancel"]`: botón **Cancelar**.
- `[data-ocr="progress"]`: `<progress>` de avance.
- `[data-ocr="status"]`: estado y página actual (`role="status"`).
- `[data-ocr="pages"]`: lista de páginas procesadas.

Todos los controles aceptan los selectores anteriores, por ejemplo
`studio.querySelector('[data-ocr="start"]')`.

## Cómo funciona en file://

Chrome bloquea `new Worker(file://...)`, `fetch(file://...)` e `importScripts`
de archivos locales desde un worker. Para no depender de un servidor:

1. `ocr.js` carga `vendor/ocr/worker-source.js`, los núcleos y los idiomas con
   etiquetas `<script>` clásicas, que sí funcionan desde `file://`.
2. Crea el worker con un **Blob** que contiene el núcleo de Tesseract y el
   worker de Tesseract.js ya empaquetados.
3. Los datos de idioma viajan al worker como bytes (`Uint8Array`) y se cargan
   con `cacheMethod: 'none'`; no hay ninguna petición de red ni escritura en
   IndexedDB.
4. El `.wasm` va embebido en el núcleo `.wasm.js`; no se descarga en tiempo de
   ejecución.
5. Si el equipo no soporta el núcleo SIMD, se reintenta automáticamente con
   `core/tesseract-core-lstm.wasm.js`.

La primera página tarda algo más porque inicializa el motor y el idioma. Las
siguientes reutilizan el worker. Al cerrar el panel sin trabajo en curso se
termina el worker para liberar memoria; si hay un OCR en marcha, este sigue en
segundo plano y puedes volver a abrir el panel para ver el progreso o pulsar
**Cancelar** para detenerlo.

## Archivos

```
vendor/ocr/
  worker.min.js                 Tesseract.js worker original (para auditoría)
  worker.min.js.LICENSE.txt     Avisos del bundle del worker
  worker-source.js              el mismo worker como cadena para el Blob
  core/tesseract-core-simd-lstm.wasm.js    núcleo LSTM con SIMD
  core/tesseract-core-lstm.wasm.js         núcleo LSTM de respaldo
  lang/eng.js                   eng.traineddata.gz en base64
  lang/spa.js                   spa.traineddata.gz en base64
  LICENSE-*.txt                 licencias completas
  LICENSE-third-party.txt       MIT/BSD y avisos de componentes del worker
  NOTICE.md                     versiones, procedencia y huellas SHA-256
```

## Licencias

- Tesseract.js: Apache-2.0 (`LICENSE-tesseract.js.txt`).
- tesseract.js-core: Apache-2.0 (`LICENSE-tesseract.js-core.txt`).
- Tesseract OCR: Apache-2.0 (`LICENSE-tesseract.txt`).
- Leptonica (incluida en el núcleo): BSD-2-Clause (`LICENSE-leptonica.txt`).
- tessdata_fast: Apache-2.0 (`LICENSE-tessdata.txt`).
- Componentes del worker: ver `LICENSE-third-party.txt`.

No se ha modificado el código de Tesseract.js ni el de sus núcleos. Los datos
de idioma se han comprimido con gzip y envuelto en JavaScript para poder
cargarlos desde `file://`; el contenido binario es el original de tessdata_fast.
