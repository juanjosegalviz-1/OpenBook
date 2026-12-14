# QA funcional de la biblioteca de OpenBook

Suite reproducible con **Playwright** que prueba la biblioteca de OpenBook en un **Chrome real aislado** (perfiles temporales nuevos). No usa PDFs personales ni rutas fijas del equipo: los dos PDFs de prueba se generan sintéticamente desde código y la dependencia `playwright-core` se instala desde `tests/package.json`.

Cobertura actual: **13 grupos y 572 comprobaciones** (importación, duplicados, arrastre, edición de metadatos y portadas, estantes, categorías, filtros, búsqueda, 10 temas, vista Lista, persistencia, borrado, móvil, táctil, respaldo/restauración y entradas no válidas). Duración aproximada: 30 s.

## Requisitos

- **Node.js 18 o superior** (probado con Node 24). El generador de fixtures solo usa módulos nativos (`fs`, `path`, `zlib`).
- **Google Chrome o Microsoft Edge de escritorio instalados**. `playwright-core` no descarga navegadores: se conecta al navegador instalado mediante `channel`.
- **Dependencia `playwright-core`** declarada en `tests/package.json` (`^1.66.0`). `npm install` necesita red la primera vez; la ejecución de las pruebas no usa red externa.

## Instalación y creación de fixtures

Desde la carpeta `tests/`:

```powershell
cd tests
npm install
npm run fixtures
```

`npm run fixtures` ejecuta `node make-fixtures.cjs` y crea, solo con código:

| Archivo generado | Contenido |
| --- | --- |
| `fixtures/Cities.pdf` | 4 páginas vectoriales de 595 × 770 pt, sin título ni autor. La portada se dibuja con texto y formas; proporción 0,773. |
| `fixtures/Lectura escaneada.pdf` | 2 páginas de 540 × 640 pt, cada una con una única imagen gris comprimida (sin texto), proporción 0,844. |

Los PDFs binarios **no se incluyen en el repositorio**: `tests/.gitignore` ignora `fixtures/`, `node_modules/` y `evidence/`. Si ejecutas la suite sin haber generado antes los fixtures, `library.cjs` los genera automáticamente en `tests/fixtures/`.

Opcionalmente puedes generarlos en otra carpeta:

```powershell
node make-fixtures.cjs C:\ruta\a\mis-fixtures
# y ejecutar la suite apuntando a esa carpeta:
$env:OPENBOOK_TEST_DIR = 'C:\ruta\a\mis-fixtures'
npm test
```

No hay hashes ni tamaños hardcodeados en las pruebas: se calculan en cada ejecución a partir de los fixtures generados.

## Ejecución

Desde `tests/`:

```powershell
npm test             # Chrome headless
npm run test:headed  # Chrome con ventana
```

Desde la raíz de OpenBook (la carpeta que contiene `index.html` y `app.js`):

```powershell
node tests/library.cjs
node tests/library.cjs --headed
```

La suite usa el Chrome instalado por defecto (`channel: chrome`). Para usar Edge u otro canal de Playwright:

```powershell
# PowerShell
$env:OPENBOOK_CHANNEL = 'msedge'
npm test
```

```bash
# bash
OPENBOOK_CHANNEL=msedge npm test
```

### Variables de entorno

| Variable | Uso | Valor por defecto |
| --- | --- | --- |
| `OPENBOOK_CHANNEL` | Canal de navegador de Playwright (`chrome`, `msedge`, `chromium`, etc.). | `chrome` |
| `OPENBOOK_TEST_DIR` | Carpeta donde leer/generar `Cities.pdf` y `Lectura escaneada.pdf`. | `tests/fixtures` |
| `OPENBOOK_PLAYWRIGHT` | Ruta opcional a `playwright-core` si no se instala en `tests/node_modules`. | resolución normal de Node |
| `OPENBOOK_QA_EVIDENCE` | Carpeta para capturas y `last-report.json`. | carpeta temporal del sistema + `openbook-library-evidence` |

Ejemplos:

```powershell
$env:OPENBOOK_QA_EVIDENCE = "$env:TEMP\mi-evidencia-openbook"
node tests/library.cjs
```

## Qué hace la suite

