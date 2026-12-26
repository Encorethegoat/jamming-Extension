window.JAMMER_ADAPTER = (() => {
  let spotifyToken = null;
  let lastPosVal = -1;
  let lastPosChangedAt = 0;

  window.addEventListener("message", (event) => {
    if (event.source === window && event.data && event.data.type === "JAMMER_SPOTIFY_TOKEN") {
      spotifyToken = event.data.token;
    }
  });

  function parseTime(str) {
    if (!str) return 0;
    const parts = str.trim().split(":").map((n) => parseInt(n, 10));
    if (parts.some(Number.isNaN)) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  }

  function getTrackIdFromDom() {
    const link = document.querySelector('[data-testid="context-item-link"]');
    if (link && link.getAttribute("href")) {
      const m = link.getAttribute("href").match(/\/track\/([a-zA-Z0-9]+)/);
      if (m) return m[1];
    }
    return "";
  }

  function detectIsPlaying(position) {
    const now = Date.now();
    if (position !== lastPosVal) {
      if (lastPosVal >= 0 && position > lastPosVal) {
        lastPosChangedAt = now;
      }
      lastPosVal = position;
    }

    // 1. MediaSession playbackState (most reliable when present)
    if (navigator.mediaSession && navigator.mediaSession.playbackState) {
      if (navigator.mediaSession.playbackState === "playing") return true;
      if (navigator.mediaSession.playbackState === "paused") return false;
    }

    // 2. Play/Pause button aria-label
    const playBtn = document.querySelector('[data-testid="control-button-playpause"]');
    if (playBtn) {
      const aria = (playBtn.getAttribute("aria-label") || playBtn.getAttribute("title") || "").toLowerCase();
      if (aria.includes("pause")) return true;
      if (aria.includes("play")) return false;
    }

    // 3. Fallback: did playback-position advance within the last 1.8s?
    return now - lastPosChangedAt < 1800;
  }

  function getState() {
    const meta = navigator.mediaSession && navigator.mediaSession.metadata;
    const domTitle = document.querySelector('[data-testid="context-item-info-title"]')?.textContent?.trim() || "";
    const domArtist = document.querySelector('[data-testid="context-item-info-subtitles"]')?.textContent?.trim() || "";

    const title = (meta && meta.title) || domTitle;
    const artist = (meta && meta.artist) || domArtist;

    if (!title || /Advertisement/i.test(title)) {
      return null;
    }

    const posText = document.querySelector('[data-testid="playback-position"]')?.textContent || "0:00";
    const durText = document.querySelector('[data-testid="playback-duration"]')?.textContent || "0:00";
    const position = parseTime(posText);
    const duration = parseTime(durText);
    const isPlaying = detectIsPlaying(position);

    return {
      platform: "spotify",
      id: getTrackIdFromDom(),
      title,
      artist,
      duration,
      position,
      isPlaying,
      isReady: duration > 0
    };
  }

  async function setPlaying(shouldPlay) {
    const cur = getState();
    if (cur && cur.isPlaying === shouldPlay) return;

    // Try clicking UI play/pause button first (works on both Free & Premium)
    const playBtn = document.querySelector('[data-testid="control-button-playpause"]');
    if (playBtn) {
      playBtn.click();
      return;
    }

    // Fallback to Spotify Web API if token available
    if (spotifyToken) {
      try {
        await fetch(`https://api.spotify.com/v1/me/player/${shouldPlay ? "play" : "pause"}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${spotifyToken}` }
        });
      } catch (_) {}
    }
  }

  async function seekTo(sec) {
    const state = getState();
    if (!state || !state.duration || !Number.isFinite(sec) || sec < 0) return;
    const clamped = Math.max(0, Math.min(state.duration - 1, sec));

    // 1. Prefer Spotify Web API seek (millisecond-accurate, no UI quirks)
    if (spotifyToken) {
      try {
        const ms = Math.round(clamped * 1000);
        const res = await fetch(`https://api.spotify.com/v1/me/player/seek?position_ms=${ms}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${spotifyToken}` }
        });
        if (res.ok || res.status === 204) return;
      } catch (_) {}
    }

    // 2. Fallback: Pointer + Mouse events on progress bar
    const bar =
      document.querySelector('[data-testid="playback-progressbar"] [data-testid="progress-bar"]') ||
      document.querySelector('[data-testid="playback-progressbar"]');
    if (!bar) return;

    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(0.99, clamped / state.duration));
    const clientX = rect.left + rect.width * ratio;
    const clientY = rect.top + rect.height / 2;

    const evInit = { bubbles: true, cancelable: true, clientX, clientY, pointerId: 1, button: 0 };
    bar.dispatchEvent(new PointerEvent("pointerdown", evInit));
    bar.dispatchEvent(new MouseEvent("mousedown", evInit));
    bar.dispatchEvent(new PointerEvent("pointerup", evInit));
    bar.dispatchEvent(new MouseEvent("mouseup", evInit));
    bar.dispatchEvent(new MouseEvent("click", evInit));
  }

  async function searchTrack(title, artist) {
    if (!spotifyToken) return [];
    const q = encodeURIComponent(`${title} ${artist || ""}`.trim());
    try {
      const res = await fetch(`https://api.spotify.com/v1/search?q=${q}&type=track&limit=6`, {
        headers: { Authorization: `Bearer ${spotifyToken}` }
      });
      if (!res.ok) return [];
      const data = await res.json();
      const items = (data.tracks && data.tracks.items) || [];
      return items.map((t) => ({
        id: t.id,
        uri: t.uri,
        title: t.name,
        artist: (t.artists || []).map((a) => a.name).join(", "),
        duration: Math.round((t.duration_ms || 0) / 1000),
        url: `https://open.spotify.com/track/${t.id}`,
        thumb: t.album && t.album.images && t.album.images.length ? t.album.images[t.album.images.length - 1].url : ""
      }));
    } catch (_) {
      return [];
    }
  }

  async function playTrack(candidate) {
    if (!candidate) return false;
    const uri = candidate.uri || (candidate.id ? `spotify:track:${candidate.id}` : null);
    if (spotifyToken && uri) {
      try {
        const res = await fetch("https://api.spotify.com/v1/me/player/play", {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${spotifyToken}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ uris: [uri] })
        });
        if (res.ok || res.status === 204) return true;
      } catch (_) {}
    }

    if (candidate.url) {
      window.location.href = candidate.url;
      return true;
    }
    return false;
  }

  return {
    platform: "spotify",
    getState,
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    seekTo,
    searchTrack,
    playTrack
  };
})();
