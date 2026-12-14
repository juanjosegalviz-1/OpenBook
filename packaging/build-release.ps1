<#
.SYNOPSIS
    Genera los artefactos de publicación de OpenBook: ZIP portable/instalable
    y OpenBook-Setup-<versión>.exe, ambos autocontenidos y sin descargas.

.DESCRIPTION
    Comando único reproducible (desde la raíz del repositorio):
        powershell -NoProfile -ExecutionPolicy Bypass -File packaging\build-release.ps1

    Solo empaqueta la lista permitida de packaging\app-files.txt más los
    lanzadores/instalador propios. Nunca incluye .git, datos personales,
    pruebas, dist/ ni las portadas demo sin uso. No borra dist/ de forma
    global: solo escribe/sobrescribe los artefactos OpenBook de esta versión
    y SHA256SUMS.txt.

    El .exe se compila con csc.exe (incluido en .NET Framework de Windows),
    sin Inno Setup ni NSIS y sin descargar herramientas. Incrusta el ZIP y
    comprueba su SHA-256 antes de extraerlo.

.PARAMETER Version
    Versión semver. Por defecto, packaging\version.txt.

.PARAMETER OutputDir
    Carpeta de salida. Por defecto, dist\ en la raíz del repositorio.

.PARAMETER MantenerTemporal
    Conserva la carpeta temporal de compilación para diagnóstico.
#>
[CmdletBinding()]
param(
    [string]$Version,
    [string]$OutputDir,
    [switch]$MantenerTemporal
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

$script:RaizRepo = Split-Path -Parent $PSScriptRoot
if (![string]::IsNullOrWhiteSpace($OutputDir)) {
    $script:Salida = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDir)
    $script:Salida = [System.IO.Path]::GetFullPath($script:Salida)
}
else {
    $script:Salida = Join-Path $script:RaizRepo 'dist'
}
if ([string]::IsNullOrWhiteSpace($Version)) {
    $Version = ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'version.txt'), [System.Text.Encoding]::UTF8)).Trim()
}
if ($Version -notmatch '^[0-9]+\.[0-9]+\.[0-9]+([+-][0-9A-Za-z][0-9A-Za-z.-]*)?$') {
    throw "Versión no válida: '$Version'. Usa formato semver, por ejemplo 1.0.0."
}

function Write-Paso {
    param([string]$Texto)
    Write-Host "[build] $Texto"
}

function Get-Sha256 {
    param([Parameter(Mandatory = $true)][string]$Ruta)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $fs = [System.IO.File]::OpenRead($Ruta)
        try { $hash = $sha.ComputeHash($fs) }
        finally { $fs.Dispose() }
        return ([BitConverter]::ToString($hash).Replace('-', '').ToLowerInvariant())
    }
    finally { $sha.Dispose() }
}

function Write-JsonUtf8 {
    param([Parameter(Mandatory = $true)][string]$Ruta, [Parameter(Mandatory = $true)]$Objeto)
    $json = $Objeto | ConvertTo-Json -Depth 8
    [System.IO.File]::WriteAllText($Ruta, $json + [Environment]::NewLine, (New-Object System.Text.UTF8Encoding($false)))
}

function Write-TextoUtf8Bom {
    param([Parameter(Mandatory = $true)][string]$Ruta, [Parameter(Mandatory = $true)][AllowEmptyString()][string]$Texto)
    [System.IO.File]::WriteAllText($Ruta, $Texto, (New-Object System.Text.UTF8Encoding($true)))
}

function Copy-ComoSeguro {
    param([Parameter(Mandatory = $true)][string]$Origen, [Parameter(Mandatory = $true)][string]$Destino)
    $padre = Split-Path -Parent $Destino
    if (!(Test-Path -LiteralPath $padre -PathType Container)) {
        New-Item -ItemType Directory -Path $padre -Force | Out-Null
    }
    Copy-Item -LiteralPath $Origen -Destination $Destino -Force
}

