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

if ($isElevated) {
    Write-Host '  [INFO] Administrator session detected. Re-launching with the linked standard-user token.' -ForegroundColor Yellow

    $tokenLauncherSource = @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class SpotifyBetterTokenLauncher
{
    private const UInt32 TokenQuery = 0x0008;
    private const Int32 TokenLinkedToken = 19;
    private const UInt32 WaitObject0 = 0x00000000;
    private const UInt32 Infinite = 0xFFFFFFFF;
    private const Int32 ErrorNoSuchLogonSession = 1312;
    private const Int32 ErrorPrivilegeNotHeld = 1314;

    [StructLayout(LayoutKind.Sequential)]
    private struct LinkedTokenInfo { public IntPtr LinkedToken; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct StartupInfo
    {
        public Int32 cb;
        public String lpReserved;
        public String lpDesktop;
        public String lpTitle;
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

    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern Boolean CloseHandle(IntPtr handle);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern UInt32 WaitForSingleObject(IntPtr handle, UInt32 milliseconds);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern Boolean GetExitCodeProcess(IntPtr process, out UInt32 exitCode);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern Boolean OpenProcessToken(IntPtr process, UInt32 access, out IntPtr token);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern Boolean GetTokenInformation(IntPtr token, Int32 infoClass, IntPtr info, UInt32 infoLength, out UInt32 returnLength);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern Boolean CreateProcessWithTokenW(IntPtr token, UInt32 logonFlags, String applicationName, StringBuilder commandLine, UInt32 creationFlags, IntPtr environment, String currentDirectory, ref StartupInfo startupInfo, out ProcessInfo processInfo);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern Boolean CreateProcessAsUserW(IntPtr token, String applicationName, StringBuilder commandLine, IntPtr processAttributes, IntPtr threadAttributes, Boolean inheritHandles, UInt32 creationFlags, IntPtr environment, String currentDirectory, ref StartupInfo startupInfo, out ProcessInfo processInfo);

    public static Int32 Run(String applicationName, String arguments, String currentDirectory)
    {
        IntPtr currentToken = IntPtr.Zero;
        IntPtr infoBuffer = IntPtr.Zero;
        IntPtr linkedToken = IntPtr.Zero;
        ProcessInfo process = new ProcessInfo();
        try
        {
            if (!OpenProcessToken(GetCurrentProcess(), TokenQuery, out currentToken))
                throw new Win32Exception(Marshal.GetLastWin32Error());

            UInt32 required = 0;
            GetTokenInformation(currentToken, TokenLinkedToken, IntPtr.Zero, 0, out required);
            if (required < (UInt32)Marshal.SizeOf(typeof(LinkedTokenInfo)))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Windows did not provide a linked standard-user token.");

            infoBuffer = Marshal.AllocHGlobal((Int32)required);
            if (!GetTokenInformation(currentToken, TokenLinkedToken, infoBuffer, required, out required))
                throw new Win32Exception(Marshal.GetLastWin32Error());

            LinkedTokenInfo info = (LinkedTokenInfo)Marshal.PtrToStructure(infoBuffer, typeof(LinkedTokenInfo));
            linkedToken = info.LinkedToken;
            StartupInfo startup = new StartupInfo();
            startup.cb = Marshal.SizeOf(typeof(StartupInfo));
            StringBuilder commandLine = new StringBuilder("\"" + applicationName + "\" " + arguments);

            if (!CreateProcessWithTokenW(linkedToken, 0, applicationName, commandLine, 0, IntPtr.Zero, currentDirectory, ref startup, out process))
            {
                Int32 firstError = Marshal.GetLastWin32Error();
                commandLine = new StringBuilder("\"" + applicationName + "\" " + arguments);
                if ((firstError != ErrorNoSuchLogonSession && firstError != ErrorPrivilegeNotHeld) || !CreateProcessAsUserW(linkedToken, applicationName, commandLine, IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, currentDirectory, ref startup, out process))
                    throw new Win32Exception(Marshal.GetLastWin32Error());
            }

            UInt32 waitResult = WaitForSingleObject(process.hProcess, Infinite);
            if (waitResult != WaitObject0)
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Waiting for the standard-user installer failed.");

            UInt32 exitCode;
            if (!GetExitCodeProcess(process.hProcess, out exitCode))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            return (Int32)exitCode;
        }
        finally
        {
            if (process.hThread != IntPtr.Zero) CloseHandle(process.hThread);
            if (process.hProcess != IntPtr.Zero) CloseHandle(process.hProcess);
            if (linkedToken != IntPtr.Zero) CloseHandle(linkedToken);
            if (infoBuffer != IntPtr.Zero) Marshal.FreeHGlobal(infoBuffer);
            if (currentToken != IntPtr.Zero) CloseHandle(currentToken);
        }
    }
}
'@

    try {
        if (-not ('SpotifyBetterTokenLauncher' -as [type])) {
            Add-Type -TypeDefinition $tokenLauncherSource -ErrorAction Stop
        }
        $commandProcessor = if ($env:ComSpec) { $env:ComSpec } else { Join-Path $env:WINDIR 'System32\cmd.exe' }
        $arguments = "/d /c `"$launcher`""
        $processExitCode = [SpotifyBetterTokenLauncher]::Run($commandProcessor, $arguments, $target)
    } catch {
        Write-Host "  [ERROR] Automatic standard-user relaunch failed: $($_.Exception.Message)" -ForegroundColor Red
        Write-Host '  [HINT]  Close this window and run the same command from a normal PowerShell window.' -ForegroundColor Yellow
        return
    }
} else {
    $previousLocation = Get-Location
    try {
        Set-Location -LiteralPath $target
        & $env:ComSpec /d /c "`"$launcher`""
        $processExitCode = $LASTEXITCODE
    } finally {
        Set-Location -LiteralPath $previousLocation
    }
}

Write-Host ''
Write-Host "  Finished with exit code $processExitCode." -ForegroundColor $(if ($processExitCode -eq 0) { 'Green' } else { 'Red' })
Write-Host ''