- Lanza Chrome con `launchPersistentContext` sobre un perfil temporal nuevo por escenario (`os.tmpdir()/openbook-library-qa-*`), con locale `es-ES`, y lo elimina al terminar.
- Prueba la aplicación desde `file://` (como uso normal de escritorio) y, para la copia en carpeta, desde un servidor HTTP local efímero en `127.0.0.1` con `showDirectoryPicker` simulado mediante OPFS.
- Comprueba también que no haya errores de página/consola, peticiones fallidas ni peticiones externas.
- Guarda capturas e informe JSON en la carpeta de evidencias temporales; no escribe dentro del repositorio salvo los fixtures generados si faltan.

### Estructura de `tests/`

```text
tests/
├── README.md           Esta documentación
├── library.cjs         Runner y casos de prueba (Playwright)
├── make-fixtures.cjs   Generador de PDFs sintéticos (sin dependencias)
├── package.json        Dependencia playwright-core y scripts npm
├── .gitignore          Ignora node_modules/, fixtures/ y evidence/
└── fixtures/           Generada por make-fixtures.cjs (no versionada)
```

## Reproducir en otra carpeta o equipo

1. Copia la carpeta completa de OpenBook (incluidos `index.html`, `app.js`, `vendor/`, `assets/` y `tests/`) a una carpeta nueva.
2. Dentro de `tests/`, ejecuta `npm install` (instala `playwright-core`; requiere red una vez) y `npm run fixtures`.
3. Con Chrome o Edge instalado, ejecuta `npm test` desde `tests/` o `node tests/library.cjs` desde la raíz de la copia.
4. No hacen falta PDFs externos, rutas absolutas ni variables de entorno si usas los valores por defecto.

## Límites

- **Chrome headless**: la ejecución por defecto no muestra ventana. `--headed` sirve para observarla en una máquina con escritorio.
- **Móvil y táctil emulados**: se usan viewports 390 × 844 y 320 × 700, y un contexto Chrome con `hasTouch`/`isMobile` y `(hover: none)`. No es un dispositivo físico ni cubre Safari/Firefox.
- **Selector nativo de carpetas no automatizado**: `showDirectoryPicker` se sustituye por un stub que devuelve el sistema de archivos OPFS bajo un origen HTTP local. No se prueban el diálogo nativo del sistema, permisos denegados ni la reconexión con permiso pendiente. OPFS no está disponible desde `file://` en Chrome, por eso esta suite usa HTTP local.
- **Datos pequeños y sintéticos**: biblioteca de hasta 5 libros y 6 estantes, con dos PDFs generados por código (4 y 2 páginas). No se prueban PDFs enormes (el límite de 512 MB no se alcanza), cifrados, malformados complejos, rendimiento ni bibliotecas masivas.
- **Alcance de la biblioteca**: se prueban marcador, memo, respaldo/restauración de apuntes y apertura del PDF restaurado; no se prueban a fondo audio WAV, OCR, traducción, voz, exportación PDF ni todas las herramientas del editor de notas.
- **Migraciones y permisos**: no se cubre la migración de datos antiguos ni el aviso nativo de permiso de carpeta.
- **Fixtures**: el generador es determinista, pero los bytes comprimidos pueden variar ligeramente entre versiones de Node/zlib; las pruebas calculan sus propios hashes y no dependen de un valor fijo.

## Solución de problemas

- **«No se encontró playwright-core»**: ejecuta `npm install` dentro de `tests/` o define `OPENBOOK_PLAYWRIGHT` con la ruta al paquete.
- **No arranca Chrome**: comprueba que Google Chrome está instalado o usa `OPENBOOK_CHANNEL=msedge`. En Linux/macOS `channel: chrome` también requiere Google Chrome instalado.
- **Faltan los PDFs**: ejecuta `npm run fixtures` o deja que `library.cjs` los genere automáticamente. Si `OPENBOOK_TEST_DIR` apunta a una carpeta de solo lectura, la generación fallará con un mensaje explícito.
- **Perfiles temporales en Windows**: si otro proceso bloquea la carpeta temporal, la suite reintenta el borrado; puedes inspeccionar `last-report.json` y las capturas en la carpeta de evidencias.
