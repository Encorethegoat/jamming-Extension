// Clicking the Jammer toolbar icon toggles the completely hidden dock back on/off
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "JAMMER_TOGGLE_DOCK" });
  } catch (_) {
    // Tab is not Spotify or YT Music (or not ready)
  }
});

// CORS-safe album cover fetcher so canvas color extraction works 100% of the time
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "JAMMER_FETCH_IMAGE" && msg.url) {
    (async () => {
      try {
        const res = await fetch(msg.url);
        if (!res.ok) throw new Error("fetch failed");
        const buf = await res.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = "";
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        const mime = res.headers.get("content-type") || "image/jpeg";
        sendResponse({ ok: true, dataUrl: `data:${mime};base64,${btoa(binary)}` });
      } catch (err) {
        sendResponse({ ok: false, error: String(err) });
      }
    })();
    return true;
  }
});
