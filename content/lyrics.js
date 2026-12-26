window.JAMMER_LYRICS = (() => {
  const adapter = window.JAMMER_ADAPTER;
  const sync = window.JAMMER_SYNC;
  const matcher = window.JAMMER_MATCHER;

  let isOpen = false;
  let currentTheme = "doodle"; // doodle | vinyl | poster | warm
  let currentTrackKey = "";
  let parsedLines = []; // [{ time: sec|null, text: string }]
  let isSynced = false;
  let activeIndex = -1;
  let tickTimer = null;
  let lastDuration = 0;
  const cache = new Map();

  // Load saved lyric theme
  if (chrome && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(["jammerLyricsTheme"], (res) => {
      if (res && res.jammerLyricsTheme) {
        currentTheme = res.jammerLyricsTheme;
        if (stage) stage.setAttribute("data-theme", currentTheme);
        highlightThemeBtn();
      }
    });
  }

  const host = document.createElement("div");
  host.id = "jammer-lyrics-root";
  host.style.cssText = "position:fixed;inset:0;z-index:2147483646;display:none;";
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });

  shadow.innerHTML = `
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }

      .stage {
        position: fixed;
        inset: 0;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        overflow: hidden;
        transition: background 0.35s ease, color 0.35s ease;
        font-family: "Inter", "Segoe UI", system-ui, sans-serif;
      }

      /* ========== THEME 1: DOODLE (Dark Charcoal Spotify Card + Hand-Drawn Stars) ========== */
      .stage[data-theme="doodle"] {
        background: #0d0d0e;
        color: #f4f4f5;
        --card-bg: #1c1b1d;
        --accent: #ffffff;
        --highlight-bg: rgba(255, 255, 255, 0.22);
        --muted: rgba(255, 255, 255, 0.38);
        --bar-bg: rgba(255, 255, 255, 0.12);
        --pill-border: rgba(255, 255, 255, 0.22);
      }

      /* ========== THEME 2: VINYL (Deep Navy / Midnight Vinyl Stage) ========== */
      .stage[data-theme="vinyl"] {
        background: radial-gradient(circle at 24% 50%, #162447 0%, #090d1a 68%);
        color: #eef4ff;
        --card-bg: rgba(15, 23, 42, 0.55);
        --accent: #7aa2ff;
        --highlight-bg: rgba(122, 162, 255, 0.22);
        --muted: rgba(215, 228, 255, 0.36);
        --bar-bg: rgba(255, 255, 255, 0.14);
        --pill-border: rgba(122, 162, 255, 0.35);
      }

      /* ========== THEME 3: POSTER (High-Contrast Monochrome Kinetic Typography) ========== */
      .stage[data-theme="poster"] {
        background: #ffffff;
        color: #0b0b0d;
        --card-bg: #ffffff;
        --accent: #0b0b0d;
        --highlight-bg: #0b0b0d;
        --muted: rgba(11, 11, 13, 0.26);
        --bar-bg: rgba(11, 11, 13, 0.12);
        --pill-border: #0b0b0d;
      }

      /* ========== THEME 4: WARM (Golden Sunlit Illustrated Lyric Card) ========== */
      .stage[data-theme="warm"] {
        background: radial-gradient(circle at 82% 24%, #ffbe3b 0%, #ffe694 42%, #fff1ba 100%);
        color: #3d2e08;
        --card-bg: rgba(255, 244, 198, 0.45);
        --accent: #2f2305;
        --highlight-bg: rgba(255, 174, 0, 0.28);
        --muted: rgba(61, 46, 8, 0.38);
        --bar-bg: rgba(61, 46, 8, 0.18);
        --pill-border: rgba(61, 46, 8, 0.35);
      }

      /* Top Bar */
      .topbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 18px 28px;
        z-index: 5;
      }
      .track-badge {
        display: flex;
        align-items: center;
        gap: 14px;
        min-width: 0;
      }
      .cover-mini {
        width: 48px;
        height: 48px;
        border-radius: 10px;
        object-fit: cover;
        background: rgba(128,128,128,0.2);
        border: 1px solid var(--pill-border);
        flex-shrink: 0;
      }
      .track-text {
        min-width: 0;
      }
      .track-title {
        font-size: 16px;
        font-weight: 800;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 340px;
      }
      .track-artist {
        font-size: 13px;
        opacity: 0.72;
        margin-top: 2px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 340px;
      }

      .top-actions {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .theme-pill {
        background: transparent;
        color: inherit;
        border: 1.5px solid var(--pill-border);
        padding: 6px 12px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.06em;
        cursor: pointer;
        text-transform: uppercase;
        transition: all 0.15s ease;
      }
      .theme-pill.active, .theme-pill:hover {
        background: var(--accent);
        color: #0b0b0d;
        border-color: var(--accent);
      }
      .stage[data-theme="poster"] .theme-pill.active,
      .stage[data-theme="poster"] .theme-pill:hover,
      .stage[data-theme="warm"] .theme-pill.active,
      .stage[data-theme="warm"] .theme-pill:hover {
        color: #ffffff;
      }
      .close-btn {
        margin-left: 8px;
        width: 34px;
        height: 34px;
        border-radius: 50%;
        border: 1.5px solid var(--pill-border);
        background: transparent;
        color: inherit;
        font-size: 16px;
        font-weight: 700;
        cursor: pointer;
      }
      .close-btn:hover {
        background: var(--accent);
        color: #0b0b0d;
      }
      .stage[data-theme="poster"] .close-btn:hover,
      .stage[data-theme="warm"] .close-btn:hover {
        color: #fff;
      }

      /* Decorative Layer */
      .decor-layer {
        position: absolute;
        inset: 0;
        pointer-events: none;
        overflow: hidden;
        z-index: 1;
      }
      .doodle-stars, .poster-stars, .warm-sun { display: none; }
      .stage[data-theme="doodle"] .doodle-stars { display: block; }
      .stage[data-theme="poster"] .poster-stars { display: block; }
      .stage[data-theme="warm"] .warm-sun { display: block; }

      .warm-sun {
        position: absolute;
        right: -60px;
        top: -40px;
        width: 380px;
        height: 380px;
        border-radius: 50%;
        background: radial-gradient(circle, rgba(255,168,0,0.45) 0%, rgba(255,204,51,0.18) 55%, transparent 72%);
      }
      .warm-hills {
        display: none;
        position: absolute;
        bottom: 0;
        left: 0;
        right: 0;
        height: 110px;
        background: linear-gradient(180deg, transparent 0%, rgba(235, 168, 22, 0.28) 100%);
      }
      .stage[data-theme="warm"] .warm-hills { display: block; }

      /* Center Content */
      .center {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 56px;
        padding: 12px 48px;
        min-height: 0;
        z-index: 3;
      }

      /* Vinyl Disc (Visible in VINYL theme) */
      .vinyl-panel {
        display: none;
        flex-shrink: 0;
        align-items: center;
        justify-content: center;
        position: relative;
      }
      .stage[data-theme="vinyl"] .vinyl-panel {
        display: flex;
      }
      .vinyl-disc {
        width: 330px;
        height: 330px;
        border-radius: 50%;
        background:
          repeating-radial-gradient(circle at center, #111318 0px, #111318 2px, #1b1e26 3px, #111318 4px);
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.72), inset 0 0 0 3px rgba(255,255,255,0.08);
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        animation: spin 16s linear infinite;
        animation-play-state: paused;
      }
      .vinyl-disc.spinning {
        animation-play-state: running;
      }
      @keyframes spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      .vinyl-label {
        width: 116px;
        height: 116px;
        border-radius: 50%;
        background: #2557d6;
        border: 4px solid #0b0d12;
        overflow: hidden;
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .vinyl-label img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .vinyl-hole {
        position: absolute;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: #090d1a;
        border: 2px solid rgba(255,255,255,0.25);
        z-index: 2;
      }
      .vinyl-sticker {
        position: absolute;
        font-size: 26px;
        opacity: 0.9;
        filter: drop-shadow(0 2px 6px rgba(0,0,0,0.5));
      }

      /* Lyrics Container */
      .lyrics-card {
        width: 100%;
        max-width: 760px;
        height: 100%;
        max-height: 70vh;
        display: flex;
        flex-direction: column;
        justify-content: center;
        position: relative;
      }
      .stage[data-theme="doodle"] .lyrics-card {
        background: var(--card-bg);
        border-radius: 26px;
        padding: 36px 44px;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55);
      }

      .lyrics-scroll {
        overflow-y: auto;
        height: 100%;
        padding: 18vh 8px;
        scroll-behavior: smooth;
        scrollbar-width: none;
      }
      .lyrics-scroll::-webkit-scrollbar { display: none; }

      .line {
        font-size: 30px;
        font-weight: 800;
        line-height: 1.38;
        margin-bottom: 20px;
        color: var(--muted);
        cursor: pointer;
        transition: color 0.22s ease, transform 0.22s ease, opacity 0.22s ease;
        transform-origin: left center;
      }
      .line:hover {
        opacity: 0.9;
      }
      .line.active {
        color: var(--accent);
        transform: scale(1.03);
      }
      .line.active span {
        background: var(--highlight-bg);
        padding: 2px 10px;
        border-radius: 8px;
        box-decoration-break: clone;
        -webkit-box-decoration-break: clone;
      }

      /* Poster Kinetic Typography Overrides */
      .stage[data-theme="poster"] .line {
        font-size: 38px;
        font-weight: 900;
        letter-spacing: -0.03em;
        text-transform: lowercase;
        line-height: 1.16;
        margin-bottom: 18px;
      }
      .stage[data-theme="poster"] .line:nth-child(odd) {
        padding-left: 18px;
      }
      .stage[data-theme="poster"] .line.active span {
        background: #0b0b0d;
        color: #ffffff;
        border-radius: 0;
        padding: 2px 12px;
      }

      /* Warm Theme Typography Overrides */
      .stage[data-theme="warm"] .line {
        font-size: 32px;
        font-weight: 800;
        line-height: 1.35;
      }

      .empty-state {
        text-align: center;
        font-size: 16px;
        opacity: 0.75;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 12px;
      }
      .retry-btn {
        background: transparent;
        color: inherit;
        border: 1.5px solid var(--pill-border);
        padding: 7px 14px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }

      /* Bottom Player Bar */
      .bottombar {
        padding: 16px 36px 24px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        z-index: 5;
      }
      .scrub-wrap {
        width: 100%;
        max-width: 640px;
        display: flex;
        align-items: center;
        gap: 12px;
        font-size: 11px;
        font-weight: 700;
        opacity: 0.85;
      }
      .scrub-bar {
        flex: 1;
        height: 6px;
        background: var(--bar-bg);
        border-radius: 999px;
        cursor: pointer;
        overflow: hidden;
      }
      .scrub-fill {
        height: 100%;
        width: 0%;
        background: var(--accent);
        transition: width 0.25s linear;
      }
      .ctrl-row {
        display: flex;
        align-items: center;
        gap: 16px;
      }
      .p-btn {
        background: transparent;
        color: inherit;
        border: 1.5px solid var(--pill-border);
        width: 38px;
        height: 38px;
        border-radius: 50%;
        font-size: 14px;
        font-weight: 800;
        cursor: pointer;
      }
      .p-btn.main {
        width: 46px;
        height: 46px;
        background: var(--accent);
        color: #0b0b0d;
        border-color: var(--accent);
        font-size: 16px;
      }
      .stage[data-theme="poster"] .p-btn.main,
      .stage[data-theme="warm"] .p-btn.main {
        color: #ffffff;
      }
      .p-btn:hover { transform: scale(1.06); }
      .source-tag {
        font-size: 11px;
        opacity: 0.6;
        letter-spacing: 0.05em;
      }
    </style>

    <div class="stage" id="stage" data-theme="doodle">
      <div class="decor-layer">
        <!-- Hand-drawn star doodles (Doodle theme) -->
        <svg class="doodle-stars" width="100%" height="100%" viewBox="0 0 1200 800" preserveAspectRatio="none">
          <g fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M120 140 L127 162 L150 162 L132 175 L138 197 L120 184 L102 197 L108 175 L90 162 L113 162 Z"/>
            <path d="M1040 160 L1045 175 L1060 175 L1048 184 L1052 199 L1040 190 L1028 199 L1032 184 L1020 175 L1035 175 Z"/>
            <path d="M160 610 L165 624 L179 624 L168 632 L172 646 L160 638 L148 646 L152 632 L141 624 L155 624 Z"/>
            <path d="M1010 580 L1018 602 L1040 602 L1022 615 L1028 637 L1010 624 L992 637 L998 615 L980 602 L1002 602 Z"/>
          </g>
        </svg>

        <!-- Bold black star cutouts (Poster theme) -->
        <svg class="poster-stars" width="100%" height="100%" viewBox="0 0 1200 800" preserveAspectRatio="none">
          <g fill="#0b0b0d">
            <polygon points="1040,95 1054,136 1096,136 1062,160 1075,200 1040,175 1005,200 1018,160 984,136 1026,136"/>
            <polygon points="1040,210 1049,235 1074,235 1054,250 1061,274 1040,259 1019,274 1026,250 1006,235 1031,235"/>
            <polygon points="1010,515 1034,585 1106,585 1048,627 1070,695 1010,653 950,695 972,627 914,585 986,585"/>
          </g>
        </svg>

        <!-- Warm sunlit glow + horizon (Warm theme) -->
        <div class="warm-sun"></div>
        <div class="warm-hills"></div>
      </div>

      <div class="topbar">
        <div class="track-badge">
          <img class="cover-mini" id="coverMini" alt="" />
          <div class="track-text">
            <div class="track-title" id="trackTitle">No track playing</div>
            <div class="track-artist" id="trackArtist">Play a song on Spotify or YouTube Music</div>
          </div>
        </div>

        <div class="top-actions">
          <button class="theme-pill" data-set-theme="doodle">Doodle</button>
          <button class="theme-pill" data-set-theme="vinyl">Vinyl</button>
          <button class="theme-pill" data-set-theme="poster">Poster</button>
          <button class="theme-pill" data-set-theme="warm">Warm</button>
          <button class="close-btn" id="closeBtn" title="Close Lyrics (Esc)">✕</button>
        </div>
      </div>

      <div class="center">
        <div class="vinyl-panel">
          <div class="vinyl-disc" id="vinylDisc">
            <span class="vinyl-sticker" style="top:28px;left:92px;">✦</span>
            <span class="vinyl-sticker" style="top:64px;right:46px;">★</span>
            <span class="vinyl-sticker" style="bottom:52px;left:56px;">♪</span>
            <div class="vinyl-label">
              <img id="vinylCover" alt="" />
              <div class="vinyl-hole"></div>
            </div>
          </div>
        </div>

        <div class="lyrics-card">
          <div class="lyrics-scroll" id="lyricsScroll">
            <div class="empty-state" id="emptyState">
              <div>Start playing a song to load live synced lyrics.</div>
            </div>
          </div>
        </div>
      </div>

      <div class="bottombar">
        <div class="scrub-wrap">
          <span id="lCurTime">0:00</span>
          <div class="scrub-bar" id="lScrubBar">
            <div class="scrub-fill" id="lScrubFill"></div>
          </div>
          <span id="lDurTime">0:00</span>
        </div>
        <div class="ctrl-row">
          <button class="p-btn" id="lPrevBtn" title="Previous">⏮</button>
          <button class="p-btn main" id="lPlayBtn" title="Play / Pause">▶</button>
          <button class="p-btn" id="lNextBtn" title="Next">⏭</button>
        </div>
        <div class="source-tag" id="sourceTag">JAMMER LYRICAL STAGE · ${adapter.platform === "spotify" ? "SPOTIFY" : "YOUTUBE MUSIC"}</div>
      </div>
    </div>
  `;

  const $ = (id) => shadow.getElementById(id);
  const stage = $("stage");

  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const s = Math.floor(sec);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? "0" : ""}${r}`;
  }

  function highlightThemeBtn() {
    shadow.querySelectorAll("[data-set-theme]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-set-theme") === currentTheme);
    });
  }
  highlightThemeBtn();

  shadow.querySelectorAll("[data-set-theme]").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentTheme = btn.getAttribute("data-set-theme");
      stage.setAttribute("data-theme", currentTheme);
      highlightThemeBtn();
      if (chrome && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ jammerLyricsTheme: currentTheme });
      }
    });
  });

  $("closeBtn").addEventListener("click", close);
  $("lPrevBtn").addEventListener("click", () => sync.controlPrev());
  $("lPlayBtn").addEventListener("click", () => sync.controlTogglePlay());
  $("lNextBtn").addEventListener("click", () => sync.controlNext());

  $("lScrubBar").addEventListener("click", (e) => {
    if (!lastDuration) return;
    const rect = $("lScrubBar").getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    sync.controlSeek(ratio * lastDuration);
  });

  window.addEventListener("keydown", (e) => {
    if (isOpen && e.key === "Escape") {
      close();
    }
  });

  function parseLrc(lrcText) {
    const out = [];
    const rows = (lrcText || "").split(/\r?\n/);
    const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    for (const row of rows) {
      const matches = [...row.matchAll(regex)];
      if (!matches.length) continue;
      const text = row.replace(regex, "").trim();
      if (!text) continue;
      for (const m of matches) {
        const min = parseInt(m[1], 10);
        const sec = parseInt(m[2], 10);
        const frac = m[3] ? parseInt(m[3].padEnd(3, "0"), 10) / 1000 : 0;
        out.push({ time: min * 60 + sec + frac, text });
      }
    }
    return out.sort((a, b) => a.time - b.time);
  }

  async function fetchLyrics(state) {
    const key = `${state.title}::${state.artist}`;
    if (cache.has(key)) return cache.get(key);

    const cleanTitle = (state.title || "")
      .replace(/\([^)]*(official|video|audio|lyric|lyrics|remaster|feat|ft\.)[^)]*\)/gi, "")
      .replace(/\[[^\]]*\]/g, "")
      .trim();
    const cleanArtist = (state.artist || "").split(/,|&|feat\.|ft\./i)[0].trim();

    let record = null;

    // 1. Exact lookup on LRCLIB
    try {
      const qs = new URLSearchParams({
        track_name: cleanTitle || state.title,
        artist_name: cleanArtist || state.artist || ""
      });
      if (state.duration > 10) qs.set("duration", String(Math.round(state.duration)));
      const res = await fetch(`https://lrclib.net/api/get?${qs.toString()}`);
      if (res.ok) record = await res.json();
    } catch (_) {}

    // 2. Search fallback on LRCLIB
    if (!record || (!record.syncedLyrics && !record.plainLyrics)) {
      try {
        const q = encodeURIComponent(`${cleanTitle || state.title} ${cleanArtist}`.trim());
        const res = await fetch(`https://lrclib.net/api/search?q=${q}`);
        if (res.ok) {
          const list = await res.json();
          if (Array.isArray(list) && list.length) {
            record = list.find((r) => r.syncedLyrics) || list.find((r) => r.plainLyrics) || list[0];
          }
        }
      } catch (_) {}
    }

    let result = { synced: false, lines: [] };
    if (record && record.syncedLyrics) {
      const lines = parseLrc(record.syncedLyrics);
      if (lines.length) result = { synced: true, lines };
    }
    if (!result.lines.length && record && record.plainLyrics) {
      const lines = record.plainLyrics
        .split(/\r?\n/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((text) => ({ time: null, text }));
      if (lines.length) result = { synced: false, lines };
    }

    cache.set(key, result);
    return result;
  }

  function renderLyrics(lines, synced, statusMsg = "") {
    const box = $("lyricsScroll");
    box.innerHTML = "";
    activeIndex = -1;

    if (!lines || !lines.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.innerHTML = `<div>${statusMsg || "No lyrics found for this track."}</div>`;
      const btn = document.createElement("button");
      btn.className = "retry-btn";
      btn.textContent = "Retry Lyrics";
      btn.addEventListener("click", () => {
        cache.delete(currentTrackKey);
        currentTrackKey = "";
        tick();
      });
      empty.appendChild(btn);
      box.appendChild(empty);
      return;
    }

    lines.forEach((item, idx) => {
      const el = document.createElement("div");
      el.className = "line";
      el.dataset.idx = String(idx);
      const span = document.createElement("span");
      span.textContent = item.text;
      el.appendChild(span);

      if (synced && item.time !== null) {
        el.title = `Jump to ${fmtTime(item.time)}`;
        el.addEventListener("click", () => sync.controlSeek(item.time));
      } else {
        el.style.color = "inherit";
        el.style.opacity = "0.9";
      }
      box.appendChild(el);
    });
  }

  async function loadTrackLyrics(state) {
    renderLyrics([], false, `Searching lyrics for "${state.title}"...`);
    const data = await fetchLyrics(state);
    if (`${state.title}::${state.artist}` !== currentTrackKey) return;
    parsedLines = data.lines;
    isSynced = data.synced;
    renderLyrics(parsedLines, isSynced, `Couldn't find lyrics for "${state.title}".`);
  }

  function tick() {
    if (!isOpen) return;
    const state = adapter.getState();
    if (!state) {
      $("trackTitle").textContent = "No track playing";
      $("trackArtist").textContent = "Play a song on Spotify or YouTube Music";
      $("vinylDisc").classList.remove("spinning");
      return;
    }

    $("trackTitle").textContent = state.title;
    $("trackArtist").textContent = state.artist || "";
    $("lPlayBtn").textContent = state.isPlaying ? "❚❚" : "▶";
    $("vinylDisc").classList.toggle("spinning", Boolean(state.isPlaying));

    if (state.artwork) {
      if ($("coverMini").src !== state.artwork) $("coverMini").src = state.artwork;
      if ($("vinylCover").src !== state.artwork) $("vinylCover").src = state.artwork;
    }

    lastDuration = state.duration || 0;
    const pct = lastDuration > 0 ? Math.max(0, Math.min(100, (state.position / lastDuration) * 100)) : 0;
    $("lScrubFill").style.width = `${pct}%`;
    $("lCurTime").textContent = fmtTime(state.position);
    $("lDurTime").textContent = fmtTime(lastDuration);

    const key = `${state.title}::${state.artist}`;
    if (key !== currentTrackKey) {
      currentTrackKey = key;
      loadTrackLyrics(state);
      return;
    }

    if (isSynced && parsedLines.length) {
      const pos = state.position + 0.35;
      let idx = -1;
      for (let i = 0; i < parsedLines.length; i++) {
        if (parsedLines[i].time <= pos) idx = i;
        else break;
      }
      if (idx !== activeIndex) {
        const box = $("lyricsScroll");
        if (activeIndex >= 0) {
          const prev = box.querySelector(`.line[data-idx="${activeIndex}"]`);
          if (prev) prev.classList.remove("active");
        }
        activeIndex = idx;
        if (activeIndex >= 0) {
          const curEl = box.querySelector(`.line[data-idx="${activeIndex}"]`);
          if (curEl) {
            curEl.classList.add("active");
            curEl.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        }
      }
    }
  }

  function open() {
    isOpen = true;
    host.style.display = "block";
    stage.setAttribute("data-theme", currentTheme);
    highlightThemeBtn();
    tick();
    if (!tickTimer) tickTimer = setInterval(tick, 280);
  }

  function close() {
    isOpen = false;
    host.style.display = "none";
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  function toggle() {
    if (isOpen) close();
    else open();
  }

  return { open, close, toggle, isOpen: () => isOpen };
})();
