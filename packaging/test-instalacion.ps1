<#
.SYNOPSIS
    Prueba integral de los artefactos de OpenBook en un entorno aislado.

.DESCRIPTION
    Comprueba:
      - Inventario del ZIP (lista permitida, licencias, avisos, sin datos ni portadas demo).
      - Instalación desde el ZIP con el comando PowerShell local.
      - Instalación silenciosa con el .exe en rutas con espacios y acentos.
      - Arranque real con el lanzador (perfil de navegador aislado + Chrome).
      - Carga de index.html por file:// en Chrome real mediante CDP (sin excepciones JS).
      - Actualización desde una versión anterior, conservando perfil y datos.
      - Conservación de accesos directos ajenos existentes.
      - Rechazo seguro de carpetas ajenas y perfiles solapados.
      - Desinstalación sin borrar perfil, biblioteca ni copias datos-openbook.

    Todo ocurre en una carpeta temporal con LOCALAPPDATA y APPDATA aislados.
    No toca el Escritorio real, el Menú Inicio personal, el perfil real de
    Chrome/Edge ni los datos del usuario. Requiere Node.js >= 22 solo para la
    comprobación CDP del navegador (no forma parte del paquete distribuido).

    Uso:
        powershell -NoProfile -ExecutionPolicy Bypass -File packaging\test-instalacion.ps1
#>
[CmdletBinding()]
param(
    [string]$DistDir,
    [switch]$MantenerTemporal
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

try { Add-Type -AssemblyName System.IO.Compression -ErrorAction Stop } catch { }
try { Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop } catch { }

$script:RaizRepo = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($DistDir)) { $script:Dist = Join-Path $script:RaizRepo 'dist' }
else { $script:Dist = [System.IO.Path]::GetFullPath($DistDir) }
$script:Pruebas = 0
$script:Version = ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'version.txt'), [System.Text.Encoding]::UTF8)).Trim()
$script:ZipNombre = "OpenBook-$($script:Version).zip"
$script:ExeNombre = "OpenBook-Setup-$($script:Version).exe"
$script:ZipRuta = Join-Path $script:Dist $script:ZipNombre
$script:ExeRuta = Join-Path $script:Dist $script:ExeNombre
$script:PortadasDemo = @('1984.jpg', 'aleph.jpg', 'cien.jpg', 'cron.jpg', 'detect.jpg', 'don.jpg', 'ensayo.jpg', 'fic.jpg', 'meta.jpg', 'night.jpg', 'pedro.jpg', 'quij.jpg', 'ray.jpg', 'sombra.jpg')
$script:AssetsPermitidos = @(
    'assets/01-400.jpg', 'assets/02-400.jpg', 'assets/03-400.jpg', 'assets/04-400.jpg', 'assets/05-400.jpg',
    'assets/06-400.jpg', 'assets/07-400.jpg', 'assets/08-400.jpg', 'assets/09-400.jpg', 'assets/10-400.jpg',
    'assets/cement.jpg', 'assets/dark.jpg', 'assets/leaves.jpg', 'assets/wood.jpg', 'assets/openbook.ico', 'assets/openbook.svg'
)

function Ok {
    param([string]$Texto)
    $script:Pruebas++
    Write-Host ("[OK {0:D2}] {1}" -f $script:Pruebas, $Texto) -ForegroundColor Green
}

function Assert-True {
    param([bool]$Condicion, [string]$Mensaje)
    if (!$Condicion) { throw "Comprobación fallida: $Mensaje" }
}

function Get-Sha256 {
    param([string]$Ruta)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $fs = [System.IO.File]::OpenRead($Ruta)
        try { $hash = $sha.ComputeHash($fs) } finally { $fs.Dispose() }
        return ([BitConverter]::ToString($hash).Replace('-', '').ToLowerInvariant())
    }
    finally { $sha.Dispose() }
}

function Write-JsonUtf8 {
    param([string]$Ruta, $Objeto)
    $json = $Objeto | ConvertTo-Json -Depth 8
    [System.IO.File]::WriteAllText($Ruta, $json + [Environment]::NewLine, (New-Object System.Text.UTF8Encoding($false)))
}

function Get-HuellaDirectorio {
    param([string]$Ruta)
    if (!(Test-Path -LiteralPath $Ruta)) { return '<ausente>' }
    $items = @(Get-ChildItem -LiteralPath $Ruta -Force -ErrorAction SilentlyContinue | Sort-Object Name | ForEach-Object {
        $longitud = if ($_.PSIsContainer) { 0 } else { $_.Length }
        $_.Name + '|' + $_.PSIsContainer + '|' + $longitud + '|' + $_.LastWriteTimeUtc.Ticks
    })
    return ($items -join "`n")
}

function Invoke-Ps5 {
    param([string]$Script, [string[]]$Argumentos = @())
    $lineas = @(& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $Script @Argumentos 2>&1 | ForEach-Object { [string]$_ })
    $codigo = $LASTEXITCODE
    return [pscustomobject]@{ ExitCode = $codigo; Output = ($lineas -join "`n") }
}

function Invoke-Exe {
    param([string]$Exe, [string]$Argumentos)
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $Exe
    $psi.Arguments = $Argumentos
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $p = [System.Diagnostics.Process]::Start($psi)
    $tOut = $p.StandardOutput.ReadToEndAsync()
    $tErr = $p.StandardError.ReadToEndAsync()
    if (!$p.WaitForExit(300000)) {
        try { $p.Kill() } catch { }
        throw "El instalador .exe no terminó a tiempo: $Argumentos"
    }
    $p.WaitForExit()
    return [pscustomobject]@{ ExitCode = $p.ExitCode; StdOut = $tOut.Result; StdErr = $tErr.Result }
}

