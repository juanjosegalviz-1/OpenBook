<#
.SYNOPSIS
    Instalador local de OpenBook para Windows (sin administrador).

.DESCRIPTION
    Instala o actualiza OpenBook en una carpeta propia del usuario, crea un
    perfil de navegador aislado para la aplicación y accesos directos en el
    Menú Inicio. No modifica el perfil habitual de Chrome/Edge, no toca el
    Escritorio, no reemplaza accesos directos ajenos y no borra datos al
    desinstalar.

    También se puede ejecutar desde el ZIP extraído o desde el repositorio:
        powershell -NoProfile -ExecutionPolicy Bypass -File .\instalar.ps1

.PARAMETER Destino
    Carpeta donde se instalan los archivos de la aplicación.
    Por defecto: %LOCALAPPDATA%\OpenBook\App

.PARAMETER Perfil
    Carpeta del perfil de navegador propio de OpenBook. Debe estar fuera de
    Destino y no puede ser un perfil personal de Chrome, Edge o Firefox.
    Por defecto: %LOCALAPPDATA%\OpenBook\PerfilNavegador

.PARAMETER SinAccesos
    No crea accesos directos en el Menú Inicio.

.PARAMETER NoIniciar
    No abre OpenBook al terminar la instalación.

.PARAMETER Desinstalar
    Desinstala la aplicación y los accesos directos creados por el instalador.
    Conserva el perfil, la biblioteca y cualquier copia datos-openbook.

.PARAMETER Confirmar
    Muestra diálogos de confirmación y resultado (se usa desde los accesos
    directos del Menú Inicio y desde Desinstalar-OpenBook.cmd).

.PARAMETER DesdePaquete
    Uso interno del instalador .exe: carpeta temporal con el paquete extraído.

