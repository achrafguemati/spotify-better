# One-line installer for Spotify Better.
# Usage:
#   irm https://raw.githubusercontent.com/achrafguemati/spotify-better/main/bootstrap.ps1 | iex

$ErrorActionPreference = 'Stop'

$repo   = 'achrafguemati/spotify-better'
$branch = 'main'
$files  = @('SpotifyBetter.cmd', 'SpotUpdate.ps1')

$target = Join-Path $env:TEMP 'SpotifyBetter'

Write-Host ''
Write-Host '  Spotify Better - bootstrap' -ForegroundColor Cyan
Write-Host '  --------------------------' -ForegroundColor DarkGray
Write-Host ''

try {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [Security.Principal.WindowsPrincipal]::new($identity)
    $isElevated = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
} catch {
    Write-Host '  [ERROR] Spotify Better could not check whether this PowerShell window is elevated.' -ForegroundColor Red
    Write-Host '  [HINT]  Open a normal Windows PowerShell window and run the command again.' -ForegroundColor Yellow
    return
}

if ($isElevated) {
    Write-Host '  [INFO] Administrator session detected. Starting the installer as the signed-in Windows user.' -ForegroundColor Yellow

    $shellLauncherSource = @'
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class SpotifyBetterShellLauncher
{
    private const UInt32 TokenQuery = 0x0008;
    private const UInt32 TokenDuplicate = 0x0002;
    private const UInt32 TokenAssignPrimary = 0x0001;
    private const Int32 TokenElevation = 20;
    private const UInt32 CreateNewConsole = 0x00000010;
    private const UInt32 CreateNoWindow = 0x08000000;
    private const UInt32 CreateUnicodeEnvironment = 0x00000400;
    private const UInt32 StartfUseShowWindow = 0x00000001;
    private const UInt16 SwShowNormal = 1;
    private const UInt32 WaitObject0 = 0;
    private const UInt32 Infinite = 0xFFFFFFFF;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct StartupInfo
    {
        public Int32 cb;
        public String lpReserved, lpDesktop, lpTitle;
        public UInt32 dwX, dwY, dwXSize, dwYSize;
        public UInt32 dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public UInt16 wShowWindow, cbReserved2;
        public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInfo
    {
        public IntPtr hProcess, hThread;
        public UInt32 dwProcessId, dwThreadId;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern Boolean CloseHandle(IntPtr handle);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern UInt32 WaitForSingleObject(IntPtr handle, UInt32 milliseconds);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern Boolean GetExitCodeProcess(IntPtr process, out UInt32 exitCode);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern Boolean OpenProcessToken(IntPtr process, UInt32 access, out IntPtr token);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern Boolean GetTokenInformation(IntPtr token, Int32 infoClass, out UInt32 info, UInt32 infoLength, out UInt32 returnLength);

    [DllImport("userenv.dll", SetLastError = true)]
    private static extern Boolean CreateEnvironmentBlock(out IntPtr environment, IntPtr token, Boolean inherit);

    [DllImport("userenv.dll", SetLastError = true)]
    private static extern Boolean DestroyEnvironmentBlock(IntPtr environment);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern Boolean CreateProcessAsUserW(IntPtr token, String applicationName, StringBuilder commandLine, IntPtr processAttributes, IntPtr threadAttributes, Boolean inheritHandles, UInt32 creationFlags, IntPtr environment, String currentDirectory, ref StartupInfo startupInfo, out ProcessInfo processInfo);

    private static Boolean IsElevated(IntPtr token)
    {
        UInt32 elevation, returned;
        if (!GetTokenInformation(token, TokenElevation, out elevation, sizeof(UInt32), out returned))
            throw new Win32Exception(Marshal.GetLastWin32Error());
        return elevation != 0;
    }

    public static Int32 RunAsShellUser(String applicationName, String arguments, String currentDirectory, Boolean showWindow)
    {
        Int32 sessionId = Process.GetCurrentProcess().SessionId;
        String lastError = "No Explorer process was found in the current logon session.";
        foreach (Process explorer in Process.GetProcessesByName("explorer"))
        {
            IntPtr token = IntPtr.Zero, environment = IntPtr.Zero;
            ProcessInfo process = new ProcessInfo();
            try
            {
                if (explorer.SessionId != sessionId) continue;
                if (!OpenProcessToken(explorer.Handle, TokenQuery | TokenDuplicate | TokenAssignPrimary, out token))
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                if (IsElevated(token))
                {
                    lastError = "The signed-in Windows Explorer session is also elevated.";
                    continue;
                }
                if (!CreateEnvironmentBlock(out environment, token, false))
                    throw new Win32Exception(Marshal.GetLastWin32Error());

                StartupInfo startup = new StartupInfo();
                startup.cb = Marshal.SizeOf(typeof(StartupInfo));
                startup.dwFlags = StartfUseShowWindow;
                startup.wShowWindow = showWindow ? SwShowNormal : (UInt16)0;
                StringBuilder commandLine = new StringBuilder("\"" + applicationName + "\" " + arguments);
                UInt32 flags = CreateUnicodeEnvironment | (showWindow ? CreateNewConsole : CreateNoWindow);

                if (!CreateProcessAsUserW(token, applicationName, commandLine, IntPtr.Zero, IntPtr.Zero, false, flags, environment, currentDirectory, ref startup, out process))
                    throw new Win32Exception(Marshal.GetLastWin32Error());

                UInt32 waitResult = WaitForSingleObject(process.hProcess, Infinite);
                if (waitResult != WaitObject0)
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "Waiting for the standard-user installer failed.");
                UInt32 exitCode;
                if (!GetExitCodeProcess(process.hProcess, out exitCode))
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                return (Int32)exitCode;
            }
            catch (Exception ex) { lastError = ex.Message; }
            finally
            {
                if (process.hThread != IntPtr.Zero) CloseHandle(process.hThread);
                if (process.hProcess != IntPtr.Zero) CloseHandle(process.hProcess);
                if (environment != IntPtr.Zero) DestroyEnvironmentBlock(environment);
                if (token != IntPtr.Zero) CloseHandle(token);
                explorer.Dispose();
            }
        }
        throw new InvalidOperationException(lastError);
    }
}
'@

    try {
        if (-not ('SpotifyBetterShellLauncher' -as [type])) {
            Add-Type -TypeDefinition $shellLauncherSource -ErrorAction Stop
        }
        $powershellExe = Join-Path $PSHOME 'powershell.exe'
        $bootstrapUrl = "https://raw.githubusercontent.com/$repo/$branch/bootstrap.ps1"
        $command = "irm '$bootstrapUrl' | iex"
        $arguments = "-NoProfile -ExecutionPolicy Bypass -Command `"$command`""
        $processExitCode = [SpotifyBetterShellLauncher]::RunAsShellUser($powershellExe, $arguments, (Join-Path $env:SystemRoot 'System32'), $true)
        Write-Host "  Finished with exit code $processExitCode." -ForegroundColor $(if ($processExitCode -eq 0) { 'Green' } else { 'Red' })
    } catch {
        Write-Host "  [ERROR] Could not start the installer in the signed-in Windows user session: $($_.Exception.Message)" -ForegroundColor Red
        Write-Host '  [HINT]  Close this administrator window and run the same command from your normal Windows account.' -ForegroundColor Yellow
    }
    return
}

if (-not (Test-Path $target)) {
    New-Item -ItemType Directory -Path $target -Force | Out-Null
}

$base = "https://raw.githubusercontent.com/$repo/$branch"

foreach ($name in $files) {
    $url = "$base/$name"
    $out = Join-Path $target $name

    Write-Host "  Downloading $name ..." -ForegroundColor Gray
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $out -TimeoutSec 30

    # Batch files must keep CRLF line endings. Normalise defensively in case
    # the raw download was served with LF (as GitHub does for normalised blobs).
    if ($name -match '\.(cmd|bat|vbs|ps1)$') {
        $text = [System.IO.File]::ReadAllText($out)
        $fixed = $text -replace "`r`n", "`n" -replace "`n", "`r`n"
        [System.IO.File]::WriteAllText($out, $fixed, (New-Object System.Text.UTF8Encoding($false)))
    }

    $hash = (Get-FileHash -Path $out -Algorithm SHA256).Hash
    Write-Host "  SHA-256  $hash" -ForegroundColor DarkGray
}

$launcher = Join-Path $target 'SpotifyBetter.cmd'
if (-not (Test-Path $launcher)) {
    throw "Download failed: $launcher is missing."
}

Write-Host ''
Write-Host "  Files are in: $target" -ForegroundColor Gray
Write-Host '  Starting...' -ForegroundColor Gray
Write-Host ''

$previousLocation = Get-Location
try {
    Set-Location -LiteralPath $target
    & $env:ComSpec /d /c "`"$launcher`""
    $processExitCode = $LASTEXITCODE
} finally {
    Set-Location -LiteralPath $previousLocation
}

Write-Host ''
Write-Host "  Finished with exit code $processExitCode." -ForegroundColor $(if ($processExitCode -eq 0) { 'Green' } else { 'Red' })
Write-Host ''

