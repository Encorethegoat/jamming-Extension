# Jammer v1.1.0 — Cross-Platform Music Jam & Ad-Blocker (Chromium MV3)

## What's New in v1.1.0
- **Instant Song-Start & Play/Pause Detection**: Fixed initial snapshot bug where starting the first track after creating a room was ignored; added multi-signal play detection (`mediaSession` + DOM + position progression).
- **Tight Clock-Synced Timestamps (Anti-Desync)**: Calibrates each PC's clock against Firebase server time (`/.sv: timestamp`), adds monotonic sequence numbers, waits for player readiness before seeking, uses Spotify Web API seek when available, and runs continuous 1.5s drift correction + 8s host anchors.
- **Role-Based Themes**:
  - **Controller (Host or Collab)**: Electric Neon-Lime (`#c6ff33`) theme with `★ HOST` / `⚡ CTRL` badge.
  - **Member (Guest in Host-Only)**: Cyber Cyan (`#00e5ff`) theme with `🎧 LISTENER` badge.
  - **Lobby (Idle)**: Monochrome Brutalist theme.

## Update Steps
1. Extract `jammer-ext-v1.1.zip` (overwrite your old `jammer-ext` folder).
2. Go to `chrome://extensions` and click the **Reload** icon on **Jammer**.
3. Refresh your Spotify and YouTube Music tabs.
