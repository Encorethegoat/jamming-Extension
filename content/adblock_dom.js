(() => {
  const host = location.hostname;
  const isYt = host.includes("youtube.com");
  let mutedForAd = false;
  let prevMuted = false;

  const style = document.createElement("style");
  style.textContent = `
    /* Brave-Grade YouTube Video & YT Music Cosmetic Filters */
    ytd-ad-slot-renderer,
    ytd-in-feed-ad-layout-renderer,
    ytd-promoted-sparkles-web-renderer,
    ytd-promoted-sparkles-text-search-renderer,
    ytd-promoted-video-renderer,
    ytd-display-ad-renderer,
    ytd-banner-promo-renderer,
    ytd-companion-slot-renderer,
    ytd-action-companion-ad-renderer,
    ytd-player-legacy-desktop-watch-ads-renderer,
    ytd-rich-item-renderer:has(ytd-ad-slot-renderer),
    ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"],
    ytd-enforcement-message-view-model,
    tp-yt-paper-dialog:has(ytd-enforcement-message-view-model),
    #masthead-ad,
    #player-ads,
    #panels ytd-ads-engagement-panel-content-renderer,
    ytmusic-mealbar-promo-renderer,
    ytmusic-statement-banner-renderer,
    .ytp-ad-overlay-container,
    .ytp-ad-message-container,
    .ytp-ad-player-overlay,
    .ytp-ad-action-interstitial,
    .ytp-featured-product,
    .ytp-suggested-action-badge,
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

  function killYouTubeAds() {
    // 1. Neutralize anti-adblock modal & backdrop if YouTube injects it
    const enforce = document.querySelector("ytd-enforcement-message-view-model");
    if (enforce) {
      const dialog = enforce.closest("tp-yt-paper-dialog");
      if (dialog) dialog.remove();
      else enforce.remove();
      document.querySelectorAll("tp-yt-iron-overlay-backdrop").forEach((b) => b.remove());
      const v = document.querySelector("video.html5-main-video");
      if (v && v.paused) { try { v.play().catch(() => {}); } catch (_) {} }
    }

    // 2. Instant silent fast-forward + skip if any server-side ad slips through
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
      try { video.playbackRate = 16; } catch (_) {}
      if (Number.isFinite(video.duration) && video.duration > 0.2) {
        try { video.currentTime = Math.max(0, video.duration - 0.1); } catch (_) {}
      }
      const skipBtn = document.querySelector(
        ".ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button-slot button"
      );
      if (skipBtn) skipBtn.click();
    } else if (mutedForAd) {
      video.muted = prevMuted;
      try { if (video.playbackRate > 4) video.playbackRate = 1; } catch (_) {}
      mutedForAd = false;
    }
  }

  function killSpotifyAds() {
    const titleText = document.title || "";
    const nowPlaying = document.querySelector('[data-testid="now-playing-widget"]');
    const npText = nowPlaying ? nowPlaying.textContent || "" : "";
    const adBadge = document.querySelector('[data-testid="ad-slot"], [data-testid="context-item-info-ad-subtitle"]');
    const isAd = Boolean(adBadge) || /Advertisement/i.test(titleText) || /\bAdvertisement\b/i.test(npText);
    const mediaEls = document.querySelectorAll("audio, video");
    if (isAd) {
      if (!mutedForAd) {
        mutedForAd = true;
        const volBtn = document.querySelector('[data-testid="volume-bar-toggle-mute-button"]');
        if (volBtn && /mute/i.test(volBtn.getAttribute("aria-label") || "") && !/unmute/i.test(volBtn.getAttribute("aria-label") || "")) volBtn.click();
      }
      mediaEls.forEach((el) => { el.muted = true; });
    } else if (mutedForAd) {
      mutedForAd = false;
      mediaEls.forEach((el) => { el.muted = false; });
      const volBtn = document.querySelector('[data-testid="volume-bar-toggle-mute-button"]');
      if (volBtn && /unmute/i.test(volBtn.getAttribute("aria-label") || "")) volBtn.click();
    }
  }

  setInterval(() => {
    try {
      if (isYt) killYouTubeAds();
      else if (host.includes("spotify.com")) killSpotifyAds();
    } catch (_) {}
  }, 250);
})();
