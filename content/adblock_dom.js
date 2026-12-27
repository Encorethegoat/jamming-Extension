(() => {
  const host = location.hostname;
  let mutedForAd = false;
  let prevMuted = false;

  const style = document.createElement("style");
  style.textContent = `
    ytmusic-mealbar-promo-renderer,
    ytmusic-statement-banner-renderer,
    .ytp-ad-overlay-container,
    .ytp-ad-message-container,
    .ytp-ad-player-overlay,
    [data-testid="billboard-ad"],
    [data-testid="hpto-parent-container"],
    [data-testid="ad-slot"] {
      display: none !important;
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
  `;
  (document.head || document.documentElement).appendChild(style);

  function killYtmAds() {
    const player = document.querySelector("#movie_player") || document.querySelector(".html5-video-player");
    const video = document.querySelector("#movie_player video.html5-main-video") || document.querySelector("video");
    if (!player || !video) return;

    const isAd = player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting");
    if (isAd) {
      if (!mutedForAd) {
        prevMuted = video.muted;
        mutedForAd = true;
      }
      video.muted = true;
      if (Number.isFinite(video.duration) && video.duration > 0.2) {
        try {
          video.currentTime = Math.max(0, video.duration - 0.1);
        } catch (_) {}
      }
      const skipBtn = document.querySelector(
        ".ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern"
      );
      if (skipBtn) skipBtn.click();
    } else if (mutedForAd) {
      video.muted = prevMuted;
      mutedForAd = false;
    }
  }

  function killSpotifyAds() {
    const titleText = document.title || "";
    const nowPlaying = document.querySelector('[data-testid="now-playing-widget"]');
    const npText = nowPlaying ? nowPlaying.textContent || "" : "";
    const adBadge = document.querySelector('[data-testid="ad-slot"], [data-testid="context-item-info-ad-subtitle"]');

    const isAd =
      Boolean(adBadge) ||
      /Advertisement/i.test(titleText) ||
      /\bAdvertisement\b/i.test(npText);

    const mediaEls = document.querySelectorAll("audio, video");
    if (isAd) {
      if (!mutedForAd) {
        mutedForAd = true;
        const volBtn = document.querySelector('[data-testid="volume-bar-toggle-mute-button"]');
        if (volBtn && /mute/i.test(volBtn.getAttribute("aria-label") || "") && !/unmute/i.test(volBtn.getAttribute("aria-label") || "")) {
          volBtn.click();
        }
      }
      mediaEls.forEach((el) => {
        el.muted = true;
      });
    } else if (mutedForAd) {
      mutedForAd = false;
      mediaEls.forEach((el) => {
        el.muted = false;
      });
      const volBtn = document.querySelector('[data-testid="volume-bar-toggle-mute-button"]');
      if (volBtn && /unmute/i.test(volBtn.getAttribute("aria-label") || "")) {
        volBtn.click();
      }
    }
  }

  setInterval(() => {
    try {
      if (host.includes("music.youtube.com")) killYtmAds();
      else if (host.includes("spotify.com")) killSpotifyAds();
    } catch (_) {}
  }, 400);
})();
