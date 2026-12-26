@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0bridge-win7.ps1"
if errorlevel 1 echo Conector encerrado. Confira a configuracao.
pause
