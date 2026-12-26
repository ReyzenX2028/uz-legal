@echo off
chcp 65001 >nul
setlocal EnableExtensions
title UZ LEGAL - launcher
cd /d "%~dp0"

set "ROOT=%~dp0"
set "PY=python"
python --version >nul 2>nul || set "PY=py -3"

if not exist "%ROOT%logs" mkdir "%ROOT%logs"

echo ============================================================
echo   UZ LEGAL - local launch
echo   Project folder: %ROOT%
echo ============================================================
echo.

if not exist "%ROOT%backend\app\main.py" (
  echo [ERROR] backend\app\main.py was not found.
  echo         Keep START.bat in the project root folder and run it again.
  pause
  exit /b 1
)

rem ---------------------------------------------------------------- frontend deps
if not exist "%ROOT%frontend\node_modules" (
  echo [1/5] frontend\node_modules is missing. Running "npm install" ...
  pushd "%ROOT%frontend"
  call npm.cmd install
  if errorlevel 1 (
    popd
    echo [ERROR] npm install failed. Install Node.js 20 or newer and retry.
    pause
    exit /b 1
  )
  popd
) else (
  echo [1/5] Frontend dependencies: OK
)

rem ---------------------------------------------------------------- backend
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if not errorlevel 1 (
  echo [2/5] Backend is already running on port 8000.
) else (
  echo [2/5] Starting backend on http://127.0.0.1:8000 ...
  start "UZ LEGAL Backend" /min /D "%ROOT%backend" cmd /c "chcp 65001 >nul & %PY% -m uvicorn app.main:app --host 127.0.0.1 --port 8000 > ..\logs\backend.log 2>&1"
)

rem ---------------------------------------------------------------- frontend
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if not errorlevel 1 (
  echo [3/5] Frontend is already running on port 5173.
) else (
  echo [3/5] Starting frontend on http://127.0.0.1:5173 ...
  start "UZ LEGAL Frontend" /min /D "%ROOT%frontend" cmd /c "chcp 65001 >nul & call npm.cmd run dev > ..\logs\frontend.log 2>&1"
)

rem ---------------------------------------------------------------- wait: backend
echo [4/5] Waiting for the backend health check ...
powershell -NoProfile -Command "$ok=$false; for($i=0;$i -lt 80;$i++){ try { $r=Invoke-WebRequest -Uri 'http://127.0.0.1:8000/api/health' -UseBasicParsing -TimeoutSec 2; if($r.StatusCode -eq 200){$ok=$true;break} } catch {}; Start-Sleep -Milliseconds 500 }; if($ok){exit 0}else{exit 1}"
if errorlevel 1 (
  echo.
  echo [ERROR] The backend did not respond at http://127.0.0.1:8000/api/health
  echo         Last lines of logs\backend.log:
  powershell -NoProfile -Command "if (Test-Path '%ROOT%logs\backend.log') { Get-Content -Path '%ROOT%logs\backend.log' -Tail 25 }"
  echo.
  echo         Hint: run backend\install.bat first, then START.bat again.
  pause
  exit /b 1
)

rem ---------------------------------------------------------------- wait: frontend
echo [5/5] Waiting for the frontend dev server ...
powershell -NoProfile -Command "$ok=$false; for($i=0;$i -lt 80;$i++){ try { $r=Invoke-WebRequest -Uri 'http://127.0.0.1:5173/' -UseBasicParsing -TimeoutSec 2; if($r.StatusCode -eq 200){$ok=$true;break} } catch {}; Start-Sleep -Milliseconds 500 }; if($ok){exit 0}else{exit 1}"
if errorlevel 1 (
  echo.
  echo [ERROR] The frontend did not respond at http://127.0.0.1:5173/
  echo         Last lines of logs\frontend.log:
  powershell -NoProfile -Command "if (Test-Path '%ROOT%logs\frontend.log') { Get-Content -Path '%ROOT%logs\frontend.log' -Tail 25 }"
  echo.
  echo         Hint: install Node.js 20 or newer and run START.bat again.
  pause
  exit /b 1
)

echo.
echo ============================================================
echo   UZ LEGAL is running
echo     Frontend : http://127.0.0.1:5173
echo     Backend  : http://127.0.0.1:8000
echo     API docs : http://127.0.0.1:8000/api/docs
echo     Logs     : logs\backend.log, logs\frontend.log
echo.
echo   To stop both servers run STOP.bat
echo ============================================================
echo.
start "" "http://127.0.0.1:5173"
exit /b 0
