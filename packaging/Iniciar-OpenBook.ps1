<#
.SYNOPSIS
    Abre OpenBook (index.html local, sin servidor) en Edge o Chrome con un
    perfil de navegador propio de la aplicación.

.DESCRIPTION
    Este lanzador forma parte de la instalación de OpenBook. No modifica el
    perfil habitual de Chrome ni Edge: usa siempre una carpeta de perfil
    independiente (por defecto %LOCALAPPDATA%\OpenBook\PerfilNavegador) y
    abre la ruta file:// del index.html instalado.

    La biblioteca (IndexedDB/localStorage) pertenece a ese perfil y a la ruta
    file:// usada. Para conservarla antes de cambiar de ruta o perfil, usa
    "Vincular carpeta" dentro de OpenBook. Más detalles en
    INSTALACION-WINDOWS.md.
#>
[CmdletBinding()]
param(
    [string]$Perfil,
    [string]$Navegador,
    [string]$ArgumentosNavegador = '',
    [switch]$SinDialogos
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

function Show-ErrorOpenBook {
    param([string]$Mensaje)
    if ($SinDialogos) {
        [Console]::Error.WriteLine($Mensaje)
        return
    }
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [void][System.Windows.Forms.MessageBox]::Show($Mensaje, 'OpenBook', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error)
    }
    catch {
        [Console]::Error.WriteLine($Mensaje)
    }
}

