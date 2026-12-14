# pdf-lib y dependencias empaquetadas

Este directorio contiene `pdf-lib` 1.17.1 y los textos de licencia y avisos de los componentes de terceros incluidos en su compilación UMD minificada. La información se verificó el 2026-12-14 con las fuentes oficiales indicadas. Este aviso no asigna licencia al código propio de OpenBook.

## pdf-lib 1.17.1

- **Componente:** pdf-lib 1.17.1, de Andrew Dillon.
- **Licencia:** MIT. Texto completo en `LICENSE.md` (Copyright (c) 2019 Andrew Dillon).
- **Fuentes oficiales:**
  - Repositorio: <https://github.com/Hopding/pdf-lib>, etiqueta <https://github.com/Hopding/pdf-lib/tree/v1.17.1>
  - `package.json`: <https://raw.githubusercontent.com/Hopding/pdf-lib/v1.17.1/package.json>
  - `yarn.lock`: <https://raw.githubusercontent.com/Hopding/pdf-lib/v1.17.1/yarn.lock>
  - `LICENSE.md`: <https://raw.githubusercontent.com/Hopding/pdf-lib/v1.17.1/LICENSE.md>
  - Paquete npm: <https://www.npmjs.com/package/pdf-lib/v/1.17.1>
  - Tarball oficial: <https://registry.npmjs.org/pdf-lib/-/pdf-lib-1.17.1.tgz>
- **Archivo distribuido:** `pdf-lib.min.js` es la compilación UMD minificada oficial `dist/pdf-lib.min.js`. Su SHA-256 es `0F9A5CAD07941F0826586C94E089D89B918C46E5C17CF2D5A3C6F666E3BC694F` y coincide byte a byte con el archivo del tarball oficial. El tarball tiene integridad SHA-512 `sha512-V/mpyJAoTsN4cnP31vc0wfNA1+p20evqqnap0KLoRUN0Yk/p3wN52DOEsL4oBFcLdb76hlpKPtzJIgo67j/XLw==`, coincidente con el registro de npm.

No se modificó el archivo ejecutable.

## Dependencias incluidas en `pdf-lib.min.js`

El `package.json` oficial de pdf-lib 1.17.1 declara estas dependencias y su `yarn.lock` fija las versiones indicadas. La configuración oficial de Rollup (`rollup.config.js`) resuelve y empaqueta las dependencias sin declararlas externas, por lo que el archivo UMD distribuido incluye sus componentes:

| Componente | Versión fijada en `yarn.lock` | Licencia | Copyright / autoría | Texto local |
| --- | --- | --- | --- | --- |
| `@pdf-lib/standard-fonts` | 1.0.0 (`^1.0.0`) | MIT | Copyright (c) 2018 Andrew Dillon | `LICENSE-standard-fonts.md` |
| `@pdf-lib/upng` | 1.0.1 (`^1.0.1`) | MIT | Copyright (c) 2017 Photopea | `LICENSE-upng.txt` |
| `pako` | 1.0.11 (`^1.0.11`) y 1.0.10 (`^1.0.10`, `^1.0.6`) | MIT; contenido de `lib/zlib` bajo licencia Zlib | Copyright (C) 2014-2017 Vitaly Puzrin y Andrei Tuputcyn; parte zlib: (C) 1995-2013 Jean-loup Gailly y Mark Adler, (C) 2014-2017 Vitaly Puzrin y Andrey Tupitsin | `LICENSE-pako.txt`, `LICENSE-pako-zlib.txt` |
| `tslib` | 1.11.1 (`^1.11.1`) | Apache-2.0 | Copyright (c) Microsoft Corporation | `LICENSE-tslib.txt` |

### Fuentes oficiales de las dependencias

- **@pdf-lib/standard-fonts 1.0.0**
  - Repositorio: <https://github.com/Hopding/standard-fonts>
  - npm: <https://www.npmjs.com/package/@pdf-lib/standard-fonts/v/1.0.0>
  - Tarball oficial: <https://registry.npmjs.org/@pdf-lib/standard-fonts/-/standard-fonts-1.0.0.tgz>
  - `LICENSE-standard-fonts.md` es el archivo `LICENSE.md` del tarball oficial.
- **@pdf-lib/upng 1.0.1**
  - Repositorio: <https://github.com/Hopding/upng> (fork de <https://github.com/photopea/UPNG.js>)
  - npm: <https://www.npmjs.com/package/@pdf-lib/upng/v/1.0.1>
  - Tarball oficial: <https://registry.npmjs.org/@pdf-lib/upng/-/upng-1.0.1.tgz>
  - `LICENSE-upng.txt` es el archivo `LICENSE` del tarball oficial.
- **pako 1.0.11 y 1.0.10**
  - Repositorio: <https://github.com/nodeca/pako>
  - npm: <https://www.npmjs.com/package/pako/v/1.0.11> y <https://www.npmjs.com/package/pako/v/1.0.10>
  - Tarballs oficiales: <https://registry.npmjs.org/pako/-/pako-1.0.11.tgz> y <https://registry.npmjs.org/pako/-/pako-1.0.10.tgz>
  - `LICENSE-pako.txt` es el archivo `LICENSE` del tarball oficial de pako 1.0.11 (MIT para todos los archivos excepto `lib/zlib`). `LICENSE-pako-zlib.txt` es el archivo `lib/zlib/README` del mismo tarball, que contiene el aviso de copyright y los términos de la licencia Zlib para ese contenido.
- **tslib 1.11.1**
  - Repositorio: <https://github.com/microsoft/tslib>
  - npm: <https://www.npmjs.com/package/tslib/v/1.11.1>
  - Tarball oficial: <https://registry.npmjs.org/tslib/-/tslib-1.11.1.tgz>
  - `LICENSE-tslib.txt` es el archivo `LICENSE.txt` del tarball oficial de tslib 1.11.1 (Apache-2.0). El bloque de copyright de Microsoft Corporation con licencia Apache-2.0 incrustado al inicio de `pdf-lib.min.js` coincide con el encabezado de `tslib.js` de esa versión.

## Conservación

Para redistribuir este directorio deben conservarse `pdf-lib.min.js`, `LICENSE.md`, `LICENSE-standard-fonts.md`, `LICENSE-upng.txt`, `LICENSE-pako.txt`, `LICENSE-pako-zlib.txt`, `LICENSE-tslib.txt` y este aviso. Los avisos incrustados en `pdf-lib.min.js` no se han alterado.
