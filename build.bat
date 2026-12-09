@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" python -m venv .venv
if errorlevel 1 goto failed
".venv\Scripts\python.exe" -m pip install -r requirements-build.txt
if errorlevel 1 goto failed
".venv\Scripts\python.exe" build_windows.py
if errorlevel 1 goto failed
echo Build ready: dist\0.3.0\Paper Cut Studio\Paper Cut Studio.exe
pause
exit /b
:failed
echo Build failed. See the error above.
pause
exit /b 1
