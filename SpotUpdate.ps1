<#
.SYNOPSIS
    Idempotent Spicetify & Marketplace updater and recovery script for Windows.
#>
[CmdletBinding()]
param(
    [switch]$RepairOnly,
    [switch]$SyncMarketplace,
    [switch]$InstallExtensions,
    [switch]$AllowRestart,
    [switch]$CheckOnly,
    [switch]$Report,
    [switch]$Force
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$script:Utf8NoBom = [System.Text.UTF8Encoding]::new($false)
$script:SpicetifyDataDir = Join-Path $env:APPDATA 'spicetify'
$script:SpotifyDir = Join-Path $env:APPDATA 'Spotify'
$script:SpotifyExe = Join-Path $script:SpotifyDir 'Spotify.exe'
$script:ConfigFile = Join-Path $script:SpicetifyDataDir 'config-xpui.ini'
$script:ExtensionsDir = Join-Path $script:SpicetifyDataDir 'Extensions'
$script:CustomAppsDir = Join-Path $script:SpicetifyDataDir 'CustomApps'
$script:ThemesDir = Join-Path $script:SpicetifyDataDir 'Themes'
$script:BackupDir = Join-Path $script:SpicetifyDataDir 'Backup'
$script:MarketplaceDir = Join-Path $script:CustomAppsDir 'marketplace'
$script:MarketplaceBackup = Join-Path $script:SpicetifyDataDir 'marketplace-backup.json'
$script:RestoreExtension = Join-Path $script:ExtensionsDir 'marketplace-restore.js'
$script:LogFile = Join-Path $script:SpicetifyDataDir 'spotupdate.log'

function Write-Log {
    param(
        [string]$Message,
        [ValidateSet('INFO', 'WARN', 'ERROR', 'SUCCESS')]
        [string]$Level = 'INFO'
    )
    $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    $line = "[$ts] [$Level] $Message"
    try {
        if (-not (Test-Path $script:SpicetifyDataDir)) {
            New-Item -ItemType Directory -Path $script:SpicetifyDataDir -Force | Out-Null
        }
        if ((Test-Path $script:LogFile) -and ((Get-Item $script:LogFile).Length -gt 524288)) {
            Move-Item -Path $script:LogFile -Destination "$($script:LogFile).old" -Force
        }
        [System.IO.File]::AppendAllText($script:LogFile, $line + [Environment]::NewLine, $script:Utf8NoBom)
    } catch {
        # Keep console output working even if log file is locked
    }

    if (-not $CheckOnly) {
        $color = switch ($Level) {
            'ERROR'   { 'Red' }
            'WARN'    { 'Yellow' }
            'SUCCESS' { 'Green' }
            default   { 'Gray' }
        }
        Write-Host "[$Level] $Message" -ForegroundColor $color
    }
}

function Read-Utf8Text {
    param([Parameter(Mandatory)][string]$Path)
    return [System.IO.File]::ReadAllText($Path, $script:Utf8NoBom)
}

function Write-Utf8Text {
    param(
        [Parameter(Mandatory)][string]$Path,
        [Parameter(Mandatory)][string]$Content
    )
    $parent = Split-Path -Parent $Path
    if ($parent -and -not (Test-Path $parent)) {
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }
    [System.IO.File]::WriteAllText($Path, $Content, $script:Utf8NoBom)
}

function Resolve-SpicetifyExe {
    $cmd = Get-Command spicetify -ErrorAction SilentlyContinue
    if ($cmd -and (Test-Path $cmd.Source)) {
        return $cmd.Source
    }
    $fallback = Join-Path $env:LOCALAPPDATA 'spicetify\spicetify.exe'
    if (Test-Path $fallback) {
        $dir = Split-Path -Parent $fallback
        if ($env:PATH -notlike "*$dir*") {
            $env:PATH = "$dir;$env:PATH"
        }
        return $fallback
    }
    throw "spicetify.exe was not found in PATH or '$fallback'."
}

function Invoke-Spicetify {
    param(
        [Parameter(Mandatory)]
        [string[]]$Arguments
    )
    Write-Log ("Running: spicetify " + ($Arguments -join ' '))
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $output = & $script:SpicetifyExe @Arguments 2>&1
        $exitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevEap
    }
    if ($output) {
        $lines = ($output | ForEach-Object { $_.ToString() }) -join "`n"
        $cleanLines = ($lines -split "`r?`n" | ForEach-Object { ($_ -split "`r")[-1].Trim() } | Where-Object { $_ -and $_ -notmatch '^[/\\|\-]\s+' })
        if ($cleanLines) {
            Write-Log ("spicetify output: " + ($cleanLines -join ' | '))
        }
    }
    if ($exitCode -ne 0) {
        throw "spicetify $($Arguments -join ' ') failed with exit code $exitCode."
    }
}

function ConvertTo-ParsedVersion {
    param([string]$VersionText)
    if ([string]::IsNullOrWhiteSpace($VersionText)) { return $null }
    $clean = $VersionText.Trim().TrimStart('v', 'V')
    if ($clean -match '^(\d+\.\d+\.\d+(?:\.\d+)?)') {
        try {
            return [version]$Matches[1]
        } catch {
            return $null
        }
    }
    return $null
}

function Get-IniValue {
    param(
        [string]$IniContent,
        [string]$Section,
        [string]$Key
    )
    if ([string]::IsNullOrWhiteSpace($IniContent)) { return $null }
    $inSection = $false
    foreach ($rawLine in ($IniContent -split "`r?`n")) {
        $line = $rawLine.Trim()
        if ($line -match '^\[([^\]]+)\]$') {
            $inSection = ($Matches[1].Trim() -eq $Section)
            continue
        }
        if ($inSection -and $line -match "^$([regex]::Escape($Key))\s*=\s*(.*)$") {
            return $Matches[1].Trim()
        }
    }
    return $null
}

function Get-InstalledMarketplaceVersion {
    $verFile = Join-Path $script:MarketplaceDir '.version'
    if (Test-Path $verFile) {
        $v = ConvertTo-ParsedVersion (Read-Utf8Text -Path $verFile)
        if ($v) { return $v }
    }
    $extJsPath = Join-Path $script:MarketplaceDir 'extension.js'
    if (Test-Path $extJsPath) {
        $js = Read-Utf8Text -Path $extJsPath
        if ($js -match 'Initializing Spicetify Marketplace v([0-9]+(?:\.[0-9]+)+)') {
            return (ConvertTo-ParsedVersion $Matches[1])
        }
        if ($js -match 'Marketplace=\{[^}]*version:"([0-9]+(?:\.[0-9]+)+)"') {
            return (ConvertTo-ParsedVersion $Matches[1])
        }
    }
    return $null
}

