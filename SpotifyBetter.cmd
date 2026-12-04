@echo off
setlocal EnableExtensions
title Spotify Better - Spicetify Clean Update

set "APP_VERSION=1.2.0"

set "LOCAL_PS=%~dp0SpotUpdate.ps1"
set "APPDATA_PS=%APPDATA%\spicetify\SpotUpdate.ps1"
set "SPICETIFY_DIR=%LOCALAPPDATA%\spicetify"
set "SPICETIFY_BIN=%LOCALAPPDATA%\spicetify\spicetify.exe"
set "SPOTIFY_EXE=%APPDATA%\Spotify\Spotify.exe"
set "LOG_FILE=%APPDATA%\spicetify\spotupdate.log"

set "EXTRA_ARGS="
set "NO_PAUSE=0"
set "COMMAND=update"
set "PS_UPDATER="

:: ---------------------------------------------------------------
:: Argument parsing
:: ---------------------------------------------------------------
:parse_args
if "%~1"=="" goto dispatch
set "ARG=%~1"
shift
if /I "%ARG%"=="--nopause" goto arg_nopause
if /I "%ARG%"=="--sync"    goto arg_sync
if /I "%ARG%"=="--force"   goto arg_force
if /I "%ARG%"=="status"    goto arg_status
if /I "%ARG%"=="check"     goto arg_status
if /I "%ARG%"=="repair"    goto arg_repair
if /I "%ARG%"=="sync"      goto arg_sync
if /I "%ARG%"=="logs"      goto arg_logs
if /I "%ARG%"=="help"      goto arg_help
if /I "%ARG%"=="--help"    goto arg_help
if /I "%ARG%"=="-h"        goto arg_help
if /I "%ARG%"=="/?"        goto arg_help
set "COMMAND=%ARG%"
goto parse_args

:arg_nopause
set "NO_PAUSE=1"
goto parse_args

:arg_sync
set "EXTRA_ARGS=%EXTRA_ARGS% -SyncMarketplace"
goto parse_args

:arg_force
set "EXTRA_ARGS=%EXTRA_ARGS% -Force"
goto parse_args

:arg_status
set "COMMAND=status"
goto parse_args

:arg_repair
set "COMMAND=repair"
goto parse_args

:arg_logs
set "COMMAND=logs"
goto parse_args

:arg_help
set "COMMAND=help"
goto parse_args

:: ---------------------------------------------------------------
:: Dispatch
:: ---------------------------------------------------------------
:dispatch
call :banner
call :find_ps
if not defined PS_UPDATER goto no_ps

if /I "%COMMAND%"=="help"   goto cmd_help
if /I "%COMMAND%"=="status" goto cmd_status
if /I "%COMMAND%"=="repair" goto cmd_repair
if /I "%COMMAND%"=="sync"   goto cmd_sync
if /I "%COMMAND%"=="logs"   goto cmd_logs
if /I "%COMMAND%"=="update" goto cmd_update

echo   [ERROR] Unknown command: %COMMAND%
echo.
goto cmd_help

:: ---------------------------------------------------------------
:: update (default)
:: ---------------------------------------------------------------
:cmd_update
call :ensure_spicetify
if errorlevel 1 goto no_spicetify

echo   [INFO] Checking and repairing Spicetify...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%PS_UPDATER%" -AllowRestart %EXTRA_ARGS%
set "RC=%errorlevel%"
echo.
if "%RC%"=="0" goto launch
if "%RC%"=="2" goto busy

echo   [ERROR] Update failed with exit code %RC%.
echo   [HINT]  Details: "%LOG_FILE%"
goto finish_fail

:launch
if not exist "%SPOTIFY_EXE%" (
    echo   [WARN] Spotify.exe not found at "%SPOTIFY_EXE%".
    goto finish_ok
)
echo   [INFO] Starting Spotify...
start "" "%SPOTIFY_EXE%"
echo.
echo   Done.
goto finish_ok

:busy
echo   [WARN] Spicetify needs repair, but Spotify is currently running.
echo   [HINT] Close Spotify completely (tray icon, then Exit) and run this again.
goto finish_fail

:: ---------------------------------------------------------------
:: status
:: ---------------------------------------------------------------
:cmd_status
powershell -NoProfile -ExecutionPolicy Bypass -File "%PS_UPDATER%" -CheckOnly -Report
if errorlevel 1 goto finish_fail
goto finish_ok

:: ---------------------------------------------------------------
:: repair
:: ---------------------------------------------------------------
:cmd_repair
call :ensure_spicetify
if errorlevel 1 goto no_spicetify

echo   [INFO] Force re-applying Spicetify...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%PS_UPDATER%" -RepairOnly -Force -AllowRestart %EXTRA_ARGS%
set "RC=%errorlevel%"
echo.
if "%RC%"=="0" goto launch

echo   [ERROR] Repair failed with exit code %RC%.
echo   [HINT]  Details: "%LOG_FILE%"
goto finish_fail

:: ---------------------------------------------------------------
:: sync
:: ---------------------------------------------------------------
:cmd_sync
call :ensure_spicetify
if errorlevel 1 goto no_spicetify

echo   [INFO] Refreshing the Marketplace settings backup...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%PS_UPDATER%" -SyncMarketplace -AllowRestart %EXTRA_ARGS%
set "RC=%errorlevel%"
echo.
if "%RC%"=="0" goto launch

echo   [ERROR] Backup refresh failed with exit code %RC%.
echo   [HINT]  Details: "%LOG_FILE%"
goto finish_fail

