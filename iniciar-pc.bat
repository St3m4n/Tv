@echo off
rem Abre IPTV Libre en el navegador del PC (necesita Node.js: https://nodejs.org)
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo No se encontro Node.js. Instalalo desde https://nodejs.org y vuelve a intentar.
  pause
  exit /b 1
)
start "" http://localhost:8000
node server.js 8000
