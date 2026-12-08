// NAME: Play Unavailable
// AUTHOR: achrafguemati
// DESCRIPTION: Play greyed-out and unavailable Spotify tracks seamlessly with subtle availability indicators, Queue Next-Up sync, and default Playbar controls.

(function PlayUnavailable() {
  if (window.__playUnavailableRegistered) return;
  window.__playUnavailableRegistered = true;

  const VERSION = "1.17.0";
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
  const STORAGE_LOUDNESS = "pu:loudness:v1";
  const STORAGE_INVIDIOUS = "pu:invidious:v1";
  const INVIDIOUS_DISCOVERY_TTL = 6 * 60 * 60 * 1000;
  // Loudness normalisation. Tracks are measured with a BS.1770-style
  // K-weighting filter and pulled towards a Spotify-like -14 LUFS. The meter
  // reads a downmixed signal, which sits ~3 dB below the stereo sum the LUFS
  // standard uses, so the internal target is -17 dBFS on that meter.
  const NORMALIZE_TARGET_DB = -17;
  const NORMALIZE_MAX_BOOST_DB = 6;
  const NORMALIZE_MAX_CUT_DB = -9;
  const LOUDNESS_BLOCK_MS = 120;
  const AD_MAX_WAIT_MS = 5 * 60 * 1000;
  const UNCONFIRMED_MAX_MS = 180 * 1000;
  const TRACK_DEFS = ["getTrack", "queryTrack", "fetchTrack", "track"];
  const SEARCH_DEFS = ["searchDesktop", "searchModalResults", "searchTracks"];

  const PIPED_INSTANCES = [
    "https://api.piped.private.coffee",
    "https://pipedapi.ducks.party",
  ];
  // Only public instance that currently serves the API with CORS. It is a
  // fallback tier: Piped answers first, this host only when Piped is empty.
  const INVIDIOUS_INSTANCES = [
    "https://yt.chocolatemoo53.com",
  ];
  // A provider that just failed is skipped for a while instead of costing every
  // search another timeout. Its results were empty anyway, so skipping it does
  // not change which video wins.
  const PROVIDER_REST_MS = 5 * 60 * 1000;
  const PROVIDER_REST_SHORT_MS = 60 * 1000;
  const providerRest = new Map();
  const INVIDIOUS_REST_MS = 60 * 1000;
  const invidiousRest = new Map();
  const invidiousOkAt = new Map();
  // Consecutive failures per host. A dead host used to be retried every minute
  // and cost every play a three second timeout; the count lets the rest grow
  // (60 s, 3 min, 9 min, capped at 30 min) and collapse back to zero on the
  // first success.
  const invidiousFailCount = new Map();

  // The official Spacetoon channel's auto-generated "Songs" playlist. The
  // search providers often hide these uploads (geo/region dependent), yet they
  // are the reference version of a Spacetoon theme. The list rarely changes,
  // so it is fetched once and cached for a day.
  const SPACETOON_CHANNEL_ID = "UCuQKih3Ac3NABADQKQdeV6A";
  const SPACETOON_SONGS_PLAYLIST = "PLbwI0LE0f2MGGf4-6FKuKXBCpvceLNjV8";
  const SPACETOON_CATALOG_TTL = 24 * 60 * 60 * 1000;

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
    "8d",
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

  // Uploads that are not the song itself: scenes, sketches, nostalgia
  // montages, TV-schedule clips, interviews, etc. These must never win over
  // an actual song upload.
  const CLIP_MARKERS = [
    "ذكريات",
    "سكيتش",
    "كشف",
    "تحولات",
    "مشهد",
    "مشاهد",
    "مقطع",
    "مقاطع",
    "لقطات",
    "حلقه",
    "حلقة",
    "حلقات",
    "الحلقه",
    "الحلقة",
    "برنامج",
    "لقاء",
    "كواليس",
    "اعلان",
    "إعلان",
    "تيزر",
    "فاصل",
    "مواعيد",
    "تشاهدون",
    "تحدي",
    "مقتطف",
    "مدبلج",
    "ميدلي",
    "medley",
    // Scene/moment cuts, recaps and re-encoded audio are not the song itself.
    "لحظة",
    "ملخص",
    "slowed",
    "reverb",
    "8d",
    "nightcore",
    "cover",
    "راب",
    "dance mix",
    "ريمكس",
    "remix",
    "challenge",
    "compilation",
    "بدون موسيقي",
    "بدون موسيقى",
    "كاريوكي",
    "karaoke",
    "مسرعه",
    "مسرعة",
    "بطيئه",
    "بطيئة",
  ];

  // Words that signal a real song/theme upload.
  const SONG_MARKERS = [
    "اغنيه",
    "اغنية",
    "أغنية",
    "شاره",
    "شارة",
    "مقدمه",
    "مقدمة",
    "opening",
    "intro",
    "official audio",
    "official video",
    "official lyric",
    "lyrics",
    "كلمات",
    "vevo",
    "topic",
    "song",
  ];

  // Different instalments of the same franchise are different songs.
  const SEQUEL_MARKERS = [
    "زد",
    "كاي",
    "z",
    "kai",
    "سوبر",
    "super",
    "gt",
    "شيبودن",
    "shippuden",
    "الموسم",
    "موسم",
    "season",
    "بروثيرود",
    "brotherhood",
    "جديد",
    "جديده",
    "new",
  ];

  // Words that decorate a song title but do not change which song it is.
  const DECORATION_WORDS = new Set(
    [
      "شاره", "بدايه", "نهايه", "اغنيه", "مع", "الكلمات", "كلمات", "بدون",
      "موسيقي", "official", "audio", "video", "lyrics", "lyric", "clip",
      "opening", "intro", "ending", "ost", "hd", "hq", "4k", "remaster",
      "remastered", "version", "clean", "explicit", "سبيس", "تون", "سبيستون",
      "spacetoon", "كرتون", "انمي", "anime", "tv", "full", "song", "track",
      "topic", "vevo", "music", "قناه", "channel", "حفله", "live", "لايف",
      "concert", "من", "في", "علي", "الي", "و", "the", "a", "of", "and",
      "feat", "ft", "with", "اصلي", "اصليه", "رسمي", "رسميه", "كامل", "كامله",
      "قديم", "قديمه", "جديد", "جديده", "new",
    ].map((w) => normalizeText(w))
  );

  function stemWord(word) {
    let s = String(word || "");
    if (s.length > 3 && s.startsWith("ال")) s = s.slice(2);
    if (s.length > 4 && s.endsWith("ات")) s = s.slice(0, -2);
    if (s.length > 3 && s.endsWith("ه")) s = s.slice(0, -1);
    return s;
  }

  // Title matching only folds the plural/singular difference. The definite
  // article stays significant here, otherwise "محقق كونان" would start
  // matching "المحقق كونان" and could promote a lyrics montage.
  function pluralStem(word) {
    let s = String(word || "");
    if (s.length > 4 && s.endsWith("ات")) s = s.slice(0, -2);
    if (s.length > 3 && s.endsWith("ه")) s = s.slice(0, -1);
    return s;
  }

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
// A CORS-enabled element is needed for the Web Audio meter, but a direct
// googlevideo URL refuses to load when CORS is requested. The two cases need
// separate elements: a media element that has fed a Web Audio graph can never
// play a non-CORS source afterwards.
let audioElCors = true;
  let audioStream = null;
  let audioLoadSeq = 0;
  let audioEngineMode = "none"; // "native" | "mse"
  // True while the native element is playing a URL restored from an earlier
  // run. Those are the most likely to stall, so they get a short leash.
  let nativeStreamRestored = false;
  let audioGraph = null;
  let audioGraphFailed = false;
  let audioGraphSilentSince = 0;
  let loudnessMeter = null;
  let loudnessTimer = null;
  let loudnessGainDb = 0;
  let currentLoudnessDb = null;
  const streamRetryStage = new Map();
  const loudnessCache = new Map();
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
  let pendingYtCommands = [];
  let lastMuteHealAt = 0;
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

  let debugEnabled = null;
  function debugOn() {
    if (debugEnabled !== null) return debugEnabled;
    debugEnabled = Boolean(window.__PU_DEBUG);
    if (!debugEnabled) {
      try {
        debugEnabled = localStorage.getItem("pu:debug") === "1";
      } catch {
        debugEnabled = false;
      }
    }
    return debugEnabled;
  }

  function debugLog(...args) {
    if (!debugOn()) return;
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

  // Lightweight startup timeline. Only active while debugging so the normal
  // path pays nothing for it.
  let playTimeline = null;
  function playMark(name) {
    if (!debugOn() || !playTimeline) return;
    playTimeline.marks.push([name, Math.round(performance.now() - playTimeline.t0)]);
  }
  function playTimelineStart() {
    if (!debugOn()) return;
    playTimeline = { t0: performance.now(), marks: [] };
  }
  function playTimelineDump() {
    if (!playTimeline) return;
    debugLog("timeline", playTimeline.marks);
    playTimeline = null;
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
      // Fold Arabic so hamza/alef/ya/ta-marbuta variants compare equal.
      .replace(/[\u064B-\u065F\u0670]/g, "")
      .replace(/\u0640/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/ء/g, "")
      .replace(/[\[\(][^\]\)]*(?:feat|ft|with|official|audio|video|remaster|version|clean|explicit)[^\]\)]*[\]\)]/gi, " ")
      .replace(/[^a-z0-9\u0600-\u06ff\u0400-\u04ff]+/gi, " ")
      .replace(/\s+/g, " ")
      // Transliterations of foreign titles vary ("وان بيس" / "ون بيس"). Fold
      // the standalone token only, so normal words are untouched.
      .replace(/(^|\s)وان(?=\s|$)/g, "$1ون")
      .trim();
  }

  function cleanTitleForQuery(title) {
    return String(title || "")
      // Drop a leading "(Live)" / "[Live]" marker so the title/search uses the
      // bare song name, e.g. "(Live) داي الشجاع" -> "داي الشجاع".
      .replace(/^\s*[\[\(]\s*(?:live|لايف|حفلة|حفله|حفل|concert)(?:\s+(?:version|edit|recording|session))?\s*[\]\)]\s*/i, "")
      .replace(/\s*[\[\(](?:feat\.?|ft\.?|with)\s+[^\]\)]+[\]\)]/gi, "")
      .replace(/\s+-\s+(?:remaster(?:ed)?|single version|album version|explicit|clean).*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  // YouTube often uploads a theme under its singular name while Spotify uses
  // the plural: "حكايات فرحان" on Spotify, "حكاية فرحان" on YouTube.
  function singularizeArabicTitle(title) {
    return String(title || "").replace(/([\u0600-\u06FF]{3,})ات(?=\s|$)/g, "$1ة");
  }

  // The candidate title names the same work even when one side uses a plural
  // or another Arabic inflection. Extra words are handled separately by the
  // theme cleanliness check.
  function titleMatchesTarget(title, target) {
    const t = normalizeText(title);
    const g = normalizeText(target);
    if (!g) return false;
    if (t === g || t.startsWith(g + " ") || t.endsWith(" " + g)) return true;
    const targetWords = g.split(" ").filter((w) => w.length >= 2);
    if (!targetWords.length) return false;
    const stems = new Set(t.split(" ").filter(Boolean).map(pluralStem));
    return targetWords.every((w) => stems.has(pluralStem(w)));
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
      if (!res.ok) {
        const error = new Error(`HTTP ${res.status}`);
        // Callers use `status` to tell "the host answered" from "the host is
        // dead"; a 5xx for one video does not mean the instance is broken.
        error.status = res.status;
        try {
          error.payload = (await res.text()).slice(0, 300);
        } catch {}
        throw error;
      }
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
      .map((it, rank) => {
        const videoId = extractYouTubeId(it.url);
        if (!videoId) return null;
        return {
          videoId,
          title: it.title || "",
          channel: it.uploaderName || "",
          channelId: parseChannelId(it.uploaderUrl),
          verified: Boolean(it.uploaderVerified),
          duration: Number(it.duration) || 0,
          views: Number(it.views) || 0,
          rank,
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
      .map((it, rank) => {
        const videoId = extractYouTubeId(it.videoId);
        if (!videoId) return null;
        return {
          videoId,
          title: it.title || "",
          channel: it.author || "",
          channelId: it.authorId || "",
          verified: Boolean(it.authorVerified),
          duration: Number(it.lengthSeconds) || 0,
          views: Number(it.viewCount) || 0,
          rank,
        };
      })
      .filter(Boolean);
  }

  // The official Spacetoon channel keeps every theme in one auto-generated
  // "Songs" playlist. Fetching it once is the only reliable way to reach the
  // uploads that search providers drop ("ون بيس", "أدغال الديجيتال", "ريمي").
  let spacetoonCatalog = null;
  let spacetoonCatalogAt = 0;
  let spacetoonCatalogPromise = null;

  async function loadSpacetoonCatalog() {
    const fresh = spacetoonCatalog && Date.now() - spacetoonCatalogAt < SPACETOON_CATALOG_TTL;
    if (fresh) return spacetoonCatalog;
    if (spacetoonCatalogPromise) return spacetoonCatalogPromise;

    spacetoonCatalogPromise = (async () => {
      const cached = await idbGetValue("spacSongs:v1").catch(() => null);
      if (
        Array.isArray(cached?.items) &&
        cached.items.length &&
        Date.now() - (Number(cached.at) || 0) < SPACETOON_CATALOG_TTL
      ) {
        spacetoonCatalog = cached.items;
        spacetoonCatalogAt = Number(cached.at) || 0;
        return spacetoonCatalog;
      }
      const reads = INVIDIOUS_INSTANCES.map(async (base) => {
        const data = await fetchJsonWithTimeout(
          `${base}/api/v1/playlists/${SPACETOON_SONGS_PLAYLIST}?fields=title,videos`,
          8000
        );
        const videos = Array.isArray(data?.videos) ? data.videos : [];
        const items = videos
          .filter((video) => video?.videoId && video.type !== "playlist")
          .map((video, index) => ({
            videoId: extractYouTubeId(video.videoId),
            title: video.title || "",
            channel: video.author || "Spacetoon",
            channelId: parseChannelId(video.authorId) || SPACETOON_CHANNEL_ID,
            verified: true,
            duration: Number(video.lengthSeconds) || 0,
            views: 0,
            rank: 200 + index,
            catalog: true,
          }))
          .filter((video) => video.videoId);
        if (!items.length) throw new Error("Empty Spacetoon catalog");
        return items;
      });
      const items = await Promise.any(reads);
      spacetoonCatalog = items;
      spacetoonCatalogAt = Date.now();
      idbSetValue("spacSongs:v1", { items, at: spacetoonCatalogAt });
      return items;
    })().finally(() => {
      spacetoonCatalogPromise = null;
    });
    return await spacetoonCatalogPromise;
  }

  // Playlist entries carry no view count, and Invidious' video endpoint is too
  // slow for startup. This public counter answers in ~100 ms and picks the most
  // watched official upload among several parts of the same show.
  const viewCountCache = new Map();
  const VIEW_COUNT_TTL = 6 * 60 * 60 * 1000;

  async function fetchVideoViewCount(videoId) {
    if (!videoId) return 0;
    const cached = viewCountCache.get(videoId);
    if (cached && Date.now() - cached.at < VIEW_COUNT_TTL) return cached.views;
    try {
      const data = await fetchJsonWithTimeout(
        `https://returnyoutubedislikeapi.com/votes?videoId=${encodeURIComponent(videoId)}`,
        2200
      );
      const views = Number(data?.viewCount);
      if (!Number.isFinite(views) || views < 0) throw new Error("No view count");
      viewCountCache.set(videoId, { views, at: Date.now() });
      return views;
    } catch {
      viewCountCache.set(videoId, { views: 0, at: Date.now() - VIEW_COUNT_TTL / 2 });
      return 0;
    }
  }

  // A channel name alone can be faked. Subscriber counts (cached) separate a
  // real artist profile from a throwaway look-alike account.
  const channelSubsCache = new Map();
  const CHANNEL_SUBS_TTL = 6 * 60 * 60 * 1000;

  function parseChannelId(raw) {
    const match = /UC[\w-]{20,}/.exec(String(raw || ""));
    return match ? match[0] : "";
  }

  function extractChannelId(candidate) {
    return candidate.channelId || parseChannelId(candidate.uploaderUrl || candidate.authorId || "");
  }

  async function fetchChannelSubs(channelId) {
    if (!channelId) return null;
    const cached = channelSubsCache.get(channelId);
    if (cached && Date.now() - cached.at < CHANNEL_SUBS_TTL) return cached.value;
    const reads = [
      ...PIPED_INSTANCES.map(async (base) => {
        const data = await fetchJsonWithTimeout(`${base}/channel/${channelId}`, 2000);
        const subs = Number(data?.subscriberCount);
        if (!(Number.isFinite(subs) && subs >= 0)) throw new Error("no subs");
        return subs;
      }),
      ...INVIDIOUS_INSTANCES.map(async (base) => {
        const data = await fetchJsonWithTimeout(`${base}/api/v1/channels/${channelId}`, 2000);
        const subs = Number(data?.subCount);
        if (!(Number.isFinite(subs) && subs >= 0)) throw new Error("no subs");
        return subs;
      }),
    ];
    try {
      const subs = await Promise.any(reads);
      channelSubsCache.set(channelId, { value: subs, at: Date.now() });
      return subs;
    } catch {
      channelSubsCache.set(channelId, { value: null, at: Date.now() });
      return null;
    }
  }

  // Only artist-named channels need this, and only when YouTube has not already
  // verified them. Cap the lookups so a search never waits on many channels.
  async function attachChannelSubs(candidates, meta) {
    if (isThemeTrack(meta)) return;
    const ids = new Set();
    for (const candidate of candidates) {
      if (candidate.verified) continue;
      if (!isArtistChannel(candidate, meta)) continue;
      const channelId = extractChannelId(candidate);
      if (channelId) ids.add(channelId);
      if (ids.size >= 4) break;
    }
    if (!ids.size) return;
    const values = new Map();
    const lookup = Promise.all(
      [...ids].map(async (channelId) => {
        values.set(channelId, await fetchChannelSubs(channelId));
      })
    );
    await Promise.race([lookup, new Promise((resolve) => setTimeout(resolve, 1200))]);
    for (const candidate of candidates) {
      const channelId = extractChannelId(candidate);
      if (channelId && values.has(channelId)) candidate.channelSubs = values.get(channelId);
    }
  }

  // Topic channels are generated by YouTube and verified channels are confirmed
  // by it. Any other channel claiming the artist's name needs a real audience;
  // a handful of subscribers is a look-alike and loses to the most-viewed song.
  function channelLooksReal(candidate) {
    const channel = normalizeText(candidate.channel || candidate.uploader || "");
    if (/(?:^|\s)topic$/.test(channel)) return true;
    if (candidate.verified) return true;
    const subs = Number(candidate.channelSubs);
    return Number.isFinite(subs) && subs >= 1000;
  }

  // "الجزء"/"الموسم" variants are different songs. For a base theme, use the
  // first song in the search list, in YouTube order. This includes instalment
  // uploads: whatever the list shows first is the version people mean. A
  // specific instalment track keeps the normal scoring so that part wins.
  const PART_MARKER_RE = /الجز|الموسم|موسم|season|part/i;
  // "شارة النهاية" is a different song from "شارة البداية", yet normalisation
  // drops both labels and leaves the show name, so the ending theme used to
  // beat the real opening. Keep the two editions apart unless the Spotify
  // title names the same one.
  const ENDING_EDITION_RE = /(?:^|\s)(?:النهايه|نهايه|نهاية|النهاية|ending|end)(?:\s|$)/i;

  function hasMismatchedEdition(title, targetTitle) {
    const cand = normalizeText(title);
    const target = normalizeText(targetTitle);
    return ENDING_EDITION_RE.test(cand) && !ENDING_EDITION_RE.test(target);
  }

  function hasMarker(text, markers) {
    for (const marker of markers) {
      const norm = normalizeText(marker);
      if (norm && text.includes(norm)) return true;
    }
    return false;
  }

  function isSongUpload(candidate) {
    const title = normalizeText(candidate.title);
    const channel = normalizeText(candidate.channel);
    return (
      hasMarker(title, SONG_MARKERS) ||
      hasMarker(channel, SONG_MARKERS) ||
      hasMarker(title, POSITIVE_MARKERS) ||
      hasMarker(channel, POSITIVE_MARKERS)
    );
  }

  function isClipUpload(candidate, targetTitle) {
    const title = normalizeText(candidate.title);
    const channel = normalizeText(candidate.channel);
    for (const marker of CLIP_MARKERS) {
      const norm = normalizeText(marker);
      if (norm && !targetTitle.includes(norm) && (title.includes(norm) || channel.includes(norm))) {
        return true;
      }
    }
    return false;
  }

  // A theme upload counts as the song itself when it is marked as a song
  // (شارة/أغنية/opening…), comes from an official Spacetoon/Tarek channel, or
  // carries theme wording in its title. Scene clips, recaps and interviews are
  // not songs even when they name the show.
  function isThemeSongUpload(candidate) {
    return (
      isSongUpload(candidate) ||
      hasThemeContext(candidate.title) ||
      isSpacetoonChannel(candidate) ||
      isTarekChannel(candidate)
    );
  }

  function isThemeTrack(meta) {
    const artists = (meta.artists || []).map(normalizeText);
    return artists.some((artist) =>
      artist.includes("spacetoon") ||
      artist.includes("سبيستون") ||
      artist.includes("سبيس تون")
    );
  }

  // Anime rap/cover channels title their uploads with the real show name, so
  // title matching alone cannot tell them apart. For a theme track, a title or
  // channel that combines "anime" with a cover/adaptation marker is not the
  // real opening.
  const THEME_COVER_MARKERS = new Set([
    "rap", "cover", "covers", "remix", "reggae", "lofi", "piano",
    "instrumental", "karaoke", "nightcore", "slowed", "reverb", "8d",
    "tribute", "parody", "fanmade",
  ]);

  function isThemeCoverUpload(candidate) {
    const text = normalizeText(
      `${candidate.channel || candidate.uploader || ""} ${candidate.title || ""}`
    );
    const words = new Set(text.split(" ").filter(Boolean));
    if (!words.has("anime")) return false;
    for (const marker of THEME_COVER_MARKERS) {
      if (words.has(marker)) return true;
    }
    return false;
  }

  // Words that appear in theme uploads but do not name another song:
  // "الجزء الثاني", "شارة العمل", "opening", "TV size", ...
  const THEME_FILLER_WORDS = new Set(
    [
      "جز", "اول", "اولي", "ثاني", "ثانيه", "ثالث", "ثالثه",
      "رابع", "رابعه", "خامس", "خامسه", "سادس", "اخير", "اخيره",
      "عمل", "نسخه", "كورس", "part", "season", "version", "opening",
      "ending", "theme", "ost", "op", "ed", "tv", "size", "ver",
      "vol", "volume", "first", "second", "third", "fourth", "fifth",
      "final", "last",
    ].map((w) => normalizeText(w))
  );

  // Significant words a candidate adds to the show title. A clean theme
  // upload is the show name (plus artist, decoration, or instalment words).
  // Anything else ("دروب ريمي", "أمي كم أهواها") is another song. Channel
  // names are not trusted: a fan channel can smuggle its own name into the
  // title and make a different song look clean.
  function extraThemeTitleWords(title, targetTitle, artists) {
    const words = normalizeText(title).split(" ").filter(Boolean);
    const allowed = new Set();
    const add = (word) => {
      if (!word) return;
      allowed.add(word);
      allowed.add(stemWord(word));
    };
    for (const word of targetTitle.split(" ")) add(word);
    for (const artist of artists || []) {
      for (const word of normalizeText(artist).split(" ")) add(word);
    }

    const targetIsArabic = /[\u0600-\u06FF]/.test(targetTitle);
    return words.filter((word) => {
      if (word.length < 3) return false;
      // Ignore the other script: bilingual titles are translations.
      if (/[\u0600-\u06FF]/.test(word) !== targetIsArabic) return false;
      if (allowed.has(word) || allowed.has(stemWord(word))) return false;
      if (DECORATION_WORDS.has(word) || DECORATION_WORDS.has(stemWord(word))) return false;
      if (THEME_FILLER_WORDS.has(word) || THEME_FILLER_WORDS.has(stemWord(word))) return false;
      return true;
    });
  }

  // Altered/reuploaded versions. These must never be auto-picked when the
  // Spotify track is the normal song, but stay allowed when its title asks
  // for that version (e.g. "Song (Remix)").
  const WRONG_VERSION_MARKERS = [
    "slowed", "reverb", "nightcore", "sped up", "speed up", "8d",
    "bass boosted", "karaoke", "instrumental", "cover", "remix",
    "bootleg", "mashup", "medley", "ringtone", "reaction", "tutorial",
    "piano", "guitar", "violin",
  ];

  function isWrongVersionTitle(title, targetTitle) {
    const raw = String(title || "").toLowerCase();
    const target = normalizeText(targetTitle);
    for (const marker of WRONG_VERSION_MARKERS) {
      const norm = normalizeText(marker);
      if (!norm || target.includes(norm)) continue;
      // Check the raw title: normalizeText drops whole bracketed groups such
      // as "(Official Reaction)", which would hide the marker.
      const re = new RegExp(
        `(?:^|[^a-z0-9])${norm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[^a-z0-9]|$)`
      );
      if (re.test(raw)) return true;
    }
    return false;
  }

  const THEME_CONTEXT_WORDS = new Set(
    ["شاره", "بدايه", "مقدمه", "اغنيه", "opening", "intro", "theme", "soundtrack", "ost"].map(
      (w) => normalizeText(w)
    )
  );

  function hasThemeContext(title) {
    const words = normalizeText(title).split(" ").filter(Boolean);
    for (const word of words) {
      if (THEME_CONTEXT_WORDS.has(word)) return true;
      const stem = stemWord(word);
      for (const marker of THEME_CONTEXT_WORDS) {
        if (stemWord(marker) === stem) return true;
      }
    }
    return false;
  }

  // Official/Topic/verified channels carry the real audio; fan reuploads often
  // add an intro or replace the vocal. This is only a tiebreak, never a filter.
  function isOfficialThemeChannel(candidate, meta) {
    const channel = normalizeText(candidate.channel || candidate.uploader || "");
    if (!channel) return false;
    if (/(?:^|\s)topic$/.test(channel)) return true;
    if (candidate.verified) return true;
    const compact = channel.replace(/\s+/g, "");
    return (meta.artists || [])
      .map(normalizeText)
      .some((artist) => artist && artist.replace(/\s+/g, "") === compact);
  }

  // The official Spacetoon upload is the reference audio for a Spacetoon song;
  // fan channels ("Spacetoon Legend", "أغاني سبيس تون", singer channels) are
  // not interchangeable with it.
  const SPACETOON_CHANNELS = new Set(
    ["spacetoon", "سبيستون", "spacetoon tv", "spacetoon channel", "قناه سبيستون"].map(normalizeText)
  );

  function isSpacetoonChannel(candidate) {
    const channel = normalizeText(candidate.channel || candidate.uploader || "");
    if (!channel) return false;
    if (SPACETOON_CHANNELS.has(channel)) return true;
    // Dual-named channels such as "Spacetoon - سبيستون".
    const parts = channel.split(/[-|]/).map((part) => part.trim()).filter(Boolean);
    return parts.length === 2 && parts.every((part) => SPACETOON_CHANNELS.has(part));
  }

  // Tarek Tourgane performs most (not all) of the Spacetoon themes and owns
  // the artist channels for them. Used only to recognise official uploads..
  function isTarekChannel(candidate) {
    const channel = normalizeText(candidate.channel || candidate.uploader || "");
    return Boolean(channel) && /tarek tourgane|طارق العربي طرقان/.test(channel);
  }

  // A sequel/instalment upload ("Part 3", "Season 2", "new") is a different
  // song from the base theme even when the show name matches.
  function hasMismatchedVersion(candidate, targetTitle) {
    const cand = normalizeText(candidate.title);
    const target = normalizeText(targetTitle);
    if (/الجز/.test(cand) && !/الجز/.test(target)) return true;
    const stems = (text) =>
      new Set(
        normalizeText(text)
          .split(" ")
          .filter(Boolean)
          .map(stemWord)
      );
    const candStems = stems(candidate.title);
    const targetStems = stems(targetTitle);
    return SEQUEL_MARKERS.some((marker) => {
      const stem = stemWord(normalizeText(marker));
      return stem && candStems.has(stem) && !targetStems.has(stem);
    });
  }

  // Show names often lead with a generic word ("مغامرات سوسان",
  // "حكايات فرحان"). Those words alone cannot identify the song, so drop them
  // before comparing; every remaining word must appear in the candidate title.
  const THEME_TITLE_PREFIXES = new Set([
    "مغامرات",
    "ابطال",
    "حكايات",
    "عالم",
    "رحله",
    "جزيره",
    "مدينه",
  ]);

  function sharesThemeHeadline(candidate, targetTitle) {
    const targetWords = normalizeText(targetTitle).split(" ").filter(Boolean);
    const core = targetWords.filter(
      (word) => word.length >= 3 && !THEME_TITLE_PREFIXES.has(word)
    );
    if (!core.length) return false;
    const candWords = new Set(
      normalizeText(candidate.title).split(" ").filter(Boolean).map(stemWord)
    );
    return core.every((word) => candWords.has(stemWord(word)));
  }

  function isOfficialThemeArtist(candidate) {
    return isSpacetoonChannel(candidate) || isTarekChannel(candidate);
  }

  // A concert taping ("كوميك كون دبي", "حفلة ...") is not the studio theme, and
  // a short cut is not the full song. Everything else competes by views.
  const THEME_EVENT_MARKERS = [
    "كوميك كون",
    "comic con",
    "حفله",
    "حفلة",
    "مهرجان",
    "festival",
    "concert",
    "live at",
    "live from",
  ];

  function isThemeEventUpload(candidate, targetTitle) {
    const title = normalizeText(candidate.title);
    const target = normalizeText(targetTitle);
    return THEME_EVENT_MARKERS.some((marker) => {
      const norm = normalizeText(marker);
      return norm && title.includes(norm) && !target.includes(norm);
    });
  }

  // Among the official uploads of a theme, take the one with the most views
  // that is a full studio-length upload; a near-length version breaks ties.
  function pickThemeUpload(list, targetTitle, meta) {
    const target = meta.durationMs ? Math.round(meta.durationMs / 1000) : 0;
    let best = null;
    let bestKey = null;
    for (const candidate of list || []) {
      const offSong =
        isThemeEventUpload(candidate, targetTitle) ||
        (target > 0 && candidate.duration > 0 && candidate.duration < target * 0.8);
      const versionExtra =
        PART_MARKER_RE.test(normalizeText(targetTitle)) &&
        hasMismatchedVersion(candidate, targetTitle)
          ? 1
          : 0;
      const delta =
        target > 0 && candidate.duration > 0
          ? Math.abs(candidate.duration - target)
          : 999;
      // Only an explicit part/season in the Spotify name makes the version
      // decisive. Otherwise views choose among the official uploads, even when
      // one is labelled "Part 2" or "Season 3".
      const key = [
        offSong ? 1 : 0,
        versionExtra,
        -(Number(candidate.views) || 0),
        delta,
      ];
      if (
        !bestKey ||
        key[0] < bestKey[0] ||
        (key[0] === bestKey[0] &&
          (key[1] < bestKey[1] ||
            (key[1] === bestKey[1] &&
              (key[2] < bestKey[2] ||
                (key[2] === bestKey[2] && key[3] < bestKey[3])))))
      ) {
        best = candidate;
        bestKey = key;
      }
    }
    return best;
  }

  // Among equally valid uploads, the one with the most views is the version
  // people actually listen to (and the one YouTube itself ranks highest).
  function pickMostViewed(list) {
    let best = null;
    for (const candidate of list || []) {
      if (!best) {
        best = candidate;
        continue;
      }
      const views = Number(candidate.views) || 0;
      const bestViews = Number(best.views) || 0;
      const score = Number(candidate.score) || 0;
      const bestScore = Number(best.score) || 0;
      if (views > bestViews || (views === bestViews && score > bestScore)) {
        best = candidate;
      }
    }
    return best;
  }

  function durationNearTarget(candidate, meta, slackSec) {
    const target = meta.durationMs ? Math.round(meta.durationMs / 1000) : 0;
    if (!(target > 0) || !(candidate.duration > 0)) return true;
    return Math.abs(candidate.duration - target) <= Math.max(slackSec, target * 0.4);
  }

  // Artist-run channels and Topic channels are the authoritative upload for a
  // normal song. Verified channels are a weaker signal; lyrics/fan reuploads
  // have neither.
  function isArtistChannel(candidate, meta) {
    const channel = normalizeText(candidate.channel || candidate.uploader || "");
    if (!channel) return false;
    const topic = /^(.*?)\s*-\s*topic$/.exec(channel);
    const base = (topic ? topic[1] : channel).replace(/\s+/g, "");
    if (!base) return false;
    const artists = (meta.artists || []).map(normalizeText).filter(Boolean);
    if (artists.some((artist) => artist.replace(/\s+/g, "") === base)) return true;
    return Boolean(candidate.verified) && artists.some((artist) => artist && channel.includes(artist));
  }

  function candidateAuthority(candidate, meta) {
    return isArtistChannel(candidate, meta) ? 2 : 0;
  }

  // A non-live Spotify track should not resolve to a concert/theatre upload
  // just because it has more views. Tracks that ask for a live version are
  // handled by the caller and stay allowed.
  function isLiveVersionTitle(title) {
    const raw = String(title || "").toLowerCase();
    if (/(?:^|[^a-z])(?:live|concert)(?:[^a-z]|$)/.test(raw)) return true;
    return /(?:^|[\s\-\[\(])(?:حفلة|حفله|لايف|مسرح)(?:[\s\]\)\-]|$)/.test(raw);
  }

  function targetAsksForLive(name) {
    const raw = String(name || "").toLowerCase();
    return (
      /(?:^|[^a-z])(?:live|concert)(?:[^a-z]|$)/.test(raw) ||
      /حفلة|حفله|لايف|مسرح/.test(raw)
    );
  }

  // Normal songs: the artist's own channel/Topic upload wins when it exists
  // ("first artist"); otherwise take the most-viewed valid match from the
  // search list. A barely-viewed clone must not beat the popular upload.
  function pickAuthoritativeSong(entries, meta) {
    const list = (entries || []).map((entry) => entry.candidate);
    const targetTitle = normalizeText(cleanTitleForQuery(meta.name));
    const owned = list.filter(
      (candidate) =>
        candidateAuthority(candidate, meta) > 0 &&
        channelLooksReal(candidate) &&
        titleMatchesTarget(candidate.title, targetTitle)
    );
    return pickMostViewed(owned.length ? owned : list);
  }

  function pickFirstListSong(candidates, meta, preferArtist) {
    const targetTitle = normalizeText(cleanTitleForQuery(meta.name));
    if (PART_MARKER_RE.test(targetTitle)) return null;
    const normArtists = (meta.artists || []).map(normalizeText).filter(Boolean);

    let first = null;
    let firstKey = null;
    let firstClean = null;
    let firstCleanKey = null;
    const cleans = [];
    const normals = [];
    const passed = [];
    // Providers each number their own list from zero, so two real uploads can
    // share the same rank. Break that tie by views (then score) instead of
    // letting provider merge order decide.
    const betterThan = (candidate, key, best, bestKey) => {
      if (!bestKey) return true;
      if (key[0] !== bestKey[0]) return key[0] < bestKey[0];
      if (key[1] !== bestKey[1]) return key[1] < bestKey[1];
      const views = Number(candidate.views) || 0;
      const bestViews = Number(best.views) || 0;
      if (views !== bestViews) return views > bestViews;
      return (Number(candidate.score) || 0) > (Number(best.score) || 0);
    };
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      if (candidate._titleMatched === false) continue;
      if (!(candidate.duration >= 45 && candidate.duration <= 600)) continue;
      // A 75-second theme is not the same song as a 186-second track that
      // happens to share its name. Keep theme uploads near the Spotify length.
      if (!preferArtist && !durationNearTarget(candidate, meta, 30)) continue;
      if (!preferArtist && isThemeCoverUpload(candidate)) continue;
      const titleNorm = normalizeText(candidate.title);
      const channelNorm = normalizeText(candidate.channel || candidate.uploader || "");
      const extras = preferArtist
        ? []
        : extraThemeTitleWords(candidate.title, targetTitle, meta.artists);
      // The artist must lead the title or the channel: "Amon - Let It Go"
      // matches, but "Let It Go by Morissette Amon" is another artist.
      const artistLeads = (text) =>
        normArtists.some(
          (artist) => text === artist || text.startsWith(artist + " ")
        );
      const artistMatched = preferArtist && (artistLeads(titleNorm) || artistLeads(channelNorm));
      // A normal song must name its artist and its title: that keeps a
      // same-titled song by someone else out of the pick. A theme upload can
      // instead be titled like the show itself, or marked as a song.
      if (preferArtist) {
        if (!artistMatched) continue;
      } else if (!isSongUpload(candidate) && !titleMatchesTarget(titleNorm, targetTitle)) {
        const officialAlias =
          isThemeTrack(meta) &&
          isOfficialThemeArtist(candidate) &&
          sharesThemeHeadline(candidate, targetTitle);
        if (!officialAlias) continue;
      }
      if (preferArtist && !targetAsksForLive(meta.name) && isLiveVersionTitle(candidate.title)) {
        continue;
      }
      if (isClipUpload(candidate, targetTitle)) continue;
      if (isWrongVersionTitle(candidate.title, targetTitle)) continue;
      passed.push(candidate);
      // A normal song is found through "artist + title", so that list is
      // authoritative. A Spacetoon theme is found through the bare show name,
      // but only near the top: deeper results are unrelated.
      const bare = Number(candidate.bareRank);
      const artist = Number(candidate.artistRank);
      const primary = preferArtist
        ? artist
        : (Number.isFinite(bare) && bare <= 5 ? bare : undefined);
      const secondary = preferArtist ? bare : artist;
      let key;
      if (Number.isFinite(primary)) key = [0, primary];
      else if (Number.isFinite(secondary)) key = [1, secondary];
      else key = [2, Number.isFinite(Number(candidate.rank)) ? Number(candidate.rank) : i];
      if (betterThan(candidate, key, first, firstKey)) {
        firstKey = key;
        first = candidate;
      }
      if (preferArtist) {
        normals.push({ candidate, key });
      }
      // A base theme may be uploaded with an instalment suffix, but a title
      // that names a different song/show must not be trusted just because
      // YouTube ranked it first.
      if (!preferArtist && extras.length === 0) {
        cleans.push({ candidate, key });
        if (betterThan(candidate, key, firstClean, firstCleanKey)) {
          firstCleanKey = key;
          firstClean = candidate;
        }
      }
    }

    // Start from the best-ranked candidate. A cleaner title can break the tie,
    // but only inside the same small window: a 488-view "2022" clip must not
    // beat the real upload just because it says "أغنية".
    let selected = first;
    let selectedKey = firstKey;
    if (
      !preferArtist &&
      firstClean &&
      firstKey &&
      firstCleanKey[0] === firstKey[0] &&
      firstCleanKey[1] <= firstKey[1] + 2
    ) {
      selected = firstClean;
      selectedKey = firstCleanKey;
    }
    if (preferArtist && normals.length) {
      selected = pickAuthoritativeSong(normals, meta) || selected;
    }
    if (!preferArtist && selected && cleans.length && !isOfficialThemeChannel(selected, meta)) {
      cleans.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1]);
      // A title that says "شارة"/"opening" is the actual theme; a bare show
      // name may be a clip. Stay inside the same top window.
      const contextPick = cleans.find(
        (entry) =>
          selectedKey &&
          entry.key[0] === selectedKey[0] &&
          entry.key[1] <= selectedKey[1] + 2 &&
          hasThemeContext(entry.candidate.title) &&
          durationNearTarget(entry.candidate, meta, 30)
      );
      if (contextPick) {
        selected = contextPick.candidate;
        selectedKey = contextPick.key;
      }
      // A clean official upload of exactly this song, near the Spotify
      // length, beats a fan reupload even when it ranks a little lower.
      if (!isOfficialThemeChannel(selected, meta)) {
        const official = cleans.find(
          (entry) =>
            isOfficialThemeChannel(entry.candidate, meta) &&
            normalizeText(entry.candidate.title) === targetTitle &&
            durationNearTarget(entry.candidate, meta, 15)
        );
        if (official) selected = official.candidate;
      }
    }
    // Spacetoon songs live on the Spacetoon channel, and most of their themes
    // are performed by Tarek Tourgane. Preference order: official Spacetoon
    // channel, then his artist channels, then whatever matched best.
    if (!preferArtist && passed.length) {
      const onSong = passed.filter(
        (candidate) =>
          durationNearTarget(candidate, meta, 25) &&
          (titleMatchesTarget(candidate.title, targetTitle) ||
            (isOfficialThemeArtist(candidate) && sharesThemeHeadline(candidate, targetTitle))) &&
          // The closing theme shares the show name but is a different song.
          !hasMismatchedEdition(candidate.title, targetTitle) &&
          // A part/season label disqualifies a fan upload, but the official
          // Spacetoon channel is still the reference for the show. It is ranked
          // below an exact-version upload instead of being dropped.
          (!hasMismatchedVersion(candidate, targetTitle) || isSpacetoonChannel(candidate))
      );
      // Official Spacetoon channel first, then the most-watched valid song.
      // A scene/recap upload that merely names the show must never win.
      const songish = onSong.filter(isThemeSongUpload);
      const pool = songish.length ? songish : onSong;
      const spacPick = pickThemeUpload(pool.filter(isSpacetoonChannel), targetTitle, meta);
      selected = spacPick || pickMostViewed(pool) || selected;
    }
    return selected;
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
    const candStems = new Set(normCandTitle.split(" ").filter(Boolean).map(stemWord));
    if (targetTitle) {
      if (normCandTitle === targetTitle) score += 80;
      else if (
        normCandTitle.includes(targetTitle) ||
        (spacelessTargetTitle.length >= 4 && spacelessCandTitle.includes(spacelessTargetTitle))
      ) {
        score += 65;
      } else if (titleMatchesTarget(normCandTitle, targetTitle)) {
        score += 55;
      } else {
        // Compare whole words, never substrings: short words like "el" would
        // otherwise match inside unrelated words (e.g. "officiel") and let
        // completely different songs through as fallback candidates.
        const words = targetTitle.split(" ").filter((w) => w.length >= 2);
        const strongWords = words.filter((w) => w.length >= 3);
        const countWord = (w) =>
          new RegExp(`(?:^|\\s)${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s|$)`).test(
            normCandTitle
          ) || candStems.has(stemWord(w));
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

    // Reject scenes, sketches, nostalgia montages, TV clips, etc. A real song
    // upload must win even when the clip title contains the song name.
    for (const clip of CLIP_MARKERS) {
      const marker = normalizeText(clip);
      if (
        marker &&
        !targetTitle.includes(marker) &&
        (normCandTitle.includes(marker) || normChannel.includes(marker))
      ) {
        score -= 130;
      }
    }

    const candWordList = normCandTitle.split(" ").filter(Boolean);
    const candWords = new Set(candWordList);
    const targetWords = new Set(targetTitle.split(" ").filter(Boolean));

    // A different instalment ("Z Kai", "Super", "Season 2") is a different song.
    for (const sequel of SEQUEL_MARKERS) {
      if (candWords.has(sequel) && !targetWords.has(sequel)) score -= 70;
    }

    // "الجزء الثاني/الثالث" are different songs from the base theme.
    if (/الجز/.test(normCandTitle) && !/الجز/.test(targetTitle)) {
      score -= 150;
    }

    // The closing theme is a different song from the opening, even when both
    // reduce to the same show name.
    if (hasMismatchedEdition(cand.title, targetTitle)) {
      score -= 220;
      titleMatched = false;
    }

    // Reward uploads that clearly present themselves as a song/theme.
    for (const song of SONG_MARKERS) {
      const marker = normalizeText(song);
      if (marker && (normCandTitle.includes(marker) || normChannel.includes(marker))) {
        score += 25;
        break;
      }
    }

    // Precision: a candidate that adds several significant words is usually a
    // different song ("دروب ريمي - أمي كم أهواها" vs just "ريمي").
    if (titleMatched) {
      const allowed = new Set();
      const addAllowed = (word) => {
        if (!word) return;
        allowed.add(word);
        allowed.add(stemWord(word));
      };
      for (const w of targetWords) addAllowed(w);
      for (const a of normArtists) for (const w of a.split(" ")) addAllowed(w);
      for (const w of normChannel.split(" ")) addAllowed(w);
      // Ignore words in the other script: bilingual titles like
      // "Abtal el Digital ... ابطال الديجيتال" are translations, not extra songs.
      const targetIsArabic = /[\u0600-\u06FF]/.test(targetTitle);
      const extras = candWordList.filter((w) => {
        if (w.length < 3) return false;
        const isArabicWord = /[\u0600-\u06FF]/.test(w);
        if (isArabicWord !== targetIsArabic) return false;
        return (
          !allowed.has(w) &&
          !allowed.has(stemWord(w)) &&
          !DECORATION_WORDS.has(w) &&
          !DECORATION_WORDS.has(stemWord(w))
        );
      });
      if (extras.length) score -= Math.min(300, extras.length * 80);
    }

    if (targetDurSec > 0 && cand.duration > 0) {
      const diff = Math.abs(cand.duration - targetDurSec);
      if (diff <= 3) score += 150;
      else if (diff <= 8) score += 120;
      else if (diff <= 15) score += 60;
      else if (diff > 50) score -= 150;
      else if (diff > 30) score -= 40;
    }

    // YouTube's own ranking is a useful tiebreaker: the first results are
    // usually the official song. Keep it moderate so a popular same-titled
    // song by another artist cannot outrank the real one.
    const rank = Number(cand.rank);
    if (Number.isFinite(rank) && rank >= 0) {
      score += Math.max(0, 110 - rank * 14);
    }

    if (cand.views > 0) {
      score += Math.min(14, Math.round(Math.log10(cand.views + 1) * 2.2));
    }

    // An official Spacetoon/Tarek upload named just with the song ("سوسان")
    // still belongs to the show theme ("مغامرات سوسان"). Accept it when the
    // channel is authoritative and the headline word is present.
    if (
      !titleMatched &&
      !hasMismatchedEdition(cand.title, targetTitle) &&
      isThemeTrack(meta) &&
      isOfficialThemeArtist(cand) &&
      sharesThemeHeadline(cand, targetTitle)
    ) {
      titleMatched = true;
      score += 40;
    }

    cand._titleMatched = titleMatched;
    return score;
  }

  async function findYouTubeCandidates(meta) {
    const memCached = ytCandidateCache.get(meta.uri);
    if (memCached?.items?.length && Date.now() - (Number(memCached.fetchedAt) || 0) < YT_CANDIDATES_TTL) {
      return memCached.items;
    }
    const idbCached = await idbGetValue(`cand14:${meta.uri}`).catch(() => null);
    if (idbCached?.items?.length && Date.now() - (idbCached.at || 0) < YT_CANDIDATES_TTL) {
      ytCandidateCache.set(meta.uri, { items: idbCached.items, fetchedAt: Date.now() });
      return idbCached.items;
    }

    // Search the bare title (YouTube ranks the official song first) and also
    // "artist + title" (needed for generic titles like "Paralysé"). Merge every
    // provider so a fast-but-poor result list cannot hide the right video.
    const rawQuery = cleanTitleForQuery(meta.name).replace(/\s+/g, " ").trim();
    if (!rawQuery) return [];

    const artistsText = (meta.artists || []).slice(0, 2).join(" ").trim();
    const primaryArtist = meta.artists?.[0] || "";
    const queries = [rawQuery];
    const bareQueries = new Set(queries);
    // YouTube often uses the singular form for a theme, while Spotify uses the
    // plural. Keep the original query too; the extra variant only adds options.
    const singular = singularizeArabicTitle(rawQuery);
    if (singular !== rawQuery) {
      queries.push(singular);
      bareQueries.add(singular);
    }
    if (
      artistsText &&
      primaryArtist &&
      !normalizeText(rawQuery).includes(normalizeText(primaryArtist))
    ) {
      queries.push(`${artistsText} ${rawQuery}`.replace(/\s+/g, " ").trim());
    }

    const byId = new Map();
    const merge = (list, isBare) => {
      for (const item of list || []) {
        const prev = byId.get(item.videoId);
        if (!prev) {
          const entry = { ...item };
          if (Number.isFinite(item.rank)) {
            entry[isBare ? "bareRank" : "artistRank"] = item.rank;
          }
          byId.set(item.videoId, entry);
          continue;
        }
        if (Number.isFinite(item.rank)) {
          if (!Number.isFinite(prev.rank) || item.rank < prev.rank) prev.rank = item.rank;
          const key = isBare ? "bareRank" : "artistRank";
          if (!Number.isFinite(prev[key]) || item.rank < prev[key]) prev[key] = item.rank;
        }
      }
    };

    // Providers are searched in tiers, fastest first. The Piped mirrors answer
    // in ~0.4 s; the Invidious fallbacks sit on distant hosts that are often
    // rate-limited, so they are only asked when the fast tier returned nothing
    // at all. Their results come and go, so consulting them while Piped already
    // answered would make the same track resolve differently on every run.
    // Failed hosts rest for a few minutes instead of slowing every search down.
    const runProviderTier = async (tier) => {
      const active = tier.filter((entry) => (providerRest.get(entry.key) || 0) <= Date.now());
      if (!active.length) return 0;
      await Promise.all(
        queries.map(async (qStr) => {
          const isBare = bareQueries.has(qStr);
          const settled = await Promise.allSettled(active.map((entry) => entry.run(qStr)));
          settled.forEach((result, index) => {
            const entry = active[index];
            if (result.status === "fulfilled") {
              providerRest.delete(entry.key);
              merge(result.value, isBare);
            } else {
              // A fast mirror recovers quickly, so it is only benched for a
              // moment; a timed-out host is left alone for longer.
              providerRest.set(entry.key, Date.now() + (entry.restMs || PROVIDER_REST_MS));
            }
          });
        })
      );
      return active.length;
    };

    const pipedRan = await runProviderTier(
      PIPED_INSTANCES.map((base) => ({
        key: `piped:${base}`,
        restMs: PROVIDER_REST_SHORT_MS,
        run: (q) => searchPiped(base, q),
      }))
    );
    // Only reach for the flaky fallback when the fast mirrors really answered
    // nothing. If they were all resting we know nothing, so adding whatever a
    // half-dead host returns would just make this run differ from the next.
    if (pipedRan && byId.size === 0) {
      await runProviderTier(
        INVIDIOUS_INSTANCES.map((base) => ({
          key: `invidious:${base}`,
          run: (q) => searchInvidious(base, q),
        }))
      );
    }

    // Search providers regularly hide the official Spacetoon upload of a theme
    // ("ون بيس", "أدغال الديجيتال", "ريمي"). Merge the theme uploads from the
    // channel's own song playlist so the reference version always competes.
    if (isThemeTrack(meta)) {
      const targetTitle = normalizeText(cleanTitleForQuery(meta.name));
      const targetSec = meta.durationMs ? Math.round(meta.durationMs / 1000) : 0;
      const catalog = await loadSpacetoonCatalog().catch(() => []);
      const catalogMatches = (catalog || []).filter((candidate) => {
        if (!titleMatchesTarget(candidate.title, targetTitle)) return false;
        if (isClipUpload(candidate, targetTitle)) return false;
        if (isThemeCoverUpload(candidate)) return false;
        if (hasMismatchedEdition(candidate.title, targetTitle)) return false;
        if (extraThemeTitleWords(candidate.title, targetTitle, meta.artists || []).length) {
          return false;
        }
        if (!durationNearTarget(candidate, meta, 30)) return false;
        // A part-specific Spotify track must not resolve to another instalment.
        if (PART_MARKER_RE.test(targetTitle) && hasMismatchedVersion(candidate, targetTitle)) {
          return false;
        }
        return true;
      });
      // The playlist has no view counts; hydrate the closest-length matches so
      // the most watched official upload wins (parts of the same show differ).
      catalogMatches.sort((a, b) => {
        const da = targetSec ? Math.abs((a.duration || 0) - targetSec) : 0;
        const db = targetSec ? Math.abs((b.duration || 0) - targetSec) : 0;
        return da - db;
      });
      await Promise.all(
        catalogMatches.slice(0, 4).map(async (candidate) => {
          const existing = byId.get(candidate.videoId);
          if (existing && Number(existing.views) > 0) return;
          const views = await fetchVideoViewCount(candidate.videoId);
          if (!(views > 0)) return;
          const entry = existing || candidate;
          entry.views = views;
          if (!existing) byId.set(candidate.videoId, entry);
        })
      );
      for (const candidate of catalogMatches) {
        if (!byId.has(candidate.videoId)) byId.set(candidate.videoId, { ...candidate });
      }
    }

    await attachChannelSubs(Array.from(byId.values()), meta);

    const scored = Array.from(byId.values())
      .map((cand) => {
        const score = scoreYouTubeCandidate(cand, meta);
        return { ...cand, score };
      })
      .sort((a, b) => b.score - a.score)
      .filter((cand) => !isThemeTrack(meta) || !isThemeCoverUpload(cand));
    const titleMatchedOnly = scored.filter((c) => c._titleMatched !== false);
    let ranked = titleMatchedOnly.length ? titleMatchedOnly : scored;

    // Official channel uploads from the catalog must survive the top-12 cut.
    // The most watched one leads, so a part-specific track (where the picker
    // below declines to choose) still plays the right official upload.
    const catalogPicks = ranked.filter((c) => c.catalog);
    if (catalogPicks.length) {
      // Rank the official uploads by the same score as everyone else. Sorting
      // them by raw views let a high-view upload of another song (for example
      // an ending theme) lead the whole list.
      catalogPicks.sort((a, b) => b.score - a.score || (Number(b.views) || 0) - (Number(a.views) || 0));
      ranked = [...catalogPicks, ...ranked.filter((c) => !c.catalog)];
    }

    // For a base theme, use the first song in the search list, including
    // instalment uploads. No view counting. Promote it before the top-12 cut so
    // the cached list always contains it.
    const firstSong = pickFirstListSong(ranked, meta, !isThemeTrack(meta));
    if (firstSong) {
      ranked = [firstSong, ...ranked.filter((c) => c.videoId !== firstSong.videoId)];
    }
    ranked = ranked.slice(0, 12);

    if (ranked.length) {
      ytCandidateCache.set(meta.uri, { items: ranked, fetchedAt: Date.now() });
      idbSetValue(`cand14:${meta.uri}`, { items: ranked, at: Date.now() });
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
    // YouTube's embed throws inside its own message handler
    // ("isExternalMethodAvailable is not a function") when a command arrives
    // before the listening handshake completes. That leaves the player stuck
    // muted and the watchdog eventually swaps a perfectly good video. Hold
    // every command until onReady and flush it there instead.
    if (playbackMode === "iframe" && !ytReady) {
      if (pendingYtCommands.length < 24) pendingYtCommands.push({ func, args });
      return;
    }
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
      applyOutputGain(force);
      return;
    }

    if (!ytFrame) return;
    if (!ytReady) return;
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
      seekToSeconds(ratio * ytDuration);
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

  function seekToSeconds(targetSec) {
    const sec = Math.max(0, Number(targetSec) || 0);
    seekLockUntil = Date.now() + 950;
    ytCurrentTime = sec;
    lastClockBaseSec = sec;
    lastClockBaseAt = Date.now();
    lastProgressAdvanceAt = Date.now();
    updateProgressUi();
    if (playbackMode === "audio" && audioEl && audioEl.src) {
      if (audioStream && seekChunkedAudio(sec)) {
        // Chunked engine restarts at the nearest cluster when needed.
      } else {
        try {
          if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
            audioEl.currentTime = Math.min(audioEl.duration, sec);
          } else {
            pendingStartSec = sec;
          }
        } catch {
          pendingStartSec = sec;
        }
      }
    } else if (!ytFrame && activeSession?.candidates?.length) {
      pendingStartSec = sec;
    } else if (ytReady) {
      postYtCommand("seekTo", [sec, true]);
    } else {
      pendingStartSec = sec;
    }
    persistLastSession(true);
    syncMediaSessionPosition(true);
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

  async function idbDeletePrefix(prefix) {
    const db = await getSessionDb();
    if (!db) return 0;
    return await new Promise((resolve) => {
      try {
        const store = db.transaction("state", "readwrite").objectStore("state");
        const req = store.getAllKeys();
        let removed = 0;
        req.onsuccess = () => {
          for (const key of req.result || []) {
            if (typeof key === "string" && key.startsWith(prefix)) {
              store.delete(key);
              removed++;
            }
          }
          resolve(removed);
        };
        req.onerror = () => resolve(0);
      } catch {
        resolve(0);
      }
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
    stopLoudnessMeter();
    clearPreloadEls();
    audioEngineMode = "none";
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
    pendingYtCommands = [];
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
    clearMediaSession();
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
        resumeAudioGraph();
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
      syncMediaSessionState();
      syncMediaSessionPosition(false);
      if (!pipBridge) attachPipBridge();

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
        const startupGrace =
          audioEngineMode === "native"
            ? nativeStreamRestored
              ? 3000
              : 7000
            : audioStream && !audioStream.started
              ? 12000
              : 4000;
        if (
          (!ytReady && idleSinceLoad > startupGrace) ||
          (idleSinceAdvance > Math.max(startupGrace, 5000) && !isSeeking)
        ) {
          if (curCand) {
            if (curCand.videoId) {
              directAudioFailures.set(curCand.videoId, Date.now() + 10 * 60 * 1000);
              // A URL carried over from the last run that stalls is not worth
              // keeping: resolve a fresh one next time instead of stalling
              // again, and let the embed play now.
              if (nativeStreamRestored) {
                directAudioCache.delete(curCand.videoId);
                saveDirectAudioCache();
              }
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
      for (const entry of items) {
        if (!Array.isArray(entry) || entry.length !== 2) continue;
        const [videoId, info] = entry;
        if (!videoId || !streamEntryValid(info)) continue;
        directAudioCache.set(videoId, { ...info, restored: true });
      }
    } catch {}
  }

  async function loadPersistedStreamCache() {
    try {
      const items = await idbGetValue("streams10");
      if (!Array.isArray(items)) return;
      for (const entry of items) {
        if (!Array.isArray(entry) || entry.length !== 2) continue;
        const [videoId, info] = entry;
        if (!videoId || !streamEntryValid(info)) continue;
        if (!directAudioCache.has(videoId)) directAudioCache.set(videoId, { ...info, restored: true });
      }
      debugLog("stream cache restored", { size: directAudioCache.size });
    } catch {}
  }

  function saveDirectAudioCache() {
    try {
      const items = [];
      for (const [videoId, info] of directAudioCache) {
        if (streamEntryValid(info)) items.push([videoId, info]);
      }
      const trimmed = items.slice(-30);
      sessionStorage.setItem(STORAGE_DIRECT_AUDIO, JSON.stringify(trimmed));
      idbSetValue("streams10", trimmed);
    } catch (error) {
      debugLog("cache save failed", { error: String(error) });
    }
  }

  function parseStreamExpiry(url) {
    try {
      const expire = Number(new URL(url).searchParams.get("expire"));
      return Number.isFinite(expire) && expire > 0 ? expire * 1000 : 0;
    } catch {
      return 0;
    }
  }

  function streamEntryValid(entry) {
    if (!entry?.url) return false;
    const expireAt = Number(entry.expireAt) || 0;
    // Refresh a little before the signed URL dies so a track that is paused
    // for a while still resumes cleanly.
    if (expireAt) return Date.now() < expireAt - 5 * 60 * 1000;
    return Date.now() - Number(entry.fetchedAt || 0) < DIRECT_AUDIO_TTL;
  }

  // Older cache entries predate the `proxied` flag; infer it from the host so
  // a restored URL still lands on the right element.
  function streamIsProxied(info) {
    if (!info) return false;
    if (typeof info.proxied === "boolean") return info.proxied;
    try {
      return !/googlevideo\.com$/i.test(new URL(info.url).hostname);
    } catch {
      return false;
    }
  }

  function invidiousInstances() {
    const now = Date.now();
    const list = INVIDIOUS_INSTANCES.filter((base) => (invidiousRest.get(base) || 0) <= now);
    try {
      const cached = JSON.parse(localStorage.getItem(STORAGE_INVIDIOUS) || "null");
      if (cached && Date.now() - (cached.at || 0) < INVIDIOUS_DISCOVERY_TTL) {
        for (const host of cached.hosts || []) {
          if (host && !list.includes(host) && (invidiousRest.get(host) || 0) <= now) list.push(host);
        }
      }
    } catch {}
    return list;
  }

  let invidiousDiscoveryAt = 0;
  function discoverInvidiousInstances() {
    if (Date.now() - invidiousDiscoveryAt < 30 * 60 * 1000) return;
    invidiousDiscoveryAt = Date.now();
    void fetchJsonWithTimeout("https://api.invidious.io/instances.json", 6000)
      .then((rows) => {
        if (!Array.isArray(rows)) return;
        const hosts = rows
          .filter(
            (row) =>
              Array.isArray(row) && row[1]?.type === "https" && row[1]?.api && row[1]?.cors
          )
          .map((row) => String(row[1].uri || "").replace(/\/+$/, ""))
          .filter(Boolean);
        if (!hosts.length) return;
        try {
          localStorage.setItem(STORAGE_INVIDIOUS, JSON.stringify({ at: Date.now(), hosts }));
        } catch {}
      })
      .catch(() => {});
  }

  // One media lookup at a time: the public instance runs on a small database
  // pool, and firing the play plus two prefetches at once made it answer
  // "Could not check out a connection" and then time out for everyone.
  let streamResolveChain = Promise.resolve();
  let streamResolveActive = 0;
  function queueStreamResolve(task) {
    const run = streamResolveChain.then(task, task);
    streamResolveActive++;
    const done = () => {
      streamResolveActive = Math.max(0, streamResolveActive - 1);
    };
    run.then(done, done);
    streamResolveChain = run.catch(() => {});
    return run;
  }

  async function resolveDirectAudioStream(videoId, options = {}) {
    const background = Boolean(options.background);
    const cached = directAudioCache.get(videoId);
    debugLog("resolve", { videoId, cached: Boolean(cached), instances: invidiousInstances().length });
    if (cached && streamEntryValid(cached)) {
      // A cached URL proves its host was healthy recently; remember that so a
      // slow prefetch cannot bench a working instance.
      try {
        invidiousOkAt.set(new URL(cached.url).origin, Date.now());
      } catch {}
      return cached;
    }
    if (cached) directAudioCache.delete(videoId);

    const failedUntil = directAudioFailures.get(videoId) || 0;
    if (Date.now() < failedUntil) return null;
    // Every instance resting means there is no working backend right now; fail
    // instantly so the YouTube embed takes over instead of leaving silence.
    if (!invidiousInstances().length) return null;

    const fromInstance = async (baseUrl, local) => {
      // local=true asks the instance to proxy the media: CORS-clean and
      // range-friendly, but many instances answer 403 or 500 today. The plain
      // call returns signed googlevideo URLs, which the browser can play
      // natively as long as the element does not request CORS.
      const data = await fetchJsonWithTimeout(
        `${baseUrl}/api/v1/videos/${encodeURIComponent(videoId)}${local ? "?local=true" : ""}`,
        3000
      );
      const formats = Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : [];
      const audios = formats
        .filter((f) => f?.url && /audio\//i.test(String(f.type || f.mimeType || "")))
        .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
      if (!audios.length) {
        // The host answered; this upload simply has no audio track here.
        const error = new Error("No audio stream");
        error.status = 200;
        throw error;
      }
      // YouTube's best music audio is Opus itag 251 (~160 kbps VBR). Never
      // upsample: take the highest genuine bitrate the upload offers.
      const picked =
        audios.find(
          (f) => String(f.itag) === "251" && /opus/i.test(String(f.type || f.mimeType || ""))
        ) || audios[0];
      const expireAt = parseStreamExpiry(picked.url);
      // Invidious caches video metadata, so it can hand back an already-dead
      // signed URL. Reject it here so callers try a fresh instance instead of
      // failing later in the media element.
      if (expireAt && expireAt < Date.now() + 30 * 1000) {
        const error = new Error("Expired stream URL");
        error.status = 200;
        throw error;
      }
      let proxied = Boolean(local);
      try {
        // Trust the URL over the flag: some instances return googlevideo links
        // even when a proxy was requested.
        proxied = !/googlevideo\.com$/i.test(new URL(picked.url).hostname);
      } catch {}
      return {
        videoId,
        url: picked.url,
        mime: String(picked.type || picked.mimeType || ""),
        itag: String(picked.itag || ""),
        duration: Number(data?.lengthSeconds) || 0,
        loudnessDb: typeof data?.loudnessDb === "number" ? data.loudnessDb : null,
        bitrate: Number(picked.bitrate) || 0,
        contentLength: Number(picked.contentLength) || 0,
        fetchedAt: Date.now(),
        expireAt,
        proxied,
      };
    };

    const attemptInstance = async (baseUrl) => {
      let lastError = null;
      // Proxied first: the instance serves the bytes itself, so the URL is
      // bound to the instance (not our IP), carries CORS headers, supports
      // ranges and lets the loudness graph read the samples. Direct
      // googlevideo links are signed for the instance's IP and stall or 403
      // intermittently, so they are only a fallback.
      for (const local of [true, false]) {
        try {
          const result = await fromInstance(baseUrl, local);
          invidiousRest.delete(baseUrl);
          invidiousOkAt.set(baseUrl, Date.now());
          invidiousFailCount.delete(baseUrl);
          return result;
        } catch (error) {
          lastError = error;
          // A timeout means the host did not answer at all. The plain call
          // would hit the same dead host, so skip it: waiting twice used to
          // cost six seconds before the embed could start.
          if (error?.name === "AbortError") break;
          // The host answered but has no proxied media for this video; the
          // plain call may still return playable links.
          if (local) continue;
        }
      }
      // A host that does not answer is benched with a growing rest so a long
      // outage stops costing every play a timeout. A host that answers but
      // fails on individual videos is only benched after repeated failures:
      // one broken upload does not mean the instance is down.
      const fails = (invidiousFailCount.get(baseUrl) || 0) + 1;
      invidiousFailCount.set(baseUrl, fails);
      // A host that answered a moment ago is slow, not dead. Benching it after
      // one slow prefetch used to silence playback for a whole minute.
      const recentlyOk = Date.now() - (invidiousOkAt.get(baseUrl) || 0) < 2 * 60 * 1000;
      // A failed prefetch says nothing about the host: the next track may be a
      // video it simply cannot serve. Only a foreground play may bench it.
      if (!background && !lastError?.status && !recentlyOk) {
        const wait = Math.min(INVIDIOUS_REST_MS * Math.pow(3, fails - 1), 30 * 60 * 1000);
        invidiousRest.set(baseUrl, Date.now() + wait);
        debugLog("stream host rest", { baseUrl, fails, waitMs: wait });
      } else if (!background && lastError?.status && fails >= 3) {
        invidiousRest.set(baseUrl, Date.now() + INVIDIOUS_REST_MS);
      }
      throw lastError || new Error("No video data");
    };

    try {
      const res = await queueStreamResolve(() =>
        Promise.any(invidiousInstances().map(attemptInstance))
      );
      directAudioCache.set(videoId, res);
      saveDirectAudioCache();
      return res;
    } catch {
      discoverInvidiousInstances();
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

  let lastAudioFailAt = 0;
  function failAudioStream(reason) {
    debugLog("fail", {
      reason,
      engine: audioEngineMode,
      playbackMode,
      t: ytCurrentTime,
    });
    if (!activeSession || playbackMode !== "audio") return;
    const now = Date.now();
    // A single network hiccup fires several error events; act once.
    if (now - lastAudioFailAt < 900) return;
    lastAudioFailAt = now;

    const cand = activeSession.candidates?.[activeSession.candIndex];
    if (!cand?.videoId) {
      switchCandidate(1);
      return;
    }

    const stage = streamRetryStage.get(cand.videoId) || 0;
    const at = Math.floor(ytCurrentTime || pendingStartSec || 0);
    if (stage >= 2) {
      loadNoCookieIframe(cand, at);
      return;
    }
    streamRetryStage.set(cand.videoId, stage + 1);

    const seq = ++audioLoadSeq;
    resetAudioStream();
    stopLoudnessMeter();
    // "No seek cluster" is a structural limitation of the file, not a broken
    // stream: keep the cached URL so later seeks can still use the engine.
    if (reason !== "No seek cluster") {
      directAudioCache.delete(cand.videoId);
      directAudioFailures.delete(cand.videoId);
      saveDirectAudioCache();
    }

    void (async () => {
      const info = await resolveDirectAudioStream(cand.videoId).catch(() => null);
      if (seq !== audioLoadSeq || !activeSession) return;
      if (!info) {
        loadNoCookieIframe(cand, at);
        return;
      }
      // A direct stream cannot use the chunked engine, so a second failure
      // means the upload itself is unusable here.
      if (!streamIsProxied(info) && stage > 0) {
        loadNoCookieIframe(cand, at);
        return;
      }
      // First retry: refresh the signed URL and try the fast native engine
      // again. Second retry: fall back to the chunked MediaSource engine.
      if (stage === 0) {
        void startNativeAudio(info, at, seq).catch(() => failAudioStream("Native retry failed"));
        return;
      }
      void startChunkedAudio(info, at, seq).catch(() => failAudioStream("Chunked retry failed"));
    })();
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
    audioEngineMode = "mse";
    nativeStreamRestored = false;
    stopLoudnessMeter();
    // The chunked engine only understands WebM/Opus (it parses clusters).
    // Anything else is handed to the iframe path instead of corrupting audio.
    if (streamInfo.mime && !/webm|opus/i.test(streamInfo.mime)) {
      throw new Error("Unsupported MSE container");
    }
    // MediaSource needs a CORS-readable body; a direct googlevideo URL cannot
    // be fetched at all, so this engine can only serve proxied streams.
    if (!streamIsProxied(streamInfo)) {
      throw new Error("Direct stream cannot be chunked");
    }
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
    resumeAudioGraph();
    startLoudnessMeter(
      activeSession?.candidates?.[activeSession.candIndex]?.videoId || streamInfo.videoId
    );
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


  function clampLoudnessGain(db) {
    return Math.min(NORMALIZE_MAX_BOOST_DB, Math.max(NORMALIZE_MAX_CUT_DB, db));
  }

  function ensureAudioGraph() {
    if (audioGraphFailed) return null;
    if (audioGraph) return audioGraph;
    // A non-CORS element cannot feed a graph; it plays straight to the output.
    if (!audioEl || !audioElCors) return null;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) {
        audioGraphFailed = true;
        return null;
      }
      const ctx = new Ctx();
      const source = ctx.createMediaElementSource(audioEl);
      // BS.1770-style K-weighting. Measurement only.
      const shelf = ctx.createBiquadFilter();
      shelf.type = "highshelf";
      shelf.frequency.value = 1500;
      shelf.gain.value = 4;
      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 38;
      highpass.Q.value = 0.5;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      // Safety limiter after the gain so normalisation boosts can never clip.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -1.5;
      limiter.knee.value = 3;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.004;
      limiter.release.value = 0.25;
      source.connect(shelf);
      shelf.connect(highpass);
      highpass.connect(analyser);
      highpass.connect(gain);
      gain.connect(limiter);
      limiter.connect(ctx.destination);
      audioGraph = { ctx, source, gain, limiter, analyser, buf: new Float32Array(analyser.fftSize) };
      debugLog("audio graph ready", { rate: ctx.sampleRate });
      return audioGraph;
    } catch (error) {
      debugLog("audio graph failed", { error: String(error) });
      audioGraphFailed = true;
      audioGraph = null;
      return null;
    }
  }

  function resumeAudioGraph() {
    const graph = ensureAudioGraph();
    if (!graph) return;
    if (graph.ctx.state === "suspended") {
      void graph.ctx.resume().catch(() => {});
    }
  }

  function destroyAudioGraph() {
    const graph = audioGraph;
    audioGraph = null;
    if (!graph) return;
    try {
      graph.source.disconnect();
    } catch {}
    try {
      void graph.ctx.close();
    } catch {}
  }

  function applyOutputGain(force = false, tau = 0.1) {
    if (!audioEl) return;
    refreshSpotifyNormSettings();
    let rawFrac = 0.54;
    let muted = false;
    try {
      const v = Spicetify?.Player?.getVolume?.();
      if (typeof v === "number" && Number.isFinite(v)) rawFrac = v;
      muted = Boolean(Spicetify?.Player?.getMute?.());
    } catch {}

    const isMutedNow = muted || rawFrac <= 0;
    const sliderGain = rawFrac <= 0 ? 0 : Math.pow(rawFrac, 2);
    // Track gain is only meaningful when the meter can measure this element;
    // a direct (non-CORS) stream is played at the slider level alone.
    const trackGain = audioElCors && spotifyNormEnabled ? Math.pow(10, loudnessGainDb / 20) : 1;
    const target = isMutedNow ? 0 : Math.max(0, Math.min(2, sliderGain * trackGain));

    const graph = ensureAudioGraph();
    if (graph) {
      const now = graph.ctx.currentTime;
      if (force) {
        try {
          graph.gain.gain.cancelScheduledValues(now);
        } catch {}
      }
      graph.gain.gain.setTargetAtTime(target, now, force ? 0.02 : tau);
      audioEl.volume = 1;
    } else {
      audioEl.volume = Math.min(1, target);
    }
    audioEl.muted = isMutedNow;
    lastMuted = isMutedNow;
    lastVolume = Math.round(target * 100);
  }

  function loadLoudnessCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_LOUDNESS) || "{}");
      for (const [videoId, entry] of Object.entries(raw || {})) {
        if (entry && Number.isFinite(entry.db)) loudnessCache.set(videoId, entry);
      }
    } catch {}
  }

  function saveLoudnessCache() {
    try {
      const entries = [...loudnessCache.entries()]
        .sort((a, b) => (b[1].at || 0) - (a[1].at || 0))
        .slice(0, 300);
      localStorage.setItem(STORAGE_LOUDNESS, JSON.stringify(Object.fromEntries(entries)));
    } catch {}
  }

  function stopLoudnessMeter() {
    if (loudnessTimer) clearInterval(loudnessTimer);
    loudnessTimer = null;
    loudnessMeter = null;
    loudnessGainDb = 0;
  }

  function normalizeTargetDb() {
    if (!spotifyNormEnabled) return 0;
    // Mirror Spotify's three normalisation levels: quiet, normal, loud.
    if (spotifyNormLevel === 0) return NORMALIZE_TARGET_DB - 4;
    if (spotifyNormLevel === 2) return NORMALIZE_TARGET_DB + 3;
    return NORMALIZE_TARGET_DB;
  }

  function startLoudnessMeter(videoId) {
    stopLoudnessMeter();
    if (!videoId) return;
    const cached = loudnessCache.get(videoId);
    let initial = 0;
    if (cached && Number.isFinite(cached.db)) {
      initial = clampLoudnessGain(normalizeTargetDb() - cached.db);
    } else if (typeof currentLoudnessDb === "number" && Number.isFinite(currentLoudnessDb)) {
      // YouTube exposes a coarse track loudness for many uploads; use it as
      // an opening estimate until our own meter settles.
      initial = clampLoudnessGain(0 - currentLoudnessDb);
    }
    loudnessGainDb = initial;
    loudnessMeter = {
      videoId,
      dbBlocks: [],
      lastUpdateAt: 0,
      silentSince: 0,
      startedAt: Date.now(),
    };
    applyOutputGain(true, 0.02);
    loudnessTimer = setInterval(sampleLoudness, LOUDNESS_BLOCK_MS);
  }

  function sampleLoudness() {
    const graph = audioGraph;
    const meter = loudnessMeter;
    if (!graph || !meter || !audioEl || audioEl.paused || playbackMode !== "audio") return;
    graph.analyser.getFloatTimeDomainData(graph.buf);
    let sum = 0;
    for (let i = 0; i < graph.buf.length; i++) sum += graph.buf[i] * graph.buf[i];
    const meanSquare = sum / graph.buf.length;
    const now = Date.now();

    // A CORS-tainted media source feeds silence through Web Audio without any
    // error event. Detect that and drop back to plain element volume.
    if (meanSquare < 1e-10) {
      if (!meter.silentSince) meter.silentSince = now;
      else if (now - meter.silentSince > 2600 && audioEl.currentTime > 1.2 && !audioEl.muted) {
        switchToElementOnly("silent graph");
      }
      return;
    }
    meter.silentSince = 0;

    const db = 10 * Math.log10(Math.max(meanSquare, 1e-12));
    if (db < -70) return;
    meter.dbBlocks.push(db);
    if (meter.dbBlocks.length > 600) meter.dbBlocks.shift();
    if (meter.dbBlocks.length < 10) return;
    if (now - meter.lastUpdateAt < 2000) return;
    meter.lastUpdateAt = now;

    const mean = meter.dbBlocks.reduce((a, b) => a + b, 0) / meter.dbBlocks.length;
    const gated = meter.dbBlocks.filter((v) => v > mean - 10);
    const measured = gated.reduce((a, b) => a + b, 0) / Math.max(1, gated.length);
    const nextDb = clampLoudnessGain(normalizeTargetDb() - measured);
    if (Math.abs(nextDb - loudnessGainDb) < 0.7) return;
    loudnessGainDb = nextDb;
    applyOutputGain(false, 0.35);
    loudnessCache.set(meter.videoId, { db: measured, at: now });
    saveLoudnessCache();
    debugLog("loudness", {
      measured: Math.round(measured * 10) / 10,
      gainDb: Math.round(nextDb * 10) / 10,
      blocks: meter.dbBlocks.length,
    });
  }

  function switchToElementOnly(reason) {
    if (audioGraphFailed) return;
    debugLog("graph fallback", { reason });
    audioGraphFailed = true;
    stopLoudnessMeter();
    destroyAudioGraph();
    const at = Math.max(0, Number(audioEl?.currentTime) || 0);
    const wasPlaying = Boolean(audioEl && !audioEl.paused);
    try {
      audioEl?.pause();
      audioEl?.removeAttribute("src");
      audioEl?.load();
      audioEl?.remove();
    } catch {}
    audioEl = null;
    ensureAudioEl(false);
    ytPlaying = wasPlaying;
    pendingStartSec = at;
    const cand = activeSession?.candidates?.[activeSession.candIndex];
    if (cand) {
      loadYouTubeCandidate(cand);
    } else {
      syncSpotifyVolumeToYt(true);
    }
  }

  async function startNativeAudio(streamInfo, startAt, seq) {
    // A proxied URL is CORS-clean and can feed the loudness graph. A direct
    // googlevideo URL must stay a plain element.
    const a = ensureAudioEl(streamIsProxied(streamInfo));
    resetAudioStream();
    audioEngineMode = "native";
    // The meter belongs to the previous element; it is restarted below only
    // when this element can feed the graph.
    stopLoudnessMeter();
    nativeStreamRestored = Boolean(streamInfo.restored);
    try {
      a.pause();
    } catch {}
    ytReady = false;
    loadStartedAt = Date.now();
    lastProgressAdvanceAt = Date.now();
    pendingStartSec = 0;
    a.src = streamInfo.url;
    a.load();

    // A URL restored from the last run is only a guess: the host may have
    // rotated it out. Give it a short window and hand over to the embed
    // instead of leaving the user in silence for seconds.
    const metadataWaitMs = streamInfo.restored ? 2500 : 6000;
    const loaded = await Promise.race([
      new Promise((resolve) =>
        a.addEventListener("loadedmetadata", () => resolve(true), { once: true })
      ),
      new Promise((resolve) => setTimeout(() => resolve(false), metadataWaitMs)),
    ]);
    if (seq !== audioLoadSeq || !activeSession) return;
    if (!loaded) throw new Error("Native audio did not load");
    playMark("metadata");

    const resumeAt = Math.max(0, Number(startAt) || 0);
    const duration =
      Number.isFinite(a.duration) && a.duration > 0 ? a.duration : Number(streamInfo.duration) || 0;
    if (duration > 0) ytDuration = duration;
    if (resumeAt > 0.4) {
      try {
        a.currentTime = Math.min(duration || resumeAt, resumeAt);
      } catch {}
    }
    ytCurrentTime = resumeAt;
    lastClockBaseSec = resumeAt;
    lastClockBaseAt = Date.now();
    lastProgressAdvanceAt = Date.now();
    seekLockUntil = Date.now() + 400;
    syncSpotifyVolumeToYt(true);
    if (audioElCors) {
      // Loudness normalisation needs to read the samples, which a direct
      // googlevideo stream does not allow.
      resumeAudioGraph();
      startLoudnessMeter(
        streamInfo.videoId || activeSession?.candidates?.[activeSession.candIndex]?.videoId
      );
    }
    if (ytPlaying) {
      try {
        await a.play();
      } catch {}
    }
    debugLog("native started", {
      resumeAt,
      duration,
      itag: streamInfo.itag,
      bitrate: streamInfo.bitrate,
    });
  }

  function ensureAudioEl(cors = true) {
    if (audioEl && audioElCors === cors) return audioEl;
    if (audioEl) {
      // Reusing an element across modes is unsafe: a CORS element stays bound
      // to its audio graph, and a plain element cannot feed one.
      try {
        audioEl.pause();
        audioEl.removeAttribute("src");
        audioEl.load();
        audioEl.remove();
      } catch {}
      audioEl = null;
      // The old graph is bound to the element just removed; a stale graph
      // would leave the replacement element silent.
      destroyAudioGraph();
    }
    const a = document.createElement("audio");
    a.preload = "auto";
    a.style.display = "none";
    // Direct googlevideo URLs carry no Access-Control-Allow-Origin header, so
    // asking for CORS makes the element refuse them outright.
    if (cors) a.crossOrigin = "anonymous";
    audioElCors = cors;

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
      resumeAudioGraph();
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
      resumeAudioGraph();
      ytPlaying = true;
      lastProgressAdvanceAt = Date.now();
      const playingCand = activeSession?.candidates?.[activeSession.candIndex];
      if (playingCand?.videoId) streamRetryStage.delete(playingCand.videoId);
      playMark("playing");
      playTimelineDump();
      // Kick off prefetch of the next unavailable track as soon as this one
      // is audible, instead of waiting for the queue UI to know the context.
      prefetchUpcomingUnavailable(true);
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
      if (ytReady && ytPlaying && a.currentTime >= 1.5 && activeSession) {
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
    pendingYtCommands = [];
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
      `?autoplay=${ytPlaying ? "1" : "0"}&mute=1&enablejsapi=1&playsinline=1&rel=0&vq=hd720${startParam}&origin=${encodeURIComponent(location.origin)}`;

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
      // The player starts muted through the URL (?mute=1), so no command has
      // to race its initialization. The listening handshake is the only thing
      // sent before onReady; everything else is queued by postYtCommand.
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
      // The instance lookup itself can be slow (rate limiting). One short
      // extension gives a healthy backend the chance to answer before the
      // ad-prone embed takes over.
      if (!resolveSettled && !hasActiveEngine() && resolveWaits < 1) {
        resolveWaits++;
        audioResolveTimer = setTimeout(onResolveTimeout, 1500);
        return;
      }
      if (hasActiveEngine()) return;
      if (ytFrame) return;
      loadNoCookieIframe(cand, startAt);
    }, 1500);

    void resolveDirectAudioStream(cand.videoId)
      .then((streamInfo) => {
        resolveSettled = true;
        playMark("stream");
        if (mySeq !== audioLoadSeq || !activeSession) return;
        if (activeSession.candidates?.[activeSession.candIndex]?.videoId !== cand.videoId) return;
        if (ytFrame) return; // Iframe fallback already took over
        clearTimeout(audioResolveTimer);
        audioResolveTimer = null;

        if (!streamInfo?.url) {
          if (ytFrame) return; // Embed already took over; do not restart it.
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

        // Native streaming is the fast path: one URL, the browser handles
        // buffering and range seeks itself. MediaSource remains the fallback
        // for sources the element dislikes.
        void startNativeAudio(streamInfo, startAt, mySeq).catch((error) => {
          if (mySeq !== audioLoadSeq || !activeSession) return;
          debugLog("native failed", { error: String(error?.message || error) });
          // A restored URL that will not load is the problem, not the engine:
          // drop it and let the embed play instead of spending more seconds on
          // a second engine pointed at the same dead URL.
          if (streamInfo.restored) {
            directAudioCache.delete(cand.videoId);
            saveDirectAudioCache();
            loadNoCookieIframe(cand, startAt);
            return;
          }
          // MediaSource cannot read a direct googlevideo URL, so the chunked
          // retry would only waste another start-up window.
          if (!streamIsProxied(streamInfo)) {
            loadNoCookieIframe(cand, startAt);
            return;
          }
          void startChunkedAudio(streamInfo, startAt, mySeq).catch(() => {
            if (mySeq !== audioLoadSeq || !activeSession) return;
            audioEngineMode = "mse";
            failAudioStream("Chunked audio failed");
          });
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
    const nextCand = activeSession.candidates[next];
    if (nextCand?.videoId) streamRetryStage.delete(nextCand.videoId);
    pendingStartSec = ytCurrentTime > 2 ? Math.floor(ytCurrentTime) : 0;
    pauseNativeSpotify();
    loadYouTubeCandidate(nextCand);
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
      debugLog("iframe ready", { videoId: curCand?.videoId });
      // Flush commands queued while the handshake was still in flight.
      const queued = pendingYtCommands;
      pendingYtCommands = [];
      for (const c of queued) {
        try {
          ytFrame?.contentWindow?.postMessage(
            JSON.stringify({ event: "command", func: c.func, args: c.args }),
            "*"
          );
        } catch {}
      }
      lastMuted = null;
      lastVolume = -1;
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
      debugLog("iframe error", { videoId: badId, code: msg.info?.errorCode || msg.info });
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

    // A lost unmute (early command race or a dropped message) leaves the
    // player reporting muted while the real video is confirmed. Re-assert the
    // volume instead of leaving the user in silence.
    if (
      ytMainConfirmed &&
      !adShieldMuted &&
      info.muted === true &&
      Date.now() - lastMuteHealAt > 1500
    ) {
      lastMuteHealAt = Date.now();
      postYtCommand("unMute");
      syncSpotifyVolumeToYt(true);
    }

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
    syncMediaSession(meta);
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

  // A second, silent element warms the browser's media cache for the next
  // track's stream URL. When playback switches, the real element then reads
  // the header and first seconds from cache instead of a cold connection.
  const preloadEls = [];
  function prefetchMediaCache(streamInfo) {
    if (!streamInfo?.url) return;
    try {
      if (preloadEls.some((el) => el.src === streamInfo.url)) return;
      const el = document.createElement("audio");
      el.preload = "auto";
      el.muted = true;
      el.style.display = "none";
      const stopWhenBuffered = () => {
        try {
          if (el.buffered.length && el.buffered.end(el.buffered.length - 1) >= 12) {
            el.pause();
          }
        } catch {}
      };
      el.addEventListener("progress", stopWhenBuffered);
      el.addEventListener("loadeddata", stopWhenBuffered);
      el.src = streamInfo.url;
      el.load();
      preloadEls.push(el);
      document.body.appendChild(el);
      while (preloadEls.length > 2) {
        const old = preloadEls.shift();
        try {
          old.pause();
          old.removeAttribute("src");
          old.load();
          old.remove();
        } catch {}
      }
    } catch {}
  }

  function clearPreloadEls() {
    while (preloadEls.length) {
      const el = preloadEls.pop();
      try {
        el.pause();
        el.removeAttribute("src");
        el.load();
        el.remove();
      } catch {}
    }
  }

  let prefetchInFlight = false;
  let lastPrefetchAt = 0;
  function prefetchUpcomingUnavailable(force = false) {
    if (prefetchInFlight) return;
    if (!force && Date.now() - lastPrefetchAt < 8000) return;
    const qState = getActiveQueueState();
    if (!qState?.contextUri) return;
    lastPrefetchAt = Date.now();
    prefetchInFlight = true;
    void (async () => {
      try {
        const ctxUri = normalizeContextUri(qState.contextUri);
        let ctx = contextTrackCache.get(ctxUri);
        // The context list is only populated lazily, so a fresh play would
        // otherwise skip prefetching forever. Fetch it once and retry.
        if (!ctx?.items?.length) {
          ctx = await getContextTracks(ctxUri).catch(() => null);
        }
        if (!ctx?.items?.length) return;
        const curPos = resolveCurrentPosition(ctx.items, qState.uri, qState.index);
        if (curPos < 0) return;

        const upcomingUnavail = ctx.items
          .slice(curPos + 1, curPos + 15)
          .filter((it) => isItemUnplayable(it) && isTrackUri(it.uri))
          .slice(0, 2);

        for (const item of upcomingUnavail) {
          if (!activeSession) return;
          const meta = {
            uri: item.uri,
            name: item.name,
            artists: item.artists,
            durationMs: item.durationMs,
          };
          const cands = await findYouTubeCandidates(meta).catch(() => []);
          const top = cands.find((c) => !failedVideoIds.has(c.videoId)) || cands[0];
          if (!top?.videoId) continue;
          const info = await resolveDirectAudioStream(top.videoId, { background: true }).catch(() => null);
          if (info?.url) prefetchMediaCache(info);
        }
      } finally {
        prefetchInFlight = false;
      }
    })();
  }

  let mediaSessionBound = false;
  let lastMediaPosAt = 0;

  function syncMediaSession(meta) {
    const ms = navigator.mediaSession;
    if (!ms || !meta) return;
    try {
      const artwork = meta.cover
        ? [{ src: coverUrlFor(meta.cover), sizes: "640x640", type: "image/jpeg" }]
        : [];
      ms.metadata = new MediaMetadata({
        title: meta.name || "",
        artist: (meta.artists || []).join(", "),
        album: meta.album || "",
        artwork,
      });
      ensureMediaSessionHandlers();
      syncMediaSessionState();
      syncMediaSessionPosition(true);
    } catch {}
  }

  function syncMediaSessionState() {
    const ms = navigator.mediaSession;
    if (!ms) return;
    try {
      ms.playbackState = activeSession ? (ytPlaying ? "playing" : "paused") : "none";
    } catch {}
  }

  function syncMediaSessionPosition(force) {
    const ms = navigator.mediaSession;
    if (!ms?.setPositionState || !activeSession) return;
    const now = Date.now();
    if (!force && now - lastMediaPosAt < 900) return;
    lastMediaPosAt = now;
    try {
      const duration = Number(ytDuration) || 0;
      if (!(duration > 0)) return;
      const position = Math.min(duration, Math.max(0, Number(ytCurrentTime) || 0));
      ms.setPositionState({ duration, playbackRate: 1, position });
    } catch {}
  }

  function ensureMediaSessionHandlers() {
    const ms = navigator.mediaSession;
    if (!ms || mediaSessionBound) return;
    mediaSessionBound = true;
    const bind = (action, handler) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {}
    };
    bind("play", () => {
      if (activeSession && !ytPlaying) togglePlayPause();
    });
    bind("pause", () => {
      if (activeSession && ytPlaying) togglePlayPause();
    });
    bind("previoustrack", () => {
      if (activeSession) void stepContextTrack(-1);
    });
    bind("nexttrack", () => {
      if (activeSession) void stepContextTrack(1);
    });
    bind("seekto", (details) => {
      if (activeSession && Number.isFinite(details?.seekTime)) seekToSeconds(details.seekTime);
    });
    bind("seekbackward", (details) => {
      if (activeSession) seekToSeconds(ytCurrentTime - (Number(details?.seekOffset) || 10));
    });
    bind("seekforward", (details) => {
      if (activeSession) seekToSeconds(ytCurrentTime + (Number(details?.seekOffset) || 10));
    });
  }

  function clearMediaSession() {
    const ms = navigator.mediaSession;
    try {
      if (ms) {
        ms.metadata = null;
        ms.playbackState = "none";
        for (const action of [
          "play",
          "pause",
          "previoustrack",
          "nexttrack",
          "seekto",
          "seekbackward",
          "seekforward",
        ]) {
          try {
            ms.setActionHandler(action, null);
          } catch {}
        }
      }
    } catch {}
    mediaSessionBound = false;
    lastMediaPosAt = 0;
  }

  // Spotify's miniplayer is a Document Picture-in-Picture window, and Wave
  // Player's version renders Spotify's native player state, which never sees
  // an unavailable track. While our session runs, mirror the real track into
  // that window and route its transport controls to us. Every lookup is
  // guarded: a different miniplayer simply disables the mirror.
  let pipBridge = null;

  function pipWindow() {
    try {
      return window.documentPictureInPicture?.window || null;
    } catch {
      return null;
    }
  }

  function attachPipBridge() {
    const win = pipWindow();
    if (!win) {
      pipBridge = null;
      return;
    }
    if (pipBridge?.win === win) return;
    let doc;
    try {
      doc = win.document;
    } catch {
      return;
    }
    const byId = (id) => doc.getElementById(id);
    const ttl = byId("ttl");
    const sub = byId("sub");
    const art = byId("art");
    const bPlay = byId("bPlay");
    if (!ttl || !sub || !bPlay) {
      pipBridge = null;
      return;
    }
    pipBridge = {
      win,
      doc,
      ttl,
      sub,
      art,
      xArt: byId("xArt"),
      bPlay,
      bar: byId("bar"),
      track: byId("track"),
      timer: null,
      patched: false,
      snapshot: null,
    };
    try {
      doc.addEventListener(
        "click",
        (event) => {
          if (!activeSession || !pipBridge?.patched) return;
          const button = event.target?.closest?.("#bPlay, #bPrev, #bNext");
          if (!button) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          if (button.id === "bPlay") togglePlayPause();
          else if (button.id === "bPrev") void stepContextTrack(-1);
          else void stepContextTrack(1);
        },
        true
      );
      doc.addEventListener(
        "pointerdown",
        (event) => {
          if (!activeSession || !pipBridge?.patched) return;
          const target = pipBridge.track || pipBridge.bar;
          if (!target || !event.target?.closest?.("#bar")) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          const scrub = (ev) => {
            const rect = target.getBoundingClientRect();
            if (!rect.width || !ytDuration) return;
            seekToSeconds(
              Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width)) * ytDuration
            );
          };
          scrub(event);
          const onMove = (ev) => scrub(ev);
          const onUp = () => {
            win.removeEventListener("pointermove", onMove);
            win.removeEventListener("pointerup", onUp);
          };
          win.addEventListener("pointermove", onMove);
          win.addEventListener("pointerup", onUp);
        },
        true
      );
    } catch {}
    pipBridge.timer = setInterval(syncPipBridge, 200);
  }

  function syncPipBridge() {
    const bridge = pipBridge;
    if (!bridge) return;
    if (!pipWindow()) {
      clearInterval(bridge.timer);
      pipBridge = null;
      return;
    }
    if (!activeSession) {
      if (bridge.patched) restorePipBridge(bridge);
      return;
    }
    const doc = bridge.doc;
    if (!bridge.patched) {
      bridge.snapshot = {
        ttl: bridge.ttl.textContent,
        sub: bridge.sub.textContent,
        art: bridge.art?.getAttribute("src") || "",
        xArt: bridge.xArt?.getAttribute("src") || "",
        play: bridge.bPlay.innerHTML,
        playTitle: bridge.bPlay.title,
        fill: doc.getElementById("fill")?.style.transform || "",
        tEl: doc.getElementById("tEl")?.textContent || "",
        tRem: doc.getElementById("tRem")?.textContent || "",
      };
      bridge.patched = true;
    }
    const meta = activeSession.meta || {};
    const title = meta.name || "";
    if (bridge.ttl.textContent !== title) bridge.ttl.textContent = title;
    const subText =
      [(meta.artists || []).join(", "), meta.album].filter(Boolean).join(" — ") || "-";
    if (bridge.sub.textContent !== subText) bridge.sub.textContent = subText;
    const cover = coverUrlFor(meta.cover || "");
    if (cover && bridge.art && bridge.art.getAttribute("src") !== cover) {
      bridge.art.setAttribute("src", cover);
      if (bridge.xArt) bridge.xArt.setAttribute("src", cover);
    }
    const duration = Number(ytDuration) || 0;
    const position = Math.max(0, Math.min(duration || 0, Number(ytCurrentTime) || 0));
    const fill = doc.getElementById("fill");
    if (fill && duration > 0) {
      fill.style.transform = `translateX(${((position / duration - 1) * 100).toFixed(3)}%)`;
    }
    const tEl = doc.getElementById("tEl");
    const tRem = doc.getElementById("tRem");
    if (tEl) tEl.textContent = formatSeconds(position);
    if (tRem) tRem.textContent = `-${formatSeconds(Math.max(0, duration - position))}`;
    bridge.bPlay.innerHTML = ytPlaying ? ICON_PAUSE_SVG : ICON_PLAY_SVG;
    bridge.bPlay.title = bridge.bPlay.ariaLabel = ytPlaying ? "Pause" : "Play";
  }

  function restorePipBridge(bridge) {
    try {
      const snapshot = bridge.snapshot;
      if (!snapshot) return;
      bridge.ttl.textContent = snapshot.ttl;
      bridge.sub.textContent = snapshot.sub;
      if (bridge.art && snapshot.art) bridge.art.setAttribute("src", snapshot.art);
      if (bridge.xArt && snapshot.xArt) bridge.xArt.setAttribute("src", snapshot.xArt);
      bridge.bPlay.innerHTML = snapshot.play;
      bridge.bPlay.title = bridge.bPlay.ariaLabel = snapshot.playTitle;
      const doc = bridge.doc;
      const fill = doc.getElementById("fill");
      if (fill) fill.style.transform = snapshot.fill;
      const tEl = doc.getElementById("tEl");
      const tRem = doc.getElementById("tRem");
      if (tEl) tEl.textContent = snapshot.tEl;
      if (tRem) tRem.textContent = snapshot.tRem;
    } catch {}
    bridge.patched = false;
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
    syncMediaSession(meta);
    if (!ytDuration && meta.durationMs) {
      ytDuration = Math.round(meta.durationMs / 1000);
      updateProgressUi();
    }
    syncQueuePanel();
  }

  function warmCandidateStreams(candidates, fromIndex) {
    // Never compete with the track that is starting right now.
    if (streamResolveActive > 0) return;
    for (let i = fromIndex + 1; i < Math.min(candidates.length, fromIndex + 3); i++) {
      const videoId = candidates[i]?.videoId;
      if (!videoId) continue;
      if (directAudioCache.has(videoId)) continue;
      if ((directAudioFailures.get(videoId) || 0) > Date.now()) continue;
      void resolveDirectAudioStream(videoId, { background: true }).catch(() => {});
    }
  }

  async function playTrackUri(uri, opts = {}) {
    if (!isTrackUri(uri)) return;

    if (activeSession?.meta?.uri === uri && opts.allowToggle) {
      togglePlayPause();
      return;
    }

    pauseNativeSpotify();
    const reqId = ++playRequestSeq;
    playTimelineStart();
    playMark("request");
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
    playMark("meta");

    const fastSpotifyAlt = Promise.race([
      findPlayableSpotifyMatch(meta).catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve(null), 450)),
    ]).then((value) => {
      playMark("spotify-alt");
      return value;
    });

    const [spotifyAlt, rawCandidates] = await Promise.all([
      fastSpotifyAlt,
      candPromise,
    ]);
    if (reqId !== playRequestSeq) return;
    playMark("candidates");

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
    warmCandidateStreams(usable, 0);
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

    // Warm the embed origin while Spotify is idle. When the direct-audio host
    // is down the embed is the fallback, and DNS + TLS to YouTube used to be
    // part of its start-up time.
    for (const href of ["https://www.youtube-nocookie.com", "https://www.youtube.com"]) {
      try {
        const link = document.createElement("link");
        link.rel = "preconnect";
        link.href = href;
        link.crossOrigin = "";
        document.head.appendChild(link);
      } catch {}
    }

    attachDomListeners();
    registerContextMenu();
    attachPlayerAndRouteSync();
    loadDirectAudioCache();
    loadLoudnessCache();
    void loadPersistedStreamCache();
    void restoreLastSessionOnStartup();
    console.log(`[play-unavailable] v${VERSION} loaded`);
    const debugHooks = Boolean(window.__PU_DEBUG) || (() => {
      try {
        return localStorage.getItem("pu:debug") === "1";
      } catch {
        return false;
      }
    })();
    if (debugHooks) {
      window.__puMatch = { findYouTubeCandidates, scoreYouTubeCandidate, cleanTitleForQuery, normalizeText };
      window.__puRank = {
        isThemeTrack,
        isThemeCoverUpload,
        isClipUpload,
        isSongUpload,
        isWrongVersionTitle,
        titleMatchesTarget,
        durationNearTarget,
        hasThemeContext,
        isOfficialThemeChannel,
        isSpacetoonChannel,
        isTarekChannel,
        pickFirstListSong,
        pickAuthoritativeSong,
        extraThemeTitleWords,
        isLiveVersionTitle,
        targetAsksForLive,
        CLIP_MARKERS,
      };
      window.__puEngine = () => ({
        mode: audioEngineMode,
        corsEl: audioElCors,
        proxied: audioStream ? streamIsProxied(audioStream.info) : null,
        graph: Boolean(audioGraph),
        graphFailed: audioGraphFailed,
        graphState: audioGraph?.ctx?.state || null,
        lufsGainDb: Math.round(loudnessGainDb * 10) / 10,
        lufsBlocks: loudnessMeter?.dbBlocks?.length || 0,
        elVolume: audioEl?.volume ?? null,
        elMuted: audioEl?.muted ?? null,
        paused: audioEl?.paused ?? null,
        currentTime: Number(audioEl?.currentTime || 0).toFixed(2),
        duration: Number(audioEl?.duration || 0).toFixed(2),
        readyState: audioEl?.readyState ?? null,
        srcHost: (() => {
          try {
            return new URL(audioEl?.src || "").host;
          } catch {
            return null;
          }
        })(),
        streams: directAudioCache.size,
      });
      window.__puDebug = {
        clearCaches: async () => {
          ytCandidateCache.clear();
          directAudioCache.clear();
          loudnessCache.clear();
          directAudioFailures.clear();
          streamRetryStage.clear();
          try {
            sessionStorage.removeItem(STORAGE_DIRECT_AUDIO);
            localStorage.removeItem(STORAGE_LOUDNESS);
          } catch {}
          const cands = await idbDeletePrefix("cand11:");
          await idbDeletePrefix("cand12:");
          await idbDeletePrefix("cand13:");
          await idbDeletePrefix("cand14:");
          await idbDeletePrefix("streams10");
          return { candidates: cands };
        },
        state: () => ({
          mode: playbackMode,
          ready: ytReady,
          playing: ytPlaying,
          confirmed: ytMainConfirmed,
          currentTime: Math.round(ytCurrentTime * 100) / 100,
          duration: Math.round(ytDuration * 100) / 100,
          candidate: activeSession?.candidates?.[activeSession.candIndex]?.videoId || null,
          track: activeSession?.meta?.name || null,
          paused: userPaused,
        }),
        streams: () => [...directAudioCache.entries()].map(([id, s]) => ({
          id,
          itag: s.itag,
          bitrate: s.bitrate,
          expireIn: Math.round(((s.expireAt || 0) - Date.now()) / 1000),
        })),
        trackMeta: (uri) => getTrackMetadata(uri),
        play: (uri, opts) => playTrackUri(uri, opts),
        pickFirstListSong,
        preloads: () =>
          preloadEls.map((el) => ({
            buffered: el.buffered?.length ? Math.round(el.buffered.end(el.buffered.length - 1)) : 0,
            readyState: el.readyState,
            same: el.src === (audioEl?.src || ""),
          })),
      };
    }
  }

  void init();
})();
