# Instalación de OpenBook en Windows

OpenBook es un sitio local (`index.html` + recursos estáticos) que se abre directamente con `file://`, sin servidor y sin conexión. Esta guía cubre el instalador `.exe`, la alternativa con el ZIP y PowerShell, la actualización, la desinstalación y cómo conservar la biblioteca anterior.

## Requisitos

- Windows 10 u 11 de 64 bits con Windows PowerShell 5.1 (incluido en el sistema).
- Microsoft Edge o Google Chrome de escritorio. OpenBook usa un perfil de navegador propio; no modifica tu perfil habitual ni necesita Internet para funcionar.
- No requiere privilegios de administrador. Todo se instala en carpetas del usuario.

## Qué instala y qué no toca

Con los valores por defecto:

| Elemento | Ruta |
| --- | --- |
| Aplicación | `%LOCALAPPDATA%\OpenBook\App` |
| Perfil de navegador propio | `%LOCALAPPDATA%\OpenBook\PerfilNavegador` |
| Accesos directos propios | `%APPDATA%\Microsoft\Windows\Start Menu\Programs\OpenBook\OpenBook.lnk` y `Desinstalar OpenBook.lnk` |

- No pide permisos de administrador, no escribe en el Registro de Windows, no crea iconos en el Escritorio y no abre puertos ni instala servicios.
- No modifica el perfil personal de Chrome, Edge o Firefox. El lanzador abre Edge/Chrome con `--user-data-dir="<perfil propio>"`.
- No reemplaza accesos directos existentes: si `OpenBook.lnk` ya existe en esa carpeta del Menú Inicio y no apunta a esta instalación, se conserva y solo se muestra un aviso.
- No descarga nada durante la instalación ni durante el uso normal. Las traducciones locales, OCR y voz ya viajan en el paquete.
- La desinstalación nunca borra el perfil de navegador, la biblioteca ni las copias `datos-openbook`.

## Opción 1: instalador `.exe` (recomendada)

1. Ejecuta `OpenBook-Setup-<versión>.exe` (doble clic). Windows puede mostrar un aviso de SmartScreen porque el ejecutable no está firmado con un certificado comercial; no desactives las protecciones del sistema. Si quieres comprobar el archivo antes de abrirlo, compara su SHA-256 con `SHA256SUMS.txt`:

   ```powershell
   Get-FileHash .\OpenBook-Setup-1.0.0.exe -Algorithm SHA256
   Get-Content .\SHA256SUMS.txt
   ```

