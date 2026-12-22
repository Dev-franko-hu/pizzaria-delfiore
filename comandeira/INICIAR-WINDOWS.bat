@echo off
cd /d "%~dp0"
if not exist config.local.json (
  echo Copie config.example.json para config.local.json e preencha a chave.
  pause
  exit /b 1
)
where node >nul 2>&1
if errorlevel 1 (
  echo Instale Node.js 24 antes de iniciar.
  pause
  exit /b 1
)
node bridge.mjs config.local.json
pause