function Get-LatestGitHubRelease {
    param([Parameter(Mandatory)][string]$Repo)
    $uri = "https://api.github.com/repos/$Repo/releases/latest"
    $headers = @{ 'User-Agent' = 'SpotUpdate-PowerShell/2.0' }
    return Invoke-RestMethod -UseBasicParsing -Uri $uri -Headers $headers -TimeoutSec 8
}

function Update-MarketplaceApp {
    param(
        [Parameter(Mandatory)]$Release,
        [Parameter(Mandatory)][string]$TargetVersion
    )
    $asset = $Release.assets | Where-Object { $_.name -eq 'marketplace.zip' } | Select-Object -First 1
    if (-not $asset -or -not $asset.browser_download_url) {
        throw "Official marketplace.zip asset not found in release $($Release.tag_name)."
    }

    $stageDir = Join-Path $env:TEMP ("spotupdate_mkt_" + [guid]::NewGuid().ToString('N'))
    $rollbackDir = Join-Path $script:CustomAppsDir ("marketplace.rollback_" + [guid]::NewGuid().ToString('N'))
    $zipPath = Join-Path $stageDir 'marketplace.zip'
    $distDir = Join-Path $stageDir 'marketplace-dist'
    $movedExisting = $false

    try {
        New-Item -ItemType Directory -Path $stageDir -Force | Out-Null
        Write-Log "Downloading Marketplace $TargetVersion from $($asset.browser_download_url)..."
        Invoke-WebRequest -UseBasicParsing -Uri $asset.browser_download_url -OutFile $zipPath -TimeoutSec 30

        Expand-Archive -Path $zipPath -DestinationPath $stageDir -Force
        foreach ($required in @('extension.js', 'index.js', 'manifest.json')) {
            if (-not (Test-Path (Join-Path $distDir $required))) {
                throw "Staged Marketplace archive missing required file: $required"
            }
        }

        if (-not (Test-Path $script:CustomAppsDir)) {
            New-Item -ItemType Directory -Path $script:CustomAppsDir -Force | Out-Null
        }
        if (Test-Path $script:MarketplaceDir) {
            Move-Item -Path $script:MarketplaceDir -Destination $rollbackDir -Force
            $movedExisting = $true
        }

        New-Item -ItemType Directory -Path $script:MarketplaceDir -Force | Out-Null
        Copy-Item -Path (Join-Path $distDir '*') -Destination $script:MarketplaceDir -Recurse -Force
        Write-Utf8Text -Path (Join-Path $script:MarketplaceDir '.version') -Content $TargetVersion

        $themeColorIni = Join-Path $script:ThemesDir 'marketplace\color.ini'
        if (-not (Test-Path $themeColorIni)) {
            Write-Log "Ensuring Marketplace placeholder theme color.ini..."
            $colorUrl = 'https://raw.githubusercontent.com/spicetify/marketplace/main/resources/color.ini'
            $colorText = (Invoke-WebRequest -UseBasicParsing -Uri $colorUrl -TimeoutSec 10).Content
            Write-Utf8Text -Path $themeColorIni -Content $colorText
        }

        if ($movedExisting -and (Test-Path $rollbackDir)) {
            Remove-Item -Path $rollbackDir -Recurse -Force -ErrorAction SilentlyContinue
        }
        Write-Log "Marketplace updated cleanly to v$TargetVersion." 'SUCCESS'
    } catch {
        Write-Log "Marketplace update failed: $($_.Exception.Message)" 'ERROR'
        if ($movedExisting -and (Test-Path $rollbackDir)) {
            if (Test-Path $script:MarketplaceDir) {
                Remove-Item -Path $script:MarketplaceDir -Recurse -Force -ErrorAction SilentlyContinue
            }
            Move-Item -Path $rollbackDir -Destination $script:MarketplaceDir -Force
            Write-Log "Rolled back CustomApps\marketplace to previous version." 'WARN'
        }
        throw
    } finally {
        if (Test-Path $stageDir) {
            Remove-Item -Path $stageDir -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

function Stop-SpotifyGracefully {
    $procs = @(Get-Process -Name Spotify -ErrorAction SilentlyContinue)
    if ($procs.Count -eq 0) { return }

    Write-Log "Closing running Spotify processes gracefully..."
    foreach ($p in $procs) {
        try {
            if ($p.MainWindowHandle -ne [IntPtr]::Zero) {
                $null = $p.CloseMainWindow()
            }
        } catch {}
    }

    $deadline = (Get-Date).AddSeconds(4)
    while ((Get-Date) -lt $deadline) {
        if (-not (Get-Process -Name Spotify -ErrorAction SilentlyContinue)) { return }
        Start-Sleep -Milliseconds 250
    }

    Write-Log "Stopping remaining Spotify processes..."
    Stop-Process -Name Spotify -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 1
}

function Read-MarketplaceFromSpotify {
    if (-not (Test-Path $script:SpotifyExe)) {
        Write-Log "Spotify.exe missing; cannot read live Marketplace data." 'WARN'
        return $null
    }

    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if (-not $nodeCmd) {
        Write-Log "Node.js is not installed, so the live Marketplace backup cannot be captured." 'WARN'
        Write-Log "Your existing marketplace-backup.json (if any) is reused as-is." 'WARN'
        Write-Log "Install Node.js from https://nodejs.org and run this tool again to refresh the backup." 'WARN'
        return $null
    }

    Stop-SpotifyGracefully
    Write-Log "Starting Spotify temporarily with local CDP (127.0.0.1:9222) to read Marketplace state..."
    Start-Process -FilePath $script:SpotifyExe -ArgumentList '--remote-debugging-port=9222'

    $debugReady = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 1
        try {
            $null = Invoke-RestMethod -Uri 'http://127.0.0.1:9222/json/version' -UseBasicParsing -TimeoutSec 2
            $debugReady = $true
            break
        } catch {}
    }

    if (-not $debugReady) {
        Stop-SpotifyGracefully
        Write-Log "Could not connect to Spotify CDP endpoint." 'WARN'
        return $null
    }

    $cdpTempScript = Join-Path $env:TEMP ("_cdp_read_mkt_" + [guid]::NewGuid().ToString('N') + '.mjs')
    try {
        $target = $null
        for ($i = 0; $i -lt 20; $i++) {
            try {
                $targets = Invoke-RestMethod -Uri 'http://127.0.0.1:9222/json' -UseBasicParsing -TimeoutSec 3
                $target = $targets | Where-Object { $_.type -eq 'page' -and $_.url -match 'xpui|spotify' } | Select-Object -First 1
                if ($target) { break }
            } catch {}
            Start-Sleep -Milliseconds 500
        }
        if (-not $target) {
            Write-Log "No Spotify xpui target found on CDP." 'WARN'
            return $null
        }

        $nodeScript = @'
const CDP = 'http://127.0.0.1:9222';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connectXpui() {
    for (let i = 0; i < 20; i++) {
        const res = await fetch(CDP + '/json');
        const targets = await res.json();
        const target = targets.find((t) => t.type === 'page' && /xpui|spotify/i.test(t.url));
        if (target) {
            const ws = new WebSocket(target.webSocketDebuggerUrl);
            await new Promise((resolve, reject) => {
                ws.addEventListener('open', resolve, { once: true });
                ws.addEventListener('error', reject, { once: true });
            });
            let seq = 0;
            const call = (method, params = {}) => new Promise((resolve, reject) => {
                const id = ++seq;
                const onMsg = (ev) => {
                    const msg = JSON.parse(ev.data);
                    if (msg.id === id) {
                        ws.removeEventListener('message', onMsg);
                        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
                    }
                };
                ws.addEventListener('message', onMsg);
                ws.send(JSON.stringify({ id, method, params }));
            });
            await call('Runtime.enable');
            return { ws, call };
        }
        await sleep(500);
    }
    throw new Error('xpui target unavailable');
}

async function main() {
    let conn = await connectXpui();
    try {
        for (let i = 0; i < 30; i++) {
            try {
                const readyRes = await conn.call('Runtime.evaluate', {
                    expression: '!!(window.Spicetify && window.indexedDB)',
                    returnByValue: true
                });
                if (readyRes?.result?.value === true) break;
            } catch {
                try { conn.ws.close(); } catch {}
                await sleep(800);
                conn = await connectXpui();
            }
            await sleep(500);
        }

        await sleep(1500);

        const expr = `(async () => {
            const merged = new Map();
            for (let i = 0; i < window.localStorage.length; i++) {
                const k = window.localStorage.key(i);
                if (k && k.startsWith("marketplace:")) {
                    const v = window.localStorage.getItem(k);
                    if (v !== null) merged.set(k, v);
                }
            }
            if (window.indexedDB) {
                let dbExists = true;
                if (typeof window.indexedDB.databases === "function") {
                    try {
                        const dbs = await window.indexedDB.databases();
                        dbExists = dbs.some((d) => d && d.name === "spicetify-marketplace");
                    } catch {}
                }
                if (dbExists) {
                    const idbPairs = await new Promise((resolve) => {
                        const req = window.indexedDB.open("spicetify-marketplace");
                        req.onerror = () => resolve([]);
                        req.onupgradeneeded = () => {
                            try { req.transaction?.abort(); } catch {}
                            resolve([]);
                        };
                        req.onsuccess = () => {
                            const db = req.result;
                            if (!db.objectStoreNames.contains("settings")) {
                                db.close();
                                return resolve([]);
                            }
                            try {
                                const tx = db.transaction("settings", "readonly");
                                const getAll = tx.objectStore("settings").getAll();
                                getAll.onsuccess = () => {
                                    const out = [];
                                    for (const row of getAll.result || []) {
                                        if (row && typeof row.key === "string" && row.key.startsWith("marketplace:") && typeof row.value === "string") {
                                            out.push([row.key, row.value]);
                                        }
                                    }
                                    db.close();
                                    resolve(out);
                                };
                                getAll.onerror = () => { db.close(); resolve([]); };
                            } catch {
                                db.close();
                                resolve([]);
                            }
                        };
                    });
                    for (const [k, v] of idbPairs) {
                        merged.set(k, v);
                    }
                }
            }
            return JSON.stringify(Array.from(merged.entries()));
        })()`;

        const evalRes = await conn.call('Runtime.evaluate', {
            expression: expr,
            awaitPromise: true,
            returnByValue: true
        });
        if (evalRes?.result?.value) {
            console.log(evalRes.result.value);
        } else {
            process.exitCode = 1;
        }
    } finally {
        try { conn.ws.close(); } catch {}
    }
}

main().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
});
setTimeout(() => process.exit(1), 30000).unref();
'@
        Write-Utf8Text -Path $cdpTempScript -Content $nodeScript
        $output = (& node $cdpTempScript 2>$null | Out-String).Trim()
        if ($LASTEXITCODE -eq 0 -and $output) {
            $pairs = $output | ConvertFrom-Json
            $result = [ordered]@{}
            foreach ($pair in $pairs) {
                $result[$pair[0]] = [string]$pair[1]
            }
            return $result
        }
    } catch {
        Write-Log "CDP Marketplace read failed: $($_.Exception.Message)" 'WARN'
    } finally {
        Stop-SpotifyGracefully
        if (Test-Path $cdpTempScript) {
            Remove-Item -Path $cdpTempScript -Force -ErrorAction SilentlyContinue
        }
    }
    return $null
}

