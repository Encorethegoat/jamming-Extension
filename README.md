# Jammer v1.7.1 — Turntable Queue Deck Fix

## Fixes in v1.7.1
- **Fixed Queue Syncing on Albums & Playlists (YouTube Music & Spotify)**:
  - Bundled the missing `getQueue()` / `playQueueItem()` adapter methods properly into both `adapter_ytm.js` and `adapter_spotify.js`.
  - **YouTube Music**: Now reads your queue from 3 sources in order — (1) open **Up Next** panel, (2) visible **Album / Playlist** track rows (using the album header artwork when individual album rows have no thumbnails), and (3) YouTube Music's live **`/youtubei/v1/next`** API so the queue still loads even when browsing Home/Explore with Up Next closed.
  - **Spotify**: Reads `/v1/me/player/queue` with an instant DOM fallback for Album/Playlist tracklists (clicks the row's Play button directly so it works even on Spotify Free without page reloads).
  - **Instant Load**: Switching to `DECK` now loads the queue immediately—even before you press play on an album.

## Update Steps
1. Extract `jammer-ext-v1.7.1.zip` and replace your old `jammer-ext` folder.
2. Open `chrome://extensions` and click **Reload** on **Jammer** (confirm version **1.7.1**).
3. Hard-refresh (`Ctrl + Shift + R`) Spotify and YouTube Music.
