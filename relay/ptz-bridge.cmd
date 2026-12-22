@echo off
title ROMNIFLUX PTZ bridge
cd /d "%~dp0"
where python >nul 2>nul
if %errorlevel%==0 (
  python ptz-bridge.py
  goto done
)
where py >nul 2>nul
if %errorlevel%==0 (
  py ptz-bridge.py
  goto done
)
echo Python is not installed yet. Get it free at https://www.python.org/downloads/
echo and tick "Add python.exe to PATH" during the install, then run this again.
:done
pause
