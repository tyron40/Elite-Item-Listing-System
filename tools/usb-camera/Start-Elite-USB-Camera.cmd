@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Elite Item Listing - USB Camera Setup
cd /d "%~dp0" || goto failed
if not exist "%~dp0bridge.py" (
    echo Please extract ALL files from the ZIP before running this launcher.
    goto failed
)
set "ELITE_CAMERA_ROOT=%~dp0"
set "ELITE_CAMERA_HOME=%LOCALAPPDATA%\EliteUsbCamera"
if not exist "%ELITE_CAMERA_HOME%" mkdir "%ELITE_CAMERA_HOME%"
if not exist "%ELITE_CAMERA_HOME%" goto failed
set "ELITE_CAMERA_TOOLS=%ELITE_CAMERA_HOME%\tools"
echo ==================================================
echo Elite USB Camera - automatic setup
echo No separately installed Python, pip, or ADB needed.
echo First launch downloads the verified portable tools.
echo The setup window closes after the background service is ready.
echo ==================================================
powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference='Stop'; $status=0; $transcribing=$false; try { Start-Transcript -Path (Join-Path $env:ELITE_CAMERA_HOME 'setup.log') -Force | Out-Null; $transcribing=$true } catch { Write-Warning $_.Exception.Message }; try { if (-not [Environment]::Is64BitOperatingSystem -or $env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { throw 'Windows x64 (Intel/AMD) is required.' }; $runtime=Join-Path $env:ELITE_CAMERA_HOME 'python-3.14.11'; $python=Join-Path $runtime 'python.exe'; if (-not (Test-Path -LiteralPath $python)) { Write-Host '[1/3] Downloading portable Python 3.14.11...'; $zip=Join-Path $env:ELITE_CAMERA_HOME 'python-3.14.11.zip'; $stage=Join-Path $env:ELITE_CAMERA_HOME ('python-stage-'+[Guid]::NewGuid().ToString('N')); [Net.ServicePointManager]::SecurityProtocol=[Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing -Uri 'https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip' -OutFile $zip; if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant() -ne '52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964') { throw 'Python download integrity check failed.' }; Expand-Archive -LiteralPath $zip -DestinationPath $stage -Force; if (-not (Test-Path -LiteralPath (Join-Path $stage 'python.exe'))) { throw 'Portable Python extraction failed.' }; if (Test-Path -LiteralPath $runtime) { Remove-Item -LiteralPath $runtime -Recurse -Force }; Move-Item -LiteralPath $stage -Destination $runtime; Remove-Item -LiteralPath $zip -Force } else { Write-Host '[1/3] Portable Python already installed.' }; & $python --version; if ($LASTEXITCODE -ne 0) { throw 'Portable Python could not start; check Windows Security or reinstall the companion.' }; & $python -u (Join-Path $env:ELITE_CAMERA_ROOT 'bridge.py') --start; if ($LASTEXITCODE -ne 0) { throw ('Camera companion exited with code '+$LASTEXITCODE) } } catch { Write-Host ''; Write-Host ('SETUP FAILED: '+$_.Exception.Message) -ForegroundColor Red; $status=1 } finally { if ($transcribing) { Stop-Transcript | Out-Null } }; exit $status"
if errorlevel 1 goto failed
echo.
echo Elite USB Camera is ready and running in the background.
echo Use Stop-Elite-USB-Camera.cmd to stop it.
timeout /t 3 /nobreak >nul
exit /b 0
:failed
echo.
echo Elite USB Camera could not start.
echo Review the error above and check Windows Security if Windows blocked a file.
echo Setup log: "%ELITE_CAMERA_HOME%\setup.log"
echo.
:done
pause
endlocal
