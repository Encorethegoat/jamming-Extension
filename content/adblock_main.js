(() => {
  const originalFetch = window.fetch;
  const host = location.hostname;
  let lastSpotifyToken = null;
  let suppressBeforeUnloadUntil = 0;

  const origAddEventListener = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (type === "beforeunload" && (this === window || this === document)) {
      const wrapped = function (e) {
        if (Date.now() < suppressBeforeUnloadUntil) {
          return undefined;
        }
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
        if (tok) {
          window.postMessage({ type: "JAMMER_SPOTIFY_TOKEN", token: tok }, "*");
        }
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

  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";

    if (host.includes("spotify.com")) {
      if (init && init.headers) {
        if (init.headers instanceof Headers) {
          emitSpotifyToken(init.headers.get("authorization"));
        } else if (typeof init.headers === "object") {
          emitSpotifyToken(init.headers.authorization || init.headers.Authorization);
        }
      }

      if (
        url.includes("/ad-logic/") ||
        url.includes("/ads/v") ||
        url.includes("adeventtracker") ||
        url.includes("/sponsored-")
      ) {
        return new Response("{}", {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      }
    }

    const response = await originalFetch.apply(this, arguments);

    if (host.includes("music.youtube.com") && url.includes("/youtubei/v1/player")) {
      try {
        const clone = response.clone();
        const data = await clone.json();
        if (data && (data.adPlacements || data.playerAds || data.adSlots)) {
          delete data.adPlacements;
          delete data.playerAds;
          delete data.adSlots;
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

  if (host.includes("music.youtube.com")) {
    window.addEventListener("message", async (event) => {
      if (event.source !== window || !event.data) return;

      // Accurate seek via movie_player API
      if (event.data.type === "JAMMER_YTM_SEEK_REQ") {
        try {
          const mp = document.getElementById("movie_player");
          if (mp && typeof mp.seekTo === "function") {
            mp.seekTo(event.data.sec, true);
          }
        } catch (_) {}
        return;
      }

      if (event.data.type === "JAMMER_YTM_PLAY_REQ") {
        const { reqId, videoId } = event.data;
        let ok = false;
        try {
          const app = document.querySelector("ytmusic-app");
          const endpoint = {
            watchEndpoint: {
              videoId,
              watchEndpointMusicSupportedConfigs: {
                watchEndpointMusicConfig: {
                  musicVideoType: "MUSIC_VIDEO_TYPE_ATV"
                }
              }
            }
          };

          if (app) {
            app.dispatchEvent(
              new CustomEvent("yt-navigate", {
                bubbles: true,
                composed: true,
                detail: { endpoint }
              })
            );
            ok = true;
          } else {
            const mp = document.getElementById("movie_player");
            if (mp && typeof mp.loadVideoById === "function") {
              mp.loadVideoById(videoId);
              ok = true;
            }
          }
        } catch (_) {}

        window.postMessage({ type: "JAMMER_YTM_PLAY_RES", reqId, ok }, "*");
        return;
      }


      // 3. Live Queue / Album Up Next fetcher via Innertube /youtubei/v1/next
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
          const body = { context, enablePersistentPlaylistPanel: true, isAudioOnly: true };
          if (videoId) body.videoId = videoId;
          if (playlistId) body.playlistId = playlistId;

          const res = await originalFetch(`/youtubei/v1/next?key=${encodeURIComponent(apiKey)}&prettyPrint=false`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(body)
          });
          const data = await res.json();
          const items = parseYtmQueueNext(data, videoId);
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

          const res = await originalFetch(`/youtubei/v1/search?key=${encodeURIComponent(apiKey)}&prettyPrint=false`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({
              context,
              query,
              params: "EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D"
            })
          });

          const data = await res.json();
          let results = parseYtmSearch(data);

          if (!results.length) {
            const res2 = await originalFetch(`/youtubei/v1/search?key=${encodeURIComponent(apiKey)}&prettyPrint=false`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ context, query })
            });
            const data2 = await res2.json();
            results = parseYtmSearch(data2);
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
    if (match[3]) {
      return parseInt(match[1], 10) * 3600 + parseInt(match[2], 10) * 60 + parseInt(match[3], 10);
    }
    return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
  }


  function parseYtmQueueNext(data, activeVideoId) {
    const out = [];
    const seen = new Set();

    function walk(node) {
      if (!node || typeof node !== "object" || out.length >= 25) return;
      if (Array.isArray(node)) {
        for (const x of node) walk(x);
        return;
      }
      if (node.playlistPanelVideoRenderer) {
        const v = node.playlistPanelVideoRenderer;
        const vid = v.videoId || v?.navigationEndpoint?.watchEndpoint?.videoId;
        if (vid && !seen.has(vid)) {
          seen.add(vid);
          const title = (v.title?.runs || []).map((r) => r.text).join("").trim();
          const artistRuns = (v.shortBylineText?.runs || v.longBylineText?.runs || []).map((r) => r.text.trim());
          const artist = artistRuns.filter((t) => t && t !== "•" && t !== "·")[0] || "";
          const durText = (v.lengthText?.runs || []).map((r) => r.text).join("").trim();
          const thumbs = v.thumbnail?.thumbnails || [];
          const thumb = thumbs.length ? thumbs[thumbs.length - 1].url : "";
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
      for (const k of Object.keys(node)) {
        walk(node[k]);
      }
    }
    walk(data);
    return out;
  }

  function parseYtmSearch(data) {
    const out = [];
    const seen = new Set();

    function walk(node) {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      if (node.musicResponsiveListItemRenderer) {
        const item = node.musicResponsiveListItemRenderer;
        const videoId =
          item?.playlistItemData?.videoId ||
          item?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;

        if (videoId && !seen.has(videoId)) {
          const cols = item.flexColumns || [];
          const titleRuns = cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
          const title = titleRuns.map((r) => r.text).join("").trim();

          const subRuns = cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
          const subParts = subRuns
            .map((r) => r.text.trim())
            .filter((t) => t && t !== "•" && t !== "·" && t !== "Song" && t !== "Video");

          let duration = 0;
          const artistParts = [];
          for (const part of subParts) {
            const d = parseDurationStr(part);
            if (d > 0) {
              duration = d;
            } else if (!/views|plays/i.test(part)) {
              artistParts.push(part);
            }
          }
          const artist = artistParts.slice(0, 2).join(", ");
          const thumbs = item?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
          const thumb = thumbs.length ? thumbs[thumbs.length - 1].url : "";

          if (title) {
            seen.add(videoId);
            out.push({
              id: videoId,
              title,
              artist,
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
