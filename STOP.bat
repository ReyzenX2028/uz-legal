@echo off
chcp 65001 >nul
setlocal EnableExtensions
title UZ LEGAL - stop
cd /d "%~dp0"

echo Stopping UZ LEGAL servers ...

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ports = 8000, 5173, 4173; $found = $false; foreach ($port in $ports) { $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue; foreach ($c in $conns) { $procId = $c.OwningProcess; if (-not $procId -or $procId -eq $PID) { continue }; $p = Get-Process -Id $procId -ErrorAction SilentlyContinue; if ($p) { Write-Host ('  port ' + $port + ': stopping ' + $p.ProcessName + ' (PID ' + $procId + ')'); Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue; $found = $true } } }; if (-not $found) { Write-Host '  no running servers found on ports 8000, 5173, 4173' }"

rem Close the minimized launcher windows (if any) started by START.bat.
taskkill /F /T /FI "WINDOWTITLE eq UZ LEGAL Backend*" >nul 2>nul
taskkill /F /T /FI "WINDOWTITLE eq UZ LEGAL Frontend*" >nul 2>nul

echo Done.
exit /b 0