function Get-InfoAcceso {
    param([string]$Lnk)
    $wsh = New-Object -ComObject WScript.Shell
    try {
        $sc = $wsh.CreateShortcut($Lnk)
        $info = [pscustomobject]@{ TargetPath = [string]$sc.TargetPath; Arguments = [string]$sc.Arguments; WorkingDirectory = [string]$sc.WorkingDirectory; IconLocation = [string]$sc.IconLocation; Description = [string]$sc.Description }
        [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($sc)
        return $info
    }
    finally { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($wsh) }
}

function New-AccesoAjeno {
    param([string]$Lnk, [string]$Destino, [string]$Argumentos, [string]$Descripcion)
    $wsh = New-Object -ComObject WScript.Shell
    try {
        $sc = $wsh.CreateShortcut($Lnk)
        $sc.TargetPath = $Destino
        $sc.Arguments = $Argumentos
        $sc.Description = $Descripcion
        $sc.Save()
        [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($sc)
    }
    finally { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($wsh) }
}

function Get-ProcesosNavegadorPerfil {
    param([string]$Perfil)
    $clave = $Perfil.ToLowerInvariant()
    return @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
        $_.Name -match '^(chrome|msedge)\.exe$' -and $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($clave)
    })
}

function Stop-NavegadoresPerfil {
    param([string]$Perfil)
    for ($i = 0; $i -lt 4; $i++) {
        $procs = @(Get-ProcesosNavegadorPerfil $Perfil)
        if ($procs.Count -eq 0) { break }
        foreach ($p in $procs) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
        Start-Sleep -Milliseconds 350
    }
}

function Get-ProyectoVersiones {
    param([string]$Version, [string]$Repo)
    $archivos = @(Get-ChildItem -LiteralPath $Repo -Recurse -File -Force | ForEach-Object { $_.FullName.Substring($Repo.Length + 1) })
    return [pscustomobject]@{ Version = $Version; Archivos = $archivos }
}

# ---------------------------------------------------------------------------
# Entorno aislado y huellas de lo que NO se debe tocar
# ---------------------------------------------------------------------------
$realLocal = $env:LOCALAPPDATA
$realAppData = $env:APPDATA
$realDesktop = [Environment]::GetFolderPath('Desktop')
if ([string]::IsNullOrWhiteSpace($realDesktop)) { $realDesktop = Join-Path $env:USERPROFILE 'Desktop' }
$realPrograms = [Environment]::GetFolderPath('Programs')
if ([string]::IsNullOrWhiteSpace($realPrograms)) { $realPrograms = Join-Path $realAppData 'Microsoft\Windows\Start Menu\Programs' }
$realOpenBookLocal = Join-Path $realLocal 'OpenBook'
$realOpenBookMenu = Join-Path $realPrograms 'OpenBook'

$huellaDesktopAntes = Get-HuellaDirectorio $realDesktop
$huellaProgramsAntes = Get-HuellaDirectorio $realPrograms
$huellaOpenBookLocalAntes = Get-HuellaDirectorio $realOpenBookLocal
$huellaOpenBookMenuAntes = Get-HuellaDirectorio $realOpenBookMenu

$sandbox = Join-Path ([System.IO.Path]::GetTempPath()) ('OpenBook-test-' + [Guid]::NewGuid().ToString('N').Substring(0, 10))
New-Item -ItemType Directory -Path $sandbox -Force | Out-Null
$localAislado = Join-Path $sandbox 'LocalAppData'
$appDataAislado = Join-Path $sandbox 'AppData'
New-Item -ItemType Directory -Path $localAislado, $appDataAislado -Force | Out-Null

$envCambiado = $false
$exito = $false
$codigoSalida = 0
$tempSetupAntes = @(Get-ChildItem -LiteralPath ([System.IO.Path]::GetTempPath()) -Directory -Filter 'OpenBookSetup-*' -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })

