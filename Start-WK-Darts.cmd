@echo off
setlocal
cd /d "%~dp0"
set "darts_python=python"
where python >nul 2>nul
if errorlevel 1 set "darts_python=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
"%darts_python%" -c "import openpyxl" >nul 2>nul
if errorlevel 1 (
  echo Installeer Python en voer eenmaal uit: python -m pip install -r requirements.txt
  pause
  exit /b 1
)
start "" "http://127.0.0.1:8765/"
"%darts_python%" scripts\dashboard.py --serve
if errorlevel 1 pause
