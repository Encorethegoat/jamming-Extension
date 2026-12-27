window.JAMMER_ADAPTER = (() => {
  let spotifyToken = null;
  let lastPosVal = -1;
  let lastPosChangedAt = 0;

  window.addEventListener("message", (event) => {
    if (event.source === window && event.data && event.data.type === "JAMMER_SPOTIFY_TOKEN") {
      spotifyToken = event.data.token;
    }
  });

  function requestToken() {
    window.postMessage({ type: "JAMMER_REQUEST_SPOTIFY_TOKEN" }, "*");
  }
  requestToken();
  setTimeout(requestToken, 1200);

  async function ensureToken() {
    if (spotifyToken) return spotifyToken;
    requestToken();
    await new Promise((r) => setTimeout(r, 300));
    return spotifyToken;
  }

  function parseTime(str) {
    if (!str) return 0;
    const parts = str.trim().split(":").map((n) => parseInt(n, 10));
    if (parts.some(Number.isNaN)) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  }

  function getTrackIdFromDom() {
    const link = document.querySelector('[data-testid="context-item-link"], [data-testid="now-playing-widget"] a[href*="/track/"]');
    if (link && link.getAttribute("href")) {
      const m = link.getAttribute("href").match(/\/track\/([a-zA-Z0-9]+)/);
      if (m) return m[1];
    }
    return "";
  }

  function getArtwork(meta) {
    if (meta && Array.isArray(meta.artwork) && meta.artwork.length) {
      return meta.artwork[meta.artwork.length - 1].src || meta.artwork[0].src || "";
    }
    const img = document.querySelector('[data-testid="cover-art-image"], [data-testid="now-playing-widget"] img');
    return (img && img.src) || "";
  }

  function detectIsPlaying(position) {
    const now = Date.now();
    if (position !== lastPosVal) {
      if (lastPosVal >= 0 && position > lastPosVal) {
        lastPosChangedAt = now;
      }
      lastPosVal = position;
    }

    if (navigator.mediaSession && navigator.mediaSession.playbackState) {
      if (navigator.mediaSession.playbackState === "playing") return true;
      if (navigator.mediaSession.playbackState === "paused") return false;
    }

    const playBtn = document.querySelector('[data-testid="control-button-playpause"]');
    if (playBtn) {
      const aria = (playBtn.getAttribute("aria-label") || playBtn.getAttribute("title") || "").toLowerCase();
      if (aria.includes("pause")) return true;
      if (aria.includes("play")) return false;
    }

    return now - lastPosChangedAt < 1800;
  }

  function getState() {
    const meta = navigator.mediaSession && navigator.mediaSession.metadata;
    const domTitle =
      document.querySelector('[data-testid="context-item-info-title"]')?.textContent?.trim() ||
      document.querySelector('[data-testid="context-item-link"]')?.textContent?.trim() ||
      "";
    const domArtist =
      document.querySelector('[data-testid="context-item-info-subtitles"]')?.textContent?.trim() || "";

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
      artwork: getArtwork(meta),
      duration,
      position,
      isPlaying,
      isReady: duration > 0
    };
  }

  async function setPlaying(shouldPlay) {
    const cur = getState();
    if (cur && cur.isPlaying === shouldPlay) return;

    const playBtn = document.querySelector('[data-testid="control-button-playpause"]');
    if (playBtn) {
      playBtn.click();
      return;
    }

    const tok = await ensureToken();
    if (tok) {
      try {
        await fetch(`https://api.spotify.com/v1/me/player/${shouldPlay ? "play" : "pause"}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${tok}` }
        });
      } catch (_) {}
    }
  }

  function togglePlay() {
    const cur = getState();
    setPlaying(!(cur && cur.isPlaying));
  }

  function nextTrack() {
    const btn = document.querySelector('[data-testid="control-button-skip-forward"]');
    if (btn) btn.click();
  }

  function prevTrack() {
    const btn = document.querySelector('[data-testid="control-button-skip-back"]');
    if (btn) btn.click();
  }

  async function seekTo(sec) {
    const state = getState();
    if (!state || !state.duration || !Number.isFinite(sec) || sec < 0) return;
    const clamped = Math.max(0, Math.min(state.duration - 1, sec));

    const tok = await ensureToken();
    if (tok) {
      try {
        const ms = Math.round(clamped * 1000);
        const res = await fetch(`https://api.spotify.com/v1/me/player/seek?position_ms=${ms}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${tok}` }
        });
        if (res.ok || res.status === 204) return;
      } catch (_) {}
    }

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
    const tok = await ensureToken();
    if (!tok) return [];
    const q = encodeURIComponent(`${title} ${artist || ""}`.trim());
    try {
      const res = await fetch(`https://api.spotify.com/v1/search?q=${q}&type=track&limit=6`, {
        headers: { Authorization: `Bearer ${tok}` }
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

  async function getWebDeviceId(tok) {
    try {
      const res = await fetch("https://api.spotify.com/v1/me/player/devices", {
        headers: { Authorization: `Bearer ${tok}` }
      });
      if (!res.ok) return null;
      const data = await res.json();
      const devs = data.devices || [];
      const active = devs.find((d) => d.is_active) || devs.find((d) => /web player/i.test(d.name)) || devs[0];
      return active ? active.id : null;
    } catch (_) {
      return null;
    }
  }

  async function playTrack(candidate) {
    if (!candidate) return false;
    const uri = candidate.uri || (candidate.id ? `spotify:track:${candidate.id}` : null);
    const tok = await ensureToken();

    if (tok && uri) {
      try {
        let res = await fetch("https://api.spotify.com/v1/me/player/play", {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${tok}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ uris: [uri] })
        });
        if (res.ok || res.status === 204) return true;

        if (res.status === 404) {
          const devId = await getWebDeviceId(tok);
          if (devId) {
            res = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(devId)}`, {
              method: "PUT",
              headers: {
                Authorization: `Bearer ${tok}`,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({ uris: [uri] })
            });
            if (res.ok || res.status === 204) return true;
          }
        }
      } catch (_) {}
    }

    if (candidate.url) {
      window.postMessage({ type: "JAMMER_SUPPRESS_BEFOREUNLOAD" }, "*");
      setTimeout(() => {
        window.location.href = candidate.url;
      }, 60);
      return true;
    }
    return false;
  }


  let cachedQueue = [];
  let lastQueueFetchAt = 0;
  let spRowRefs = new Map();

  function getPageCoverArt() {
    const img =
      document.querySelector('[data-testid="entityTitle"] ~ * img') ||
      document.querySelector('main img[src*="i.scdn.co"]') ||
      document.querySelector('[data-testid="cover-art-image"]');
    return (img && img.src) || "";
  }

  async function getQueue(force = false) {
    spRowRefs.clear();
    const curState = getState();
    const fallbackArt = (curState && curState.artwork) || getPageCoverArt();
    const curTitleLower = (curState && curState.title ? curState.title : "").toLowerCase();

    // 1. Primary: Spotify Web API /me/player/queue
    const now = Date.now();
    const tok = await ensureToken();
    if (tok && (force || !cachedQueue.length || now - lastQueueFetchAt > 6000)) {
      try {
        const res = await fetch("https://api.spotify.com/v1/me/player/queue", {
          headers: { Authorization: `Bearer ${tok}` }
        });
        if (res.ok) {
          const data = await res.json();
          const list = [];
          if (data.currently_playing && data.currently_playing.name) {
            const c = data.currently_playing;
            list.push({
              id: c.id || "",
              uri: c.uri || "",
              title: c.name,
              artist: (c.artists || []).map((a) => a.name).join(", "),
              duration: Math.round((c.duration_ms || 0) / 1000),
              thumb: c.album?.images?.length ? c.album.images[c.album.images.length - 1].url : fallbackArt,
              url: c.id ? `https://open.spotify.com/track/${c.id}` : "",
              isCurrent: true
            });
          }
          const q = Array.isArray(data.queue) ? data.queue.slice(0, 16) : [];
          q.forEach((t) => {
            if (!t || !t.name) return;
            list.push({
              id: t.id || "",
              uri: t.uri || "",
              title: t.name,
              artist: (t.artists || []).map((a) => a.name).join(", "),
              duration: Math.round((t.duration_ms || 0) / 1000),
              thumb: t.album?.images?.length ? t.album.images[t.album.images.length - 1].url : fallbackArt,
              url: t.id ? `https://open.spotify.com/track/${t.id}` : "",
              isCurrent: false
            });
          });
          if (list.length > 1) {
            cachedQueue = list;
            lastQueueFetchAt = now;
            return list;
          }
        }
      } catch (_) {}
    }

    // 2. Fallback: Scrape visible Album / Playlist tracklist rows directly from DOM
    const rows = Array.from(document.querySelectorAll('[data-testid="tracklist-row"]')).slice(0, 20);
    if (rows.length) {
      const scraped = [];
      rows.forEach((row, i) => {
        const linkEl = row.querySelector('a[data-testid="internal-track-link"], a[href*="/track/"]');
        const titleEl =
          (linkEl && (linkEl.querySelector("div") || linkEl)) ||
          row.querySelector('[data-testid="internal-track-link"]') ||
          row.querySelector('[dir="auto"]');
        const title = titleEl ? titleEl.textContent.trim() : "";
        if (!title) return;

        const href = linkEl ? linkEl.getAttribute("href") || "" : "";
        const m = href.match(/\/track\/([a-zA-Z0-9]+)/);
        const id = m ? m[1] : `spdom_${i}_${title}`;
        const img = row.querySelector("img");
        const artistEls = Array.from(row.querySelectorAll('a[href*="/artist/"]'));
        const artist = artistEls.map((a) => a.textContent.trim()).join(", ");

        // Find duration text matching M:SS
        let dur = 0;
        const textNodes = Array.from(row.querySelectorAll("div, span"));
        for (let k = textNodes.length - 1; k >= 0; k--) {
          const txt = textNodes[k].textContent.trim();
          if (/^\d{1,2}:\d{2}$/.test(txt)) {
            dur = parseTime(txt);
            break;
          }
        }

        spRowRefs.set(id, row);
        scraped.push({
          id,
          uri: m ? `spotify:track:${m[1]}` : "",
          title,
          artist,
          duration: dur,
          thumb: (img && img.src) || fallbackArt,
          url: m ? `https://open.spotify.com/track/${m[1]}` : "",
          isCurrent: Boolean(curTitleLower && title.toLowerCase() === curTitleLower)
        });
      });
      if (scraped.length) {
        cachedQueue = scraped;
        lastQueueFetchAt = now;
        return scraped;
      }
    }
    return cachedQueue;
  }

  async function playQueueItem(item) {
    if (!item) return false;
    // Prefer clicking the row's Play button directly (works on both Spotify Free & Premium without reload!)
    const row = spRowRefs.get(item.id);
    if (row) {
      const btn = row.querySelector('button[aria-label*="Play"], button[data-testid="play-button"]');
      if (btn) {
        btn.click();
        return true;
      }
      row.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
      return true;
    }
    return playTrack(item);
  }

  return {
    platform: "spotify",
    getState,
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    togglePlay,
    nextTrack,
    prevTrack,
    seekTo,
    searchTrack,
    playTrack,
    getQueue,
    playQueueItem
  };
})();
