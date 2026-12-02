# One-line installer for Spotify Better.
# Usage:
#   irm https://raw.githubusercontent.com/achrafguemati/spotify-better/main/bootstrap.ps1 | iex

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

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
    if ($identity.IsSystem) {
        Write-Host '  [ERROR] Spotify Better cannot run as NT AUTHORITY\SYSTEM.' -ForegroundColor Red
        Write-Host '  [HINT]  Run this command from your signed-in Windows user account.' -ForegroundColor Yellow
        return
    }
} catch {}

if (-not (Test-Path $target)) {
    New-Item -ItemType Directory -Path $target -Force | Out-Null
}

$base = "https://raw.githubusercontent.com/$repo/$branch"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

foreach ($name in $files) {
    $url = "$base/$name"
    $out = Join-Path $target $name

    Write-Host "  Downloading $name ..." -ForegroundColor Gray
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $out -TimeoutSec 30

    # Batch and PowerShell scripts work cleanly across encodings when normalized to CRLF.
    if ($name -match '\.(cmd|bat|vbs|ps1)$') {
        $text = [System.IO.File]::ReadAllText($out)
        $fixed = $text -replace "`r`n", "`n" -replace "`n", "`r`n"
        [System.IO.File]::WriteAllText($out, $fixed, $utf8NoBom)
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
    & $env:ComSpec /d /c "`"$launcher`" --nopause"
    $processExitCode = $LASTEXITCODE
} finally {
    Set-Location -LiteralPath $previousLocation
}

Write-Host ''
Write-Host "  Finished with exit code $processExitCode." -ForegroundColor $(if ($processExitCode -eq 0) { 'Green' } else { 'Red' })
Write-Host ''
