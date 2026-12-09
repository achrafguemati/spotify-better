# Spotify Better

A clean, self-contained Windows tool that keeps **Spicetify** working after every Spotify update.

Spotify replaces its own files when it updates, which wipes the Spicetify patch. This tool checks, re-applies and verifies everything automatically — using **only official Spicetify GitHub releases**. Nothing is bundled, nothing is repacked, and no third-party binary is downloaded.

> **What this is not:** Spicetify does not unlock Spotify Premium. It restyles and extends the Spotify desktop client. This tool only makes sure it keeps working.

---

## Three ways to run it

All three install and re-patch Spicetify. Pick the lightest one that fits what you need.

| | Method | Best for |
|---|---|---|
| **1** | **Default** — download the two files and run the `.cmd` | Most users; full repair and Marketplace check |
| **2** | **One-line** — `irm … \| iex` in PowerShell | Fastest start; nothing to download by hand |
| **3** | **Quick batch** — download `SpicetifyQuick.bat` and run it | Just install or update Spicetify in one file |

### Method 1 — Default (download and run)

1. Download **`SpotifyBetter.cmd`** and **`SpotUpdate.ps1`**.
2. Keep both in the **same folder** — the `.cmd` looks for the `.ps1` next to it.
3. Double-click **`SpotifyBetter.cmd`**.

No special configuration is needed — Spicetify installs and patches inside your user profile and works from both standard and administrator shells of your signed-in Windows account.

The window stays open at the end and reports the result, so nothing disappears before you can read it.

### Method 2 — One-line (PowerShell)

```powershell
irm https://raw.githubusercontent.com/achrafguemati/spotify-better/main/bootstrap.ps1 | iex
```

It downloads the two files into `%TEMP%\SpotifyBetter`, prints the **SHA-256** of each one, and runs the tool cleanly without pausing or interactive prompts (works in both normal and elevated PowerShell windows).

> **Security note:** `irm … | iex` executes remote code with your privileges. That is the same pattern malware droppers use, so antivirus may flag it. Only use it if you trust this repository — otherwise use **Method 1**.

### Method 3 — Quick batch (install or update only)

1. Download **`SpicetifyQuick.bat`**.
2. Double-click it.

It installs the Spicetify CLI from the latest official release if it is missing, updates it, re-applies the patch with `spicetify backup apply`, and opens Spotify. One file, no PowerShell window to keep track of, no Marketplace or extension syncing.

For scripts and unattended runs, use:

```
SpicetifyQuick.bat --nopause
```

> `SpotifyBetter.cmd` is still the full tool: it verifies Marketplace, repairs your extensions and prints a health report. Use `SpicetifyQuick.bat` when you only want the fastest re-patch after a Spotify update.

---

## What it does

| Step | Action |
|---|---|
| 1 | Makes sure the Spicetify CLI exists — installs it from the official `spicetify/cli` source if not |
| 2 | Compares your installed Spicetify CLI and Marketplace against the latest official releases |
| 3 | Detects whether Spotify replaced its files since the last patch |
| 4 | Closes Spotify gracefully (never force-kills a mid-save session first) |
| 5 | Downloads `marketplace.zip` **from `spicetify/marketplace` releases only** and stages it |
| 6 | Clears the stale backup, re-patches Spotify, re-registers your extensions and Marketplace app |
| 7 | Verifies the patch and Marketplace are really active — refuses to report success otherwise |
| 8 | Re-reads the live Marketplace item list whenever Spotify is closed, so your installed extensions stay backed up |
| 9 | Restarts Spotify patched |
| 10 | Enables Spotify's built-in DevTools (`Ctrl+Shift+I`) and keeps `always_enable_devtools` on |

Everything is idempotent: running it twice in a row is safe and does nothing extra the second time.

### DevTools

The tool turns on Spotify's own inspector, so you can press **Ctrl+Shift+I** inside Spotify to open a full Chrome DevTools window (Elements, Console, Network, Sources). It sets `always_enable_devtools = 1` in Spicetify's config and patches the two developer flags in `offline.bnk`, so the shortcut keeps working after Spotify updates and re-patches.

---

## Commands

```
SpotifyBetter.cmd              :: check, update and repair (default)
SpotifyBetter.cmd status       :: health report — changes nothing
SpotifyBetter.cmd repair       :: force a clean re-apply
SpotifyBetter.cmd sync         :: refresh the Marketplace settings backup
SpotifyBetter.cmd logs         :: open the log file
SpotifyBetter.cmd help         :: usage
SpotifyBetter.cmd --sync       :: also refresh the backup during update
SpotifyBetter.cmd --force      :: re-apply even when nothing looks out of date
```