function Resolve-RutaCompleta {
    param([Parameter(Mandatory = $true)][string]$Ruta)
    if ([string]::IsNullOrWhiteSpace($Ruta)) { throw 'La ruta no puede estar vacía.' }
    $resuelta = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Ruta)
    $resuelta = [System.IO.Path]::GetFullPath($resuelta)
    $raiz = [System.IO.Path]::GetPathRoot($resuelta)
    if ($resuelta.Length -gt $raiz.Length) { $resuelta = $resuelta.TrimEnd([char[]]@('\', '/')) }
    return $resuelta
}

function Test-RutaDentro {
    param([string]$Hijo, [string]$Padre)
    $h = (Resolve-RutaCompleta $Hijo).TrimEnd([char[]]@('\', '/'))
    $p = (Resolve-RutaCompleta $Padre).TrimEnd([char[]]@('\', '/'))
    if ($h.Equals($p, [System.StringComparison]::OrdinalIgnoreCase)) { return $true }
    return $h.StartsWith($p + '\', [System.StringComparison]::OrdinalIgnoreCase)
}

function Assert-PerfilOpenBook {
    param([Parameter(Mandatory = $true)][string]$RutaPerfil)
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
        if (![string]::IsNullOrWhiteSpace([string]$x) -and ((Test-RutaDentro $p ([string]$x)) -or (Test-RutaDentro ([string]$x) $p))) {
            throw "El perfil de OpenBook no puede estar en Archivos de programa ('$x')."
        }
    }
    foreach ($x in @($env:USERPROFILE, $env:LOCALAPPDATA, $env:APPDATA)) {
        if (![string]::IsNullOrWhiteSpace([string]$x) -and (Test-RutaDentro ([string]$x) $p)) {
            throw "El perfil de OpenBook debe ser una subcarpeta propia; no puede ser '$x' ni contenerla."
        }
    }
    if (![string]::IsNullOrWhiteSpace($env:APPDATA) -and (Test-RutaDentro $p (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu'))) {
        throw 'El perfil de OpenBook no puede estar dentro del Menú Inicio.'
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
            throw "El perfil de OpenBook no puede coincidir ni solaparse con el perfil personal de tu navegador ('$rpFull')."
        }
    }
    return $p
}

function Find-NavegadorOpenBook {
    param([string]$Preferido)
    if (![string]::IsNullOrWhiteSpace($Preferido)) {
        if (Test-Path -LiteralPath $Preferido -PathType Leaf) { return $Preferido }
        throw "No se encontró el navegador indicado en '$Preferido'."
    }
    $envBrowser = $env:OPENBOOK_BROWSER
    if (![string]::IsNullOrWhiteSpace($envBrowser)) {
        if (Test-Path -LiteralPath $envBrowser -PathType Leaf) { return $envBrowser }
        throw "OPENBOOK_BROWSER apunta a un archivo que no existe: '$envBrowser'."
    }

    $candidatos = New-Object System.Collections.ArrayList
    $pf = $env:ProgramFiles
    $pf86 = ${env:ProgramFiles(x86)}
    $local = $env:LOCALAPPDATA

    # Microsoft Edge (preferido si está instalado).
    foreach ($exe in @('msedge.exe', 'chrome.exe')) {
        $clave = 'Registry::HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\' + $exe
        try {
            if (Test-Path -LiteralPath $clave) {
                $valor = (Get-Item -LiteralPath $clave).GetValue('')
                if (![string]::IsNullOrWhiteSpace([string]$valor)) { [void]$candidatos.Add(([string]$valor).Trim('"')) }
            }
        }
        catch { }
        $claveUsuario = 'Registry::HKEY_CURRENT_USER\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\' + $exe
        try {
            if (Test-Path -LiteralPath $claveUsuario) {
                $valor = (Get-Item -LiteralPath $claveUsuario).GetValue('')
                if (![string]::IsNullOrWhiteSpace([string]$valor)) { [void]$candidatos.Add(([string]$valor).Trim('"')) }
            }
        }
        catch { }
    }
    if (![string]::IsNullOrWhiteSpace($pf86)) {
        [void]$candidatos.Add((Join-Path $pf86 'Microsoft\Edge\Application\msedge.exe'))
        [void]$candidatos.Add((Join-Path $pf86 'Google\Chrome\Application\chrome.exe'))
    }
    if (![string]::IsNullOrWhiteSpace($pf)) {
        [void]$candidatos.Add((Join-Path $pf 'Microsoft\Edge\Application\msedge.exe'))
        [void]$candidatos.Add((Join-Path $pf 'Google\Chrome\Application\chrome.exe'))
    }
    if (![string]::IsNullOrWhiteSpace($local)) {
        [void]$candidatos.Add((Join-Path $local 'Microsoft\Edge\Application\msedge.exe'))
        [void]$candidatos.Add((Join-Path $local 'Google\Chrome\Application\chrome.exe'))
    }
    foreach ($c in $candidatos) {
        if (![string]::IsNullOrWhiteSpace([string]$c) -and (Test-Path -LiteralPath ([string]$c) -PathType Leaf)) {
            return [string]$c
        }
    }
    return $null
}

try {
    $carpetaApp = Resolve-RutaCompleta $PSScriptRoot
    $index = Join-Path $carpetaApp 'index.html'
    if (!(Test-Path -LiteralPath $index -PathType Leaf)) {
        throw "No se encontró index.html en '$carpetaApp'. Vuelve a instalar OpenBook."
    }

    # Perfil: parámetro expreso > perfil guardado en el manifiesto > valor por defecto.
    if ([string]::IsNullOrWhiteSpace($Perfil)) {
        $marcador = Join-Path $carpetaApp '.openbook-install.json'
        if (Test-Path -LiteralPath $marcador -PathType Leaf) {
            try {
                $m = ConvertFrom-Json ([System.IO.File]::ReadAllText($marcador, [System.Text.Encoding]::UTF8))
                if ($null -ne $m.PSObject.Properties['perfil'] -and ![string]::IsNullOrWhiteSpace([string]$m.perfil)) {
                    $Perfil = [string]$m.perfil
                }
            }
            catch { }
        }
    }
    if ([string]::IsNullOrWhiteSpace($Perfil)) {
        if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
            throw 'No se pudo determinar LOCALAPPDATA. Indica la carpeta con -Perfil.'
        }
        $Perfil = Join-Path $env:LOCALAPPDATA 'OpenBook\PerfilNavegador'
    }
    $Perfil = Assert-PerfilOpenBook $Perfil
    if (Test-Path -LiteralPath $Perfil -PathType Leaf) {
        throw "La ruta del perfil '$Perfil' es un archivo, no una carpeta."
    }
    if (!(Test-Path -LiteralPath $Perfil -PathType Container)) {
        New-Item -ItemType Directory -Path $Perfil -Force | Out-Null
    }

    $nav = Find-NavegadorOpenBook -Preferido $Navegador
    if ($null -eq $nav) {
        throw "No se encontró Microsoft Edge ni Google Chrome. OpenBook necesita uno de esos navegadores de escritorio para funcionar sin servidor y guardar la biblioteca. Instálalo y vuelve a abrir este acceso."
    }

    $url = ([System.Uri]$index).AbsoluteUri
    $partes = @(
        '--user-data-dir="' + $Perfil + '"',
        '--no-first-run',
        '--no-default-browser-check'
    )
    if (![string]::IsNullOrWhiteSpace($ArgumentosNavegador)) { $partes += $ArgumentosNavegador.Trim() }
    $partes += '"' + $url + '"'
    $lineaArgumentos = $partes -join ' '

    Start-Process -FilePath $nav -ArgumentList $lineaArgumentos | Out-Null
    exit 0
}
catch {
    $mensaje = $_.Exception.Message
    Show-ErrorOpenBook -Mensaje ("OpenBook no se pudo abrir: " + $mensaje)
    exit 1
}