:: ---------------------------------------------------------------
:: logs
:: ---------------------------------------------------------------
:cmd_logs
if not exist "%LOG_FILE%" (
    echo   [WARN] No log file yet at "%LOG_FILE%".
    goto finish_fail
)
start "" notepad "%LOG_FILE%"
goto finish_ok

:: ---------------------------------------------------------------
:: help
:: ---------------------------------------------------------------
:cmd_help
echo   Usage: SpotifyBetter.cmd [command] [options]
echo.
echo   Commands:
echo     update      Check, update and repair Spicetify (default)
echo     status      Show a health report. Changes nothing.
echo     repair      Force a clean re-apply of the current setup
echo     sync        Refresh the Marketplace settings backup
echo     logs        Open the log file
echo     help        Show this message
echo.
echo   Options:
echo     --sync      Also refresh the Marketplace backup during update
echo     --force     Re-apply even when nothing looks out of date
echo     --nopause   Do not wait for a keypress at the end
echo.
echo   Examples:
echo     SpotifyBetter.cmd
echo     SpotifyBetter.cmd status
echo     SpotifyBetter.cmd repair --force
echo.
goto finish_ok

:: ---------------------------------------------------------------
:: Subroutines
:: ---------------------------------------------------------------
:banner
echo.
echo   ==========================================================
echo     Spotify Better  v%APP_VERSION%
echo     Clean Spicetify update + repair for Windows
echo   ==========================================================
echo.
exit /b 0

:find_ps
if exist "%LOCAL_PS%" (
    set "PS_UPDATER=%LOCAL_PS%"
    exit /b 0
)
if exist "%APPDATA_PS%" (
    set "PS_UPDATER=%APPDATA_PS%"
    exit /b 0
)
exit /b 0

:ensure_spicetify
where spicetify >nul 2>&1
if not errorlevel 1 exit /b 0

if exist "%SPICETIFY_BIN%" (
    set "PATH=%SPICETIFY_DIR%;%PATH%"
    exit /b 0
)

set "SPICETIFY_INSTALL_ERROR=INSTALL"
echo   [INFO] Spicetify CLI not found. Installing from the official source...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12; if ([Security.Principal.WindowsIdentity]::GetCurrent().IsSystem) { exit 2 }; $dest=Join-Path $env:LOCALAPPDATA 'spicetify'; if (-not (Test-Path $dest)) { New-Item -ItemType Directory -Path $dest -Force | Out-Null }; $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } elseif ($env:PROCESSOR_ARCHITECTURE -eq 'AMD64' -or [Environment]::Is64BitOperatingSystem) { 'x64' } else { 'x32' }; $rel = Invoke-RestMethod -UseBasicParsing -Uri 'https://api.github.com/repos/spicetify/cli/releases/latest' -Headers @{'User-Agent'='SpotifyBetter/1.0'} -TimeoutSec 20; $ver = ($rel.tag_name -replace '^v','').Trim(); if (-not $ver) { throw 'Could not resolve Spicetify release version.' }; $zipUrl = \"https://github.com/spicetify/cli/releases/download/v$ver/spicetify-$ver-windows-$arch.zip\"; $zip = Join-Path $env:TEMP ('spicetify_' + [guid]::NewGuid().ToString('N') + '.zip'); try { Write-Host \"  [INFO] Downloading Spicetify v$ver ($arch)...\"; Invoke-WebRequest -UseBasicParsing -Uri $zipUrl -OutFile $zip -TimeoutSec 60; Expand-Archive -Path $zip -DestinationPath $dest -Force; $userPath=[Environment]::GetEnvironmentVariable('PATH','User'); if ($userPath -notlike \"*$dest*\") { $newPath = if ([string]::IsNullOrWhiteSpace($userPath)) { $dest } else { $userPath.TrimEnd(';') + ';' + $dest }; [Environment]::SetEnvironmentVariable('PATH', $newPath, 'User') } } finally { Remove-Item -Path $zip -Force -ErrorAction SilentlyContinue }"
if errorlevel 2 (
    set "SPICETIFY_INSTALL_ERROR=SYSTEM"
    exit /b 1
)
if exist "%SPICETIFY_BIN%" (
    set "PATH=%SPICETIFY_DIR%;%PATH%"
    exit /b 0
)
exit /b 1

:: ---------------------------------------------------------------
:: Failure paths
:: ---------------------------------------------------------------
:no_ps
echo   [ERROR] SpotUpdate.ps1 was not found.
echo   [HINT]  Keep SpotifyBetter.cmd and SpotUpdate.ps1 in the same folder,
echo           or reinstall Spicetify so that %%APPDATA%%\spicetify\SpotUpdate.ps1 exists.
goto finish_fail

:no_spicetify
if /I "%SPICETIFY_INSTALL_ERROR%"=="SYSTEM" goto no_spicetify_system
echo   [ERROR] Spicetify CLI is unavailable and could not be installed.
echo   [HINT]  Check your internet connection and PowerShell policy, then run this tool again.
goto finish_fail

:no_spicetify_system
echo   [ERROR] Spicetify cannot be installed from the NT AUTHORITY\SYSTEM account.
echo   [HINT]  Run SpotifyBetter.cmd from your signed-in Windows user account.
goto finish_fail

:: ---------------------------------------------------------------
:: Exit
:: ---------------------------------------------------------------
:finish_ok
set "FINAL_RC=0"
goto finish

:finish_fail
set "FINAL_RC=1"
goto finish

:finish
if "%NO_PAUSE%"=="0" pause
endlocal & exit /b %FINAL_RC%
