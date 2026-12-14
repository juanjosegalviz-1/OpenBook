@echo off
setlocal
rem Desinstala OpenBook y sus accesos directos propios.
rem Conserva siempre el perfil de navegador, la biblioteca y las copias datos-openbook.
powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0instalar.ps1" -Desinstalar -Confirmar %*
exit /b %ERRORLEVEL%
