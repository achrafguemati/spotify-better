// Open in YouTube — Spicetify extension
// Adds "Open in YouTube" and "Open in YouTube Music" to the track context menu.
// No API key, no quota, no network calls except one metadata read per click.

(function OpenInYouTube() {
    "use strict";

    if (!Spicetify || !Spicetify.ContextMenu || !Spicetify.CosmosAsync) {
        setTimeout(OpenInYouTube, 200);
        return;
    }

    const MAX_TRACKS = 8;
    const TRACK_URI = /^spotify:track:([A-Za-z0-9]{22})$/;

    // Noise commonly appended to track titles that ruins a YouTube search.
    const NOISE = [
        /\s*\((?:official\s+)?(?:music\s+)?video\)/gi,
        /\s*\[(?:official|audio|lyrics?|visuali[sz]er|hd|hq|4k)[^\]]*\]/gi,
        /\s*[\(\[](?:remaster(?:ed)?(?:\s+\d{4})?|live|radio edit|single version|album version|bonus track|mono|stereo)\)\]?/gi,
        /\s*-\s*(?:remaster(?:ed)?(?:\s+\d{4})?|live|radio edit|single version|album version|bonus track)\s*$/gi,
    ];

    function cleanTitle(title) {
        let out = String(title || "");
        for (const pattern of NOISE) out = out.replace(pattern, " ");
        return out.replace(/\s{2,}/g, " ").trim();
    }

    function trackId(uri) {
        const match = TRACK_URI.exec(uri);
        return match ? match[1] : null;
    }

    async function readTrack(uri) {
        const id = trackId(uri);
        if (!id) return null;

        // Fast path: the track is already playing, so no request is needed.
        const current = Spicetify.Player && Spicetify.Player.data && Spicetify.Player.data.item;
        if (current && current.uri === uri && current.name) {
            return current;
        }

        try {
            return await Spicetify.CosmosAsync.get("https://api.spotify.com/v1/tracks/" + id);
        } catch (error) {
            console.error("[open-in-youtube] could not read track " + uri, error);
            return null;
        }
    }

    function buildQuery(track) {
        const artists = (track.artists || [])
            .map(function (artist) { return artist && artist.name; })
            .filter(Boolean)
            .join(", ");
        const title = cleanTitle(track.name);
        return [artists, title].filter(Boolean).join(" ").trim();
    }

    const youtubeSearch = function (query) {
        return "https://www.youtube.com/results?search_query=" + encodeURIComponent(query);
    };

    const youtubeMusicSearch = function (query) {
        return "https://music.youtube.com/search?q=" + encodeURIComponent(query);
    };

    async function openIn(uris, buildUrl) {
        const selected = uris.slice(0, MAX_TRACKS);
        const queries = [];

        for (const uri of selected) {
            const track = await readTrack(uri);
            if (!track) continue;
            const query = buildQuery(track);
            if (query) queries.push(query);
        }

        if (queries.length === 0) {
            Spicetify.showNotification("Could not read the selected track", true);
            return;
        }

        for (const query of queries) {
            window.open(buildUrl(query));
        }

        if (uris.length > MAX_TRACKS) {
            Spicetify.showNotification("Opened " + MAX_TRACKS + " of " + uris.length + " tracks");
        }
    }

    const onlyTracks = function (uris) {
        return uris.length > 0 && uris.every(function (uri) { return TRACK_URI.test(uri); });
    };

    const ICON =
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">' +
        '<path d="M21.6 7.2a2.8 2.8 0 0 0-2-2C17.9 4.8 12 4.8 12 4.8s-5.9 0-7.6.4a2.8 2.8 0 0 0-2 2A29 29 0 0 0 2 12a29 29 0 0 0 .4 4.8 ' +
        'a2.8 2.8 0 0 0 2 2c1.7.4 7.6.4 7.6.4s5.9 0 7.6-.4a2.8 2.8 0 0 0 2-2A29 29 0 0 0 22 12a29 29 0 0 0-.4-4.8zM10 15.5v-7l6 3.5-6 3.5z"/>' +
        "</svg>";

    try {
        new Spicetify.ContextMenu.Item(
            "Open in YouTube",
            function (uris) { openIn(uris, youtubeSearch); },
            onlyTracks,
            ICON
        ).register();

        new Spicetify.ContextMenu.Item(
            "Open in YouTube Music",
            function (uris) { openIn(uris, youtubeMusicSearch); },
            onlyTracks,
            ICON
        ).register();

        console.log("[open-in-youtube] loaded");
    } catch (error) {
        console.error("[open-in-youtube] failed to register", error);
    }
})();