function Copy-Ps1ConBom {
    param([Parameter(Mandatory = $true)][string]$Origen, [Parameter(Mandatory = $true)][string]$Destino)
    $bytes = [System.IO.File]::ReadAllBytes($Origen)
    $tieneBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    if ($tieneBom) {
        Copy-ComoSeguro -Origen $Origen -Destino $Destino
    }
    else {
        $padre = Split-Path -Parent $Destino
        if (!(Test-Path -LiteralPath $padre -PathType Container)) { New-Item -ItemType Directory -Path $padre -Force | Out-Null }
        $bom = [byte[]]@(0xEF, 0xBB, 0xBF)
        $salida = New-Object byte[] ($bytes.Length + 3)
        [Array]::Copy($bom, 0, $salida, 0, 3)
        [Array]::Copy($bytes, 0, $salida, 3, $bytes.Length)
        [System.IO.File]::WriteAllBytes($Destino, $salida)
    }
}

function Assert-RutaRelativaPublicacion {
    param([Parameter(Mandatory = $true)][string]$Ruta)
    if ([string]::IsNullOrWhiteSpace($Ruta)) { throw 'Ruta vacía en la lista permitida.' }
    if ($Ruta -match '[\*\?\<\>\|"]') { throw "Ruta no permitida en la lista: $Ruta" }
    if ($Ruta.StartsWith('/') -or $Ruta.StartsWith('\') -or $Ruta.Contains(':')) { throw "Ruta absoluta no permitida: $Ruta" }
    $segmentos = @($Ruta -split '[\\/]')
    foreach ($s in $segmentos) {
        if ($s -eq '' -or $s -eq '.' -or $s -eq '..') { throw "Ruta no permitida: $Ruta" }
        $sl = $s.ToLowerInvariant()
        if ($sl -eq '.git' -or $sl -eq 'dist' -or $sl -eq 'datos-openbook' -or $sl -eq 'packaging' -or $sl -eq 'pruebas' -or $sl -eq 'tests') {
            throw "Ruta prohibida en la lista de publicación: $Ruta"
        }
    }
    return ($segmentos -join '/')
}

function Get-EnsambladoZip {
    try { Add-Type -AssemblyName System.IO.Compression -ErrorAction Stop } catch { }
    try { Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop } catch { }
    if ($null -eq ('System.IO.Compression.ZipArchive' -as [type])) {
        throw 'No se pudo cargar System.IO.Compression.ZipArchive.'
    }
}

# ---------------------------------------------------------------------------
# 1. Validar herramientas y versión
# ---------------------------------------------------------------------------
$sys = $env:SystemRoot
if ([string]::IsNullOrWhiteSpace($sys)) { $sys = $env:windir }
$cscCandidatos = @(
    (Join-Path $sys 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
    (Join-Path $sys 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
)
$csc = $null
foreach ($c in $cscCandidatos) {
    if (Test-Path -LiteralPath $c -PathType Leaf) { $csc = $c; break }
}
if ($null -eq $csc) {
    throw 'No se encontró csc.exe de .NET Framework 4.x (C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe). Es necesario para compilar el instalador .exe sin descargar herramientas.'
}
$partsVersion = @((($Version -split '[-+]')[0]) -split '\.')
while ($partsVersion.Count -lt 4) { $partsVersion += '0' }
$versionAsm = ($partsVersion[0..3] -join '.')
foreach ($p in $partsVersion[0..3]) { if ($p -notmatch '^[0-9]+$') { throw "No se pudo derivar la versión numérica de ensamblado desde '$Version'." } }

Get-EnsambladoZip

$htmlRuta = Join-Path $script:RaizRepo 'index.html'
if (!(Test-Path -LiteralPath $htmlRuta -PathType Leaf)) { throw 'No se encontró index.html en la raíz del repositorio.' }
$iconoRuta = Join-Path $script:RaizRepo 'assets\openbook.ico'
if (!(Test-Path -LiteralPath $iconoRuta -PathType Leaf)) { throw 'No se encontró assets\openbook.ico.' }

# ---------------------------------------------------------------------------
# 2. Leer y validar la lista permitida
# ---------------------------------------------------------------------------
$listaRuta = Join-Path $PSScriptRoot 'app-files.txt'
if (!(Test-Path -LiteralPath $listaRuta -PathType Leaf)) { throw 'Falta packaging\app-files.txt.' }

$portadasDemo = @('1984.jpg', 'aleph.jpg', 'cien.jpg', 'cron.jpg', 'detect.jpg', 'don.jpg', 'ensayo.jpg', 'fic.jpg', 'meta.jpg', 'night.jpg', 'pedro.jpg', 'quij.jpg', 'ray.jpg', 'sombra.jpg')
$assetsPermitidos = @(
    'assets/01-400.jpg', 'assets/02-400.jpg', 'assets/03-400.jpg', 'assets/04-400.jpg', 'assets/05-400.jpg',
    'assets/06-400.jpg', 'assets/07-400.jpg', 'assets/08-400.jpg', 'assets/09-400.jpg', 'assets/10-400.jpg',
    'assets/cement.jpg', 'assets/dark.jpg', 'assets/leaves.jpg', 'assets/wood.jpg', 'assets/openbook.ico', 'assets/openbook.svg'
)
$extensionesProhibidas = @('.pdf', '.exe', '.zip', '.lnk', '.db', '.sqlite', '.sqlite3', '.log', '.tmp')

$entradas = New-Object System.Collections.ArrayList
$vistos = @{}
foreach ($linea in [System.IO.File]::ReadAllLines($listaRuta, [System.Text.Encoding]::UTF8)) {
    $t = $linea.Trim()
    if ($t -eq '' -or $t.StartsWith('#')) { continue }
    $rel = Assert-RutaRelativaPublicacion ($t -replace '\\', '/')
    $clave = $rel.ToLowerInvariant()
    if ($vistos.ContainsKey($clave)) { throw "Ruta duplicada en packaging\app-files.txt: $rel" }
    if ($rel -match '^assets/') {
        if ($assetsPermitidos -notcontains $rel) {
            throw "Recurso de assets/ no autorizado por el inventario de publicación: $rel. Solo se permiten las 10 texturas 01-400..10-400, cement/dark/leaves/wood, openbook.svg y openbook.ico."
        }
    }
    $nombre = [System.IO.Path]::GetFileName($rel)
    if ($portadasDemo -contains $nombre.ToLowerInvariant()) { throw "Portada demo sin uso prohibida en el paquete: $rel" }
    $ext = [System.IO.Path]::GetExtension($rel).ToLowerInvariant()
    if ($extensionesProhibidas -contains $ext) { throw "Extensión prohibida en el paquete: $rel" }
    if ($rel -match '(^|/)(datos-openbook|\.git|tests?|pruebas)(/|$)') { throw "Ruta prohibida en el paquete: $rel" }
    $origen = Join-Path $script:RaizRepo ($rel -replace '/', '\')
    if (!(Test-Path -LiteralPath $origen -PathType Leaf)) {
        if ($rel -eq 'THIRD-PARTY-NOTICES.md') {
            throw "Falta THIRD-PARTY-NOTICES.md en la raíz del repositorio. Es obligatorio incluirlo antes de generar los artefactos."
        }
        throw "Falta el archivo permitido '$rel' en el repositorio."
    }
    $vistos[$clave] = $true
    [void]$entradas.Add((New-Object PSObject -Property @{ Rel = $rel; Origen = $origen }))
}

$obligatorios = @(
    'index.html', 'README.md', 'THIRD-PARTY-NOTICES.md', 'INSTALACION-WINDOWS.md', 'assets/openbook.ico', 'assets/openbook.svg',
    'vendor/pdfjs/LICENSE', 'vendor/pdf-lib/NOTICE.md', 'vendor/pdf-lib/LICENSE.md',
    'vendor/pdf-lib/LICENSE-pako-zlib.txt', 'vendor/pdf-lib/LICENSE-pako.txt', 'vendor/pdf-lib/LICENSE-standard-fonts.md',
    'vendor/pdf-lib/LICENSE-tslib.txt', 'vendor/pdf-lib/LICENSE-upng.txt',
    'vendor/ocr/NOTICE.md', 'vendor/ocr/LICENSE-tesseract.txt', 'vendor/ocr/LICENSE-leptonica.txt', 'vendor/ocr/LICENSE-tessdata.txt',
    'vendor/ocr/LICENSE-tesseract.js.txt', 'vendor/ocr/LICENSE-tesseract.js-core.txt', 'vendor/ocr/LICENSE-third-party.txt',
    'vendor/translation/NOTICE.md', 'vendor/translation/LICENSE-MPL-2.0.txt',
    'vendor/mespeak/NOTICE.md', 'vendor/mespeak/LICENSE.txt', 'vendor/mespeak/COPYING'
)
foreach ($req in $obligatorios) {
    if (!$vistos.ContainsKey($req.ToLowerInvariant())) { throw "La lista permitida no incluye el archivo obligatorio '$req'." }
}

# Comprobar que los recursos locales enlazados desde index.html están en la lista.
$html = [System.IO.File]::ReadAllText($htmlRuta, [System.Text.Encoding]::UTF8)
foreach ($m in [regex]::Matches($html, '(?:src|href)="([^"]+)"')) {
    $ref = $m.Groups[1].Value
    if ($ref -match '^(https?:|data:|#|mailto:)') { continue }
    $ref = ($ref -split '[?#]')[0]
    if ($ref -match '^[A-Za-z][A-Za-z0-9+.-]*:') { continue }
    $refRel = $ref.TrimStart('./').Replace('\', '/')
    if (!$vistos.ContainsKey($refRel.ToLowerInvariant())) {
        throw "index.html referencia '$ref' y no está en packaging\app-files.txt."
    }
}

# ---------------------------------------------------------------------------
# 3. Preparar staging (solo lista permitida + lanzadores + documentación)
# ---------------------------------------------------------------------------
$temporal = Join-Path ([System.IO.Path]::GetTempPath()) ('OpenBook-build-' + [Guid]::NewGuid().ToString('N'))
$stage = Join-Path $temporal 'paquete'
$salidaTmp = Join-Path $temporal 'salida'
$mantener = [bool]$MantenerTemporal
# Fecha fija válida para el formato ZIP (rango DOS: 1980-01-01 a 2107-12-31).
# Se aplica solo a la copia de staging y a las entradas del ZIP; las fuentes no se tocan.
$fechaFija = New-Object DateTimeOffset(2026, 1, 1, 0, 0, 0, [TimeSpan]::Zero)
$fechaZipMinima = New-Object DateTime(1980, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)

try {
    New-Item -ItemType Directory -Path $stage -Force | Out-Null
    New-Item -ItemType Directory -Path $salidaTmp -Force | Out-Null
    Write-Paso "Preparando $($entradas.Count) archivos permitidos..."

    foreach ($e in $entradas) {
        $destino = Join-Path $stage ($e.Rel -replace '/', '\')
        if ([System.IO.Path]::GetExtension($e.Rel).ToLowerInvariant() -eq '.ps1') {
            Copy-Ps1ConBom -Origen $e.Origen -Destino $destino
        }
        else {
            Copy-ComoSeguro -Origen $e.Origen -Destino $destino
        }
    }

    $extras = @(
        @{ Dest = 'Iniciar-OpenBook.ps1'; Origen = (Join-Path $PSScriptRoot 'Iniciar-OpenBook.ps1'); EsPs1 = $true },
        @{ Dest = 'Instalar-OpenBook.cmd'; Origen = (Join-Path $PSScriptRoot 'Instalar-OpenBook.cmd'); EsPs1 = $false },
        @{ Dest = 'Desinstalar-OpenBook.cmd'; Origen = (Join-Path $PSScriptRoot 'Desinstalar-OpenBook.cmd'); EsPs1 = $false },
        @{ Dest = 'instalar.ps1'; Origen = (Join-Path $script:RaizRepo 'instalar.ps1'); EsPs1 = $true }
    )
    foreach ($x in $extras) {
        if (!(Test-Path -LiteralPath $x.Origen -PathType Leaf)) { throw "Falta el archivo auxiliar '$($x.Origen)'." }
        $destino = Join-Path $stage ([string]$x.Dest)
        if ($x.EsPs1) { Copy-Ps1ConBom -Origen $x.Origen -Destino $destino }
        else { Copy-ComoSeguro -Origen $x.Origen -Destino $destino }
    }

    # Generar release-manifest.json con huellas de todo el contenido del paquete.
    $archivosStage = @(Get-ChildItem -LiteralPath $stage -Recurse -File -Force | Sort-Object FullName)
    $entradasManifiesto = New-Object System.Collections.ArrayList
    $shaStage = @{}
    foreach ($f in $archivosStage) {
        $rel = $f.FullName.Substring($stage.Length + 1).Replace('\', '/')
        $sha = Get-Sha256 $f.FullName
        $shaStage[$rel.ToLowerInvariant()] = $sha
        [void]$entradasManifiesto.Add([ordered]@{ ruta = $rel; sha256 = $sha; bytes = [long]$f.Length })
    }
    $relManifiesto = [ordered]@{
        producto = 'OpenBook'
        esquema  = 1
        version  = $Version
        archivos = @($entradasManifiesto.ToArray())
    }
    $relManifiestoRuta = Join-Path $stage 'release-manifest.json'
    Write-JsonUtf8 -Ruta $relManifiestoRuta -Objeto $relManifiesto

    # Normalizar marcas temporales únicamente en la copia de staging. Un checkout
    # limpio o una copia externa pueden traer fechas anteriores a 1980 (p. ej. 1970),
    # que el formato ZIP no admite y harían fallar LastWriteTime al empaquetar.
    Write-Paso 'Normalizando fechas de la copia de staging para compatibilidad ZIP...'
    foreach ($item in @(Get-ChildItem -LiteralPath $stage -Recurse -Force | Sort-Object { $_.FullName.Length } -Descending)) {
        try { $item.LastWriteTimeUtc = $fechaFija.UtcDateTime }
        catch { throw "No se pudo normalizar la fecha de staging de '$($item.FullName)': $($_.Exception.Message)" }
    }
    try { (Get-Item -LiteralPath $stage).LastWriteTimeUtc = $fechaFija.UtcDateTime } catch { }

    # Verificación final del inventario staging: nada fuera de la lista permitida.
    $permitidosFinal = @{}
    foreach ($e in $entradas) { $permitidosFinal[$e.Rel.ToLowerInvariant()] = $true }
    foreach ($x in $extras) { $permitidosFinal[[string]$x.Dest.ToLowerInvariant()] = $true }
    $permitidosFinal['release-manifest.json'] = $true
    $todosStage = @(Get-ChildItem -LiteralPath $stage -Recurse -File -Force | Sort-Object FullName)
    $bytesTotales = [long]0
    foreach ($f in $todosStage) {
        $rel = $f.FullName.Substring($stage.Length + 1).Replace('\', '/')
        if (!$permitidosFinal.ContainsKey($rel.ToLowerInvariant())) { throw "Archivo no autorizado detectado en el staging: $rel" }
        $ext = [System.IO.Path]::GetExtension($rel).ToLowerInvariant()
        if ($extensionesProhibidas -contains $ext) { throw "Extensión prohibida detectada en el staging: $rel" }
        if ($rel -match '(^|/)(\.git|datos-openbook|dist|packaging|tests?|pruebas)(/|$)') { throw "Ruta prohibida detectada en el staging: $rel" }
        if ($portadasDemo -contains $f.Name.ToLowerInvariant()) { throw "Portada demo detectada en el staging: $rel" }
        if ($f.LastWriteTimeUtc -lt $fechaZipMinima -or $f.LastWriteTimeUtc -gt $fechaFija.UtcDateTime.AddDays(1)) {
            throw "El archivo de staging '$rel' conserva una fecha no válida para ZIP: $($f.LastWriteTimeUtc.ToString('o'))"
        }
        $bytesTotales += $f.Length
    }
    Write-Paso "Staging verificado: $($todosStage.Count) archivos, $([math]::Round($bytesTotales / 1MB, 2)) MB (fechas normalizadas a $($fechaFija.ToString('yyyy-MM-dd')))."

    # -----------------------------------------------------------------------
    # 4. ZIP determinista con marca de tiempo fija (nunca anterior a 1980)
    # -----------------------------------------------------------------------
    $zipNombre = "OpenBook-$Version.zip"
    $zipTmp = Join-Path $salidaTmp $zipNombre
    Write-Paso "Creando $zipNombre..."
    $fs = [System.IO.File]::Open($zipTmp, [System.IO.FileMode]::Create, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
    try {
        $zip = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create, $true)
        try {
            foreach ($f in $todosStage) {
                $rel = $f.FullName.Substring($stage.Length + 1).Replace('\', '/')
                $entrada = $zip.CreateEntry($rel, [System.IO.Compression.CompressionLevel]::Optimal)
                $entrada.LastWriteTime = $fechaFija
                $destinoStream = $entrada.Open()
                try {
                    $origenStream = [System.IO.File]::OpenRead($f.FullName)
                    try { $origenStream.CopyTo($destinoStream) }
                    finally { $origenStream.Dispose() }
                }
                finally { $destinoStream.Dispose() }
            }
        }
        finally { $zip.Dispose() }
    }
    finally { $fs.Dispose() }

    # Comprobar que todas las entradas del ZIP tienen la fecha fija segura (>= 1980).
    $zipVerificacion = [System.IO.Compression.ZipFile]::OpenRead($zipTmp)
    try {
        foreach ($entradaZip in $zipVerificacion.Entries) {
            $fechaEntrada = $entradaZip.LastWriteTime
            if ($fechaEntrada.Year -lt 1980 -or $fechaEntrada.Year -gt 2107) {
                throw "El ZIP contiene una entrada con fecha fuera del rango válido: '$($entradaZip.FullName)' = $($fechaEntrada.ToString('o'))."
            }
            if ($fechaEntrada.Date -ne $fechaFija.Date) {
                throw "La entrada '$($entradaZip.FullName)' no recibió la fecha fija esperada: $($fechaEntrada.ToString('o'))."
            }
        }
    }
    finally { $zipVerificacion.Dispose() }
    $zipSha = Get-Sha256 $zipTmp

    # -----------------------------------------------------------------------
    # 5. Compilar OpenBook-Setup-<versión>.exe con csc (sin descargas)
    # -----------------------------------------------------------------------
    $exeNombre = "OpenBook-Setup-$Version.exe"
    $exeTmp = Join-Path $salidaTmp $exeNombre
    $csRuta = Join-Path $PSScriptRoot 'installer\OpenBookSetup.cs'
    $manifestRuta = Join-Path $PSScriptRoot 'installer\app.manifest'
    foreach ($req in @($csRuta, $manifestRuta)) { if (!(Test-Path -LiteralPath $req -PathType Leaf)) { throw "Falta el archivo del instalador: $req" } }

    $assemblyInfoRuta = Join-Path $temporal 'BuildInfo.g.cs'
    $assemblyInfo = @"
using System.Reflection;
[assembly: AssemblyTitle("OpenBook Setup")]
[assembly: AssemblyDescription("Instalador local de OpenBook para Windows")]
[assembly: AssemblyProduct("OpenBook")]
[assembly: AssemblyCompany("OpenBook")]
[assembly: AssemblyCopyright("OpenBook")]
[assembly: AssemblyVersion("$versionAsm")]
[assembly: AssemblyFileVersion("$versionAsm")]
[assembly: AssemblyInformationalVersion("$Version")]
namespace OpenBookSetup
{
    internal static class BuildInfo
    {
        public const string Version = "$Version";
        public const string PayloadSha256 = "$zipSha";
    }
}
"@
    Write-TextoUtf8Bom -Ruta $assemblyInfoRuta -Texto $assemblyInfo

    Write-Paso "Compilando $exeNombre con csc.exe (sin administrador)..."
    $cscArgs = @(
        '/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/codepage:65001',
        ('/win32manifest:' + $manifestRuta),
        ('/win32icon:' + $iconoRuta),
        '/reference:System.dll',
        '/reference:System.Core.dll',
        '/reference:System.Windows.Forms.dll',
        '/reference:System.Drawing.dll',
        '/reference:System.IO.Compression.dll',
        '/reference:System.IO.Compression.FileSystem.dll',
        '/reference:System.Web.Extensions.dll',
        ('/resource:' + $zipTmp + ',OpenBook.payload.zip'),
        ('/out:' + $exeTmp),
        $csRuta,
        $assemblyInfoRuta
    )
    $salidaCsc = @(& $csc @cscArgs 2>&1 | ForEach-Object { [string]$_ })
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $exeTmp -PathType Leaf)) {
        throw "csc.exe falló (código $LASTEXITCODE):`n$($salidaCsc -join "`n")"
    }
    if ($salidaCsc.Count -gt 0) {
        foreach ($linea in $salidaCsc) { if ($linea.Trim() -ne '') { Write-Host "[csc] $linea" } }
    }
    $exeSha = Get-Sha256 $exeTmp

    # -----------------------------------------------------------------------
    # 6. Publicar en dist/ sin borrar el resto de contenido (p. ej. vídeo)
    # -----------------------------------------------------------------------
    if (!(Test-Path -LiteralPath $script:Salida -PathType Container)) {
        New-Item -ItemType Directory -Path $script:Salida -Force | Out-Null
    }
    $zipFinal = Join-Path $script:Salida $zipNombre
    $exeFinal = Join-Path $script:Salida $exeNombre
    Copy-Item -LiteralPath $zipTmp -Destination $zipFinal -Force
    Copy-Item -LiteralPath $exeTmp -Destination $exeFinal -Force
    $sumas = @(
        ($zipSha + '  ' + $zipNombre),
        ($exeSha + '  ' + $exeNombre)
    ) -join "`n"
    $sumasRuta = Join-Path $script:Salida 'SHA256SUMS.txt'
    [System.IO.File]::WriteAllText($sumasRuta, $sumas + "`n", (New-Object System.Text.UTF8Encoding($false)))

    Write-Paso 'Artefactos generados:'
    Write-Host ("  {0}  ({1:N0} bytes)  sha256 {2}" -f $zipFinal, (Get-Item -LiteralPath $zipFinal).Length, $zipSha)
    Write-Host ("  {0}  ({1:N0} bytes)  sha256 {2}" -f $exeFinal, (Get-Item -LiteralPath $exeFinal).Length, $exeSha)
    Write-Host ("  {0}" -f $sumasRuta)
    Write-Host ("[build] Contenido empaquetado: {0} archivos; sin .git, datos personales, pruebas ni portadas demo." -f $todosStage.Count)
}
finally {
    if (!$mantener) {
        if (Test-Path -LiteralPath $temporal) { Remove-Item -LiteralPath $temporal -Recurse -Force -ErrorAction SilentlyContinue }
    }
    else {
        Write-Host "[build] Temporal conservado en: $temporal"
    }
}