function ConvertTo-SortedHashtable {
    param($InputObject)
    $sorted = [ordered]@{}
    if ($InputObject -is [System.Collections.IDictionary]) {
        $keys = @($InputObject.Keys | Sort-Object)
        foreach ($k in $keys) {
            $sorted[$k] = [string]$InputObject[$k]
        }
    } else {
        $props = @($InputObject.PSObject.Properties.Name | Sort-Object)
        foreach ($k in $props) {
            $sorted[$k] = [string]$InputObject.$k
        }
    }
    return $sorted
}

function Get-CompanionExtensions {
    return @(
        [ordered]@{
            key          = 'marketplace:installed:achrafguemati/open-in-youtube/open-in-youtube.js'
            name         = 'Open in YouTube'
            description  = 'Right-click a track to open or copy its matched music video directly on YouTube. No API key, no quota.'
            main         = 'open-in-youtube.js'
            user         = 'achrafguemati'
            repo         = 'open-in-youtube'
            branch       = 'v2.2.1'
            tags         = @('youtube', 'context-menu', 'search', 'no-api-key')
        },
        [ordered]@{
            key          = 'marketplace:installed:achrafguemati/play-unavailable/play-unavailable.js'
            name         = 'Play Unavailable'
            description  = 'Play greyed-out and unavailable Spotify tracks seamlessly with subtle availability indicators, Queue Next-Up sync, and default Playbar controls.'
            main         = 'play-unavailable.js'
            user         = 'achrafguemati'
            repo         = 'play-unavailable'
            branch       = 'v1.5.0'
            tags         = @('playback', 'unavailable', 'youtube', 'utility')
        }
    )
}

