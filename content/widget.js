(() => {
  if (document.getElementById("jammer-root")) return;
  const sync = window.JAMMER_SYNC;
  const adapter = window.JAMMER_ADAPTER;

  const host = document.createElement("div");
  host.id = "jammer-root";
  host.style.cssText = "position:fixed;bottom:92px;right:20px;z-index:2147483647;";
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });

  shadow.innerHTML = `
    <style>
      * { box-sizing: border-box; font-family: "JetBrains Mono", "Consolas", monospace; }

      /* Theme 1: Idle / Lobby (Monochrome Brutalist) */
      .dock {
        --bg: #0d0d0f;
        --header-bg: #151519;
        --surface: #16161b;
        --border: #e4e4e7;
        --shadow: #e4e4e7;
        --accent: #e4e4e7;
        --accent-fg: #09090b;
        --muted: #9a9aa8;
        --sub-border: #2c2c35;

        width: 296px;
        background: var(--bg);
        color: #f4f4f5;
        border: 2px solid var(--border);
        box-shadow: 5px 5px 0 var(--shadow);
        user-select: none;
        transition: border-color 0.2s ease, box-shadow 0.2s ease, background 0.2s ease;
      }

      /* Theme 2: Controller (Host or Collab Controller — Electric Lime) */
      .dock[data-theme="controller"] {
        --bg: #0c0e0a;
        --header-bg: #161b10;
        --surface: #13180f;
        --border: #c6ff33;
        --shadow: #c6ff33;
        --accent: #c6ff33;
        --accent-fg: #080a05;
        --muted: #a6b88a;
        --sub-border: #2c381c;
      }

      /* Theme 3: Member / Listener (Guest in Host-Only Mode — Cyber Cyan) */
      .dock[data-theme="member"] {
        --bg: #080d14;
        --header-bg: #0f1b28;
        --surface: #0d1622;
        --border: #00e5ff;
        --shadow: #00e5ff;
        --accent: #00e5ff;
        --accent-fg: #041017;
        --muted: #84b4c4;
        --sub-border: #193244;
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
        background: var(--accent);
        color: var(--accent-fg);
        text-transform: uppercase;
        letter-spacing: 0.06em;
        display: none;
      }
      .dock[data-theme="controller"] .role-pill,
      .dock[data-theme="member"] .role-pill {
        display: inline-block;
      }

      .min-btn {
        background: transparent;
        border: 1px solid var(--sub-border);
        color: #fff;
        width: 22px;
        height: 22px;
        cursor: pointer;
        font-weight: 700;
        line-height: 1;
      }
      .min-btn:hover { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }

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
        padding: 7px 9px;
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
      .chip.ctrl {
        border-color: #c6ff33;
        color: #c6ff33;
      }
      .chip.mem {
        border-color: #00e5ff;
        color: #7ceeff;
      }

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
          <span class="badge">${adapter.platform === "spotify" ? "SP" : "YTM"}</span>
          <span class="role-pill" id="rolePill">CONTROLLER</span>
        </div>
        <button class="min-btn" id="minBtn" title="Minimize">–</button>
      </div>

      <div class="body">
        <div id="lobbyView">
          <div style="display:flex;flex-direction:column;gap:8px;">
            <input id="nickInput" placeholder="Your name (e.g. Encore)" maxlength="20" />
            <button class="btn" id="createBtn">Create Jam Room</button>
            <div class="row">
              <input id="codeInput" placeholder="ROOM CODE" maxlength="8" style="text-transform:uppercase;" />
              <button class="btn sec" id="joinBtn" style="flex:0 0 72px;">Join</button>
            </div>
          </div>
        </div>

        <div id="roomView" style="display:none;flex-direction:column;gap:8px;">
          <div class="room-bar">
            <span class="code" id="roomCodeText">------</span>
            <button class="tiny-btn" id="copyBtn">COPY</button>
          </div>

          <div class="mode-row">
            <span>Control Mode:</span>
            <button class="tiny-btn" id="modeBtn">HOST ONLY</button>
          </div>

          <div class="meta" id="nowSyncing">Waiting for track...</div>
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

  $("minBtn").addEventListener("click", () => {
    dock.classList.toggle("collapsed");
    $("minBtn").textContent = dock.classList.contains("collapsed") ? "+" : "–";
  });

  let dragging = false, offsetX = 0, offsetY = 0;
  $("dragHandle").addEventListener("mousedown", (e) => {
    if (e.target.id === "minBtn") return;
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

  $("modeBtn").addEventListener("click", () => {
    const st = sync.getPublicState();
    if (st.role !== "host") return;
    const next = st.mode === "host" ? "collab" : "host";
    sync.setMode(next);
  });

  $("leaveBtn").addEventListener("click", () => {
    sync.leaveRoom();
    $("statusText").textContent = "Left room";
  });

  $("dismissAlert").addEventListener("click", () => {
    $("unavailBox").classList.remove("show");
  });

  sync.onUpdate((event, payload) => {
    if (event === "status") {
      $("statusText").textContent = payload;
      return;
    }

    if (event === "syncMeta") {
      $("playStateTag").textContent = payload.isPlaying ? "▶ PLAYING" : "❚❚ PAUSED";
      const absD = Math.abs(payload.drift || 0);
      $("driftTag").textContent = absD < 0.3 ? "SYNC: LOCKED" : `DRIFT: ${absD.toFixed(1)}s`;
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

      // Switch dynamic theme based on Controller vs Member vs Idle
      if (!inRoom) {
        dock.setAttribute("data-theme", "idle");
        $("themeLabel").textContent = "LOBBY";
      } else if (payload.isController) {
        dock.setAttribute("data-theme", "controller");
        $("rolePill").textContent = payload.role === "host" ? "★ HOST" : "⚡ CTRL";
        $("themeLabel").textContent = "CONTROLLER THEME";
      } else {
        dock.setAttribute("data-theme", "member");
        $("rolePill").textContent = "🎧 LISTENER";
        $("themeLabel").textContent = "MEMBER THEME";
      }

      if (inRoom) {
        $("roomCodeText").textContent = payload.roomCode;
        $("modeBtn").textContent = payload.mode === "collab" ? "COLLAB" : "HOST ONLY";
        $("modeBtn").style.opacity = payload.role === "host" ? "1" : "0.65";
        $("modeBtn").title = payload.role === "host" ? "Click to switch mode" : "Only host can switch mode";

        if (payload.track && payload.track.title) {
          $("nowSyncing").textContent = `♪ ${payload.track.title} — ${payload.track.artist || ""}`;
          $("playStateTag").textContent = payload.playback?.isPlaying ? "▶ PLAYING" : "❚❚ PAUSED";
        } else {
          $("nowSyncing").textContent = "Waiting for controller to start a song...";
          $("playStateTag").textContent = "IDLE";
        }

        const memEl = $("memberList");
        memEl.innerHTML = "";
        Object.values(payload.members || {}).forEach((m) => {
          const isCtrl = m.role === "host" || payload.mode === "collab";
          const chip = document.createElement("span");
          chip.className = `chip ${isCtrl ? "ctrl" : "mem"}`;
          chip.textContent = `${isCtrl ? "★ " : ""}${m.name} (${m.platform === "spotify" ? "SP" : "YTM"})`;
          memEl.appendChild(chip);
        });
      }
    }
  });
})();
