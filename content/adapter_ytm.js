window.JAMMER_ADAPTER = (() => {
  function getVideo() {
    const videos = Array.from(document.querySelectorAll("video"));
    return videos.find((v) => v.readyState > 0 && v.src) || videos.find((v) => v.src) || videos[0] || null;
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

    const title = (meta && meta.title) || domTitle;
    const artist = (meta && meta.artist) || domArtist;
    if (!title) return null;

    const duration = video && Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : 0;
    const position = video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const isPlaying = video
      ? (!video.paused && !video.ended && video.readyState >= 2)
      : (navigator.mediaSession?.playbackState === "playing");

    return {
      platform: "ytm",
      id: getVideoId(),
      title,
      artist,
      artwork: getArtwork(meta),
      duration,
      position,
      isPlaying,
      isReady: Boolean(video && video.readyState >= 2 && duration > 0)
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
    const video = getVideo();
    if (video && Number.isFinite(sec) && sec >= 0) {
      const maxSec = Number.isFinite(video.duration) && video.duration > 1 ? video.duration - 0.5 : sec;
      video.currentTime = Math.max(0, Math.min(maxSec, sec));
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
    playTrack
  };
})();