function ConvertTo-CompanionEntryJson {
    param([Parameter(Mandatory)]$Spec)
    $nowIso = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    $rawBase = "https://raw.githubusercontent.com/$($Spec.user)/$($Spec.repo)/$($Spec.branch)"
    $entry = [ordered]@{
        manifest = [ordered]@{
            name        = $Spec.name
            description = $Spec.description
            main        = $Spec.main
            authors     = @([ordered]@{ name = $Spec.user; url = "https://github.com/$($Spec.user)" })
            preview     = 'preview.png'
            readme      = 'README.md'
            tags        = $Spec.tags
            branch      = $Spec.branch
        }
        type         = 'extension'
        title        = $Spec.name
        subtitle     = $Spec.description
        authors      = @([ordered]@{ name = $Spec.user; url = "https://github.com/$($Spec.user)" })
        user         = $Spec.user
        repo         = $Spec.repo
        branch       = $Spec.branch
        imageURL     = "$rawBase/preview.png"
        extensionURL = "$rawBase/$($Spec.main)"
        readmeURL    = "$rawBase/README.md"
        stars        = 0
        lastUpdated  = $nowIso
        created      = $nowIso
    }
    return ($entry | ConvertTo-Json -Depth 8 -Compress)
}

function Add-CompanionExtensionsToMap {
    param(
        [Parameter(Mandatory)]$BackupMap,
        [switch]$ForceUpdate
    )
    $changed = $false
    $extList = [System.Collections.Generic.List[string]]::new()
    $rawList = $BackupMap['marketplace:installed-extensions']
    if (-not [string]::IsNullOrWhiteSpace($rawList)) {
        try {
            $parsed = $rawList | ConvertFrom-Json
            if ($parsed -is [System.Array]) {
                foreach ($item in $parsed) {
                    if ($item) { $extList.Add([string]$item) }
                }
            } elseif ($parsed) {
                $extList.Add([string]$parsed)
            }
        } catch {}
    }

    foreach ($spec in (Get-CompanionExtensions)) {
        if (-not ($extList -contains $spec.key)) {
            $extList.Add($spec.key)
            $changed = $true
        }
        if ($ForceUpdate -or -not $BackupMap.Contains($spec.key)) {
            $BackupMap[$spec.key] = ConvertTo-CompanionEntryJson -Spec $spec
            $changed = $true
        }
    }

    $BackupMap['marketplace:installed-extensions'] = ConvertTo-Json -InputObject @($extList) -Compress
    return $changed
}

function Write-CompanionExtensionsToSpotify {
    param([Parameter(Mandatory)]$BackupMap)
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        Write-Log 'Node.js is not installed; skipping live Marketplace extension write.' 'WARN'
        return $false
    }
    if (-not (Test-Path $script:SpotifyExe)) {
        return $false
    }

    $entries = [ordered]@{
        'marketplace:installed-extensions' = [string]$BackupMap['marketplace:installed-extensions']
    }
    foreach ($spec in (Get-CompanionExtensions)) {
        if ($BackupMap.Contains($spec.key)) {
            $entries[$spec.key] = [string]$BackupMap[$spec.key]
        }
    }
    $entriesJson = $entries | ConvertTo-Json -Depth 5 -Compress
    $entriesB64 = [Convert]::ToBase64String($script:Utf8NoBom.GetBytes($entriesJson))

    $cdpTempScript = Join-Path $env:TEMP 'spotupdate_idb_write.mjs'
    $proc = $null
    try {
        Stop-SpotifyGracefully
        Write-Log 'Writing companion extensions into Spicetify Marketplace store...'
        $proc = Start-Process -FilePath $script:SpotifyExe -ArgumentList '--remote-debugging-port=9222', '--minimized' -PassThru
        $target = $null
        for ($i = 0; $i -lt 30; $i++) {
            try {
                $targets = Invoke-RestMethod -Uri 'http://127.0.0.1:9222/json' -UseBasicParsing -TimeoutSec 3
                $target = $targets | Where-Object { $_.type -eq 'page' -and $_.url -match 'xpui|spotify' } | Select-Object -First 1
                if ($target) { break }
            } catch {}
            Start-Sleep -Milliseconds 400
        }
        if (-not $target) { return $false }

        $nodeScript = @'
const CDP = 'http://127.0.0.1:9222';
const ENTRIES = JSON.parse(Buffer.from('__ENTRIES_B64__', 'base64').toString('utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
    let ws;
    for (let i = 0; i < 20; i++) {
        const targets = await (await fetch(CDP + '/json')).json();
        const t = targets.find((x) => x.type === 'page' && /xpui|spotify/i.test(x.url));
        if (t) {
            ws = new WebSocket(t.webSocketDebuggerUrl);
            await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
            break;
        }
        await sleep(400);
    }
    if (!ws) throw new Error('No target');
    let seq = 0;
    const call = (method, params = {}) => new Promise((res, rej) => {
        const id = ++seq;
        const fn = (ev) => {
            const d = JSON.parse(ev.data);
            if (d.id === id) { ws.removeEventListener('message', fn); d.error ? rej(new Error(d.error.message)) : res(d.result); }
        };
        ws.addEventListener('message', fn);
        ws.send(JSON.stringify({ id, method, params }));
    });
    for (let i = 0; i < 30; i++) {
        const chk = await call('Runtime.evaluate', { expression: 'Boolean(window.indexedDB)', returnByValue: true });
        if (chk?.result?.value) break;
        await sleep(300);
    }
    const expr = `(async () => {
        const entries = ${JSON.stringify(ENTRIES)};
        return await new Promise((resolve) => {
            const req = window.indexedDB.open('spicetify-marketplace');
            req.onerror = () => resolve(false);
            req.onsuccess = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('settings')) { db.close(); return resolve(false); }
                const tx = db.transaction('settings', 'readwrite');
                const store = tx.objectStore('settings');
                const listReq = store.get('marketplace:installed-extensions');
                listReq.onsuccess = () => {
                    let cur = [];
                    try { cur = JSON.parse(listReq.result?.value || '[]'); } catch {}
                    if (!Array.isArray(cur)) cur = [];
                    let target = [];
                    try { target = JSON.parse(entries['marketplace:installed-extensions'] || '[]'); } catch {}
                    for (const k of target) { if (!cur.includes(k)) cur.push(k); }
                    store.put({ key: 'marketplace:installed-extensions', value: JSON.stringify(cur) });
                    for (const [k, v] of Object.entries(entries)) {
                        if (k !== 'marketplace:installed-extensions') store.put({ key: k, value: v });
                    }
                };
                tx.oncomplete = () => { db.close(); resolve(true); };
                tx.onerror = () => { db.close(); resolve(false); };
            };
        });
    })()`;
    const r = await call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    ws.close();
    if (!r?.result?.value) process.exit(1);
}
main().catch(() => process.exit(1));
'@
        Write-Utf8Text -Path $cdpTempScript -Content ($nodeScript.Replace('__ENTRIES_B64__', $entriesB64))
        & node $cdpTempScript 2>$null | Out-Null
        return ($LASTEXITCODE -eq 0)
    } finally {
        Remove-Item $cdpTempScript -Force -ErrorAction SilentlyContinue
        if ($proc -and -not $proc.HasExited) {
            Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        }
        Stop-SpotifyGracefully
    }
}

