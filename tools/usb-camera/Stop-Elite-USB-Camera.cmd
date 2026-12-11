@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Elite USB Camera - Stop
cd /d "%~dp0"
set "ELITE_CAMERA_HOME=%LOCALAPPDATA%\EliteUsbCamera"
set "ELITE_CAMERA_TOOLS=%ELITE_CAMERA_HOME%\tools"
set "ELITE_PYTHON=%ELITE_CAMERA_HOME%\python-3.14.11\python.exe"
if not exist "%ELITE_PYTHON%" (
    echo Elite USB Camera is not set up.
    pause
    exit /b 0
)
"%ELITE_PYTHON%" -u "%~dp0bridge.py" --stop
if errorlevel 1 (
    echo Check the camera log at "%ELITE_CAMERA_HOME%\camera.log".
    pause
    exit /b 1
)
timeout /t 3 /nobreak >nul
exit /b 0
