@echo off
setlocal EnableExtensions
title Spicetify - Quick Install / Update

set "APP_VERSION=1.0.0"
set "SPICETIFY_DIR=%LOCALAPPDATA%\spicetify"
set "SPICETIFY_EXE=%SPICETIFY_DIR%\spicetify.exe"
set "SPOTIFY_EXE=%APPDATA%\Spotify\Spotify.exe"
set "SPICETIFY="
set "NOPAUSE=0"

if /I "%~1"=="--nopause" set "NOPAUSE=1"

echo.
echo   ==========================================================
echo     Spicetify - Quick Install / Update  v%APP_VERSION%
echo   ==========================================================
echo.

call :find_spicetify
if defined SPICETIFY goto update

echo   [INFO] Spicetify CLI was not found.
echo   [INFO] Installing the latest official release...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12; if ([Security.Principal.WindowsIdentity]::GetCurrent().IsSystem) { exit 2 }; $dest=Join-Path $env:LOCALAPPDATA 'spicetify'; if (-not (Test-Path $dest)) { New-Item -ItemType Directory -Path $dest -Force | Out-Null }; $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } elseif ($env:PROCESSOR_ARCHITECTURE -eq 'AMD64' -or [Environment]::Is64BitOperatingSystem) { 'x64' } else { 'x32' }; $rel = Invoke-RestMethod -UseBasicParsing -Uri 'https://api.github.com/repos/spicetify/cli/releases/latest' -Headers @{'User-Agent'='SpicetifyQuickInstall'} -TimeoutSec 30; $ver = ($rel.tag_name -replace '^v','').Trim(); if (-not $ver) { throw 'Could not resolve the latest Spicetify version.' }; $zipUrl = 'https://github.com/spicetify/cli/releases/download/v' + $ver + '/spicetify-' + $ver + '-windows-' + $arch + '.zip'; $zip = Join-Path $env:TEMP ('spicetify_' + [guid]::NewGuid().ToString('N') + '.zip'); try { Write-Host ('  [INFO] Downloading v' + $ver + ' (' + $arch + ')...'); Invoke-WebRequest -UseBasicParsing -Uri $zipUrl -OutFile $zip -TimeoutSec 120; Expand-Archive -Path $zip -DestinationPath $dest -Force; $userPath=[Environment]::GetEnvironmentVariable('PATH','User'); if ($userPath -notlike ('*' + $dest + '*')) { $newPath = if ([string]::IsNullOrWhiteSpace($userPath)) { $dest } else { $userPath.TrimEnd(';') + ';' + $dest }; [Environment]::SetEnvironmentVariable('PATH', $newPath, 'User') } } finally { Remove-Item -Path $zip -Force -ErrorAction SilentlyContinue }"
if errorlevel 2 goto system_account
if errorlevel 1 goto install_failed

call :find_spicetify
if not defined SPICETIFY goto install_failed

:update
echo   [INFO] Spicetify: %SPICETIFY%
echo.
echo   [1/2] Updating Spicetify CLI...
"%SPICETIFY%" upgrade
if errorlevel 1 echo   [WARN] Could not update the CLI. Continuing with the installed version.

echo.
echo   [2/2] Re-applying Spicetify to Spotify...
echo   [INFO] Spotify will restart if it is open.
"%SPICETIFY%" backup apply
if errorlevel 1 goto apply_failed

echo.
echo   [OK] Spicetify is installed and Spotify is patched.
if exist "%SPOTIFY_EXE%" (
    echo   [INFO] Starting Spotify...
    start "" "%SPOTIFY_EXE%"
) else (
    echo   [WARN] Spotify was not found at "%SPOTIFY_EXE%".
)
goto finish_ok

:find_spicetify
if exist "%SPICETIFY_EXE%" (
    set "SPICETIFY=%SPICETIFY_EXE%"
    set "PATH=%SPICETIFY_DIR%;%PATH%"
    exit /b 0
)
for /f "delims=" %%S in ('where spicetify 2^>nul') do (
    set "SPICETIFY=%%S"
    exit /b 0
)
exit /b 0

:install_failed
echo.
echo   [ERROR] Spicetify could not be installed.
echo   [HINT]  Check your internet connection and try again.
goto finish_fail

:system_account
echo.
echo   [ERROR] Run this from your signed-in Windows account, not as SYSTEM.
goto finish_fail

:apply_failed
echo.
echo   [ERROR] Spicetify could not patch Spotify.
echo   [HINT]  Close Spotify completely, then run this file again.
goto finish_fail

:finish_ok
if "%NOPAUSE%"=="0" pause
endlocal
exit /b 0

:finish_fail
if "%NOPAUSE%"=="0" pause
endlocal
exit /b 1
