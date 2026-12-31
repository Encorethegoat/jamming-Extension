(() => {
  const originalFetch = window.fetch;
  const host = location.hostname;
  const isYtDomain = host.includes("youtube.com");
  const isYtVideo = isYtDomain && !host.includes("music.youtube.com");
  let lastSpotifyToken = null;
  let suppressBeforeUnloadUntil = 0;

  // Brave-style JSON Pruner: strips player ads, feed ads & anti-adblock enforcement before YouTube parses them
  const AD_KEYS = new Set([
    "adPlacements",
    "playerAds",
    "adSlots",
    "adBreakHeartbeatParams",
    "adBreakParams"
  ]);
  const AD_RENDERERS = new Set([
    "adSlotRenderer",
    "promotedSparklesWebRenderer",
    "promotedSparklesTextSearchRenderer",
    "inFeedAdLayoutRenderer",
    "displayAdRenderer",
    "bannerPromoRenderer",
    "compactPromotedVideoRenderer",
    "statementBannerRenderer",
    "mealbarPromoRenderer",
    "bkaEnforcementMessageViewModel",
    "enforcementMessageViewModel"
  ]);

  function pruneYouTubeAds(node, depth = 0) {
    if (!node || typeof node !== "object" || depth > 14) return node;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) {
        const item = node[i];
        if (item && typeof item === "object") {
          let isAdItem = false;
          for (const k of Object.keys(item)) {
            if (AD_RENDERERS.has(k)) { isAdItem = true; break; }
          }
          if (isAdItem) {
            node.splice(i, 1);
            continue;
          }
          pruneYouTubeAds(item, depth + 1);
        }
      }
      return node;
    }
    for (const k of Object.keys(node)) {
      if (AD_KEYS.has(k) || AD_RENDERERS.has(k)) {
        delete node[k];
      } else if (node[k] && typeof node[k] === "object") {
        pruneYouTubeAds(node[k], depth + 1);
      }
    }
    return node;
  }

  // Brave Scriptlet Trap: intercept ytInitialPlayerResponse & ytInitialData at document_start
  if (isYtDomain) {
    ["ytInitialPlayerResponse", "ytInitialData"].forEach((prop) => {
      let internalVal = window[prop];
      if (internalVal && typeof internalVal === "object") pruneYouTubeAds(internalVal);
      try {
        Object.defineProperty(window, prop, {
          configurable: true,
          get() { return internalVal; },
          set(v) {
            if (v && typeof v === "object") {
              try { pruneYouTubeAds(v); } catch (_) {}
            }
            internalVal = v;
          }
        });
      } catch (_) {}
    });
  }

  const origAddEventListener = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (type === "beforeunload" && (this === window || this === document)) {
      const wrapped = function (e) {
        if (Date.now() < suppressBeforeUnloadUntil) return undefined;
        return typeof listener === "function" ? listener.call(this, e) : undefined;
      };
      return origAddEventListener.call(this, type, wrapped, options);
    }
    return origAddEventListener.call(this, type, listener, options);
  };

  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data) return;
    if (event.data.type === "JAMMER_SUPPRESS_BEFOREUNLOAD") {
      suppressBeforeUnloadUntil = Date.now() + 5000;
      try { window.onbeforeunload = null; } catch (_) {}
    }
  });

  function emitSpotifyToken(authHeader, force = false) {
    if (!authHeader || typeof authHeader !== "string") return;
    if (authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();
      if (token && (force || token !== lastSpotifyToken)) {
        lastSpotifyToken = token;
        window.postMessage({ type: "JAMMER_SPOTIFY_TOKEN", token }, "*");
      }
    }
  }

  function tryReadSpotifySessionScript() {
    try {
      const el = document.getElementById("session");
      if (el && el.textContent) {
        const parsed = JSON.parse(el.textContent);
        if (parsed && parsed.accessToken) {
          lastSpotifyToken = parsed.accessToken;
          return parsed.accessToken;
        }
      }
    } catch (_) {}
    return lastSpotifyToken;
  }

  if (host.includes("spotify.com")) {
    window.addEventListener("message", (event) => {
      if (event.source !== window || !event.data) return;
      if (event.data.type === "JAMMER_REQUEST_SPOTIFY_TOKEN") {
        const tok = lastSpotifyToken || tryReadSpotifySessionScript();
        if (tok) window.postMessage({ type: "JAMMER_SPOTIFY_TOKEN", token: tok }, "*");
      }
    });
  }

  const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    if (host.includes("spotify.com") && name && name.toLowerCase() === "authorization") {
      emitSpotifyToken(value);
    }
    return origSetHeader.apply(this, arguments);
  };

  // XHR Pruner for YouTube /youtubei/v1/player & /next calls
  if (isYtDomain) {
    const origOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      this.__jammerUrl = typeof url === "string" ? url : "";
      return origOpen.apply(this, arguments);
    };
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function () {
      if (this.__jammerUrl && (
        this.__jammerUrl.includes("/youtubei/v1/player") ||
        this.__jammerUrl.includes("/youtubei/v1/next") ||
        this.__jammerUrl.includes("/youtubei/v1/browse")
      )) {
        this.addEventListener("readystatechange", function () {
          if (this.readyState === 4 && this.status === 200) {
            try {
              const txt = this.responseText;
              if (txt && (txt.includes("adPlacements") || txt.includes("playerAds") || txt.includes("adSlotRenderer"))) {
                const parsed = JSON.parse(txt);
                pruneYouTubeAds(parsed);
                const clean = JSON.stringify(parsed);
                Object.defineProperty(this, "responseText", { value: clean });
                Object.defineProperty(this, "response", { value: clean });
              }
            } catch (_) {}
          }
        });
      }
      return origSend.apply(this, arguments);
    };
  }

  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";

    if (host.includes("spotify.com")) {
      if (init && init.headers) {
        if (init.headers instanceof Headers) emitSpotifyToken(init.headers.get("authorization"));
        else if (typeof init.headers === "object") emitSpotifyToken(init.headers.authorization || init.headers.Authorization);
      }
      if (
        url.includes("/ad-logic/") ||
        url.includes("/ads/v") ||
        url.includes("adeventtracker") ||
        url.includes("/sponsored-")
      ) {
        return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
      }
    }

    if (isYtDomain && (url.includes("/pagead/") || url.includes("/api/stats/ads") || url.includes("/get_midroll_"))) {
      return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
    }

    const response = await originalFetch.apply(this, arguments);

    if (isYtDomain && (
      url.includes("/youtubei/v1/player") ||
      url.includes("/youtubei/v1/next") ||
      url.includes("/youtubei/v1/browse") ||
      url.includes("/youtubei/v1/search")
    )) {
      try {
        const clone = response.clone();
        const data = await clone.json();
        if (data && typeof data === "object") {
          pruneYouTubeAds(data);
          return new Response(JSON.stringify(data), {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers
          });
        }
      } catch (_) {}
    }

    return response;
  };

  if (isYtDomain) {
    // Authoritative live player telemetry straight from YouTube's internal #movie_player API
    setInterval(() => {
      try {
        const mp = document.getElementById("movie_player");
        if (!mp || typeof mp.getCurrentTime !== "function") return;
        const cur = mp.getCurrentTime();
        const dur = typeof mp.getDuration === "function" ? mp.getDuration() : 0;
        const st = typeof mp.getPlayerState === "function" ? mp.getPlayerState() : -1;
        const vd = typeof mp.getVideoData === "function" ? (mp.getVideoData() || {}) : {};
        if (Number.isFinite(cur) && Number.isFinite(dur)) {
          window.postMessage({
            type: "JAMMER_YTM_TELEMETRY",
            currentTime: cur,
            duration: dur,
            playerState: st,
            videoId: vd.video_id || "",
            title: vd.title || "",
            author: vd.author || "",
            ts: Date.now()
          }, "*");
        }
      } catch (_) {}
    }, 300);

    window.addEventListener("message", async (event) => {
      if (event.source !== window || !event.data) return;

      if (event.data.type === "JAMMER_YTM_SEEK_REQ") {
        try {
          const mp = document.getElementById("movie_player");
          if (mp && typeof mp.seekTo === "function") mp.seekTo(event.data.sec, true);
        } catch (_) {}
        return;
      }

      if (event.data.type === "JAMMER_YTM_PLAY_REQ") {
        const { reqId, videoId } = event.data;
        let ok = false;
        try {
          if (isYtVideo) {
            const ytdApp = document.querySelector("ytd-app");
            if (ytdApp) {
              ytdApp.dispatchEvent(new CustomEvent("yt-navigate", {
                bubbles: true,
                composed: true,
                detail: {
                  endpoint: {
                    commandMetadata: { webCommandMetadata: { url: `/watch?v=${videoId}`, webPageType: "WEB_PAGE_TYPE_WATCH" } },
                    watchEndpoint: { videoId }
                  }
                }
              }));
              ok = true;
            } else {
              const mp = document.getElementById("movie_player");
              if (mp && typeof mp.loadVideoById === "function") {
                mp.loadVideoById(videoId);
                ok = true;
              }
            }
          } else {
            const app = document.querySelector("ytmusic-app");
            const endpoint = {
              watchEndpoint: {
                videoId,
                watchEndpointMusicSupportedConfigs: {
                  watchEndpointMusicConfig: { musicVideoType: "MUSIC_VIDEO_TYPE_ATV" }
                }
              }
            };
            if (app) {
              app.dispatchEvent(new CustomEvent("yt-navigate", { bubbles: true, composed: true, detail: { endpoint } }));
              ok = true;
            } else {
              const mp = document.getElementById("movie_player");
              if (mp && typeof mp.loadVideoById === "function") { mp.loadVideoById(videoId); ok = true; }
            }
          }
        } catch (_) {}
        window.postMessage({ type: "JAMMER_YTM_PLAY_RES", reqId, ok }, "*");
        return;
      }

      if (event.data.type === "JAMMER_YTM_QUEUE_REQ") {
        const { reqId, videoId, playlistId } = event.data;
        try {
          const ytcfg = window.ytcfg;
          const apiKey = ytcfg && ytcfg.get ? ytcfg.get("INNERTUBE_API_KEY") : null;
          const context = ytcfg && ytcfg.get ? ytcfg.get("INNERTUBE_CONTEXT") : null;
          if (!apiKey || !context || (!videoId && !playlistId)) {
            window.postMessage({ type: "JAMMER_YTM_QUEUE_RES", reqId, items: [] }, "*");
            return;
          }
          const body = { context };
          if (!isYtVideo) { body.enablePersistentPlaylistPanel = true; body.isAudioOnly = true; }
          if (videoId) body.videoId = videoId;
          if (playlistId) body.playlistId = playlistId;

          const res = await originalFetch(`/youtubei/v1/next?key=${encodeURIComponent(apiKey)}&prettyPrint=false`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(body)
          });
          const data = await res.json();
          const items = parseYtQueueNext(data, videoId);
          window.postMessage({ type: "JAMMER_YTM_QUEUE_RES", reqId, items }, "*");
        } catch (err) {
          window.postMessage({ type: "JAMMER_YTM_QUEUE_RES", reqId, items: [], error: String(err) }, "*");
        }
        return;
      }

      if (event.data.type === "JAMMER_YTM_SEARCH_REQ") {
        const { reqId, query } = event.data;
        try {
          const ytcfg = window.ytcfg;
          const apiKey = ytcfg && ytcfg.get ? ytcfg.get("INNERTUBE_API_KEY") : null;
          const context = ytcfg && ytcfg.get ? ytcfg.get("INNERTUBE_CONTEXT") : null;
          if (!apiKey || !context) {
            window.postMessage({ type: "JAMMER_YTM_SEARCH_RES", reqId, results: [] }, "*");
            return;
          }
          const body = isYtVideo
            ? { context, query }
            : { context, query, params: "EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D" };
          const res = await originalFetch(`/youtubei/v1/search?key=${encodeURIComponent(apiKey)}&prettyPrint=false`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(body)
          });
          const data = await res.json();
          let results = parseYtSearch(data);
          if (!results.length && !isYtVideo) {
            const res2 = await originalFetch(`/youtubei/v1/search?key=${encodeURIComponent(apiKey)}&prettyPrint=false`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ context, query })
            });
            results = parseYtSearch(await res2.json());
          }
          window.postMessage({ type: "JAMMER_YTM_SEARCH_RES", reqId, results }, "*");
        } catch (err) {
          window.postMessage({ type: "JAMMER_YTM_SEARCH_RES", reqId, results: [], error: String(err) }, "*");
        }
      }
    });
  }

  function parseDurationStr(str) {
    if (!str || typeof str !== "string") return 0;
    const match = str.trim().match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
    if (!match) return 0;
    if (match[3]) return parseInt(match[1], 10) * 3600 + parseInt(match[2], 10) * 60 + parseInt(match[3], 10);
    return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
  }

  function parseYtQueueNext(data, activeVideoId) {
    const out = [];
    const seen = new Set();
    function walk(node) {
      if (!node || typeof node !== "object" || out.length >= 25) return;
      if (Array.isArray(node)) { for (const x of node) walk(x); return; }
      const v = node.playlistPanelVideoRenderer || node.compactVideoRenderer;
      if (v) {
        const vid = v.videoId || v?.navigationEndpoint?.watchEndpoint?.videoId;
        if (vid && !seen.has(vid)) {
          seen.add(vid);
          const title = v.title?.simpleText || (v.title?.runs || []).map((r) => r.text).join("").trim();
          const artistRuns = (v.shortBylineText?.runs || v.longBylineText?.runs || []).map((r) => r.text.trim());
          const artist = artistRuns.filter((t) => t && t !== "•" && t !== "·")[0] || "";
          const durText = v.lengthText?.simpleText || (v.lengthText?.runs || []).map((r) => r.text).join("").trim();
          const thumbs = v.thumbnail?.thumbnails || [];
          const thumb = thumbs.length ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
          if (title) {
            out.push({
              id: vid,
              videoId: vid,
              title,
              artist,
              duration: parseDurationStr(durText),
              thumb,
              isCurrent: Boolean(v.selected || (activeVideoId && vid === activeVideoId))
            });
          }
        }
      }
      for (const k of Object.keys(node)) walk(node[k]);
    }
    walk(data);
    return out;
  }

  function parseYtSearch(data) {
    const out = [];
    const seen = new Set();
    function walk(node) {
      if (!node || typeof node !== "object" || out.length >= 8) return;
      if (Array.isArray(node)) { for (const item of node) walk(item); return; }

      if (node.videoRenderer) {
        const v = node.videoRenderer;
        const vid = v.videoId;
        if (vid && !seen.has(vid)) {
          const title = (v.title?.runs || []).map((r) => r.text).join("").trim();
          const artist = (v.ownerText?.runs || v.longBylineText?.runs || []).map((r) => r.text).join("").trim();
          const durText = v.lengthText?.simpleText || "";
          const thumbs = v.thumbnail?.thumbnails || [];
          const thumb = thumbs.length ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
          if (title) {
            seen.add(vid);
            out.push({
              id: vid,
              title,
              artist,
              duration: parseDurationStr(durText),
              url: `https://www.youtube.com/watch?v=${vid}`,
              thumb
            });
          }
        }
      }

      if (node.musicResponsiveListItemRenderer) {
        const item = node.musicResponsiveListItemRenderer;
        const videoId =
          item?.playlistItemData?.videoId ||
          item?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
        if (videoId && !seen.has(videoId)) {
          const cols = item.flexColumns || [];
          const title = (cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []).map((r) => r.text).join("").trim();
          const subParts = (cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [])
            .map((r) => r.text.trim())
            .filter((t) => t && t !== "•" && t !== "·" && t !== "Song" && t !== "Video");
          let duration = 0;
          const artistParts = [];
          for (const part of subParts) {
            const d = parseDurationStr(part);
            if (d > 0) duration = d;
            else if (!/views|plays/i.test(part)) artistParts.push(part);
          }
          const thumbs = item?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
          const thumb = thumbs.length ? thumbs[thumbs.length - 1].url : "";
          if (title) {
            seen.add(videoId);
            out.push({
              id: videoId,
              title,
              artist: artistParts.slice(0, 2).join(", "),
              duration,
              url: `https://music.youtube.com/watch?v=${videoId}`,
              thumb
            });
          }
        }
      }
      for (const k of Object.keys(node)) {
        if (out.length >= 8) return;
        walk(node[k]);
      }
    }
    walk(data);
    return out;
  }
})();
