(() => {
  if (document.getElementById("jammer-root")) return;
  const sync = window.JAMMER_SYNC;
  const adapter = window.JAMMER_ADAPTER;
  const lyrics = window.JAMMER_LYRICS;

  const host = document.createElement("div");
  host.id = "jammer-root";
  host.style.cssText = "position:fixed;bottom:92px;right:20px;z-index:2147483647;";
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });

  shadow.innerHTML = `
    <style>
      * { box-sizing: border-box; font-family: "JetBrains Mono", "Consolas", monospace; }

      .dock {
        /* Album-synced interior colors (updated dynamically via jammer-palette) */
        --bg: #0d0d0f;
        --header-bg: #151519;
        --surface: #16161b;
        --accent: #e4e4e7;
        --accent-fg: #09090b;
        --muted: #a4a4b2;
        --sub-border: #2c2c35;

        /* Role-specific border & shadow */
        --border: var(--accent);
        --shadow: var(--accent);
        --role-bg: var(--accent);
        --role-fg: var(--accent-fg);

        width: 312px;
        background: var(--bg);
        color: #f4f4f5;
        border: 2.5px solid var(--border);
        box-shadow: 5px 5px 0 var(--shadow);
        user-select: none;
        transition: border-color 0.25s ease, box-shadow 0.25s ease, background 0.35s ease;
      }

      /* Host / Controller: Distinct Electric Lime Border & Role Pill (Album-Synced Interior!) */
      .dock[data-theme="controller"] {
        --border: #c6ff33;
        --shadow: #c6ff33;
        --role-bg: #c6ff33;
        --role-fg: #080a05;
      }

      /* Listener / Member: Distinct Cyber Cyan Border & Role Pill (Album-Synced Interior!) */
      .dock[data-theme="member"] {
        --border: #00e5ff;
        --shadow: #00e5ff;
        --role-bg: #00e5ff;
        --role-fg: #041017;
      }

      .dock.collapsed { width: auto; }

      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 10px;
        background: var(--header-bg);
        border-bottom: 2px solid var(--sub-border);
        cursor: grab;
        gap: 6px;
      }
      .header:active { cursor: grabbing; }
      .brand {
        display: flex;
        align-items: center;
        gap: 6px;
        font-weight: 800;
        font-size: 12px;
        letter-spacing: 0.08em;
      }
      .dot {
        width: 8px;
        height: 8px;
        background: #555;
        display: inline-block;
      }
      .dot.live { background: var(--accent); box-shadow: 0 0 8px var(--accent); }
      .badge {
        font-size: 9px;
        padding: 2px 5px;
        background: var(--surface);
        border: 1px solid var(--sub-border);
        color: var(--accent);
        text-transform: uppercase;
      }
      .role-pill {
        font-size: 9px;
        font-weight: 900;
        padding: 2px 6px;
        background: var(--role-bg);
        color: var(--role-fg);
        text-transform: uppercase;
        letter-spacing: 0.06em;
        display: none;
      }
      .dock[data-theme="controller"] .role-pill,
      .dock[data-theme="member"] .role-pill {
        display: inline-block;
      }

      .hdr-btns {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .icon-btn {
        background: transparent;
        border: 1px solid var(--sub-border);
        color: #fff;
        height: 22px;
        padding: 0 6px;
        cursor: pointer;
        font-size: 10px;
        font-weight: 800;
        line-height: 1;
      }
      .icon-btn:hover { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }
      .min-btn { width: 22px; padding: 0; }

      .body { padding: 12px; display: flex; flex-direction: column; gap: 10px; }
      .dock.collapsed .body { display: none; }

      input {
        width: 100%;
        background: var(--surface);
        border: 1px solid var(--sub-border);
        color: #fff;
        padding: 7px 8px;
        font-size: 12px;
        outline: none;
        user-select: text;
      }
      input:focus { border-color: var(--accent); }

      .row { display: flex; gap: 6px; }
      button.btn {
        flex: 1;
        background: var(--accent);
        color: var(--accent-fg);
        border: 2px solid var(--accent);
        padding: 7px 8px;
        font-size: 11px;
        font-weight: 800;
        text-transform: uppercase;
        cursor: pointer;
      }
      button.btn:hover { filter: brightness(1.08); }
      button.btn.sec {
        background: var(--surface);
        color: #fff;
        border: 1px solid var(--sub-border);
      }
      button.btn.sec:hover { border-color: var(--accent); color: var(--accent); }
      button.btn.danger {
        background: #2a1215;
        color: #ff6b7a;
        border: 1px solid #ff4d5e;
      }

      .room-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        background: var(--surface);
        border: 1px solid var(--sub-border);
        padding: 6px 9px;
      }
      .code { font-size: 15px; font-weight: 900; letter-spacing: 0.14em; color: var(--accent); }
      .tiny-btn {
        background: var(--header-bg);
        color: #fff;
        border: 1px solid var(--sub-border);
        font-size: 10px;
        padding: 3px 6px;
        cursor: pointer;
      }
      .tiny-btn:hover { border-color: var(--accent); color: var(--accent); }
      .tiny-btn.active {
        border-color: var(--accent);
        color: var(--accent);
        font-weight: 800;
      }

      .meta {
        font-size: 11px;
        color: #e4e4ec;
        background: var(--surface);
        border-left: 3px solid var(--accent);
        padding: 6px 8px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .progress-wrap {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .progress-bar {
        width: 100%;
        height: 8px;
        background: var(--surface);
        border: 1px solid var(--sub-border);
        cursor: pointer;
        position: relative;
        overflow: hidden;
      }
      .progress-bar.locked { cursor: not-allowed; opacity: 0.75; }
      .progress-fill {
        height: 100%;
        width: 0%;
        background: var(--accent);
        transition: width 0.25s linear;
      }
      .time-row {
        display: flex;
        justify-content: space-between;
        font-size: 10px;
        color: var(--muted);
      }

      .controls {
        display: grid;
        grid-template-columns: repeat(5, 1fr);
        gap: 5px;
      }
      .ctrl-btn {
        background: var(--surface);
        color: #fff;
        border: 1px solid var(--sub-border);
        padding: 6px 0;
        font-size: 11px;
        font-weight: 800;
        cursor: pointer;
        text-align: center;
      }
      .ctrl-btn.primary {
        background: var(--accent);
        color: var(--accent-fg);
        border-color: var(--accent);
      }
      .ctrl-btn:hover:not(:disabled) {
        border-color: var(--accent);
        color: var(--accent);
      }
      .ctrl-btn.primary:hover:not(:disabled) {
        color: var(--accent-fg);
        filter: brightness(1.08);
      }
      .ctrl-btn:disabled {
        opacity: 0.35;
        cursor: not-allowed;
      }

      .telemetry {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 10px;
        color: var(--muted);
        background: var(--surface);
        border: 1px solid var(--sub-border);
        padding: 4px 8px;
      }
      .state-tag { font-weight: 800; color: var(--accent); }

      .mode-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 11px;
        gap: 6px;
      }
      .members {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .chip {
        font-size: 10px;
        padding: 2px 6px;
        background: var(--surface);
        border: 1px solid var(--sub-border);
        color: #d4d4dc;
      }
      .chip.ctrl { border-color: #c6ff33; color: #c6ff33; }
      .chip.mem { border-color: #00e5ff; color: #7ceeff; }

      .status {
        font-size: 10px;
        color: var(--muted);
        min-height: 14px;
      }

      .alert {
        background: #241315;
        border: 1px solid #ff4d5e;
        padding: 8px;
        display: none;
        flex-direction: column;
        gap: 6px;
      }
      .alert.show { display: flex; }
      .alert-title { font-size: 11px; font-weight: 800; color: #ff7a88; }
      .pick-item {
        background: #16161c;
        border: 1px solid #3a3a45;
        padding: 5px 7px;
        font-size: 10px;
        color: #fff;
        text-align: left;
        cursor: pointer;
      }
      .pick-item:hover { border-color: var(--accent); color: var(--accent); }

      .ad-pill {
        font-size: 9px;
        color: var(--muted);
        display: flex;
        justify-content: space-between;
        border-top: 1px solid var(--sub-border);
        padding-top: 6px;
      }
    </style>

    <div class="dock" id="dock" data-theme="idle">
      <div class="header" id="dragHandle">
        <div class="brand">
          <span class="dot" id="liveDot"></span>
          <span>JAMMER</span>
          <span class="badge">${adapter.platform === "spotify" ? "SP" : (adapter.platform === "youtube" ? "YT" : "YTM")}</span>
          <span class="role-pill" id="rolePill">HOST</span>
        </div>
        <div class="hdr-btns">
          <button class="icon-btn" id="lyricsBtn" title="Open Study Mode & Lyrical Stage (Alt+L)">♪ STUDY</button>
          <button class="icon-btn min-btn" id="minBtn" title="Hide completely (Click Jammer icon or Alt+J to reopen)">–</button>
        </div>
      </div>

      <div class="body">
        <div id="lobbyView">
          <div style="display:flex;flex-direction:column;gap:8px;">
            <input id="nickInput" placeholder="Your name (e.g. Encore)" maxlength="20" autocomplete="off" />
            <button class="btn" id="createBtn">Create Jam Room</button>
            <div class="row">
              <input id="codeInput" placeholder="ROOM CODE" maxlength="8" style="text-transform:uppercase;" autocomplete="off" />
              <button class="btn sec" id="joinBtn" style="flex:0 0 72px;">Join</button>
            </div>
          </div>
        </div>

        <div id="roomView" style="display:none;flex-direction:column;gap:8px;">
          <div class="room-bar">
            <span class="code" id="roomCodeText">------</span>
            <div style="display:flex;gap:4px;">
              <button class="tiny-btn" id="resyncBtn" title="Snap to room track & time now">⟳ SYNC</button>
              <button class="tiny-btn" id="copyBtn">COPY</button>
            </div>
          </div>

          <div class="mode-row">
            <button class="tiny-btn active" id="autoSyncBtn" title="Toggle 10-second automatic sync">AUTO: 10s</button>
            <button class="tiny-btn" id="modeBtn">HOST ONLY</button>
          </div>

          <div class="meta" id="nowSyncing">Waiting for track...</div>

          <div class="progress-wrap">
            <div class="progress-bar" id="progressBar" title="Click to seek (Controllers)">
              <div class="progress-fill" id="progressFill"></div>
            </div>
            <div class="time-row">
              <span id="curTime">0:00</span>
              <span id="durTime">0:00</span>
            </div>
          </div>

          <div class="controls">
            <button class="ctrl-btn" id="prevBtn" title="Previous track">⏮</button>
            <button class="ctrl-btn" id="back10Btn" title="Back 10s">-10s</button>
            <button class="ctrl-btn primary" id="playPauseBtn" title="Play / Pause">▶</button>
            <button class="ctrl-btn" id="fwd10Btn" title="Forward 10s">+10s</button>
            <button class="ctrl-btn" id="nextBtn" title="Next track">⏭</button>
          </div>

          <div class="telemetry">
            <span class="state-tag" id="playStateTag">IDLE</span>
            <span id="driftTag">SYNC: LOCKED</span>
          </div>

          <div class="members" id="memberList"></div>

          <div class="alert" id="unavailBox">
            <div class="alert-title" id="unavailTitle">Track not found</div>
            <div id="unavailPicks" style="display:flex;flex-direction:column;gap:4px;"></div>
            <button class="tiny-btn" id="dismissAlert">Dismiss</button>
          </div>

          <button class="btn danger" id="leaveBtn">Leave Room</button>
        </div>

        <div class="status" id="statusText">Ready</div>
        <div class="ad-pill">
          <span>AD-BLOCK: LOCKED ON</span>
          <span id="themeLabel">LOBBY</span>
        </div>
      </div>
    </div>
  `;

  const $ = (id) => shadow.getElementById(id);
  const dock = $("dock");

  // Sync widget interior colors with the live album cover palette
  function applyAlbumPaletteToDock(pal) {
    if (!pal || !pal.dom || !pal.vib || !pal.dark) return;
    const mix = (a, b, t) => [
      Math.round(a[0] + (b[0] - a[0]) * t),
      Math.round(a[1] + (b[1] - a[1]) * t),
      Math.round(a[2] + (b[2] - a[2]) * t)
    ];
    const bg = pal.dark;
    const hdr = mix(pal.dom, [14, 14, 18], 0.72);
    const surf = mix(pal.dom, [16, 16, 22], 0.78);
    const sub = mix(pal.vib, [40, 40, 50], 0.65);
    const muted = mix(pal.vib, [215, 215, 225], 0.58);

    dock.style.setProperty("--bg", `rgb(${bg.join(",")})`);
    dock.style.setProperty("--header-bg", `rgb(${hdr.join(",")})`);
    dock.style.setProperty("--surface", `rgb(${surf.join(",")})`);
    dock.style.setProperty("--accent", `rgb(${pal.vib.join(",")})`);
    dock.style.setProperty("--accent-fg", pal.onVib || "#09090b");
    dock.style.setProperty("--sub-border", `rgb(${sub.join(",")})`);
    dock.style.setProperty("--muted", `rgb(${muted.join(",")})`);
  }

  window.addEventListener("jammer-palette", (e) => {
    if (e && e.detail) applyAlbumPaletteToDock(e.detail);
  });
  if (window.__JAMMER_PALETTE) {
    applyAlbumPaletteToDock(window.__JAMMER_PALETTE);
  }

  let lastDuration = 0;

  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const s = Math.floor(sec);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? "0" : ""}${r}`;
  }

  ["keydown", "keypress", "keyup"].forEach((evtName) => {
    shadow.addEventListener(evtName, (e) => {
      const tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") {
        e.stopPropagation();
      }
    });
  });

  if (chrome && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(["jammerNick"], (res) => {
      if (res && res.jammerNick && !$("nickInput").value) {
        $("nickInput").value = res.jammerNick;
      }
    });
  }

  $("codeInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("joinBtn").click();
  });

  $("lyricsBtn").addEventListener("click", () => {
    if (lyrics) lyrics.toggle();
  });

  let dockHidden = false;
  function setDockHidden(hidden, persist = true) {
    dockHidden = Boolean(hidden);
    host.style.display = dockHidden ? "none" : "block";
    if (persist && chrome && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ jammerDockHidden: dockHidden });
    }
  }

  // Restore hidden preference
  if (chrome && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(["jammerDockHidden"], (res) => {
      if (res && res.jammerDockHidden === true) {
        setDockHidden(true, false);
      }
    });
  }

  // Complete minimize: hides the entire dock with zero pill left on screen
  $("minBtn").addEventListener("click", () => {
    setDockHidden(true, true);
  });

  // Reopen/toggle via Jammer toolbar icon click
  if (chrome && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === "JAMMER_TOGGLE_DOCK") {
        setDockHidden(!dockHidden, true);
      }
    });
  }

  // Reopen/toggle via keyboard shortcut Alt + J
  window.addEventListener("keydown", (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "j") {
      e.preventDefault();
      setDockHidden(!dockHidden, true);
    }
  });

  let dragging = false, offsetX = 0, offsetY = 0;
  $("dragHandle").addEventListener("mousedown", (e) => {
    if (e.target.id === "minBtn" || e.target.id === "lyricsBtn") return;
    dragging = true;
    const rect = host.getBoundingClientRect();
    offsetX = e.clientX - rect.left;
    offsetY = e.clientY - rect.top;
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    host.style.right = "auto";
    host.style.bottom = "auto";
    host.style.left = `${Math.max(6, Math.min(window.innerWidth - 60, e.clientX - offsetX))}px`;
    host.style.top = `${Math.max(6, Math.min(window.innerHeight - 40, e.clientY - offsetY))}px`;
  });
  window.addEventListener("mouseup", () => { dragging = false; });

  $("createBtn").addEventListener("click", async () => {
    $("statusText").textContent = "Calibrating clock & creating...";
    try {
      await sync.createRoom($("nickInput").value || "Host");
      $("statusText").textContent = "Room live!";
    } catch (err) {
      $("statusText").textContent = err.message;
    }
  });

  $("joinBtn").addEventListener("click", async () => {
    $("statusText").textContent = "Calibrating clock & joining...";
    try {
      await sync.joinRoom($("codeInput").value, $("nickInput").value || "Guest");
      $("statusText").textContent = "Connected!";
    } catch (err) {
      $("statusText").textContent = err.message;
    }
  });

  $("copyBtn").addEventListener("click", () => {
    const code = $("roomCodeText").textContent;
    navigator.clipboard.writeText(code).then(() => {
      $("copyBtn").textContent = "COPIED";
      setTimeout(() => ($("copyBtn").textContent = "COPY"), 1200);
    });
  });

  $("resyncBtn").addEventListener("click", () => sync.forceResync());

  $("autoSyncBtn").addEventListener("click", () => {
    const st = sync.getPublicState();
    sync.setAutoSync(!st.autoSyncEnabled);
  });

  $("modeBtn").addEventListener("click", () => {
    const st = sync.getPublicState();
    if (st.role !== "host") return;
    sync.setMode(st.mode === "host" ? "collab" : "host");
  });

  $("prevBtn").addEventListener("click", () => sync.controlPrev());
  $("back10Btn").addEventListener("click", () => sync.controlNudge(-10));
  $("playPauseBtn").addEventListener("click", () => sync.controlTogglePlay());
  $("fwd10Btn").addEventListener("click", () => sync.controlNudge(10));
  $("nextBtn").addEventListener("click", () => sync.controlNext());

  $("progressBar").addEventListener("click", (e) => {
    const st = sync.getPublicState();
    if (!st.isController || !lastDuration) return;
    const rect = $("progressBar").getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    sync.controlSeek(ratio * lastDuration);
  });

  $("leaveBtn").addEventListener("click", () => {
    sync.leaveRoom();
    $("statusText").textContent = "Left room";
  });

  $("dismissAlert").addEventListener("click", () => {
    $("unavailBox").classList.remove("show");
  });

  function setControlsEnabled(enabled) {
    ["prevBtn", "back10Btn", "playPauseBtn", "fwd10Btn", "nextBtn"].forEach((id) => {
      $(id).disabled = !enabled;
    });
    $("progressBar").classList.toggle("locked", !enabled);
  }

  function updateAutoSyncPill(enabled, leftSec) {
    const btn = $("autoSyncBtn");
    btn.classList.toggle("active", Boolean(enabled));
    btn.textContent = enabled ? `AUTO: ${leftSec || 10}s` : "AUTO: OFF";
  }

  sync.onUpdate((event, payload) => {
    if (event === "status") {
      $("statusText").textContent = payload;
      return;
    }

    if (event === "progress") {
      lastDuration = payload.duration || 0;
      const pct = lastDuration > 0 ? Math.max(0, Math.min(100, (payload.position / lastDuration) * 100)) : 0;
      $("progressFill").style.width = `${pct}%`;
      $("curTime").textContent = fmtTime(payload.position);
      $("durTime").textContent = fmtTime(lastDuration);
      $("playPauseBtn").textContent = payload.isPlaying ? "❚❚" : "▶";
      $("playStateTag").textContent = payload.isPlaying ? "▶ PLAYING" : "❚❚ PAUSED";

      const absD = Math.abs(payload.drift || 0);
      $("driftTag").textContent = absD < 0.35 ? "SYNC: LOCKED" : `DRIFT: ${absD.toFixed(1)}s`;
      updateAutoSyncPill(payload.autoSyncEnabled, payload.autoSyncLeftSec);
      return;
    }

    if (event === "unavailable") {
      const box = $("unavailBox");
      if (!payload) {
        box.classList.remove("show");
        return;
      }
      $("unavailTitle").textContent = `"${payload.target.title}" not found on ${payload.platform} (paused)`;
      const picksEl = $("unavailPicks");
      picksEl.innerHTML = "";
      if (payload.top3 && payload.top3.length) {
        payload.top3.forEach((cand) => {
          const btn = document.createElement("button");
          btn.className = "pick-item";
          btn.textContent = `${cand.title} — ${cand.artist || "Unknown"} (${cand.score}%)`;
          btn.addEventListener("click", () => sync.pickAlternative(cand));
          picksEl.appendChild(btn);
        });
      } else {
        const p = document.createElement("div");
        p.style.cssText = "font-size:10px;color:#ccc;";
        p.textContent = "No close matches found on this platform.";
        picksEl.appendChild(p);
      }
      box.classList.add("show");
      return;
    }

    if (event === "state") {
      const inRoom = Boolean(payload.roomCode);
      $("liveDot").classList.toggle("live", inRoom);
      $("lobbyView").style.display = inRoom ? "none" : "block";
      $("roomView").style.display = inRoom ? "flex" : "none";

      if (!inRoom) {
        dock.setAttribute("data-theme", "idle");
        $("themeLabel").textContent = "LOBBY";
      } else if (payload.isController) {
        dock.setAttribute("data-theme", "controller");
        $("rolePill").textContent = payload.role === "host" ? "★ HOST" : "⚡ CTRL";
        $("themeLabel").textContent = "ALBUM · HOST";
      } else {
        dock.setAttribute("data-theme", "member");
        $("rolePill").textContent = "🎧 LISTENER";
        $("themeLabel").textContent = "ALBUM · LISTENER";
      }

      if (inRoom) {
        setControlsEnabled(payload.isController);
        updateAutoSyncPill(payload.autoSyncEnabled, 10);
        $("roomCodeText").textContent = payload.roomCode;
        $("modeBtn").textContent = payload.mode === "collab" ? "COLLAB" : "HOST ONLY";
        $("modeBtn").style.opacity = payload.role === "host" ? "1" : "0.65";
        $("modeBtn").title = payload.role === "host" ? "Click to switch mode" : "Only host can switch mode";

        if (payload.track && payload.track.title) {
          $("nowSyncing").textContent = `♪ ${payload.track.title} — ${payload.track.artist || ""}`;
          $("playStateTag").textContent = payload.playback?.isPlaying ? "▶ PLAYING" : "❚❚ PAUSED";
          $("playPauseBtn").textContent = payload.playback?.isPlaying ? "❚❚" : "▶";
        } else {
          $("nowSyncing").textContent = "Waiting for controller to start a song...";
          $("playStateTag").textContent = "IDLE";
        }

        const memEl = $("memberList");
        memEl.innerHTML = "";
        Object.values(payload.members || {}).forEach((m) => {
          if (!m || !m.name) return;
          const isCtrl = m.role === "host" || payload.mode === "collab";
          const chip = document.createElement("span");
          chip.className = `chip ${isCtrl ? "ctrl" : "mem"}`;
          chip.textContent = `${isCtrl ? "★ " : ""}${m.name} (${m.platform === "spotify" ? "SP" : (m.platform === "youtube" ? "YT" : "YTM")})`;
          memEl.appendChild(chip);
        });
      }
    }
  });
})();
