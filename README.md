# OpenBook

**Biblioteca personal de PDF para escritorio, local y sin dependencias.** OpenBook reúne la biblioteca, la lectura, las anotaciones, el OCR, la traducción y la voz en una aplicación que se ejecuta directamente en el navegador. Se distribuye como instalador para Windows y como ZIP portable; también puedes extraer el ZIP y abrir **index.html** con Chrome o Edge. No necesitas instalar dependencias ni conectarte a Internet.

## Descargas

La versión **v1.0.0** está disponible en el repositorio privado [juanjosegalviz-1/OpenBook](https://github.com/juanjosegalviz-1/OpenBook), en la release [v1.0.0](https://github.com/juanjosegalviz-1/OpenBook/releases/tag/v1.0.0). Los enlaces requieren acceso a la cuenta o a usuarios con permisos sobre el repositorio.

| Asset | Uso | Enlace |
| --- | --- | --- |
| `OpenBook-Setup-1.0.0.exe` | Instalador para Windows 10/11 de 64 bits. Crea una instalación por usuario con perfil de navegador propio; no requiere administrador. | [Descargar OpenBook-Setup-1.0.0.exe](https://github.com/juanjosegalviz-1/OpenBook/releases/download/v1.0.0/OpenBook-Setup-1.0.0.exe) |
| `OpenBook-1.0.0.zip` | ZIP portable e instalable: úsalo sin instalación abriendo `index.html`, o instala con `instalar.ps1`. | [Descargar OpenBook-1.0.0.zip](https://github.com/juanjosegalviz-1/OpenBook/releases/download/v1.0.0/OpenBook-1.0.0.zip) |
| `OpenBook-demo.mp4` | Vídeo de demostración de OpenBook. | [Ver o descargar OpenBook-demo.mp4](https://github.com/juanjosegalviz-1/OpenBook/releases/download/v1.0.0/OpenBook-demo.mp4) |
| `SHA256SUMS.txt` | Sumas SHA-256 para verificar el `.exe` y el `.zip`. | [Descargar SHA256SUMS.txt](https://github.com/juanjosegalviz-1/OpenBook/releases/download/v1.0.0/SHA256SUMS.txt) |

El vídeo se enlaza directamente desde la release y no se incluye dentro del ZIP portable. Para comprobar la integridad de las descargas:

```powershell
Get-FileHash .\OpenBook-Setup-1.0.0.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

## Instalación en Windows

Hay tres formas de usar OpenBook en Windows 10/11 de 64 bits, todas **sin administrador** y sin conexión. Requiere Windows PowerShell 5.1 (incluido en el sistema) y Chrome o Edge de escritorio:

- **Instalador `.exe`**: ejecuta `OpenBook-Setup-1.0.0.exe` y pulsa **Instalar**. Instala la aplicación en `%LOCALAPPDATA%\OpenBook\App`, usa un perfil de navegador propio en `%LOCALAPPDATA%\OpenBook\PerfilNavegador` y crea accesos en el Menú Inicio. No modifica tu perfil habitual de Chrome o Edge, no crea iconos en el Escritorio ni reemplaza accesos directos ajenos.
- **ZIP + PowerShell local**: extrae `OpenBook-1.0.0.zip` y ejecuta `powershell -NoProfile -ExecutionPolicy Bypass -File .\instalar.ps1` (o `Instalar-OpenBook.cmd`). Crea la misma instalación que el `.exe`, sin administrador.
- **Modo sin instalación (portable)**: extrae `OpenBook-1.0.0.zip` completo y abre `index.html` con Chrome o Edge. Así se usa el perfil normal del navegador. Si quieres un perfil propio sin instalar, ejecuta `powershell -NoProfile -ExecutionPolicy Bypass -File .\Iniciar-OpenBook.ps1` desde la carpeta extraída; crea `%LOCALAPPDATA%\OpenBook\PerfilNavegador` y abre la aplicación con ese perfil.

El instalador `.exe` se puede abrir con doble clic o ejecutar desde PowerShell. Windows puede mostrar un aviso de SmartScreen porque el ejecutable no está firmado con un certificado comercial; no desactives las protecciones y verifica su SHA-256 con `SHA256SUMS.txt`. También admite instalación silenciosa:

```powershell
# Instalación silenciosa en las rutas por defecto
.\OpenBook-Setup-1.0.0.exe /S

# Instalador interactivo (equivale al doble clic)
.\OpenBook-Setup-1.0.0.exe
```

Opciones del `.exe`: `/S` (silencioso), `/D=<carpeta>` o `/Destino=<carpeta>`, `/Perfil=<carpeta>`, `/SinAccesos`, `/NoIniciar`, `/Desinstalar` y `/?` (ayuda). `-Destino` y `-Perfil` deben ser carpetas distintas que no se contengan entre sí; el perfil no puede coincidir ni solaparse con perfiles personales de Chrome, Edge o Firefox.

**Conserva tu biblioteca anterior antes de cambiar de ruta o de perfil.** La colección vive en IndexedDB/localStorage del perfil del navegador y va asociada a la ruta `file://` con la que abres `index.html`. El instalador usa un perfil nuevo que empieza vacío y no mezcla automáticamente los datos de otros perfiles. Si antes abrías OpenBook desde otra carpeta o con tu perfil personal del navegador:

1. Abre el OpenBook anterior igual que siempre (mismo navegador, perfil y ruta) y pulsa **Vincular carpeta** para guardar una copia `datos-openbook/` en una carpeta padre propia que no sea la carpeta de la aplicación (por ejemplo `Documentos\OpenBook-Copia`). Se creará dentro `datos-openbook\` con `biblioteca.json`, un PDF por libro, sus apuntes `.json` y los WAV.
2. Espera a que el botón muestre **Copia local en datos-openbook** o **Carpeta vinculada**.
3. Instala y abre el OpenBook nuevo (su perfil propio empieza vacío) o ábrelo en modo portable con perfil propio.
4. En el OpenBook nuevo pulsa **Vincular carpeta** y elige la **misma carpeta padre** del paso 1 para restaurar libros, apuntes y audio.

- La restauración desde `datos-openbook` solo se ofrece cuando la biblioteca del perfil nuevo está vacía. Si ya añadiste libros en el perfil nuevo, no se sobrescribe la copia: usa una instalación o un perfil nuevos para restaurar.
- **Vincular carpeta copia, no mueve**: los archivos originales del perfil anterior siguen donde estaban. Si el navegador pide permiso al volver a abrir, pulsa **Reconectar carpeta**.
- Si solo actualizas con el instalador manteniendo la misma carpeta de aplicación y el mismo perfil, la biblioteca se conserva sin pasos extra. Aun así, hacer una copia con **Vincular carpeta** antes de actualizar es la forma más segura.
- No publiques `datos-openbook` ni copias con PDF o apuntes personales.

La instalación no borra la carpeta, el perfil ni el acceso directo anteriores. La actualización y la desinstalación conservan siempre el perfil, la biblioteca y las copias `datos-openbook`. Para desinstalar, usa **Menú Inicio → OpenBook → Desinstalar OpenBook**, `Desinstalar-OpenBook.cmd` o `powershell -NoProfile -ExecutionPolicy Bypass -File .\instalar.ps1 -Desinstalar`. Guía completa, opciones silenciosas, actualización y solución de problemas: [INSTALACION-WINDOWS.md](INSTALACION-WINDOWS.md).

Para regenerar los artefactos de `dist/` (ZIP, `.exe` y `SHA256SUMS.txt`) cuando el código esté cerrado:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File packaging\build-release.ps1
```

La prueba automatizada en rutas temporales y perfil aislado (no toca el Escritorio ni el Menú Inicio personal) se ejecuta con `powershell -NoProfile -ExecutionPolicy Bypass -File packaging\test-instalacion.ps1`. `dist/` está excluido de Git; el script de compilación no borra otros archivos de esa carpeta.

El paquete se construye con una lista permitida (`packaging/app-files.txt`): incluye la aplicación, los recursos usados, la documentación y las licencias; excluye `.git`, `datos-openbook`, PDFs personales, pruebas, `dist/` y las 14 portadas de demostración sin uso. El ZIP incluye `release-manifest.json` con el SHA-256 de cada archivo; el `.exe` lleva el ZIP incrustado y comprueba su SHA-256 antes de extraerlo.

## Guía rápida

1. Elige instalador o ZIP portable. Si usas el ZIP, extráelo completo y conserva la estructura de carpetas (`index.html`, `assets/` y `vendor/` deben permanecer juntos).
2. Abre **index.html** con Chrome o Edge de escritorio, o usa el lanzador o instalador.
3. Añade tus PDFs y pulsa una portada para empezar a leer y anotar.
4. Para conservar una copia portable de la colección, usa **Vincular carpeta** (Chrome o Edge de escritorio) y elige la carpeta de OpenBook. Se creará `datos-openbook/`. Hazlo **antes de cambiar de perfil o de ruta**.

### Biblioteca y estanterías

- **Temas** cambia el aspecto de la biblioteca entre diez diseños.
- **Añadir PDF** (o arrastrar archivos `.pdf` sobre la ventana) guarda una copia local en el navegador, extrae la portada de la primera página con su proporción y detecta título y autor.
- Pulsa un PDF para abrir el **Editor de notas**. Puedes marcar el texto, dibujar, añadir notas, guardar marcadores y consultar los apuntes de cada libro. **Subrayar** ajusta un arrastre ligeramente torcido al renglón más cercano.
- Usa el botón `✎` o clic derecho para editar la portada, estante, categoría, tamaño o posición. La estantería empieza sin ejemplos.
- Usa **Nuevo estante** para crear una repisa y escribe una categoría nueva al editar cualquier libro.

### Límites de importación

- **PDF:** máximo **512 MB**, archivo no vacío y con cabecera `%PDF-` válida en los primeros 1024 bytes. Se rechazan los archivos que no son PDF, los dañados y los protegidos con contraseña que PDF.js no pueda abrir. Al arrastrar solo se aceptan archivos `.pdf` o de tipo PDF.
- **Portada personalizada:** JPEG, PNG o WebP reales (se valida el contenido, no solo la extensión) y máximo **8 MB**.
- **Imágenes insertadas en las notas:** PNG, JPEG o WebP de hasta **16 MB** y **50 megapíxeles**; se reducen a un máximo de **1800 px** de lado mayor y se guardan como WebP o PNG.
- **Metadatos:** título hasta 160 caracteres, autor 120, categoría 50 y estante 45.

## Leer, anotar y exportar

- **Leer** permite seleccionar sin reproducir audio. El menú de selección ofrece resaltar, subrayar, tachar, añadir una nota, traducir, copiar y escuchar. Para hacer varias marcas consecutivas activa **Subrayar**, **Resaltar** o **Tachar**. Vuelve a **Leer** cuando termines.
- La **luna** cambia las hojas y el texto entre claro y oscuro. **Aa** permite escoger claro, oscuro, sepia o descanso visual y ajustar el brillo. El filtro se aplica también a las ilustraciones de la página. No se imprime ni modifica el PDF. Cada libro conserva su apariencia.
- **Pantalla completa** oculta las barras y el panel lateral. Pulsa Esc o el botón para salir.
- El botón con la muestra de color permite elegir color, grosor y opacidad según la herramienta. En **Insertar** encontrarás imágenes, cuadros de texto, flechas, rectángulos, elipses y la herramienta para mover o editar objetos. También puedes pegar una imagen desde el portapapeles.
- **Exportar** descarga una copia PDF con las marcas, notas situadas en las páginas y objetos superpuestos. Mantiene las páginas y el texto del original. Las anotaciones de esa copia se aplanan: para editarlas vuelve al libro en OpenBook. Los apuntes del panel lateral, la guía de voz y las preferencias se guardan por separado. **Más opciones** permite imprimir o abrir el PDF original.
- Usa **Buscar** o Ctrl+F para encontrar texto en el documento. Si las páginas son imágenes, elige **Más opciones → Reconocer texto (OCR)** antes de buscar, traducir o escuchar. Revisa los resultados del reconocimiento, especialmente en tablas e imágenes de baja resolución.

## Reconocer y traducir texto

1. Si el PDF es un escaneo, abre **Más opciones → Reconocer texto (OCR)**. Selecciona español, inglés o ambos y procesa la página actual o las páginas sin texto. El reconocimiento se guarda en OpenBook y permite seleccionar, buscar, marcar y escuchar. La copia PDF exportada conserva el escaneo original sin añadirle una capa de texto OCR.
2. Pulsa **Traducir** para leer la traducción sobre las hojas del libro. Empieza por la página actual y continúa en segundo plano. Si la portada no tiene texto, avanza a la primera página legible. **Idiomas** abre los ajustes y la descarga. Inglés → español funciona sin conexión desde el primer uso. Otros pares dependen del navegador y pueden requerir una descarga.
3. **Bilingüe** muestra los dos textos en cada hoja. Si el texto supera el alto de una hoja, desplázate dentro de ella. **Original** recupera la maquetación, las imágenes y las anotaciones del PDF. También puedes seleccionar un fragmento del original y pulsar **Traducir** en su menú. Puedes cancelar y reanudar la traducción sin perder las páginas ya guardadas.
4. En **Traducido** o **Bilingüe**, pulsa **Escuchar** para oír el texto traducido de la hoja actual. La voz espera las páginas pendientes y continúa al avanzar. Cada par de idiomas guarda su propia posición. Para ajustar la voz abre los ajustes de la barra de reproducción. **Descargar traducción** crea un archivo `.txt` con el texto disponible, separado por páginas.

## Escuchar

Elige **Escuchar** en el editor. Puedes leer todo el PDF, una página, desde tu página actual o reanudar la voz del sistema. La estimación parte de 150 palabras/minuto a velocidad 1×; el idioma, la voz, las pausas y la traducción pueden cambiarla.

En modo **Leer**, selecciona texto y pulsa **Escuchar desde aquí**. La voz sigue leyendo hasta el final. El motor local puede leer así sin reemplazar tus WAV. Si quieres saltar con un solo toque durante la reproducción, activa **Saltar al tocar una palabra** en los ajustes de lectura. Esta opción está apagada por defecto.

El recuadro sigue el fragmento actual y desplaza la página. Si la voz del dispositivo comunica los límites de palabras, verás además la palabra activa sobre el original o la hoja traducida. Los WAV, el motor local y la traducción de audio sobre el PDF original se siguen por fragmentos. Cambia el estilo, color e intensidad en **Seguimiento del texto**.

La barra inferior permite pausar, saltar entre fragmentos, moverse por la página y cambiar la velocidad. Los saltos de 10 segundos son aproximados en lectura directa y usan el tiempo del archivo en WAV. **Continuar escuchando** y **Continuar WAV** recuperan la posición guardada.

- **Voces del dispositivo:** reproducción por fragmentos, pausa y continuación. Las voces disponibles dependen del sistema. Las etiquetadas como «en línea» pueden enviar texto al proveedor.
- **Local sin conexión:** crea WAV descargables por partes en español, inglés, francés, alemán, italiano o portugués. La voz es sintética. El tiempo se estima con el rendimiento medido. Los archivos WAV sin comprimir pueden ocupar bastante espacio.
- Para traducir, selecciona el idioma original y después el de destino. **Inglés → español** incluye el modelo local [Bergamot / Firefox Translations](vendor/translation/NOTICE.md) (MPL-2.0), cargado solo cuando se utiliza. Otros pares dependen de la API [Translator](https://developer.chrome.com/docs/ai/translator-api) del navegador y pueden necesitar una descarga inicial. El lector omite las páginas sin texto; los escaneos requieren OCR previo.

## Compatibilidad y funcionamiento local

OpenBook está pensado para **Chrome o Edge de escritorio actualizado** y para abrirse directamente desde `file://`, sin servidor local, sin proceso de compilación y sin CDN. **Estado de pruebas:** se probó en **Google Chrome de escritorio** (incluida la carga real por `file://` y la suite automatizada de la biblioteca); **Microsoft Edge no estaba instalado en el entorno de pruebas**, por lo que no se validó en ese navegador, aunque la aplicación y el lanzador lo contemplan (el lanzador busca Edge y, si no está, usa Chrome). No hay soporte declarado para Firefox, Safari ni navegadores móviles; el proyecto tampoco declara una versión mínima de Chrome o Edge.

| Función | Ejecución | Requisitos y notas |
| --- | --- | --- |
| Biblioteca, lector, notas, dibujo y exportación PDF | Local, en el navegador | Chrome de escritorio (probado); Edge de escritorio (previsto, no validado en este entorno). PDF.js y pdf-lib se cargan desde `vendor/`; no hay peticiones de red en el código de la aplicación. |
| OCR en español e inglés | Local, bajo demanda | Tesseract.js 7, sus núcleos WASM y los modelos `eng`/`spa` viven en `vendor/ocr/`. Funciona desde `file://` mediante un worker creado a partir de un Blob local. |
| Traducción inglés → español | Local, bajo demanda | Modelo Bergamot / Firefox Translations incluido en `vendor/translation/` (unos 36,4 MB). Se carga al primer uso y requiere un navegador con `WebAssembly`, `Worker` desde Blob y `DecompressionStream`. |
| Otros pares de traducción | Depende del navegador | Se delegan en la API Translator del navegador. Pueden no estar disponibles o necesitar una descarga inicial de idioma; no forman parte del paquete offline. |
| Voces del dispositivo | Web Speech API del navegador y sistema | Dependen de las voces instaladas en el sistema. Las voces marcadas como «en línea» pueden enviar el texto al proveedor correspondiente. |
| Voz local y exportación WAV | Local y sin conexión | meSpeak/eSpeak incluido en `vendor/mespeak/`; no usa red, Worker ni AudioContext. Límites por exportación: 400 fragmentos, 150 000 caracteres y 128 MiB de PCM (aproximadamente 50 minutos a 1×). |
| Vincular carpeta | API File System Access del navegador | Disponible en Chrome o Edge de escritorio (probado en Chrome). En el resto de casos el botón queda desactivado y la aplicación funciona solo con IndexedDB. |
| Instalador y lanzador de Windows | Local, sin administrador | Windows 10/11 de 64 bits con PowerShell 5.1. El lanzador busca Edge y, si no está instalado, usa Chrome. El `.exe` no está firmado: SmartScreen puede avisar; verifica `SHA256SUMS.txt` o usa el ZIP con `instalar.ps1`. |

La ejecución desde `file://` se apoya en decisiones concretas del proyecto: PDF.js utiliza su worker de respaldo en el hilo principal, el OCR y la traducción crean workers locales desde Blob y las voces locales cargan scripts clásicos. OpenBook no tiene servidor ni backend: las funciones locales descritas no envían datos fuera del equipo; las únicas salidas potenciales a la red son las que puede realizar el propio navegador al usar voces «en línea» o la API Translator.

El perfil del navegador determina qué biblioteca se ve: el modo portable usa el perfil normal del navegador, mientras que el instalador y `Iniciar-OpenBook.ps1` usan un perfil propio. Cambiar de perfil o de ruta sin restaurar una copia `datos-openbook/` hace que la biblioteca parezca vacía; usa **Vincular carpeta** antes del cambio.

## Datos, copia de seguridad y migración

El tema se guarda en `localStorage` y la colección, los PDF, apuntes, ajustes y audio en IndexedDB. **Antes de cambiar de perfil, navegador, carpeta o equipo, crea una copia con Vincular carpeta.** Usa siempre el mismo perfil y la misma ruta. Si borras los datos del navegador o usas modo privado, puedes perder la colección local.

| Almacén | Contenido |
| --- | --- |
| `localStorage` | Tema seleccionado (`theme`) y calibración de velocidad de la voz por idioma (`wav:<idioma>`). |
| IndexedDB `OpenBook` (versión 2) | Almacén `library`: catálogo de estantes y libros, audios WAV y referencia a la carpeta vinculada. Almacén `files`: un PDF por libro. Almacén `notes`: apuntes y ajustes asociados a cada libro. |
| `datos-openbook/` | Copia portable creada al vincular una carpeta: `biblioteca.json`, un PDF por libro, un JSON de apuntes por libro y los WAV generados. |

### Vincular, reconectar y restaurar

En Chrome o Edge de escritorio, pulsa **Vincular carpeta** y elige la carpeta de OpenBook. Se creará `datos-openbook/` con `biblioteca.json`, un PDF por libro, sus apuntes JSON y el audio WAV generado. Si el navegador pide permiso al volver, pulsa **Reconectar carpeta**. Con la biblioteca vacía puedes restaurar la copia eligiendo de nuevo su carpeta padre. Los archivos antiguos no se borran de la copia cuando quitas un libro o reemplazas su audio. No publiques esa carpeta en GitHub; además, `datos-openbook/` está excluida en `.gitignore`.

- La restauración solo se ofrece cuando la biblioteca local está vacía y la aplicación valida el catálogo y los archivos antes de incorporarlos.
- Si la carpeta contiene otra colección distinta, OpenBook rechaza la restauración para no mezclar ambas; elige una carpeta diferente.
- **Vincular carpeta copia, no mueve**: los archivos originales del perfil anterior siguen donde estaban.
- Al quitar un libro de la biblioteca tampoco se elimina el PDF original que hayas añadido.

### Actualizar o migrar de versión

- Si actualizas con el instalador sobre la misma carpeta de aplicación y el mismo perfil, la biblioteca se conserva sin pasos extra. Aun así, haz una copia con **Vincular carpeta** antes de actualizar.
- Antes de actualizar o cambiar de equipo, navegador, perfil o ruta, vincula la carpeta para mantener una copia portable actualizada de la colección.
- Conserva el mismo perfil del navegador y la misma ruta de la carpeta de OpenBook. Si cambias de equipo, navegador, perfil o ruta, usa la copia `datos-openbook/` para restaurar la colección con la biblioteca vacía.
- Si el navegador solicita permiso al volver a abrir la aplicación, pulsa **Reconectar carpeta**.
- La base local usa IndexedDB `OpenBook` versión 2. Al abrir datos de una versión anterior, la aplicación crea los almacenes que falten, traslada los PDFs incrustados en el catálogo (`book.file`) al almacén `files` y retira las fichas de demostración antiguas que no tienen un PDF asociado. No existe otro importador general fuera de la restauración desde `datos-openbook/`.

## Estructura del proyecto

```text
index.html                 Punto de entrada; se abre directamente en Chrome o Edge
app.js                     Biblioteca, estantes, importación y coordinación general
notes.js, study.js, ...    Lector, anotaciones, búsqueda, traducción y voz
*.css                      Temas y estilos de la interfaz
assets/                    Iconos, texturas, capturas de temas y recursos gráficos
vendor/                    Dependencias locales y sus textos de licencia
THIRD-PARTY-NOTICES.md     Resumen de licencias y procedencia de terceros
INSTALACION-WINDOWS.md     Guía del instalador .exe, ZIP + PowerShell y migración
instalar.ps1               Instalador/desinstalador local por línea de comandos
packaging/                 Lista permitida, lanzadores, compilación del .exe y pruebas
tests/                     QA reproducible con Chrome real (no se incluye en el paquete)
dist/                      Artefactos generados de la release (excluido de Git)
```

## Créditos y licencias de terceros

OpenBook utiliza componentes de terceros. Sus licencias, procedencia conocida y textos completos se documentan en [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) y en los archivos `NOTICE.md` y `LICENSE*` de `vendor/`.

- Las miniaturas de PDF utilizan PDF.js, distribuido con su [licencia Apache 2.0](vendor/pdfjs/LICENSE).
- La exportación utiliza pdf-lib 1.17.1, distribuido con su [licencia MIT](vendor/pdf-lib/LICENSE.md).
- El OCR carga bajo demanda [Tesseract.js 7 y los modelos locales de español e inglés](vendor/ocr/NOTICE.md) (Apache-2.0) y Leptonica (BSD-2-Clause).
- La síntesis local utiliza [meSpeak/eSpeak](vendor/mespeak/NOTICE.md), con [licencia GPLv3](vendor/mespeak/LICENSE.txt). El motor y la voz se cargan bajo demanda. [Piper](https://github.com/OHF-Voice/piper1-gpl) es una alternativa neuronal local que requiere modelos adicionales y no está integrada en esta versión.
- La traducción inglés → español utiliza [Bergamot / Firefox Translations](vendor/translation/NOTICE.md) bajo licencia MPL-2.0.
