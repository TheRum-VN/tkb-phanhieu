@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" -Dev %*
set "tkb_exit_code=%errorlevel%"
if not "%tkb_exit_code%"=="0" (
    echo.
    echo TKB dev failed to start. See the error above.
    pause
)
exit /b %tkb_exit_code%
