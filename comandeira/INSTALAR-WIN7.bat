@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0install-win7.ps1"
if errorlevel 1 echo Falha na instalacao. Confira os requisitos e a politica de scripts.
pause
