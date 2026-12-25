@echo off
setlocal
chcp 65001 >nul
title EVA Telemetry Studio
cd /d "%~dp0"

if "%PORT%"=="" set PORT=4000
set "URL=http://127.0.0.1:%PORT%"

echo ==================================================
echo   EVA Telemetry Studio // NERV Cockpit Launcher
echo ==================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js 20+ was not found in PATH.
  echo Install via winget:  winget install OpenJS.NodeJS.LTS
  echo Or download from:    https://nodejs.org/
  echo.
  pause
  exit /b 1
)

for /f "delims=" %%v in ('node -p "parseInt(process.versions.node.split('.')[0], 10)"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 20 (
  echo [ERROR] Node.js 20+ is required. Please upgrade from https://nodejs.org/
  echo.
  pause
  exit /b 1
)

where ffmpeg >nul 2>&1
if errorlevel 1 (
  echo [ERROR] FFmpeg was not found in PATH.
  echo Install via winget:  winget install Gyan.FFmpeg
  echo Then reopen this launcher.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [INFO] First-time setup: installing dependencies ^(npm install^)...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
  echo.
)

echo [INFO] Starting EVA Telemetry Studio on %URL%
echo [INFO] Keep this window open while using Studio. Press Ctrl+C to stop.
echo.

start "" /b cmd /c "timeout /t 2 /nobreak >nul && start "" "%URL%""
node server.js
if errorlevel 1 (
  echo.
  echo [ERROR] Server exited unexpectedly.
  pause
)