`status` is read-only and safe to run at any time.

---

## Optional: repair at launch (recommended)

`SpotLauncher.vbs` sits between you and Spotify. When you open Spotify it checks
the patch first — if an update wiped it, the launcher repairs everything silently
and then opens Spotify. No window, no prompts, no waiting.

Use it as your Spotify icon instead of `Spotify.exe`, or start it at login:

```
install-autostart.cmd           :: start Spotify Better at login
install-autostart.cmd remove    :: undo it
```

The launcher writes to the same log, so `SpotifyBetter.cmd logs` shows what it did.
Test it without launching anything:

```
cscript //nologo SpotLauncher.vbs --dry-run
```

Exit `0` means healthy, `10` means it would repair on next launch.

---

## Extensions included

### Play Unavailable

[`extensions/play-unavailable.js`](extensions/play-unavailable.js) (also published separately at [achrafguemati/play-unavailable](https://github.com/achrafguemati/play-unavailable)) makes greyed-out and unavailable Spotify tracks look and play just like normal songs inside Spotify's default bottom Playbar:

- Un-greys unavailable tracks across playlists, albums, Liked Songs, and search results, swaps the padlock icon for a play triangle, adds a subtle green availability indicator, and highlights only the currently playing track in green.
- Syncs the active track into Queue **Now playing**, splices upcoming unavailable tracks into **Next from**, and supports hover play/pause, `...` menu, and full native right-click context menus.
- Plays tracks ad-free via direct WebM Opus `<audio>` streaming (with `youtube-nocookie.com` Ad-Shield fallback and strict title matching so ads or unrelated tracks never play) inside Spotify's native bottom Playbar layout (clickable cover art & artist links, Save to Liked Songs toggle, Play/Pause, Next/Previous without skipping unavailable tracks, glitch-free timeline scrubbing + stall watchdog, Spotify-matched volume normalization curve, durable IndexedDB session resume across restarts, Repeat One/Context, Spacebar, and right-click → **Play Unavailable Track**).

Install from **Spicetify Marketplace** (recommended so it appears under **Installed**):

1. Open Marketplace → **Extensions** → search **Play Unavailable**.
2. Click **Install**.

Or install manually:

```
copy extensions\play-unavailable.js "%APPDATA%\spicetify\Extensions\"
```

Then add `play-unavailable.js` to the `extensions` value in `%APPDATA%\spicetify\config-xpui.ini` (pipe-separated), and run `spicetify apply` with Spotify closed.

### Open in YouTube

[`extensions/open-in-youtube.js`](extensions/open-in-youtube.js) (also published separately at [achrafguemati/open-in-youtube](https://github.com/achrafguemati/open-in-youtube)) adds **Open in YouTube** and **Copy YouTube Link** to the track right-click menu, matching the official music video directly on YouTube (`youtube.com/watch?v=...`).

No API key, no quota, no account. It scores candidates using multilingual official-clip markers, artist channel authority, relative view dominance, and track duration (with session caching and YouTube search fallback), and works on up to 8 selected tracks at once.

Install from **Spicetify Marketplace** (recommended so it appears under **Installed**):

1. Open Marketplace → **Extensions** → search **Open in YouTube**.
2. Click **Install**.

Or install manually:

```
copy extensions\open-in-youtube.js "%APPDATA%\spicetify\Extensions\"
```

Then add `open-in-youtube.js` to the `extensions` value in `%APPDATA%\spicetify\config-xpui.ini` (pipe-separated), and run `spicetify apply` with Spotify closed.

### Download Song

[`extensions/download-song.js`](extensions/download-song.js) (also published separately at [achrafguemati/download-song](https://github.com/achrafguemati/download-song)) lets you download Spotify tracks, playlists, and albums as tagged MP3s straight into Spotify **Local Files** — via a clean single right-click **Download Song** / **Download Playlist** / **Download Album** menu (saving playlists into `Downloads/<Playlist Name>/`), interactive completion popups (**Open Song**, **Open Folder**, **Re-download**), a Player Bar button (including unavailable tracks playing through **Play Unavailable**), and **Download Settings** inside your Spotify profile menu.

Install from **Spicetify Marketplace** (recommended so enabling/uninstalling it in Marketplace works cleanly):

1. Open Marketplace → **Extensions** → search **Download Song**.
2. Click **Install**.
3. Run `install.bat` once from [achrafguemati/download-song](https://github.com/achrafguemati/download-song) to set up and autostart the background local converter helper (`song-server.py`, `ffmpeg`, `yt-dlp`).

Or install both extension and helper manually:

```
install.bat --manual
```

---

## Verification

`SpotifyBetter.cmd status` ends with a single machine-checkable verdict:

```
  Spicetify health report
  ----------------------

  [ OK ]  Spicetify CLI            2.46.7
  [ OK ]  CLI up to date           2.46.7
  [ OK ]  Marketplace app          1.0.12
  [ OK ]  Marketplace up to date   1.0.12
  [ OK ]  Marketplace active       app + extension + route loaded
  [INFO]  Marketplace items        13 items backed up (13 extensions)

  [ OK ]  Spotify installed        1.3.12.2781
  [ OK ]  Backup matches Spotify   1.3.12.2781.g1dd5c2566d12
  [ OK ]  Spicetify backup folder  present

  [ OK ]  Patch active             xpui injected
  [ OK ]  Config correct           marketplace + restore registered
  [ OK ]  Spotify session          running the patched build

  ----------------------
  HEALTHY - Spicetify is patched and up to date.
```

`Marketplace active` is not just a file check: it confirms the app folder, the
`custom_apps` entry, the injected `extensions/marketplace/extension.js` script
tag, and the generated Marketplace route all agree. If any of them is missing,
the report says `NEEDS REPAIR` and the updater re-applies the patch instead of
claiming everything is fine.

`Spotify session` compares the running Spotify process start time with the patch
files on disk. If Spotify was already open before the patch was written, the
report says `RESTART REQUIRED` instead of pretending the open window is patched;
running the updater again closes and relaunches Spotify with the current build.

If Spotify is running, the tool cannot read the live client safely, so it says
so and verifies the saved Marketplace item backup instead. Run
`SpotifyBetter.cmd sync` for a live read — it briefly restarts Spotify, reads the
real Marketplace item list, and updates the backup. The updater also does this
automatically whenever Spotify is closed.

If Spotify updated, the backup version check flips to `[FAIL]` and the verdict becomes `NEEDS REPAIR`. The updater will not report success unless `xpui\index.html` really contains the injected wrapper and Marketplace is actually wired into the client afterwards.

---

## Why "clean"

Most Spicetify updaters on GitHub are re-uploads: a stale fork of the CLI, or a repacked Marketplace zip of unknown origin.

This tool downloads nothing of its own. Every component comes from these official sources:

| Component | Source |
|---|---|
| Spicetify CLI | `raw.githubusercontent.com/spicetify/cli/main/install.ps1` |
| CLI updates | `spicetify upgrade` |
| Marketplace | `api.github.com/repos/spicetify/marketplace/releases/latest` |

Because nothing is vendored, the tool can never ship an outdated or tampered copy. There is no binary payload to trust — the repository only contains readable text scripts.

---

## Requirements

- Windows 10 / 11
- Spotify desktop client installed normally (`%APPDATA%\Spotify`)
- PowerShell 5.1 (built into Windows)
- **Node.js** — used to read your live Marketplace item list over Spotify's local DevTools port. Without it the tool still installs and repairs everything, but it warns that the live Marketplace check was skipped and keeps the last saved backup.

---

## Logs

Every run is written to:

```
%APPDATA%\spicetify\spotupdate.log
```

The log rotates at 512 KB. `SpotifyBetter.cmd logs` opens it.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `SpotUpdate.ps1 was not found` | Keep both files in the same folder. If you use the launcher, reinstall so `%APPDATA%\spicetify\SpotUpdate.ps1` exists. |
| `Spicetify needs repair, but Spotify is currently running` | Close Spotify completely (tray icon → Exit) and run again. |
| Extensions disappeared after an update | Run `SpotifyBetter.cmd sync` with Spotify closed to rebuild the backup, then `SpotifyBetter.cmd`. |
| `Node.js is not installed` warning | Install it from [nodejs.org](https://nodejs.org), then run `SpotifyBetter.cmd sync`. |
| Status says `NEEDS REPAIR` every time | Open the log — the failing step is logged with its exit code. |
| Antivirus flags the download | It runs PowerShell to patch a signed app. Add an exclusion, or use Method 1. |

---

## Disclaimer

This project is not affiliated with Spotify AB or the Spicetify team. Modifying the Spotify client may violate Spotify's Terms of Service and can break at any time after an update. Spicetify itself is open-source software maintained by its own authors. Use at your own risk.

## License

[MIT](LICENSE)
