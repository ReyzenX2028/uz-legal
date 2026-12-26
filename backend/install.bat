@echo off
chcp 65001 >nul
setlocal EnableExtensions
title UZ LEGAL - install backend
cd /d "%~dp0"

echo ============================================================
echo   UZ LEGAL - backend installation
echo ============================================================
echo.

where python >nul 2>nul
if errorlevel 1 goto :try_py
python --version >nul 2>nul
if errorlevel 1 goto :try_py
set "PY=python"
goto :py_ok

:try_py
where py >nul 2>nul
if errorlevel 1 goto :no_python
py -3 --version >nul 2>nul
if errorlevel 1 goto :no_python
set "PY=py -3"
goto :py_ok

:no_python
echo [ERROR] Python 3.11 or newer was not found in PATH.
echo         Install Python from https://www.python.org/downloads/ and enable
echo         "Add python.exe to PATH" during setup, then run this file again.
exit /b 1

:py_ok
echo [1/3] Installing Python dependencies from requirements.txt ...
%PY% -m pip install --disable-pip-version-check -r requirements.txt
if errorlevel 1 goto :fail

echo.
echo [2/3] Checking source files and rebuilding ..\sql\legal.db ...
%PY% scripts\import_laws.py
if errorlevel 1 goto :fail

echo.
echo [3/3] Running backend test suite ...
%PY% -m pytest tests -q
if errorlevel 1 goto :fail

echo.
echo ============================================================
echo   Backend is ready. Database: ..\sql\legal.db
echo   Next step: run START.bat from the project root.
echo ============================================================
exit /b 0

:fail
echo.
echo [ERROR] Installation failed. Read the messages above.
echo         If dependency download failed, check the Internet connection
echo         and run backend\install.bat again.
exit /b 1
