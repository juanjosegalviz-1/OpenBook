@echo off
setlocal
rem Instalador local de OpenBook para Windows (sin administrador).
rem Uso: Instalar-OpenBook.cmd [-NoIniciar] [-SinAccesos] [-Destino ruta] [-Perfil ruta]
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1" %*
set "RC=%ERRORLEVEL%"
echo.
if not "%RC%"=="0" (
  echo La instalacion no se pudo completar ^(codigo %RC%^).
  echo Revisa el mensaje anterior. No se modificaron datos personales.
) else (
  echo Proceso terminado. Puedes cerrar esta ventana.
)
pause
exit /b %RC%