function Get-BackupExtCount {
    param($BackupMap)
    if (-not $BackupMap) { return 0 }
    $rawExts = $BackupMap['marketplace:installed-extensions']
    if ([string]::IsNullOrWhiteSpace($rawExts)) { return 0 }
    try {
        $parsed = $rawExts | ConvertFrom-Json
        if ($null -eq $parsed) { return 0 }
        if ($parsed -is [System.Array]) { return $parsed.Count }
        return 1
    } catch {
        return 0
    }
}

function Sync-MarketplaceRestoreFile {
    param([Parameter(Mandatory)]$BackupMap)

    $sortedMap = ConvertTo-SortedHashtable $BackupMap
    $compactJson = $sortedMap | ConvertTo-Json -Depth 10 -Compress
    $payloadB64 = [Convert]::ToBase64String($script:Utf8NoBom.GetBytes($compactJson))
    $extCount = Get-BackupExtCount $sortedMap

    $jsTemplate = @'
// Auto-restore Spicetify Marketplace settings from backup (generated by SpotUpdate.ps1)
(async function () {
    "use strict";
    const payloadB64 = "__PAYLOAD_B64__";
    const DB_NAME = "spicetify-marketplace";
    const STORE_NAME = "settings";
    const LIST_KEYS = [
        "marketplace:installed-extensions",
        "marketplace:installed-themes",
        "marketplace:installed-snippets"
    ];

    function decodeBase64Utf8(b64) {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
        }
        return new TextDecoder("utf-8").decode(bytes);
    }

    function safeParseArray(raw) {
        if (typeof raw !== "string" || !raw.trim()) {
            return [];
        }
        try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch (err) {
            return [];
        }
    }

    function sleep(ms) {
        return new Promise(function (resolve) { setTimeout(resolve, ms); });
    }

    function wasRecentlyRestored() {
        try {
            if (sessionStorage.getItem("spotupdate:restored-once") === "1") return true;
        } catch (err) {}
        try {
            const m = String(window.name || "").match(/__spotupdate_restored=(\d+)/);
            if (m && (Date.now() - Number(m[1])) < 15000) return true;
        } catch (err) {}
        return false;
    }

    function markRestored() {
        try {
            sessionStorage.setItem("spotupdate:restored-once", "1");
        } catch (err) {}
        try {
            const cleaned = String(window.name || "").replace(/__spotupdate_restored=\d+;?/g, "");
            window.name = cleaned + "__spotupdate_restored=" + Date.now() + ";";
        } catch (err) {}
    }

    let backupItems;
    try {
        backupItems = JSON.parse(decodeBase64Utf8(payloadB64));
    } catch (err) {
        console.error("[marketplace-restore] Failed to parse backup payload:", err);
        return;
    }

    if (!backupItems || typeof backupItems !== "object") {
        return;
    }

    const backupKeys = Object.keys(backupItems).filter(function (k) {
        return typeof backupItems[k] === "string";
    });
    if (backupKeys.length === 0) {
        return;
    }

    function computeMissing(getVal, existingKeys) {
        // Only restore when Marketplace storage was wiped (all installed-list keys and installed items are gone).
        // If the user uninstalled extensions in Marketplace (even down to "[]"), keep their changes intact.
        const hasAnyList = LIST_KEYS.some(function (k) {
            return getVal(k) !== null;
        });
        const hasAnyInstalledEntry = existingKeys.some(function (k) {
            return k.startsWith("marketplace:installed:");
        });
        if (hasAnyList || hasAnyInstalledEntry) {
            return null;
        }

        const restoreAll = {};
        let count = 0;
        for (const k of backupKeys) {
            restoreAll[k] = backupItems[k];
            count++;
        }
        return count > 0 ? restoreAll : null;
    }

    async function hasMarketplaceDb() {
        if (!window.indexedDB || typeof window.indexedDB.databases !== "function") {
            return false;
        }
        try {
            const dbs = await window.indexedDB.databases();
            return dbs.some(function (d) { return d && d.name === DB_NAME; });
        } catch (err) {
            return false;
        }
    }

    function readIdbMap() {
        return new Promise(function (resolve) {
            const req = window.indexedDB.open(DB_NAME);
            req.onerror = function () { resolve(null); };
            req.onupgradeneeded = function () {
                try { if (req.transaction) req.transaction.abort(); } catch (err) {}
                resolve(null);
            };
            req.onsuccess = function () {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.close();
                    resolve(null);
                    return;
                }
                try {
                    const tx = db.transaction(STORE_NAME, "readonly");
                    const getAll = tx.objectStore(STORE_NAME).getAll();
                    getAll.onsuccess = function () {
                        const map = new Map();
                        const rows = getAll.result || [];
                        for (const row of rows) {
                            if (row && typeof row.key === "string" && typeof row.value === "string") {
                                map.set(row.key, row.value);
                            }
                        }
                        db.close();
                        resolve(map);
                    };
                    getAll.onerror = function () { db.close(); resolve(null); };
                } catch (err) {
                    db.close();
                    resolve(null);
                }
            };
        });
    }

    function writeIdbEntries(entries) {
        return new Promise(function (resolve) {
            const req = window.indexedDB.open(DB_NAME);
            req.onerror = function () { resolve(false); };
            req.onsuccess = function () {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.close();
                    resolve(false);
                    return;
                }
                try {
                    const tx = db.transaction(STORE_NAME, "readwrite");
                    const store = tx.objectStore(STORE_NAME);
                    for (const entry of Object.entries(entries)) {
                        store.put({ key: entry[0], value: entry[1] });
                    }
                    store.put({ key: "internal:local-storage-migrated", value: "1" });
                    tx.oncomplete = function () { db.close(); resolve(true); };
                    tx.onerror = function () { db.close(); resolve(false); };
                    tx.onabort = function () { db.close(); resolve(false); };
                } catch (err) {
                    db.close();
                    resolve(false);
                }
            };
        });
    }

    let dbReady = await hasMarketplaceDb();
    if (!dbReady && window.indexedDB && typeof window.indexedDB.databases === "function" && localStorage.getItem("marketplace:installed-extensions") === null) {
        for (let i = 0; i < 15; i++) {
            await sleep(250);
            dbReady = await hasMarketplaceDb();
            if (dbReady) break;
        }
    }

    if (dbReady) {
        const idbMap = await readIdbMap();
        if (idbMap) {
            const missing = computeMissing(function (k) {
                return idbMap.has(k) ? idbMap.get(k) : null;
            }, Array.from(idbMap.keys()));
            if (!missing) {
                return;
            }
            if (wasRecentlyRestored()) {
                console.warn("[marketplace-restore] Restore already ran recently; skipping reload.");
                return;
            }
            console.log("[marketplace-restore] Restoring missing Marketplace settings to IndexedDB...");
            const ok = await writeIdbEntries(missing);
            if (ok) {
                markRestored();
                setTimeout(function () { location.reload(); }, 300);
            }
            return;
        }
    }

    const lsMissing = computeMissing(function (k) { return localStorage.getItem(k); }, Object.keys(localStorage));
    if (!lsMissing) {
        return;
    }
    if (wasRecentlyRestored()) {
        console.warn("[marketplace-restore] Restore already ran recently; skipping reload.");
        return;
    }
    console.log("[marketplace-restore] Restoring missing Marketplace settings to localStorage...");
    for (const entry of Object.entries(lsMissing)) {
        try {
            localStorage.setItem(entry[0], entry[1]);
        } catch (err) {}
    }
    markRestored();
    setTimeout(function () { location.reload(); }, 300);
})();
'@
    $jsContent = $jsTemplate.Replace('__PAYLOAD_B64__', $payloadB64)

    $normalizedNew = ($jsContent.TrimEnd() + "`n") -replace "`r`n", "`n"
    $existingText = if (Test-Path $script:RestoreExtension) {
        ((Read-Utf8Text -Path $script:RestoreExtension).TrimEnd() + "`n") -replace "`r`n", "`n"
    } else {
        ''
    }

    if ($normalizedNew -ne $existingText) {
        Write-Utf8Text -Path $script:RestoreExtension -Content $normalizedNew
        Write-Log "Updated marketplace-restore.js ($extCount backed-up extensions)." 'SUCCESS'
        return $true
    }
    return $false
}

