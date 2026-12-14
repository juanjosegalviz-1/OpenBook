# Traducción local inglés → español

Este directorio contiene todo lo necesario para traducir en→es sin conexión,
sin servidor y con archivos `file://`. Nada sale del equipo.

## Motor

- **Bergamot Translator** (`bergamot-translator-worker.js` y `assets/wasm.js`),
  paquete [browsermt/bergamot-translator](https://github.com/browsermt/bergamot-translator)
  0.4.9; el binario se identifica como `v0.4.5+4917c11`
  (`gitHead 8cc5d0495479c9ec56eafafd6bcd7fb5b929ca98`).
- Licencia: **MPL-2.0**. Texto completo en `LICENSE-MPL-2.0.txt`.
- WASM sin comprimir: 5 174 294 bytes,
  `sha256 95a2b58dd6773bf1b3f345d71f9149928b9f75f4ec9c9064c0b3e42c298671b2`.
- `bergamot-translator-worker.js` es el glue de Emscripten sin modificaciones.
  `assets/glue.js` contiene su texto serializado para crear un Worker local desde `file://`.

## Modelo

- **Firefox Translations en→es**, arquitectura `base-memory`, entrenado por
  Mozilla (2024-02-16). Procede de
  [mozilla/firefox-translations-models](https://github.com/mozilla/firefox-translations-models),
  commit `ce0a251b3cb4e8af97986fc557b99976369cf9ca`
  (ruta `models/base-memory/enes`).
- Licencia del repositorio y de los modelos: **MPL-2.0**
  (`LICENSE-MPL-2.0.txt`).
- Metadatos, métricas y arquitectura: `model-metadata.json`
  (BLEU 27.7 / COMET 0.8527 en FLORES).

| Recurso | Sin comprimir | gzip (lo que se distribuye) | sha256 sin comprimir |
| --- | ---: | ---: | --- |
| `model.enes.intgemm.alphas.bin` | 31 561 787 | 22 698 792 | `3b1c399511c01c84c36fae5c0524df44096288efdc8236e182b5c97d7ad2244c` |
| `lex.50.50.enes.s2t.bin` | 4 198 436 | 2 265 250 | `7d51237c0a07027dcd61643cfbbb0f8c48597d19907ef53d2cae9d6bec2cf25c` |
| `vocab.enes.spm` | 816 054 | 409 312 | `5ae254fa9b15aa182e70fd2a6186b1333c63a29a48043a9224c6aa4fcac058ad` |

Los tres recursos viven en `assets/*.js` como texto base64 del gzip. Chrome
bloquea `fetch()` y `XMLHttpRequest` sobre `file://`, así que se cargan con
etiquetas `<script>` locales y se descomprimen en memoria con
`DecompressionStream('gzip')`. No se duplican los binarios sin comprimir para
mantener el conjunto por debajo de 45 MB.

## Uso

`local-translator.js` (en la raíz del proyecto) expone:

```js
await bookTranslator.availability({ sourceLanguage: 'en', targetLanguage: 'es' })
const translator = await bookTranslator.create({ sourceLanguage: 'en', targetLanguage: 'es' })
const spanish = await translator.translate('Hello world', { signal })
translator.destroy()
```

- `en` → `es` usa Bergamot y devuelve `'available'`; el motor se carga en el
  primer `create()`/`translate()` y se reutiliza.
- `bookTranslator.prefetch()` (opcional) carga el motor por adelantado.
- Cualquier otro par se delega a `window.Translator` sin modificarlo. Si el
  navegador no lo ofrece, `availability()` devuelve `'unavailable'` y
  `create()` rechaza con `NotSupportedError`.
- `translate()` acepta `{signal}` y rechaza con `AbortError` si se cancela.
- Tras `destroy()`, las llamadas rechazan con `InvalidStateError`.

Todo el conjunto pesa unos 36,4 MB.
