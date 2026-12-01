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

if (-not (Test-Path $target)) {
    New-Item -ItemType Directory -Path $target -Force | Out-Null
}

$base = "https://raw.githubusercontent.com/$repo/$branch"

foreach ($name in $files) {
    $url = "$base/$name"
    $out = Join-Path $target $name

    Write-Host "  Downloading $name ..." -ForegroundColor Gray
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $out -TimeoutSec 30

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

$proc = Start-Process -FilePath 'cmd.exe' `
    -ArgumentList '/c', "`"$launcher`"" `
    -WorkingDirectory $target `
    -PassThru -Wait

Write-Host ''
Write-Host "  Finished with exit code $($proc.ExitCode)." -ForegroundColor $(if ($proc.ExitCode -eq 0) { 'Green' } else { 'Red' })
Write-Host ''
