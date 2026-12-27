window.JAMMER_ADAPTER = (() => {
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

    const title = (meta && meta.title) || domTitle;
    const artist = (meta && meta.artist) || domArtist;
    if (!title) return null;

    const barTimes = readBarTimes();
    let duration = video && Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : 0;
    let position = video && Number.isFinite(video.currentTime) ? video.currentTime : 0;

    // Ground-truth timeline check: if player bar shows valid time and <video> disagrees by >1.5s, trust the player bar!
    if (barTimes) {
      duration = barTimes.dur;
      if (!video || !Number.isFinite(video.currentTime) || Math.abs(position - barTimes.pos) > 1.5) {
        position = barTimes.pos;
      }
    }

    const playBtn = document.querySelector("ytmusic-player-bar #play-pause-button");
    const btnTitle = (playBtn?.getAttribute("title") || playBtn?.getAttribute("aria-label") || "").toLowerCase();
    let isPlaying = false;
    if (video && video.readyState >= 2) {
      isPlaying = !video.paused && !video.ended;
    } else if (btnTitle.includes("pause")) {
      isPlaying = true;
    } else if (navigator.mediaSession?.playbackState === "playing") {
      isPlaying = true;
    }

    return {
      platform: "ytm",
      id: getVideoId(),
      title,
      artist,
      artwork: getArtwork(meta),
      duration,
      position,
      isPlaying,
      isReady: duration > 0 && (Boolean(video && video.readyState >= 2) || Boolean(barTimes))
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