.PARAMETER Resultado
    Uso interno del instalador .exe: ruta de un JSON con el resultado.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File .\instalar.ps1

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File .\instalar.ps1 -NoIniciar -SinAccesos -Destino C:\Temp\OpenBook\App -Perfil C:\Temp\OpenBook\Perfil
#>
[CmdletBinding()]
param(
    [string]$Destino,
    [string]$Perfil,
    [switch]$SinAccesos,
    [switch]$NoIniciar,
    [switch]$Desinstalar,
    [switch]$Confirmar,
    [string]$DesdePaquete,
    [string]$Resultado,
    [switch]$Ayuda
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

$script:Producto = 'OpenBook'
$script:Esquema = 1
$script:Marcador = '.openbook-install.json'
$script:VersionMinima = '1.0.0'

# ---------------------------------------------------------------------------
# Utilidades generales
# ---------------------------------------------------------------------------

function Write-Paso {
    param([string]$Texto)
    Write-Host "[OpenBook] $Texto"
}

function Resolve-RutaCompleta {
    param([Parameter(Mandatory = $true)][string]$Ruta)
    if ([string]::IsNullOrWhiteSpace($Ruta)) { throw 'La ruta no puede estar vacía.' }
    if ($Ruta.IndexOf('"') -ge 0) { throw 'La ruta no puede contener comillas dobles.' }
    $resuelta = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Ruta)
    $resuelta = [System.IO.Path]::GetFullPath($resuelta)
    $raiz = [System.IO.Path]::GetPathRoot($resuelta)
    if ($resuelta.Length -gt $raiz.Length) { $resuelta = $resuelta.TrimEnd([char[]]@('\', '/')) }
    return $resuelta
}

function Test-MismaRuta {
    param([string]$A, [string]$B)
    $fa = (Resolve-RutaCompleta $A).TrimEnd([char[]]@('\', '/'))
    $fb = (Resolve-RutaCompleta $B).TrimEnd([char[]]@('\', '/'))
    return $fa.Equals($fb, [System.StringComparison]::OrdinalIgnoreCase)
}

function Test-RutaDentro {
    param([string]$Hijo, [string]$Padre)
    $h = (Resolve-RutaCompleta $Hijo).TrimEnd([char[]]@('\', '/'))
    $p = (Resolve-RutaCompleta $Padre).TrimEnd([char[]]@('\', '/'))
    if ($h.Equals($p, [System.StringComparison]::OrdinalIgnoreCase)) { return $true }
    return $h.StartsWith($p + '\', [System.StringComparison]::OrdinalIgnoreCase)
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
    $padre = Split-Path -Parent $Ruta
    if ($padre -and !(Test-Path -LiteralPath $padre -PathType Container)) {
        New-Item -ItemType Directory -Path $padre -Force | Out-Null
    }
    $utf8SinBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Ruta, $json + [Environment]::NewLine, $utf8SinBom)
}

function Show-Dialogo {
    param([string]$Texto, [string]$Titulo = 'OpenBook', [string]$Tipo = 'Info', [string]$Botones = 'OK', [string]$Icono = 'Information')
    Add-Type -AssemblyName System.Windows.Forms
    return [System.Windows.Forms.MessageBox]::Show($Texto, $Titulo, [System.Windows.Forms.MessageBoxButtons]$Botones, [System.Windows.Forms.MessageBoxIcon]$Icono)
}

function Get-PowerShellExe {
    $sys = $env:SystemRoot
    if ([string]::IsNullOrWhiteSpace($sys)) { $sys = $env:windir }
    if (![string]::IsNullOrWhiteSpace($sys)) {
        $candidato = Join-Path $sys 'System32\WindowsPowerShell\v1.0\powershell.exe'
        if (Test-Path -LiteralPath $candidato -PathType Leaf) { return $candidato }
    }
    $cmd = Get-Command powershell.exe -ErrorAction Stop
    return $cmd.Source
}

function Get-DestinoPorDefecto {
    if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
        throw 'No se pudo determinar LOCALAPPDATA. Indica una carpeta con -Destino.'
    }
    return Resolve-RutaCompleta (Join-Path $env:LOCALAPPDATA 'OpenBook\App')
}

function Get-PerfilPorDefecto {
    if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
        throw 'No se pudo determinar LOCALAPPDATA. Indica una carpeta con -Perfil.'
    }
    return Resolve-RutaCompleta (Join-Path $env:LOCALAPPDATA 'OpenBook\PerfilNavegador')
}

function Get-StartMenuPrograms {
    if ([string]::IsNullOrWhiteSpace($env:APPDATA)) { return $null }
    return Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
}

function Assert-RutaRelativaPermitida {
    param([Parameter(Mandatory = $true)][string]$Ruta)
    if ([string]::IsNullOrWhiteSpace($Ruta)) { throw 'El manifiesto contiene una ruta vacía.' }
    if ($Ruta -match '[\*\?\<\>\|"]') { throw "Ruta no permitida en el paquete: $Ruta" }
    if ($Ruta.StartsWith('/') -or $Ruta.StartsWith('\') -or $Ruta -match '^[A-Za-z]:' -or $Ruta.Contains(':')) {
        throw "Ruta absoluta no permitida en el paquete: $Ruta"
    }
    $segmentos = @($Ruta -split '[\\/]')
    if ($segmentos.Count -eq 0) { throw "Ruta no válida: $Ruta" }
    foreach ($s in $segmentos) {
        if ($s -eq '' -or $s -eq '.' -or $s -eq '..') { throw "Ruta no permitida en el paquete: $Ruta" }
        $sl = $s.ToLowerInvariant()
        if ($sl -eq '.git' -or $sl -eq 'datos-openbook' -or $sl -eq 'dist' -or $sl -eq '.openbook-install.json' -or $sl -eq '.openbook-install.json.tmp') {
            throw "Ruta prohibida en el paquete: $Ruta"
        }
    }
    if ($Ruta -match '(^|[\\/])(pruebas|tests|__pycache__|node_modules)([\\/]|$)') {
        throw "Ruta de pruebas o desarrollo no permitida en el paquete: $Ruta"
    }
    return ($segmentos -join '/')
}

function Assert-DestinoSeguro {
    param([Parameter(Mandatory = $true)][string]$Ruta)
    $p = Resolve-RutaCompleta $Ruta
    $raiz = [System.IO.Path]::GetPathRoot($p)
    if ($p.TrimEnd([char[]]@('\', '/')).Equals($raiz.TrimEnd([char[]]@('\', '/')), [System.StringComparison]::OrdinalIgnoreCase)) {
        throw 'No se puede instalar OpenBook en la raíz de una unidad.'
    }
    $sys = $env:SystemRoot
    if ([string]::IsNullOrWhiteSpace($sys)) { $sys = $env:windir }
    $prohibidas = New-Object System.Collections.ArrayList
    foreach ($x in @($sys, $(if ($sys) { Join-Path $sys 'System32' }), $env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:USERPROFILE, $env:LOCALAPPDATA, $env:APPDATA)) {
        if (![string]::IsNullOrWhiteSpace([string]$x)) { [void]$prohibidas.Add([string]$x) }
    }
    if (![string]::IsNullOrWhiteSpace($env:APPDATA)) {
        [void]$prohibidas.Add((Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu'))
    }
    foreach ($pro in $prohibidas) {
        if (Test-MismaRuta $p $pro) {
            throw "La carpeta de destino no puede ser '$pro'. Elige una subcarpeta propia, por ejemplo %LOCALAPPDATA%\OpenBook\App."
        }
    }
    if (![string]::IsNullOrWhiteSpace($sys) -and (Test-RutaDentro $p $sys)) {
        throw 'La carpeta de destino no puede estar dentro de la carpeta de Windows.'
    }
    if (![string]::IsNullOrWhiteSpace($env:APPDATA) -and (Test-RutaDentro $p (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu'))) {
        throw 'La carpeta de destino no puede estar dentro del Menú Inicio.'
    }
    return $p
}

function Assert-PerfilSeguro {
    param([Parameter(Mandatory = $true)][string]$RutaPerfil, [Parameter(Mandatory = $true)][string]$RutaDestino)
    $p = Resolve-RutaCompleta $RutaPerfil
    $raiz = [System.IO.Path]::GetPathRoot($p)
    if ($p.TrimEnd([char[]]@('\', '/')).Equals($raiz.TrimEnd([char[]]@('\', '/')), [System.StringComparison]::OrdinalIgnoreCase)) {
        throw 'El perfil de OpenBook no puede ser la raíz de una unidad.'
    }
    $sys = $env:SystemRoot
    if ([string]::IsNullOrWhiteSpace($sys)) { $sys = $env:windir }
    if (![string]::IsNullOrWhiteSpace($sys) -and (Test-RutaDentro $p $sys)) {
        throw 'El perfil de OpenBook no puede estar dentro de la carpeta de Windows.'
    }
    foreach ($x in @($env:ProgramFiles, ${env:ProgramFiles(x86)})) {
        if (![string]::IsNullOrWhiteSpace([string]$x) -and ((Test-MismaRuta $p ([string]$x)) -or (Test-RutaDentro $p ([string]$x)))) {
            throw "El perfil de OpenBook no puede estar en Archivos de programa ('$x'); elige una carpeta propia del usuario."
        }
    }
    foreach ($x in @($env:USERPROFILE, $env:LOCALAPPDATA, $env:APPDATA)) {
        if (![string]::IsNullOrWhiteSpace([string]$x)) {
            if ((Test-MismaRuta $p ([string]$x)) -or (Test-RutaDentro ([string]$x) $p)) {
                throw "El perfil de OpenBook debe ser una subcarpeta propia; no puede ser '$x' ni contenerla."
            }
        }
    }
    if ((Test-RutaDentro $p $RutaDestino) -or (Test-RutaDentro $RutaDestino $p)) {
        throw 'El perfil de navegador y la carpeta de la aplicación deben ser carpetas separadas (una no puede contener a la otra). Así las actualizaciones y la desinstalación nunca tocan tus datos.'
    }
    $reales = New-Object System.Collections.ArrayList
    if (![string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
        [void]$reales.Add((Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'))
        [void]$reales.Add((Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\User Data'))
    }
    if (![string]::IsNullOrWhiteSpace($env:APPDATA)) {
        [void]$reales.Add((Join-Path $env:APPDATA 'Mozilla\Firefox\Profiles'))
    }
    foreach ($rp in $reales) {
        $rpFull = Resolve-RutaCompleta ([string]$rp)
        if ((Test-RutaDentro $p $rpFull) -or (Test-RutaDentro $rpFull $p)) {
            throw "El perfil de OpenBook no puede coincidir ni solaparse con el perfil personal de tu navegador ('$rpFull'). Usa una carpeta independiente."
        }
    }
    if (![string]::IsNullOrWhiteSpace($env:APPDATA)) {
        $inicio = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu'
        if (Test-RutaDentro $p $inicio) { throw 'El perfil de OpenBook no puede estar dentro del Menú Inicio.' }
    }
    return $p
}

# ---------------------------------------------------------------------------
# Origen, manifiestos e instalación existente
# ---------------------------------------------------------------------------

function Get-FuenteInstalacion {
    param([Parameter(Mandatory = $true)][string]$RaizFuente)

    $lista = New-Object System.Collections.ArrayList
    $relManifiesto = Join-Path $RaizFuente 'release-manifest.json'
    $conManifiesto = Test-Path -LiteralPath $relManifiesto -PathType Leaf
    $version = ''

    if ($conManifiesto) {
        $textoRel = [System.IO.File]::ReadAllText($relManifiesto, [System.Text.Encoding]::UTF8)
        try { $rel = ConvertFrom-Json $textoRel } catch { throw "El manifiesto de publicación no es JSON válido: $relManifiesto" }
        if ([string]$rel.producto -ne $script:Producto -or [int]$rel.esquema -ne 1) {
            throw 'release-manifest.json no corresponde a OpenBook.'
        }
        $version = [string]$rel.version
        if ([string]::IsNullOrWhiteSpace($version)) { throw 'release-manifest.json no indica la versión.' }
        foreach ($a in @($rel.archivos)) {
            $ruta = Assert-RutaRelativaPermitida ([string]$a.ruta)
            $shaEsperado = ([string]$a.sha256).ToLowerInvariant()
            if ($shaEsperado -notmatch '^[0-9a-f]{64}$') { throw "Huella SHA-256 no válida para '$ruta' en release-manifest.json." }
            $origen = Join-Path $RaizFuente ($ruta -replace '/', '\')
            $origenFull = Resolve-RutaCompleta $origen
            if (!(Test-RutaDentro $origenFull $RaizFuente)) { throw "El archivo '$ruta' queda fuera de la carpeta del paquete." }
            if (!(Test-Path -LiteralPath $origenFull -PathType Leaf)) { throw "Falta el archivo '$ruta' en el paquete." }
            $sha = Get-Sha256 $origenFull
            if ($sha -ne $shaEsperado) { throw "El archivo '$ruta' no coincide con la huella de release-manifest.json. El paquete está dañado o fue modificado." }
            $bytes = (Get-Item -LiteralPath $origenFull).Length
            [void]$lista.Add((New-Object PSObject -Property @{ Ruta = $ruta; Origen = $origenFull; Sha256 = $sha; Bytes = [long]$bytes }))
        }
    }
    else {
        # Ejecución directa desde el repositorio: lista permitida explícita.
        $listaPermitida = Join-Path $RaizFuente 'packaging\app-files.txt'
        if (!(Test-Path -LiteralPath $listaPermitida -PathType Leaf)) {
            throw "No se encontró release-manifest.json ni packaging\app-files.txt en '$RaizFuente'. Ejecuta el script desde el repositorio o desde el ZIP oficial extraído."
        }
        $lineas = [System.IO.File]::ReadAllLines($listaPermitida, [System.Text.Encoding]::UTF8)
        foreach ($linea in $lineas) {
            $t = $linea.Trim()
            if ($t -eq '' -or $t.StartsWith('#')) { continue }
            $ruta = Assert-RutaRelativaPermitida $t
            $origen = Join-Path $RaizFuente ($ruta -replace '/', '\')
            $origenFull = Resolve-RutaCompleta $origen
            if (!(Test-RutaDentro $origenFull $RaizFuente)) { throw "El archivo '$ruta' queda fuera de la carpeta del proyecto." }
            if (!(Test-Path -LiteralPath $origenFull -PathType Leaf)) {
                throw "Falta '$ruta' en la lista permitida ($listaPermitida). Si es THIRD-PARTY-NOTICES.md, debe estar preparado antes de empaquetar."
            }
            $sha = Get-Sha256 $origenFull
            $bytes = (Get-Item -LiteralPath $origenFull).Length
            [void]$lista.Add((New-Object PSObject -Property @{ Ruta = $ruta; Origen = $origenFull; Sha256 = $sha; Bytes = [long]$bytes }))
        }
        $extras = @(
            @{ Ruta = 'Iniciar-OpenBook.ps1'; Relativo = 'packaging\Iniciar-OpenBook.ps1' },
            @{ Ruta = 'Instalar-OpenBook.cmd'; Relativo = 'packaging\Instalar-OpenBook.cmd' },
            @{ Ruta = 'Desinstalar-OpenBook.cmd'; Relativo = 'packaging\Desinstalar-OpenBook.cmd' },
            @{ Ruta = 'instalar.ps1'; Relativo = 'instalar.ps1' }
        )
        foreach ($e in $extras) {
            $ruta = Assert-RutaRelativaPermitida ([string]$e.Ruta)
            $origenFull = Resolve-RutaCompleta (Join-Path $RaizFuente ([string]$e.Relativo))
            if (!(Test-RutaDentro $origenFull $RaizFuente)) { throw "El archivo auxiliar '$($e.Relativo)' queda fuera de la carpeta del proyecto." }
            if (!(Test-Path -LiteralPath $origenFull -PathType Leaf)) { throw "Falta el archivo auxiliar necesario '$($e.Relativo)'." }
            $sha = Get-Sha256 $origenFull
            $bytes = (Get-Item -LiteralPath $origenFull).Length
            [void]$lista.Add((New-Object PSObject -Property @{ Ruta = $ruta; Origen = $origenFull; Sha256 = $sha; Bytes = [long]$bytes }))
        }
        $verFile = Join-Path $RaizFuente 'packaging\version.txt'
        if (Test-Path -LiteralPath $verFile -PathType Leaf) {
            $version = ([System.IO.File]::ReadAllText($verFile, [System.Text.Encoding]::UTF8)).Trim()
        }
        if ([string]::IsNullOrWhiteSpace($version)) { $version = '0.0.0-dev' }
    }

    $vistos = @{}
    foreach ($a in $lista) {
        $clave = $a.Ruta.ToLowerInvariant()
        if ($vistos.ContainsKey($clave)) { throw "La lista de archivos contiene una ruta duplicada: $($a.Ruta)" }
        $vistos[$clave] = $true
    }
    foreach ($req in @('index.html', 'README.md', 'THIRD-PARTY-NOTICES.md', 'instalar.ps1', 'Iniciar-OpenBook.ps1', 'Instalar-OpenBook.cmd', 'Desinstalar-OpenBook.cmd')) {
        if (!$vistos.ContainsKey($req.ToLowerInvariant())) { throw "La fuente de instalación no contiene el archivo obligatorio '$req'." }
    }
    return New-Object PSObject -Property @{ Version = $version; Archivos = @($lista.ToArray()); ConManifiesto = $conManifiesto }
}

function Get-InstalacionExistente {
    param([Parameter(Mandatory = $true)][string]$Carpeta)
    if (!(Test-Path -LiteralPath $Carpeta)) { return $null }
    if (!(Test-Path -LiteralPath $Carpeta -PathType Container)) {
        throw "La ruta de destino '$Carpeta' existe y no es una carpeta."
    }
    $hijos = @(Get-ChildItem -LiteralPath $Carpeta -Force -ErrorAction Stop)
    if ($hijos.Count -eq 0) { return $null }
    $marcador = Join-Path $Carpeta $script:Marcador
    if (!(Test-Path -LiteralPath $marcador -PathType Leaf)) {
        throw "La carpeta '$Carpeta' no está vacía y no es una instalación de OpenBook. No se modificó nada; elige otra carpeta."
    }
    $texto = [System.IO.File]::ReadAllText($marcador, [System.Text.Encoding]::UTF8)
    try { $m = ConvertFrom-Json $texto } catch { throw "El manifiesto de instalación '$marcador' está dañado y no es JSON válido." }
    try {
        $producto = [string]$m.producto
        $esquema = [int]$m.esquema
        $version = [string]$m.version
        $listaArchivos = @($m.archivos)
        $perfil = ''
        if ($null -ne $m.PSObject.Properties['perfil']) { $perfil = [string]$m.perfil }
        $accesos = @()
        if ($null -ne $m.PSObject.Properties['accesos']) {
            foreach ($x in @($m.accesos)) { if (![string]::IsNullOrWhiteSpace([string]$x)) { $accesos += [string]$x } }
        }
    }
    catch {
        throw "El manifiesto de instalación '$marcador' no tiene el formato esperado."
    }
    if ($producto -ne $script:Producto -or $esquema -ne 1 -or $listaArchivos.Count -eq 0) {
        throw "La carpeta '$Carpeta' contiene un manifiesto que no corresponde a una instalación válida de OpenBook."
    }
    $rutas = New-Object System.Collections.ArrayList
    $entradas = New-Object System.Collections.ArrayList
    foreach ($a in $listaArchivos) {
        try {
            $r = Assert-RutaRelativaPermitida ([string]$a.ruta)
            $sha = ''
            if ($null -ne $a.PSObject.Properties['sha256']) { $sha = ([string]$a.sha256).ToLowerInvariant() }
            $bytes = 0
            if ($null -ne $a.PSObject.Properties['bytes']) { $bytes = [long]$a.bytes }
        }
        catch { throw "El manifiesto de instalación contiene una ruta no válida: $($_.Exception.Message)" }
        [void]$rutas.Add($r)
        [void]$entradas.Add((New-Object PSObject -Property @{ ruta = $r; sha256 = $sha; bytes = $bytes }))
    }
    return New-Object PSObject -Property @{
        Ruta = $Carpeta; Marcador = $marcador; Version = $version; Archivos = @($entradas.ToArray());
        Rutas = @($rutas.ToArray()); Perfil = $perfil; Accesos = @($accesos); TextoOriginal = $texto
    }
}

# ---------------------------------------------------------------------------
# Accesos directos del Menú Inicio (solo los propios, nunca ajenos)
# ---------------------------------------------------------------------------

function Get-InfoAccesoDirecto {
    param([Parameter(Mandatory = $true)][string]$Lnk)
    $wsh = New-Object -ComObject WScript.Shell
    try {
        $sc = $wsh.CreateShortcut($Lnk)
        $info = New-Object PSObject -Property @{
            TargetPath = [string]$sc.TargetPath; Arguments = [string]$sc.Arguments; WorkingDirectory = [string]$sc.WorkingDirectory
        }
        [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($sc)
        return $info
    }
    finally {
        [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($wsh)
    }
}

function Test-AccesoDirectoNuestro {
    param([Parameter(Mandatory = $true)][string]$Lnk, [Parameter(Mandatory = $true)][string]$CarpetaApp)
    if (!(Test-Path -LiteralPath $Lnk -PathType Leaf)) { return $false }
    try { $info = Get-InfoAccesoDirecto $Lnk } catch { return $false }
    if ([System.IO.Path]::GetFileName($info.TargetPath).ToLowerInvariant() -ne 'powershell.exe' -and
        [System.IO.Path]::GetFileName($info.TargetPath).ToLowerInvariant() -ne 'pwsh.exe') { return $false }
    $launcher = Join-Path $CarpetaApp 'Iniciar-OpenBook.ps1'
    $instalador = Join-Path $CarpetaApp 'instalar.ps1'
    if ($info.Arguments.IndexOf($launcher, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) { return $true }
    if ($info.Arguments.IndexOf($instalador, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) { return $true }
    return $false
}

function New-AccesoDirectoPropio {
    param([Parameter(Mandatory = $true)][string]$Lnk, [Parameter(Mandatory = $true)][string]$CarpetaApp, [Parameter(Mandatory = $true)][ValidateSet('iniciar', 'desinstalar')][string]$Tipo)
    $ps = Get-PowerShellExe
    $wsh = New-Object -ComObject WScript.Shell
    try {
        $sc = $wsh.CreateShortcut($Lnk)
        $sc.TargetPath = $ps
        if ($Tipo -eq 'desinstalar') {
            $archivo = Join-Path $CarpetaApp 'instalar.ps1'
            $sc.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $archivo + '" -Desinstalar -Confirmar'
            $sc.Description = 'Desinstalar OpenBook (conserva la biblioteca y el perfil)'
        }
        else {
            $archivo = Join-Path $CarpetaApp 'Iniciar-OpenBook.ps1'
            $sc.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $archivo + '"'
            $sc.Description = 'OpenBook - biblioteca personal de PDF'
        }
        $sc.WorkingDirectory = $CarpetaApp
        $icono = Join-Path $CarpetaApp 'assets\openbook.ico'
        if (Test-Path -LiteralPath $icono -PathType Leaf) { $sc.IconLocation = $icono + ',0' }
        $sc.Save()
        [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($sc)
    }
    finally {
        [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($wsh)
    }
}

function Update-AccesosDirectos {
    param(
        [Parameter(Mandatory = $true)][string]$CarpetaApp,
        [AllowEmptyCollection()][object[]]$AccesosAnteriores = @(),
        [bool]$Omitir = $false,
        [Parameter(Mandatory = $true)][AllowEmptyCollection()][System.Collections.ArrayList]$Avisos
    )
    $resultado = New-Object System.Collections.ArrayList
    $anteriores = @()
    if ($null -ne $AccesosAnteriores) { $anteriores = @($AccesosAnteriores) }

    if ($Omitir) {
        foreach ($old in $anteriores) {
            if ((Test-Path -LiteralPath ([string]$old) -PathType Leaf) -and (Test-AccesoDirectoNuestro ([string]$old) $CarpetaApp)) {
                [void]$resultado.Add([string]$old)
            }
        }
        return @($resultado.ToArray())
    }

    $programs = Get-StartMenuPrograms
    if ([string]::IsNullOrWhiteSpace($programs)) {
        [void]$Avisos.Add('No se pudo determinar la carpeta del Menú Inicio; no se crearon accesos directos.')
        foreach ($old in $anteriores) {
            if ((Test-Path -LiteralPath ([string]$old) -PathType Leaf) -and (Test-AccesoDirectoNuestro ([string]$old) $CarpetaApp)) { [void]$resultado.Add([string]$old) }
        }
        return @($resultado.ToArray())
    }

    $carpeta = Join-Path $programs 'OpenBook'
    try {
        if (Test-Path -LiteralPath $carpeta -PathType Leaf) { throw "Existe un archivo llamado '$carpeta'." }
        if (!(Test-Path -LiteralPath $carpeta -PathType Container)) { New-Item -ItemType Directory -Path $carpeta -Force | Out-Null }
    }
    catch {
        [void]$Avisos.Add("No se pudo preparar la carpeta de accesos directos '$carpeta': $($_.Exception.Message)")
        foreach ($old in $anteriores) {
            if ((Test-Path -LiteralPath ([string]$old) -PathType Leaf) -and (Test-AccesoDirectoNuestro ([string]$old) $CarpetaApp)) { [void]$resultado.Add([string]$old) }
        }
        return @($resultado.ToArray())
    }

    $definiciones = @(
        @{ Nombre = 'OpenBook.lnk'; Tipo = 'iniciar' },
        @{ Nombre = 'Desinstalar OpenBook.lnk'; Tipo = 'desinstalar' }
    )
    foreach ($d in $definiciones) {
        $lnk = Join-Path $carpeta ([string]$d.Nombre)
        $permitido = $true
        if (Test-Path -LiteralPath $lnk) {
            if (!(Test-Path -LiteralPath $lnk -PathType Leaf)) {
                $permitido = $false
                [void]$Avisos.Add("No se creó '$lnk' porque ya existe una carpeta con ese nombre.")
            }
            elseif (!(Test-AccesoDirectoNuestro $lnk $CarpetaApp)) {
                $permitido = $false
                [void]$Avisos.Add("Se conservó el acceso directo existente '$lnk' porque no pertenece a esta instalación; no se reemplazó.")
            }
        }
        if ($permitido) {
            try {
                New-AccesoDirectoPropio -Lnk $lnk -CarpetaApp $CarpetaApp -Tipo ([string]$d.Tipo)
                [void]$resultado.Add($lnk)
            }
            catch {
                [void]$Avisos.Add("No se pudo crear el acceso directo '$lnk': $($_.Exception.Message)")
            }
        }
    }
    foreach ($old in $anteriores) {
        $t = [string]$old
        if ($resultado -notcontains $t -and (Test-Path -LiteralPath $t -PathType Leaf) -and (Test-AccesoDirectoNuestro $t $CarpetaApp)) {
            [void]$resultado.Add($t)
        }
    }
    return @($resultado.ToArray())
}

function Remove-AccesosDirectosPropios {
    param(
        [AllowEmptyCollection()][object[]]$Accesos = @(),
        [Parameter(Mandatory = $true)][string]$CarpetaApp,
        [Parameter(Mandatory = $true)][AllowEmptyCollection()][System.Collections.ArrayList]$Avisos,
        [Parameter(Mandatory = $true)][AllowEmptyCollection()][System.Collections.ArrayList]$Errores
    )
    $carpetas = New-Object System.Collections.ArrayList
    foreach ($x in @($Accesos)) {
        if ([string]::IsNullOrWhiteSpace([string]$x)) { continue }
        $lnk = [string]$x
        if (!(Test-Path -LiteralPath $lnk -PathType Leaf)) { continue }
        if (!(Test-AccesoDirectoNuestro $lnk $CarpetaApp)) {
            [void]$Avisos.Add("Se conservó el acceso directo '$lnk' porque ya no apunta a esta instalación.")
            continue
        }
        try {
            Remove-Item -LiteralPath $lnk -Force
            $padre = Split-Path -Parent $lnk
            if ($padre -and ($carpetas -notcontains $padre)) { [void]$carpetas.Add($padre) }
        }
        catch {
            [void]$Errores.Add("No se pudo quitar el acceso directo '$lnk': $($_.Exception.Message)")
        }
    }
    foreach ($c in @($carpetas)) {
        if (Test-Path -LiteralPath ([string]$c) -PathType Container) {
            $restantes = @(Get-ChildItem -LiteralPath ([string]$c) -Force -ErrorAction SilentlyContinue)
            if ($restantes.Count -eq 0) {
                try { Remove-Item -LiteralPath ([string]$c) -Force } catch { }
            }
        }
    }
}

function Remove-DirectoriosVacios {
    param([Parameter(Mandatory = $true)][string]$Raiz)
    if (!(Test-Path -LiteralPath $Raiz -PathType Container)) { return }
    $dirs = @(Get-ChildItem -LiteralPath $Raiz -Recurse -Directory -Force -ErrorAction SilentlyContinue | Sort-Object { $_.FullName.Length } -Descending)
    foreach ($d in $dirs) {
        $restantes = @(Get-ChildItem -LiteralPath $d.FullName -Force -ErrorAction SilentlyContinue)
        if ($restantes.Count -eq 0) {
            try { Remove-Item -LiteralPath $d.FullName -Force -ErrorAction SilentlyContinue } catch { }
        }
    }
}

# ---------------------------------------------------------------------------
# Instalación y actualización
# ---------------------------------------------------------------------------

function Invoke-Instalacion {
    param(
        [string]$DestinoArg, [string]$PerfilArg, [string]$DesdePaqueteArg,
        [bool]$SinAccesosArg, [bool]$NoIniciarArg
    )
    $avisos = New-Object System.Collections.ArrayList
    $destino = if (![string]::IsNullOrWhiteSpace($DestinoArg)) { Resolve-RutaCompleta $DestinoArg } else { Get-DestinoPorDefecto }
    $perfil = if (![string]::IsNullOrWhiteSpace($PerfilArg)) { Resolve-RutaCompleta $PerfilArg } else { Get-PerfilPorDefecto }
    $destino = Assert-DestinoSeguro $destino
    $perfil = Assert-PerfilSeguro $perfil $destino

    $raizFuente = if (![string]::IsNullOrWhiteSpace($DesdePaqueteArg)) { Resolve-RutaCompleta $DesdePaqueteArg } else { Resolve-RutaCompleta $PSScriptRoot }
    if (!(Test-Path -LiteralPath $raizFuente -PathType Container)) { throw "La carpeta de origen '$raizFuente' no existe." }

    Write-Paso "Comprobando el paquete de origen..."
    $fuente = Get-FuenteInstalacion $raizFuente
    $existente = Get-InstalacionExistente $destino
    $esActualizacion = ($null -ne $existente)
    $versionAnterior = if ($esActualizacion) { $existente.Version } else { '' }
    if ($esActualizacion) {
        Write-Paso "Instalación existente detectada (versión $versionAnterior). Se actualizará a $($fuente.Version) sin tocar el perfil ni los datos."
    }
    else {
        Write-Paso "Instalación nueva de OpenBook $($fuente.Version)."
    }
    Write-Paso "Destino: $destino"
    Write-Paso "Perfil de navegador propio: $perfil"

    $trabajo = Join-Path ([System.IO.Path]::GetTempPath()) ('OpenBook-instalacion-' + [Guid]::NewGuid().ToString('N'))
    $stage = Join-Path $trabajo 'nuevo'
    $respaldo = Join-Path $trabajo 'respaldo'
    $marcadorRuta = Join-Path $destino $script:Marcador
    $marcadorRespaldo = Join-Path $trabajo 'marcador-anterior.json'
    $rutasViejas = @()
    $rutasNuevas = @($fuente.Archivos | ForEach-Object { $_.Ruta })
    $creadoDestino = $false
    $perfilCreado = $false
    $destinoPreparado = $false

    try {
        New-Item -ItemType Directory -Path $stage -Force | Out-Null
        New-Item -ItemType Directory -Path $respaldo -Force | Out-Null

        # 1. Copiar y verificar el paquete en una carpeta temporal.
        Write-Paso 'Preparando archivos verificados...'
        foreach ($a in $fuente.Archivos) {
            $relWin = $a.Ruta -replace '/', '\'
            $dst = Join-Path $stage $relWin
            $padre = Split-Path -Parent $dst
            if (!(Test-Path -LiteralPath $padre -PathType Container)) { New-Item -ItemType Directory -Path $padre -Force | Out-Null }
            Copy-Item -LiteralPath $a.Origen -Destination $dst -Force
            if ((Get-Sha256 $dst) -ne $a.Sha256) { throw "La copia de preparación de '$($a.Ruta)' no superó la verificación SHA-256." }
        }

        # 2. Respaldar los archivos gestionados de la instalación anterior.
        if ($esActualizacion) {
            foreach ($r in $existente.Rutas) {
                $rutasViejas += [string]$r
                $f = Join-Path $destino ($r -replace '/', '\')
                if (Test-Path -LiteralPath $f -PathType Leaf) {
                    $b = Join-Path $respaldo ($r -replace '/', '\')
                    $bp = Split-Path -Parent $b
                    if (!(Test-Path -LiteralPath $bp -PathType Container)) { New-Item -ItemType Directory -Path $bp -Force | Out-Null }
                    Copy-Item -LiteralPath $f -Destination $b -Force
                }
            }
            if (Test-Path -LiteralPath $marcadorRuta -PathType Leaf) { Copy-Item -LiteralPath $marcadorRuta -Destination $marcadorRespaldo -Force }
        }

        # 3. Crear destino si no existe (nunca sobrescribe una carpeta ajena: ya se comprobó arriba).
        if (!(Test-Path -LiteralPath $destino)) {
            New-Item -ItemType Directory -Path $destino -Force | Out-Null
            $creadoDestino = $true
        }
        $destinoPreparado = $true

        $accesos = @()
        try {
            Write-Paso 'Instalando archivos de la aplicación...'
            foreach ($a in $fuente.Archivos) {
                $relWin = $a.Ruta -replace '/', '\'
                $origenStage = Join-Path $stage $relWin
                $dst = Join-Path $destino $relWin
                $padre = Split-Path -Parent $dst
                if (!(Test-Path -LiteralPath $padre -PathType Container)) { New-Item -ItemType Directory -Path $padre -Force | Out-Null }
                Copy-Item -LiteralPath $origenStage -Destination $dst -Force
                if ((Get-Sha256 $dst) -ne $a.Sha256) { throw "La verificación SHA-256 de '$($a.Ruta)' falló después de copiarla." }
            }

            # Eliminar solo archivos obsoletos que estaban gestionados por la versión anterior.
            foreach ($oldRuta in $rutasViejas) {
                if ($rutasNuevas -notcontains $oldRuta) {
                    $oldFile = Join-Path $destino ($oldRuta -replace '/', '\')
                    if (Test-Path -LiteralPath $oldFile -PathType Leaf) {
                        Remove-Item -LiteralPath $oldFile -Force
                    }
                }
            }

            Write-Paso 'Configurando perfil y accesos directos...'
            if (!(Test-Path -LiteralPath $perfil)) {
                New-Item -ItemType Directory -Path $perfil -Force | Out-Null
                $perfilCreado = $true
            }
            elseif (!(Test-Path -LiteralPath $perfil -PathType Container)) {
                throw "La ruta del perfil '$perfil' existe y no es una carpeta."
            }

            $accesosPrevios = @()
            if ($esActualizacion) { $accesosPrevios = @($existente.Accesos) }
            $accesos = @(Update-AccesosDirectos -CarpetaApp $destino -AccesosAnteriores $accesosPrevios -Omitir $SinAccesosArg -Avisos $avisos)

            $entradasManifiesto = New-Object System.Collections.ArrayList
            foreach ($a in $fuente.Archivos) {
                [void]$entradasManifiesto.Add([ordered]@{ ruta = $a.Ruta; sha256 = $a.Sha256; bytes = [long]$a.Bytes })
            }
            $manifiesto = [ordered]@{
                producto     = $script:Producto
                esquema      = 1
                version      = $fuente.Version
                instalado_en = $destino
                perfil       = $perfil
                accesos      = @($accesos)
                archivos     = @($entradasManifiesto.ToArray())
            }
            $tmpManifiesto = Join-Path $destino ($script:Marcador + '.tmp')
            Write-JsonUtf8 -Ruta $tmpManifiesto -Objeto $manifiesto
            if (Test-Path -LiteralPath $marcadorRuta -PathType Leaf) { Remove-Item -LiteralPath $marcadorRuta -Force }
            Move-Item -LiteralPath $tmpManifiesto -Destination $marcadorRuta -Force
        }
        catch {
            $fallo = $_
            $errorRollback = ''
            try {
                $tmpMan = Join-Path $destino ($script:Marcador + '.tmp')
                if (Test-Path -LiteralPath $tmpMan -PathType Leaf) { Remove-Item -LiteralPath $tmpMan -Force -ErrorAction SilentlyContinue }
                foreach ($oldRuta in $rutasViejas) {
                    $b = Join-Path $respaldo ($oldRuta -replace '/', '\')
                    if (Test-Path -LiteralPath $b -PathType Leaf) {
                        $f = Join-Path $destino ($oldRuta -replace '/', '\')
                        $pf = Split-Path -Parent $f
                        if (!(Test-Path -LiteralPath $pf -PathType Container)) { New-Item -ItemType Directory -Path $pf -Force | Out-Null }
                        Copy-Item -LiteralPath $b -Destination $f -Force
                    }
                }
                foreach ($newRuta in $rutasNuevas) {
                    if ($rutasViejas -notcontains $newRuta) {
                        $f = Join-Path $destino ($newRuta -replace '/', '\')
                        if (Test-Path -LiteralPath $f -PathType Leaf) { Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue }
                    }
                }
                if ($esActualizacion) {
                    if (Test-Path -LiteralPath $marcadorRespaldo -PathType Leaf) { Copy-Item -LiteralPath $marcadorRespaldo -Destination $marcadorRuta -Force }
                }
                else {
                    if (Test-Path -LiteralPath $marcadorRuta -PathType Leaf) { Remove-Item -LiteralPath $marcadorRuta -Force -ErrorAction SilentlyContinue }
                    Remove-DirectoriosVacios $destino
                    if ($creadoDestino -and (Test-Path -LiteralPath $destino -PathType Container)) {
                        $resto = @(Get-ChildItem -LiteralPath $destino -Force -ErrorAction SilentlyContinue)
                        if ($resto.Count -eq 0) { Remove-Item -LiteralPath $destino -Force -ErrorAction SilentlyContinue }
                    }
                    if ($perfilCreado -and (Test-Path -LiteralPath $perfil -PathType Container)) {
                        $restoPerfil = @(Get-ChildItem -LiteralPath $perfil -Force -ErrorAction SilentlyContinue)
                        if ($restoPerfil.Count -eq 0) { Remove-Item -LiteralPath $perfil -Force -ErrorAction SilentlyContinue }
                    }
                }
            }
            catch {
                $errorRollback = $_.Exception.Message
            }
            if ($errorRollback -ne '') {
                throw "No se pudo completar la instalación: $($fallo.Exception.Message) Además, la restauración automática falló: $errorRollback"
            }
            throw "No se pudo completar la instalación: $($fallo.Exception.Message) Se restauró el estado anterior; no se perdió ningún dato."
        }
    }
    finally {
        if (Test-Path -LiteralPath $trabajo) { Remove-Item -LiteralPath $trabajo -Recurse -Force -ErrorAction SilentlyContinue }
    }

    $iniciado = $false
    if ($NoIniciarArg) {
        Write-Paso 'No se abre el navegador (-NoIniciar).'
    }
    else {
        $launcher = Join-Path $destino 'Iniciar-OpenBook.ps1'
        $psExe = Get-PowerShellExe
        $psArgs = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $launcher + '" -SinDialogos'
        try {
            $proc = Start-Process -FilePath $psExe -ArgumentList $psArgs -WindowStyle Hidden -PassThru -Wait
            if ($proc.ExitCode -eq 0) {
                $iniciado = $true
                Write-Paso 'OpenBook se abrió en el navegador con su perfil propio.'
            }
            else {
                [void]$avisos.Add("OpenBook se instaló, pero no se pudo abrir el navegador (código $($proc.ExitCode)). Se necesita Microsoft Edge o Google Chrome; abre el acceso directo del Menú Inicio cuando esté disponible.")
            }
        }
        catch {
            [void]$avisos.Add("OpenBook se instaló, pero no se pudo iniciar el navegador: $($_.Exception.Message)")
        }
    }

    foreach ($av in $avisos) { Write-Paso "Aviso: $av" }
    $accion = if ($esActualizacion) { 'actualizar' } else { 'instalar' }
    $mensaje = if ($esActualizacion) {
        "OpenBook $($fuente.Version) se actualizó correctamente en '$destino'. Se conservaron el perfil y los datos."
    }
    else {
        "OpenBook $($fuente.Version) se instaló correctamente en '$destino'."
    }
    Write-Paso $mensaje
    return [ordered]@{
        ok             = $true
        producto       = $script:Producto
        accion         = $accion
        version        = $fuente.Version
        versionAnterior = $versionAnterior
        destino        = $destino
        perfil         = $perfil
        iniciado       = $iniciado
        avisos         = @($avisos.ToArray())
        mensaje        = $mensaje
    }
}

# ---------------------------------------------------------------------------
# Desinstalación (nunca borra perfil ni datos)
# ---------------------------------------------------------------------------

function Invoke-Desinstalacion {
    param([string]$DestinoArg, [string]$DesdePaqueteArg, [bool]$ConfirmarArg)

    $avisos = New-Object System.Collections.ArrayList
    $errores = New-Object System.Collections.ArrayList

    if (![string]::IsNullOrWhiteSpace($DestinoArg)) {
        $destino = Resolve-RutaCompleta $DestinoArg
    }
    else {
        $marcadorLocal = Join-Path $PSScriptRoot $script:Marcador
        if ([string]::IsNullOrWhiteSpace($DesdePaqueteArg) -and (Test-Path -LiteralPath $marcadorLocal -PathType Leaf)) {
            $destino = Resolve-RutaCompleta $PSScriptRoot
        }
        else {
            $destino = Get-DestinoPorDefecto
        }
    }
    $destino = Assert-DestinoSeguro $destino
    $existente = Get-InstalacionExistente $destino
    if ($null -eq $existente) {
        throw "No se encontró ninguna instalación de OpenBook en '$destino'."
    }
    $perfil = $existente.Perfil
    if ([string]::IsNullOrWhiteSpace($perfil)) { $perfil = Get-PerfilPorDefecto }

    if ($ConfirmarArg) {
        $texto = "¿Desinstalar OpenBook de '$destino'?`n`nSe quitarán la aplicación y los accesos directos creados por este instalador. NO se borrará tu perfil de navegador ('$perfil'), ni tu biblioteca, ni las copias datos-openbook. Podrás reinstalar y seguir usando tus datos."
        $resp = Show-Dialogo -Texto $texto -Titulo 'Desinstalar OpenBook' -Botones 'YesNo' -Icono 'Question'
        if ($resp -ne [System.Windows.Forms.DialogResult]::Yes) {
            Write-Paso 'Desinstalación cancelada.'
            return [ordered]@{
                ok = $true; producto = $script:Producto; accion = 'cancelado'; version = $existente.Version; destino = $destino; perfil = $perfil;
                avisos = @(); mensaje = 'Desinstalación cancelada por el usuario.'
            }
        }
    }

    Write-Paso "Desinstalando OpenBook $($existente.Version) de '$destino'..."
    Remove-AccesosDirectosPropios -Accesos @($existente.Accesos) -CarpetaApp $destino -Avisos $avisos -Errores $errores

    # Borrar solo los archivos gestionados que figuran en el manifiesto, de más profundo a menos.
    $rutasOrdenadas = @($existente.Rutas | Sort-Object { ($_ -replace '/', '\').Length } -Descending)
    foreach ($r in $rutasOrdenadas) {
        $f = Join-Path $destino ([string]$r -replace '/', '\')
        if (!(Test-RutaDentro $f $destino)) { [void]$errores.Add("Ruta fuera de la instalación: $r"); continue }
        if (Test-Path -LiteralPath $f -PathType Leaf) {
            try { Remove-Item -LiteralPath $f -Force }
            catch { [void]$errores.Add("No se pudo quitar '$r': $($_.Exception.Message)") }
        }
    }

    if ($errores.Count -gt 0) {
        throw ("No se pudo completar la desinstalación: " + ($errores -join ' '))
    }

    Remove-DirectoriosVacios $destino
    if (Test-Path -LiteralPath $existente.Marcador -PathType Leaf) {
        try { Remove-Item -LiteralPath $existente.Marcador -Force } catch { [void]$errores.Add("No se pudo quitar el manifiesto de instalación: $($_.Exception.Message)") }
    }
    if ($errores.Count -gt 0) {
        throw ("No se pudo completar la desinstalación: " + ($errores -join ' '))
    }

    if (Test-Path -LiteralPath $destino -PathType Container) {
        $resto = @(Get-ChildItem -LiteralPath $destino -Force -ErrorAction SilentlyContinue)
        if ($resto.Count -eq 0) {
            Remove-Item -LiteralPath $destino -Force -ErrorAction SilentlyContinue
        }
        else {
            [void]$avisos.Add("Se conservaron archivos no gestionados por el instalador en '$destino'.")
        }
    }

    foreach ($av in $avisos) { Write-Paso "Aviso: $av" }
    $mensaje = "OpenBook se desinstaló de '$destino'. Se conservaron el perfil de navegador y todos los datos."
    Write-Paso $mensaje
    return [ordered]@{
        ok = $true; producto = $script:Producto; accion = 'desinstalar'; version = $existente.Version; destino = $destino; perfil = $perfil;
        datosConservados = $true; avisos = @($avisos.ToArray()); mensaje = $mensaje
    }
}

function Show-Ayuda {
    Write-Host @'
OpenBook - instalador local para Windows (sin administrador)

Uso:
  powershell -NoProfile -ExecutionPolicy Bypass -File .\instalar.ps1 [opciones]

Opciones de instalación / actualización:
  -Destino <carpeta>   Carpeta de la aplicación (por defecto %LOCALAPPDATA%\OpenBook\App).
  -Perfil <carpeta>    Perfil de navegador propio (por defecto %LOCALAPPDATA%\OpenBook\PerfilNavegador).
  -SinAccesos          No crear accesos directos en el Menú Inicio.
  -NoIniciar           No abrir OpenBook al terminar.
  -Ayuda               Mostrar esta ayuda.

Desinstalación (conserva perfil, biblioteca y copias datos-openbook):
  powershell -NoProfile -ExecutionPolicy Bypass -File .\instalar.ps1 -Desinstalar [-Destino <carpeta>]

Antes de cambiar de ruta o de perfil, abre tu OpenBook anterior y pulsa
"Vincular carpeta" para guardar una copia datos-openbook. Consulta
INSTALACION-WINDOWS.md para el proceso completo.
'@
}

# ---------------------------------------------------------------------------
# Punto de entrada
# ---------------------------------------------------------------------------

$resultadoFinal = $null
$codigo = 0
try {
    if ($Ayuda) {
        Show-Ayuda
        $resultadoFinal = [ordered]@{ ok = $true; producto = $script:Producto; accion = 'ayuda'; mensaje = 'Ayuda mostrada.'; avisos = @() }
    }
    elseif ($Desinstalar) {
        $resultadoFinal = Invoke-Desinstalacion -DestinoArg $Destino -DesdePaqueteArg $DesdePaquete -ConfirmarArg ([bool]$Confirmar)
    }
    else {
        $resultadoFinal = Invoke-Instalacion -DestinoArg $Destino -PerfilArg $Perfil -DesdePaqueteArg $DesdePaquete -SinAccesosArg ([bool]$SinAccesos) -NoIniciarArg ([bool]$NoIniciar)
    }
}
catch {
    $mensajeError = $_.Exception.Message
    Write-Host "[OpenBook] ERROR: $mensajeError" -ForegroundColor Red
    $accionError = if ($Desinstalar) { 'desinstalar' } else { 'instalar' }
    $resultadoFinal = [ordered]@{
        ok = $false; producto = $script:Producto; accion = $accionError; mensaje = $mensajeError; destino = ''; perfil = ''; avisos = @()
    }
    $codigo = 1
    if ($Confirmar) {
        try { [void](Show-Dialogo -Texto $mensajeError -Titulo 'OpenBook' -Icono 'Error') } catch { }
    }
}

if (![string]::IsNullOrWhiteSpace($Resultado)) {
    try { Write-JsonUtf8 -Ruta $Resultado -Objeto $resultadoFinal }
    catch { Write-Host "[OpenBook] No se pudo escribir el archivo de resultado: $($_.Exception.Message)" -ForegroundColor Yellow }
}

if ($codigo -eq 0 -and $Confirmar -and $resultadoFinal['accion'] -eq 'desinstalar') {
    try {
        [void](Show-Dialogo -Texto ([string]$resultadoFinal['mensaje'] + "`n`nTu biblioteca y tu perfil NO se borraron. Si quieres eliminarlos por completo, borra manualmente la carpeta del perfil que aparece en INSTALACION-WINDOWS.md.") -Titulo 'OpenBook' -Icono 'Information')
    }
    catch { }
}
exit $codigo
