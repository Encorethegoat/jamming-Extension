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

  async function playTrack(candidate) {
    if (!candidate || !candidate.id) return false;
    const targetUrl = `https://music.youtube.com/watch?v=${candidate.id}`;
    if (location.href !== targetUrl) {
      window.location.href = targetUrl;
    } else {
      play();
    }
    return true;
  }

  return {
    platform: "ytm",
    getState,
    play,
    pause,
    seekTo,
    searchTrack,
    playTrack
  };
})();
