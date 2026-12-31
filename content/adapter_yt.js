window.JAMMER_ADAPTER = (() => {
  let reqSeq = 0;
  let lastPlayAt = 0;
  let lastTelemetry = null;

  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data) return;
    if (event.data.type === "JAMMER_YTM_TELEMETRY") {
      lastTelemetry = event.data;
    }
  });

  function getVideo() {
    return document.querySelector("#movie_player video.html5-main-video") || document.querySelector("video");
  }

  function isAdPlaying() {
    const player = document.querySelector("#movie_player") || document.querySelector(".html5-video-player");
    return Boolean(player && (player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting")));
  }

  function getVideoId() {
    const urlId = new URLSearchParams(location.search).get("v");
    if (urlId) return urlId;
    if (lastTelemetry && lastTelemetry.videoId) return lastTelemetry.videoId;
    const shortMatch = location.pathname.match(/^\/shorts\/([a-zA-Z0-9_-]{11})/);
    return shortMatch ? shortMatch[1] : "";
  }

  function getState() {
    const video = getVideo();
    if (!video || isAdPlaying()) return null;

    const telFresh = lastTelemetry && Date.now() - lastTelemetry.ts < 2500;
    const videoId = getVideoId();

    const domTitleEl =
      document.querySelector("ytd-watch-metadata h1 yt-formatted-string") ||
      document.querySelector("h1.ytd-watch-metadata") ||
      document.querySelector("h1.title yt-formatted-string");
    const domChannelEl =
      document.querySelector("ytd-watch-metadata ytd-channel-name a") ||
      document.querySelector("#owner #channel-name a");

    const title = (domTitleEl && domTitleEl.textContent.trim()) ||
      (telFresh && lastTelemetry.title) ||
      document.title.replace(/\s*-\s*YouTube$/i, "").trim();

    if (!title || (!videoId && location.pathname === "/")) return null;

    const artist = (domChannelEl && domChannelEl.textContent.trim()) ||
      (telFresh && lastTelemetry.author) ||
      "YouTube";

    const artwork = videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "";

    let duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    let position = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    let isPlaying = !video.paused && !video.ended;

    if (telFresh && lastTelemetry.duration > 0) {
      if (!duration) duration = lastTelemetry.duration;
      if (Math.abs(lastTelemetry.currentTime - position) > 1.2 || position === 0) {
        position = lastTelemetry.currentTime;
      }
      if (lastTelemetry.playerState === 1) isPlaying = true;
      else if (lastTelemetry.playerState === 2) isPlaying = false;
    }

    const isReady = Boolean(title) && (duration > 0 || video.readyState >= 2);
    return {
      id: videoId || `${title}::${artist}`,
      title,
      artist,
      artwork,
      duration,
      position,
      isPlaying,
      isReady
    };
  }

  function play() {
    const v = getVideo();
    if (v && v.paused) {
      v.play().catch(() => {
        const btn = document.querySelector(".ytp-play-button");
        if (btn) btn.click();
      });
    }
  }

  function pause() {
    const v = getVideo();
    if (v && !v.paused) v.pause();
  }

  function togglePlay() {
    const v = getVideo();
    if (!v) return;
    if (v.paused) play();
    else pause();
  }

  function nextTrack() {
    const btn = document.querySelector(".ytp-next-button");
    if (btn) btn.click();
  }

  function prevTrack() {
    const v = getVideo();
    if (v && v.currentTime > 4) {
      seekTo(0);
      return;
    }
    const btn = document.querySelector(".ytp-prev-button");
    if (btn && btn.getAttribute("aria-disabled") !== "true") btn.click();
    else history.back();
  }

  function seekTo(sec) {
    const target = Math.max(0, sec);
    window.postMessage({ type: "JAMMER_YTM_SEEK_REQ", sec: target }, "*");
    const v = getVideo();
    if (v && Number.isFinite(v.duration) && v.duration > 0) {
      try { v.currentTime = Math.min(v.duration - 0.5, target); } catch (_) {}
    }
  }

  function searchTrack(title, artist) {
    return new Promise((resolve) => {
      const reqId = `yt_${Date.now()}_${++reqSeq}`;
      const query = `${title} ${artist || ""}`.trim();
      const timeout = setTimeout(() => {
        window.removeEventListener("message", onRes);
        resolve([]);
      }, 6500);

      function onRes(event) {
        if (event.source !== window || !event.data) return;
        if (event.data.type === "JAMMER_YTM_SEARCH_RES" && event.data.reqId === reqId) {
          clearTimeout(timeout);
          window.removeEventListener("message", onRes);
          resolve(event.data.results || []);
        }
      }
      window.addEventListener("message", onRes);
      window.postMessage({ type: "JAMMER_YTM_SEARCH_REQ", reqId, query }, "*");
    });
  }

  function playTrack(candidate) {
    if (!candidate) return Promise.resolve();
    const now = Date.now();
    if (now - lastPlayAt < 1800) return Promise.resolve();
    lastPlayAt = now;

    const videoId = candidate.id || candidate.videoId || (candidate.url && new URL(candidate.url).searchParams.get("v"));
    if (!videoId) return Promise.resolve();

    return new Promise((resolve) => {
      const reqId = `ytp_${Date.now()}_${++reqSeq}`;
      const timeout = setTimeout(() => {
        window.removeEventListener("message", onRes);
        window.postMessage({ type: "JAMMER_SUPPRESS_BEFOREUNLOAD" }, "*");
        window.location.href = `https://www.youtube.com/watch?v=${videoId}`;
        resolve();
      }, 2200);

      function onRes(event) {
        if (event.source !== window || !event.data) return;
        if (event.data.type === "JAMMER_YTM_PLAY_RES" && event.data.reqId === reqId) {
          clearTimeout(timeout);
          window.removeEventListener("message", onRes);
          if (!event.data.ok) {
            window.postMessage({ type: "JAMMER_SUPPRESS_BEFOREUNLOAD" }, "*");
            window.location.href = `https://www.youtube.com/watch?v=${videoId}`;
          }
          resolve();
        }
      }
      window.addEventListener("message", onRes);
      window.postMessage({ type: "JAMMER_YTM_PLAY_REQ", reqId, videoId }, "*");
    });
  }

  function getQueue() {
    return new Promise((resolve) => {
      const videoId = getVideoId();
      const playlistId = new URLSearchParams(location.search).get("list") || "";
      if (!videoId && !playlistId) { resolve([]); return; }

      const reqId = `ytq_${Date.now()}_${++reqSeq}`;
      const timeout = setTimeout(() => {
        window.removeEventListener("message", onRes);
        resolve([]);
      }, 5000);

      function onRes(event) {
        if (event.source !== window || !event.data) return;
        if (event.data.type === "JAMMER_YTM_QUEUE_RES" && event.data.reqId === reqId) {
          clearTimeout(timeout);
          window.removeEventListener("message", onRes);
          resolve(event.data.items || []);
        }
      }
      window.addEventListener("message", onRes);
      window.postMessage({ type: "JAMMER_YTM_QUEUE_REQ", reqId, videoId, playlistId }, "*");
    });
  }

  function playQueueItem(item) {
    if (!item || !item.videoId) return Promise.resolve();
    return playTrack({ id: item.videoId, title: item.title, artist: item.artist });
  }

  return {
    platform: "youtube",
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
