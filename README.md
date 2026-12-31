# Jammer v2.0.0 — YouTube Watch Party & Brave-Grade AdBlocker

## What's New in v2.0.0
1. **YouTube Video Watch Party (`www.youtube.com` & `m.youtube.com`)**: Watch regular YouTube videos together with friends in real-time sync (Play/Pause, Seek, Video Switching, and Up Next Queue)—plus cross-sync with YouTube Music & Spotify.
2. **Brave-Grade 3-Layer YouTube AdBlocker**:
   - **Layer 1 (Network):** Manifest V3 `declarativeNetRequest` rules block `doubleclick.net`, `googlesyndication.com`, `googleadservices.com`, `adservice.google.com`, `youtube.com/pagead/*`, `/api/stats/ads`, `/ptracking`, `/get_midroll_*`, and `/log_event`.
   - **Layer 2 (Scriptlet & JSON Pruning):** Traps `window.ytInitialPlayerResponse`, `window.ytInitialData`, `fetch()`, and `XMLHttpRequest` at `document_start` in `MAIN` world to strip `adPlacements`, `playerAds`, `adSlots`, `adBreakParams`, feed ad renderers, and YouTube's anti-adblock enforcement popup before the player loads.
   - **Layer 3 (Cosmetic & Instant Skip Fallback):** Hides all banner/feed/companion/enforcement ad elements and instantly mutes + fast-forwards + clicks skip if any server-side ad slips through.
3. **New Custom Logo**: Applied cleanly at 16px, 48px, and 128px with transparent corners.

## How to Install in Chrome / Edge / Brave
1. Unzip `jammer-ext-v2.0.zip`.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `jammer-ext-yt` folder.
4. Open any video on **youtube.com** (or **music.youtube.com** / **open.spotify.com**) — ads are blocked automatically, and press **`Alt+J`** (or click the toolbar icon) to toggle the Jammer watch-party dock.
