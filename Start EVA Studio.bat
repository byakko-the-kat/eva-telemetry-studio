@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul
title EVA Telemetry Studio
cd /d "%~dp0"

if "%PORT%"=="" set "PORT=4000"
echo %PORT%| findstr /r "^[0-9][0-9]*$" >nul || set "PORT=4000"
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

set "NODE_MAJOR=0"
for /f "delims=" %%v in ('node -p "parseInt(process.versions.node.split('.')[0], 10)" 2^>nul') do set "NODE_MAJOR=%%v"
echo !NODE_MAJOR!| findstr /r "^[0-9][0-9]*$" >nul || set "NODE_MAJOR=0"
if !NODE_MAJOR! LSS 20 (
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

where ffprobe >nul 2>&1
if errorlevel 1 (
  echo [ERROR] ffprobe was not found in PATH.
  echo Install full FFmpeg via winget:  winget install Gyan.FFmpeg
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

REM If EVA Studio is already running on this port, open browser cleanly instead of failing with EADDRINUSE
curl.exe --noproxy "*" -fsS "%URL%/api/themes" >nul 2>&1
if not errorlevel 1 (
  echo [INFO] EVA Telemetry Studio is already running at %URL%
  start "" "%URL%"
  exit /b 0
)

echo [INFO] Starting EVA Telemetry Studio on %URL%
echo [INFO] Keep this window open while using Studio. Press Ctrl+C to stop.
echo.

REM Poll local server cleanly in background without relying on `timeout` (which fails on redirected stdin)
start "" /b cmd /c "for /L %%i in (1,1,40) do (curl.exe --noproxy "*" -fsS "%URL%/api/themes" >nul 2>&1 && (start "" "%URL%" & exit /b 0) || ping 127.0.0.1 -n 2 >nul)"

node server.js
if errorlevel 1 (
  echo.
  echo [ERROR] Server exited unexpectedly.
  pause
)
