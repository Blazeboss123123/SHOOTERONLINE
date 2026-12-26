@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found, opening the game directly instead.
  start "" "index.html"
  exit /b
)
if not exist node_modules call npm install --omit=dev
node server.js
pause
