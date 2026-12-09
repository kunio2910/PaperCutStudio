@echo off
setlocal
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" main.py %*
  if errorlevel 1 goto failed
  exit /b
)
if exist "dist\0.3.0\Paper Cut Studio\Paper Cut Studio.exe" (
  start "" "dist\0.3.0\Paper Cut Studio\Paper Cut Studio.exe" %*
  exit /b
)
if exist "dist\Paper Cut Studio\Paper Cut Studio.exe" (
  start "" "dist\Paper Cut Studio\Paper Cut Studio.exe"
  exit /b
)
if not exist ".venv\Scripts\python.exe" (
  python -m venv .venv
  if errorlevel 1 goto failed
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt
  if errorlevel 1 goto failed
)
".venv\Scripts\python.exe" main.py %*
if errorlevel 1 goto failed
exit /b
:failed
echo Cannot start Paper Cut Studio. See README.md for setup.
pause
exit /b 1