try {
    Assert-True (Test-Path -LiteralPath $script:ZipRuta -PathType Leaf) "falta el ZIP $($script:ZipRuta); ejecuta antes packaging\build-release.ps1"
    Assert-True (Test-Path -LiteralPath $script:ExeRuta -PathType Leaf) "falta el EXE $($script:ExeRuta); ejecuta antes packaging\build-release.ps1"
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    Assert-True ($null -ne $nodeCmd) 'se necesita Node.js >= 22 en PATH para la prueba CDP del navegador'
    $nodeVersion = (& $nodeCmd.Source -e "process.stdout.write(process.versions.node)") -join ''
    $nodeMajor = [int](($nodeVersion -split '\.')[0])
    Assert-True ($nodeMajor -ge 22) "Node.js $nodeVersion es demasiado antiguo; se necesita >= 22 (WebSocket global)"
    $okWs = & $nodeCmd.Source -e "process.exit(typeof WebSocket === 'undefined' ? 1 : 0)"
    Assert-True ($LASTEXITCODE -eq 0) 'Node.js no expone WebSocket global'

    # Activar el entorno aislado para todos los procesos hijos.
    $env:LOCALAPPDATA = $localAislado
    $env:APPDATA = $appDataAislado
    $envCambiado = $true
    $menuAislado = Join-Path $appDataAislado 'Microsoft\Windows\Start Menu\Programs'
    Write-Host "Entorno aislado: $sandbox" -ForegroundColor Cyan

    # -----------------------------------------------------------------------
    # 1. Inventario del ZIP
    # -----------------------------------------------------------------------
    $zipExtraido = Join-Path $sandbox 'zip-extraido'
    [System.IO.Compression.ZipFile]::ExtractToDirectory($script:ZipRuta, $zipExtraido)
    $rel = ConvertFrom-Json ([System.IO.File]::ReadAllText((Join-Path $zipExtraido 'release-manifest.json'), [System.Text.Encoding]::UTF8))
    Assert-True ([string]$rel.producto -eq 'OpenBook' -and [int]$rel.esquema -eq 1) 'release-manifest.json no identifica a OpenBook'
    Assert-True ([string]$rel.version -eq $script:Version) "release-manifest.json indica versión $($rel.version) y se esperaba $($script:Version)"

    $archivosZip = @(Get-ChildItem -LiteralPath $zipExtraido -Recurse -File -Force | ForEach-Object { $_.FullName.Substring($zipExtraido.Length + 1).Replace('\', '/') })
    $esperados = @($rel.archivos | ForEach-Object { [string]$_.ruta }) + 'release-manifest.json'
    $a = ($archivosZip | ForEach-Object { $_.ToLowerInvariant() } | Sort-Object) -join '|'
    $b = ($esperados | ForEach-Object { $_.ToLowerInvariant() } | Sort-Object) -join '|'
    Assert-True ($a -eq $b) 'el contenido del ZIP no coincide exactamente con release-manifest.json'
    foreach ($entrada in @($rel.archivos)) {
        $rutaArchivo = Join-Path $zipExtraido ([string]$entrada.ruta -replace '/', '\')
        Assert-True (Test-Path -LiteralPath $rutaArchivo -PathType Leaf) "falta en el ZIP: $($entrada.ruta)"
        Assert-True ((Get-Sha256 $rutaArchivo) -eq ([string]$entrada.sha256).ToLowerInvariant()) "SHA-256 no coincide en el ZIP: $($entrada.ruta)"
        Assert-True ((Get-Item -LiteralPath $rutaArchivo).Length -eq [long]$entrada.bytes) "tamaño no coincide en el ZIP: $($entrada.ruta)"
    }
    Ok "ZIP: $($archivosZip.Count) archivos verificados contra release-manifest.json"

    foreach ($prohibido in @('.git', 'datos-openbook', 'packaging', 'dist', 'pruebas', 'tests')) {
        Assert-True (-not ($archivosZip | Where-Object { $_ -match ('(^|/)' + [regex]::Escape($prohibido) + '(/|$)') })) "el ZIP contiene una ruta prohibida: $prohibido"
    }
    Assert-True (-not ($archivosZip | Where-Object { $_ -match '\.(pdf|exe|zip|lnk|db|sqlite|log)$' })) 'el ZIP contiene una extensión prohibida'
    foreach ($portada in $script:PortadasDemo) {
        Assert-True (-not ($archivosZip | Where-Object { $_.ToLowerInvariant() -eq ('assets/' + $portada) })) "portada demo incluida en el ZIP: $portada"
    }
    $assetsZip = @($archivosZip | Where-Object { $_ -match '^assets/' } | ForEach-Object { $_.ToLowerInvariant() } | Sort-Object)
    $assetsEsp = @($script:AssetsPermitidos | Sort-Object)
    Assert-True (($assetsZip -join '|') -eq ($assetsEsp -join '|')) 'assets/ del ZIP no coincide exactamente con el inventario permitido'
    foreach ($doc in @('README.md', 'THIRD-PARTY-NOTICES.md', 'INSTALACION-WINDOWS.md', 'vendor/pdfjs/LICENSE', 'vendor/pdf-lib/LICENSE.md', 'vendor/mespeak/LICENSE.txt', 'vendor/mespeak/COPYING', 'vendor/translation/LICENSE-MPL-2.0.txt', 'vendor/ocr/LICENSE-tesseract.txt')) {
        Assert-True ($archivosZip -contains $doc) "falta documentación/licencia obligatoria en el ZIP: $doc"
    }
    $avisosTexto = [System.IO.File]::ReadAllText((Join-Path $zipExtraido 'THIRD-PARTY-NOTICES.md'), [System.Text.Encoding]::UTF8)
    Assert-True ($avisosTexto.Length -gt 1000 -and $avisosTexto -match 'pdf-lib' -and $avisosTexto -match 'Tesseract') 'THIRD-PARTY-NOTICES.md no parece completo'
    # Todas las licencias/avisos presentes en vendor/ del repositorio deben viajar en el ZIP.
    $repoVendor = Join-Path $script:RaizRepo 'vendor'
    $licenciasRepo = @(Get-ChildItem -LiteralPath $repoVendor -Recurse -File | Where-Object { $_.Name -match '^(LICENSE|COPYING|NOTICE)' } | ForEach-Object { $_.FullName.Substring($script:RaizRepo.Length + 1).Replace('\', '/') })
    foreach ($lic in $licenciasRepo) {
        $enZip = Join-Path $zipExtraido ($lic -replace '/', '\')
        Assert-True (Test-Path -LiteralPath $enZip -PathType Leaf) "licencia/aviso de vendor no incluido en el ZIP: $lic"
        Assert-True ((Get-Sha256 $enZip) -eq (Get-Sha256 (Join-Path $script:RaizRepo ($lic -replace '/', '\')))) "licencia/aviso alterado en el ZIP: $lic"
    }
    Ok "ZIP: sin .git, datos personales, pruebas ni portadas demo; assets exactos y licencias vendor completas ($($licenciasRepo.Count))"

    # -----------------------------------------------------------------------
    # 2. Instalación desde el ZIP con PowerShell local + desinstalación
    # -----------------------------------------------------------------------
    $instZip = Join-Path $sandbox 'instalacion-zip'
    $appZip = Join-Path $instZip 'App'
    $perfilZip = Join-Path $instZip 'Perfil'
    $resZip = Join-Path $sandbox 'resultado-zip.json'
    $r = Invoke-Ps5 (Join-Path $zipExtraido 'instalar.ps1') @('-Destino', $appZip, '-Perfil', $perfilZip, '-NoIniciar', '-Resultado', $resZip)
    Assert-True ($r.ExitCode -eq 0) "instalar.ps1 desde el ZIP falló:`n$($r.Output)"
    Assert-True (Test-Path -LiteralPath $resZip -PathType Leaf) 'instalar.ps1 no escribió el JSON de resultado'
    $resObj = ConvertFrom-Json ([System.IO.File]::ReadAllText($resZip, [System.Text.Encoding]::UTF8))
    Assert-True ($resObj.ok -eq $true -and $resObj.version -eq $script:Version -and $resObj.destino -eq $appZip -and $resObj.perfil -eq $perfilZip) 'resultado de instalación ZIP inesperado'
    Assert-True (Test-Path -LiteralPath (Join-Path $appZip 'index.html') -PathType Leaf) 'no se instaló index.html'
    Assert-True (Test-Path -LiteralPath $perfilZip -PathType Container) 'no se creó la carpeta del perfil aislado'
    $mZip = ConvertFrom-Json ([System.IO.File]::ReadAllText((Join-Path $appZip '.openbook-install.json'), [System.Text.Encoding]::UTF8))
    Assert-True ([string]$mZip.version -eq $script:Version -and $mZip.perfil -eq $perfilZip -and @($mZip.archivos).Count -eq @($rel.archivos).Count) 'manifiesto instalado inesperado tras ZIP'
    foreach ($entrada in @($rel.archivos)) {
        $fa = Join-Path $appZip ([string]$entrada.ruta -replace '/', '\')
        Assert-True (Test-Path -LiteralPath $fa -PathType Leaf) "falta tras instalar: $($entrada.ruta)"
        Assert-True ((Get-Sha256 $fa) -eq ([string]$entrada.sha256).ToLowerInvariant()) "archivo instalado alterado: $($entrada.ruta)"
    }
    foreach ($portada in $script:PortadasDemo) { Assert-True (!(Test-Path -LiteralPath (Join-Path $appZip ('assets\' + $portada)))) "portada demo instalada: $portada" }
    Assert-True (!(Test-Path -LiteralPath (Join-Path $appZip 'datos-openbook'))) 'la instalación creó datos-openbook dentro de la app'
    $lnkZip = Join-Path $menuAislado 'OpenBook\OpenBook.lnk'
    Assert-True (Test-Path -LiteralPath $lnkZip -PathType Leaf) 'no se creó el acceso directo OpenBook.lnk en el Menú Inicio aislado'
    $infoLnkZip = Get-InfoAcceso $lnkZip
    Assert-True ([System.IO.Path]::GetFileName($infoLnkZip.TargetPath).ToLowerInvariant() -eq 'powershell.exe') 'OpenBook.lnk no apunta a powershell.exe'
    Assert-True ($infoLnkZip.Arguments.IndexOf((Join-Path $appZip 'Iniciar-OpenBook.ps1'), [System.StringComparison]::OrdinalIgnoreCase) -ge 0) 'OpenBook.lnk no apunta al lanzador instalado'
    Assert-True ($infoLnkZip.WorkingDirectory -eq $appZip) 'OpenBook.lnk no usa la carpeta instalada como directorio de trabajo'
    Ok "Instalación desde ZIP con PowerShell local en ruta aislada; manifiesto, hashes y acceso directo correctos"

    # Datos simulados que deben sobrevivir a la desinstalación.
    $centinelaPerfilZip = Join-Path $perfilZip 'datos-prueba.txt'
    [System.IO.File]::WriteAllText($centinelaPerfilZip, 'perfil conservado', [System.Text.Encoding]::UTF8)
    $copiaDatos = Join-Path $sandbox 'CopiaDatos\datos-openbook'
    New-Item -ItemType Directory -Path $copiaDatos -Force | Out-Null
    $centinelaCopia = Join-Path $copiaDatos 'biblioteca.json'
    [System.IO.File]::WriteAllText($centinelaCopia, '{"books":[]}', [System.Text.Encoding]::UTF8)

    $r = Invoke-Ps5 (Join-Path $appZip 'instalar.ps1') @('-Desinstalar')
    Assert-True ($r.ExitCode -eq 0) "desinstalación desde la app instalada falló:`n$($r.Output)"
    Assert-True (!(Test-Path -LiteralPath $appZip)) 'la carpeta de la aplicación no se eliminó al desinstalar'
    Assert-True (!(Test-Path -LiteralPath (Join-Path $menuAislado 'OpenBook'))) 'la carpeta de accesos propios no se eliminó al desinstalar'
    Assert-True (Test-Path -LiteralPath $centinelaPerfilZip -PathType Leaf) 'la desinstalación borró el perfil'
    Assert-True (Test-Path -LiteralPath $centinelaCopia -PathType Leaf) 'la desinstalación borró la copia datos-openbook'
    Ok "Desinstalación desde la app instalada (autoborrado del script): app y accesos propios eliminados; perfil y copia intactos"

    # -----------------------------------------------------------------------
    # 3. Instalador .exe: instalación, arranque y desinstalación
    # -----------------------------------------------------------------------
    $instExe = Join-Path $sandbox 'Programas\OpenBook España'
    $appExe = Join-Path $instExe 'App'
    $perfilExe = Join-Path $instExe 'Perfil Nuevo'
    $argExe = '/S /D="' + $appExe + '" /Perfil="' + $perfilExe + '" /NoIniciar'
    $r = Invoke-Exe $script:ExeRuta $argExe
    Assert-True ($r.ExitCode -eq 0) "el .exe falló en instalación silenciosa (código $($r.ExitCode)): $($r.StdErr)"
    Assert-True (Test-Path -LiteralPath (Join-Path $appExe 'index.html') -PathType Leaf) 'el .exe no instaló index.html'
    Assert-True (Test-Path -LiteralPath $perfilExe -PathType Container) 'el .exe no creó el perfil aislado'
    $mExe = ConvertFrom-Json ([System.IO.File]::ReadAllText((Join-Path $appExe '.openbook-install.json'), [System.Text.Encoding]::UTF8))
    Assert-True ([string]$mExe.version -eq $script:Version -and $mExe.perfil -eq $perfilExe) 'manifiesto instalado inesperado tras el .exe'
    Assert-True (@($mExe.archivos).Count -eq @($rel.archivos).Count) 'el .exe no instaló exactamente los archivos publicados'
    foreach ($entrada in @($rel.archivos)) {
        $fa = Join-Path $appExe ([string]$entrada.ruta -replace '/', '\')
        Assert-True (Test-Path -LiteralPath $fa -PathType Leaf) "falta tras instalar con .exe: $($entrada.ruta)"
        Assert-True ((Get-Sha256 $fa) -eq ([string]$entrada.sha256).ToLowerInvariant()) "archivo instalado por .exe alterado: $($entrada.ruta)"
    }
    $lnkExe = Join-Path $menuAislado 'OpenBook\OpenBook.lnk'
    $lnkDes = Join-Path $menuAislado 'OpenBook\Desinstalar OpenBook.lnk'
    Assert-True (Test-Path -LiteralPath $lnkExe -PathType Leaf) 'el .exe no creó OpenBook.lnk'
    Assert-True (Test-Path -LiteralPath $lnkDes -PathType Leaf) 'el .exe no creó Desinstalar OpenBook.lnk'
    $infoDes = Get-InfoAcceso $lnkDes
    Assert-True ($infoDes.Arguments -match '-Desinstalar' -and $infoDes.Arguments -match '-Confirmar') 'Desinstalar OpenBook.lnk no invoca la desinstalación con confirmación'
    Assert-True ($infoDes.Arguments.IndexOf((Join-Path $appExe 'instalar.ps1'), [System.StringComparison]::OrdinalIgnoreCase) -ge 0) 'Desinstalar OpenBook.lnk no apunta al instalador de la app'
    $tempSetupDespues = @(Get-ChildItem -LiteralPath ([System.IO.Path]::GetTempPath()) -Directory -Filter 'OpenBookSetup-*' -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
    Assert-True ((@($tempSetupDespues | Where-Object { $tempSetupAntes -notcontains $_ })).Count -eq 0) 'quedaron carpetas temporales OpenBookSetup-* tras el .exe'
    Ok "Instalador .exe silencioso en ruta con espacios y acentos: archivos, hashes, manifiesto, perfil y accesos propios correctos"

    # 3a. Arranque normal con el lanzador (perfil propio, sin tocar el perfil real)
    $launcher = Join-Path $appExe 'Iniciar-OpenBook.ps1'
    $perfilNormal = Join-Path $instExe 'Perfil Arranque Normal'
    $r = Invoke-Ps5 $launcher @('-Perfil', $perfilNormal, '-SinDialogos')
    Assert-True ($r.ExitCode -eq 0) "Iniciar-OpenBook.ps1 falló al arrancar (código $($r.ExitCode)): $($r.Output)"
    $procNav = $null
    $limite = (Get-Date).AddSeconds(20)
    while ((Get-Date) -lt $limite) {
        $procs = @(Get-ProcesosNavegadorPerfil $perfilNormal)
        $procNav = $procs | Where-Object { $_.CommandLine -match 'index\.html' } | Select-Object -First 1
        if ($null -ne $procNav) { break }
        Start-Sleep -Milliseconds 250
    }
    Assert-True ($null -ne $procNav) 'el lanzador no inició Chrome/Edge con el perfil propio y la URL file://'
    $cmdNav = [string]$procNav.CommandLine
    Assert-True ($cmdNav -match '--user-data-dir') 'el navegador no recibió --user-data-dir'
    Assert-True ($cmdNav.IndexOf($perfilNormal, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) 'el navegador no usó el perfil aislado solicitado'
    Assert-True ($cmdNav -match '--no-first-run' -and $cmdNav -match '--no-default-browser-check') 'faltan opciones de primera ejecución segura'
    Assert-True ($cmdNav -match 'index\.html') 'la URL file:// de index.html no está entre los argumentos del navegador'
    Assert-True (Test-Path -LiteralPath $perfilNormal -PathType Container) 'no existe la carpeta del perfil de arranque'
    Stop-NavegadoresPerfil $perfilNormal
    Ok "Arranque normal: Chrome iniciado por el lanzador con --user-data-dir aislado, sin primer uso y URL file:// de index.html"

    # 3b. Arranque real + carga de la app comprobada por CDP
    $perfilCdp = Join-Path $instExe 'Perfil CDP'
    $r = Invoke-Ps5 $launcher @('-Perfil', $perfilCdp, '-ArgumentosNavegador', '--headless=new --remote-debugging-port=0 --disable-gpu', '-SinDialogos')
    Assert-True ($r.ExitCode -eq 0) "el lanzador falló al iniciar Chrome para CDP: $($r.Output)"
    $smokeJs = Join-Path $PSScriptRoot 'pruebas\smoke-navegador.js'
    $salidaNodo = @(& $nodeCmd.Source $smokeJs $perfilCdp (Join-Path $appExe 'index.html') 30000 2>&1 | ForEach-Object { [string]$_ })
    $codigoNodo = $LASTEXITCODE
    Assert-True ($codigoNodo -eq 0) "la comprobación CDP del navegador falló:`n$($salidaNodo -join "`n")"
    $jsonNodo = ConvertFrom-Json ($salidaNodo[$salidaNodo.Count - 1])
    Assert-True ($jsonNodo.ok -eq $true -and $jsonNodo.href -like 'file://*index.html*' -and @($jsonNodo.basesDatos) -contains 'OpenBook') 'la comprobación CDP no devolvió el resultado esperado'
    Stop-NavegadoresPerfil $perfilCdp
    Ok "Arranque real en Chrome (file://, perfil aislado): título, interfaz, CSS, scripts e IndexedDB OpenBook cargados sin excepciones JS"

    # 3c. Desinstalación con el .exe conservando datos
    $centinelaPerfilExe = Join-Path $perfilExe 'datos-prueba.txt'
    [System.IO.File]::WriteAllText($centinelaPerfilExe, 'perfil conservado', [System.Text.Encoding]::UTF8)
    $r = Invoke-Exe $script:ExeRuta ('/S /Desinstalar /D="' + $appExe + '"')
    Assert-True ($r.ExitCode -eq 0) "el .exe falló al desinstalar (código $($r.ExitCode)): $($r.StdErr)"
    Assert-True (!(Test-Path -LiteralPath $appExe)) 'la app no se eliminó al desinstalar con el .exe'
    Assert-True (!(Test-Path -LiteralPath (Join-Path $menuAislado 'OpenBook'))) 'los accesos propios no se eliminaron al desinstalar con el .exe'
    Assert-True (Test-Path -LiteralPath $centinelaPerfilExe -PathType Leaf) 'el .exe borró el perfil al desinstalar'
    Assert-True (Test-Path -LiteralPath $centinelaCopia -PathType Leaf) 'el .exe borró la copia datos-openbook'
    Ok "Desinstalación con el .exe: app y accesos propios eliminados; perfil, biblioteca simulada y copia datos-openbook conservados"

    # -----------------------------------------------------------------------
    # 4. Actualización desde versión anterior y reinstalación idempotente
    # -----------------------------------------------------------------------
    $oldDist = Join-Path $sandbox 'dist-0.9.0'
    $rOld = Invoke-Ps5 (Join-Path $PSScriptRoot 'build-release.ps1') @('-Version', '0.9.0', '-OutputDir', $oldDist)
    Assert-True ($rOld.ExitCode -eq 0) "no se pudo generar la versión anterior 0.9.0 para probar la actualización:`n$($rOld.Output)"
    $oldZip = Join-Path $oldDist 'OpenBook-0.9.0.zip'
    $oldExtraido = Join-Path $sandbox 'zip-0.9.0'
    [System.IO.Compression.ZipFile]::ExtractToDirectory($oldZip, $oldExtraido)
    $instUpd = Join-Path $sandbox 'actualizacion'
    $appUpd = Join-Path $instUpd 'App'
    $perfilUpd = Join-Path $instUpd 'Perfil'
    $r = Invoke-Ps5 (Join-Path $oldExtraido 'instalar.ps1') @('-Destino', $appUpd, '-Perfil', $perfilUpd, '-NoIniciar')
    Assert-True ($r.ExitCode -eq 0) "no se pudo instalar la versión 0.9.0:`n$($r.Output)"
    $mUpd = ConvertFrom-Json ([System.IO.File]::ReadAllText((Join-Path $appUpd '.openbook-install.json'), [System.Text.Encoding]::UTF8))
    Assert-True ([string]$mUpd.version -eq '0.9.0') 'la instalación inicial no quedó en 0.9.0'
    # Simular datos del usuario, un archivo obsoleto gestionado y un archivo ajeno dentro de App.
    $centinelaUpd = Join-Path $perfilUpd 'datos-prueba.txt'
    [System.IO.File]::WriteAllText($centinelaUpd, 'biblioteca de la versión anterior', [System.Text.Encoding]::UTF8)
    [System.IO.File]::WriteAllText((Join-Path $appUpd 'obsoleto.txt'), 'archivo gestionado antiguo', [System.Text.Encoding]::UTF8)
    $mUpd.archivos = @($mUpd.archivos) + [pscustomobject]@{ ruta = 'obsoleto.txt'; sha256 = ('0' * 64); bytes = 25 }
    Write-JsonUtf8 (Join-Path $appUpd '.openbook-install.json') $mUpd
    [System.IO.File]::WriteAllText((Join-Path $appUpd 'nota-usuario.txt'), 'archivo ajeno que debe conservarse', [System.Text.Encoding]::UTF8)

    $r = Invoke-Exe $script:ExeRuta ('/S /D="' + $appUpd + '" /Perfil="' + $perfilUpd + '" /NoIniciar')
    Assert-True ($r.ExitCode -eq 0) "falló la actualización 0.9.0 -> $($script:Version) con el .exe: $($r.StdErr)"
    $mUpd2 = ConvertFrom-Json ([System.IO.File]::ReadAllText((Join-Path $appUpd '.openbook-install.json'), [System.Text.Encoding]::UTF8))
    Assert-True ([string]$mUpd2.version -eq $script:Version) "la actualización no dejó la versión $($script:Version)"
    Assert-True (!(Test-Path -LiteralPath (Join-Path $appUpd 'obsoleto.txt'))) 'la actualización no eliminó el archivo gestionado obsoleto'
    Assert-True (Test-Path -LiteralPath (Join-Path $appUpd 'nota-usuario.txt') -PathType Leaf) 'la actualización borró un archivo ajeno de la carpeta App'
    Assert-True (Test-Path -LiteralPath $centinelaUpd -PathType Leaf) 'la actualización borró el perfil'
    Assert-True ((Get-Sha256 (Join-Path $appUpd 'index.html')) -eq (Get-Sha256 (Join-Path $zipExtraido 'index.html'))) 'index.html no quedó actualizado'
    foreach ($entrada in @($rel.archivos)) {
        $fa = Join-Path $appUpd ([string]$entrada.ruta -replace '/', '\')
        Assert-True (Test-Path -LiteralPath $fa -PathType Leaf) "falta tras actualizar: $($entrada.ruta)"
        Assert-True ((Get-Sha256 $fa) -eq ([string]$entrada.sha256).ToLowerInvariant()) "archivo actualizado alterado: $($entrada.ruta)"
    }
    Assert-True (Test-Path -LiteralPath (Join-Path $menuAislado 'OpenBook\OpenBook.lnk') -PathType Leaf) 'la actualización perdió el acceso directo propio'
    $infoUpd = Get-InfoAcceso (Join-Path $menuAislado 'OpenBook\OpenBook.lnk')
    Assert-True ($infoUpd.Arguments.IndexOf($appUpd, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) 'el acceso directo actualizado no apunta a la carpeta actualizada'
    Ok "Actualización 0.9.0 -> $($script:Version): archivos renovados, obsoleto gestionado eliminado, archivo ajeno y perfil conservados, acceso directo actualizado"

    # Reinstalar la misma versión debe ser idempotente y conservar datos.
    $r = Invoke-Exe $script:ExeRuta ('/S /D="' + $appUpd + '" /Perfil="' + $perfilUpd + '" /NoIniciar')
    Assert-True ($r.ExitCode -eq 0) "falló la reinstalación de la misma versión: $($r.StdErr)"
    Assert-True (Test-Path -LiteralPath $centinelaUpd -PathType Leaf) 'la reinstalación borró el perfil'
    Assert-True (Test-Path -LiteralPath (Join-Path $appUpd 'nota-usuario.txt') -PathType Leaf) 'la reinstalación borró el archivo ajeno'
    Assert-True (Test-Path -LiteralPath (Join-Path $appUpd 'index.html') -PathType Leaf) 'la reinstalación no dejó index.html'
    Ok "Reinstalación de la misma versión idempotente: datos, perfil y archivo ajeno intactos"

    $r = Invoke-Exe $script:ExeRuta ('/S /Desinstalar /D="' + $appUpd + '"')
    Assert-True ($r.ExitCode -eq 0) "falló la desinstalación tras actualizar: $($r.StdErr)"
    Assert-True (!(Test-Path -LiteralPath (Join-Path $appUpd 'index.html'))) 'la desinstalación tras actualizar dejó index.html'
    Assert-True (Test-Path -LiteralPath (Join-Path $appUpd 'nota-usuario.txt') -PathType Leaf) 'la desinstalación borró el archivo ajeno de App'
    Assert-True (Test-Path -LiteralPath $centinelaUpd -PathType Leaf) 'la desinstalación tras actualizar borró el perfil'
    Assert-True (!(Test-Path -LiteralPath (Join-Path $menuAislado 'OpenBook'))) 'quedaron accesos propios tras desinstalar la actualización'
    Ok "Desinstalación tras actualizar: solo queda el archivo ajeno; perfil y datos conservados"

    # -----------------------------------------------------------------------
    # 5. Accesos directos ajenos existentes: no se reemplazan
    # -----------------------------------------------------------------------
    $localPrevio = Join-Path $sandbox 'LocalPrevio'
    $appDataPrevio = Join-Path $sandbox 'AppDataPrevio'
    New-Item -ItemType Directory -Path $localPrevio, (Join-Path $appDataPrevio 'Microsoft\Windows\Start Menu\Programs\OpenBook') -Force | Out-Null
    $env:LOCALAPPDATA = $localPrevio
    $env:APPDATA = $appDataPrevio
    $menuPrevio = Join-Path $appDataPrevio 'Microsoft\Windows\Start Menu\Programs\OpenBook'
    $lnkAjeno = Join-Path $menuPrevio 'OpenBook.lnk'
    New-AccesoAjeno -Lnk $lnkAjeno -Destino (Join-Path $env:SystemRoot 'System32\notepad.exe') -Argumentos '""C:\documento-del-usuario.txt""' -Descripcion 'Acceso del usuario que no debe tocarse'
    $huellaAjeno = [System.IO.File]::ReadAllBytes($lnkAjeno).Length
    $infoAjenoAntes = Get-InfoAcceso $lnkAjeno
    $appPrevio = Join-Path $sandbox 'previo\App'
    $perfilPrevio = Join-Path $sandbox 'previo\Perfil'
    $r = Invoke-Exe $script:ExeRuta ('/S /D="' + $appPrevio + '" /Perfil="' + $perfilPrevio + '" /NoIniciar')
    Assert-True ($r.ExitCode -eq 0) "la instalación con acceso ajeno existente falló: $($r.StdErr)"
    Assert-True (Test-Path -LiteralPath (Join-Path $appPrevio 'index.html') -PathType Leaf) 'no se instaló la app cuando había un acceso ajeno'
    $infoAjenoDespues = Get-InfoAcceso $lnkAjeno
    Assert-True ($infoAjenoDespues.TargetPath -eq $infoAjenoAntes.TargetPath -and $infoAjenoDespues.Arguments -eq $infoAjenoAntes.Arguments -and $infoAjenoDespues.Description -eq $infoAjenoAntes.Description) 'el instalador modificó un acceso directo ajeno existente'
    Assert-True ([System.IO.File]::ReadAllBytes($lnkAjeno).Length -eq $huellaAjeno) 'cambió el archivo del acceso directo ajeno'
    $mPrevio = ConvertFrom-Json ([System.IO.File]::ReadAllText((Join-Path $appPrevio '.openbook-install.json'), [System.Text.Encoding]::UTF8))
    Assert-True (-not (@($mPrevio.accesos) | Where-Object { $_ -ieq $lnkAjeno })) 'el manifiesto reclamó como propio un acceso directo ajeno'
    Assert-True (Test-Path -LiteralPath (Join-Path $menuPrevio 'Desinstalar OpenBook.lnk') -PathType Leaf) 'no se creó el acceso propio de desinstalación junto al ajeno'
    $r = Invoke-Exe $script:ExeRuta ('/S /Desinstalar /D="' + $appPrevio + '"')
    Assert-True ($r.ExitCode -eq 0) "falló la desinstalación con acceso ajeno presente: $($r.StdErr)"
    Assert-True (Test-Path -LiteralPath $lnkAjeno -PathType Leaf) 'la desinstalación borró el acceso directo ajeno'
    $infoAjenoFinal = Get-InfoAcceso $lnkAjeno
    Assert-True ($infoAjenoFinal.TargetPath -eq $infoAjenoAntes.TargetPath -and $infoAjenoFinal.Arguments -eq $infoAjenoAntes.Arguments) 'la desinstalación modificó el acceso directo ajeno'
    Assert-True (!(Test-Path -LiteralPath (Join-Path $menuPrevio 'Desinstalar OpenBook.lnk'))) 'no se quitó el acceso propio de desinstalación'
    $env:LOCALAPPDATA = $localAislado
    $env:APPDATA = $appDataAislado
    Ok "Acceso directo ajeno del Menú Inicio conservado intacto durante instalación y desinstalación; solo se gestionaron los propios"

    # -----------------------------------------------------------------------
    # 6. Validaciones de seguridad de rutas
    # -----------------------------------------------------------------------
    $ajena = Join-Path $sandbox 'carpeta-ajena'
    New-Item -ItemType Directory -Path $ajena -Force | Out-Null
    $importante = Join-Path $ajena 'importante.txt'
    [System.IO.File]::WriteAllText($importante, 'no tocar', [System.Text.Encoding]::UTF8)
    $r = Invoke-Ps5 (Join-Path $zipExtraido 'instalar.ps1') @('-Destino', $ajena, '-Perfil', (Join-Path $sandbox 'perfil-ajeno'), '-NoIniciar', '-SinAccesos')
    Assert-True ($r.ExitCode -ne 0) 'se aceptó instalar en una carpeta no vacía que no es OpenBook'
    Assert-True ((Get-Content -LiteralPath $importante -Raw).Trim() -eq 'no tocar') 'se modificó una carpeta ajena'
    Assert-True (@(Get-ChildItem -LiteralPath $ajena -Force).Count -eq 1) 'se añadieron archivos a una carpeta ajena'

    $r = Invoke-Ps5 (Join-Path $zipExtraido 'instalar.ps1') @('-Destino', (Join-Path $sandbox 'solape\App'), '-Perfil', (Join-Path $sandbox 'solape\App\Perfil'), '-NoIniciar', '-SinAccesos')
    Assert-True ($r.ExitCode -ne 0) 'se aceptó un perfil dentro de la carpeta de aplicación'
    Assert-True (!(Test-Path -LiteralPath (Join-Path $sandbox 'solape'))) 'se crearon archivos antes de rechazar el solape de rutas'

    $perfilRealSimulado = Join-Path $localAislado 'Google\Chrome\User Data'
    New-Item -ItemType Directory -Path $perfilRealSimulado -Force | Out-Null
    [System.IO.File]::WriteAllText((Join-Path $perfilRealSimulado 'Preferences'), '{"protegido":true}', [System.Text.Encoding]::UTF8)
    $r = Invoke-Ps5 (Join-Path $zipExtraido 'instalar.ps1') @('-Destino', (Join-Path $sandbox 'perfil-real\App'), '-Perfil', $perfilRealSimulado, '-NoIniciar', '-SinAccesos')
    Assert-True ($r.ExitCode -ne 0) 'se aceptó como perfil propio el perfil personal de Chrome'
    Assert-True ((Get-Content -LiteralPath (Join-Path $perfilRealSimulado 'Preferences') -Raw).Trim() -eq '{"protegido":true}') 'se modificó el perfil personal simulado'
    Ok "Validaciones: carpeta ajena intacta, solape app/perfil rechazado y perfil personal de navegador rechazado sin modificar"

    # -----------------------------------------------------------------------
    # 7. Comprobar que el entorno real no se tocó
    # -----------------------------------------------------------------------
    $env:LOCALAPPDATA = $realLocal
    $env:APPDATA = $realAppData
    $envCambiado = $false
    Assert-True ((Get-HuellaDirectorio $realDesktop) -eq $huellaDesktopAntes) 'el Escritorio real cambió durante las pruebas'
    Assert-True ((Get-HuellaDirectorio $realPrograms) -eq $huellaProgramsAntes) 'el Menú Inicio personal cambió durante las pruebas'
    Assert-True ((Get-HuellaDirectorio $realOpenBookLocal) -eq $huellaOpenBookLocalAntes) 'se modificó %LOCALAPPDATA%\OpenBook real'
    Assert-True ((Get-HuellaDirectorio $realOpenBookMenu) -eq $huellaOpenBookMenuAntes) 'se modificó el acceso OpenBook real del Menú Inicio'
    Ok "Escritorio real, Menú Inicio personal y %LOCALAPPDATA%\OpenBook real sin cambios"

    $exito = $true
}
catch {
    $codigoSalida = 1
    Write-Host "[FALLO] $($_.Exception.Message)" -ForegroundColor Red
    if ($_.ScriptStackTrace) { Write-Host $_.ScriptStackTrace -ForegroundColor DarkGray }
}
finally {
    if ($envCambiado) {
        $env:LOCALAPPDATA = $realLocal
        $env:APPDATA = $realAppData
    }
    # Cerrar cualquier navegador de prueba que haya quedado abierto con perfiles del sandbox.
    try {
        $clave = $sandbox.ToLowerInvariant()
        $restantes = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(chrome|msedge)\.exe$' -and $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($clave) })
        foreach ($p in $restantes) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
        if ($restantes.Count -gt 0) { Start-Sleep -Milliseconds 800 }
    }
    catch { }
    if ($exito -and !$MantenerTemporal) {
        if (Test-Path -LiteralPath $sandbox) { Remove-Item -LiteralPath $sandbox -Recurse -Force -ErrorAction SilentlyContinue }
        Write-Host "Entorno temporal eliminado. Pruebas superadas: $($script:Pruebas)." -ForegroundColor Green
    }
    else {
        Write-Host "Entorno temporal conservado para diagnóstico: $sandbox" -ForegroundColor Yellow
    }
}
exit $codigoSalida