function Get-PatchState {
    $configText = if (Test-Path $script:ConfigFile) { Read-Utf8Text -Path $script:ConfigFile } else { '' }
    $currSpotifyVer = if (Test-Path $script:SpotifyExe) {
        ([System.Diagnostics.FileVersionInfo]::GetVersionInfo($script:SpotifyExe)).ProductVersion
    } else {
        $null
    }
    $backupVer = Get-IniValue -IniContent $configText -Section 'Backup' -Key 'version'
    $spotifyChanged = ($null -ne $currSpotifyVer) -and ([string]::IsNullOrWhiteSpace($backupVer) -or (-not $backupVer.StartsWith($currSpotifyVer)))

    $xpuiHtml = Join-Path $script:SpotifyDir 'Apps\xpui\index.html'
    $xpuiRestore = Join-Path $script:SpotifyDir 'Apps\xpui\extensions\marketplace-restore.js'
    $xpuiMkt = Join-Path $script:SpotifyDir 'Apps\xpui\extensions\marketplace\extension.js'
    $xpuiSpa = Join-Path $script:SpotifyDir 'Apps\xpui.spa'

    $xpuiPatched = (Test-Path $xpuiHtml) -and ((Read-Utf8Text -Path $xpuiHtml) -match 'spicetifyWrapper\.js') -and (Test-Path $xpuiRestore) -and (Test-Path $xpuiMkt)
    $backupExists = Test-Path $script:BackupDir

    $extsRaw = Get-IniValue -IniContent $configText -Section 'AdditionalOptions' -Key 'extensions'
    $appsRaw = Get-IniValue -IniContent $configText -Section 'AdditionalOptions' -Key 'custom_apps'
    $extList = @($extsRaw -split '\|' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    $appList = @($appsRaw -split '\|' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    $configNeedsFix = (-not ($extList -contains 'marketplace-restore.js')) -or (-not ($appList -contains 'marketplace'))

    $mktInstalledVer = Get-InstalledMarketplaceVersion
    $mktMissing = -not (Test-Path (Join-Path $script:MarketplaceDir 'extension.js'))

    return [ordered]@{
        spotifyVersion = $currSpotifyVer
        backupVersion = $backupVer
        spotifyChanged = $spotifyChanged
        xpuiPatched = $xpuiPatched
        xpuiSpaPresent = (Test-Path $xpuiSpa)
        backupExists = $backupExists
        configNeedsFix = $configNeedsFix
        marketplaceInstalledVersion = if ($mktInstalledVer) { $mktInstalledVer.ToString() } else { $null }
        marketplaceMissing = $mktMissing
    }
}

# ==================================================================
# Main Execution
# ==================================================================
try {
    if (-not (Test-Path $script:ExtensionsDir)) {
        New-Item -ItemType Directory -Path $script:ExtensionsDir -Force | Out-Null
    }

    $script:SpicetifyExe = Resolve-SpicetifyExe
    $currentCliText = (& $script:SpicetifyExe -v 2>&1 | Out-String).Trim()
    $currentCliVer = ConvertTo-ParsedVersion $currentCliText

    $latestCliVer = $currentCliVer
    $latestMktRelease = $null
    $latestMktVer = $null

    if (-not $RepairOnly) {
        try {
            $cliRelease = Get-LatestGitHubRelease -Repo 'spicetify/cli'
            $parsed = ConvertTo-ParsedVersion $cliRelease.tag_name
            if ($parsed) { $latestCliVer = $parsed }
        } catch {
            Write-Log "Could not check latest Spicetify CLI version online: $($_.Exception.Message)" 'WARN'
        }

        try {
            $latestMktRelease = Get-LatestGitHubRelease -Repo 'spicetify/marketplace'
            $latestMktVer = ConvertTo-ParsedVersion $latestMktRelease.tag_name
        } catch {
            Write-Log "Could not check latest Marketplace version online: $($_.Exception.Message)" 'WARN'
        }
    }

    $state = Get-PatchState
    $mktCurrentVer = if ($state.marketplaceInstalledVersion) { ConvertTo-ParsedVersion $state.marketplaceInstalledVersion } else { $null }

    $cliNeedsUpgrade = ($null -ne $currentCliVer) -and ($null -ne $latestCliVer) -and ($latestCliVer -gt $currentCliVer)
    $mktNeedsUpdate = $state.marketplaceMissing -or (($null -ne $latestMktVer) -and (($null -eq $mktCurrentVer) -or ($latestMktVer -gt $mktCurrentVer)))

    if ($CheckOnly -or $Report) {
        $needsWork = ($cliNeedsUpgrade -or $mktNeedsUpdate -or $state.spotifyChanged -or (-not $state.xpuiPatched) -or (-not $state.backupExists) -or $state.configNeedsFix)

        if ($Report) {
            $show = { param($v, $fallback) if ([string]::IsNullOrWhiteSpace([string]$v)) { $fallback } else { [string]$v } }

            function Write-CheckLine {
                param([bool]$Pass, [string]$Label, [string]$Detail)
                Write-Host ("  {0}  {1,-24} {2}" -f $(if ($Pass) { '[ OK ]' } else { '[FAIL]' }), $Label, $Detail) -ForegroundColor $(if ($Pass) { 'Green' } else { 'Red' })
            }

            Write-Host ''
            Write-Host '  Spicetify health report' -ForegroundColor Cyan
            Write-Host '  ----------------------' -ForegroundColor DarkGray
            Write-Host ''

            Write-CheckLine ($null -ne $currentCliVer) 'Spicetify CLI' (& $show $currentCliVer 'not found')
            Write-CheckLine (-not $cliNeedsUpgrade) 'CLI up to date' (& $show $latestCliVer 'unknown')
            Write-CheckLine (-not $state.marketplaceMissing) 'Marketplace app' (& $show $state.marketplaceInstalledVersion 'missing')
            Write-CheckLine (-not $mktNeedsUpdate) 'Marketplace up to date' (& $show $latestMktVer 'unknown')
            Write-Host ''
            Write-CheckLine (-not [string]::IsNullOrWhiteSpace([string]$state.spotifyVersion)) 'Spotify installed' (& $show $state.spotifyVersion 'not found')
            Write-CheckLine (-not $state.spotifyChanged) 'Backup matches Spotify' (& $show $state.backupVersion 'no backup')
            Write-CheckLine $state.backupExists 'Spicetify backup folder' $(if ($state.backupExists) { 'present' } else { 'missing' })
            Write-Host ''
            Write-CheckLine $state.xpuiPatched 'Patch active' $(if ($state.xpuiPatched) { 'xpui injected' } else { 'Spotify is not patched' })
            Write-CheckLine (-not $state.configNeedsFix) 'Config correct' $(if ($state.configNeedsFix) { 'extensions/custom_apps need a fix' } else { 'marketplace + restore registered' })
            Write-Host ''
            Write-Host '  ----------------------' -ForegroundColor DarkGray
            if ($needsWork) {
                Write-Host '  NEEDS REPAIR - run this tool again to fix the items above.' -ForegroundColor Yellow
            } else {
                Write-Host '  HEALTHY - Spicetify is patched and up to date.' -ForegroundColor Green
            }
            Write-Host ''
            exit 0
        }

        $summary = [ordered]@{
            spicetifyCliCurrent = if ($currentCliVer) { $currentCliVer.ToString() } else { $currentCliText }
            spicetifyCliLatest  = if ($latestCliVer) { $latestCliVer.ToString() } else { $null }
            cliNeedsUpgrade     = $cliNeedsUpgrade
            marketplaceCurrent  = $state.marketplaceInstalledVersion
            marketplaceLatest   = if ($latestMktVer) { $latestMktVer.ToString() } else { $null }
            mktNeedsUpdate      = $mktNeedsUpdate
            spotifyVersion      = $state.spotifyVersion
            backupVersion       = $state.backupVersion
            spotifyChanged      = $state.spotifyChanged
            xpuiPatched         = $state.xpuiPatched
            backupExists        = $state.backupExists
            configNeedsFix      = $state.configNeedsFix
            needsRepairOrUpdate = $needsWork
        }
        Write-Output ($summary | ConvertTo-Json -Depth 5)
        exit 0
    }

    # Load existing backup JSON cleanly as UTF-8
    $backupMap = $null
    if (Test-Path $script:MarketplaceBackup) {
        try {
            $rawJson = Read-Utf8Text -Path $script:MarketplaceBackup
            $parsedJson = $rawJson | ConvertFrom-Json
            $backupMap = ConvertTo-SortedHashtable $parsedJson
        } catch {
            Write-Log "Failed to parse existing marketplace-backup.json: $($_.Exception.Message)" 'WARN'
        }
    }

    $backupExtCount = Get-BackupExtCount $backupMap
    $runningSpotify = @(Get-Process -Name Spotify -ErrorAction SilentlyContinue).Count -gt 0

    if ($SyncMarketplace -or (-not $backupMap -and -not $runningSpotify -and -not $RepairOnly)) {
        if ($runningSpotify -and -not $AllowRestart) {
            Write-Log "Spotify is running; skipping live CDP Marketplace sync without -AllowRestart." 'WARN'
        } else {
            $liveData = Read-MarketplaceFromSpotify
            if ($liveData) {
                $liveSorted = ConvertTo-SortedHashtable $liveData
                $liveCount = Get-BackupExtCount $liveSorted
                $hasLiveLedger = $liveSorted.Contains('marketplace:installed-extensions') -or $liveSorted.Contains('marketplace:installed-themes') -or $liveSorted.Contains('marketplace:installed-snippets')
                if ($liveCount -ge $backupExtCount -or ($SyncMarketplace -and $hasLiveLedger)) {
                    $jsonOut = ($liveSorted | ConvertTo-Json -Depth 10) + "`n"
                    Write-Utf8Text -Path $script:MarketplaceBackup -Content $jsonOut
                    $backupMap = $liveSorted
                    Write-Log "Updated marketplace-backup.json ($liveCount extensions)." 'SUCCESS'
                } else {
                    Write-Log "Live Spotify has fewer extensions ($liveCount vs $backupExtCount); keeping existing backup." 'WARN'
                }
            }
        }
    }

    if ($InstallExtensions -or -not $backupMap) {
        if (-not $backupMap) {
            $backupMap = [ordered]@{}
        }
        $addedCompanions = Add-CompanionExtensionsToMap -BackupMap $backupMap -ForceUpdate:$InstallExtensions
        if ($addedCompanions -or -not (Test-Path $script:MarketplaceBackup)) {
            $sortedComp = ConvertTo-SortedHashtable $backupMap
            Write-Utf8Text -Path $script:MarketplaceBackup -Content (($sortedComp | ConvertTo-Json -Depth 10) + "`n")
            $backupMap = $sortedComp
            $extTotal = Get-BackupExtCount $backupMap
            Write-Log "Registered companion extensions in marketplace-backup.json ($extTotal total)." 'SUCCESS'
        }
        if ($InstallExtensions -and (-not $runningSpotify -or $AllowRestart)) {
            if (Write-CompanionExtensionsToSpotify -BackupMap $backupMap) {
                Write-Log "Installed companion extensions into Spicetify Marketplace." 'SUCCESS'
            }
        }
    }

    $restoreChanged = $false
    if ($backupMap) {
        $restoreChanged = Sync-MarketplaceRestoreFile -BackupMap $backupMap
    } elseif (-not (Test-Path $script:RestoreExtension)) {
        Write-Log "No marketplace-backup.json found and marketplace-restore.js is missing." 'WARN'
    }

    $needsBackupApply = $state.spotifyChanged -or (-not $state.backupExists) -or (-not $state.xpuiPatched)
    $needsApplyOnly = (-not $needsBackupApply) -and ($cliNeedsUpgrade -or $mktNeedsUpdate -or $state.configNeedsFix -or $restoreChanged -or $Force)

    if (-not $needsBackupApply -and -not $needsApplyOnly) {
        Write-Log "Everything is up-to-date and patched (Spotify $($state.spotifyVersion), CLI $currentCliVer, Marketplace $($state.marketplaceInstalledVersion))." 'SUCCESS'
        exit 0
    }

    if ((Get-Process -Name Spotify -ErrorAction SilentlyContinue) -and -not $AllowRestart) {
        Write-Log "Update/repair is needed, but Spotify is currently running and -AllowRestart was not specified." 'WARN'
        exit 2
    }

    Stop-SpotifyGracefully

    if ($cliNeedsUpgrade) {
        Write-Log "Upgrading Spicetify CLI ($currentCliVer -> $latestCliVer)..."
        Invoke-Spicetify -Arguments @('upgrade')
    }

    if ($mktNeedsUpdate) {
        if (-not $latestMktRelease) {
            $latestMktRelease = Get-LatestGitHubRelease -Repo 'spicetify/marketplace'
            $latestMktVer = ConvertTo-ParsedVersion $latestMktRelease.tag_name
        }
        if ($latestMktRelease -and $latestMktVer) {
            Update-MarketplaceApp -Release $latestMktRelease -TargetVersion $latestMktVer.ToString()
        }
    }

    if ($state.configNeedsFix) {
        $configText = if (Test-Path $script:ConfigFile) { Read-Utf8Text -Path $script:ConfigFile } else { '' }
        $extsRaw = Get-IniValue -IniContent $configText -Section 'AdditionalOptions' -Key 'extensions'
        $appsRaw = Get-IniValue -IniContent $configText -Section 'AdditionalOptions' -Key 'custom_apps'
        $extList = @($extsRaw -split '\|' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
        $appList = @($appsRaw -split '\|' | ForEach-Object { $_.Trim() } | Where-Object { $_ })

        if ((Test-Path $script:RestoreExtension) -and -not ($extList -contains 'marketplace-restore.js')) {
            Invoke-Spicetify -Arguments @('config', 'extensions', 'marketplace-restore.js')
        }
        if (-not ($appList -contains 'marketplace')) {
            Invoke-Spicetify -Arguments @('config', 'custom_apps', 'marketplace')
        }
    }

    if ($needsBackupApply) {
        if ($state.xpuiSpaPresent) {
            if ($state.backupExists -and $state.spotifyChanged) {
                Write-Log "Spotify updated ($($state.backupVersion) -> $($state.spotifyVersion)); clearing stale Spicetify backup..."
                Invoke-Spicetify -Arguments @('clear')
            }
            Write-Log "Creating fresh Spicetify backup and applying patch..."
            Invoke-Spicetify -Arguments @('backup', 'apply', '-n')
        } elseif ($state.backupExists) {
            Write-Log "Restoring original Spotify files and re-applying Spicetify..."
            Invoke-Spicetify -Arguments @('restore', '-n')
            if ($state.spotifyChanged) {
                Invoke-Spicetify -Arguments @('clear')
            }
            Invoke-Spicetify -Arguments @('backup', 'apply', '-n')
        } else {
            Invoke-Spicetify -Arguments @('backup', 'apply', '-n')
        }
    } elseif ($needsApplyOnly) {
        Write-Log "Applying updated Spicetify configuration..."
        Invoke-Spicetify -Arguments @('apply', '-n')
    }

    $postState = Get-PatchState
    if (-not $postState.xpuiPatched) {
        throw "Verification failed: xpui\index.html or marketplace-restore.js is not active after apply."
    }

    Write-Log "Update and verification completed successfully." 'SUCCESS'
    exit 0
} catch {
    Write-Log $_.Exception.Message 'ERROR'
    exit 1
}
