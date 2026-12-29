@echo off
setlocal
cd /d "%~dp0runner"
where java >nul 2>&1 || (echo Please install JDK 17 or 21 and set PATH. & goto fail)
if not exist .venv\Scripts\python.exe (
 where py >nul 2>&1
 if errorlevel 1 (python -m venv .venv) else (py -3 -m venv .venv)
 if errorlevel 1 goto fail
)
set "PY=.venv\Scripts\python.exe"
"%PY%" -c "import fastapi,uvicorn" >nul 2>&1 || "%PY%" -m pip install -r requirements.txt
if errorlevel 1 goto fail
"%PY%" launch.py %*
if errorlevel 1 goto fail
exit /b 0
:fail
echo See runner\README.md for setup.
pause
exit /b 1