2. En la ventana del instalador revisa la carpeta de destino y pulsa **Instalar** (o **Actualizar** si ya existe una instalación en esa carpeta). Puedes desmarcar la creación de accesos en el Menú Inicio o la apertura automática.
3. Al terminar, OpenBook se abre en Edge o Chrome con su perfil propio. Si ya tenías una biblioteca, sigue el apartado [Conservar la biblioteca anterior](#conservar-la-biblioteca-anterior).

También acepta opciones por línea de comandos:

```powershell
# Instalación silenciosa en las rutas por defecto
.\OpenBook-Setup-1.0.0.exe /S

# Ruta y perfil personalizados, sin accesos directos y sin abrir el navegador
.\OpenBook-Setup-1.0.0.exe /S /D="D:\Mis apps\OpenBook\App" /Perfil="D:\Mis apps\OpenBook\Perfil" /SinAccesos /NoIniciar

# Desinstalar (conserva perfil y datos)
.\OpenBook-Setup-1.0.0.exe /S /Desinstalar /D="D:\Mis apps\OpenBook\App"
```

Opciones del `.exe`: `/S` (silencioso), `/D=<carpeta>` o `/Destino=<carpeta>`, `/Perfil=<carpeta>`, `/SinAccesos`, `/NoIniciar`, `/Desinstalar`, `/?` (ayuda).

## Opción 2: ZIP + PowerShell local

El ZIP contiene la aplicación completa, los lanzadores y este documento. Puedes usarlo de dos formas:

- **Instalar con un comando** (crea la misma instalación que el `.exe`, sin administrador):

  ```powershell
  # Extrae el ZIP en una carpeta cualquiera y, dentro de ella:
  powershell -NoProfile -ExecutionPolicy Bypass -File .\instalar.ps1
  ```

  También puedes hacer doble clic en `Instalar-OpenBook.cmd` dentro del ZIP extraído. Opciones de `instalar.ps1`: `-Destino`, `-Perfil`, `-SinAccesos`, `-NoIniciar`, `-Desinstalar`, `-Ayuda`.

- **Uso portable, sin instalar**: extrae el ZIP y abre `index.html` con Chrome o Edge. Ten en cuenta que así usas el perfil normal del navegador; para usar un perfil propio puedes ejecutar `Iniciar-OpenBook.ps1` (crea `%LOCALAPPDATA%\OpenBook\PerfilNavegador`) o instalar con `instalar.ps1`.

Desde el repositorio también funciona el mismo comando:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\instalar.ps1
```

### Rutas personalizadas

`-Destino` y `-Perfil` deben ser carpetas distintas que no se contengan entre sí. El perfil no puede coincidir ni solaparse con los perfiles personales de Chrome, Edge o Firefox. La carpeta de destino debe estar vacía o ser una instalación OpenBook existente; si contiene otros archivos, el instalador se detiene sin modificarla.

## Cómo se abre OpenBook

- **Menú Inicio → OpenBook → OpenBook**, o el acceso directo `OpenBook.lnk`.
- Ejecutando `Iniciar-OpenBook.ps1` dentro de la carpeta de la aplicación (o del ZIP extraído):

  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File .\Iniciar-OpenBook.ps1
  ```

El lanzador busca Edge y, si no está, Chrome; crea si hace falta el perfil propio y abre la URL `file:///.../App/index.html` con ese perfil. La barra de direcciones del navegador muestra la ruta `file://` exacta que está usando OpenBook. Si un día no encuentra el navegador, muestra un mensaje claro; no recurre al perfil personal del navegador por defecto.

## Conservar la biblioteca anterior

La biblioteca activa de OpenBook (colección, PDF, apuntes, ajustes y audio) vive en **IndexedDB/localStorage del perfil del navegador**, asociada a la ruta `file://` desde la que se abre `index.html`. Por eso conviene usar siempre el mismo perfil y la misma ruta. La instalación nueva usa un **perfil propio** (`%LOCALAPPDATA%\OpenBook\PerfilNavegador`), distinto del perfil personal donde quizá tenías la biblioteca si antes abrías `index.html` con doble clic. Instalar no borra nada de la instalación anterior, pero tampoco mezcla automáticamente los datos de perfiles distintos.

### Antes de cambiar de carpeta, de perfil o de equipo

1. Abre tu OpenBook anterior **igual que siempre** (mismo navegador, mismo perfil y misma ruta `file://`; puedes comprobar la ruta en la barra de direcciones).
2. Pulsa **Vincular carpeta** (abajo a la izquierda). Elige una carpeta padre que no sea la carpeta de la aplicación, por ejemplo `Documentos\OpenBook-Copia`. OpenBook creará dentro `datos-openbook\` con `biblioteca.json`, un PDF por libro, sus apuntes `.json` y los WAV.
3. Espera a que el botón muestre **Copia local en datos-openbook** o **Carpeta vinculada**. Esa carpeta es tu copia de seguridad portable; no la borres.
4. Instala o actualiza OpenBook y ábrelo con el lanzador nuevo. La biblioteca aparecerá vacía porque el perfil es nuevo.
5. En el OpenBook nuevo pulsa **Vincular carpeta** y elige la **misma carpeta padre** del paso 2 (la que contiene `datos-openbook`). Confirma la restauración de los libros y apuntes. La biblioteca queda copiada en el perfil nuevo y seguirá vinculada a esa carpeta.
6. La carpeta y el acceso directo antiguos no se tocan: puedes conservarlos como respaldo o eliminarlos manualmente cuando hayas comprobado que todo está restaurado.

Notas:

- La restauración desde `datos-openbook` solo se ofrece cuando la biblioteca del perfil nuevo está vacía. Si ya añadiste libros en el perfil nuevo, no se sobrescribe la copia: usa una instalación/perfil nuevos para restaurar.
- **Vincular carpeta copia, no mueve**: los archivos originales del perfil anterior siguen donde estaban. Si el navegador pide permiso al volver a abrir, pulsa **Reconectar carpeta**.
- Si solo actualizas con el instalador manteniendo la misma carpeta de aplicación y el mismo perfil, la biblioteca se conserva sin pasos extra. Aun así, hacer una copia con **Vincular carpeta** antes de actualizar es la forma más segura.
- No publiques `datos-openbook` ni copias con PDF o apuntes personales.

## Actualizar

- Ejecuta el instalador nuevo (o `instalar.ps1` desde el ZIP nuevo) sobre la misma carpeta de aplicación. El instalador detecta `.openbook-install.json`, sustituye solo los archivos gestionados por OpenBook, elimina los obsoletos que figuraban en el manifiesto anterior y conserva el perfil, la biblioteca y cualquier archivo ajeno que hayas puesto en la carpeta.
- Antes de tocar nada, copia y verifica el paquete en una carpeta temporal; si algo falla, restaura los archivos anteriores automáticamente.
- Los accesos directos propios se actualizan solo si siguen apuntando a esta instalación. Un acceso directo ajeno o modificado por el usuario no se reemplaza.
- No se necesita desinstalar antes de actualizar.

## Desinstalar

- **Menú Inicio → OpenBook → Desinstalar OpenBook** (pide confirmación), o
- `Desinstalar-OpenBook.cmd` en la carpeta de la aplicación, o
- por comando:

  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File .\instalar.ps1 -Desinstalar
  # Si instalaste en otra ruta:
  powershell -NoProfile -ExecutionPolicy Bypass -File .\instalar.ps1 -Desinstalar -Destino "D:\Mis apps\OpenBook\App"
  ```

La desinstalación elimina únicamente los archivos gestionados que figuran en `.openbook-install.json` y los accesos directos propios que sigan apuntando a esa instalación. **No borra** `%LOCALAPPDATA%\OpenBook\PerfilNavegador`, ni tus copias `datos-openbook`, ni archivos no gestionados. Si quieres eliminar también la biblioteca activa, borra manualmente la carpeta del perfil cuando estés seguro; el perfil y las copias también quedan disponibles si reinstalas.

## Contenido del paquete y licencias

El empaquetado usa una lista permitida explícita (`packaging/app-files.txt`): HTML, CSS, JS y gráficos de la aplicación; las 10 texturas de estantería `assets/01-400.jpg`…`10-400.jpg`; `cement.jpg`, `dark.jpg`, `leaves.jpg`, `wood.jpg`, `openbook.svg` y `openbook.ico`; README, `THIRD-PARTY-NOTICES.md`, esta guía y los recursos y licencias de `vendor/` (PDF.js, pdf-lib, OCR/Tesseract, traducción Bergamot y voz meSpeak).

Nunca se empaquetan `.git`, `datos-openbook`, PDF personales, pruebas, `dist/` ni las 14 portadas demo sin uso (`1984`, `aleph`, `cien`, `cron`, `detect`, `don`, `ensayo`, `fic`, `meta`, `night`, `pedro`, `quij`, `ray`, `sombra`). El ZIP incluye `release-manifest.json` con el SHA-256 de cada archivo; el `.exe` lleva el ZIP incrustado y comprueba su SHA-256 antes de extraerlo.

## Regenerar los artefactos (comando único reproducible)

Desde la raíz del repositorio, sin descargar herramientas:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File packaging\build-release.ps1
```

Genera o actualiza en `dist/`:

- `OpenBook-<versión>.zip` (portable + instalable con `instalar.ps1`)
- `OpenBook-Setup-<versión>.exe` (instalador para usuario, compilado con `csc.exe` de .NET Framework incluido en Windows)
- `SHA256SUMS.txt`

La versión se toma de `packaging/version.txt` (o de `-Version X.Y.Z`). La carpeta `dist/` no se borra de forma global: el script solo escribe esos artefactos y no toca otros archivos, como el vídeo. `dist/` está excluido de Git en `.gitignore`.

Requisitos para regenerar: `THIRD-PARTY-NOTICES.md` presente en la raíz y los archivos de `packaging/app-files.txt` disponibles. El script falla con un mensaje claro si falta alguno, si `index.html` enlaza un recurso no incluido o si aparece una portada demo o un archivo prohibido.

Prueba automatizada de instalación, actualización, arranque y desinstalación en rutas temporales y perfil aislado (no toca el Escritorio, el Menú Inicio personal ni los datos reales):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File packaging\test-instalacion.ps1
```

La prueba usa Node.js solo para inspeccionar el arranque real de Chrome mediante DevTools; no forma parte del paquete distribuido.

## Solución de problemas

- **No aparece Edge ni Chrome**: instala Microsoft Edge o Google Chrome de escritorio. OpenBook no usa el navegador predeterminado si no es compatible porque necesita un perfil propio y acceso a carpetas locales.
- **SmartScreen o antivirus bloquea el `.exe`**: no desactives las protecciones. Verifica el SHA-256 con `SHA256SUMS.txt`; si tu política no permite ejecutables sin firmar, usa la opción 2 (ZIP + `instalar.ps1`).
- **Quiero ver qué hará antes de instalar**: `.\OpenBook-Setup-1.0.0.exe /?` muestra la ayuda; el código fuente del instalador está en `packaging/installer/OpenBookSetup.cs` y la lógica en `instalar.ps1`.
- **La biblioteca no aparece tras instalar**: es lo esperado si antes usabas el perfil personal del navegador. Sigue [Conservar la biblioteca anterior](#conservar-la-biblioteca-anterior).
