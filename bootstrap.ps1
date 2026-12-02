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
    Write-Host '  [ERROR] Spotify Better must not be installed from an administrator PowerShell window.' -ForegroundColor Red
    Write-Host '  [HINT]  Close this window, open PowerShell normally, and run the irm command again.' -ForegroundColor Yellow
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

