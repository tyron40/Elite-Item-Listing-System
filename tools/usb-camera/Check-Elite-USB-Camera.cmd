@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Elite USB Camera - Status
cd /d "%~dp0"
set "ELITE_CAMERA_HOME=%LOCALAPPDATA%\EliteUsbCamera"
set "ELITE_CAMERA_TOOLS=%ELITE_CAMERA_HOME%\tools"
set "ELITE_PYTHON=%ELITE_CAMERA_HOME%\python-3.14.11\python.exe"
if not exist "%ELITE_PYTHON%" (
    echo Elite USB Camera is not set up.
    pause
    exit /b 1
)
"%ELITE_PYTHON%" -u "%~dp0bridge.py" --status
echo.
set "ELITE_ADB=%ELITE_CAMERA_TOOLS%\scrcpy-win64-v4.0\adb.exe"
if exist "%ELITE_ADB%" (
    echo ADB device scan:
    "%ELITE_ADB%" devices -l
) else (
    echo ADB is missing. Start the companion to install its dependencies.
)
echo.
echo Logs: "%ELITE_CAMERA_HOME%\camera.log"
pause
