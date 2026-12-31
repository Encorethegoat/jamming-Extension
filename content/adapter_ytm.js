window.JAMMER_ADAPTER = (() => {
  let mpTelemetry = null;
  window.addEventListener("message", (event) => {
    if (event.source === window && event.data && event.data.type === "JAMMER_YTM_TELEMETRY") {
      mpTelemetry = event.data;
    }
  });

  function getVideo() {
    const main = document.querySelector("#movie_player video.html5-main-video");
    if (main) return main;
    const videos = Array.from(document.querySelectorAll("video"));
    return videos.find((v) => v.readyState > 0 && v.src) || videos.find((v) => v.src) || videos[0] || null;
  }

  function parseTimeStr(str) {
    if (!str) return null;
    const parts = str.trim().split(":").map((n) => parseInt(n, 10));
    if (parts.some(Number.isNaN)) return null;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return null;
  }

  function readBarTimes() {
    // 1. Read "0:19 / 5:24" directly from YouTube Music's player bar
    const timeInfo = document.querySelector("ytmusic-player-bar .time-info");
    if (timeInfo && timeInfo.textContent && timeInfo.textContent.includes("/")) {
      const [posStr, durStr] = timeInfo.textContent.split("/");
      const pos = parseTimeStr(posStr);
      const dur = parseTimeStr(durStr);
      if (pos !== null && dur !== null && dur > 0) {
        return { pos, dur };
      }
    }
    // 2. Fallback: #progress-bar slider attributes
    const slider = document.querySelector("ytmusic-player-bar #progress-bar");
    if (slider) {
      const pos = parseFloat(slider.getAttribute("value") || slider.value);
      const dur = parseFloat(slider.getAttribute("aria-valuemax") || slider.max);
      if (Number.isFinite(pos) && Number.isFinite(dur) && dur > 0) {
        return { pos, dur };
      }
    }
    return null;
  }

  function getVideoId() {
    const params = new URLSearchParams(location.search);
    if (params.get("v")) return params.get("v");
    const link = document.querySelector("ytmusic-player-bar a.yt-simple-endpoint[href*='watch?v=']");
    if (link) {
      const m = link.getAttribute("href").match(/[?&]v=([^&]+)/);
      if (m) return m[1];
    }
    return "";
  }

  function getArtwork(meta) {
    if (meta && Array.isArray(meta.artwork) && meta.artwork.length) {
      return meta.artwork[meta.artwork.length - 1].src || meta.artwork[0].src || "";
    }
    const img = document.querySelector("ytmusic-player-bar img.image, ytmusic-player-bar img");
    return (img && img.src) || "";
  }

  function getState() {
    const video = getVideo();
    const player = document.querySelector("#movie_player") || document.querySelector(".html5-video-player");
    if (player && (player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting"))) {
      return null;
    }

    const meta = navigator.mediaSession && navigator.mediaSession.metadata;
    const domTitle = document.querySelector("ytmusic-player-bar .title")?.textContent?.trim() || "";
    const bylineEl = document.querySelector("ytmusic-player-bar .byline");
    let domArtist = "";
    if (bylineEl) {
      const raw = bylineEl.textContent || "";
      domArtist = raw.split("•")[0].trim();
    }

    const hasFreshMp = Boolean(mpTelemetry && Date.now() - mpTelemetry.ts < 2000);
    const title = (meta && meta.title) || domTitle || (hasFreshMp && mpTelemetry.title) || "";
    const artist = (meta && meta.artist) || domArtist || (hasFreshMp && mpTelemetry.author) || "";
    if (!title) return null;

    const barTimes = readBarTimes();
    let duration = 0;
    let position = 0;
    let isPlaying = false;
    let isReady = false;

    // 1. Prefer live #movie_player API (immune to stale DOM / MSE buffer offsets)
    if (hasFreshMp && mpTelemetry.duration > 0) {
      duration = Math.round(mpTelemetry.duration);
      position = Math.max(0, Math.min(duration, mpTelemetry.currentTime));
      isPlaying = mpTelemetry.playerState === 1;
      isReady = mpTelemetry.playerState !== -1 && duration > 0;
    } else if (barTimes && barTimes.dur > 0) {
      // 2. Fallback: player bar .time-info
      duration = barTimes.dur;
      position = Math.max(0, Math.min(duration, barTimes.pos));
      const playBtn = document.querySelector("ytmusic-player-bar #play-pause-button");
      const btnTitle = (playBtn?.getAttribute("title") || playBtn?.getAttribute("aria-label") || "").toLowerCase();
      isPlaying = video && video.readyState >= 2 ? (!video.paused && !video.ended) : btnTitle.includes("pause");
      isReady = true;
    } else if (video && Number.isFinite(video.duration) && video.duration > 0) {
      // 3. Fallback: raw <video> element
      duration = Math.round(video.duration);
      position = Math.max(0, Math.min(duration, video.currentTime || 0));
      isPlaying = !video.paused && !video.ended && video.readyState >= 2;
      isReady = video.readyState >= 2;
    }

    // Sanity check: if player bar duration disagrees with movie_player by > 5s (mid-transition), wait for settle
    if (hasFreshMp && barTimes && barTimes.dur > 0 && Math.abs(barTimes.dur - duration) > 5) {
      // Prefer barTimes if it matches current track transition, or mark not-ready for 1 tick
      if (barTimes.pos <= 3) {
        duration = barTimes.dur;
        position = barTimes.pos;
      }
    }

    const vid = (hasFreshMp && mpTelemetry.videoId) || getVideoId();

    return {
      platform: "ytm",
      id: vid,
      title,
      artist,
      artwork: getArtwork(meta),
      duration,
      position,
      isPlaying,
      isReady
    };
  }

  function play() {
    const video = getVideo();
    if (video && video.paused) {
      video.play().catch(() => {
        const btn = document.querySelector("#play-pause-button");
        const title = (btn?.getAttribute("title") || btn?.getAttribute("aria-label") || "").toLowerCase();
        if (btn && title.includes("play")) btn.click();
      });
    }
  }

  function pause() {
    const video = getVideo();
    if (video && !video.paused) {
      video.pause();
    }
  }

  function togglePlay() {
    const video = getVideo();
    if (!video) {
      const btn = document.querySelector("#play-pause-button");
      if (btn) btn.click();
      return;
    }
    if (video.paused) play();
    else pause();
  }

  function nextTrack() {
    const btn = document.querySelector(".next-button, ytmusic-player-bar [aria-label='Next'], ytmusic-player-bar [title='Next']");
    if (btn) btn.click();
  }

  function prevTrack() {
    const btn = document.querySelector(".previous-button, ytmusic-player-bar [aria-label='Previous'], ytmusic-player-bar [title='Previous']");
    if (btn) btn.click();
  }

  function seekTo(sec) {
    if (!Number.isFinite(sec) || sec < 0) return;
    const video = getVideo();
    const maxSec = video && Number.isFinite(video.duration) && video.duration > 1 ? video.duration - 0.5 : sec;
    const clamped = Math.max(0, Math.min(maxSec, sec));

    // Use YouTube's official movie_player.seekTo via MAIN world + direct video fallback
    window.postMessage({ type: "JAMMER_YTM_SEEK_REQ", sec: clamped }, "*");
    if (video) {
      try { video.currentTime = clamped; } catch (_) {}
    }
  }

  function searchTrack(title, artist) {
    return new Promise((resolve) => {
      const reqId = `ytm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const timeout = setTimeout(() => {
        window.removeEventListener("message", onMsg);
        resolve([]);
      }, 6500);

      function onMsg(event) {
        if (event.source !== window || !event.data || event.data.type !== "JAMMER_YTM_SEARCH_RES") return;
        if (event.data.reqId !== reqId) return;
        clearTimeout(timeout);
        window.removeEventListener("message", onMsg);
        resolve(event.data.results || []);
      }

      window.addEventListener("message", onMsg);
      window.postMessage({
        type: "JAMMER_YTM_SEARCH_REQ",
        reqId,
        query: `${title} ${artist || ""}`.trim()
      }, "*");
    });
  }

  function playTrack(candidate) {
    if (!candidate || !candidate.id) return Promise.resolve(false);
    const currentId = getVideoId();
    if (currentId && currentId === candidate.id) {
      play();
      return Promise.resolve(true);
    }

    return new Promise((resolve) => {
      const reqId = `play_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const timer = setTimeout(() => {
        window.removeEventListener("message", onRes);
        window.postMessage({ type: "JAMMER_SUPPRESS_BEFOREUNLOAD" }, "*");
        setTimeout(() => {
          window.location.href = `https://music.youtube.com/watch?v=${candidate.id}`;
        }, 60);
        resolve(true);
      }, 2500);

      function onRes(event) {
        if (event.source !== window || !event.data || event.data.type !== "JAMMER_YTM_PLAY_RES") return;
        if (event.data.reqId !== reqId) return;
        clearTimeout(timer);
        window.removeEventListener("message", onRes);
        if (event.data.ok) {
          resolve(true);
        } else {
          window.postMessage({ type: "JAMMER_SUPPRESS_BEFOREUNLOAD" }, "*");
          setTimeout(() => {
            window.location.href = `https://music.youtube.com/watch?v=${candidate.id}`;
          }, 60);
          resolve(true);
        }
      }

      window.addEventListener("message", onRes);
      window.postMessage({ type: "JAMMER_YTM_PLAY_REQ", reqId, videoId: candidate.id }, "*");
    });
  }


  let queueDomRefs = new Map();
  let lastApiQueue = [];
  let lastApiQueueKey = "";
  let lastApiQueueAt = 0;

  function getHeaderArtwork() {
    const img =
      document.querySelector("ytmusic-responsive-header-renderer img") ||
      document.querySelector("ytmusic-detail-header-renderer img") ||
      document.querySelector("ytmusic-player-bar img.image, ytmusic-player-bar img");
    return (img && img.src) || "";
  }

  function getPlaylistId() {
    const params = new URLSearchParams(location.search);
    if (params.get("list")) return params.get("list");
    const link = document.querySelector("ytmusic-player-bar a[href*='list=']");
    if (link) {
      const m = (link.getAttribute("href") || "").match(/[?&]list=([^&]+)/);
      if (m) return m[1];
    }
    return "";
  }

  function fetchQueueFromInnertube(videoId, playlistId) {
    return new Promise((resolve) => {
      const reqId = `ytmq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const timer = setTimeout(() => {
        window.removeEventListener("message", onMsg);
        resolve([]);
      }, 5000);
      function onMsg(event) {
        if (event.source !== window || !event.data || event.data.type !== "JAMMER_YTM_QUEUE_RES") return;
        if (event.data.reqId !== reqId) return;
        clearTimeout(timer);
        window.removeEventListener("message", onMsg);
        resolve(event.data.items || []);
      }
      window.addEventListener("message", onMsg);
      window.postMessage({ type: "JAMMER_YTM_QUEUE_REQ", reqId, videoId, playlistId }, "*");
    });
  }

  async function getQueue(force = false) {
    queueDomRefs.clear();
    const curState = getState();
    const fallbackArt = (curState && curState.artwork) || getHeaderArtwork();
    const curTitleLower = (curState && curState.title ? curState.title : "").toLowerCase();

    // 1. Primary: Open Up Next queue items in DOM (instant & exact)
    const qItems = Array.from(document.querySelectorAll("ytmusic-player-queue ytmusic-player-queue-item"));
    if (qItems.length) {
      let startIdx = qItems.findIndex((el) => el.hasAttribute("selected") || el.getAttribute("play-button-state") === "playing" || el.getAttribute("play-button-state") === "paused");
      if (startIdx < 0) startIdx = 0;
      const slice = qItems.slice(Math.max(0, startIdx), Math.max(0, startIdx) + 18);
      const out = [];
      slice.forEach((el, idx) => {
        const title = el.querySelector(".song-title")?.textContent?.trim() || "";
        const artist = el.querySelector(".byline")?.textContent?.trim() || "";
        const durText = el.querySelector(".duration")?.textContent?.trim() || "";
        const img = el.querySelector("img");
        const isCurrent = el.hasAttribute("selected") || el.getAttribute("play-button-state") === "playing" || el.getAttribute("play-button-state") === "paused";
        const key = `ytmq_${idx}_${title}`;
        if (title) {
          queueDomRefs.set(key, el);
          out.push({
            id: key,
            title,
            artist: artist.split("•")[0].trim(),
            duration: parseTimeStr(durText) || 0,
            thumb: (img && img.src) || fallbackArt,
            isCurrent
          });
        }
      });
      if (out.length) return out;
    }

    // 2. Secondary: Tracks visible on the current Album or Playlist page (instant DOM scrape)
    const listItems = Array.from(document.querySelectorAll("ytmusic-responsive-list-item-renderer")).slice(0, 20);
    if (listItems.length) {
      const out = [];
      listItems.forEach((el, idx) => {
        const titleEl =
          el.querySelector(".title-column .title") ||
          el.querySelector("yt-formatted-string.title") ||
          el.querySelector(".flex-columns ytmusic-responsive-list-item-flex-column-renderer:first-child a") ||
          el.querySelector(".flex-columns ytmusic-responsive-list-item-flex-column-renderer:first-child yt-formatted-string");
        const title = titleEl ? titleEl.textContent.trim() : "";

        const secCol = el.querySelector(".secondary-flex-columns");
        let artist = secCol ? secCol.textContent.trim() : "";
        artist = artist.split("•")[0].replace(/\s+/g, " ").trim();

        const durEl = el.querySelector(".fixed-columns yt-formatted-string, .duration");
        const durText = durEl ? durEl.textContent.trim() : "";

        const img = el.querySelector("ytmusic-thumbnail-renderer img, img");
        const link = el.querySelector('a[href*="watch?v="]');
        const href = link ? link.getAttribute("href") || "" : "";
        const m = href.match(/[?&]v=([^&]+)/);
        const key = m ? m[1] : `ytml_${idx}_${title}`;

        const playBtn = el.querySelector("ytmusic-play-button-renderer");
        const btnState = playBtn ? playBtn.getAttribute("state") : "";
        const isCurrent =
          btnState === "playing" ||
          btnState === "paused" ||
          Boolean(curTitleLower && title && title.toLowerCase() === curTitleLower);

        if (title) {
          queueDomRefs.set(key, el);
          out.push({
            id: key,
            videoId: m ? m[1] : "",
            title,
            artist,
            duration: parseTimeStr(durText) || 0,
            thumb: (img && img.src && !img.src.startsWith("data:")) ? img.src : fallbackArt,
            isCurrent
          });
        }
      });
      if (out.length) return out;
    }

    // 3. Tertiary: Innertube /youtubei/v1/next API (works even when browsing Home/Explore with Up Next collapsed!)
    const vid = getVideoId();
    const listId = getPlaylistId();
    const apiKey = `${vid}::${listId}`;
    if ((vid || listId) && (force || apiKey !== lastApiQueueKey || Date.now() - lastApiQueueAt > 12000)) {
      const apiItems = await fetchQueueFromInnertube(vid, listId);
      if (apiItems.length) {
        lastApiQueue = apiItems.map((it) => ({ ...it, thumb: it.thumb || fallbackArt }));
        lastApiQueueKey = apiKey;
        lastApiQueueAt = Date.now();
        return lastApiQueue;
      }
    }
    return lastApiQueue;
  }

  async function playQueueItem(item) {
    if (!item) return false;
    const el = queueDomRefs.get(item.id);
    if (el) {
      const playBtn =
        el.querySelector("ytmusic-play-button-renderer") ||
        el.querySelector(".play-button") ||
        el.querySelector(".left-items") ||
        el.querySelector("a.yt-simple-endpoint") ||
        el.querySelector(".song-title");
      if (playBtn) {
        playBtn.click();
        return true;
      }
      el.click();
      return true;
    }
    if (item.videoId) {
      return playTrack({ id: item.videoId });
    }
    return false;
  }

  return {
    platform: "ytm",
    getState,
    play,
    pause,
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
