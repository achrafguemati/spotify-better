// NAME: Play Unavailable
// AUTHOR: achrafguemati
// DESCRIPTION: Play greyed-out and unavailable Spotify tracks seamlessly with subtle availability indicators, Queue Next-Up sync, and default Playbar controls.

(function PlayUnavailable() {
  if (window.__playUnavailableRegistered) return;
  window.__playUnavailableRegistered = true;

  const VERSION = "1.11.5";
  const TRACK_URI_RE = /^spotify:track:([A-Za-z0-9]{22})$/;
  const STORAGE_LAST_SESSION = "pu:lastSession:v1";
  const CONTEXT_TRACKS_TTL = 10 * 60 * 1000;
  const YT_CANDIDATES_TTL = 6 * 60 * 60 * 1000;
  const DIRECT_AUDIO_TTL = 3 * 60 * 60 * 1000;
  const DIRECT_AUDIO_FAIL_TTL = 2 * 60 * 1000;
  const AUDIO_CHUNK_SIZE = 64 * 1024;
  const AUDIO_SEEK_WINDOW = 96 * 1024;
  const AUDIO_BUFFER_AHEAD_SEC = 45;
  const STORAGE_DIRECT_AUDIO = "pu:directAudio:v1";
  const AD_MAX_WAIT_MS = 5 * 60 * 1000;
  const UNCONFIRMED_MAX_MS = 180 * 1000;
  const TRACK_DEFS = ["getTrack", "queryTrack", "fetchTrack", "track"];
  const SEARCH_DEFS = ["searchDesktop", "searchModalResults", "searchTracks"];

  const PIPED_INSTANCES = [
    "https://api.piped.private.coffee",
    "https://pipedapi.ducks.party",
  ];
  const INVIDIOUS_INSTANCES = [
    "https://yt.chocolatemoo53.com",
  ];

  const POSITIVE_MARKERS = [
    "official audio",
    "audio officiel",
    "official music video",
    "official video",
    "clip officiel",
    "video officiel",
    "officiel",
    "official lyric",
    "lyrics",
    "paroles",
    "videoclip",
    "video clip",
    "music video",
    "vevo",
    "topic",
  ];

  const PENALTY_MARKERS = [
    "cover",
    "karaoke",
    "instrumental",
    "nightcore",
    "slowed",
    "reverb",
    "sped up",
    "8d audio",
    "reaction",
    "review",
    "tutorial",
    "piano",
    "guitar",
    "violin",
    "drum",
    "remix",
    "bootleg",
    "mashup",
    "medley",
    "best of",
    "album complet",
    "full album",
    "live",
    "en live",
    "concert",
    "festival",
    "extrait",
    "teaser",
    "trailer",
    "snippet",
    "ringtone",
    "shorts",
    "#shorts",
  ];

  const ICON_PLAY_SVG =
    '<svg role="img" aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M3 1.713a.7.7 0 0 1 1.05-.607l10.89 6.288a.7.7 0 0 1 0 1.212L4.05 14.894A.7.7 0 0 1 3 14.288z"></path></svg>';
  const ICON_PAUSE_SVG =
    '<svg role="img" aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M2.7 1a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7H2.7zm8 0a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7h-2.6z"></path></svg>';
  const ICON_SAVED_SVG =
    '<svg role="img" aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="#1ed760"><path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8m11.748-1.97a.75.75 0 0 0-1.06-1.06l-4.47 4.47-1.405-1.406a.75.75 0 1 0-1.061 1.06l2.466 2.467 5.53-5.53z"></path></svg>';
  const ICON_UNSAVED_SVG =
    '<svg role="img" aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8"></path><path d="M11.75 8a.75.75 0 0 1-.75.75H8.75V11a.75.75 0 0 1-1.5 0V8.75H5a.75.75 0 0 1 0-1.5h2.25V5a.75.75 0 0 1 1.5 0v2.25H11a.75.75 0 0 1 .75.75"></path></svg>';
  // Subtle rounded play-bridge icon indicating unavailable on Spotify & unlocked by Play Unavailable
  const ICON_UNAVAIL_SIGN =
    '<svg role="img" aria-hidden="true" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6.25"/><path d="M6.6 5.4L10.7 8 6.6 10.6Z" fill="currentColor" stroke="none"/></svg>';
  const ICON_MORE_SVG =
    '<svg role="img" aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M3 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0m6.5 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0M16 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0"></path></svg>';

  const trackCache = new Map();
  const metadataCache = new Map();
  const contextTrackCache = new Map();
  const ytCandidateCache = new Map();
  const directAudioCache = new Map();
  const directAudioFailures = new Map();
  const failedVideoIds = new Set();

  let contextMenuRegistered = false;
  let routeListenerAttached = false;
  let playerSyncAttached = false;
  let barMirrors = null;
  let playbackMode = "none"; // "none" | "audio" | "iframe"
  let audioEl = null;
  let audioStream = null;
  let audioLoadSeq = 0;
  let currentLoudnessDb = null;
  let adShieldMuted = false;
  let adShieldTimer = null;
  let adPlaying = false;
  let ytHost = null;
  let ytFrame = null;
  let ytReady = false;
  let ytMainConfirmed = false;
  let adEnteredAt = 0;
  let adLastTime = 0;
  let unconfirmedSince = 0;
  let lastUnconfirmedTime = -1;
  let ytPlaying = false;
  // True while the user has explicitly paused the fallback engine. Late
  // "playing"/time-advance reports from the iframe must not silently undo it.
  let userPaused = false;
  let lastPauseReassertAt = 0;
  let ytCurrentTime = 0;
  let ytDuration = 0;
  let lastYtState = -1;
  let lastClockBaseSec = 0;
  let lastClockBaseAt = 0;
  let lastProgressAdvanceAt = 0;
  let loadStartedAt = 0;
  let seekLockUntil = 0;
  let pendingStartSec = 0;
  let lastPersistAt = 0;
  let spotifyNormEnabled = true;
  let spotifyNormLevel = 1;
  let lastNormFetchAt = 0;
  let lastVolume = -1;
  let lastMuted = null;
  let volumeSyncTimer = null;
  let listenPollTimer = null;
  let progressTickTimer = null;
  let lastManualActionAt = 0;
  let lastNativeTrack = null;
  let msgSeq = 1;
  let playRequestSeq = 0;
  let activeSession = null;
  let errorFallbackTimer = null;
  let actionBarSyncTimer = null;
  let audioResolveTimer = null;
  let isSeeking = false;
  let isMutatingDom = false;

  // Both the entity action bar and the sticky top bar render the same
  // .main-playButton-PlayButton wrapper. Spotify disables both when a context's
  // first track is unavailable, so both need the Play Unavailable hook.
  const CONTEXT_PLAY_WRAP_SELECTOR =
    'main [data-testid="action-bar-row"] .main-playButton-PlayButton, header[data-testid="topbar"] .main-playButton-PlayButton';
  const CONTEXT_PLAY_BUTTON_SELECTOR =
    'main [data-testid="action-bar-row"] .main-playButton-PlayButton button, header[data-testid="topbar"] .main-playButton-PlayButton button';

  function notify(msg, isError = false) {
    try {
      Spicetify.showNotification(msg, isError);
    } catch {
      console[isError ? "error" : "log"]("[play-unavailable]", msg);
    }
  }

  function debugLog(...args) {
    if (!window.__PU_DEBUG) return;
    console.log(
      "[pu-debug]",
      ...args.map((a) => {
        if (a === null || typeof a !== "object") return a;
        try {
          return JSON.stringify(a);
        } catch {
          return String(a);
        }
      })
    );
  }

  function isTrackUri(uri) {
    return typeof uri === "string" && TRACK_URI_RE.test(uri);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function normalizeText(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[\[\(][^\]\)]*(?:feat|ft|with|official|audio|video|remaster|version|clean|explicit)[^\]\)]*[\]\)]/gi, " ")
      .replace(/[^a-z0-9\u0600-\u06ff\u0400-\u04ff]+/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function cleanTitleForQuery(title) {
    return String(title || "")
      .replace(/\s*[\[\(](?:feat\.?|ft\.?|with)\s+[^\]\)]+[\]\)]/gi, "")
      .replace(/\s+-\s+(?:remaster(?:ed)?|single version|album version|explicit|clean).*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function formatSeconds(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, "0")}`;
  }

  function getStyles() {
    return `
      /* Un-grey unavailable rows smoothly across playlist, album, artist, search, and Liked Songs */
      [data-pu-unplayable="true"] > div,
      [data-pu-unplayable="true"] .main-trackList-trackListRow,
      [data-pu-unplayable="true"] .main-trackList-rowMarker,
      [data-pu-unplayable="true"] .main-trackList-rowSectionStart,
      [data-pu-unplayable="true"] .main-trackList-rowSectionStart img,
      [data-pu-unplayable="true"] .main-trackList-rowMainContent,
      [data-pu-unplayable="true"] .main-trackList-rowSectionVariable,
      [data-pu-unplayable="true"] .main-trackList-rowSectionVariable > *,
      [data-pu-unplayable="true"] .main-trackList-rowSectionEnd,
      [data-pu-unplayable="true"] .main-trackList-duration {
        opacity: 1 !important;
        filter: none !important;
      }
      [data-pu-unplayable="true"] .main-trackList-rowMainContent > div:first-child,
      [data-pu-unplayable="true"] .main-trackList-rowMainContent a[href^="/track/"],
      [data-pu-unplayable="true"] .main-trackList-rowMainContentTitle {
        color: var(--spice-text, #ffffff) !important;
      }

      /* Subtle native-style icon marking tracks unlocked by Play Unavailable */
      main [role="row"][data-pu-unplayable="true"] .main-trackList-rowSectionEnd {
        position: relative !important;
        overflow: visible !important;
      }
      .pu-unavail-sign {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: #1ed760;
        opacity: 0.72;
        flex-shrink: 0;
        line-height: 1;
        vertical-align: middle;
        transition: opacity 120ms ease, transform 120ms ease;
      }
      main [role="row"] .pu-row-sign {
        position: absolute;
        right: calc(100% + 6px);
        top: 50%;
        transform: translateY(-50%);
        width: 22px;
        height: 22px;
        margin: 0;
        cursor: pointer;
        border: none;
        background: transparent;
        padding: 0;
        z-index: 2;
        opacity: 0.78 !important;
      }
      main [role="row"][data-pu-unplayable="true"]:hover .pu-row-sign,
      main [role="row"][data-pu-active-row="true"] .pu-row-sign {
        opacity: 1 !important;
      }
      .pu-row-sign:hover {
        transform: translateY(-50%) scale(1.12);
      }

      /* Suppress stale green highlight on previously paused Spotify track while unavailable track plays */
      body.pu-active-bar main [role="row"]:not([data-pu-active-row="true"]) .main-trackList-rowMainContentTitle,
      body.pu-active-bar main [role="row"]:not([data-pu-active-row="true"]) .main-trackList-rowMainContent > div:first-child,
      body.pu-active-bar main [role="row"]:not([data-pu-active-row="true"]) .main-trackList-rowMainContent a[href^="/track/"] {
        color: var(--spice-text, #ffffff) !important;
      }
      body.pu-active-bar main [role="row"]:not([data-pu-active-row="true"]) .main-trackList-number {
        color: var(--spice-subtext, #b3b3b3) !important;
        opacity: 1 !important;
      }
      body.pu-active-bar main [role="row"]:not([data-pu-active-row="true"]) .main-trackList-rowMarker img[src*="equaliser"] {
        display: none !important;
      }
      body.pu-active-bar main [role="row"]:not([data-pu-active-row="true"]) .main-trackList-rowMarker:has(img[src*="equaliser"])::before {
        content: attr(data-pu-row-num);
        color: var(--spice-subtext, #b3b3b3);
        font-size: 16px;
        font-variant-numeric: tabular-nums;
      }
      body.pu-active-bar main [role="row"]:not([data-pu-active-row="true"]):hover .main-trackList-rowMarker:has(img[src*="equaliser"])::before {
        opacity: 0 !important;
      }

      /* Active unavailable row matches Spotify's native green title + row number + equalizer */
      [data-pu-active-row="true"] .main-trackList-rowMarker {
        position: relative;
      }
      [data-pu-active-row="true"] .main-trackList-rowMainContent > div:first-child,
      [data-pu-active-row="true"] .main-trackList-rowMainContent a[href^="/track/"],
      [data-pu-active-row="true"] .main-trackList-rowMainContentTitle,
      [data-pu-active-row="true"] .main-trackList-number {
        color: var(--spice-button, #1ed760) !important;
      }
      [data-pu-active-row="true"][data-pu-playing="true"]:not(:hover) .main-trackList-number {
        opacity: 0 !important;
      }
      [data-pu-active-row="true"][data-pu-playing="true"]:not(:hover) .main-trackList-rowMarker::after {
        content: "";
        position: absolute;
        width: 14px;
        height: 14px;
        background: url("/images/equaliser-animated-green.gif") no-repeat center / contain;
        pointer-events: none;
      }

      /* Replace unavailable padlock icon cleanly with Spotify's default play/pause triangle */
      [data-pu-unplayable="true"] .main-trackList-rowImagePlayButton {
        pointer-events: auto !important;
        cursor: pointer !important;
        color: #ffffff !important;
      }
      [data-pu-unplayable="true"]:hover .main-trackList-rowImagePlayButton {
        opacity: 1 !important;
      }
      [data-pu-unplayable="true"]:hover .main-trackList-number {
        opacity: 0 !important;
      }
      [data-pu-unplayable="true"] .main-trackList-rowImagePlayButton svg {
        display: none !important;
      }
      [data-pu-unplayable="true"] .main-trackList-rowImagePlayButton::after {
        content: "";
        display: block;
        width: 16px;
        height: 16px;
        margin: auto;
        background-color: currentColor;
        -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3 1.713a.7.7 0 0 1 1.05-.607l10.89 6.288a.7.7 0 0 1 0 1.212L4.05 14.894A.7.7 0 0 1 3 14.288z'/%3E%3C/svg%3E") no-repeat center / contain;
      }
      [data-pu-active-row="true"][data-pu-playing="true"] .main-trackList-rowImagePlayButton::after {
        -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M2.7 1a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7H2.7zm8 0a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7h-2.6z'/%3E%3C/svg%3E") no-repeat center / contain;
      }

      /* Context Play button: show a real Play/Pause control for fully-unavailable albums/playlists.
         The icon is absolutely centred so it cannot be pushed out of the 56px button by the
         native icon wrapper, and it is forced black to match Spotify's bright-accent buttons.
         The same wrapper is reused by the sticky top bar that appears while scrolling. */
      :is(main [data-testid="action-bar-row"], header[data-testid="topbar"]) .main-playButton-PlayButton[data-pu-action-play="true"] button {
        position: relative;
      }
      :is(main [data-testid="action-bar-row"], header[data-testid="topbar"]) .main-playButton-PlayButton[data-pu-action-play="true"] button svg {
        display: none !important;
      }
      :is(main [data-testid="action-bar-row"], header[data-testid="topbar"]) .main-playButton-PlayButton[data-pu-action-play="true"] button::after {
        content: "";
        position: absolute;
        inset: 0;
        width: 24px;
        height: 24px;
        margin: auto;
        pointer-events: none;
        background-color: #000000;
        -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3 1.713a.7.7 0 0 1 1.05-.607l10.89 6.288a.7.7 0 0 1 0 1.212L4.05 14.894A.7.7 0 0 1 3 14.288z'/%3E%3C/svg%3E") no-repeat center / contain;
        mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3 1.713a.7.7 0 0 1 1.05-.607l10.89 6.288a.7.7 0 0 1 0 1.212L4.05 14.894A.7.7 0 0 1 3 14.288z'/%3E%3C/svg%3E") no-repeat center / contain;
      }
      :is(main [data-testid="action-bar-row"], header[data-testid="topbar"]) .main-playButton-PlayButton[data-pu-action-play="true"][data-pu-action-playing="true"] button::after {
        -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M2.7 1a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7H2.7zm8 0a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7h-2.6z'/%3E%3C/svg%3E") no-repeat center / contain;
        mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M2.7 1a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7H2.7zm8 0a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7h-2.6z'/%3E%3C/svg%3E") no-repeat center / contain;
      }

      /* Invisible 640x360 background player host inside viewport so Chromium & YouTube ABR unlock hd720 studio audio */
      .pu-yt-host {
        position: fixed;
        right: 0;
        bottom: 0;
        width: 640px;
        height: 360px;
        opacity: 1;
        pointer-events: none;
        z-index: -1;
        overflow: hidden;
      }
      .pu-yt-host iframe {
        width: 640px;
        height: 360px;
        border: 0;
      }

      /* Mirror slots injected unobtrusively into Spotify's real Playbar when pu-active-bar is on */
      .pu-mirror-left,
      .pu-mirror-play,
      .pu-mirror-pos,
      .pu-mirror-dur,
      .pu-mirror-bar,
      .pu-queue-nowplaying {
        display: none;
      }

      body.pu-active-bar .main-nowPlayingBar-left > :not(.pu-mirror-left) {
        display: none !important;
      }
      body.pu-active-bar .pu-mirror-left {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
        padding-left: 8px;
      }
      .pu-ml-cover {
        width: 56px;
        height: 56px;
        border-radius: 4px;
        object-fit: cover;
        background: #282828;
        flex-shrink: 0;
        cursor: pointer;
      }
      .pu-ml-info {
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .pu-ml-title-row {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }
      .pu-ml-title {
        font-size: 14px;
        font-weight: 400;
        color: var(--spice-text, #ffffff);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        text-decoration: none;
        cursor: pointer;
      }
      .pu-ml-title:hover {
        text-decoration: underline;
      }
      .pu-ml-artists {
        font-size: 12px;
        color: var(--spice-subtext, #b3b3b3);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .pu-ml-artists a {
        color: inherit;
        text-decoration: none;
      }
      .pu-ml-artists a:hover {
        color: var(--spice-text, #ffffff);
        text-decoration: underline;
      }
      .pu-ml-save-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        margin-left: 2px;
        flex-shrink: 0;
        width: 20px;
        height: 20px;
        padding: 2px;
        border: none;
        background: transparent;
        color: var(--spice-subtext, #b3b3b3);
        cursor: pointer;
      }
      .pu-ml-save-btn:hover {
        color: var(--spice-text, #ffffff);
        transform: scale(1.06);
      }

      body.pu-active-bar [data-testid="control-button-playpause"] {
        display: none !important;
      }
      body.pu-active-bar .pu-mirror-play {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: none;
        background: #ffffff;
        color: #000000;
        cursor: pointer;
        flex-shrink: 0;
        transition: transform 80ms ease;
      }
      body.pu-active-bar .pu-mirror-play:hover {
        transform: scale(1.06);
      }

      body.pu-active-bar [data-testid="playback-position"]:not(.pu-mirror-pos),
      body.pu-active-bar [data-testid="playback-duration"]:not(.pu-mirror-dur) {
        display: none !important;
      }
      body.pu-active-bar .pu-mirror-pos,
      body.pu-active-bar .pu-mirror-dur {
        display: block;
        min-width: 40px;
        font-size: 12px;
        color: var(--spice-subtext, #b3b3b3);
        font-variant-numeric: tabular-nums;
      }
      body.pu-active-bar .pu-mirror-pos {
        text-align: right;
      }
      body.pu-active-bar .pu-mirror-dur {
        text-align: left;
      }

      body.pu-active-bar [data-testid="playback-progressbar"] > :not(.pu-mirror-bar) {
        display: none !important;
      }
      body.pu-active-bar .pu-mirror-bar {
        display: flex;
        align-items: center;
        width: 100%;
        height: 12px;
        cursor: pointer;
      }
      .pu-mb-track {
        position: relative;
        width: 100%;
        height: 4px;
        border-radius: 2px;
        background: rgba(255, 255, 255, 0.3);
      }
      .pu-mb-fill {
        position: relative;
        height: 100%;
        width: 0%;
        border-radius: 2px;
        background: #ffffff;
      }
      .pu-mirror-bar:hover .pu-mb-fill {
        background: #1ed760;
      }
      .pu-mb-thumb {
        position: absolute;
        right: -6px;
        top: 50%;
        transform: translateY(-50%);
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: #ffffff;
        box-shadow: 0 2px 4px rgba(0, 0, 0, 0.5);
        opacity: 0;
        transition: opacity 100ms ease;
      }
      .pu-mirror-bar:hover .pu-mb-thumb {
        opacity: 1;
      }

      /* Queue Now Playing & Upcoming Next-From items */
      body.pu-active-bar .pu-queue-stale-hidden,
      body.pu-active-bar .pu-queue-stale-next {
        display: none !important;
      }
      body.pu-active-bar .pu-queue-nowplaying,
      .pu-queue-next-item {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 8px;
        border-radius: 6px;
        list-style: none;
        cursor: pointer;
      }
      body.pu-active-bar .pu-queue-nowplaying:hover,
      .pu-queue-next-item:hover {
        background: rgba(255, 255, 255, 0.07);
      }
      .pu-qn-cover-wrap {
        position: relative;
        width: 48px;
        height: 48px;
        border-radius: 4px;
        overflow: hidden;
        flex-shrink: 0;
        background: #282828;
      }
      .pu-qn-cover {
        width: 48px;
        height: 48px;
        object-fit: cover;
        display: block;
      }
      .pu-qn-cover-btn {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        border: none;
        background: rgba(0, 0, 0, 0.52);
        color: #ffffff;
        opacity: 0;
        cursor: pointer;
        transition: opacity 100ms ease;
      }
      .pu-queue-nowplaying:hover .pu-qn-cover-btn,
      .pu-queue-next-item:hover .pu-qn-cover-btn,
      .pu-qn-cover-btn:focus-visible {
        opacity: 1;
      }
      .pu-qn-more {
        width: 32px;
        height: 32px;
        border: none;
        background: transparent;
        color: var(--spice-subtext, #b3b3b3);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 50%;
        cursor: pointer;
        opacity: 0;
        flex-shrink: 0;
        transition: opacity 100ms ease, color 100ms ease;
      }
      .pu-queue-nowplaying:hover .pu-qn-more,
      .pu-queue-next-item:hover .pu-qn-more,
      .pu-qn-more:focus-visible {
        opacity: 1;
      }
      .pu-qn-more:hover {
        color: #ffffff;
      }
      .pu-qn-info {
        min-width: 0;
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .pu-qn-title-row {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }
      .pu-qn-title {
        font-size: 16px;
        font-weight: 400;
        color: var(--spice-text, #ffffff);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .pu-queue-nowplaying .pu-qn-title {
        color: #1ed760;
      }
      .pu-qn-artist {
        font-size: 14px;
        color: var(--spice-subtext, #b3b3b3);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
    `;
  }

  function injectStyles() {
    if (document.getElementById("pu-styles")) return;
    const style = document.createElement("style");
    style.id = "pu-styles";
    style.textContent = getStyles();
    document.head.appendChild(style);
  }

  function extractArtistsFromGraphQL(trackObj) {
    const out = [];
    const seen = new Set();
    const pushArtist = (a) => {
      const name = a?.profile?.name || a?.name;
      if (!name || seen.has(name)) return;
      seen.add(name);
      out.push({ name, uri: a?.uri || "" });
    };
    for (const arr of [trackObj?.artists?.items, trackObj?.firstArtist?.items, trackObj?.otherArtists?.items]) {
      if (!Array.isArray(arr)) continue;
      for (const a of arr) pushArtist(a);
    }
    return out;
  }

  function extractCoverFromGraphQL(trackObj) {
    const sources =
      trackObj?.albumOfTrack?.coverArt?.sources ||
      trackObj?.visualIdentity?.squareCoverImage?.image?.data?.sources ||
      [];
    return sources[0]?.url || "";
  }

  async function getTrackMetadata(uri) {
    const cached = metadataCache.get(uri) || {};
    const defs = Spicetify?.GraphQL?.Definitions;
    const loader = Spicetify?.Platform?.GraphQLLoader;

    if (loader && defs) {
      for (const name of TRACK_DEFS) {
        const def = defs[name];
        if (!def) continue;
        try {
          const res = await Promise.race([
            loader(def, { uri }),
            new Promise((resolve) => setTimeout(() => resolve(null), 1200)),
          ]);
          const data = res?.data || res;
          const t = data?.trackUnion || data?.track || data?.trackV2 || data?.track_v2;
          if (!t) continue;
          const artistObjs = extractArtistsFromGraphQL(t);
          const artistNames = artistObjs.map((a) => a.name);
          let savedVal = typeof t.saved === "boolean" ? t.saved : cached.saved;
          if (typeof savedVal !== "boolean" && Spicetify?.Platform?.LibraryAPI?.contains) {
            try {
              const resSaved = await Promise.race([
                Spicetify.Platform.LibraryAPI.contains(uri),
                new Promise((resolve) => setTimeout(() => resolve(null), 600)),
              ]);
              if (Array.isArray(resSaved) && typeof resSaved[0] === "boolean") savedVal = resSaved[0];
              else if (typeof resSaved === "boolean") savedVal = resSaved;
            } catch {}
          }
          const merged = {
            uri,
            name: t.name || cached.name || "",
            artists: artistNames.length ? artistNames : cached.artists || [],
            artistObjects: artistObjs.length ? artistObjs : cached.artistObjects || [],
            album: t.albumOfTrack?.name || cached.album || "",
            albumUri: t.albumOfTrack?.uri || cached.albumUri || "",
            durationMs: Number(t.duration?.totalMilliseconds) || cached.durationMs || 0,
            cover: extractCoverFromGraphQL(t) || cached.cover || "",
            saved: Boolean(savedVal),
            playable: t.playability ? Boolean(t.playability.playable) : cached.playable,
          };
          metadataCache.set(uri, merged);
          if (typeof merged.playable === "boolean") {
            const prev = trackCache.get(uri) || {};
            trackCache.set(uri, { ...prev, isPlayable: merged.playable });
          }
          return merged;
        } catch {}
      }
    }

    let savedFallback = cached.saved;
    if (typeof savedFallback !== "boolean" && Spicetify?.Platform?.LibraryAPI?.contains) {
      try {
        const resSaved = await Spicetify.Platform.LibraryAPI.contains(uri);
        if (Array.isArray(resSaved) && typeof resSaved[0] === "boolean") savedFallback = resSaved[0];
        else if (typeof resSaved === "boolean") savedFallback = resSaved;
      } catch {}
    }

    return {
      uri,
      name: cached.name || "",
      artists: cached.artists || [],
      artistObjects: cached.artistObjects || [],
      album: cached.album || "",
      albumUri: cached.albumUri || "",
      durationMs: cached.durationMs || 0,
      cover: cached.cover || "",
      saved: Boolean(savedFallback),
      playable: cached.playable,
    };
  }

  async function findPlayableSpotifyMatch(meta) {
    if (!meta?.name) return null;
    const defs = Spicetify?.GraphQL?.Definitions;
    const loader = Spicetify?.Platform?.GraphQLLoader;
    if (!defs || !loader) return null;

    const searchDefName = SEARCH_DEFS.find((k) => Boolean(defs[k]));
    if (!searchDefName) return null;

    const targetTitle = normalizeText(cleanTitleForQuery(meta.name));
    const primaryArtist = normalizeText(meta.artists?.[0] || "");
    if (!targetTitle) return null;

    const q = [cleanTitleForQuery(meta.name), meta.artists?.[0] || ""].filter(Boolean).join(" ");
    try {
      const res = await loader(defs[searchDefName], {
        searchTerm: q,
        offset: 0,
        limit: 8,
        numberOfTopResults: 4,
        includeAudiobooks: false,
        includePreReleases: false,
        includeAuthors: false,
        includeArtists: false,
        includePlaylists: false,
        includeAlbums: false,
        includePodcasts: false,
        includeEpisodes: false,
        includeUsers: false,
      });
      const items = res?.data?.searchV2?.tracksV2?.items || [];
      for (const entry of items) {
        const d = entry?.item?.data;
        if (!d?.uri || d.uri === meta.uri || !isTrackUri(d.uri)) continue;
        if (d.playability && d.playability.playable === false) continue;

        const candTitle = normalizeText(cleanTitleForQuery(d.name || ""));
        const candArtists = (d.artists?.items || []).map((a) => normalizeText(a?.profile?.name || ""));
        const candDur = Number(d.duration?.totalMilliseconds) || 0;

        const titleMatch =
          candTitle === targetTitle ||
          (targetTitle.length >= 4 && (candTitle.includes(targetTitle) || targetTitle.includes(candTitle)));
        const artistMatch =
          !primaryArtist ||
          candArtists.some((a) => a === primaryArtist || a.includes(primaryArtist) || primaryArtist.includes(a));
        const durOk =
          !meta.durationMs || !candDur || Math.abs(candDur - meta.durationMs) <= 15000;

        if (titleMatch && artistMatch && durOk) {
          return { uri: d.uri, name: d.name };
        }
      }
    } catch {}
    return null;
  }

  function extractYouTubeId(urlOrId) {
    if (!urlOrId) return null;
    if (/^[A-Za-z0-9_-]{11}$/.test(urlOrId)) return urlOrId;
    const m = String(urlOrId).match(/(?:v=|\/embed\/|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : null;
  }

  async function fetchJsonWithTimeout(url, timeoutMs = 4500) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function searchPiped(baseUrl, query) {
    const data = await fetchJsonWithTimeout(
      `${baseUrl}/search?q=${encodeURIComponent(query)}&filter=videos`,
      3600
    );
    const items = Array.isArray(data?.items) ? data.items : [];
    return items
      .map((it) => {
        const videoId = extractYouTubeId(it.url);
        if (!videoId) return null;
        return {
          videoId,
          title: it.title || "",
          channel: it.uploaderName || "",
          verified: Boolean(it.uploaderVerified),
          duration: Number(it.duration) || 0,
          views: Number(it.views) || 0,
        };
      })
      .filter(Boolean);
  }

  async function searchInvidious(baseUrl, query) {
    const data = await fetchJsonWithTimeout(
      `${baseUrl}/api/v1/search?q=${encodeURIComponent(query)}&type=video`,
      3600
    );
    const items = Array.isArray(data) ? data : [];
    return items
      .map((it) => {
        const videoId = extractYouTubeId(it.videoId);
        if (!videoId) return null;
        return {
          videoId,
          title: it.title || "",
          channel: it.author || "",
          verified: Boolean(it.authorVerified),
          duration: Number(it.lengthSeconds) || 0,
          views: Number(it.viewCount) || 0,
        };
      })
      .filter(Boolean);
  }

  function scoreYouTubeCandidate(cand, meta) {
    const normCandTitle = normalizeText(cand.title);
    const normChannel = normalizeText(cand.channel);
    const combined = `${normCandTitle} ${normChannel}`;
    const targetTitle = normalizeText(cleanTitleForQuery(meta.name));
    const spacelessCandTitle = normCandTitle.replace(/\s+/g, "");
    const spacelessTargetTitle = targetTitle.replace(/\s+/g, "");
    const normArtists = (meta.artists || []).map(normalizeText).filter(Boolean);
    const primaryArtist = normArtists[0] || "";
    const targetDurSec = meta.durationMs ? Math.round(meta.durationMs / 1000) : 0;

    let score = 0;

    if (cand.duration <= 0) score -= 250;
    else if (cand.duration < 45) score -= 180;
    else if (targetDurSec > 0 && targetDurSec < 480 && cand.duration > 900) score -= 140;

    let titleMatched = true;
    if (targetTitle) {
      if (normCandTitle === targetTitle) score += 80;
      else if (
        normCandTitle.includes(targetTitle) ||
        (spacelessTargetTitle.length >= 4 && spacelessCandTitle.includes(spacelessTargetTitle))
      ) {
        score += 65;
      } else {
        // Compare whole words, never substrings: short words like "el" would
        // otherwise match inside unrelated words (e.g. "officiel") and let
        // completely different songs through as fallback candidates.
        const words = targetTitle.split(" ").filter((w) => w.length >= 2);
        const strongWords = words.filter((w) => w.length >= 3);
        const countWord = (w) =>
          new RegExp(`(?:^|\\s)${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s|$)`).test(
            normCandTitle
          );
        const hits = words.filter(countWord).length;
        const strongHits = strongWords.filter(countWord).length;
        const denom = strongWords.length || words.length;
        const num = strongWords.length ? strongHits : hits;
        if (denom) score += Math.round((num / denom) * 45);
        const enough = denom ? num >= Math.max(1, Math.ceil(denom * 0.6)) : true;
        if (!enough) {
          score -= 260;
          titleMatched = false;
        }
      }
    }

    if (primaryArtist) {
      if (normChannel === primaryArtist || normChannel === `${primaryArtist}vevo` || normChannel === `${primaryArtist} topic`) {
        score += 105;
      } else if (normChannel.includes(primaryArtist)) {
        score += cand.verified ? 85 : 55;
      } else if (normCandTitle.includes(primaryArtist)) {
        score += 32;
      } else {
        score -= 35;
      }
    }

    for (const extra of normArtists.slice(1, 3)) {
      if (combined.includes(extra)) score += 12;
    }

    if (cand.verified) score += 28;
    if (/- topic$/i.test(cand.channel)) score += 60;
    else if (/\bvevo\b/i.test(cand.channel)) score += 40;

    for (const marker of POSITIVE_MARKERS) {
      if (normCandTitle.includes(marker) || normChannel.includes(marker)) {
        if (marker.includes("official audio") || marker.includes("audio officiel")) score += 48;
        else if (marker.includes("official") || marker.includes("officiel")) score += 24;
        else score += 10;
        break;
      }
    }

    for (const bad of PENALTY_MARKERS) {
      const inOriginal = targetTitle.includes(bad);
      if (!inOriginal && normCandTitle.includes(bad)) {
        score -= 85;
      }
    }

    if (targetDurSec > 0 && cand.duration > 0) {
      const diff = Math.abs(cand.duration - targetDurSec);
      if (diff <= 3) score += 50;
      else if (diff <= 8) score += 35;
      else if (diff <= 18) score += 18;
      else if (diff <= 40) score += 4;
      else if (diff > 90) score -= 55;
    }

    if (cand.views > 0) {
      score += Math.min(14, Math.round(Math.log10(cand.views + 1) * 2.2));
    }

    cand._titleMatched = titleMatched;
    return score;
  }

  async function findYouTubeCandidates(meta) {
    const memCached = ytCandidateCache.get(meta.uri);
    if (memCached?.items?.length && Date.now() - (Number(memCached.fetchedAt) || 0) < YT_CANDIDATES_TTL) {
      return memCached.items;
    }
    const idbCached = await idbGetValue(`cand:${meta.uri}`).catch(() => null);
    if (idbCached?.items?.length && Date.now() - (idbCached.at || 0) < YT_CANDIDATES_TTL) {
      ytCandidateCache.set(meta.uri, { items: idbCached.items, fetchedAt: Date.now() });
      return idbCached.items;
    }

    const cleanTitle = cleanTitleForQuery(meta.name);
    const artistsText = (meta.artists || []).slice(0, 2).join(" ");
    const rawQuery = [artistsText, cleanTitle].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    const asciiQuery = rawQuery.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (!rawQuery) return [];

    const runSearch = async (qStr) => {
      const providers = [
        ...PIPED_INSTANCES.map((u) => () => searchPiped(u, qStr)),
        ...INVIDIOUS_INSTANCES.map((u) => () => searchInvidious(u, qStr)),
      ];
      return await Promise.any(
        providers.map(async (fn) => {
          const list = await fn();
          if (!list || !list.length) throw new Error("Empty search result");
          return list;
        })
      );
    };

    const byId = new Map();
    try {
      const winner = await (asciiQuery !== rawQuery
        ? Promise.any([runSearch(rawQuery), runSearch(asciiQuery)])
        : runSearch(rawQuery));
      for (const item of winner || []) {
        if (!byId.has(item.videoId)) byId.set(item.videoId, item);
      }
    } catch {}

    const scored = Array.from(byId.values())
      .map((cand) => {
        const score = scoreYouTubeCandidate(cand, meta);
        return { ...cand, score };
      })
      .sort((a, b) => b.score - a.score);
    const titleMatchedOnly = scored.filter((c) => c._titleMatched !== false);
    const ranked = (titleMatchedOnly.length ? titleMatchedOnly : scored).slice(0, 6);

    if (ranked.length) {
      ytCandidateCache.set(meta.uri, { items: ranked, fetchedAt: Date.now() });
      idbSetValue(`cand:${meta.uri}`, { items: ranked, at: Date.now() });
    }
    return ranked;
  }

  function readRowFiberInfo(row) {
    const targets = [row.firstElementChild, row].filter(Boolean);
    for (const el of targets) {
      const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
      if (!key) continue;
      let node = el[key];
      for (let depth = 0; depth < 12 && node; depth++) {
        const p = node.memoizedProps;
        if (p && typeof p.uri === "string" && isTrackUri(p.uri)) {
          return {
            uri: p.uri,
            isPlayable: typeof p.isPlayable === "boolean" ? p.isPlayable : null,
            contextUri: typeof p.contextUri === "string" ? p.contextUri : null,
            index: typeof p.index === "number" ? p.index : null,
          };
        }
        node = node.return;
      }
    }
    return null;
  }

  function extractDomTrackFallback(row) {
    const titleEl = row.querySelector(
      '.main-trackList-rowMainContentTitle, .main-trackList-rowMainContent > div:first-child, [data-testid="internal-track-link"], [class*="rowTitle"], [class*="standalone-ellipsis"]'
    );
    const artistObjects = Array.from(row.querySelectorAll('a[href^="/artist/"]'))
      .map((a) => {
        const name = a.textContent?.trim();
        const id = a.getAttribute("href")?.split("/").pop();
        return name ? { name, uri: id ? `spotify:artist:${id}` : "" } : null;
      })
      .filter(Boolean);
    const img = row.querySelector("img");
    const addBtn = row.querySelector(
      '.main-trackList-rowAddToPlaylistButton, [data-testid="add-button"], button[aria-checked="true"]'
    );
    const saved =
      addBtn?.getAttribute("aria-checked") === "true"
        ? true
        : addBtn?.getAttribute("aria-checked") === "false"
        ? false
        : undefined;
    return {
      name: titleEl?.textContent?.trim() || "",
      artists: artistObjects.map((a) => a.name),
      artistObjects,
      cover: img?.src || "",
      saved,
    };
  }

  function decorateRow(row) {
    if (!row || !row.closest("main")) return;
    if (row.className?.includes("trackListHeaderRow")) return;

    const marker = row.querySelector(".main-trackList-rowMarker");
    const rowIdxAttr = Number(row.getAttribute("aria-rowindex"));
    if (marker && Number.isFinite(rowIdxAttr) && rowIdxAttr >= 2) {
      marker.dataset.puRowNum = String(rowIdxAttr - 1);
    }

    const fiber = readRowFiberInfo(row);
    const playBtn = row.querySelector("button.main-trackList-rowImagePlayButton");
    const unavailableLabel = playBtn && /unavailable|not available/i.test(playBtn.getAttribute("aria-label") || "");
    const uri = fiber?.uri || row.dataset.puUri;

    if (uri && fiber) {
      const isPlayable = fiber.isPlayable;
      if (typeof isPlayable === "boolean") {
        trackCache.set(uri, {
          isPlayable,
          contextUri: fiber.contextUri,
          index: fiber.index,
        });
      }
      const domMeta = extractDomTrackFallback(row);
      if (domMeta.name || domMeta.artists.length) {
        const prev = metadataCache.get(uri) || {};
        metadataCache.set(uri, {
          ...prev,
          uri,
          name: prev.name || domMeta.name,
          artists: prev.artists?.length ? prev.artists : domMeta.artists,
          artistObjects: prev.artistObjects?.length ? prev.artistObjects : domMeta.artistObjects,
          cover: prev.cover || domMeta.cover,
          saved: typeof prev.saved === "boolean" ? prev.saved : domMeta.saved,
          playable: isPlayable !== null ? isPlayable : prev.playable,
        });
      }
    }

    const isUnplayable = (fiber && fiber.isPlayable === false) || unavailableLabel;
    if (!isUnplayable || !uri) {
      if (row.dataset.puUnplayable) {
        delete row.dataset.puUnplayable;
        delete row.dataset.puUri;
        delete row.dataset.puContext;
        delete row.dataset.puIndex;
        delete row.dataset.puActiveRow;
        delete row.dataset.puPlaying;
      }
      row.querySelector(".pu-row-sign")?.remove();
      return;
    }

    row.dataset.puUnplayable = "true";
    row.dataset.puUri = uri;
    if (fiber?.contextUri) row.dataset.puContext = fiber.contextUri;
    if (fiber && typeof fiber.index === "number") row.dataset.puIndex = String(fiber.index);

    if (playBtn) {
      playBtn.disabled = false;
      playBtn.removeAttribute("disabled");
      playBtn.removeAttribute("aria-disabled");
      const songTitle = metadataCache.get(uri)?.name || "track";
      playBtn.setAttribute("title", `Play ${songTitle}`);
    }

    // Add a clean subtle icon badge in rowSectionEnd (or rowMainContent fallback) so unavailable rows are clearly marked
    if (!row.querySelector(".pu-row-sign")) {
      const endSection = row.querySelector(".main-trackList-rowSectionEnd");
      const mainContent = row.querySelector(".main-trackList-rowMainContent");
      const targetContainer = endSection || mainContent;
      if (targetContainer) {
        const sign = document.createElement("button");
        sign.type = "button";
        sign.className = "pu-unavail-sign pu-row-sign";
        sign.title = "Unavailable on Spotify • Playable via Play Unavailable";
        sign.setAttribute("aria-label", "Play unavailable song");
        sign.innerHTML = ICON_UNAVAIL_SIGN;
        if (endSection) {
          const durEl = endSection.querySelector(".main-trackList-duration");
          if (durEl) endSection.insertBefore(sign, durEl);
          else endSection.insertBefore(sign, endSection.firstChild);
        } else {
          targetContainer.appendChild(sign);
        }
      }
    }
  }

  function getActiveQueueState() {
    if (activeSession) {
      return {
        contextUri: activeSession.contextUri,
        uri: activeSession.meta.uri,
        index: activeSession.index,
      };
    }
    const d = Spicetify?.Player?.data;
    const uri = d?.item?.uri;
    const ctxUri = d?.context?.uri || null;
    if (!uri || !ctxUri || d?.shuffle) return null;
    const idx =
      typeof d?.index?.itemIndex === "number"
        ? d.index.itemIndex
        : lastNativeTrack?.uri === uri && lastNativeTrack?.contextUri === ctxUri
        ? lastNativeTrack.index
        : null;
    return { contextUri: ctxUri, uri, index: idx };
  }

  function findFiberMenuHandlers(rootEl) {
    if (!rootEl) return null;
    const targets = [rootEl, rootEl.firstElementChild].filter(Boolean);
    for (const el of targets) {
      const fk = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
      if (!fk) continue;
      let node = el[fk];
      let menuEl = null;
      let openFn = null;
      for (let d = 0; d < 14 && node; d++) {
        const p = node.memoizedProps;
        if (p?.menu && !menuEl) menuEl = p.menu;
        if (typeof p?.openContextMenu === "function" && !openFn) openFn = p.openContextMenu;
        if (menuEl && openFn) return { menuEl, openFn };
        node = node.return;
      }
    }
    return null;
  }

  let cachedMenuHandlers = null;
  function readQueueTemplateHandlers() {
    const queueRoot = document.querySelector("#Desktop_PanelContainer_Id, .Root__right-sidebar");
    const sampleLi = queueRoot?.querySelector("li:not(.pu-queue-nowplaying):not(.pu-queue-next-item)");
    const found =
      findFiberMenuHandlers(sampleLi) ||
      findFiberMenuHandlers(document.querySelector('main [role="row"][aria-rowindex]:not(.main-trackList-trackListHeaderRow)'));
    if (found) cachedMenuHandlers = found;
    return found || cachedMenuHandlers;
  }

  function openTrackContextMenu(nativeEvent, targetEl, trackMeta) {
    if (!trackMeta?.uri || !isTrackUri(trackMeta.uri)) return false;
    const tpl = readQueueTemplateHandlers();
    if (!tpl || !Spicetify?.React?.cloneElement) return false;

    const existing = trackCache.get(trackMeta.uri) || {};
    if (typeof existing.isPlayable !== "boolean") {
      trackCache.set(trackMeta.uri, {
        ...existing,
        isPlayable: false,
        contextUri: trackMeta.contextUri || existing.contextUri || null,
        index: typeof trackMeta.index === "number" ? trackMeta.index : existing.index ?? null,
      });
    }

    const artists = trackMeta.artistObjects?.length
      ? trackMeta.artistObjects
      : (trackMeta.artists || []).map((name) => ({ name, uri: "" }));

    const clonedMenu = Spicetify.React.cloneElement(tpl.menuEl, {
      uri: trackMeta.uri,
      uid: `pu-${trackMeta.uri.split(":").pop()}`,
      albumUri: trackMeta.albumUri || undefined,
      artists,
      contextUri: trackMeta.contextUri || undefined,
      entityContextUri: trackMeta.contextUri || undefined,
      canSaveToLibrary: true,
      canAddToQueue: true,
    });

    const rect = targetEl.getBoundingClientRect();
    const clientX = nativeEvent?.clientX || Math.round(rect.left + 12);
    const clientY = nativeEvent?.clientY || Math.round(rect.bottom + 4);
    const ev =
      nativeEvent instanceof MouseEvent
        ? nativeEvent
        : new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX, clientY });

    const synthEv = {
      nativeEvent: ev,
      clientX,
      clientY,
      target: targetEl,
      currentTarget: targetEl,
      persist() {},
      preventDefault() {},
      stopPropagation() {},
    };

    try {
      tpl.openFn(synthEv, clonedMenu);
      return true;
    } catch {
      return false;
    }
  }

  function createQueueRowElement(item, isNowPlaying = false, isPlayableNative = false) {
    const li = document.createElement("li");
    li.className = isNowPlaying ? "pu-queue-nowplaying" : "pu-queue-next-item";
    li.dataset.puUri = item.uri;
    if (typeof item.index === "number") li.dataset.puIndex = String(item.index);
    if (isPlayableNative) li.dataset.puPlayable = "true";
    const titleText = item.name || "Unknown Track";
    const signHtml = isPlayableNative
      ? ""
      : `<span class="pu-unavail-sign" title="Unavailable on Spotify • Playable via Play Unavailable">${ICON_UNAVAIL_SIGN}</span>`;
    li.innerHTML = `
      <div class="pu-qn-cover-wrap">
        <img class="pu-qn-cover" alt="" />
        <button type="button" class="pu-qn-cover-btn" aria-label="${isNowPlaying && ytPlaying ? "Pause" : "Play"} ${escapeHtml(titleText)}">${isNowPlaying && ytPlaying ? ICON_PAUSE_SVG : ICON_PLAY_SVG}</button>
      </div>
      <div class="pu-qn-info">
        <div class="pu-qn-title-row">
          <div class="pu-qn-title"></div>
          ${signHtml}
        </div>
        <div class="pu-qn-artist"></div>
      </div>
      <button type="button" class="pu-qn-more" aria-haspopup="menu" aria-label="More options for ${escapeHtml(titleText)}" title="More options">${ICON_MORE_SVG}</button>
    `;
    li.querySelector(".pu-qn-cover").src = item.cover || "";
    li.querySelector(".pu-qn-title").textContent = titleText;
    li.querySelector(".pu-qn-artist").textContent =
      (Array.isArray(item.artists) ? item.artists.join(", ") : "") || "Unknown Artist";
    return li;
  }

  function findListAfterHeading(root, pattern) {
    const headings = Array.from(root.querySelectorAll("h2, h3"));
    const h = headings.find((el) => pattern.test(el.textContent?.trim() || ""));
    if (!h) return null;
    let cur = h;
    while (cur && cur !== root) {
      const siblingUl = cur.nextElementSibling?.tagName === "UL"
        ? cur.nextElementSibling
        : cur.nextElementSibling?.querySelector?.("ul");
      if (siblingUl) return siblingUl;
      const innerUl = cur.parentElement?.querySelector?.("ul");
      if (innerUl && cur.compareDocumentPosition(innerUl) & Node.DOCUMENT_POSITION_FOLLOWING) {
        return innerUl;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  /**
   * Keep Queue "Now playing" and "Next from: ..." accurate, splicing in upcoming unavailable tracks
   * that Spotify normally omits from Next Up.
   */
  function syncQueuePanel() {
    const queueRoot = document.querySelector("#Desktop_PanelContainer_Id, .Root__right-sidebar");
    if (!queueRoot) return;

    isMutatingDom = true;
    try {
      const nowUl = findListAfterHeading(queueRoot, /^now playing$/i);

      // 1. Sync "Now playing"
      if (!activeSession) {
        queueRoot.querySelectorAll(".pu-queue-nowplaying").forEach((el) => el.remove());
        queueRoot.querySelectorAll(".pu-queue-stale-hidden").forEach((el) => {
          el.classList.remove("pu-queue-stale-hidden");
        });
        queueRoot.querySelectorAll(".pu-queue-stale-next").forEach((el) => {
          el.classList.remove("pu-queue-stale-next");
        });
      } else if (nowUl) {
        const nativeNowLi = nowUl.querySelector("li:not(.pu-queue-nowplaying)");
        if (nativeNowLi && nativeNowLi.parentElement) {
          nativeNowLi.classList.add("pu-queue-stale-hidden");
          let mirror = nativeNowLi.parentElement.querySelector(".pu-queue-nowplaying");
          if (!mirror) {
            mirror = createQueueRowElement(activeSession.meta, true);
            nativeNowLi.insertAdjacentElement("afterend", mirror);
          } else {
            mirror.dataset.puUri = activeSession.meta.uri;
            mirror.querySelector(".pu-qn-cover").src = activeSession.meta.cover || "";
            mirror.querySelector(".pu-qn-title").textContent = activeSession.meta.name || "Unknown Track";
            mirror.querySelector(".pu-qn-artist").textContent =
              activeSession.meta.artists?.join(", ") || "Unknown Artist";
            const coverBtn = mirror.querySelector(".pu-qn-cover-btn");
            if (coverBtn) {
              coverBtn.innerHTML = ytPlaying ? ICON_PAUSE_SVG : ICON_PLAY_SVG;
              coverBtn.setAttribute("aria-label", `${ytPlaying ? "Pause" : "Play"} ${activeSession.meta.name || "track"}`);
            }
          }
        }
      }

      // 2. Sync upcoming unavailable songs in "Next from: ..." / "Next up" without tearing down unchanged DOM nodes
      const nextUl = findListAfterHeading(queueRoot, /^next\b/i);
      if (!nextUl) {
        queueRoot.querySelectorAll(".pu-queue-next-item").forEach((el) => el.remove());
        return;
      }

      const qState = getActiveQueueState();
      if (!qState?.contextUri) {
        queueRoot.querySelectorAll(".pu-queue-next-item").forEach((el) => el.remove());
        return;
      }
      const ctx = contextTrackCache.get(qState.contextUri);
      if (!ctx?.items?.length) {
        queueRoot.querySelectorAll(".pu-queue-next-item").forEach((el) => el.remove());
        preloadContext(qState.contextUri);
        return;
      }

      const curPos = resolveCurrentPosition(ctx.items, qState.uri, qState.index);
      if (curPos < 0) {
        queueRoot.querySelectorAll(".pu-queue-next-item").forEach((el) => el.remove());
        return;
      }

      const upcoming = ctx.items.slice(curPos + 1, curPos + 28);
      const nativeNextLis = Array.from(
        nextUl.querySelectorAll("li:not(.pu-queue-next-item):not(.pu-queue-nowplaying)")
      );
      if (!nativeNextLis.length) {
        queueRoot.querySelectorAll(".pu-queue-next-item").forEach((el) => el.remove());
        return;
      }

      const firstPlayableUpcoming = upcoming.find((it) => it.isPlayable !== false);
      const firstPlayableNorm = firstPlayableUpcoming ? normalizeText(firstPlayableUpcoming.name) : "";
      const nativeAligned =
        !activeSession ||
        (firstPlayableNorm &&
          nativeNextLis
            .slice(0, 4)
            .some((li) => normalizeText(li.textContent || "").includes(firstPlayableNorm)));

      const desiredOps = [];
      if (nativeAligned) {
        nativeNextLis.forEach((li) => li.classList.remove("pu-queue-stale-next"));
        let nativeCursor = 0;
        const pendingUnavailable = [];

        for (const item of upcoming) {
          if (item.isPlayable === false) {
            pendingUnavailable.push(item);
            continue;
          }

          const normItemName = normalizeText(item.name);
          let matchIdx = -1;
          for (let j = nativeCursor; j < Math.min(nativeNextLis.length, nativeCursor + 4); j++) {
            const liText = normalizeText(nativeNextLis[j].textContent || "");
            if (normItemName && liText.includes(normItemName)) {
              matchIdx = j;
              break;
            }
          }

          if (matchIdx >= 0) {
            const anchorLi = nativeNextLis[matchIdx];
            const container = anchorLi.parentElement;
            if (container) {
              for (const unavail of pendingUnavailable) {
                desiredOps.push({ item: unavail, parent: container, beforeEl: anchorLi, playableNative: false });
              }
            }
            pendingUnavailable.length = 0;
            nativeCursor = matchIdx + 1;
          }
        }

        if (pendingUnavailable.length && nativeCursor === nativeNextLis.length) {
          const lastParent = nativeNextLis[nativeNextLis.length - 1]?.parentElement || nextUl;
          for (const unavail of pendingUnavailable) {
            desiredOps.push({ item: unavail, parent: lastParent, beforeEl: null, playableNative: false });
          }
        }
      } else {
        const anchorFirst = nativeNextLis[0];
        const container = anchorFirst?.parentElement || nextUl;
        nativeNextLis.forEach((li) => li.classList.add("pu-queue-stale-next"));
        for (const item of upcoming) {
          desiredOps.push({
            item,
            parent: container,
            beforeEl: anchorFirst || null,
            playableNative: item.isPlayable !== false,
          });
        }
      }

      const existingNext = Array.from(queueRoot.querySelectorAll(".pu-queue-next-item"));
      const matchesExisting =
        existingNext.length === desiredOps.length &&
        desiredOps.every((op, i) => {
          const el = existingNext[i];
          if (!el || !el.isConnected) return false;
          if (el.dataset.puUri !== op.item.uri) return false;
          if (el.dataset.puContext !== qState.contextUri) return false;
          if ((el.dataset.puPlayable === "true") !== Boolean(op.playableNative)) return false;
          const idxStr = typeof op.item.index === "number" ? String(op.item.index) : "";
          if ((el.dataset.puIndex || "") !== idxStr) return false;
          if (el.parentElement !== op.parent) return false;
          if (op.beforeEl) {
            return Boolean(el.compareDocumentPosition(op.beforeEl) & Node.DOCUMENT_POSITION_FOLLOWING);
          }
          return true;
        });

      if (matchesExisting) return;

      existingNext.forEach((el) => el.remove());
      for (const op of desiredOps) {
        metadataCache.set(op.item.uri, {
          ...(metadataCache.get(op.item.uri) || {}),
          uri: op.item.uri,
          name: op.item.name,
          artists: op.item.artists,
          artistObjects: op.item.artistObjects,
          albumUri: op.item.albumUri,
          durationMs: op.item.durationMs,
          cover: op.item.cover,
          playable: op.playableNative,
        });
        const itemEl = createQueueRowElement(op.item, false, op.playableNative);
        itemEl.dataset.puContext = qState.contextUri;
        if (op.beforeEl) op.parent.insertBefore(itemEl, op.beforeEl);
        else op.parent.appendChild(itemEl);
      }
    } catch {} finally {
      setTimeout(() => {
        isMutatingDom = false;
      }, 20);
    }
  }

  function scanVisibleRows() {
    const rows = document.querySelectorAll('main [role="row"][aria-rowindex]');
    for (const row of rows) {
      decorateRow(row);
    }
    refreshRowActiveStates();
    syncQueuePanel();
  }

  function refreshRowActiveStates() {
    const activeUri = activeSession?.meta?.uri || "";
    const activeIdx = typeof activeSession?.index === "number" ? String(activeSession.index) : null;
    const rows = document.querySelectorAll('main [role="row"][data-pu-unplayable="true"]');
    for (const row of rows) {
      const sameUri = Boolean(activeUri && row.dataset.puUri === activeUri);
      const sameIdx = !activeIdx || !row.dataset.puIndex || row.dataset.puIndex === activeIdx;
      const isActive = sameUri && sameIdx;
      if (isActive) {
        row.dataset.puActiveRow = "true";
        row.dataset.puPlaying = ytPlaying ? "true" : "false";
      } else {
        delete row.dataset.puActiveRow;
        delete row.dataset.puPlaying;
      }
    }
    refreshActionBarPlayState();
  }

  function refreshActionBarPlayState() {
    const wraps = document.querySelectorAll(CONTEXT_PLAY_WRAP_SELECTOR);
    if (!wraps.length) return;
    const ctxUri = getRouteContextUri();
    const first = ctxUri ? ensureActionBarContext(ctxUri) : undefined;
    const sessionSameCtx = Boolean(activeSession && ctxUri && activeSession.contextUri === ctxUri);
    let needsExtension = Boolean(first && isItemUnplayable(first));
    if (!needsExtension && ctxUri) {
      const rows = document.querySelectorAll(
        'main [role="row"][aria-rowindex]:not(.main-trackList-trackListHeaderRow)'
      );
      needsExtension =
        rows.length > 0 && Array.from(rows).every((r) => r.dataset.puUnplayable === "true");
    }

    const pd = Spicetify?.Player?.data;
    const nativeSameCtx = Boolean(ctxUri && pd?.context?.uri === ctxUri && pd?.item?.uri);
    const nativeSamePlaying = nativeSameCtx && pd?.isPaused === false;
    const isPlayingNow = (sessionSameCtx && ytPlaying) || nativeSamePlaying;

    for (const wrap of wraps) {
      if (!needsExtension && !sessionSameCtx) {
        const staleBtn = wrap.querySelector("button");
        if (staleBtn && wrap.dataset.puWasDisabled === "true") staleBtn.disabled = true;
        delete wrap.dataset.puWasDisabled;
        delete wrap.dataset.puActionPlay;
        delete wrap.dataset.puActionPlaying;
        continue;
      }

      wrap.dataset.puActionPlay = "true";
      if (isPlayingNow) wrap.dataset.puActionPlaying = "true";
      else delete wrap.dataset.puActionPlaying;

      const btn = wrap.querySelector("button");
      if (!btn) continue;
      // Spotify renders a lock for fully-unavailable contexts and marks the
      // control disabled, which suppresses clicks. Re-enable it so the context
      // Play button can hand off to Play Unavailable.
      if (btn.disabled) {
        wrap.dataset.puWasDisabled = "true";
        btn.disabled = false;
      }
      btn.removeAttribute("aria-disabled");
      btn.setAttribute(
        "title",
        isPlayingNow
          ? "Pause"
          : `Play ${(nativeSameCtx && pd?.item?.name) || first?.name || "unavailable track"}`
      );
    }
  }

  function postYtCommand(func, args = []) {
    if (!ytFrame?.contentWindow) return;
    try {
      ytFrame.contentWindow.postMessage(
        JSON.stringify({ event: "command", func, args }),
        "*"
      );
    } catch {}
  }

  function refreshSpotifyNormSettings() {
    if (Date.now() - lastNormFetchAt < 8000) return;
    lastNormFetchAt = Date.now();
    try {
      const q = Spicetify?.Platform?.SettingsAPI?.quality;
      if (q?.normalizeVolume?.getValue) {
        void q.normalizeVolume.getValue().then((v) => {
          spotifyNormEnabled = Boolean(v);
        }).catch(() => {});
      }
      if (q?.volumeLevel?.getValue) {
        void q.volumeLevel.getValue().then((lvl) => {
          if (typeof lvl === "number" && Number.isFinite(lvl)) spotifyNormLevel = lvl;
        }).catch(() => {});
      }
    } catch {}
  }

  function computeMatchedYtVolume(rawSpotifyFraction) {
    const v = Math.min(1, Math.max(0, Number(rawSpotifyFraction) || 0));
    if (v <= 0) return 0;
    const normFactor = !spotifyNormEnabled
      ? 0.92
      : spotifyNormLevel === 0
      ? 0.54
      : spotifyNormLevel === 2
      ? 0.88
      : 0.72;
    return Math.max(1, Math.min(100, Math.round(Math.pow(v, 1.55) * 100 * normFactor)));
  }

  function computeMatchedAudioGain(rawSpotifyFraction) {
    const v = Math.min(1, Math.max(0, Number(rawSpotifyFraction) || 0));
    if (v <= 0) return 0;
    const normFactor = !spotifyNormEnabled
      ? 0.9
      : spotifyNormLevel === 0
      ? 0.36
      : spotifyNormLevel === 2
      ? 0.72
      : 0.5;
    let gain = Math.pow(v, 2.05) * normFactor;
    if (spotifyNormEnabled && typeof currentLoudnessDb === "number" && Number.isFinite(currentLoudnessDb)) {
      const targetRelDb = spotifyNormLevel === 0 ? -9 : spotifyNormLevel === 2 ? 3 : 0;
      const trackAdj = Math.pow(10, (targetRelDb - currentLoudnessDb) / 20);
      gain *= Math.min(1.35, Math.max(0.35, trackAdj));
    }
    return Math.min(1, Math.max(0.005, gain));
  }

  function syncSpotifyVolumeToYt(force = false) {
    if (!activeSession || (playbackMode === "none" && !ytFrame && !audioEl)) return;
    refreshSpotifyNormSettings();
    let rawFrac = 0.54;
    let muted = false;
    try {
      const v = Spicetify?.Player?.getVolume?.();
      if (typeof v === "number" && Number.isFinite(v)) rawFrac = v;
      muted = Boolean(Spicetify?.Player?.getMute?.());
    } catch {}

    if (playbackMode === "audio" && audioEl) {
      const gain = computeMatchedAudioGain(rawFrac);
      const isMutedNow = muted || rawFrac <= 0;
      if (force || isMutedNow !== lastMuted || Math.abs(gain - audioEl.volume) > 0.005) {
        lastMuted = isMutedNow;
        lastVolume = Math.round(gain * 100);
        audioEl.muted = isMutedNow;
        audioEl.volume = gain;
      }
      return;
    }

    if (!ytFrame) return;
    if (!ytMainConfirmed) {
      // Hold the mute gate until the real video is confirmed; this is what
      // keeps pre-roll ads silent.
      postYtCommand("mute");
      return;
    }
    const vol = computeMatchedYtVolume(rawFrac);
    if (adShieldMuted) {
      postYtCommand("mute");
      return;
    }
    if (force || muted !== lastMuted) {
      lastMuted = muted;
      postYtCommand(muted || vol === 0 ? "mute" : "unMute");
    }
    if (force || vol !== lastVolume) {
      lastVolume = vol;
      postYtCommand("setVolume", [vol]);
    }
  }

  function renderArtistLinks(container, meta) {
    const objs = meta.artistObjects?.length
      ? meta.artistObjects
      : (meta.artists || []).map((name) => ({ name, uri: "" }));
    if (!objs.length) {
      container.textContent = "Unknown Artist";
      return;
    }
    container.innerHTML = objs
      .map((a) => {
        if (a.uri?.startsWith("spotify:artist:")) {
          const id = a.uri.split(":").pop();
          return `<a href="/artist/${escapeHtml(id)}" data-pu-artist="${escapeHtml(id)}">${escapeHtml(a.name)}</a>`;
        }
        return `<span>${escapeHtml(a.name)}</span>`;
      })
      .join(", ");
  }

  function updateSaveButtonUi(saved) {
    if (!barMirrors) return;
    barMirrors.saveBtn.innerHTML = saved ? ICON_SAVED_SVG : ICON_UNSAVED_SVG;
    barMirrors.saveBtn.setAttribute("aria-checked", saved ? "true" : "false");
    barMirrors.saveBtn.setAttribute("title", saved ? "Remove from Liked Songs" : "Save to Liked Songs");
  }

  function ensurePlaybarMirrors() {
    const bar = document.querySelector('[data-testid="now-playing-bar"]');
    if (!bar) return null;

    const leftSlot = bar.querySelector(".main-nowPlayingBar-left");
    const genControls = bar.querySelector('[data-testid="general-controls"]');
    const playPauseNative = bar.querySelector('[data-testid="control-button-playpause"]');
    const posNative = bar.querySelector('[data-testid="playback-position"]:not(.pu-mirror-pos)');
    const durNative = bar.querySelector('[data-testid="playback-duration"]:not(.pu-mirror-dur)');
    const progWrap = bar.querySelector('[data-testid="playback-progressbar"]');

    if (!leftSlot || !genControls || !playPauseNative || !posNative || !durNative || !progWrap) {
      return null;
    }

    if (
      barMirrors &&
      leftSlot.contains(barMirrors.leftRoot) &&
      genControls.contains(barMirrors.playBtn) &&
      progWrap.contains(barMirrors.progBar)
    ) {
      return barMirrors;
    }

    barMirrors?.leftRoot?.remove();
    barMirrors?.playBtn?.remove();
    barMirrors?.posEl?.remove();
    barMirrors?.durEl?.remove();
    barMirrors?.progBar?.remove();

    const leftRoot = document.createElement("div");
    leftRoot.className = "pu-mirror-left";
    leftRoot.innerHTML = `
      <img class="pu-ml-cover" alt="" />
      <div class="pu-ml-info">
        <div class="pu-ml-title-row">
          <a class="pu-ml-title" href="#"></a>
          <span class="pu-unavail-sign" title="Unavailable on Spotify • Playing via Play Unavailable">${ICON_UNAVAIL_SIGN}</span>
          <button type="button" class="pu-ml-save-btn" aria-label="Save to Liked Songs">${ICON_UNSAVED_SVG}</button>
        </div>
        <div class="pu-ml-artists"></div>
      </div>
    `;
    leftSlot.appendChild(leftRoot);

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "pu-mirror-play";
    playBtn.setAttribute("aria-label", "Play");
    playBtn.innerHTML = ICON_PLAY_SVG;
    playPauseNative.insertAdjacentElement("afterend", playBtn);

    const posEl = document.createElement("div");
    posEl.className = "pu-mirror-pos";
    posEl.textContent = "0:00";
    posNative.insertAdjacentElement("afterend", posEl);

    const durEl = document.createElement("div");
    durEl.className = "pu-mirror-dur";
    durEl.textContent = "0:00";
    durNative.insertAdjacentElement("afterend", durEl);

    const progBar = document.createElement("div");
    progBar.className = "pu-mirror-bar";
    progBar.setAttribute("role", "slider");
    progBar.setAttribute("aria-label", "Change progress");
    progBar.innerHTML = `<div class="pu-mb-track"><div class="pu-mb-fill"><div class="pu-mb-thumb"></div></div></div>`;
    progWrap.appendChild(progBar);

    const coverEl = leftRoot.querySelector(".pu-ml-cover");
    const titleEl = leftRoot.querySelector(".pu-ml-title");
    const artistsEl = leftRoot.querySelector(".pu-ml-artists");
    const saveBtn = leftRoot.querySelector(".pu-ml-save-btn");

    const openTrackEntity = (e) => {
      e.preventDefault();
      const albumUri = activeSession?.meta?.albumUri;
      const trackUri = activeSession?.meta?.uri;
      if (albumUri?.startsWith("spotify:album:")) {
        Spicetify?.Platform?.History?.push?.(`/album/${albumUri.split(":").pop()}`);
      } else if (trackUri) {
        Spicetify?.Platform?.History?.push?.(`/track/${trackUri.split(":").pop()}`);
      }
    };

    coverEl.addEventListener("click", openTrackEntity);
    titleEl.addEventListener("click", openTrackEntity);

    artistsEl.addEventListener("click", (e) => {
      const a = e.target?.closest?.("a[data-pu-artist]");
      if (!a) return;
      e.preventDefault();
      Spicetify?.Platform?.History?.push?.(`/artist/${a.dataset.puArtist}`);
    });

    saveBtn.addEventListener("click", async () => {
      const uri = activeSession?.meta?.uri;
      if (!uri || !Spicetify?.Platform?.LibraryAPI) return;
      const nextSaved = !activeSession.meta.saved;
      activeSession.meta.saved = nextSaved;
      updateSaveButtonUi(nextSaved);
      try {
        if (nextSaved) await Spicetify.Platform.LibraryAPI.add({ uris: [uri] });
        else await Spicetify.Platform.LibraryAPI.remove({ uris: [uri] });
      } catch {}
    });

    playBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      togglePlayPause();
    });

    const progFill = progBar.querySelector(".pu-mb-fill");
    const seekFromPointer = (clientX) => {
      if (!ytDuration) return;
      const rect = progBar.getBoundingClientRect();
      if (!rect.width) return;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const targetSec = ratio * ytDuration;
      seekLockUntil = Date.now() + 950;
      ytCurrentTime = targetSec;
      lastClockBaseSec = targetSec;
      lastClockBaseAt = Date.now();
      lastProgressAdvanceAt = Date.now();
      updateProgressUi();
      if (playbackMode === "audio" && audioEl && audioEl.src) {
        if (audioStream && seekChunkedAudio(targetSec)) {
          // Chunked engine restarts at the nearest cluster when needed.
        } else {
          try {
            if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
              audioEl.currentTime = Math.min(audioEl.duration, targetSec);
            } else {
              pendingStartSec = targetSec;
            }
          } catch {
            pendingStartSec = targetSec;
          }
        }
      } else if (!ytFrame && activeSession?.candidates?.length) {
        pendingStartSec = targetSec;
      } else if (ytReady) {
        postYtCommand("seekTo", [targetSec, true]);
      } else {
        pendingStartSec = targetSec;
      }
      persistLastSession(true);
    };

    progBar.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      isSeeking = true;
      seekFromPointer(e.clientX);
      const onMove = (ev) => seekFromPointer(ev.clientX);
      const onUp = () => {
        isSeeking = false;
        seekLockUntil = Date.now() + 950;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        if (playbackMode === "audio" && audioStream) {
          seekChunkedAudio(ytCurrentTime);
        }
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });

    barMirrors = {
      leftRoot,
      cover: coverEl,
      title: titleEl,
      artists: artistsEl,
      saveBtn,
      playBtn,
      posEl,
      durEl,
      progBar,
      progFill,
    };
    return barMirrors;
  }

  function ensureYtHost() {
    if (ytHost && document.body.contains(ytHost)) return ytHost;
    ytHost = document.createElement("div");
    ytHost.className = "pu-yt-host";
    document.body.appendChild(ytHost);
    return ytHost;
  }

  function updateProgressUi() {
    if (!barMirrors) return;
    barMirrors.posEl.textContent = formatSeconds(ytCurrentTime);
    barMirrors.durEl.textContent = formatSeconds(ytDuration);
    const pct = ytDuration > 0 ? Math.min(100, Math.max(0, (ytCurrentTime / ytDuration) * 100)) : 0;
    barMirrors.progFill.style.width = `${pct.toFixed(2)}%`;
  }

  function updatePlayButtonUi() {
    if (!barMirrors) return;
    barMirrors.playBtn.innerHTML = ytPlaying ? ICON_PAUSE_SVG : ICON_PLAY_SVG;
    barMirrors.playBtn.setAttribute("aria-label", ytPlaying ? "Pause" : "Play");
    const qNowBtn = document.querySelector(".pu-queue-nowplaying .pu-qn-cover-btn");
    if (qNowBtn) {
      qNowBtn.innerHTML = ytPlaying ? ICON_PAUSE_SVG : ICON_PLAY_SVG;
      qNowBtn.setAttribute("aria-label", `${ytPlaying ? "Pause" : "Play"} ${activeSession?.meta?.name || "track"}`);
    }
  }

  let _puDbPromise = null;
  function getSessionDb() {
    if (_puDbPromise) return _puDbPromise;
    _puDbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open("play-unavailable-db", 2);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("state")) db.createObjectStore("state");
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return _puDbPromise;
  }

  function idbSetValue(key, value) {
    void getSessionDb().then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction("state", "readwrite");
        tx.objectStore("state").put(value, key);
      } catch {}
    });
  }

  async function idbGetValue(key) {
    const db = await getSessionDb();
    if (!db) return null;
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction("state", "readonly");
        const req = tx.objectStore("state").get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  function idbWriteLastSession(payload) {
    idbSetValue(STORAGE_LAST_SESSION, payload);
  }

  function idbClearLastSession() {
    void getSessionDb().then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction("state", "readwrite");
        tx.objectStore("state").delete(STORAGE_LAST_SESSION);
      } catch {}
    });
  }

  async function idbReadLastSession() {
    return await idbGetValue(STORAGE_LAST_SESSION);
  }

  function persistLastSession(force = false) {
    if (!activeSession?.meta?.uri) return;
    const now = Date.now();
    if (!force && now - lastPersistAt < 1200) return;
    lastPersistAt = now;
    const payload = {
      meta: activeSession.meta,
      contextUri: activeSession.contextUri || null,
      index: typeof activeSession.index === "number" ? activeSession.index : null,
      currentTime: Math.max(0, Math.floor(ytCurrentTime || 0)),
      duration: Math.max(0, Math.round(ytDuration || (activeSession.meta.durationMs || 0) / 1000)),
      candidates: (activeSession.candidates || []).slice(0, 6),
      candIndex: activeSession.candIndex || 0,
      savedAt: now,
    };
    try {
      localStorage.setItem(STORAGE_LAST_SESSION, JSON.stringify(payload));
    } catch {}
    idbWriteLastSession(payload);
  }

  function clearLastSession() {
    try {
      localStorage.removeItem(STORAGE_LAST_SESSION);
    } catch {}
    idbClearLastSession();
  }

  function clearPlaybackTimers() {
    clearInterval(listenPollTimer);
    listenPollTimer = null;
    clearInterval(progressTickTimer);
    progressTickTimer = null;
    clearTimeout(errorFallbackTimer);
    errorFallbackTimer = null;
    clearTimeout(adShieldTimer);
    adShieldTimer = null;
    clearTimeout(audioResolveTimer);
    audioResolveTimer = null;
    clearInterval(volumeSyncTimer);
    volumeSyncTimer = null;
  }

  function teardownEngines() {
    clearPlaybackTimers();
    resetAudioStream();
    audioLoadSeq++;
    adShieldMuted = false;
    adPlaying = false;
    currentLoudnessDb = null;
    playbackMode = "none";
    if (audioEl) {
      try {
        audioEl.pause();
        audioEl.removeAttribute("src");
        audioEl.load();
      } catch {}
    }
    if (ytFrame) {
      ytFrame.remove();
      ytFrame = null;
    }
    ytReady = false;
    lastYtState = -1;
  }

  function hasActiveEngine() {
    return (
      (playbackMode === "audio" && Boolean(audioEl?.src)) ||
      (playbackMode === "iframe" && Boolean(ytFrame))
    );
  }

  function stopPlayback(clearSaved = true) {
    teardownEngines();
    ytPlaying = false;
    userPaused = false;
    ytCurrentTime = 0;
    ytDuration = 0;
    lastClockBaseSec = 0;
    lastClockBaseAt = 0;
    lastProgressAdvanceAt = 0;
    pendingStartSec = 0;
    activeSession = null;
    if (clearSaved) clearLastSession();
    document.body.classList.remove("pu-active-bar");
    refreshRowActiveStates();
    syncQueuePanel();
  }

  function pauseNativeSpotify() {
    try {
      if (Spicetify?.Player?.isPlaying?.()) {
        Spicetify.Player.pause();
      }
    } catch {}
  }

  function handlePlaybackEnded() {
    if (!activeSession) return;
    const repeatMode = Number(Spicetify?.Player?.getRepeat?.()) || 0;
    debugLog("ended", { repeatMode, playbackMode, hasStream: Boolean(audioStream?.info), t: ytCurrentTime });
    if (repeatMode === 2) {
      ytCurrentTime = 0;
      lastClockBaseSec = 0;
      lastClockBaseAt = Date.now();
      lastProgressAdvanceAt = Date.now();
      ytPlaying = true;
      userPaused = false;
      updateProgressUi();
      updatePlayButtonUi();
      if (playbackMode === "audio" && audioStream?.info) {
        const info = audioStream.info;
        const seq = ++audioLoadSeq;
        seekLockUntil = Date.now() + 6500;
        void startChunkedAudio(info, 0, seq).catch(() => {
          if (seq !== audioLoadSeq || !activeSession) return;
          failAudioStream("Repeat failed");
        });
      } else if (playbackMode === "audio" && audioEl) {
        audioEl.currentTime = 0;
        void audioEl.play().catch(() => {});
      } else {
        postYtCommand("seekTo", [0, true]);
        postYtCommand("playVideo");
      }
      return;
    }
    void stepContextTrack(1, true);
  }

  function togglePlayPause() {
    if (!activeSession) return;
    if (ytPlaying) {
      userPaused = true;
      ytPlaying = false;
      updatePlayButtonUi();
      refreshRowActiveStates();
      if (playbackMode === "audio" && audioEl) {
        audioEl.pause();
      } else {
        postYtCommand("pauseVideo");
      }
      persistLastSession(true);
    } else {
      pauseNativeSpotify();
      userPaused = false;
      ytPlaying = true;
      lastProgressAdvanceAt = Date.now();
      updatePlayButtonUi();
      refreshRowActiveStates();
      if (!hasActiveEngine()) {
        pendingStartSec = ytCurrentTime || pendingStartSec || 0;
        if (activeSession.candidates?.length) {
          const cand =
            activeSession.candidates[activeSession.candIndex] || activeSession.candidates[0];
          if (cand) loadYouTubeCandidate(cand);
        } else {
          void findYouTubeCandidates(activeSession.meta).then((cands) => {
            if (!activeSession || hasActiveEngine()) return;
            activeSession.candidates = cands || [];
            activeSession.candIndex = 0;
            if (activeSession.candidates.length) {
              loadYouTubeCandidate(activeSession.candidates[0]);
            }
          });
        }
      } else if (playbackMode === "audio" && audioEl) {
        void audioEl.play().catch(() => {});
      } else {
        postYtCommand("playVideo");
      }
      persistLastSession(true);
    }
  }

  function startProgressWatchdog() {
    clearInterval(progressTickTimer);
    progressTickTimer = setInterval(() => {
      if (!activeSession) return;
      const now = Date.now();

      if (playbackMode === "audio" && audioEl) {
        if (ytPlaying && !audioEl.paused && !isSeeking && now >= seekLockUntil) {
          if (Number.isFinite(audioEl.currentTime)) {
            ytCurrentTime = audioEl.currentTime;
            updateProgressUi();
            persistLastSession(false);
          }
        }
        if (!ytPlaying) return;
        const curCand = activeSession.candidates?.[activeSession.candIndex];
        const idleSinceLoad = now - loadStartedAt;
        const idleSinceAdvance = now - Math.max(loadStartedAt, lastProgressAdvanceAt);
        // Give the chunked engine time to fetch its init segment (or a seek
        // window) before declaring it stalled; once it has started, 4-5 s is
        // a real stall.
        const startupGrace = audioStream && !audioStream.started ? 12000 : 4000;
        if (
          (!ytReady && idleSinceLoad > startupGrace) ||
          (idleSinceAdvance > Math.max(startupGrace, 5000) && !isSeeking)
        ) {
          if (curCand) {
            if (curCand.videoId) {
              directAudioFailures.set(curCand.videoId, Date.now() + 10 * 60 * 1000);
            }
            loadNoCookieIframe(curCand, Math.floor(ytCurrentTime || pendingStartSec || 0));
          }
        }
        return;
      }

      if (ytPlaying && ytReady && lastYtState === 1 && !adShieldMuted && !isSeeking && now >= seekLockUntil) {
        const drift = Math.min(1.25, Math.max(0, (now - lastClockBaseAt) / 1000));
        const est = ytDuration > 0 ? Math.min(ytDuration, lastClockBaseSec + drift) : lastClockBaseSec + drift;
        if (est > ytCurrentTime + 0.08) {
          ytCurrentTime = est;
          updateProgressUi();
        }
        persistLastSession(false);
      }

      if (!ytPlaying || !ytFrame) return;

      const curCand = activeSession.candidates?.[activeSession.candIndex];
      const idleSinceLoad = now - loadStartedAt;
      const idleSinceAdvance = now - Math.max(loadStartedAt, lastProgressAdvanceAt);

      if (!ytReady && idleSinceLoad > 9500) {
        if (curCand?.videoId) failedVideoIds.add(curCand.videoId);
        switchCandidate(1);
        return;
      }

      // A ready player that never confirms the real video is almost always
      // sitting on a long ad. Ride it out muted, but do not wait forever.
      if (!ytMainConfirmed && ytReady && now - unconfirmedSince > UNCONFIRMED_MAX_MS) {
        if (curCand?.videoId) failedVideoIds.add(curCand.videoId);
        switchCandidate(1);
        return;
      }

      if (ytReady && lastYtState === -1 && idleSinceLoad > 1200 && idleSinceLoad < 2200) {
        postYtCommand("playVideo");
      }

      if (ytReady && !adShieldMuted && idleSinceAdvance > 9500 && !isSeeking) {
        if (curCand?.videoId) failedVideoIds.add(curCand.videoId);
        switchCandidate(1);
      }
    }, 250);
  }

  function loadDirectAudioCache() {
    try {
      const raw = sessionStorage.getItem(STORAGE_DIRECT_AUDIO);
      if (!raw) return;
      const items = JSON.parse(raw);
      if (!Array.isArray(items)) return;
      const now = Date.now();
      for (const entry of items) {
        if (!Array.isArray(entry) || entry.length !== 2) continue;
        const [videoId, info] = entry;
        if (!videoId || !info?.url) continue;
        if (!(now - Number(info.fetchedAt) < DIRECT_AUDIO_TTL)) continue;
        directAudioCache.set(videoId, info);
      }
    } catch {}
  }

  function saveDirectAudioCache() {
    try {
      const now = Date.now();
      const items = [];
      for (const [videoId, info] of directAudioCache) {
        if (info?.url && now - Number(info.fetchedAt) < DIRECT_AUDIO_TTL) {
          items.push([videoId, info]);
        }
      }
      sessionStorage.setItem(STORAGE_DIRECT_AUDIO, JSON.stringify(items.slice(-30)));
      debugLog("cache saved", { items: items.length, bytes: JSON.stringify(items).length });
    } catch (error) {
      debugLog("cache save failed", { error: String(error) });
    }
  }

  async function resolveDirectAudioStream(videoId) {
    const cached = directAudioCache.get(videoId);
    debugLog("resolve", { videoId, cached: Boolean(cached), map: directAudioCache.size });
    if (cached && Date.now() - cached.fetchedAt < DIRECT_AUDIO_TTL) {
      return cached;
    }
    const failedUntil = directAudioFailures.get(videoId) || 0;
    if (Date.now() < failedUntil) return null;

    const tryInstance = async (baseUrl) => {
      // local=true returns proxied stream URLs on the instance host. Those are
      // CORS/first-byte friendly, support range requests, and avoid the
      // googlevideo IP-mismatch 403s that made direct audio flaky.
      let data = null;
      let lastError = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          data = await fetchJsonWithTimeout(
            `${baseUrl}/api/v1/videos/${encodeURIComponent(videoId)}?local=true`,
            8000
          );
          break;
        } catch (error) {
          lastError = error;
          if (attempt === 0) await new Promise((r) => setTimeout(r, 500));
        }
      }
      if (!data) throw lastError || new Error("No video data");

      const fmts = Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : [];
      const audios = fmts
        .filter((f) => f?.url && /audio\//i.test(String(f.type || f.mimeType || "")))
        .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
      const opus = audios.filter((f) => /webm|opus/i.test(String(f.type || f.mimeType || "")));
      const picked = opus.find((f) => String(f.itag) === "251") || opus[0] || null;
      if (!picked?.url) throw new Error("No audio stream");
      return {
        url: picked.url,
        mime: String(picked.type || picked.mimeType || ""),
        duration: Number(data?.lengthSeconds) || 0,
        loudnessDb: typeof data?.loudnessDb === "number" ? data.loudnessDb : null,
        bitrate: Number(picked.bitrate) || 0,
        contentLength: Number(picked.contentLength) || 0,
        fetchedAt: Date.now(),
      };
    };

    try {
      const res = await Promise.any(INVIDIOUS_INSTANCES.map((inst) => tryInstance(inst)));
      directAudioCache.set(videoId, res);
      saveDirectAudioCache();
      return res;
    } catch {
      directAudioFailures.set(videoId, Date.now() + DIRECT_AUDIO_FAIL_TTL);
      return null;
    }
  }

  function readEbmlVint(u8, pos) {
    if (pos < 0 || pos >= u8.length) return null;
    const first = u8[pos];
    if (!first) return null;
    let len = 1;
    let mask = 0x80;
    while (len <= 8 && !(first & mask)) {
      len++;
      mask >>= 1;
    }
    if (len > 8 || pos + len > u8.length) return null;
    let value = first & (mask - 1);
    for (let i = 1; i < len; i++) value = value * 256 + u8[pos + i];
    return { value, len };
  }

  function findWebmClusters(buffer, baseOffset = 0) {
    const u8 = new Uint8Array(buffer);
    const clusters = [];
    for (let i = 0; i + 8 < u8.length; i++) {
      if (u8[i] !== 0x1f || u8[i + 1] !== 0x43 || u8[i + 2] !== 0xb6 || u8[i + 3] !== 0x75) {
        continue;
      }
      const size = readEbmlVint(u8, i + 4);
      if (!size) continue;
      let pos = i + 4 + size.len;
      let timeMs = null;
      const scanEnd = Math.min(u8.length - 2, pos + 64);
      for (let k = pos; k < scanEnd; k++) {
        if (u8[k] !== 0xe7) continue;
        const ts = readEbmlVint(u8, k + 1);
        if (!ts || ts.len > 4 || ts.value < 1 || ts.value > 8) continue;
        const end = k + 1 + ts.len + ts.value;
        if (end > u8.length) continue;
        let value = 0;
        for (let j = 0; j < ts.value; j++) value = value * 256 + u8[k + 1 + ts.len + j];
        if (value >= 0 && value < 24 * 60 * 60 * 1000) {
          timeMs = value;
          break;
        }
      }
      clusters.push({ offset: baseOffset + i, timeMs });
    }
    return clusters;
  }

  async function fetchAudioRange(url, start, end, signal) {
    // A stalled proxy connection must not freeze the pump forever. Combine
    // the caller's abort signal with a generous per-request timeout.
    let reqSignal = signal;
    if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) {
      const timeout = AbortSignal.timeout(15000);
      reqSignal =
        signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : signal || timeout;
    }
    const res = await fetch(url, {
      headers: { Range: `bytes=${start}-${end}` },
      signal: reqSignal,
    });
    if (res.status === 416) {
      return { buffer: new ArrayBuffer(0), status: res.status, eof: true };
    }
    // Some proxies ignore Range and return the whole file; appending that
    // after earlier chunks would corrupt the stream.
    if (res.status === 200 && start > 0) throw new Error("Range request ignored");
    if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`);
    const buffer = await res.arrayBuffer();
    return {
      buffer,
      status: res.status,
      eof: res.status === 200 || buffer.byteLength < end - start + 1,
    };
  }

  function appendAudioBuffer(sb, buffer) {
    return new Promise((resolve, reject) => {
      let timer = null;
      const done = () => {
        cleanup();
        resolve();
      };
      const fail = () => {
        cleanup();
        reject(new Error("SourceBuffer append failed"));
      };
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        sb.removeEventListener("updateend", done);
        sb.removeEventListener("error", fail);
      };
      sb.addEventListener("updateend", done);
      sb.addEventListener("error", fail);
      // If the buffer was detached (e.g. replaced by a new MediaSource) it may
      // never fire updateend; don't leave the pump awaiting forever.
      timer = setTimeout(() => {
        cleanup();
        reject(new Error("SourceBuffer append timed out"));
      }, 10000);
      try {
        sb.appendBuffer(buffer);
      } catch (error) {
        cleanup();
        reject(error);
      }
    });
  }

  function resetAudioStream() {
    const stream = audioStream;
    audioStream = null;
    if (!stream) return;
    stream.aborted = true;
    try {
      stream.ctrl?.abort();
    } catch {}
    if (stream.objectUrl) {
      const url = stream.objectUrl;
      // Delay revocation so a late error event from the old source cannot
      // tear down the stream that just replaced it.
      setTimeout(() => {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      }, 2000);
    }
  }

  function failAudioStream(reason) {
    debugLog("fail", { reason, playbackMode, t: ytCurrentTime, hasSession: Boolean(activeSession) });
    if (!activeSession || playbackMode !== "audio") return;
    const cand = activeSession.candidates?.[activeSession.candIndex];
    const at = Math.floor(ytCurrentTime || pendingStartSec || 0);
    // "No seek cluster" is a structural limitation of the file, not a broken
    // stream: keep the cached stream so later seeks can still use the engine.
    if (cand?.videoId && reason !== "No seek cluster") {
      directAudioFailures.set(cand.videoId, Date.now() + 10 * 60 * 1000);
      directAudioCache.delete(cand.videoId);
      saveDirectAudioCache();
    }
    resetAudioStream();
    if (cand) {
      loadNoCookieIframe(cand, at);
    } else {
      switchCandidate(1);
    }
  }

  async function pumpAudioChunks(stream, seq) {
    const sb = stream.sb;
    let failures = 0;
    while (!stream.aborted && seq === audioLoadSeq && activeSession) {
      if (stream.total > 0 && stream.offset >= stream.total) break;

      // Keep roughly AUDIO_BUFFER_AHEAD_SEC buffered ahead of playback. The
      // proxy delivers ~30 KB/s; this leaves a wide margin against jitter.
      if (sb.buffered.length && audioEl) {
        const ct = audioEl.currentTime || 0;
        let end = 0;
        for (let i = 0; i < sb.buffered.length; i++) {
          if (sb.buffered.start(i) <= ct + 1 && sb.buffered.end(i) >= ct - 1) {
            end = sb.buffered.end(i);
            break;
          }
        }
        if (!end) end = sb.buffered.end(sb.buffered.length - 1);
        if (end - ct > AUDIO_BUFFER_AHEAD_SEC) {
          await new Promise((r) => setTimeout(r, 1000));
          continue;
        }
      }

      const start = stream.offset;
      const end =
        stream.total > 0
          ? Math.min(stream.total - 1, start + AUDIO_CHUNK_SIZE - 1)
          : start + AUDIO_CHUNK_SIZE - 1;
      let res;
      try {
        res = await fetchAudioRange(stream.url, start, end, stream.ctrl.signal);
      } catch (error) {
        if (stream.aborted || seq !== audioLoadSeq) return;
        failures++;
        if (failures >= 3) {
          failAudioStream("Audio stream stalled");
          return;
        }
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      if (stream.aborted || seq !== audioLoadSeq) return;
      failures = 0;
      if (!res.buffer.byteLength) break;
      try {
        await appendAudioBuffer(sb, res.buffer);
      } catch (error) {
        if (stream.aborted || seq !== audioLoadSeq) return;
        failAudioStream("Audio buffer rejected");
        return;
      }
      stream.offset += res.buffer.byteLength;
      if (res.eof) break;
    }
    if (!stream.aborted && stream.ms?.readyState === "open") {
      try {
        stream.ms.endOfStream();
      } catch {}
    }
    debugLog("pump done", { offset: stream.offset, total: stream.total, aborted: stream.aborted });
  }

  async function startChunkedAudio(streamInfo, startAt, seq) {
    debugLog("start", { startAt, seq, url: String(streamInfo.url).slice(0, 60) });
    const a = ensureAudioEl();
    resetAudioStream();
    try {
      a.pause();
    } catch {}

    const ctrl = new AbortController();
    const estimatedTotal =
      streamInfo.contentLength ||
      (streamInfo.duration && streamInfo.bitrate
        ? Math.round((streamInfo.duration * streamInfo.bitrate) / 8)
        : 0);
    const stream = {
      info: streamInfo,
      url: streamInfo.url,
      duration: streamInfo.duration || 0,
      bitrate: streamInfo.bitrate || 0,
      total: streamInfo.contentLength || 0,
      estimatedTotal,
      ctrl,
      aborted: false,
      offset: 0,
      objectUrl: null,
      ms: null,
      sb: null,
      started: false,
      initBytes: null,
      startTime: 0,
      seq,
    };
    audioStream = stream;

    // A seek restarts the engine; refresh the watchdog clock so the old
    // stream's start time cannot expire the new one mid-fetch.
    ytReady = false;
    loadStartedAt = Date.now();
    lastProgressAdvanceAt = Date.now();

    const ms = new MediaSource();
    stream.ms = ms;
    const objectUrl = URL.createObjectURL(ms);
    stream.objectUrl = objectUrl;
    pendingStartSec = 0;
    a.src = objectUrl;

    const opened = await Promise.race([
      new Promise((resolve) => ms.addEventListener("sourceopen", () => resolve(true), { once: true })),
      new Promise((resolve) => setTimeout(() => resolve(false), 4000)),
    ]);
    if (!opened) throw new Error("MediaSource did not open");
    if (stream.aborted || seq !== audioLoadSeq) return;

    let sb;
    try {
      sb = ms.addSourceBuffer('audio/webm; codecs="opus"');
    } catch {
      sb = ms.addSourceBuffer("audio/webm");
    }
    stream.sb = sb;

    const firstEnd = Math.min(
      (stream.total || AUDIO_CHUNK_SIZE) - 1,
      AUDIO_CHUNK_SIZE - 1
    );
    const likelySeek = (startAt || 0) > 2.5;
    const initFetchEnd = likelySeek
      ? Math.min(firstEnd, 8191)
      : firstEnd;
    const first = await fetchAudioRange(stream.url, 0, initFetchEnd, ctrl.signal);
    if (stream.aborted || seq !== audioLoadSeq) return;
    const firstBuf = first.buffer;
    if (!firstBuf.byteLength) throw new Error("Empty audio stream");

    const firstClusters = findWebmClusters(firstBuf);
    const firstCluster = firstClusters.find((c) => c.timeMs !== null) || firstClusters[0] || null;
    const initEnd =
      firstCluster && firstCluster.offset > 0
        ? firstCluster.offset
        : Math.min(1024, firstBuf.byteLength);
    stream.initBytes = firstBuf.slice(0, initEnd);
    const firstSec =
      stream.bitrate > 0 ? (firstBuf.byteLength * 8) / stream.bitrate : 4;
    const resumeAt = Math.max(0, startAt || 0);

    let appendBuffer = firstBuf;
    let nextOffset = firstBuf.byteLength;
    let startTime = resumeAt;

    if (
      resumeAt > Math.max(0.75, firstSec * 0.8) &&
      stream.estimatedTotal > 0 &&
      stream.bitrate > 0
    ) {
      const targetByte = Math.min(
        stream.estimatedTotal - 1,
        Math.max(0, Math.floor((resumeAt * stream.bitrate) / 8))
      );
      // End the window slightly past the estimated byte position so the
      // requested moment is covered even when the bitrate estimate is low.
      const windowEnd = Math.min(stream.estimatedTotal - 1, targetByte + 8191);
      const windowStart = Math.max(0, targetByte - AUDIO_SEEK_WINDOW + 1);
      let winBuf;
      if (windowStart === 0 && windowEnd < firstBuf.byteLength) {
        // The initial fetch already covers this window.
        winBuf = firstBuf;
      } else {
        const win = await fetchAudioRange(stream.url, windowStart, windowEnd, ctrl.signal);
        if (stream.aborted || seq !== audioLoadSeq) return;
        winBuf = win.buffer;
      }
      if (winBuf.byteLength) {
        const targetMs = resumeAt * 1000 + 50;
        const clusters = findWebmClusters(winBuf, windowStart).filter((c) => c.timeMs !== null);
        let chosen = null;
        for (const c of clusters) {
          if (c.timeMs <= targetMs) chosen = c;
        }
        debugLog("seek window", {
          windowStart,
          windowEnd,
          bytes: winBuf.byteLength,
          clusters: clusters.length,
          targetMs,
          chosen: chosen?.timeMs ?? null,
        });
        if (chosen) {
          appendBuffer = winBuf.slice(chosen.offset - windowStart);
          nextOffset = windowStart + winBuf.byteLength;
          startTime = chosen.timeMs / 1000;
        } else {
          let resolved = false;
          if (windowStart > 0) {
            // No cluster at or before the target inside the window. Probe the
            // bytes just before it so playback starts near the requested spot
            // instead of jumping ahead to the next cluster.
            const probeStart = Math.max(0, windowStart - 65536);
            const probe = await fetchAudioRange(
              stream.url,
              probeStart,
              windowStart - 1,
              ctrl.signal
            );
            if (stream.aborted || seq !== audioLoadSeq) return;
            const prev = findWebmClusters(probe.buffer, probeStart)
              .filter((c) => c.timeMs !== null && c.timeMs <= targetMs)
              .pop();
            // Only merge if the earlier cluster is close enough that the gap
            // does not cost several extra seconds of download.
            if (prev && resumeAt - prev.timeMs / 1000 <= 8) {
              const head = new Uint8Array(probe.buffer, prev.offset - probeStart);
              const merged = new Uint8Array(head.byteLength + winBuf.byteLength);
              merged.set(head, 0);
              merged.set(new Uint8Array(winBuf), head.byteLength);
              appendBuffer = merged.buffer;
              nextOffset = windowStart + winBuf.byteLength;
              startTime = prev.timeMs / 1000;
              resolved = true;
            }
          }
          if (!resolved) {
            // Some files use very long clusters (tens of seconds). Look just
            // past the window for the next cluster and start there if it is
            // close enough; otherwise the iframe handles this seek.
            let nextCluster = clusters[0] || null;
            let nextBuf = winBuf;
            let nextBase = windowStart;
            if (!nextCluster && windowEnd + 1 < stream.estimatedTotal) {
              const fwdStart = windowEnd + 1;
              const fwdEnd = Math.min(stream.estimatedTotal - 1, fwdStart + 65535);
              const fwd = await fetchAudioRange(stream.url, fwdStart, fwdEnd, ctrl.signal);
              if (stream.aborted || seq !== audioLoadSeq) return;
              nextCluster =
                findWebmClusters(fwd.buffer, fwdStart).find((c) => c.timeMs !== null) || null;
              nextBuf = fwd.buffer;
              nextBase = fwdStart;
            }
            if (nextCluster && nextCluster.timeMs <= targetMs + 4000) {
              appendBuffer = nextBuf.slice(nextCluster.offset - nextBase);
              nextOffset = nextBase + nextBuf.byteLength;
              startTime = nextCluster.timeMs / 1000;
              resolved = true;
            }
          }
          if (!resolved) throw new Error("No seek cluster");
        }
      }
    }

    if (appendBuffer !== firstBuf && stream.initBytes) {
      await appendAudioBuffer(sb, stream.initBytes);
    }
    await appendAudioBuffer(sb, appendBuffer);
    if (stream.aborted || seq !== audioLoadSeq) return;

    stream.offset = nextOffset;
    stream.started = true;
    stream.startTime = startTime;
    debugLog("started", {
      startTime,
      offset: stream.offset,
      duration: stream.duration,
      total: stream.total,
      ranges: stream.sb.buffered.length,
      range0: stream.sb.buffered.length
        ? [stream.sb.buffered.start(0), stream.sb.buffered.end(0)]
        : null,
    });
    ytReady = false;
    loadStartedAt = Date.now();
    lastProgressAdvanceAt = Date.now();
    if (stream.duration > 0) ytDuration = stream.duration;
    if (startTime > 0.05) {
      try {
        a.currentTime = Math.min(stream.duration || startTime, startTime);
      } catch {}
    }
    if (resumeAt > startTime + 0.5) {
      try {
        a.currentTime = Math.min(stream.duration || resumeAt, resumeAt);
      } catch {}
    }
    syncSpotifyVolumeToYt(true);
    if (ytPlaying) {
      void a.play().catch(() => {});
    }
    void pumpAudioChunks(stream, seq);
  }

  function seekChunkedAudio(targetSec) {
    const stream = audioStream;
    if (!stream || playbackMode !== "audio" || !audioEl) return false;
    if (stream.sb?.buffered.length) {
      for (let i = 0; i < stream.sb.buffered.length; i++) {
        if (
          targetSec >= stream.sb.buffered.start(i) - 0.15 &&
          targetSec <= stream.sb.buffered.end(i) - 0.05
        ) {
          try {
            audioEl.currentTime = targetSec;
          } catch {}
          return true;
        }
      }
    }
    // Scrubbing fires many times; only restart the stream once the user
    // releases the progress bar.
    if (isSeeking) return true;
    if (!stream.info) return false;
    const seq = ++audioLoadSeq;
    seekLockUntil = Date.now() + 6500;
    lastProgressAdvanceAt = Date.now();
    void startChunkedAudio(stream.info, targetSec, seq).catch((error) => {
      if (seq !== audioLoadSeq || !activeSession) return;
      failAudioStream(error?.message === "No seek cluster" ? "No seek cluster" : "Seek failed");
    });
    return true;
  }


  function ensureAudioEl() {
    if (audioEl) return audioEl;
    const a = document.createElement("audio");
    a.preload = "auto";
    a.style.display = "none";

    a.addEventListener("loadedmetadata", () => {
      if (playbackMode !== "audio" || !activeSession) return;
      if (Number.isFinite(a.duration) && a.duration > 0) {
        ytDuration = a.duration;
        if (!isSeeking) updateProgressUi();
      }
      if (!audioStream && pendingStartSec > 0) {
        const jump = Math.min(a.duration || pendingStartSec, pendingStartSec);
        pendingStartSec = 0;
        seekLockUntil = Date.now() + 700;
        try {
          a.currentTime = jump;
        } catch {}
      }
    });

    a.addEventListener("canplay", () => {
      if (playbackMode !== "audio" || !activeSession) return;
      ytReady = true;
      lastProgressAdvanceAt = Date.now();
      syncSpotifyVolumeToYt(true);
      if (ytPlaying && a.paused) {
        void a.play().catch(() => {
          const cand = activeSession?.candidates?.[activeSession.candIndex];
          if (cand) loadNoCookieIframe(cand, Math.floor(ytCurrentTime || pendingStartSec || 0));
        });
      }
    });

    a.addEventListener("playing", () => {
      if (playbackMode !== "audio" || !activeSession) return;
      ytReady = true;
      if (userPaused) {
        a.pause();
        return;
      }
      ytPlaying = true;
      lastProgressAdvanceAt = Date.now();
      pauseNativeSpotify();
      updatePlayButtonUi();
      refreshRowActiveStates();
    });

    a.addEventListener("timeupdate", () => {
      if (playbackMode !== "audio" || !activeSession) return;
      const now = Date.now();
      if (isSeeking || now < seekLockUntil) return;
      if (a.currentTime > ytCurrentTime + 0.04) {
        lastProgressAdvanceAt = now;
      }
      ytCurrentTime = a.currentTime;
      lastClockBaseSec = a.currentTime;
      lastClockBaseAt = now;
      updateProgressUi();
      persistLastSession(false);
      if (ytReady && ytPlaying && a.currentTime >= 2 && activeSession && !activeSession._prefetchedNext) {
        activeSession._prefetchedNext = true;
        prefetchUpcomingUnavailable();
      }
    });

    a.addEventListener("ended", () => {
      if (playbackMode !== "audio" || !activeSession) return;
      debugLog("audio ended event", { t: a.currentTime, dur: a.duration });
      handlePlaybackEnded();
    });

    a.addEventListener("error", () => {
      if (playbackMode !== "audio" || !activeSession) return;
      failAudioStream("Audio element error");
    });

    document.body.appendChild(a);
    audioEl = a;
    return a;
  }

  function loadNoCookieIframe(cand, startOverride = null) {
    debugLog("iframe fallback", { videoId: cand?.videoId, startOverride });
    const mirrors = ensurePlaybarMirrors();
    const host = ensureYtHost();
    teardownEngines();

    const startAt = Math.max(0, Math.floor(startOverride !== null ? startOverride : pendingStartSec || 0));
    playbackMode = "iframe";
    ytReady = false;
    ytMainConfirmed = false;
    unconfirmedSince = Date.now();
    lastUnconfirmedTime = -1;
    adEnteredAt = 0;
    adLastTime = 0;
    lastYtState = -1;
    adShieldMuted = false;
    adPlaying = false;
    ytCurrentTime = startAt;
    ytDuration = Number(cand.duration) || Math.round((activeSession?.meta?.durationMs || 0) / 1000);
    lastClockBaseSec = startAt;
    lastClockBaseAt = Date.now();
    lastProgressAdvanceAt = Date.now();
    loadStartedAt = Date.now();
    lastVolume = -1;
    lastMuted = null;

    if (mirrors) {
      updateProgressUi();
      updatePlayButtonUi();
    }
    refreshRowActiveStates();

    const id = ++msgSeq;
    const ifr = document.createElement("iframe");
    ifr.allow = "autoplay; encrypted-media";
    const startParam = startAt > 0 ? `&start=${startAt}` : "";
    ifr.src =
      `https://www.youtube-nocookie.com/embed/${encodeURIComponent(cand.videoId)}` +
      `?autoplay=${ytPlaying ? "1" : "0"}&enablejsapi=1&playsinline=1&rel=0&vq=hd720${startParam}&origin=${encodeURIComponent(location.origin)}`;

    let listenAttempts = 0;
    const sendListen = () => {
      try {
        ifr.contentWindow?.postMessage(
          JSON.stringify({ event: "listening", id, channel: "widget" }),
          "*"
        );
      } catch {}
    };

    ifr.addEventListener("load", () => {
      // Mute before any media can start: if YouTube serves an ad, its audio
      // must never leak. We only unmute once the real video is confirmed.
      try {
        ifr.contentWindow?.postMessage(JSON.stringify({ event: "command", func: "mute", args: [] }), "*");
      } catch {}
      sendListen();
      clearInterval(listenPollTimer);
      listenPollTimer = setInterval(() => {
        listenAttempts++;
        if (ytReady || listenAttempts > 20 || !ytFrame) {
          clearInterval(listenPollTimer);
          listenPollTimer = null;
          return;
        }
        sendListen();
      }, 350);
    });

    host.appendChild(ifr);
    ytFrame = ifr;

    volumeSyncTimer = setInterval(() => syncSpotifyVolumeToYt(false), 250);
    startProgressWatchdog();
  }

  function loadYouTubeCandidate(cand) {
    const mirrors = ensurePlaybarMirrors();
    const mySeq = ++audioLoadSeq;
    clearPlaybackTimers();
    resetAudioStream();
    if (ytFrame) {
      ytFrame.remove();
      ytFrame = null;
    }
    if (audioEl) {
      try {
        audioEl.pause();
        audioEl.removeAttribute("src");
        audioEl.load();
      } catch {}
    }

    const startAt = Math.max(0, Math.floor(pendingStartSec || 0));
    playbackMode = "audio";
    adShieldMuted = false;
    adPlaying = false;
    ytMainConfirmed = true;
    adEnteredAt = 0;
    adLastTime = 0;
    currentLoudnessDb = null;
    ytReady = false;
    lastYtState = -1;
    ytCurrentTime = startAt;
    ytDuration = Number(cand.duration) || Math.round((activeSession?.meta?.durationMs || 0) / 1000);
    lastClockBaseSec = startAt;
    lastClockBaseAt = Date.now();
    lastProgressAdvanceAt = Date.now();
    loadStartedAt = Date.now();
    lastVolume = -1;
    lastMuted = null;

    if (mirrors) {
      updateProgressUi();
      updatePlayButtonUi();
    }
    refreshRowActiveStates();

    // Start the muted iframe if the stream lookup is genuinely slow, so
    // playback never waits forever on a sluggish instance. If the chunked
    // engine resolves first, it wins and the iframe is never created.
    let resolveSettled = false;
    let resolveWaits = 0;
    audioResolveTimer = setTimeout(function onResolveTimeout() {
      audioResolveTimer = null;
      if (mySeq !== audioLoadSeq || !activeSession) return;
      if (activeSession.candidates?.[activeSession.candIndex]?.videoId !== cand.videoId) return;
      if (audioStream && !audioStream.started) {
        // The lookup succeeded; give the first chunk one more short window,
        // then fall back instead of leaving the user in silence.
        if (!audioStream.waitedOnce) {
          audioStream.waitedOnce = true;
          audioResolveTimer = setTimeout(onResolveTimeout, 3000);
          return;
        }
        failAudioStream("Audio stream startup timed out");
        return;
      }
      // The instance lookup itself can be slow (rate limiting). A few short
      // extensions beat dropping straight to the ad-prone iframe.
      if (!resolveSettled && !hasActiveEngine() && resolveWaits < 2) {
        resolveWaits++;
        audioResolveTimer = setTimeout(onResolveTimeout, 3000);
        return;
      }
      if (hasActiveEngine()) return;
      loadNoCookieIframe(cand, startAt);
    }, 3500);

    void resolveDirectAudioStream(cand.videoId)
      .then((streamInfo) => {
        resolveSettled = true;
        if (mySeq !== audioLoadSeq || !activeSession) return;
        if (activeSession.candidates?.[activeSession.candIndex]?.videoId !== cand.videoId) return;
        if (ytFrame) return; // Iframe fallback already took over
        clearTimeout(audioResolveTimer);
        audioResolveTimer = null;

        if (!streamInfo?.url) {
          loadNoCookieIframe(cand, startAt);
          return;
        }

        currentLoudnessDb = streamInfo.loudnessDb;
        if (streamInfo.duration > 0) ytDuration = streamInfo.duration;
        playbackMode = "audio";
        loadStartedAt = Date.now();
        lastProgressAdvanceAt = Date.now();
        volumeSyncTimer = setInterval(() => syncSpotifyVolumeToYt(false), 250);
        startProgressWatchdog();

        void startChunkedAudio(streamInfo, startAt, mySeq).catch((error) => {
          if (mySeq !== audioLoadSeq || !activeSession) return;
          failAudioStream(
            error?.message === "No seek cluster" ? "No seek cluster" : "Chunked audio failed"
          );
        });
      })
      .catch(() => {
        if (mySeq !== audioLoadSeq || !activeSession || ytFrame) return;
        clearTimeout(audioResolveTimer);
        audioResolveTimer = null;
        loadNoCookieIframe(cand, startAt);
      });
  }

  function switchCandidate(delta) {
    if (!activeSession?.candidates?.length) return;
    let next = activeSession.candIndex + delta;
    while (
      next >= 0 &&
      next < activeSession.candidates.length &&
      failedVideoIds.has(activeSession.candidates[next].videoId)
    ) {
      next += delta >= 0 ? 1 : -1;
    }
    if (next < 0 || next >= activeSession.candidates.length) {
      notify(`Could not stream "${activeSession.meta?.name || "track"}" cleanly.`, true);
      stopPlayback(false);
      return;
    }
    activeSession.candIndex = next;
    pendingStartSec = ytCurrentTime > 2 ? Math.floor(ytCurrentTime) : 0;
    pauseNativeSpotify();
    loadYouTubeCandidate(activeSession.candidates[next]);
  }

  function handleYouTubeMessage(ev) {
    if (!ev.origin?.includes("youtube")) return;
    if (!activeSession || playbackMode !== "iframe" || !ytFrame || ev.source !== ytFrame.contentWindow) return;

    let msg;
    try {
      msg = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;

    const curCand = activeSession.candidates?.[activeSession.candIndex];

    const expectedDurationSec = () =>
      Number(curCand?.duration) || Math.round((Number(activeSession?.meta?.durationMs) || 0) / 1000) || 0;

    const confirmMainVideo = (reportedDur = 0) => {
      if (reportedDur > 0) ytDuration = reportedDur;
      if (ytMainConfirmed) return;
      ytMainConfirmed = true;
      lastMuted = null;
      lastVolume = -1;
      if (!adPlaying && playbackMode === "iframe") syncSpotifyVolumeToYt(true);
    };

    const finishAdShield = () => {
      if (!adPlaying && !adShieldMuted) return;
      adPlaying = false;
      adShieldMuted = false;
      adEnteredAt = 0;
      adLastTime = 0;
      ytMainConfirmed = true;
      lastMuted = null;
      lastVolume = -1;
      clearTimeout(adShieldTimer);
      adShieldTimer = null;
      lastProgressAdvanceAt = Date.now();
      syncSpotifyVolumeToYt(true);
      if (activeSession && playbackMode === "iframe") {
        if (pendingStartSec > 0 && ytReady) {
          const jumpSec = pendingStartSec;
          pendingStartSec = 0;
          seekLockUntil = Date.now() + 1200;
          postYtCommand("seekTo", [jumpSec, true]);
        }
        if (!userPaused) postYtCommand("playVideo");
      }
    };

    const enterAdShield = () => {
      if (adPlaying) return;
      adPlaying = true;
      adShieldMuted = true;
      adEnteredAt = Date.now();
      adLastTime = 0;
      ytMainConfirmed = false;
      lastMuted = null;
      lastVolume = -1;
      lastProgressAdvanceAt = Date.now();
      // Ads are unskippable from a cross-origin iframe, so keep the candidate
      // and simply ride the ad out muted instead of failing the real video.
      postYtCommand("mute");
      postYtCommand("playVideo");
      clearTimeout(adShieldTimer);
      adShieldTimer = setTimeout(() => {
        if (!adPlaying || playbackMode !== "iframe" || !activeSession) return;
        // The "ad" never ended: this candidate is genuinely stuck.
        adPlaying = false;
        adShieldMuted = false;
        if (curCand?.videoId) failedVideoIds.add(curCand.videoId);
        switchCandidate(1);
      }, AD_MAX_WAIT_MS);
    };

    const checkAdShield = (infoObj) => {
      if (!infoObj || typeof infoObj !== "object" || !curCand?.videoId) return;
      const reportedId = String(infoObj.videoData?.video_id || "");
      const reportedDur = Number(infoObj.duration) || 0;
      const expectedDur = expectedDurationSec();
      const idMatches = Boolean(reportedId) && reportedId === curCand.videoId;
      const idMismatch = Boolean(reportedId) && reportedId !== curCand.videoId;
      // Ads report their own (usually much shorter) duration. Compare as a
      // ratio so short tracks are covered too, instead of only >60s songs.
      const durGap =
        expectedDur > 0 && reportedDur > 0 ? Math.abs(reportedDur - expectedDur) / expectedDur : 0;
      const durationAdLike = expectedDur > 0 && reportedDur > 0 && durGap > 0.32;
      const durationMatches = expectedDur > 0 && reportedDur > 0 && durGap <= 0.16;
      const explicitAd = infoObj.adStarted === true || infoObj.adPlaying === true || infoObj.isAd === true;

      if (adPlaying) {
        const switchedBack =
          idMatches ||
          infoObj.adEnded === true ||
          (!reportedId && durationMatches);
        if (switchedBack) finishAdShield();
        return;
      }

      // A different video id is an ad. If the iframe hides the id, a duration
      // that does not roughly match the candidate is the other reliable signal.
      if (explicitAd || idMismatch || (!reportedId && durationAdLike)) {
        enterAdShield();
        return;
      }

      // Only treat the main video as confirmed once the player is actually
      // playing it (state 1). The initial delivery arrives in buffering state
      // (3) *before* a preroll ad; confirming there unmutes the ad.
      if (
        (idMatches || (!reportedId && durationMatches)) &&
        Number(infoObj.playerState) === 1
      ) {
        confirmMainVideo(reportedDur);
      }
    };

    if (msg.event === "onReady") {
      ytReady = true;
      clearInterval(listenPollTimer);
      listenPollTimer = null;
      lastProgressAdvanceAt = Date.now();
      // Stay muted until the real video is confirmed; onReady fires for ads too.
      // If initialDelivery already confirmed the video, restore normal volume
      // instead of muting again.
      if (ytMainConfirmed) syncSpotifyVolumeToYt(true);
      else postYtCommand("mute");
      postYtCommand("setPlaybackQuality", ["hd720"]);
      if (pendingStartSec > 0) {
        const jumpSec = pendingStartSec;
        pendingStartSec = 0;
        seekLockUntil = Date.now() + 950;
        postYtCommand("seekTo", [jumpSec, true]);
      }
      postYtCommand(ytPlaying ? "playVideo" : "pauseVideo");
      return;
    }

    if (msg.event === "onError" || (msg.event === "infoDelivery" && msg.info?.errorCode)) {
      const badId = curCand?.videoId;
      if (badId) failedVideoIds.add(badId);
      clearTimeout(errorFallbackTimer);
      errorFallbackTimer = setTimeout(() => switchCandidate(1), 220);
      return;
    }

    const applyPlayerState = (st) => {
      lastYtState = st;
      if (st === 1) {
        if (userPaused) {
          // A late "playing" report (the pause command was still in flight)
          // must not resurrect playback the user just stopped. Re-assert the
          // pause, throttled so we do not spam the iframe.
          if (Date.now() - lastPauseReassertAt > 600) {
            lastPauseReassertAt = Date.now();
            postYtCommand("pauseVideo");
          }
          return;
        }
        ytPlaying = true;
        lastClockBaseSec = ytCurrentTime;
        lastClockBaseAt = Date.now();
        lastProgressAdvanceAt = Date.now();
        pauseNativeSpotify();
        postYtCommand("setPlaybackQuality", ["hd720"]);
      } else if (st === 2) {
        ytPlaying = false;
        persistLastSession(true);
      } else if (st === 3) {
        if (userPaused) return;
        ytPlaying = true;
      } else if (st === 0 && activeSession) {
        if (adShieldMuted) return;
        handlePlaybackEnded();
        return;
      }
      updatePlayButtonUi();
      refreshRowActiveStates();
    };

    if (msg.event === "onStateChange" && typeof msg.info === "number") {
      applyPlayerState(msg.info);
      return;
    }

    const info = msg.info;
    if (!info || typeof info !== "object") return;

    checkAdShield(info);

    if (typeof info.playerState === "number") {
      applyPlayerState(info.playerState);
    }

    if (adShieldMuted) {
      // While muted, use the ad's own clock to notice when it ends: the main
      // video restarts near 0, or jumps past the ad's timeline. This is the
      // cross-origin fallback for players that never report the video id.
      if (typeof info.currentTime === "number") {
        const t = info.currentTime;
        if ((adLastTime > 3 && t < 1.5) || (adLastTime > 5 && t > adLastTime + 4)) {
          finishAdShield();
          return;
        }
        adLastTime = Math.max(adLastTime, t);
      }
      // Never keep a real track silent forever if the ad signals are missing.
      if (adEnteredAt && Date.now() - adEnteredAt > 45000) {
        finishAdShield();
        return;
      }
      return;
    }

    if (ytMainConfirmed && typeof info.duration === "number" && info.duration > 0) {
      ytDuration = info.duration;
      if (!isSeeking) updateProgressUi();
    }

    if (typeof info.currentTime === "number") {
      const now = Date.now();
      if (!ytMainConfirmed) {
        // An unconfirmed stream is usually a preroll ad. Keep the visible
        // position frozen and the iframe muted, but track the ad's own clock so
        // the watchdog knows the stream is alive and does not churn candidates.
        if (Number.isFinite(info.currentTime) && info.currentTime !== lastUnconfirmedTime) {
          lastUnconfirmedTime = info.currentTime;
          lastProgressAdvanceAt = now;
        }
        return;
      }
      if (isSeeking || now < seekLockUntil) {
        if (Math.abs(info.currentTime - ytCurrentTime) > 2.0) return;
      }
      const advancing = info.currentTime > ytCurrentTime + 0.04;
      ytCurrentTime = info.currentTime;
      lastClockBaseSec = info.currentTime;
      lastClockBaseAt = now;
      if (advancing) {
        lastProgressAdvanceAt = now;
        if (!ytPlaying && !userPaused) applyPlayerState(1);
      }
      if (!isSeeking) updateProgressUi();
      persistLastSession(false);
    }
  }

  /**
   * Retrieve all ordered tracks for playlists (full list), Liked Songs (paginated), or albums.
   */
  async function getContextTracks(contextUri, _approxIndex, forceRefresh = false) {
    if (!contextUri) return null;
    contextUri = normalizeContextUri(contextUri);
    const cachedEntry = contextTrackCache.get(contextUri);
    if (!forceRefresh && cachedEntry?.items?.length) {
      const fresh = Date.now() - (Number(cachedEntry?.fetchedAt) || 0) < CONTEXT_TRACKS_TTL;
      if (fresh) return cachedEntry;
    }
    try {
      if (contextUri.startsWith("spotify:playlist:")) {
        const res = await Spicetify.Platform.PlaylistAPI.getContents(contextUri, { offset: 0, limit: 1000 });
        const items = (res?.items || []).map((it, idx) => ({
          uri: it.uri,
          index: idx,
          isPlayable: it.isPlayable !== false,
          name: it.name || "",
          artists: (it.artists || []).map((a) => a.name).filter(Boolean),
          artistObjects: (it.artists || []).map((a) => ({ name: a.name, uri: a.uri || "" })).filter((a) => a.name),
          albumUri: it.album?.uri || "",
          durationMs: Number(it.duration?.milliseconds) || 0,
          cover: it.album?.images?.[0]?.url || "",
        }));
        const out = { baseIndex: 0, items, fetchedAt: Date.now() };
        contextTrackCache.set(contextUri, out);
        return out;
      }

      if (contextUri.startsWith("spotify:collection")) {
        const all = [];
        let offset = 0;
        const pageSize = 200;
        while (offset < 2000) {
          const res = await Spicetify.Platform.LibraryAPI.getTracks({ offset, limit: pageSize });
          const batch = res?.items || [];
          for (let i = 0; i < batch.length; i++) {
            const it = batch[i];
            all.push({
              uri: it.uri,
              index: offset + i,
              isPlayable: it.isPlayable !== false,
              name: it.name || "",
              artists: (it.artists || []).map((a) => a.name).filter(Boolean),
              artistObjects: (it.artists || []).map((a) => ({ name: a.name, uri: a.uri || "" })).filter((a) => a.name),
              albumUri: it.album?.uri || "",
              durationMs: Number(it.duration?.milliseconds) || 0,
              cover: it.album?.images?.[0]?.url || "",
              saved: true,
            });
          }
          offset += batch.length;
          if (!batch.length || offset >= (res?.totalLength || 0) || batch.length < pageSize) break;
        }
        const out = { baseIndex: 0, items: all, fetchedAt: Date.now() };
        contextTrackCache.set(contextUri, out);
        return out;
      }

      if (contextUri.startsWith("spotify:album:")) {
        const def = Spicetify.GraphQL?.Definitions?.getAlbum;
        if (def) {
          const res = await Spicetify.Platform.GraphQLLoader(def, {
            uri: contextUri,
            locale: "",
            offset: 0,
            limit: 500,
          });
          const raw = res?.data?.albumUnion?.tracksV2?.items || [];
          const cover = res?.data?.albumUnion?.coverArt?.sources?.[0]?.url || "";
          const items = raw.map((entry, idx) => {
            const t = entry?.track || {};
            const artistObjs = (t.artists?.items || [])
              .map((a) => ({ name: a?.profile?.name || "", uri: a?.uri || "" }))
              .filter((a) => a.name);
            return {
              uri: t.uri,
              index: idx,
              isPlayable: t.playability ? t.playability.playable !== false : true,
              name: t.name || "",
              artists: artistObjs.map((a) => a.name),
              artistObjects: artistObjs,
              albumUri: contextUri,
              durationMs: Number(t.duration?.totalMilliseconds) || 0,
              cover,
            };
          });
          const out = { baseIndex: 0, items, fetchedAt: Date.now() };
          contextTrackCache.set(contextUri, out);
          return out;
        }
      }
    } catch {}
    return cachedEntry?.items?.length ? cachedEntry : null;
  }

  function resolveCurrentPosition(items, uri, preferredIndex) {
    if (!Array.isArray(items) || !uri) return -1;
    if (typeof preferredIndex === "number") {
      const exact = items.findIndex((it) => it.index === preferredIndex && it.uri === uri);
      if (exact >= 0) return exact;
    }
    return items.findIndex((it) => it.uri === uri);
  }

  function preloadContext(contextUri) {
    if (!contextUri) return;
    contextUri = normalizeContextUri(contextUri);
    if (
      contextUri.startsWith("spotify:playlist:") ||
      contextUri.startsWith("spotify:album:") ||
      contextUri.startsWith("spotify:collection")
    ) {
      void getContextTracks(contextUri, 0, false).then(() => {
        syncQueuePanel();
        refreshRowActiveStates();
      });
    }
  }

  function inferContextForUri(uri) {
    const domRow = document.querySelector(`main [role="row"][data-pu-uri="${uri}"]`);
    if (domRow) {
      const ctxUri = domRow.dataset.puContext || null;
      const idx = domRow.dataset.puIndex !== undefined ? Number(domRow.dataset.puIndex) : null;
      if (ctxUri) return { contextUri: ctxUri, index: idx };
    }
    const path = Spicetify?.Platform?.History?.location?.pathname || "";
    const m = path.match(/^\/(playlist|album)\/([A-Za-z0-9]+)$/);
    const routeCtx = m
      ? `spotify:${m[1]}:${m[2]}`
      : path.startsWith("/collection/tracks")
      ? getLikedSongsUri() || "spotify:collection:tracks"
      : null;
    if (routeCtx && contextTrackCache.has(routeCtx)) {
      const idx = contextTrackCache.get(routeCtx)?.items?.find((it) => it.uri === uri)?.index ?? null;
      return { contextUri: routeCtx, index: idx };
    }
    return { contextUri: trackCache.get(uri)?.contextUri || routeCtx, index: trackCache.get(uri)?.index ?? null };
  }

  async function playNativeInContext(trackUri, contextUri, index) {
    stopPlayback();
    try {
      if (contextUri && typeof index === "number") {
        await Spicetify.Platform.PlayerAPI.play(
          { uri: contextUri },
          {},
          { skipTo: { uri: trackUri, index } }
        );
        return;
      }
    } catch {}
    try {
      await Spicetify.Player.playUri(trackUri);
    } catch {}
  }

  async function stepContextTrack(delta, fromAutoEnd = false) {
    if (!activeSession?.contextUri || typeof activeSession.index !== "number") {
      if (fromAutoEnd) {
        ytPlaying = false;
        updatePlayButtonUi();
        refreshRowActiveStates();
      }
      return;
    }

    const ctx = await getContextTracks(activeSession.contextUri, activeSession.index, false);
    if (!ctx?.items?.length) return;

    const pos = resolveCurrentPosition(ctx.items, activeSession.meta.uri, activeSession.index);
    if (pos < 0) return;

    let nextPos = pos + delta;
    if (nextPos >= ctx.items.length) {
      const repeatMode = Number(Spicetify?.Player?.getRepeat?.()) || 0;
      if (repeatMode === 1 && ctx.items.length > 0) {
        nextPos = 0;
      } else {
        if (fromAutoEnd) {
          ytPlaying = false;
          updatePlayButtonUi();
          refreshRowActiveStates();
        }
        return;
      }
    } else if (nextPos < 0) {
      return;
    }

    const nextItem = ctx.items[nextPos];
    if (!isTrackUri(nextItem.uri)) return;

    metadataCache.set(nextItem.uri, {
      ...(metadataCache.get(nextItem.uri) || {}),
      uri: nextItem.uri,
      name: nextItem.name,
      artists: nextItem.artists,
      artistObjects: nextItem.artistObjects,
      albumUri: nextItem.albumUri,
      durationMs: nextItem.durationMs,
      cover: nextItem.cover,
      playable:
        typeof nextItem.isPlayable === "boolean"
          ? nextItem.isPlayable
          : metadataCache.get(nextItem.uri)?.playable,
    });

    if (!isItemUnplayable(nextItem)) {
      await playNativeInContext(nextItem.uri, activeSession.contextUri, nextItem.index);
      return;
    }

    await playTrackUri(nextItem.uri, {
      contextUri: activeSession.contextUri,
      index: nextItem.index,
    });
  }

  function applyImmediatePlaybarSession(meta, contextUri, index, opts = {}) {
    if (!opts.paused) {
      pauseNativeSpotify();
    }
    const mirrors = ensurePlaybarMirrors();
    if (!mirrors) return false;

    teardownEngines();

    mirrors.cover.src = meta.cover || "";
    mirrors.title.textContent = meta.name || "Loading…";
    renderArtistLinks(mirrors.artists, meta);
    updateSaveButtonUi(Boolean(meta.saved));
    document.body.classList.add("pu-active-bar");

    const startSec = Math.max(0, Number(opts.currentTime) || 0);
    const durSec = Math.max(0, Number(opts.duration) || (meta.durationMs ? Math.round(meta.durationMs / 1000) : 0));

    activeSession = {
      meta,
      candidates: Array.isArray(opts.candidates) ? opts.candidates : [],
      candIndex: Number(opts.candIndex) || 0,
      contextUri: contextUri || null,
      index: typeof index === "number" ? index : null,
    };

    pendingStartSec = startSec;
    ytPlaying = !opts.paused;
    userPaused = Boolean(opts.paused);
    ytCurrentTime = startSec;
    ytDuration = durSec;
    lastClockBaseSec = startSec;
    lastClockBaseAt = Date.now();
    lastProgressAdvanceAt = Date.now();
    updateProgressUi();
    updatePlayButtonUi();
    refreshRowActiveStates();
    syncQueuePanel();
    if (!opts.skipPersist) persistLastSession(true);
    return true;
  }

  let prefetchInFlight = false;
  function prefetchUpcomingUnavailable() {
    if (prefetchInFlight) return;
    const qState = getActiveQueueState();
    if (!qState?.contextUri) return;
    const ctx = contextTrackCache.get(qState.contextUri);
    if (!ctx?.items?.length) return;
    const curPos = resolveCurrentPosition(ctx.items, qState.uri, qState.index);
    if (curPos < 0) return;

    const upcomingUnavail = ctx.items
      .slice(curPos + 1, curPos + 15)
      .filter((it) => isItemUnplayable(it) && isTrackUri(it.uri))
      .slice(0, 1);
    if (!upcomingUnavail.length) return;

    prefetchInFlight = true;
    void (async () => {
      try {
        for (const item of upcomingUnavail) {
          const meta = {
            uri: item.uri,
            name: item.name,
            artists: item.artists,
            durationMs: item.durationMs,
          };
          const cands = await findYouTubeCandidates(meta).catch(() => []);
          const top = cands.find((c) => !failedVideoIds.has(c.videoId)) || cands[0];
          if (top?.videoId) {
            await resolveDirectAudioStream(top.videoId).catch(() => null);
          }
        }
      } finally {
        prefetchInFlight = false;
      }
    })();
  }

  function updateSessionMetaInUi(meta) {
    if (!activeSession || activeSession.meta?.uri !== meta.uri) return;
    activeSession.meta = meta;
    const mirrors = ensurePlaybarMirrors();
    if (mirrors) {
      if (meta.cover) mirrors.cover.src = meta.cover;
      if (meta.name) mirrors.title.textContent = meta.name;
      renderArtistLinks(mirrors.artists, meta);
      updateSaveButtonUi(Boolean(meta.saved));
    }
    if (!ytDuration && meta.durationMs) {
      ytDuration = Math.round(meta.durationMs / 1000);
      updateProgressUi();
    }
    syncQueuePanel();
  }

  async function playTrackUri(uri, opts = {}) {
    if (!isTrackUri(uri)) return;

    if (activeSession?.meta?.uri === uri && opts.allowToggle) {
      togglePlayPause();
      return;
    }

    pauseNativeSpotify();
    const reqId = ++playRequestSeq;
    pendingStartSec = 0;
    const inferred = inferContextForUri(uri);
    const contextUri = opts.contextUri || inferred.contextUri;
    const index = typeof opts.index === "number" ? opts.index : inferred.index;

    const cachedMeta = metadataCache.get(uri);
    const hasImmediateMeta = Boolean(cachedMeta?.name);
    let meta = cachedMeta || null;
    if (hasImmediateMeta) {
      applyImmediatePlaybarSession(cachedMeta, contextUri, index);
      void getTrackMetadata(uri).then((fresh) => {
        if (reqId === playRequestSeq && fresh && (fresh.name || fresh.artists?.length)) {
          updateSessionMetaInUi(fresh);
        }
      });
    } else {
      meta = await getTrackMetadata(uri);
      if (reqId !== playRequestSeq) return;
      if (!meta.name && !meta.artists?.length) {
        notify("Track metadata unavailable on Spotify.", true);
        stopPlayback();
        return;
      }
      applyImmediatePlaybarSession(meta, contextUri, index);
    }

    const candPromise = findYouTubeCandidates(meta).catch(() => []);

    const fastSpotifyAlt = Promise.race([
      findPlayableSpotifyMatch(meta).catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve(null), 450)),
    ]);

    const [spotifyAlt, rawCandidates] = await Promise.all([
      fastSpotifyAlt,
      candPromise,
    ]);
    if (reqId !== playRequestSeq) return;

    if (spotifyAlt?.uri) {
      stopPlayback();
      try {
        await Spicetify.Player.playUri(spotifyAlt.uri);
        return;
      } catch {}
    }

    const candidates = (rawCandidates || []).filter((c) => !failedVideoIds.has(c.videoId));
    const usable = candidates.length ? candidates : rawCandidates || [];

    if (!usable.length) {
      notify(`Could not find playable source for "${meta.name}".`, true);
      stopPlayback();
      return;
    }

    if (!activeSession || activeSession.meta.uri !== uri) return;
    activeSession.candidates = usable;
    activeSession.candIndex = 0;
    loadYouTubeCandidate(usable[0]);
    persistLastSession(true);
  }

  function playTrackFromRow(row) {
    const fiber = readRowFiberInfo(row);
    const uri = fiber?.uri || row?.dataset?.puUri;
    if (!isTrackUri(uri)) return;
    void playTrackUri(uri, {
      contextUri: fiber?.contextUri || row.dataset.puContext || null,
      index: fiber?.index ?? (row.dataset.puIndex !== undefined ? Number(row.dataset.puIndex) : null),
      allowToggle: true,
    });
  }

  // Spotify's Liked Songs page lives at /collection/tracks, but the native
  // player context is the hidden "Liked Songs" playlist. `spotify:collection:tracks`
  // is not a valid PlaylistAPI target, so every context comparison must use the
  // real playlist URI or the Play button, skips and queue silently stop working.
  function getLikedSongsUri() {
    try {
      const uri = Spicetify?.Platform?.LibraryAPI?._likedSongsUri;
      if (typeof uri === "string" && uri.startsWith("spotify:playlist:")) return uri;
    } catch {}
    const pd = Spicetify?.Player?.data?.context;
    if (pd?.uri && pd?.metadata && (pd.metadata["format_list_type"] === "liked-songs" || pd.metadata["liked_songs_collection_uri"])) {
      return pd.uri;
    }
    return null;
  }

  function normalizeContextUri(contextUri) {
    if (!contextUri) return contextUri;
    if (contextUri.startsWith("spotify:collection")) return getLikedSongsUri() || contextUri;
    return contextUri;
  }

  function getRouteContextUri() {
    const path = Spicetify?.Platform?.History?.location?.pathname || window.location.pathname || "";
    const m = path.match(/^\/(playlist|album)\/([A-Za-z0-9]{22})/);
    if (m) return `spotify:${m[1]}:${m[2]}`;
    if (path === "/collection/tracks") return getLikedSongsUri() || "spotify:collection:tracks";
    return null;
  }

  function getContextFirstItem(contextUri) {
    const cached = contextTrackCache.get(normalizeContextUri(contextUri));
    if (!cached?.items?.length) return undefined;
    return cached.items.find((it) => isTrackUri(it.uri)) || null;
  }

  // The action bar can be ready before the Liked Songs URI is available, which
  // used to leave the page permanently undetected. Retry hydration lazily and
  // refresh the button as soon as the track list arrives.
  let lastActionBarHydrateAt = 0;
  function ensureActionBarContext(contextUri) {
    if (!contextUri) return undefined;
    const cached = contextTrackCache.get(normalizeContextUri(contextUri));
    if (cached?.items?.length) return cached.items.find((it) => isTrackUri(it.uri)) || null;
    const now = Date.now();
    if (now - lastActionBarHydrateAt > 4000) {
      lastActionBarHydrateAt = now;
      void getContextTracks(contextUri, 0, false)
        .then(() => refreshActionBarPlayState())
        .catch(() => {});
    }
    return undefined;
  }

  function isItemUnplayable(item) {
    if (!item?.uri) return false;
    if (typeof item.isPlayable === "boolean") return item.isPlayable === false;
    const cached = trackCache.get(item.uri);
    if (typeof cached?.isPlayable === "boolean") return cached.isPlayable === false;
    return metadataCache.get(item.uri)?.playable === false;
  }

  function nativePlayContext(contextUri) {
    stopPlayback();
    try {
      const res = Spicetify?.Platform?.PlayerAPI?.play({ uri: contextUri }, {}, {});
      if (res && typeof res.catch === "function") res.catch(() => {});
    } catch {}
  }

  function startContextItem(contextUri, items) {
    const first = (items || []).find((it) => isTrackUri(it.uri));
    if (!first) {
      nativePlayContext(contextUri);
      return;
    }
    lastManualActionAt = Date.now();
    if (isItemUnplayable(first)) {
      void playTrackUri(first.uri, { contextUri, index: first.index });
    } else {
      void playNativeInContext(first.uri, contextUri, first.index);
    }
  }

  // Spotify builds the Next hover card from its playable queue, so it names the
  // next *available* track even when Play Unavailable is about to play an
  // unavailable one. Resolve the item a click would really start.
  function contextStepItem(delta) {
    if (activeSession?.contextUri && typeof activeSession.index === "number") {
      const ctx = contextTrackCache.get(normalizeContextUri(activeSession.contextUri));
      if (!ctx?.items?.length) return null;
      const pos = resolveCurrentPosition(ctx.items, activeSession.meta?.uri, activeSession.index);
      if (pos < 0) return null;
      return ctx.items[pos + delta] || null;
    }
    const d = Spicetify?.Player?.data;
    if (!d?.item?.uri || !d?.context?.uri || d.shuffle) return null;
    const ctx = contextTrackCache.get(normalizeContextUri(d.context.uri));
    if (!ctx?.items?.length) return null;
    const prefIdx =
      typeof d.index?.itemIndex === "number"
        ? d.index.itemIndex
        : lastNativeTrack?.uri === d.item.uri
        ? lastNativeTrack.index
        : null;
    const pos = resolveCurrentPosition(ctx.items, d.item.uri, prefIdx);
    if (pos < 0) return null;
    return ctx.items[pos + delta] || null;
  }

  function coverUrlFor(cover) {
    if (!cover) return "";
    if (cover.startsWith("spotify:image:")) {
      return `https://i.scdn.co/image/${cover.slice("spotify:image:".length)}`;
    }
    return cover;
  }

  function patchSkipHoverCard(root) {
    const btn = root?._tippy?.reference;
    if (!btn?.matches?.('[data-testid="control-button-skip-forward"]')) return;
    const tip = root.querySelector(".main-contextMenu-tippy");
    if (!tip) return;
    const target = contextStepItem(1);
    if (!target || !isTrackUri(target.uri) || !isItemUnplayable(target)) return;

    const spans = tip.querySelectorAll('span[data-encore-id="text"]');
    const titleEl = spans[1];
    const artistEl = spans[2];
    if (!titleEl || !artistEl) return;
    const artists = Array.isArray(target.artists)
      ? target.artists.join(", ")
      : String(target.artists || "");
    const title = target.name || "";
    const artistText = `\u00a0•\u00a0${artists}`;
    if (titleEl.textContent === title && artistEl.textContent === artistText) return;
    titleEl.textContent = title;
    artistEl.textContent = artistText;
    const img = tip.querySelector("img");
    const cover = coverUrlFor(target.cover);
    if (img && cover) img.src = cover;
  }

  function attachDomListeners() {
    injectStyles();

    const tryInterceptNativeSkip = (delta, e) => {
      if (Spicetify?.Player?.data?.shuffle) return false;
      if (delta < 0 && (Number(Spicetify?.Player?.getProgress?.()) || 0) > 5000) return false;
      const d = Spicetify?.Player?.data;
      const curUri = d?.item?.uri;
      const ctxUri = d?.context?.uri;
      if (!curUri || !ctxUri) return false;

      const ctx = contextTrackCache.get(normalizeContextUri(ctxUri));
      if (!ctx?.items?.length) return false;

      const prefIdx =
        typeof d?.index?.itemIndex === "number"
          ? d.index.itemIndex
          : lastNativeTrack?.uri === curUri
          ? lastNativeTrack.index
          : null;
      const pos = resolveCurrentPosition(ctx.items, curUri, prefIdx);
      if (pos < 0) return false;

      const target = ctx.items[pos + delta];
      if (!target || !isItemUnplayable(target) || !isTrackUri(target.uri)) return false;

      e.preventDefault();
      e.stopPropagation();
      metadataCache.set(target.uri, {
        ...(metadataCache.get(target.uri) || {}),
        uri: target.uri,
        name: target.name,
        artists: target.artists,
        artistObjects: target.artistObjects,
        albumUri: target.albumUri,
        durationMs: target.durationMs,
        cover: target.cover,
        playable: false,
      });
      void playTrackUri(target.uri, { contextUri: ctxUri, index: target.index });
      return true;
    };

    document.addEventListener(
      "click",
      (e) => {
        // Queue card More Options (...) button or Play/Pause click
        const qMoreBtn = e.target?.closest?.(".pu-qn-more");
        if (qMoreBtn) {
          const li = qMoreBtn.closest(".pu-queue-nowplaying, .pu-queue-next-item");
          const uri = li?.dataset?.puUri;
          if (li && isTrackUri(uri)) {
            e.preventDefault();
            e.stopPropagation();
            const meta = metadataCache.get(uri) || activeSession?.meta || { uri };
            openTrackContextMenu(e, qMoreBtn, {
              ...meta,
              uri,
              contextUri: li.dataset.puContext || activeSession?.contextUri || null,
              index: li.dataset.puIndex !== undefined ? Number(li.dataset.puIndex) : activeSession?.index ?? null,
            });
          }
          return;
        }

        const qNowItem = e.target?.closest?.(".pu-queue-nowplaying");
        if (qNowItem && e.target?.closest?.(".pu-qn-cover-btn")) {
          e.preventDefault();
          e.stopPropagation();
          togglePlayPause();
          return;
        }

        // Click on Queue injected upcoming track (cover button or row)
        const queueItem = e.target?.closest?.(".pu-queue-next-item");
        if (queueItem) {
          lastManualActionAt = Date.now();
          e.preventDefault();
          e.stopPropagation();
          const uri = queueItem.dataset.puUri;
          const ctxUri = queueItem.dataset.puContext || null;
          const idx = queueItem.dataset.puIndex !== undefined ? Number(queueItem.dataset.puIndex) : null;
          if (isTrackUri(uri)) {
            if (queueItem.dataset.puPlayable === "true") {
              void playNativeInContext(uri, ctxUri, idx);
            } else {
              void playTrackUri(uri, { contextUri: ctxUri, index: idx });
            }
          }
          return;
        }

        // Click on unavailable row's play button or subtle icon badge
        const playBtn = e.target?.closest?.(
          '[data-pu-unplayable="true"] .main-trackList-rowImagePlayButton, [data-pu-unplayable="true"] .pu-row-sign'
        );
        if (playBtn) {
          lastManualActionAt = Date.now();
          const row = playBtn.closest('[role="row"][data-pu-unplayable="true"]');
          if (row) {
            e.preventDefault();
            e.stopPropagation();
            playTrackFromRow(row);
          }
          return;
        }

        const anyRow = e.target?.closest?.('main [role="row"][aria-rowindex]');
        if (anyRow && e.target?.closest?.(".main-trackList-rowImagePlayButton")) {
          lastManualActionAt = Date.now();
          const fiber = readRowFiberInfo(anyRow);
          if (fiber?.contextUri) preloadContext(fiber.contextUri);
          if (fiber?.uri && typeof fiber.index === "number") {
            lastNativeTrack = {
              uri: fiber.uri,
              contextUri: fiber.contextUri,
              index: fiber.index,
              duration: 0,
              progress: 0,
              at: Date.now(),
            };
          }
        }

        const actionPlay = e.target?.closest?.(CONTEXT_PLAY_BUTTON_SELECTOR);
        if (actionPlay) {
          lastManualActionAt = Date.now();

          // Starting a playlist/album must not make Spotify visibly skip through
          // greyed-out tracks. Intercept Play only when the first track needs the
          // extension, then start that track directly so the UI never flickers.
          const ctxUri = getRouteContextUri();
          const shuffleOn = Boolean(Spicetify?.Player?.data?.shuffle);
          if (ctxUri && !shuffleOn) {
            const first = getContextFirstItem(ctxUri);
            const pd = Spicetify?.Player?.data;
            const nativeCtx = pd?.context?.uri || null;
            const nativePlayingThis = nativeCtx === ctxUri && pd?.isPaused === false;
            const nativePausedMidTrack =
              nativeCtx === ctxUri &&
              pd?.isPaused === true &&
              Boolean(pd?.item?.uri) &&
              (Number(Spicetify?.Player?.getProgress?.()) || 0) > 3000;
            const sessionSameCtx = Boolean(activeSession && activeSession.contextUri === ctxUri);

            if (!nativePlayingThis && !nativePausedMidTrack) {
              if (first === undefined) {
                // Tracks are still loading: take over immediately so the native
                // player cannot race ahead and flash-skip greyed-out rows.
                e.preventDefault();
                e.stopImmediatePropagation();
                void getContextTracks(ctxUri, 0, false)
                  .then((ctx) => startContextItem(ctxUri, ctx?.items))
                  .catch(() => nativePlayContext(ctxUri));
                return;
              }
              if (first && (isItemUnplayable(first) || sessionSameCtx)) {
                e.preventDefault();
                e.stopImmediatePropagation();
                if (sessionSameCtx) {
                  togglePlayPause();
                } else if (isItemUnplayable(first)) {
                  void playTrackUri(first.uri, { contextUri: ctxUri, index: first.index });
                } else {
                  void playNativeInContext(first.uri, ctxUri, first.index);
                }
                return;
              }
            }
          }

          const allRows = Array.from(
            document.querySelectorAll('main [role="row"][aria-rowindex]:not(.main-trackList-trackListHeaderRow)')
          );
          if (allRows.length > 0 && allRows.every((r) => r.dataset.puUnplayable === "true")) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (activeSession?.meta?.uri === allRows[0].dataset.puUri) {
              togglePlayPause();
            } else {
              playTrackFromRow(allRows[0]);
            }
            return;
          }
        }

        const skipBackBtn = e.target?.closest?.('[data-testid="control-button-skip-back"]');
        if (skipBackBtn) {
          lastManualActionAt = Date.now();
          if (activeSession) {
            e.preventDefault();
            e.stopPropagation();
            void stepContextTrack(-1);
          } else {
            tryInterceptNativeSkip(-1, e);
          }
          return;
        }

        const skipFwdBtn = e.target?.closest?.('[data-testid="control-button-skip-forward"]');
        if (skipFwdBtn) {
          lastManualActionAt = Date.now();
          if (activeSession) {
            e.preventDefault();
            e.stopPropagation();
            void stepContextTrack(1);
          } else {
            tryInterceptNativeSkip(1, e);
          }
        }
      },
      true
    );

    document.addEventListener(
      "dblclick",
      (e) => {
        const row = e.target?.closest?.('main [role="row"][aria-rowindex]');
        if (!row) return;
        lastManualActionAt = Date.now();
        const fiber = readRowFiberInfo(row);
        if (fiber?.contextUri) preloadContext(fiber.contextUri);
        if (row.dataset.puUnplayable === "true") {
          if (e.target.closest("a, button, input")) return;
          e.preventDefault();
          e.stopPropagation();
          playTrackFromRow(row);
        } else if (fiber?.uri && typeof fiber.index === "number") {
          lastNativeTrack = {
            uri: fiber.uri,
            contextUri: fiber.contextUri,
            index: fiber.index,
            duration: 0,
            progress: 0,
            at: Date.now(),
          };
        }
      },
      true
    );

    document.addEventListener(
      "contextmenu",
      (e) => {
        const qItem = e.target?.closest?.(".pu-queue-nowplaying, .pu-queue-next-item");
        if (qItem) {
          const uri = qItem.dataset.puUri;
          if (isTrackUri(uri)) {
            e.preventDefault();
            e.stopPropagation();
            const meta = metadataCache.get(uri) || activeSession?.meta || { uri };
            openTrackContextMenu(e, qItem, {
              ...meta,
              uri,
              contextUri: qItem.dataset.puContext || activeSession?.contextUri || null,
              index: qItem.dataset.puIndex !== undefined ? Number(qItem.dataset.puIndex) : activeSession?.index ?? null,
            });
          }
          return;
        }

        const barLeft = e.target?.closest?.(".pu-mirror-left");
        if (barLeft && activeSession?.meta?.uri) {
          e.preventDefault();
          e.stopPropagation();
          openTrackContextMenu(e, barLeft, {
            ...activeSession.meta,
            contextUri: activeSession.contextUri,
            index: activeSession.index,
          });
        }
      },
      true
    );

    document.addEventListener(
      "keydown",
      (e) => {
        if (!activeSession || e.code !== "Space") return;
        if (e.target?.closest?.("input, textarea, select, [contenteditable='true']")) return;
        e.preventDefault();
        e.stopPropagation();
        togglePlayPause();
      },
      true
    );

    window.addEventListener("message", handleYouTubeMessage);

    let scanTimer = null;
    const scheduleScan = () => {
      if (isMutatingDom || scanTimer) return;
      scanTimer = setTimeout(() => {
        scanTimer = null;
        scanVisibleRows();
      }, 90);
    };

    const observer = new MutationObserver((mutations) => {
      if (isMutatingDom || scanTimer) return;
      const relevant = mutations.some((m) => {
        const t = m.target?.nodeType === 1 ? m.target : m.target?.parentElement;
        if (!t) return true;
        return !t.closest?.(".pu-mirror-pos, .pu-mirror-dur, .pu-mirror-bar, .pu-yt-host, .pu-mirror-play");
      });
      if (relevant) scheduleScan();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-rowindex"],
    });
    document.addEventListener("scroll", scheduleScan, true);
    scanVisibleRows();

    // Tippy creates a fresh hover card on every hover and React fills it in
    // shortly after it is attached, so watch each card until it is removed.
    const watchedHoverCards = new WeakSet();
    const watchHoverCard = (root) => {
      if (watchedHoverCards.has(root)) return;
      watchedHoverCards.add(root);
      const run = () => {
        if (!root.isConnected) return false;
        try {
          patchSkipHoverCard(root);
        } catch {}
        return true;
      };
      run();
      const inner = new MutationObserver(() => {
        if (!run()) inner.disconnect();
      });
      inner.observe(root, { childList: true, subtree: true, characterData: true });
    };
    const hoverCardObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.matches?.("[data-tippy-root]")) {
            watchHoverCard(node);
            continue;
          }
          node.querySelectorAll?.("[data-tippy-root]").forEach(watchHoverCard);
        }
      }
    });
    hoverCardObserver.observe(document.body, { childList: true, subtree: true });

    // React can re-render the action bar after our scan and discard the
    // data-pu-* state, leaving the Play button visually stale. A cheap pass
    // keeps the icon/title/pause state honest without rescanning every row.
    if (!actionBarSyncTimer) {
      actionBarSyncTimer = setInterval(() => refreshActionBarPlayState(), 1000);
    }
  }

  function registerContextMenu() {
    if (contextMenuRegistered) return;
    if (!Spicetify?.ContextMenu?.Item) return;

    new Spicetify.ContextMenu.Item(
      "Play Unavailable Track",
      (uris) => {
        if (uris?.[0]) {
          lastManualActionAt = Date.now();
          void playTrackUri(uris[0], {});
        }
      },
      (uris) => {
        if (!uris || uris.length !== 1 || !isTrackUri(uris[0])) return false;
        const cached = trackCache.get(uris[0]);
        if (cached) return cached.isPlayable === false;
        return metadataCache.get(uris[0])?.playable === false;
      },
      "play"
    ).register();

    contextMenuRegistered = true;
  }

  function attachPlayerAndRouteSync() {
    if (!playerSyncAttached && Spicetify?.Player?.addEventListener) {
      const snapshotNativeTrack = () => {
        const d = Spicetify.Player.data;
        const uri = d?.item?.uri;
        const ctxUri = d?.context?.uri || null;
        if (!uri || activeSession) return;
        if (ctxUri) preloadContext(ctxUri);
        const idx =
          typeof d?.index?.itemIndex === "number"
            ? d.index.itemIndex
            : lastNativeTrack?.uri === uri && lastNativeTrack?.contextUri === ctxUri
            ? lastNativeTrack.index
            : null;
        lastNativeTrack = {
          uri,
          contextUri: ctxUri,
          index: idx,
          duration: Number(d?.duration) || Number(Spicetify.Player?.getDuration?.()) || 0,
          progress: Number(Spicetify.Player?.getProgress?.()) || Number(d?.positionAsOfTimestamp) || 0,
          at: Date.now(),
        };
      };

      const onNativePlayPause = () => {
        if (Spicetify.Player.data?.isPaused === false) {
          if (activeSession) {
            playRequestSeq++;
            stopPlayback(true);
          } else {
            clearLastSession();
            snapshotNativeTrack();
          }
        } else {
          snapshotNativeTrack();
        }
      };

      const onNativeSongChange = async () => {
        const d = Spicetify.Player.data;
        const prev = lastNativeTrack;
        if (activeSession && d?.isPaused === false) {
          playRequestSeq++;
          stopPlayback(true);
          return;
        }
        if (!activeSession && d?.isPaused === false) {
          clearLastSession();
        }
        const newUri = d?.item?.uri;
        const ctxUri = d?.context?.uri || null;
        if (ctxUri) preloadContext(ctxUri);

        if (
          !activeSession &&
          !d?.shuffle &&
          prev?.uri &&
          newUri &&
          newUri !== prev.uri &&
          ctxUri &&
          ctxUri === prev.contextUri &&
          Date.now() - lastManualActionAt > 1200 &&
          prev.duration > 0 &&
          (prev.duration - prev.progress <= 6500 ||
            (prev.progress <= 3000 && Date.now() - (Number(prev.at) || 0) < 5000))
        ) {
          const ctx = await getContextTracks(ctxUri, prev.index || 0, false);
          if (ctx?.items?.length) {
            const prevPos = resolveCurrentPosition(ctx.items, prev.uri, prev.index);
            const newPos = resolveCurrentPosition(ctx.items, newUri, null);
            if (
              prevPos >= 0 &&
              newPos > prevPos + 1 &&
              ctx.items.slice(prevPos + 1, newPos).every((t) => isItemUnplayable(t))
            ) {
              const skipped = ctx.items[prevPos + 1];
              if (skipped && isTrackUri(skipped.uri)) {
                pauseNativeSpotify();
                metadataCache.set(skipped.uri, {
                  ...(metadataCache.get(skipped.uri) || {}),
                  uri: skipped.uri,
                  name: skipped.name,
                  artists: skipped.artists,
                  artistObjects: skipped.artistObjects,
                  albumUri: skipped.albumUri,
                  durationMs: skipped.durationMs,
                  cover: skipped.cover,
                  playable: false,
                });
                void playTrackUri(skipped.uri, { contextUri: ctxUri, index: skipped.index });
                return;
              }
            }
          }
        }

        snapshotNativeTrack();
        syncQueuePanel();
      };

      Spicetify.Player.addEventListener("onplaypause", onNativePlayPause);
      Spicetify.Player.addEventListener("songchange", () => void onNativeSongChange());
      Spicetify.Player.addEventListener("onprogress", () => {
        if (!activeSession && Spicetify.Player.data?.isPaused === false) {
          snapshotNativeTrack();
        }
      });
      snapshotNativeTrack();
      playerSyncAttached = true;
    }

    const preloadCurrentRoute = () => {
      const path = Spicetify?.Platform?.History?.location?.pathname || "";
      const m = path.match(/^\/(playlist|album)\/([A-Za-z0-9]+)$/);
      if (m) preloadContext(`spotify:${m[1]}:${m[2]}`);
      else if (path.startsWith("/collection/tracks")) preloadContext(getLikedSongsUri() || "spotify:collection:tracks");
    };

    if (!routeListenerAttached && Spicetify?.Platform?.History?.listen) {
      Spicetify.Platform.History.listen(() => {
        preloadCurrentRoute();
        setTimeout(scanVisibleRows, 250);
      });
      routeListenerAttached = true;
    }
    preloadCurrentRoute();
  }

  async function restoreLastSessionOnStartup() {
    let lsSaved = null;
    try {
      const raw = localStorage.getItem(STORAGE_LAST_SESSION);
      if (raw) lsSaved = JSON.parse(raw);
    } catch {}
    const idbSaved = await idbReadLastSession().catch(() => null);
    const saved =
      lsSaved && idbSaved
        ? (Number(idbSaved.savedAt) || 0) > (Number(lsSaved.savedAt) || 0)
          ? idbSaved
          : lsSaved
        : idbSaved || lsSaved;
    if (!saved?.meta?.uri || !isTrackUri(saved.meta.uri)) return;
    if (Date.now() - (Number(saved.savedAt) || 0) > 30 * 24 * 60 * 60 * 1000) return;

    for (let i = 0; i < 60; i++) {
      if (activeSession) return;
      if (ensurePlaybarMirrors()) break;
      await new Promise((r) => setTimeout(r, 200));
    }

    if (activeSession) return;
    if (Spicetify?.Player?.data?.isPaused === false) {
      clearLastSession();
      return;
    }

    metadataCache.set(saved.meta.uri, saved.meta);
    if (saved.contextUri) preloadContext(saved.contextUri);

    const restored = applyImmediatePlaybarSession(saved.meta, saved.contextUri || null, saved.index, {
      paused: true,
      currentTime: Number(saved.currentTime) || 0,
      duration: Number(saved.duration) || (saved.meta.durationMs ? Math.round(saved.meta.durationMs / 1000) : 0),
      candidates: Array.isArray(saved.candidates) ? saved.candidates : [],
      candIndex: Number(saved.candIndex) || 0,
      skipPersist: true,
    });

    if (restored && (!saved.candidates || !saved.candidates.length)) {
      void findYouTubeCandidates(saved.meta).then((cands) => {
        if (activeSession?.meta?.uri === saved.meta.uri && !activeSession.candidates.length) {
          activeSession.candidates = cands || [];
          activeSession.candIndex = 0;
          persistLastSession(true);
        }
      });
    }
  }

  async function init() {
    for (let i = 0; i < 80; i++) {
      if (
        window.Spicetify?.ContextMenu?.Item &&
        window.Spicetify?.Platform?.GraphQLLoader &&
        window.Spicetify?.GraphQL?.Definitions &&
        window.Spicetify?.Player
      ) {
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
    }

    window.addEventListener("beforeunload", () => persistLastSession(true));
    window.addEventListener("pagehide", () => persistLastSession(true));
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") persistLastSession(true);
    });

    attachDomListeners();
    registerContextMenu();
    attachPlayerAndRouteSync();
    loadDirectAudioCache();
    void restoreLastSessionOnStartup();
    console.log(`[play-unavailable] v${VERSION} loaded`);
  }

  void init();
})();
