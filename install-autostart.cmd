@echo off
setlocal EnableExtensions
title Spotify Better - autostart

set "VBS=%~dp0SpotLauncher.vbs"

if /I "%~1"=="remove" goto remove
if /I "%~1"=="uninstall" goto remove

if not exist "%VBS%" (
    echo   [ERROR] SpotLauncher.vbs was not found next to this script.
    echo   [HINT]  Keep both files in the same folder.
    echo.
    pause
    exit /b 1
)

echo.
echo   ==========================================================
echo     Spotify Better - start at login
echo   ==========================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command "$q=[string][char]34; $vbs='%VBS%'; $lnk=Join-Path ([Environment]::GetFolderPath('Startup')) 'Spotify Better.lnk'; $s=(New-Object -ComObject WScript.Shell).CreateShortcut($lnk); $s.TargetPath='wscript.exe'; $s.Arguments=$q + $vbs + $q; $s.WorkingDirectory='%~dp0'; $s.Description='Spotify Better - keeps Spicetify patched after Spotify updates'; $s.Save(); Write-Host ('  [OK] Created: ' + $lnk)"

if errorlevel 1 (
    echo.
    echo   [ERROR] Could not create the startup shortcut.
    echo.
    pause
    exit /b 1
)

echo.
echo   Spotify Better will now check and repair Spicetify every time you log in
echo   and launch Spotify - with no window and no prompts.
echo.
echo   To use it as your main Spotify icon, point your shortcut at:
echo     wscript.exe "%VBS%"
echo.
pause
exit /b 0

:remove
echo.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$lnk=Join-Path ([Environment]::GetFolderPath('Startup')) 'Spotify Better.lnk'; if (Test-Path $lnk) { Remove-Item $lnk -Force; Write-Host '  [OK] Autostart shortcut removed.' } else { Write-Host '  [INFO] No autostart shortcut was installed.' }"
echo.
pause
exit /b 0
