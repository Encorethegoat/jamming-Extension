window.JAMMER_LYRICS = (() => {
  const adapter = window.JAMMER_ADAPTER;
  const sync = window.JAMMER_SYNC;

  let isOpen = false;
  let currentTheme = "study"; // study | ambient | deck
  let currentFont = "spotify"; // spotify | mono | editorial | condensed
  let currentTrackKey = "";
  let currentArtUrl = "";
  let parsedLines = [];
  let isSynced = false;
  let activeIndex = -1;
  let tickTimer = null;
  let clockTimer = null;
  let lastDuration = 0;
  const lyricsCache = new Map();
  const paletteCache = new Map();

  // Study Clock / Pomodoro State
  let clockMode = "clock"; // clock | focus | break
  let showSeconds = true;
  let timerRemaining = 25 * 60;
  let timerRunning = false;
  let sessionsDone = 0;

  // Calendar State
  const today = new Date();
  let calYear = today.getFullYear();
  let calMonth = today.getMonth();

  // Study Tasks / Log State
  let studyTasks = [
    { id: "t1", text: "Finish current module", done: false },
    { id: "t2", text: "Review notes & practice", done: false }
  ];
  let rightTileTab = "tasks"; // tasks | jam

  // Default album-synced palette
  let currentPalette = {
    dom: [124, 58, 237],
    sec: [76, 29, 149],
    vib: [167, 139, 250],
    dark: [15, 14, 20],
    light: [248, 246, 255],
    onDom: "#ffffff",
    onVib: "#0b0b0e"
  };

  if (chrome && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(["jammerLyricsTheme", "jammerLyricsFont", "jammerStudyTasks"], (res) => {
      if (res && ["study", "ambient", "deck"].includes(res.jammerLyricsTheme)) currentTheme = res.jammerLyricsTheme;
      if (res && res.jammerLyricsFont) currentFont = res.jammerLyricsFont;
      if (res && Array.isArray(res.jammerStudyTasks) && res.jammerStudyTasks.length) {
        studyTasks = res.jammerStudyTasks;
      }
      applyStageAttrs();
      renderTasks();
    });
  }

  const host = document.createElement("div");
  host.id = "jammer-lyrics-root";
  host.style.cssText = "position:fixed;inset:0;z-index:2147483646;display:none;";
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });

  // Deterministic waveform heights (42 bars) for the music card
  const WAVE_HEIGHTS = [
    24, 48, 32, 70, 56, 86, 40, 62, 92, 50, 34, 76, 88, 44, 66, 98, 58, 38,
    72, 84, 46, 60, 94, 52, 36, 78, 64, 42, 86, 70, 48, 90, 56, 36, 68, 82,
    44, 58, 74, 38, 52, 28
  ];

  shadow.innerHTML = `
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }

      .stage {
        --dom: 124, 58, 237;
        --sec: 76, 29, 149;
        --vib: 167, 139, 250;
        --dark: 14, 14, 18;
        --light: 248, 246, 255;
        --on-dom: #ffffff;
        --on-vib: #0b0b0e;

        --font-body: "SpotifyMixUI", "CircularSp", "Plus Jakarta Sans", "DM Sans", "Helvetica Neue", "Segoe UI", Arial, sans-serif;
        --font-display: "SpotifyMixUITitle", "SpotifyMixUI", "CircularSp", "Plus Jakarta Sans", "DM Sans", "Helvetica Neue", Arial, sans-serif;
        --font-tracking: -0.035em;
        --font-leading: 1.18;

        position: fixed;
        inset: 0;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        overflow: hidden;
        font-family: var(--font-body);
        transition: background-color 0.45s ease, color 0.3s ease;
      }

      /* ========== CURATED FONT PROFILES ========== */
      .stage[data-font="spotify"] {
        --font-body: "SpotifyMixUI", "CircularSp", "Plus Jakarta Sans", "DM Sans", "Helvetica Neue", "Segoe UI", Arial, sans-serif;
        --font-display: "SpotifyMixUITitle", "SpotifyMixUI", "CircularSp", "Plus Jakarta Sans", "DM Sans", "Helvetica Neue", Arial, sans-serif;
        --font-tracking: -0.035em;
        --font-leading: 1.18;
      }
      .stage[data-font="mono"] {
        --font-body: "JetBrains Mono", "Fira Code", "Cascadia Code", "Consolas", monospace;
        --font-display: "JetBrains Mono", "Fira Code", "Consolas", monospace;
        --font-tracking: -0.02em;
        --font-leading: 1.32;
      }
      .stage[data-font="editorial"] {
        --font-body: "SpotifyMixUI", "Inter", "Segoe UI", system-ui, sans-serif;
        --font-display: "Playfair Display", "Georgia", "Times New Roman", serif;
        --font-tracking: -0.015em;
        --font-leading: 1.24;
      }
      .stage[data-font="condensed"] {
        --font-body: "Bahnschrift", "Oswald", "Arial Narrow", "Segoe UI", sans-serif;
        --font-display: "Oswald", "Bahnschrift", "Impact", "Arial Narrow", sans-serif;
        --font-tracking: 0.01em;
        --font-leading: 1.14;
      }

      /* ========== THEME PALETTES (STEADY CONTRAST — NO OPACITY FLICKER) ========== */
      .stage[data-theme="study"] {
        background:
          radial-gradient(circle at 12% 10%, rgba(var(--dom), 0.24) 0%, transparent 45%),
          radial-gradient(circle at 88% 90%, rgba(var(--vib), 0.16) 0%, transparent 45%),
          #0a0a0d;
        color: #f4f4f7;
        --tile-bg: #131318;
        --tile-border: rgba(255, 255, 255, 0.1);
        --accent: rgb(var(--vib));
        --muted-text: #8c8c9c;
        --pill-border: rgba(255, 255, 255, 0.16);
      }

      .stage[data-theme="ambient"] {
        background:
          radial-gradient(circle at 18% 28%, rgb(var(--vib)) 0%, transparent 58%),
          radial-gradient(circle at 82% 72%, rgb(var(--dom)) 0%, transparent 62%),
          linear-gradient(135deg, rgb(var(--dom)) 0%, rgb(var(--sec)) 52%, rgb(var(--dark)) 100%);
        color: #ffffff;
        --accent: #ffffff;
        --muted-text: rgba(255, 255, 255, 0.62);
        --pill-border: rgba(255, 255, 255, 0.35);
        --bar-bg: rgba(255, 255, 255, 0.28);
      }


      /* ========== THEME 3: DECK (Diagonal Split Turntable + Live Queue + Album-Synced Palette) ========== */
      .stage[data-theme="deck"] {
        background: rgb(var(--dark));
        color: #f4f4f7;
        --accent: rgb(var(--vib));
        --muted-text: rgba(255, 255, 255, 0.52);
        --pill-border: rgba(255, 255, 255, 0.25);
      }
      .deck-shell {
        display: none;
        position: relative;
        width: 100%;
        height: 100%;
        overflow: hidden;
        flex-direction: column;
        justify-content: space-between;
      }
      .stage[data-theme="deck"] .deck-shell {
        display: flex;
      }
      .stage[data-theme="deck"] .study-shell,
      .stage[data-theme="deck"] .classic-view {
        display: none !important;
      }

      /* Diagonal Split Backdrop (Left: Deep Album-Tinted Dark, Right: Album-Tinted Cream/Paper) */
      .deck-bg-left {
        position: absolute;
        inset: 0;
        background:
          radial-gradient(circle at 18% 24%, rgba(var(--dom), 0.28) 0%, transparent 55%),
          rgb(var(--dark));
        z-index: 0;
      }
      .deck-bg-right {
        position: absolute;
        inset: 0;
        background:
          radial-gradient(circle at 82% 20%, rgba(var(--vib), 0.16) 0%, transparent 52%),
          rgb(var(--light));
        clip-path: polygon(58% 0, 100% 0, 100% 100%, 42% 100%);
        z-index: 1;
        transition: background 0.55s ease;
      }

      /* Deck Top Bar */
      .deck-topbar {
        position: relative;
        z-index: 6;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 18px 30px;
      }
      .deck-logo {
        display: flex;
        align-items: center;
        gap: 10px;
        font-family: var(--font-display);
        font-size: 15px;
        font-weight: 800;
        letter-spacing: 0.04em;
        color: #ffffff;
      }
      .deck-logo-mark {
        width: 28px;
        height: 28px;
        border-radius: 7px;
        background: #ffffff;
        color: #0b0b0e;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 14px;
        font-weight: 900;
      }
      .deck-nav-pills {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .deck-pill {
        background: rgba(12, 12, 16, 0.72);
        color: #ffffff;
        border: 1.5px solid rgba(255, 255, 255, 0.22);
        padding: 6px 12px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.05em;
        cursor: pointer;
        text-transform: uppercase;
        font-family: inherit;
      }
      .deck-pill.active, .deck-pill:hover {
        background: rgb(var(--vib));
        color: var(--on-vib);
        border-color: rgb(var(--vib));
      }

      /* Deck Main 3-Column Stage: Queue (Left) | Turntable (Center) | Album + Lyrics (Right) */
      .deck-stage {
        position: relative;
        z-index: 4;
        flex: 1;
        display: grid;
        grid-template-columns: 1.05fr 1.1fr 1fr;
        align-items: center;
        padding: 0 36px;
        gap: 18px;
        min-height: 0;
      }

      /* LEFT COLUMN: "A side" Queue List */
      .deck-queue-col {
        display: flex;
        flex-direction: column;
        height: 100%;
        max-height: 68vh;
        justify-content: center;
        position: relative;
        min-width: 0;
      }
      .deck-queue-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 6px;
      }
      .deck-queue-sub {
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: rgba(255, 255, 255, 0.55);
      }
      .deck-queue-refresh {
        background: rgba(255,255,255,0.08);
        color: #e4e4ec;
        border: 1px solid rgba(255,255,255,0.14);
        border-radius: 999px;
        padding: 3px 9px;
        font-size: 10px;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
      }
      .deck-queue-refresh:hover {
        border-color: rgb(var(--vib));
        color: rgb(var(--vib));
      }
      .deck-watermark {
        font-family: var(--font-display);
        font-size: 62px;
        font-weight: 900;
        letter-spacing: -0.04em;
        line-height: 0.92;
        color: rgba(255, 255, 255, 0.08);
        margin-bottom: -14px;
        user-select: none;
        pointer-events: none;
      }
      .deck-queue-list {
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 8px 4px 8px 0;
        max-height: 52vh;
        scrollbar-width: thin;
        scrollbar-color: rgba(var(--vib), 0.45) transparent;
      }
      .deck-queue-list::-webkit-scrollbar { width: 4px; }
      .deck-queue-list::-webkit-scrollbar-thumb { background: rgba(var(--vib), 0.45); border-radius: 4px; }

      .dq-item {
        display: grid;
        grid-template-columns: 24px 40px 14px 1fr auto;
        align-items: center;
        gap: 10px;
        padding: 8px 12px;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid transparent;
        cursor: pointer;
        transition: background 0.15s ease, border-color 0.15s ease, transform 0.15s ease;
      }
      .dq-item:hover {
        background: rgba(255, 255, 255, 0.08);
        transform: translateX(3px);
      }
      .dq-item.current {
        background: rgba(var(--vib), 0.16);
        border-color: rgba(var(--vib), 0.45);
      }
      .dq-num {
        font-size: 11px;
        font-weight: 800;
        color: rgba(255, 255, 255, 0.48);
        font-family: "JetBrains Mono", monospace;
      }
      .dq-item.current .dq-num { color: rgb(var(--vib)); }
      .dq-thumb {
        width: 40px;
        height: 40px;
        border-radius: 6px;
        object-fit: cover;
        background: #1c1c24;
      }
      .dq-tri {
        font-size: 10px;
        color: rgba(255, 255, 255, 0.35);
      }
      .dq-item.current .dq-tri { color: rgb(var(--vib)); }
      .dq-info { min-width: 0; }
      .dq-title {
        font-size: 13px;
        font-weight: 700;
        color: #ffffff;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .dq-artist {
        font-size: 11px;
        color: rgba(255, 255, 255, 0.5);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .dq-dur {
        font-size: 11px;
        font-weight: 700;
        color: rgba(255, 255, 255, 0.55);
        font-family: "JetBrains Mono", monospace;
      }
      .dq-item.current .dq-dur { color: #ffffff; }

      /* CENTER COLUMN: Realistic Turntable Vinyl + Tonearm */
      .deck-turntable-col {
        display: flex;
        align-items: center;
        justify-content: center;
        position: relative;
      }
      .tt-platter {
        position: relative;
        width: min(410px, 34vw);
        height: min(410px, 34vw);
        border-radius: 50%;
        background:
          radial-gradient(circle at center, rgba(255,255,255,0.06) 0%, transparent 45%),
          repeating-radial-gradient(circle at center, #0e0f12 0px, #0e0f12 2px, #1c1e24 3px, #0e0f12 5px);
        box-shadow:
          0 32px 80px rgba(0, 0, 0, 0.65),
          0 0 0 10px #0a0a0d,
          0 0 54px rgba(var(--dom), 0.34);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .tt-disc {
        width: 100%;
        height: 100%;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        position: relative;
        background:
          conic-gradient(from 45deg, transparent 0deg, rgba(255,255,255,0.07) 25deg, transparent 60deg, transparent 180deg, rgba(255,255,255,0.07) 210deg, transparent 250deg);
        animation: ttSpin 14s linear infinite;
        animation-play-state: paused;
      }
      .tt-disc.spinning { animation-play-state: running; }
      @keyframes ttSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

      .tt-label {
        width: 36%;
        height: 36%;
        border-radius: 50%;
        border: 5px solid #09090c;
        overflow: hidden;
        position: relative;
        background: rgb(var(--dom));
        box-shadow: 0 0 0 2px rgba(var(--vib), 0.45);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .tt-label img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .tt-spindle {
        position: absolute;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: #d8dce4;
        border: 3px solid #14151a;
        z-index: 3;
      }

      /* Metallic Tonearm */
      .tt-arm {
        position: absolute;
        top: -28px;
        right: 16px;
        width: 140px;
        height: 210px;
        transform-origin: 112px 24px;
        transform: rotate(-18deg);
        transition: transform 0.6s cubic-bezier(0.22, 1, 0.36, 1);
        pointer-events: none;
        z-index: 5;
      }
      .tt-arm.engaged {
        transform: rotate(10deg);
      }

      /* RIGHT COLUMN: Album Cover Showcase + Editorial Track Details + Live Lyrics */
      .deck-info-col {
        display: flex;
        flex-direction: column;
        gap: 14px;
        color: rgb(var(--dark));
        padding-left: 14px;
        min-width: 0;
        max-height: 68vh;
      }
      .deck-covers-row {
        display: flex;
        align-items: center;
        gap: 12px;
        overflow: hidden;
      }
      .deck-main-art {
        width: 138px;
        height: 138px;
        border-radius: 10px;
        object-fit: cover;
        box-shadow: 0 14px 32px rgba(0, 0, 0, 0.25);
        border: 2px solid rgba(var(--dark), 0.12);
        flex-shrink: 0;
        background: rgba(var(--dom), 0.2);
      }
      .deck-next-art {
        width: 112px;
        height: 112px;
        border-radius: 10px;
        object-fit: cover;
        opacity: 0.42;
        filter: saturate(0.75);
        flex-shrink: 0;
        background: rgba(var(--dark), 0.1);
      }
      .deck-artist-label {
        font-size: 13px;
        font-weight: 700;
        color: rgba(var(--dark), 0.65);
      }
      .deck-track-title {
        font-family: var(--font-display);
        font-size: 26px;
        font-weight: 900;
        letter-spacing: -0.03em;
        line-height: 1.12;
        color: rgb(var(--dark));
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .deck-lyrics-box {
        flex: 1;
        overflow-y: auto;
        max-height: 22vh;
        padding-right: 6px;
        border-left: 3px solid rgb(var(--dom));
        padding-left: 12px;
        scrollbar-width: none;
      }
      .deck-lyrics-box::-webkit-scrollbar { display: none; }
      .d-line {
        font-family: var(--font-display);
        font-size: 15px;
        font-weight: 700;
        line-height: 1.38;
        margin-bottom: 8px;
        color: rgba(var(--dark), 0.45);
        cursor: pointer;
        transition: color 0.15s ease;
      }
      .d-line:hover { color: rgba(var(--dark), 0.85); }
      .d-line.active {
        color: rgb(var(--dark));
        font-weight: 900;
      }
      .deck-action-row {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-top: 2px;
      }
      .deck-cta {
        background: #ffffff;
        color: rgb(var(--dark));
        border: 1.5px solid rgba(var(--dark), 0.14);
        border-radius: 999px;
        padding: 9px 20px;
        font-size: 12px;
        font-weight: 800;
        cursor: pointer;
        box-shadow: 0 8px 20px rgba(0, 0, 0, 0.08);
        font-family: inherit;
      }
      .deck-cta:hover {
        background: rgb(var(--dom));
        color: var(--on-dom);
        border-color: rgb(var(--dom));
      }
      .deck-link-btn {
        background: transparent;
        border: none;
        color: rgb(var(--dark));
        font-size: 12px;
        font-weight: 800;
        cursor: pointer;
        text-decoration: underline;
        font-family: inherit;
      }

      /* BOTTOM SPECTRUM WAVEFORM BAR (Diagonal Cut matching image_7ba836.jpg) */
      .deck-bottombar {
        position: relative;
        z-index: 6;
        height: 76px;
        display: flex;
        align-items: stretch;
        justify-content: space-between;
      }
      .deck-back-wedge {
        width: 96px;
        background: #ffffff;
        color: #0b0b0e;
        border: none;
        clip-path: polygon(0 0, 100% 0, 78% 100%, 0 100%);
        font-size: 22px;
        font-weight: 900;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding-right: 14px;
      }
      .deck-back-wedge:hover {
        background: rgb(var(--vib));
        color: var(--on-vib);
      }
      .deck-wave-dock {
        flex: 1;
        max-width: 56%;
        margin-left: -18px;
        background: #14151a;
        clip-path: polygon(22px 0, 100% 0, calc(100% - 22px) 100%, 0 100%);
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 0 36px;
      }
      .deck-mini-ctrl {
        background: transparent;
        border: none;
        color: #ffffff;
        font-size: 15px;
        cursor: pointer;
        font-weight: 800;
      }
      .deck-mini-ctrl.accent { color: rgb(var(--vib)); }
      .deck-time {
        font-size: 11px;
        font-weight: 800;
        color: rgba(255, 255, 255, 0.72);
        font-family: "JetBrains Mono", monospace;
        min-width: 34px;
      }
      .deck-spectrum {
        flex: 1;
        height: 46px;
        display: flex;
        align-items: flex-end;
        gap: 3px;
        cursor: pointer;
      }
      .ds-bar {
        flex: 1;
        background: rgba(255, 255, 255, 0.16);
        border-radius: 2px 2px 0 0;
        transition: background 0.12s ease;
      }
      .ds-bar.played {
        background: rgb(var(--vib));
      }
      .deck-power-wedge {
        width: 116px;
        background: #0d0e12;
        clip-path: polygon(24px 0, 100% 0, 100% 100%, 0 100%);
        display: flex;
        align-items: center;
        justify-content: center;
        padding-left: 14px;
      }
      .deck-power-btn {
        width: 44px;
        height: 44px;
        border-radius: 50%;
        background: radial-gradient(circle at 35% 35%, #23252d, #090a0d);
        border: 2px solid #2b2d36;
        color: rgba(255, 255, 255, 0.45);
        font-size: 11px;
        font-weight: 900;
        cursor: pointer;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.6);
      }
      .deck-power-btn.on {
        color: rgb(var(--vib));
        border-color: rgba(var(--vib), 0.7);
        box-shadow: 0 0 18px rgba(var(--vib), 0.45);
      }

      /* Toggle between Study Bento Grid and Classic Lyric Views */
      .study-shell {
        display: none;
        width: 100%;
        height: 100%;
        padding: 16px;
        gap: 14px;
      }
      .stage[data-theme="study"] .study-shell {
        display: grid;
        grid-template-columns: 60px 1fr;
      }
      .stage[data-theme="study"] .classic-view {
        display: none !important;
      }
      .classic-view {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        width: 100%;
        height: 100%;
        position: relative;
      }

      /* ========== LEFT VERTICAL RAIL (Matches Bento Wireframe) ========== */
      .rail {
        background: var(--tile-bg);
        border: 1.5px solid var(--tile-border);
        border-radius: 20px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: space-between;
        padding: 14px 0;
      }
      .rail-group {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
      }
      .rail-sep {
        width: 24px;
        height: 1px;
        background: var(--tile-border);
        margin: 2px 0;
      }
      .rail-btn {
        width: 40px;
        height: 40px;
        border-radius: 12px;
        border: 1px solid transparent;
        background: #1c1c23;
        color: #c8c8d4;
        font-size: 11px;
        font-weight: 800;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
      }
      .rail-btn:hover {
        border-color: var(--accent);
        color: #ffffff;
      }
      .rail-btn.active {
        background: var(--accent);
        color: var(--on-vib);
        border-color: var(--accent);
      }
      .rail-btn.close-rail:hover {
        background: #ff4d5e;
        border-color: #ff4d5e;
        color: #ffffff;
      }

      /* ========== BENTO MAIN GRID (Exact 2-Row Layout from Wireframe) ========== */
      .bento-main {
        display: grid;
        grid-template-rows: 1.15fr 1fr;
        gap: 14px;
        min-width: 0;
        min-height: 0;
      }
      .bento-row-top {
        display: grid;
        grid-template-columns: 1.85fr 1fr;
        gap: 14px;
        min-height: 0;
      }
      .bento-row-bottom {
        display: grid;
        grid-template-columns: 1.45fr 0.95fr 1fr;
        gap: 14px;
        min-height: 0;
      }

      .tile {
        background: var(--tile-bg);
        border: 1.5px solid var(--tile-border);
        border-radius: 22px;
        padding: 16px 18px;
        display: flex;
        flex-direction: column;
        min-width: 0;
        min-height: 0;
        position: relative;
        overflow: hidden;
      }
      .tile-hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 10px;
        flex-shrink: 0;
      }
      .tile-label {
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--muted-text);
      }
      .mini-pills {
        display: flex;
        gap: 5px;
      }
      .mpill {
        background: #1c1c24;
        color: #c6c6d4;
        border: 1px solid rgba(255,255,255,0.1);
        border-radius: 999px;
        padding: 4px 10px;
        font-size: 10px;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
      }
      .mpill.active, .mpill:hover {
        background: var(--accent);
        color: var(--on-vib);
        border-color: var(--accent);
      }

      /* ========== TILE 1: RETRO PIXEL HEART CLOCK (Hero Top-Left) ========== */
      .clock-stage {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        min-height: 0;
      }
      .pixel-bezel {
        background: linear-gradient(135deg, rgba(var(--vib), 0.34) 0%, #c8d6f0 100%);
        padding: 10px;
        border-radius: 26px;
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6), 0 0 36px rgba(var(--vib), 0.16);
        width: min(490px, 96%);
      }
      .pixel-screen {
        background: #050507;
        border-radius: 18px;
        padding: 20px 26px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 24px;
        border: 2px solid #1a1a22;
        position: relative;
        overflow: hidden;
      }
      .pixel-screen::after {
        content: "";
        position: absolute;
        inset: 0;
        background: repeating-linear-gradient(
          0deg,
          rgba(255, 255, 255, 0.025) 0px,
          rgba(255, 255, 255, 0.025) 1px,
          transparent 1px,
          transparent 4px
        );
        pointer-events: none;
      }
      .pixel-heart-wrap {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 126px;
        height: 126px;
        transform: rotate(-10deg);
        animation: heartBeat 2s steps(2, end) infinite;
      }
      @keyframes heartBeat {
        0%, 100% { transform: rotate(-10deg) scale(1); }
        50% { transform: rotate(-10deg) scale(1.06); }
      }
      .pixel-heart-svg {
        width: 118px;
        height: 118px;
        image-rendering: pixelated;
        filter: drop-shadow(0 0 18px rgba(255, 92, 138, 0.45));
      }
      .pixel-heart-svg.album-tint {
        filter: drop-shadow(0 0 18px rgba(var(--vib), 0.55));
      }
      .pixel-readout {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: 10px;
        min-width: 0;
        z-index: 2;
      }
      .pixel-bar {
        background: #f4f4f6;
        color: #09090c;
        border-radius: 4px;
        padding: 4px 10px;
        font-family: "JetBrains Mono", "Consolas", monospace;
        font-size: 13px;
        font-weight: 900;
        letter-spacing: 0.14em;
        text-align: center;
        text-transform: uppercase;
        box-shadow: 0 2px 0 rgba(255,255,255,0.2);
      }
      .pixel-digits-row {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 4px 0;
      }
      .px-glyph {
        height: 58px;
        width: auto;
        image-rendering: pixelated;
        display: block;
      }
      .px-glyph.sec-glyph {
        height: 36px;
        opacity: 0.85;
        align-self: flex-end;
        margin-bottom: 3px;
      }
      .px-colon {
        height: 52px;
        width: auto;
        display: block;
      }
      .px-colon.blink {
        opacity: 0.25;
      }
      .clock-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        padding-top: 6px;
      }
      .timer-btns {
        display: flex;
        gap: 6px;
      }

      /* ========== TILE 2: LONG SYNCED LYRICS (Top-Right Tall Tile) ========== */
      .study-lyrics-scroll {
        flex: 1;
        overflow-y: auto;
        padding: 10px 4px 40px 2px;
        scroll-behavior: smooth;
        scrollbar-width: thin;
        scrollbar-color: rgba(var(--vib), 0.4) transparent;
      }
      .study-lyrics-scroll::-webkit-scrollbar { width: 4px; }
      .study-lyrics-scroll::-webkit-scrollbar-thumb { background: rgba(var(--vib), 0.45); border-radius: 4px; }

      .s-line {
        font-family: var(--font-display);
        font-size: 21px;
        font-weight: 800;
        letter-spacing: var(--font-tracking);
        line-height: var(--font-leading);
        margin-bottom: 12px;
        color: #848496;
        cursor: pointer;
        padding: 4px 8px;
        border-radius: 8px;
        border-left: 3px solid transparent;
        transition: color 0.16s ease, background 0.16s ease;
      }
      .s-line:hover {
        color: #e4e4ec;
        background: rgba(255, 255, 255, 0.04);
      }
      .s-line.active {
        color: #ffffff;
        background: rgba(var(--vib), 0.22);
        border-left-color: rgb(var(--vib));
      }

      /* ========== TILE 3: WAVEFORM MUSIC PLAYER (Bottom-Left, inspired by image_eb781d) ========== */
      .music-grid {
        flex: 1;
        display: grid;
        grid-template-columns: 126px 1fr;
        gap: 16px;
        align-items: center;
        min-height: 0;
      }
      .music-cover {
        width: 126px;
        height: 126px;
        border-radius: 16px;
        object-fit: cover;
        background: #1d1d24;
        border: 1px solid rgba(255,255,255,0.12);
        box-shadow: 0 12px 28px rgba(0,0,0,0.45);
      }
      .music-right {
        display: flex;
        flex-direction: column;
        gap: 8px;
        min-width: 0;
      }
      .m-now {
        font-size: 10px;
        font-weight: 700;
        color: var(--accent);
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }
      .m-title {
        font-family: var(--font-display);
        font-size: 20px;
        font-weight: 800;
        color: #ffffff;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .m-artist {
        font-size: 13px;
        color: var(--muted-text);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .waveform {
        display: flex;
        align-items: center;
        gap: 3px;
        height: 32px;
        cursor: pointer;
        margin-top: 4px;
      }
      .w-bar {
        flex: 1;
        background: #2f2f3b;
        border-radius: 99px;
        min-width: 2px;
        transition: background 0.12s ease;
      }
      .w-bar.played {
        background: var(--accent);
      }
      .m-times {
        display: flex;
        justify-content: space-between;
        font-size: 10px;
        color: var(--muted-text);
        font-weight: 700;
      }
      .m-ctrls {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 18px;
        margin-top: 2px;
      }
      .m-btn {
        background: transparent;
        border: none;
        color: #d6d6e2;
        font-size: 18px;
        cursor: pointer;
      }
      .m-btn:hover { color: #ffffff; transform: scale(1.08); }
      .m-btn.play {
        width: 40px;
        height: 40px;
        border-radius: 50%;
        background: #ffffff;
        color: #0b0b0e;
        font-size: 15px;
        font-weight: 900;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .m-btn.play:hover { background: var(--accent); color: var(--on-vib); }

      /* ========== TILE 4: DARK CALENDAR WIDGET (Bottom-Center, inspired by image_eb773c) ========== */
      .cal-tile {
        position: relative;
      }
      .cal-glow {
        position: absolute;
        top: 0;
        left: 50%;
        transform: translateX(-50%);
        width: 84px;
        height: 4px;
        border-radius: 0 0 6px 6px;
        background: rgb(var(--vib));
        box-shadow: 0 4px 26px 4px rgba(var(--vib), 0.72);
      }
      .cal-hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin: 4px 0 10px;
      }
      .cal-nav {
        width: 26px;
        height: 26px;
        border-radius: 50%;
        border: 1px solid rgba(255,255,255,0.14);
        background: #1b1b22;
        color: #e4e4ec;
        font-size: 12px;
        cursor: pointer;
      }
      .cal-nav:hover { border-color: var(--accent); color: var(--accent); }
      .cal-month {
        font-family: var(--font-display);
        font-size: 14px;
        font-weight: 800;
        color: #ffffff;
      }
      .cal-grid {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 3px;
        text-align: center;
        flex: 1;
        align-content: center;
      }
      .cal-dow {
        font-size: 9px;
        font-weight: 700;
        color: #7c7c8e;
        padding-bottom: 4px;
      }
      .cal-day {
        font-size: 11px;
        font-weight: 600;
        height: 25px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 50%;
        color: #e4e4ec;
      }
      .cal-day.dim { color: #4a4a58; }
      .cal-day.today {
        background: rgb(var(--vib));
        color: var(--on-vib);
        font-weight: 900;
        box-shadow: 0 0 14px rgba(var(--vib), 0.6);
      }

      /* ========== TILE 5: STUDY LOG / TASKS & JAM ROOM (Bottom-Right) ========== */
      .task-input-row {
        display: flex;
        gap: 6px;
        margin-bottom: 8px;
      }
      .task-input {
        flex: 1;
        background: #1a1a22;
        border: 1px solid rgba(255,255,255,0.14);
        border-radius: 10px;
        color: #ffffff;
        padding: 6px 10px;
        font-size: 11px;
        font-family: inherit;
        outline: none;
      }
      .task-input:focus { border-color: var(--accent); }
      .task-list {
        flex: 1;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 6px;
        scrollbar-width: none;
      }
      .task-list::-webkit-scrollbar { display: none; }
      .task-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        background: #1a1a22;
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 10px;
        padding: 7px 10px;
        font-size: 12px;
        cursor: pointer;
      }
      .task-item.done {
        color: #6f6f80;
        text-decoration: line-through;
      }
      .task-del {
        background: transparent;
        border: none;
        color: #888;
        font-size: 12px;
        cursor: pointer;
      }
      .task-del:hover { color: #ff5b6b; }
      .jam-info-box {
        display: none;
        flex-direction: column;
        gap: 8px;
        flex: 1;
      }
      .jam-stat {
        background: #1a1a22;
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 10px;
        padding: 8px 10px;
        font-size: 12px;
        display: flex;
        justify-content: space-between;
      }

      /* ========== CLASSIC LYRICAL THEMES (AMBIENT / DOODLE / VINYL / POSTER / WARM) ========== */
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
      .stage[data-theme="ambient"] .track-badge { visibility: hidden; }
      .cover-mini {
        width: 48px;
        height: 48px;
        border-radius: 10px;
        object-fit: cover;
        background: rgba(128,128,128,0.2);
        border: 1px solid var(--pill-border);
        flex-shrink: 0;
      }
      .track-text { min-width: 0; }
      .track-title {
        font-family: var(--font-display);
        font-size: 16px;
        font-weight: 800;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 320px;
      }
      .track-artist {
        font-size: 13px;
        color: var(--muted-text);
        margin-top: 2px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 320px;
      }

      .top-actions {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .theme-pill {
        background: rgba(0, 0, 0, 0.16);
        color: inherit;
        border: 1.5px solid var(--pill-border);
        padding: 6px 11px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.05em;
        cursor: pointer;
        text-transform: uppercase;
        font-family: inherit;
      }
      .theme-pill.active, .theme-pill:hover {
        background: var(--accent);
        color: var(--on-vib);
        border-color: var(--accent);
      }
      .stage[data-theme="ambient"] .theme-pill.active,
      .stage[data-theme="ambient"] .theme-pill:hover {
        background: #ffffff;
        color: #111111;
        border-color: #ffffff;
      }
      .close-btn {
        margin-left: 6px;
        width: 34px;
        height: 34px;
        border-radius: 50%;
        border: 1.5px solid var(--pill-border);
        background: rgba(0, 0, 0, 0.16);
        color: inherit;
        font-size: 15px;
        font-weight: 700;
        cursor: pointer;
      }
      .close-btn:hover { background: var(--accent); color: var(--on-vib); }
      .stage[data-theme="ambient"] .close-btn:hover { background: #ffffff; color: #111111; }

      .center {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 60px;
        padding: 12px 56px;
        min-height: 0;
        z-index: 3;
      }
      .ambient-panel {
        display: none;
        flex-direction: column;
        width: 350px;
        flex-shrink: 0;
        gap: 16px;
      }
      .stage[data-theme="ambient"] .ambient-panel { display: flex; }
      .ambient-art {
        width: 330px;
        height: 330px;
        border-radius: 16px;
        object-fit: cover;
        box-shadow: 0 28px 70px rgba(0, 0, 0, 0.45);
        background: rgba(0, 0, 0, 0.25);
      }
      .amb-title {
        font-family: var(--font-display);
        font-size: 22px;
        font-weight: 800;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .amb-artist {
        font-size: 16px;
        color: var(--muted-text);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .amb-bar {
        width: 100%;
        height: 6px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.28);
        cursor: pointer;
        overflow: hidden;
      }
      .amb-fill { height: 100%; width: 0%; background: #ffffff; transition: width 0.25s linear; }
      .amb-times { display: flex; justify-content: space-between; font-size: 11px; font-weight: 600; color: var(--muted-text); margin-top: 5px; }
      .amb-ctrls { display: flex; align-items: center; justify-content: center; gap: 28px; }
      .amb-btn { background: transparent; border: none; color: #ffffff; font-size: 24px; cursor: pointer; }
      .amb-btn.main { font-size: 34px; }

      .lyrics-card {
        width: 100%;
        max-width: 720px;
        height: 100%;
        max-height: 74vh;
        display: flex;
        flex-direction: column;
        justify-content: center;
        position: relative;
      }
      .lyrics-scroll {
        overflow-y: auto;
        height: 100%;
        padding: 20vh 8px;
        scroll-behavior: smooth;
        scrollbar-width: none;
      }
      .lyrics-scroll::-webkit-scrollbar { display: none; }

      /* Crisp steady lines — NO opacity fade or blur annoyance */
      .line {
        font-family: var(--font-display);
        font-size: 38px;
        font-weight: 800;
        letter-spacing: var(--font-tracking);
        line-height: var(--font-leading);
        margin-bottom: 22px;
        color: var(--muted-text);
        cursor: pointer;
        transition: color 0.18s ease, transform 0.18s ease;
        transform-origin: left center;
      }
      .line:hover { color: inherit; }
      .line.active {
        color: var(--accent);
        transform: scale(1.03);
      }
      .stage[data-theme="ambient"] .line { font-size: 40px; line-height: var(--font-leading); letter-spacing: var(--font-tracking); margin-bottom: 24px; }
      .stage[data-theme="ambient"] .line.active { color: #ffffff; }
      .empty-state {
        text-align: center;
        font-size: 14px;
        color: var(--muted-text);
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        padding: 24px 0;
      }
      .retry-btn {
        background: transparent;
        color: inherit;
        border: 1.5px solid var(--pill-border);
        padding: 6px 14px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }

      .bottombar {
        padding: 14px 36px 22px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        z-index: 5;
      }
      .stage[data-theme="ambient"] .bottombar .scrub-wrap,
      .stage[data-theme="ambient"] .bottombar .ctrl-row { display: none; }
      .scrub-wrap { width: 100%; max-width: 640px; display: flex; align-items: center; gap: 12px; font-size: 11px; font-weight: 700; color: var(--muted-text); }
      .scrub-bar { flex: 1; height: 6px; background: var(--bar-bg); border-radius: 999px; cursor: pointer; overflow: hidden; }
      .scrub-fill { height: 100%; width: 0%; background: var(--accent); transition: width 0.25s linear; }
      .ctrl-row { display: flex; align-items: center; gap: 16px; }
      .p-btn { background: transparent; color: inherit; border: 1.5px solid var(--pill-border); width: 38px; height: 38px; border-radius: 50%; font-size: 14px; font-weight: 800; cursor: pointer; }
      .p-btn.main { width: 46px; height: 46px; background: var(--accent); color: var(--on-vib); border-color: var(--accent); font-size: 16px; }
      .source-tag { font-size: 11px; color: var(--muted-text); letter-spacing: 0.06em; }
    </style>

    <div class="stage" id="stage" data-theme="study" data-font="spotify">
      <!-- ==================== STUDY MODE BENTO GRID ==================== -->
      <div class="study-shell">
        <!-- Left Vertical Rail -->
        <div class="rail">
          <div class="rail-group">
            <button class="rail-btn active" data-set-theme="study" title="Study Grid">STD</button>
            <div class="rail-sep"></div>
            <button class="rail-btn" data-set-theme="ambient" title="Ambient Split">AMB</button>
            <button class="rail-btn" data-set-theme="deck" title="Turntable Queue Deck">DCK</button>
            <div class="rail-sep"></div>
            <button class="rail-btn" id="railFontBtn" title="Switch Font Style">Aa</button>
          </div>
          <div class="rail-group">
            <button class="rail-btn close-rail" id="railCloseBtn" title="Close (Esc)">✕</button>
          </div>
        </div>

        <!-- Main 2-Row Bento Grid -->
        <div class="bento-main">
          <!-- TOP ROW: Capsula Spin Pill Clock + Long Synced Lyrics -->
          <div class="bento-row-top">
            <!-- Tile 1: Retro Pixel Heart Clock -->
            <div class="tile">
              <div class="tile-hdr">
                <span class="tile-label">PIXEL CLOCK · <span id="clockModeLabel">LIVE</span></span>
                <div class="mini-pills">
                  <button class="mpill active" data-clock-mode="clock">CLOCK</button>
                  <button class="mpill" data-clock-mode="focus">FOCUS 25M</button>
                  <button class="mpill" data-clock-mode="break">BREAK 5M</button>
                  <button class="mpill active" id="secToggleBtn">SEC</button>
                  <button class="mpill" id="heartTintBtn" title="Toggle Pink / Album-Synced Heart">♥ PINK</button>
                </div>
              </div>

              <div class="clock-stage">
                <div class="pixel-bezel">
                  <div class="pixel-screen">
                    <div class="pixel-heart-wrap">
                      <svg class="pixel-heart-svg" id="pixelHeartSvg" viewBox="0 0 11 10" shape-rendering="crispEdges">
                        <path id="heartDark" fill="#c93b63" d="M2,1 h2 v1 h-2 z M7,1 h2 v1 h-2 z M1,2 h4 v1 h-4 z M6,2 h4 v1 h-4 z M1,3 h9 v2 h-9 z M2,5 h7 v1 h-7 z M3,6 h5 v1 h-5 z M4,7 h3 v1 h-3 z M5,8 h1 v1 h-1 z"/>
                        <path id="heartMid" fill="#ef6b8e" d="M2,1 h2 v1 h-2 z M7,1 h2 v1 h-2 z M1,2 h3 v2 h-3 z M6,2 h3 v2 h-3 z M2,4 h6 v1 h-6 z M3,5 h4 v1 h-4 z M4,6 h2 v1 h-2 z"/>
                        <path id="heartLight" fill="#ff9eb8" d="M2,2 h2 v2 h-2 z M2,4 h1 v1 h-1 z M7,2 h1 v1 h-1 z"/>
                        <rect x="2" y="2" width="1" height="1" fill="#ffffff"/>
                      </svg>
                    </div>

                    <div class="pixel-readout">
                      <div class="pixel-bar" id="pixelDateBar">2026.12.27</div>
                      <div class="pixel-digits-row" id="pixelDigitsRow"></div>
                      <div class="pixel-bar" id="pixelDayBar">SUNDAY</div>
                    </div>
                  </div>
                </div>
              </div>

              <div class="clock-foot">
                <div class="timer-btns" id="timerBtns" style="visibility:hidden;">
                  <button class="mpill active" id="timerStartBtn">START</button>
                  <button class="mpill" id="timerResetBtn">RESET</button>
                </div>
                <span class="tile-label" id="fontBadge">FONT: SPOTIFY · SESSIONS: 0</span>
              </div>
            </div>

            <!-- Tile 2: Long Synced Lyrics -->
            <div class="tile">
              <div class="tile-hdr">
                <span class="tile-label">LIVE LYRICS</span>
                <span class="tile-label" id="studyLyricsStatus">READY</span>
              </div>
              <div class="study-lyrics-scroll" id="studyLyricsScroll">
                <div class="empty-state">Start playing a song to load live lyrics.</div>
              </div>
            </div>
          </div>

          <!-- BOTTOM ROW: Waveform Music Card + Dark Calendar + Study Log / Jam -->
          <div class="bento-row-bottom">
            <!-- Tile 3: Waveform Music Card -->
            <div class="tile">
              <div class="tile-hdr">
                <span class="tile-label">NOW PLAYING</span>
                <span class="tile-label">${adapter.platform === "spotify" ? "SPOTIFY" : "YT MUSIC"}</span>
              </div>
              <div class="music-grid">
                <img class="music-cover" id="studyCover" alt="" />
                <div class="music-right">
                  <div class="m-now" id="studyPlayBadge">● PAUSED</div>
                  <div class="m-title" id="studyTitle">No track playing</div>
                  <div class="m-artist" id="studyArtist">Play a track to sync</div>
                  <div class="waveform" id="studyWaveform" title="Click to seek"></div>
                  <div class="m-times">
                    <span id="studyCurTime">0:00</span>
                    <span id="studyRemTime">-0:00</span>
                  </div>
                  <div class="m-ctrls">
                    <button class="m-btn" id="sPrevBtn" title="Previous">⏮</button>
                    <button class="m-btn play" id="sPlayBtn" title="Play / Pause">▶</button>
                    <button class="m-btn" id="sNextBtn" title="Next">⏭</button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Tile 4: Dark Calendar Widget -->
            <div class="tile cal-tile">
              <div class="cal-glow"></div>
              <div class="cal-hdr">
                <button class="cal-nav" id="calPrevBtn">‹</button>
                <span class="cal-month" id="calMonthLabel">Dec 2026</span>
                <button class="cal-nav" id="calNextBtn">›</button>
              </div>
              <div class="cal-grid" id="calGrid"></div>
            </div>

            <!-- Tile 5: Study Log / Tasks & Jam Status -->
            <div class="tile">
              <div class="tile-hdr">
                <span class="tile-label" id="rightTileLabel">STUDY LOG</span>
                <div class="mini-pills">
                  <button class="mpill active" id="tabTasksBtn">TASKS</button>
                  <button class="mpill" id="tabJamBtn">JAM</button>
                </div>
              </div>

              <div id="tasksPane" style="display:flex;flex-direction:column;flex:1;min-height:0;">
                <div class="task-input-row">
                  <input class="task-input" id="taskInput" placeholder="Add study task..." maxlength="60" autocomplete="off" />
                  <button class="mpill active" id="taskAddBtn">+</button>
                </div>
                <div class="task-list" id="taskList"></div>
              </div>

              <div class="jam-info-box" id="jamPane">
                <div class="jam-stat"><span>Room</span><strong id="sJamCode">Not in room</strong></div>
                <div class="jam-stat"><span>Role</span><strong id="sJamRole">Solo</strong></div>
                <div class="jam-stat"><span>Members</span><strong id="sJamMembers">1</strong></div>
                <button class="mpill active" id="sJamSyncBtn" style="margin-top:auto;padding:8px;">⟳ FORCE ROOM SYNC</button>
              </div>
            </div>
          </div>
        </div>
      </div>


      <!-- ==================== TURNTABLE QUEUE DECK VIEW (Album-Synced) ==================== -->
      <div class="deck-shell">
        <div class="deck-bg-left"></div>
        <div class="deck-bg-right"></div>

        <div class="deck-topbar">
          <div class="deck-logo">
            <span class="deck-logo-mark">◎</span>
            <span>jammer · deck</span>
          </div>
          <div class="deck-nav-pills">
            <button class="deck-pill" data-set-theme="study">Study</button>
            <button class="deck-pill" data-set-theme="ambient">Ambient</button>
            <button class="deck-pill active" data-set-theme="deck">Deck</button>
            <button class="deck-pill" id="deckFontBtn" title="Switch Font">Aa</button>
            <button class="deck-pill" id="deckCloseBtn" title="Close (Esc)">✕</button>
          </div>
        </div>

        <div class="deck-stage">
          <!-- Left: "A side" Clickable Queue -->
          <div class="deck-queue-col">
            <div class="deck-queue-meta">
              <span class="deck-queue-sub" id="deckQueueMeta">UP NEXT · QUEUE</span>
              <button class="deck-queue-refresh" id="deckQueueRefreshBtn">⟳ Refresh</button>
            </div>
            <div class="deck-watermark">A side</div>
            <div class="deck-queue-list" id="deckQueueList">
              <div class="empty-state">Loading queue...</div>
            </div>
          </div>

          <!-- Center: Spinning Turntable Vinyl + Tonearm -->
          <div class="deck-turntable-col">
            <div class="tt-platter">
              <div class="tt-disc" id="ttDisc">
                <div class="tt-label">
                  <img id="ttLabelImg" alt="" />
                  <div class="tt-spindle"></div>
                </div>
              </div>
              <svg class="tt-arm" id="ttArm" viewBox="0 0 140 210" fill="none">
                <circle cx="112" cy="24" r="18" fill="#23252c" stroke="#8a909e" stroke-width="3"/>
                <circle cx="112" cy="24" r="7" fill="#d4d8e2"/>
                <path d="M112 24 L98 118 L54 166" stroke="#c8ceda" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M112 24 L98 118 L54 166" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.65"/>
                <rect x="34" y="156" width="28" height="16" rx="3" transform="rotate(-42 48 164)" fill="#181a20" stroke="#9aa0ae" stroke-width="2"/>
              </svg>
            </div>
          </div>

          <!-- Right: Album Showcase + Editorial Track Info + Live Lyrics -->
          <div class="deck-info-col">
            <div class="deck-covers-row">
              <img class="deck-main-art" id="deckMainArt" alt="" />
              <img class="deck-next-art" id="deckNextArt1" alt="" style="display:none;" />
              <img class="deck-next-art" id="deckNextArt2" alt="" style="display:none;" />
            </div>
            <div>
              <div class="deck-artist-label" id="deckArtist">Play a song</div>
              <div class="deck-track-title" id="deckTitle">No track playing</div>
            </div>
            <div class="deck-lyrics-box" id="deckLyricsScroll">
              <div class="d-line">Live synced lyrics will appear here.</div>
            </div>
            <div class="deck-action-row">
              <button class="deck-cta" id="deckNextTrackBtn">Play Next ⏭</button>
              <button class="deck-link-btn" id="deckSyncBtn">Sync Jam Room</button>
            </div>
          </div>
        </div>

        <!-- Bottom Diagonal Spectrum Bar -->
        <div class="deck-bottombar">
          <button class="deck-back-wedge" id="deckBackBtn" title="Close (Esc)">←</button>
          <div class="deck-wave-dock">
            <button class="deck-mini-ctrl" id="deckPrevBtn" title="Previous">⏮</button>
            <button class="deck-mini-ctrl accent" id="deckPlayBtn" title="Play / Pause">▶</button>
            <span class="deck-time" id="deckCurTime">0:00</span>
            <div class="deck-spectrum" id="deckSpectrum" title="Click to seek"></div>
            <span class="deck-time" id="deckDurTime">0:00</span>
          </div>
          <div class="deck-power-wedge">
            <button class="deck-power-btn" id="deckPowerBtn" title="Toggle Playback">Off</button>
          </div>
        </div>
      </div>

      <!-- ==================== CLASSIC LYRICAL VIEWS (AMBIENT / DOODLE / VINYL / POSTER / WARM) ==================== -->
      <div class="classic-view">
        <div class="topbar">
          <div class="track-badge">
            <img class="cover-mini" id="coverMini" alt="" />
            <div class="track-text">
              <div class="track-title" id="trackTitle">No track playing</div>
              <div class="track-artist" id="trackArtist">Play a song on Spotify or YouTube Music</div>
            </div>
          </div>

          <div class="top-actions">
            <button class="theme-pill" data-set-theme="study">Study</button>
            <button class="theme-pill" data-set-theme="ambient">Ambient</button>
            <button class="theme-pill" data-set-theme="deck">Deck</button>
            <button class="theme-pill" id="classicFontBtn" title="Switch Font">Aa</button>
            <button class="close-btn" id="closeBtn" title="Close (Esc)">✕</button>
          </div>
        </div>

        <div class="center">
          <div class="ambient-panel">
            <img class="ambient-art" id="ambientArt" alt="" />
            <div>
              <div class="amb-title" id="ambTitle">No track playing</div>
              <div class="amb-artist" id="ambArtist">Play a song on Spotify or YouTube Music</div>
            </div>
            <div>
              <div class="amb-bar" id="ambScrubBar"><div class="amb-fill" id="ambScrubFill"></div></div>
              <div class="amb-times"><span id="ambCurTime">0:00</span><span id="ambRemTime">-0:00</span></div>
            </div>
            <div class="amb-ctrls">
              <button class="amb-btn" id="ambPrevBtn">⏮</button>
              <button class="amb-btn main" id="ambPlayBtn">▶</button>
              <button class="amb-btn" id="ambNextBtn">⏭</button>
            </div>
          </div>

          <div class="lyrics-card">
            <div class="lyrics-scroll" id="lyricsScroll">
              <div class="empty-state">Start playing a song to load live synced lyrics.</div>
            </div>
          </div>
        </div>

        <div class="bottombar">
          <div class="scrub-wrap">
            <span id="lCurTime">0:00</span>
            <div class="scrub-bar" id="lScrubBar"><div class="scrub-fill" id="lScrubFill"></div></div>
            <span id="lDurTime">0:00</span>
          </div>
          <div class="ctrl-row">
            <button class="p-btn" id="lPrevBtn">⏮</button>
            <button class="p-btn main" id="lPlayBtn">▶</button>
            <button class="p-btn" id="lNextBtn">⏭</button>
          </div>
          <div class="source-tag">JAMMER STAGE · ALBUM-SYNCED · ${adapter.platform === "spotify" ? "SPOTIFY" : "YOUTUBE MUSIC"}</div>
        </div>
      </div>
    </div>
  `;

  const $ = (id) => shadow.getElementById(id);
  const stage = $("stage");

  // Build Waveform Bars
  const waveEl = $("studyWaveform");
  WAVE_HEIGHTS.forEach((h) => {
    const bar = document.createElement("div");
    bar.className = "w-bar";
    bar.style.height = `${h}%`;
    waveEl.appendChild(bar);
  });

  // Prevent keyboard events in Study Task input from leaking to Spotify/YTM hotkeys
  ["keydown", "keypress", "keyup"].forEach((evt) => {
    shadow.addEventListener(evt, (e) => {
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) {
        e.stopPropagation();
      }
    });
  });

  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const s = Math.floor(sec);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? "0" : ""}${r}`;
  }

  function pad2(n) {
    return n < 10 ? `0${n}` : `${n}`;
  }

  function applyStageAttrs() {
    stage.setAttribute("data-theme", currentTheme);
    stage.setAttribute("data-font", currentFont);
    shadow.querySelectorAll("[data-set-theme]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-set-theme") === currentTheme);
    });
    const fontLabel = currentFont.toUpperCase();
    $("fontBadge").textContent = `FONT: ${fontLabel} · SESSIONS: ${sessionsDone}`;
    $("classicFontBtn").textContent = `Aa · ${fontLabel.slice(0, 3)}`;
    if ($("deckFontBtn")) $("deckFontBtn").textContent = `Aa · ${fontLabel.slice(0, 3)}`;
  }
  applyStageAttrs();

  // Theme & Font Switching
  shadow.querySelectorAll("[data-set-theme]").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentTheme = btn.getAttribute("data-set-theme");
      applyStageAttrs();
      if (currentTheme === "deck") refreshDeckQueue(true);
      if (chrome && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ jammerLyricsTheme: currentTheme });
      }
    });
  });

  const FONTS = ["spotify", "mono", "editorial", "condensed"];
  function cycleFont() {
    const idx = (FONTS.indexOf(currentFont) + 1) % FONTS.length;
    currentFont = FONTS[idx];
    applyStageAttrs();
    if (chrome && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ jammerLyricsFont: currentFont });
    }
  }
  $("railFontBtn").addEventListener("click", cycleFont);
  $("classicFontBtn").addEventListener("click", cycleFont);

  $("closeBtn").addEventListener("click", close);
  $("railCloseBtn").addEventListener("click", close);

  // Playback Controls
  ["lPrevBtn", "ambPrevBtn", "sPrevBtn"].forEach((id) => $(id).addEventListener("click", () => sync.controlPrev()));
  ["lPlayBtn", "ambPlayBtn", "sPlayBtn"].forEach((id) => $(id).addEventListener("click", () => sync.controlTogglePlay()));
  ["lNextBtn", "ambNextBtn", "sNextBtn"].forEach((id) => $(id).addEventListener("click", () => sync.controlNext()));

  function bindScrub(el) {
    el.addEventListener("click", (e) => {
      if (!lastDuration) return;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      sync.controlSeek(ratio * lastDuration);
    });
  }
  bindScrub($("lScrubBar"));
  bindScrub($("ambScrubBar"));
  bindScrub($("studyWaveform"));

  // Build Deck Spectrum Bars (48 bars)
  const deckSpecEl = $("deckSpectrum");
  const DECK_SPEC_HEIGHTS = [
    18, 34, 58, 42, 78, 92, 46, 30, 66, 84, 52, 26, 40, 74, 88, 60,
    32, 48, 96, 68, 44, 24, 54, 72, 86, 50, 36, 64, 90, 56, 28, 46,
    76, 62, 38, 82, 94, 48, 32, 60, 70, 44, 26, 52, 68, 36, 22, 16
  ];
  DECK_SPEC_HEIGHTS.forEach((h) => {
    const b = document.createElement("div");
    b.className = "ds-bar";
    b.style.height = `${h}%`;
    deckSpecEl.appendChild(b);
  });

  $("deckFontBtn").addEventListener("click", cycleFont);
  $("deckCloseBtn").addEventListener("click", close);
  $("deckBackBtn").addEventListener("click", close);
  $("deckPrevBtn").addEventListener("click", () => sync.controlPrev());
  $("deckPlayBtn").addEventListener("click", () => sync.controlTogglePlay());
  $("deckPowerBtn").addEventListener("click", () => sync.controlTogglePlay());
  $("deckNextTrackBtn").addEventListener("click", () => sync.controlNext());
  $("deckSyncBtn").addEventListener("click", () => sync.forceResync());
  bindScrub($("deckSpectrum"));

  let lastQueueRenderKey = "";
  let lastQueueCheckAt = 0;

  async function refreshDeckQueue(force = false) {
    if (!adapter.getQueue) return;
    const now = Date.now();
    if (!force && now - lastQueueCheckAt < 3500) return;
    lastQueueCheckAt = now;

    try {
      const items = await adapter.getQueue(force);
      const listEl = $("deckQueueList");
      if (!items || !items.length) {
        if (!lastQueueRenderKey) {
          listEl.innerHTML = '<div class="empty-state">Play a playlist or open Up Next to view your queue.</div>';
        }
        return;
      }

      const key = items.map((x) => `${x.id}:${x.isCurrent ? 1 : 0}`).join("|");
      if (!force && key === lastQueueRenderKey) return;
      lastQueueRenderKey = key;

      $("deckQueueMeta").textContent = `UP NEXT · ${items.length} TRACKS`;
      listEl.innerHTML = "";

      // Update peeking next album covers on the right
      const upcoming = items.filter((x) => !x.isCurrent && x.thumb);
      const next1 = $("deckNextArt1");
      const next2 = $("deckNextArt2");
      if (upcoming[0]) { next1.src = upcoming[0].thumb; next1.style.display = "block"; }
      else { next1.style.display = "none"; }
      if (upcoming[1]) { next2.src = upcoming[1].thumb; next2.style.display = "block"; }
      else { next2.style.display = "none"; }

      items.forEach((item, idx) => {
        const row = document.createElement("div");
        row.className = "dq-item" + (item.isCurrent ? " current" : "");
        row.innerHTML = `
          <span class="dq-num">${pad2(idx + 1)}</span>
          <img class="dq-thumb" src="${item.thumb || ""}" alt="" />
          <span class="dq-tri">▶</span>
          <div class="dq-info">
            <div class="dq-title"></div>
            <div class="dq-artist"></div>
          </div>
          <span class="dq-dur">${item.duration ? fmtTime(item.duration) : ""}</span>
        `;
        row.querySelector(".dq-title").textContent = item.title;
        row.querySelector(".dq-artist").textContent = item.artist || "";
        row.addEventListener("click", async () => {
          if (adapter.playQueueItem) {
            await adapter.playQueueItem(item);
            setTimeout(() => refreshDeckQueue(true), 1200);
          }
        });
        listEl.appendChild(row);
      });
    } catch (_) {}
  }

  $("deckQueueRefreshBtn").addEventListener("click", () => refreshDeckQueue(true));


  // ========== RETRO PIXEL HEART CLOCK & POMODORO (5x7 Crisp Pixel SVG Matrix) ==========
  const PIXEL_FONT = {
    "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
    ":": ["00", "01", "01", "00", "01", "01", "00"]
  };
  const WEEKDAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
  let heartAlbumMode = false;

  function renderPixelGlyph(ch, extraClass = "") {
    const rows = PIXEL_FONT[ch] || PIXEL_FONT["0"];
    const w = rows[0].length;
    const h = rows.length;
    let rects = "";
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (rows[y][x] === "1") {
          rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="#ffffff"/>`;
        }
      }
    }
    const cls = ch === ":" ? `px-colon ${extraClass}` : `px-glyph ${extraClass}`;
    return `<svg class="${cls}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${rects}</svg>`;
  }

  function applyHeartColors() {
    const svg = $("pixelHeartSvg");
    if (!svg) return;
    if (heartAlbumMode) {
      svg.classList.add("album-tint");
      $("heartDark").setAttribute("fill", `rgb(${currentPalette.sec.join(",")})`);
      $("heartMid").setAttribute("fill", `rgb(${currentPalette.dom.join(",")})`);
      $("heartLight").setAttribute("fill", `rgb(${currentPalette.vib.join(",")})`);
      $("heartTintBtn").textContent = "♥ ALBUM";
      $("heartTintBtn").classList.add("active");
    } else {
      svg.classList.remove("album-tint");
      $("heartDark").setAttribute("fill", "#c93b63");
      $("heartMid").setAttribute("fill", "#ef6b8e");
      $("heartLight").setAttribute("fill", "#ff9eb8");
      $("heartTintBtn").textContent = "♥ PINK";
      $("heartTintBtn").classList.remove("active");
    }
  }

  $("heartTintBtn").addEventListener("click", () => {
    heartAlbumMode = !heartAlbumMode;
    applyHeartColors();
  });

  function updateCapsulaClock() {
    if (clockMode !== "clock" && timerRunning && timerRemaining > 0) {
      timerRemaining--;
      if (timerRemaining === 0) {
        timerRunning = false;
        if (clockMode === "focus") sessionsDone++;
        $("timerStartBtn").textContent = "START";
        applyStageAttrs();
      }
    }

    const now = new Date();
    let p1, p2, p3 = "", topText, botText, blinkColon = false;

    if (clockMode === "clock") {
      p1 = pad2(now.getHours());
      p2 = pad2(now.getMinutes());
      p3 = showSeconds ? pad2(now.getSeconds()) : "";
      topText = `${now.getFullYear()}.${pad2(now.getMonth() + 1)}.${pad2(now.getDate())}`;
      botText = WEEKDAYS[now.getDay()];
      blinkColon = now.getSeconds() % 2 === 1;
    } else {
      p1 = pad2(Math.floor(timerRemaining / 60));
      p2 = pad2(timerRemaining % 60);
      topText = clockMode === "focus" ? "FOCUS · 25M" : "BREAK · 05M";
      botText = timerRunning ? "RUNNING" : "PAUSED";
      blinkColon = timerRunning && timerRemaining % 2 === 1;
    }

    $("pixelDateBar").textContent = topText;
    $("pixelDayBar").textContent = botText;

    let html =
      renderPixelGlyph(p1[0]) +
      renderPixelGlyph(p1[1]) +
      renderPixelGlyph(":", blinkColon ? "blink" : "") +
      renderPixelGlyph(p2[0]) +
      renderPixelGlyph(p2[1]);

    if (p3) {
      html += renderPixelGlyph(p3[0], "sec-glyph") + renderPixelGlyph(p3[1], "sec-glyph");
    }
    $("pixelDigitsRow").innerHTML = html;
  }

  shadow.querySelectorAll("[data-clock-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      clockMode = btn.getAttribute("data-clock-mode");
      shadow.querySelectorAll("[data-clock-mode]").forEach((b) => b.classList.toggle("active", b === btn));
      timerRunning = false;
      $("timerStartBtn").textContent = "START";
      if (clockMode === "clock") {
        $("clockModeLabel").textContent = "LIVE";
        $("timerBtns").style.visibility = "hidden";
      } else if (clockMode === "focus") {
        $("clockModeLabel").textContent = "FOCUS";
        timerRemaining = 25 * 60;
        $("timerBtns").style.visibility = "visible";
      } else {
        $("clockModeLabel").textContent = "BREAK";
        timerRemaining = 5 * 60;
        $("timerBtns").style.visibility = "visible";
      }
      updateCapsulaClock();
    });
  });

  $("secToggleBtn").addEventListener("click", () => {
    showSeconds = !showSeconds;
    $("secToggleBtn").classList.toggle("active", showSeconds);
    updateCapsulaClock();
  });

  $("timerStartBtn").addEventListener("click", () => {
    timerRunning = !timerRunning;
    $("timerStartBtn").textContent = timerRunning ? "PAUSE" : "START";
    updateCapsulaClock();
  });

  $("timerResetBtn").addEventListener("click", () => {
    timerRunning = false;
    $("timerStartBtn").textContent = "START";
    timerRemaining = clockMode === "break" ? 5 * 60 : 25 * 60;
    updateCapsulaClock();
  });

  // ========== DARK CALENDAR WIDGET ==========
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const DOWS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];

  function renderCalendar() {
    $("calMonthLabel").textContent = `${MONTHS[calMonth]} ${calYear}`;
    const grid = $("calGrid");
    grid.innerHTML = "";
    DOWS.forEach((d) => {
      const el = document.createElement("div");
      el.className = "cal-dow";
      el.textContent = d;
      grid.appendChild(el);
    });

    const firstDay = new Date(calYear, calMonth, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const prevMonthDays = new Date(calYear, calMonth, 0).getDate();

    const now = new Date();
    const isThisMonth = now.getFullYear() === calYear && now.getMonth() === calMonth;

    for (let i = startOffset - 1; i >= 0; i--) {
      const el = document.createElement("div");
      el.className = "cal-day dim";
      el.textContent = String(prevMonthDays - i);
      grid.appendChild(el);
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const el = document.createElement("div");
      el.className = "cal-day" + (isThisMonth && d === now.getDate() ? " today" : "");
      el.textContent = String(d);
      grid.appendChild(el);
    }

    const totalCells = startOffset + daysInMonth;
    const rem = totalCells <= 35 ? 35 - totalCells : 42 - totalCells;
    for (let n = 1; n <= rem; n++) {
      const el = document.createElement("div");
      el.className = "cal-day dim";
      el.textContent = String(n);
      grid.appendChild(el);
    }
  }
  renderCalendar();

  $("calPrevBtn").addEventListener("click", () => {
    calMonth--;
    if (calMonth < 0) { calMonth = 11; calYear--; }
    renderCalendar();
  });
  $("calNextBtn").addEventListener("click", () => {
    calMonth++;
    if (calMonth > 11) { calMonth = 0; calYear++; }
    renderCalendar();
  });

  // ========== STUDY LOG / TASKS & JAM ROOM TILE ==========
  function saveTasks() {
    if (chrome && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ jammerStudyTasks: studyTasks });
    }
  }

  function renderTasks() {
    const list = $("taskList");
    if (!list) return;
    list.innerHTML = "";
    studyTasks.forEach((t) => {
      const row = document.createElement("div");
      row.className = "task-item" + (t.done ? " done" : "");
      const txt = document.createElement("span");
      txt.textContent = `${t.done ? "✓ " : "○ "}${t.text}`;
      row.addEventListener("click", () => {
        t.done = !t.done;
        saveTasks();
        renderTasks();
      });
      const del = document.createElement("button");
      del.className = "task-del";
      del.textContent = "×";
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        studyTasks = studyTasks.filter((x) => x.id !== t.id);
        saveTasks();
        renderTasks();
      });
      row.appendChild(txt);
      row.appendChild(del);
      list.appendChild(row);
    });
  }
  renderTasks();

  function addTask() {
    const val = $("taskInput").value.trim();
    if (!val) return;
    studyTasks.unshift({ id: "t_" + Date.now(), text: val, done: false });
    $("taskInput").value = "";
    saveTasks();
    renderTasks();
  }
  $("taskAddBtn").addEventListener("click", addTask);
  $("taskInput").addEventListener("keydown", (e) => { if (e.key === "Enter") addTask(); });

  $("tabTasksBtn").addEventListener("click", () => {
    rightTileTab = "tasks";
    $("tabTasksBtn").classList.add("active");
    $("tabJamBtn").classList.remove("active");
    $("rightTileLabel").textContent = "STUDY LOG";
    $("tasksPane").style.display = "flex";
    $("jamPane").style.display = "none";
  });
  $("tabJamBtn").addEventListener("click", () => {
    rightTileTab = "jam";
    $("tabJamBtn").classList.add("active");
    $("tabTasksBtn").classList.remove("active");
    $("rightTileLabel").textContent = "JAM ROOM";
    $("tasksPane").style.display = "none";
    $("jamPane").style.display = "flex";
  });
  $("sJamSyncBtn").addEventListener("click", () => sync.forceResync());

  // Keyboard shortcuts: Esc closes, Alt+L toggles stage
  window.addEventListener("keydown", (e) => {
    if (isOpen && e.key === "Escape") close();
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      toggle();
    }
  });

  // ========== ALBUM COVER COLOR EXTRACTION ==========
  function luminance(r, g, b) { return (0.299 * r + 0.587 * g + 0.114 * b) / 255; }
  function mixRgb(rgb, target, amount) {
    return [
      Math.round(rgb[0] + (target[0] - rgb[0]) * amount),
      Math.round(rgb[1] + (target[1] - rgb[1]) * amount),
      Math.round(rgb[2] + (target[2] - rgb[2]) * amount)
    ];
  }
  function boostSaturation(r, g, b, mult = 1.25) {
    const avg = (r + g + b) / 3;
    return [
      Math.max(0, Math.min(255, Math.round(avg + (r - avg) * mult))),
      Math.max(0, Math.min(255, Math.round(avg + (g - avg) * mult))),
      Math.max(0, Math.min(255, Math.round(avg + (b - avg) * mult)))
    ];
  }

  function extractPaletteFromImage(img) {
    const canvas = document.createElement("canvas");
    const size = 40;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;

    const buckets = new Map();
    let bestVib = [167, 139, 250];
    let bestVibScore = -1;

    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 180) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      const lum = luminance(r, g, b);

      const key = `${Math.round(r / 24) * 24},${Math.round(g / 24) * 24},${Math.round(b / 24) * 24}`;
      buckets.set(key, (buckets.get(key) || 0) + 1 + sat * 2.5);

      const vibScore = sat * (1 - Math.abs(lum - 0.54) * 1.3);
      if (vibScore > bestVibScore && lum > 0.18 && lum < 0.88) {
        bestVibScore = vibScore;
        bestVib = [r, g, b];
      }
    }

    const sorted = [...buckets.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k.split(",").map(Number));
    const dom = sorted.find(([r, g, b]) => luminance(r, g, b) > 0.12 && luminance(r, g, b) < 0.86) || sorted[0] || [124, 58, 237];
    const sec = sorted.find(([r, g, b]) => Math.hypot(r - dom[0], g - dom[1], b - dom[2]) > 55) || mixRgb(dom, [12, 12, 18], 0.45);
    const vib = bestVibScore > 0.12 ? boostSaturation(bestVib[0], bestVib[1], bestVib[2], 1.2) : boostSaturation(dom[0], dom[1], dom[2], 1.3);
    const dark = mixRgb(dom, [8, 8, 12], 0.84);
    const light = mixRgb(vib, [252, 250, 248], 0.88);

    return {
      dom, sec, vib, dark, light,
      onDom: luminance(dom[0], dom[1], dom[2]) > 0.56 ? "#0b0b0d" : "#ffffff",
      onVib: luminance(vib[0], vib[1], vib[2]) > 0.56 ? "#0b0b0d" : "#ffffff"
    };
  }

  function applyPalette(pal) {
    currentPalette = pal;
    stage.style.setProperty("--dom", pal.dom.join(", "));
    stage.style.setProperty("--sec", pal.sec.join(", "));
    stage.style.setProperty("--vib", pal.vib.join(", "));
    stage.style.setProperty("--dark", pal.dark.join(", "));
    stage.style.setProperty("--light", pal.light.join(", "));
    stage.style.setProperty("--on-dom", pal.onDom);
    stage.style.setProperty("--on-vib", pal.onVib);
    applyHeartColors();
    window.__JAMMER_PALETTE = pal;
    window.dispatchEvent(new CustomEvent("jammer-palette", { detail: pal }));
  }

  function loadImg(src, useCors) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (useCors) img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  async function syncThemeToArtwork(artUrl) {
    if (!artUrl || artUrl === currentArtUrl) return;
    currentArtUrl = artUrl;
    if (paletteCache.has(artUrl)) {
      applyPalette(paletteCache.get(artUrl));
      return;
    }
    try {
      const img = await loadImg(artUrl, true);
      const pal = extractPaletteFromImage(img);
      paletteCache.set(artUrl, pal);
      applyPalette(pal);
      return;
    } catch (_) {}

    if (chrome && chrome.runtime && chrome.runtime.sendMessage) {
      try {
        const res = await chrome.runtime.sendMessage({ type: "JAMMER_FETCH_IMAGE", url: artUrl });
        if (res && res.ok && res.dataUrl) {
          const img = await loadImg(res.dataUrl, false);
          const pal = extractPaletteFromImage(img);
          paletteCache.set(artUrl, pal);
          applyPalette(pal);
        }
      } catch (_) {}
    }
  }

  // ========== LRCLIB LYRICS ==========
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
    if (lyricsCache.has(key)) return lyricsCache.get(key);

    const cleanTitle = (state.title || "")
      .replace(/\([^)]*(official|video|audio|lyric|lyrics|remaster|feat|ft\.)[^)]*\)/gi, "")
      .replace(/\[[^\]]*\]/g, "")
      .trim();
    const cleanArtist = (state.artist || "").split(/,|&|feat\.|ft\./i)[0].trim();

    let record = null;
    try {
      const qs = new URLSearchParams({
        track_name: cleanTitle || state.title,
        artist_name: cleanArtist || state.artist || ""
      });
      if (state.duration > 10) qs.set("duration", String(Math.round(state.duration)));
      const res = await fetch(`https://lrclib.net/api/get?${qs.toString()}`);
      if (res.ok) record = await res.json();
    } catch (_) {}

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
      const lines = record.plainLyrics.split(/\r?\n/).map((t) => t.trim()).filter(Boolean).map((text) => ({ time: null, text }));
      if (lines.length) result = { synced: false, lines };
    }

    lyricsCache.set(key, result);
    return result;
  }

  function renderIntoContainer(container, clsName, lines, synced, statusMsg) {
    container.innerHTML = "";
    if (!lines || !lines.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.innerHTML = `<div>${statusMsg || "No lyrics found."}</div>`;
      const btn = document.createElement("button");
      btn.className = "retry-btn";
      btn.textContent = "Retry Lyrics";
      btn.addEventListener("click", () => {
        lyricsCache.delete(currentTrackKey);
        currentTrackKey = "";
        tick();
      });
      empty.appendChild(btn);
      container.appendChild(empty);
      return;
    }

    lines.forEach((item, idx) => {
      const el = document.createElement("div");
      el.className = clsName;
      el.dataset.idx = String(idx);
      const span = document.createElement("span");
      span.textContent = item.text;
      el.appendChild(span);

      if (synced && item.time !== null) {
        el.title = `Jump to ${fmtTime(item.time)}`;
        el.addEventListener("click", () => sync.controlSeek(item.time));
      } else {
        el.style.color = "inherit";
      }
      container.appendChild(el);
    });
  }

  async function loadTrackLyrics(state) {
    $("studyLyricsStatus").textContent = "LOADING...";
    renderIntoContainer($("lyricsScroll"), "line", [], false, `Searching lyrics for "${state.title}"...`);
    renderIntoContainer($("studyLyricsScroll"), "s-line", [], false, `Searching lyrics for "${state.title}"...`);
    renderIntoContainer($("deckLyricsScroll"), "d-line", [], false, `Searching lyrics for "${state.title}"...`);

    const data = await fetchLyrics(state);
    if (`${state.title}::${state.artist}` !== currentTrackKey) return;
    parsedLines = data.lines;
    isSynced = data.synced;
    activeIndex = -1;
    $("studyLyricsStatus").textContent = isSynced ? "SYNCED" : (parsedLines.length ? "PLAIN" : "NOT FOUND");

    renderIntoContainer($("lyricsScroll"), "line", parsedLines, isSynced, `Couldn't find lyrics for "${state.title}".`);
    renderIntoContainer($("studyLyricsScroll"), "s-line", parsedLines, isSynced, `Couldn't find lyrics for "${state.title}".`);
    renderIntoContainer($("deckLyricsScroll"), "d-line", parsedLines, isSynced, `Couldn't find lyrics for "${state.title}".`);
  }

  function tick() {
    if (!isOpen) return;

    // Update Jam Room info in Study Tile 5
    const pub = sync.getPublicState();
    $("sJamCode").textContent = pub.roomCode || "Solo";
    $("sJamRole").textContent = pub.roomCode ? (pub.role === "host" ? "Host" : (pub.isController ? "Collab" : "Listener")) : "Solo";
    $("sJamMembers").textContent = String(Math.max(1, Object.keys(pub.members || {}).length));

    const state = adapter.getState();
    if (!state) {
      $("trackTitle").textContent = "No track playing";
      $("trackArtist").textContent = "Play a song on Spotify or YouTube Music";
      $("ambTitle").textContent = "No track playing";
      $("ambArtist").textContent = "Play a song on Spotify or YouTube Music";
      $("studyTitle").textContent = "No track playing";
      $("studyArtist").textContent = "Play a track to sync";
      $("studyPlayBadge").textContent = "● IDLE";
      $("ttDisc").classList.remove("spinning");
      $("ttArm").classList.remove("engaged");
      $("deckPowerBtn").classList.remove("on");
      $("deckPowerBtn").textContent = "Off";
      if (currentTheme === "deck") refreshDeckQueue(false);
      return;
    }

    $("trackTitle").textContent = state.title;
    $("trackArtist").textContent = state.artist || "";
    $("ambTitle").textContent = state.title;
    $("ambArtist").textContent = state.artist || "";
    $("studyTitle").textContent = state.title;
    $("studyArtist").textContent = state.artist || "";
    $("studyPlayBadge").textContent = state.isPlaying ? "● NOW PLAYING" : "❚❚ PAUSED";

    const playSymbol = state.isPlaying ? "❚❚" : "▶";
    $("lPlayBtn").textContent = playSymbol;
    $("ambPlayBtn").textContent = playSymbol;
    $("sPlayBtn").textContent = playSymbol;
    $("deckPlayBtn").textContent = playSymbol;
    $("deckTitle").textContent = state.title;
    $("deckArtist").textContent = state.artist || "";
    $("ttDisc").classList.toggle("spinning", Boolean(state.isPlaying));
    $("ttArm").classList.toggle("engaged", Boolean(state.isPlaying));
    $("deckPowerBtn").classList.toggle("on", Boolean(state.isPlaying));
    $("deckPowerBtn").textContent = state.isPlaying ? "On" : "Off";

    if (state.artwork) {
      ["coverMini", "ambientArt", "studyCover", "ttLabelImg", "deckMainArt"].forEach((id) => {
        if ($(id).src !== state.artwork) $(id).src = state.artwork;
      });
      syncThemeToArtwork(state.artwork);
    }

    lastDuration = state.duration || 0;
    const ratio = lastDuration > 0 ? Math.max(0, Math.min(1, state.position / lastDuration)) : 0;
    const pct = ratio * 100;
    $("lScrubFill").style.width = `${pct}%`;
    $("ambScrubFill").style.width = `${pct}%`;
    $("lCurTime").textContent = fmtTime(state.position);
    $("lDurTime").textContent = fmtTime(lastDuration);
    $("ambCurTime").textContent = fmtTime(state.position);
    $("studyCurTime").textContent = fmtTime(state.position);
    const rem = Math.max(0, lastDuration - state.position);
    $("ambRemTime").textContent = `-${fmtTime(rem)}`;
    $("studyRemTime").textContent = `-${fmtTime(rem)}`;
    $("deckCurTime").textContent = fmtTime(state.position);
    $("deckDurTime").textContent = fmtTime(lastDuration);
    const dBars = deckSpecEl.children;
    const dPlayed = Math.round(ratio * dBars.length);
    for (let i = 0; i < dBars.length; i++) { dBars[i].classList.toggle("played", i < dPlayed); }
    if (currentTheme === "deck") refreshDeckQueue(false);

    // Update waveform bars
    const bars = waveEl.children;
    const playedCount = Math.round(ratio * bars.length);
    for (let i = 0; i < bars.length; i++) {
      bars[i].classList.toggle("played", i < playedCount);
    }

    const key = `${state.title}::${state.artist}`;
    if (key !== currentTrackKey) {
      currentTrackKey = key;
      loadTrackLyrics(state);
      if (currentTheme === "deck") refreshDeckQueue(true);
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
        const updateActive = (box, cls) => {
          if (activeIndex >= 0) {
            const prev = box.querySelector(`.${cls}[data-idx="${activeIndex}"]`);
            if (prev) prev.classList.remove("active");
          }
          if (idx >= 0) {
            const curEl = box.querySelector(`.${cls}[data-idx="${idx}"]`);
            if (curEl) {
              curEl.classList.add("active");
              curEl.scrollIntoView({ behavior: "smooth", block: "center" });
            }
          }
        };
        updateActive($("lyricsScroll"), "line");
        updateActive($("studyLyricsScroll"), "s-line");
        updateActive($("deckLyricsScroll"), "d-line");
        activeIndex = idx;
      }
    }
  }

  function open() {
    isOpen = true;
    host.style.display = "block";
    applyStageAttrs();
    updateCapsulaClock();
    tick();
    if (currentTheme === "deck") refreshDeckQueue(true);
    if (!tickTimer) tickTimer = setInterval(tick, 280);
    if (!clockTimer) clockTimer = setInterval(updateCapsulaClock, 1000);
  }

  function close() {
    isOpen = false;
    host.style.display = "none";
    if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
    if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
  }

  function toggle() {
    if (isOpen) close();
    else open();
  }


  // Keep album palette synced globally (for the Jammer floating widget) even when Stage is closed
  setInterval(() => {
    try {
      const st = adapter.getState();
      if (st && st.artwork && st.artwork !== currentArtUrl) {
        syncThemeToArtwork(st.artwork);
      }
    } catch (_) {}
  }, 1500);

  return { open, close, toggle, isOpen: () => isOpen };
})();
