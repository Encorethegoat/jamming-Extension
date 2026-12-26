# Jammer v1.2.0 — Cross-Platform Music Jam & Ad-Blocker (Chromium MV3)

## Fixes in v1.2.0
1. **No More "Leave site?" Popup**: YouTube Music now switches tracks using internal SPA navigation (`yt-navigate`) with zero page reloads, and `beforeunload` prompts are neutralized during Jammer-triggered transitions.
2. **Fixed Missing Letters (`r`, `l`, `m`, `space`, etc.) in Inputs**: Shadow DOM keyboard events are now isolated from Spotify and YouTube Music global hotkeys.
3. **Fixed Intermittent Sync ("Works Sometimes")**:
   - Fixed the Spotify token race condition (`document_start` vs `document_idle`) with an explicit token handshake + `<script id="session">` fallback + active `device_id` lookup.
   - Fixed host anchor updates clobbering `updatedBy` and triggering false drift-locks.
   - Added unfiltered fallback search on YouTube Music when the Songs-only filter misses a remix/video.
   - Added automatic stale-member cleanup (`45s` timeout + `pagehide` leave).
4. **Expanded Dock Controls**: Added `⏮ Prev`, `-10s`, `▶/❚❚ Play/Pause`, `+10s`, `⏭ Next`, a clickable live progress scrubber, and a `⟳ SYNC` button for instant manual re-sync.

## Update Steps
1. Extract `jammer-ext-v1.2.zip` and replace your old `jammer-ext` folder.
2. Open `chrome://extensions` and click **Reload** on **Jammer**.
3. Hard-refresh (`Ctrl + Shift + R`) your Spotify and YouTube Music tabs.
