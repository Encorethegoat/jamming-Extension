(() => {
  const originalFetch = window.fetch;
  const host = location.hostname;
  let lastSpotifyToken = null;

  function emitSpotifyToken(authHeader) {
    if (!authHeader || typeof authHeader !== "string") return;
    if (authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();
      if (token && token !== lastSpotifyToken) {
        lastSpotifyToken = token;
        window.postMessage({ type: "JAMMER_SPOTIFY_TOKEN", token }, "*");
      }
    }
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
      if (event.source !== window || !event.data || event.data.type !== "JAMMER_YTM_SEARCH_REQ") {
        return;
      }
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
        const results = parseYtmSearch(data);
        window.postMessage({ type: "JAMMER_YTM_SEARCH_RES", reqId, results }, "*");
      } catch (err) {
        window.postMessage({ type: "JAMMER_YTM_SEARCH_RES", reqId, results: [], error: String(err) }, "*");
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
