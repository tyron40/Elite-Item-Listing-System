@echo off
cd /d "%~dp0"
title Elite Item Listing - USB Camera
where py >nul 2>nul
if not errorlevel 1 (
  set "PY=py -3"
) else (
  where python >nul 2>nul
  if not errorlevel 1 (
    set "PY=python"
  ) else (
    echo Install Python 3.10 or newer from https://www.python.org/downloads/windows/
    echo Then reopen this launcher.
    pause
    exit /b 1
  )
)
%PY% -c "import imageio_ffmpeg" >nul 2>nul
if errorlevel 1 (
  echo Installing the FFmpeg video decoder...
  %PY% -m pip install --user imageio-ffmpeg==0.6.0
  if errorlevel 1 (
    echo Could not install video decoder.
    pause
    exit /b 1
  )
)
%PY% bridge.py
pause
