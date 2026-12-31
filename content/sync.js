window.JAMMER_SYNC = (() => {
  const cfg = window.JAMMER_CONFIG;
  const adapter = window.JAMMER_ADAPTER;
  const matcher = window.JAMMER_MATCHER;

  let clientId = "u_" + Math.random().toString(36).slice(2, 10);
  let clockOffset = 0;
  let roomCode = null;
  let role = null;
  let nickname = "Listener";
  let roomData = null;
  let sse = null;
  let pollTimer = null;
  let syncCheckTimer = null;
  let anchorTimer = null;
  let heartbeatTimer = null;
  let uiTickTimer = null;
  let autoSyncTimer = null;
  let autoSyncEnabled = true;
  let nextAutoSyncAt = 0;
  let autoSyncBusy = false;
  let lastLocalSnapshot = null;
  let lastMatchAttemptKey = "";
  let lastMatchAttemptAt = 0;
  let lastAppliedSeq = 0;
  let suppressBroadcastUntil = 0;
  let pendingSyncToken = 0;
  let lastDriftSec = 0;
  let listeners = new Set();

  function serverNow() {
    return Date.now() + clockOffset;
  }

  function emit(event, payload) {
    listeners.forEach((fn) => {
      try { fn(event, payload); } catch (_) {}
    });
  }

  function onUpdate(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function generateCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    return code;
  }

  function roomUrl(code, subPath = "") {
    return `${cfg.FIREBASE_URL}/rooms/${code}${subPath}.json`;
  }

  async function fbRequest(url, method = "GET", body = null, keepalive = false) {
    const opts = { method, headers: { "Content-Type": "application/json" } };
    if (body !== null) opts.body = JSON.stringify(body);
    if (keepalive) opts.keepalive = true;
    const res = await fetch(url, opts);
    if (!res.ok) throw new Error(`Firebase ${method} failed (${res.status})`);
    return res.json();
  }

  async function calibrateClock() {
    try {
      const probeUrl = `${cfg.FIREBASE_URL}/_clock/${clientId}.json`;
      const t0 = Date.now();
      const serverTs = await fbRequest(probeUrl, "PUT", { ".sv": "timestamp" });
      const t1 = Date.now();
      if (typeof serverTs === "number") {
        const rttHalf = (t1 - t0) / 2;
        clockOffset = Math.round(serverTs - (t0 + rttHalf));
      }
      fbRequest(probeUrl, "DELETE").catch(() => {});
    } catch (_) {
      clockOffset = 0;
    }
  }

  function saveSession() {
    if (chrome && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({
        jammerSession: roomCode ? { roomCode, role, nickname, clientId } : null,
        jammerNick: nickname,
        jammerAutoSync: autoSyncEnabled
      });
    }
  }

  function canControl() {
    if (!roomCode) return false;
    if (!roomData) return role === "host";
    return role === "host" || roomData.mode === "collab";
  }

  function computeExpectedPos(pb) {
    if (!pb) return 0;
    if (!pb.isPlaying) return pb.position || 0;
    const elapsed = Math.max(0, (serverNow() - (pb.timestamp || serverNow())) / 1000);
    return (pb.position || 0) + elapsed;
  }

  function isAuthoritativeLocally() {
    if (!roomCode || !roomData) return false;
    if (roomData.mode === "host") return role === "host";
    return roomData.updatedBy === clientId;
  }

  function setAutoSync(enabled) {
    autoSyncEnabled = Boolean(enabled);
    if (chrome && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ jammerAutoSync: autoSyncEnabled });
    }
    if (roomCode) {
      resetAutoSyncTimer();
    }
    emit("state", getPublicState());
    emit("status", autoSyncEnabled ? "Auto-Sync (10s): ON" : "Auto-Sync: OFF");
  }

  function resetAutoSyncTimer() {
    if (autoSyncTimer) {
      clearInterval(autoSyncTimer);
      autoSyncTimer = null;
    }
    const interval = cfg.AUTO_SYNC_MS || 10000;
    if (roomCode && autoSyncEnabled) {
      nextAutoSyncAt = Date.now() + interval;
      autoSyncTimer = setInterval(runAutoSyncCycle, interval);
    } else {
      nextAutoSyncAt = 0;
    }
  }

  async function runAutoSyncCycle() {
    if (!roomCode || !autoSyncEnabled || autoSyncBusy) return;
    const interval = cfg.AUTO_SYNC_MS || 10000;
    nextAutoSyncAt = Date.now() + interval;
    autoSyncBusy = true;

    try {
      if (isAuthoritativeLocally()) {
        const cur = adapter.getState();
        if (cur && Date.now() >= suppressBroadcastUntil) {
          const roomTrack = roomData && roomData.track;
          const trackDiffers =
            !roomTrack ||
            roomTrack.title !== cur.title ||
            roomTrack.artist !== cur.artist ||
            (cur.id && roomTrack.sourceId && cur.id !== roomTrack.sourceId);

          if (trackDiffers) {
            await broadcastState(cur);
          } else {
            await fbRequest(roomUrl(roomCode, "/playback"), "PUT", {
              isPlaying: cur.isPlaying,
              position: cur.position,
              timestamp: serverNow()
            });
          }
          emit("status", "Auto-synced room (10s)");
        }
      } else {
        const fresh = await fbRequest(roomUrl(roomCode), "GET");
        if (!fresh) {
          leaveRoom();
          return;
        }
        roomData = fresh;
        lastAppliedSeq = Math.max(lastAppliedSeq, fresh.seq || 0);
        emit("state", getPublicState());

        if (fresh.track && fresh.track.title) {
          const local = adapter.getState();
          const sameTrack =
            local &&
            (
              (fresh.track.sourcePlatform === adapter.platform && fresh.track.sourceId && local.id === fresh.track.sourceId) ||
              matcher.scoreCandidate(fresh.track, local) >= 70
            );

          if (!sameTrack) {
            await applyRemoteState(fresh, true);
          } else {
            enforceDriftLock();
            emit("status", "Auto-sync checked (10s)");
          }
        }
      }
    } catch (_) {
    } finally {
      autoSyncBusy = false;
    }
  }

  async function createRoom(name) {
    await calibrateClock();
    nickname = (name || "Host").trim().slice(0, 20) || "Host";
    const code = generateCode();
    const local = adapter.getState();
    const now = serverNow();

    const initial = {
      hostId: clientId,
      mode: "host",
      seq: 1,
      updatedAt: now,
      updatedBy: clientId,
      track: local
        ? {
            title: local.title,
            artist: local.artist,
            duration: local.duration,
            sourcePlatform: adapter.platform,
            sourceId: local.id
          }
        : null,
      playback: local
        ? {
            isPlaying: local.isPlaying,
            position: local.position,
            timestamp: now
          }
        : { isPlaying: false, position: 0, timestamp: now },
      members: {
        [clientId]: { name: nickname, platform: adapter.platform, role: "host", lastSeen: now }
      }
    };

    await fbRequest(roomUrl(code), "PUT", initial);
    roomCode = code;
    role = "host";
    roomData = initial;
    lastAppliedSeq = 1;
    lastLocalSnapshot = local ? { ...local } : null;
    saveSession();
    startRealtime(code);
    emit("state", getPublicState());
    return code;
  }

  async function joinRoom(code, name, restoredClientId = null) {
    if (restoredClientId) clientId = restoredClientId;
    await calibrateClock();
    const clean = (code || "").trim().toUpperCase();
    if (!clean) throw new Error("Enter a valid room code");
    nickname = (name || "Guest").trim().slice(0, 20) || "Guest";

    const existing = await fbRequest(roomUrl(clean), "GET");
    if (!existing) throw new Error("Room not found");

    roomCode = clean;
    role = existing.hostId === clientId ? "host" : "guest";
    roomData = existing;
    lastAppliedSeq = existing.seq || 0;
    lastLocalSnapshot = adapter.getState();

    await fbRequest(roomUrl(clean, `/members/${clientId}`), "PUT", {
      name: nickname,
      platform: adapter.platform,
      role,
      lastSeen: serverNow()
    });

    saveSession();
    startRealtime(clean);
    emit("state", getPublicState());
    if (role !== "host") {
      applyRemoteState(existing, true);
    }
    return clean;
  }

  async function leaveRoom() {
    const oldCode = roomCode;
    stopRealtime();
    roomCode = null;
    role = null;
    roomData = null;
    lastLocalSnapshot = null;
    lastMatchAttemptKey = "";
    lastAppliedSeq = 0;
    lastDriftSec = 0;
    nextAutoSyncAt = 0;
    saveSession();
    emit("state", getPublicState());
    emit("unavailable", null);

    if (oldCode) {
      try {
        await fbRequest(roomUrl(oldCode, `/members/${clientId}`), "DELETE");
      } catch (_) {}
    }
  }

  async function setMode(mode) {
    if (!roomCode || role !== "host") return;
    const nextSeq = (roomData?.seq || 0) + 1;
    await fbRequest(roomUrl(roomCode), "PATCH", {
      mode,
      seq: nextSeq,
      updatedAt: serverNow(),
      updatedBy: clientId
    });
  }

  function startRealtime(code) {
    stopRealtime();

    sse = new EventSource(roomUrl(code));
    sse.addEventListener("put", (e) => handleSseEvent("put", e));
    sse.addEventListener("patch", (e) => handleSseEvent("patch", e));
    sse.onerror = () => {
      emit("status", "Reconnecting...");
    };

    pollTimer = setInterval(checkLocalChanges, cfg.POLL_INTERVAL_MS);
    syncCheckTimer = setInterval(enforceDriftLock, cfg.SYNC_CHECK_MS);
    anchorTimer = setInterval(broadcastAnchor, cfg.HOST_ANCHOR_MS);
    heartbeatTimer = setInterval(() => {
      if (!roomCode) return;
      fbRequest(roomUrl(roomCode, `/members/${clientId}`), "PATCH", {
        name: nickname,
        platform: adapter.platform,
        role: role || "guest",
        lastSeen: serverNow()
      }).catch(() => {});
    }, cfg.HEARTBEAT_MS);

    uiTickTimer = setInterval(emitProgressTick, 500);
    resetAutoSyncTimer();
  }

  function stopRealtime() {
    if (sse) { sse.close(); sse = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (syncCheckTimer) { clearInterval(syncCheckTimer); syncCheckTimer = null; }
    if (anchorTimer) { clearInterval(anchorTimer); anchorTimer = null; }
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    if (uiTickTimer) { clearInterval(uiTickTimer); uiTickTimer = null; }
    if (autoSyncTimer) { clearInterval(autoSyncTimer); autoSyncTimer = null; }
    nextAutoSyncAt = 0;
    pendingSyncToken++;
  }

  function emitProgressTick() {
    if (!roomCode) return;
    const local = adapter.getState();
    const pb = roomData && roomData.playback;
    const pos = isAuthoritativeLocally()
      ? (local ? local.position : 0)
      : (local ? local.position : computeExpectedPos(pb));
    const dur = (local && local.duration) || (roomData && roomData.track && roomData.track.duration) || 0;
    const isPlaying = isAuthoritativeLocally()
      ? Boolean(local && local.isPlaying)
      : Boolean(pb && pb.isPlaying);
    const autoSyncLeftSec = autoSyncEnabled && nextAutoSyncAt
      ? Math.max(0, Math.ceil((nextAutoSyncAt - Date.now()) / 1000))
      : 0;
    emit("progress", {
      position: pos,
      duration: dur,
      isPlaying,
      drift: lastDriftSec,
      autoSyncEnabled,
      autoSyncLeftSec
    });
  }

  // FIXED: Properly distinguish Firebase SSE "put" (replace) vs "patch" (merge)!
  function applySseUpdate(eventType, target, path, data) {
    if (path === "/") {
      if (eventType === "patch" && data && typeof data === "object" && !Array.isArray(data)) {
        const base = target && typeof target === "object" ? JSON.parse(JSON.stringify(target)) : {};
        for (const [k, v] of Object.entries(data)) {
          if (v === null) delete base[k];
          else base[k] = v;
        }
        return base;
      }
      return data;
    }

    const keys = path.split("/").filter(Boolean);
    const root = target && typeof target === "object" ? JSON.parse(JSON.stringify(target)) : {};
    let cur = root;
    for (let i = 0; i < keys.length - 1; i++) {
      if (!cur[keys[i]] || typeof cur[keys[i]] !== "object") cur[keys[i]] = {};
      cur = cur[keys[i]];
    }
    const lastKey = keys[keys.length - 1];

    if (eventType === "patch" && data && typeof data === "object" && !Array.isArray(data)) {
      if (!cur[lastKey] || typeof cur[lastKey] !== "object") cur[lastKey] = {};
      for (const [k, v] of Object.entries(data)) {
        if (v === null) delete cur[lastKey][k];
        else cur[lastKey][k] = v;
      }
    } else if (data === null) {
      delete cur[lastKey];
    } else {
      cur[lastKey] = data;
    }
    return root;
  }

  function handleSseEvent(eventType, e) {
    try {
      const msg = JSON.parse(e.data);
      if (eventType === "put" && msg.path === "/" && msg.data === null) {
        leaveRoom();
        return;
      }
      roomData = applySseUpdate(eventType, roomData, msg.path, msg.data);
      emit("state", getPublicState());

      if (msg.path && msg.path.startsWith("/members")) return;

      if (msg.path === "/playback") {
        if (!isAuthoritativeLocally()) enforceDriftLock();
        return;
      }

      const incomingSeq = roomData?.seq || 0;
      if (roomData && roomData.updatedBy !== clientId && incomingSeq > lastAppliedSeq) {
        lastAppliedSeq = incomingSeq;
        applyRemoteState(roomData, false);
      }
    } catch (_) {}
  }

  async function broadcastState(cur) {
    if (!roomCode || !cur) return;
    const now = serverNow();
    const nextSeq = (roomData?.seq || 0) + 1;
    lastAppliedSeq = nextSeq;

    const payload = {
      seq: nextSeq,
      updatedAt: now,
      updatedBy: clientId,
      track: {
        title: cur.title,
        artist: cur.artist,
        duration: cur.duration,
        sourcePlatform: adapter.platform,
        sourceId: cur.id
      },
      playback: {
        isPlaying: cur.isPlaying,
        position: cur.position,
        timestamp: now
      }
    };

    // Optimistically merge locally so UI updates immediately
    roomData = applySseUpdate("patch", roomData, "/", payload);
    emit("state", getPublicState());

    try {
      await fbRequest(roomUrl(roomCode), "PATCH", payload);
      emit("status", cur.isPlaying ? "Synced: Playing" : "Synced: Paused");
    } catch (_) {}
  }

  async function checkLocalChanges() {
    if (!roomCode || !canControl()) return;
    if (Date.now() < suppressBroadcastUntil) return;

    const cur = adapter.getState();
    if (!cur) return;

    if (!lastLocalSnapshot) {
      lastLocalSnapshot = { ...cur };
      const roomHasTrack = Boolean(roomData && roomData.track && roomData.track.title);
      if (!roomHasTrack || cur.isPlaying) {
        await broadcastState(cur);
      }
      return;
    }

    const trackChanged =
      cur.title !== lastLocalSnapshot.title ||
      cur.artist !== lastLocalSnapshot.artist ||
      (cur.id && lastLocalSnapshot.id && cur.id !== lastLocalSnapshot.id);

    const playToggled = cur.isPlaying !== lastLocalSnapshot.isPlaying;

    const expectedLocalPos = lastLocalSnapshot.isPlaying
      ? lastLocalSnapshot.position + cfg.POLL_INTERVAL_MS / 1000
      : lastLocalSnapshot.position;

    const seeked = Math.abs(cur.position - expectedLocalPos) > 2.2;

    const roomDesyncedStart =
      cur.isPlaying &&
      (!roomData?.track?.title || !roomData?.playback?.isPlaying) &&
      isAuthoritativeLocally();

    // Guard against SPA track-transition glitch where new title appears before position resets to 0
    if (trackChanged && cur.duration > 0 && cur.position > 8 && lastLocalSnapshot && Math.abs(cur.position - lastLocalSnapshot.position) < 4) {
      return;
    }

    lastLocalSnapshot = { ...cur };

    if (trackChanged || playToggled || seeked || roomDesyncedStart) {
      await broadcastState(cur);
    }
  }

  async function broadcastAnchor() {
    if (!roomCode || !isAuthoritativeLocally()) return;
    if (Date.now() < suppressBroadcastUntil) return;
    const cur = adapter.getState();
    if (!cur || !cur.isPlaying) return;

    try {
      await fbRequest(roomUrl(roomCode, "/playback"), "PUT", {
        isPlaying: true,
        position: cur.position,
        timestamp: serverNow()
      });
    } catch (_) {}
  }

  function waitForPlayerAndSync(pb, expectedTitle = "") {
    const token = ++pendingSyncToken;
    let attempts = 0;

    const tryLock = () => {
      if (token !== pendingSyncToken || !roomCode) return;
      attempts++;
      const local = adapter.getState();
      const titleMatches = !expectedTitle || (local && matcher.scoreCandidate({ title: expectedTitle }, local) >= 45);

      if (local && local.isReady && (titleMatches || attempts > 12)) {
        suppressBroadcastUntil = Date.now() + 2600;
        const targetPos = computeExpectedPos(pb);
        if (Math.abs((local.position || 0) - targetPos) > 1.0 || targetPos < 2.5) {
          adapter.seekTo(targetPos);
        }
        if (pb.isPlaying) adapter.play();
        else adapter.pause();
        lastLocalSnapshot = { ...local, position: targetPos, isPlaying: pb.isPlaying };
        emit("status", pb.isPlaying ? "Synced & Playing" : "Synced & Paused");
        return;
      }
      if (attempts < 40) {
        setTimeout(tryLock, 250);
      }
    };
    setTimeout(tryLock, 450);
  }

  function enforceDriftLock() {
    if (!roomCode || !roomData || !roomData.track || !roomData.playback) return;
    if (isAuthoritativeLocally()) {
      lastDriftSec = 0;
      return;
    }

    const local = adapter.getState();
    if (!local || !local.isReady) return;

    const remoteTrack = roomData.track;
    const sameTrack =
      (remoteTrack.sourcePlatform === adapter.platform && remoteTrack.sourceId && local.id === remoteTrack.sourceId) ||
      matcher.scoreCandidate(remoteTrack, local) >= 70;

    if (!sameTrack) return;

    const pb = roomData.playback;
    const expectedPos = computeExpectedPos(pb);
    const drift = local.position - expectedPos;
    lastDriftSec = drift;

    if (local.isPlaying !== pb.isPlaying) {
      suppressBroadcastUntil = Date.now() + 2000;
      if (pb.isPlaying) adapter.play();
      else adapter.pause();
    }

    if (Math.abs(drift) > cfg.DRIFT_TOLERANCE_SEC) {
      suppressBroadcastUntil = Date.now() + 2200;
      adapter.seekTo(expectedPos);
      lastLocalSnapshot = { ...local, position: expectedPos, isPlaying: pb.isPlaying };
    }
  }

  async function applyRemoteState(data, forceMatch = false) {
    if (!data || !data.track || !data.track.title) return;
    suppressBroadcastUntil = Date.now() + 3000;

    const remoteTrack = data.track;
    const remotePlayback = data.playback || { isPlaying: false, position: 0, timestamp: serverNow() };
    const trackKey = `${remoteTrack.title}::${remoteTrack.artist}`;
    const local = adapter.getState();
    const expectedPos = computeExpectedPos(remotePlayback);

    const sameTrackLocally =
      local &&
      (
        (remoteTrack.sourcePlatform === adapter.platform && remoteTrack.sourceId && local.id === remoteTrack.sourceId) ||
        matcher.scoreCandidate(remoteTrack, local) >= 70
      );

    const cooldownActive =
      !forceMatch &&
      lastMatchAttemptKey === trackKey &&
      Date.now() - lastMatchAttemptAt < 6500;

    if (!sameTrackLocally && !cooldownActive) {
      lastMatchAttemptKey = trackKey;
      lastMatchAttemptAt = Date.now();
      emit("unavailable", null);

      const bothYouTube = (remoteTrack.sourcePlatform === "youtube" || remoteTrack.sourcePlatform === "ytm") &&
        (adapter.platform === "youtube" || adapter.platform === "ytm");
      if ((remoteTrack.sourcePlatform === adapter.platform || bothYouTube) && remoteTrack.sourceId) {
        emit("status", `Loading "${remoteTrack.title}"...`);
        await adapter.playTrack({
          id: remoteTrack.sourceId,
          uri: adapter.platform === "spotify" ? `spotify:track:${remoteTrack.sourceId}` : undefined,
          url: adapter.platform === "spotify"
            ? `https://open.spotify.com/track/${remoteTrack.sourceId}`
            : (adapter.platform === "youtube"
              ? `https://www.youtube.com/watch?v=${remoteTrack.sourceId}`
              : `https://music.youtube.com/watch?v=${remoteTrack.sourceId}`)
        });
        waitForPlayerAndSync(remotePlayback, remoteTrack.title);
        return;
      }

      emit("status", `Matching "${remoteTrack.title}"...`);
      const candidates = await adapter.searchTrack(remoteTrack.title, remoteTrack.artist);
      const ranked = matcher.rankCandidates(remoteTrack, candidates);

      if (ranked.isConfident && ranked.best) {
        emit("status", `Matched (${ranked.best.score}%)`);
        await adapter.playTrack(ranked.best);
        waitForPlayerAndSync(remotePlayback, ranked.best.title);
      } else {
        adapter.pause();
        emit("unavailable", {
          target: remoteTrack,
          platform: adapter.platform === "spotify" ? "Spotify" : (adapter.platform === "youtube" ? "YouTube" : "YouTube Music"),
          top3: ranked.top3
        });
      }
      return;
    }

    if (local && local.isReady) {
      if (local.isPlaying !== remotePlayback.isPlaying) {
        if (remotePlayback.isPlaying) adapter.play();
        else adapter.pause();
      }
      if (Math.abs(local.position - expectedPos) > cfg.DRIFT_TOLERANCE_SEC) {
        adapter.seekTo(expectedPos);
      }
      lastLocalSnapshot = { ...local, position: expectedPos, isPlaying: remotePlayback.isPlaying };
    } else {
      waitForPlayerAndSync(remotePlayback, remoteTrack.title);
    }
  }

  async function controlTogglePlay() {
    if (roomCode && !canControl()) return;
    adapter.togglePlay();
    if (roomCode) {
      setTimeout(async () => {
        const cur = adapter.getState();
        if (cur) {
          lastLocalSnapshot = { ...cur };
          await broadcastState(cur);
        }
      }, 300);
    }
  }

  async function controlNext() {
    if (roomCode && !canControl()) return;
    adapter.nextTrack();
    emit("status", "Skipping next...");
  }

  async function controlPrev() {
    if (roomCode && !canControl()) return;
    adapter.prevTrack();
    emit("status", "Previous track...");
  }

  async function controlSeek(targetSec) {
    if (roomCode && !canControl()) return;
    const cur = adapter.getState();
    if (!cur || !cur.duration) return;
    const clamped = Math.max(0, Math.min(cur.duration - 1, targetSec));
    adapter.seekTo(clamped);
    if (roomCode) {
      const updated = { ...cur, position: clamped };
      lastLocalSnapshot = updated;
      await broadcastState(updated);
    }
  }

  async function controlNudge(deltaSec) {
    const cur = adapter.getState();
    if (!cur) return;
    await controlSeek((cur.position || 0) + deltaSec);
  }

  async function forceResync() {
    if (!roomCode) return;
    emit("status", "Re-syncing with room...");
    resetAutoSyncTimer();
    try {
      await calibrateClock();
      const fresh = await fbRequest(roomUrl(roomCode), "GET");
      if (fresh) {
        roomData = fresh;
        lastAppliedSeq = fresh.seq || 0;
        emit("state", getPublicState());
        await applyRemoteState(fresh, true);
      }
    } catch (_) {
      emit("status", "Re-sync failed");
    }
  }

  async function pickAlternative(candidate) {
    emit("unavailable", null);
    suppressBroadcastUntil = Date.now() + 3000;
    await adapter.playTrack(candidate);
    if (roomData && roomData.playback) {
      waitForPlayerAndSync(roomData.playback, candidate.title);
    }
  }

  function getActiveMembers() {
    const raw = (roomData && roomData.members) || {};
    const now = serverNow();
    const out = {};
    for (const [id, m] of Object.entries(raw)) {
      if (!m || typeof m !== "object" || !m.name) continue;
      if (!m.lastSeen || now - m.lastSeen < cfg.MEMBER_STALE_MS || id === clientId) {
        out[id] = m;
      }
    }
    return out;
  }

  function getPublicState() {
    const mode = (roomData && roomData.mode) || "host";
    const isController = Boolean(roomCode) && (role === "host" || mode === "collab");
    return {
      roomCode,
      role,
      isController,
      clientId,
      nickname,
      platform: adapter.platform,
      mode,
      autoSyncEnabled,
      track: roomData && roomData.track,
      playback: roomData && roomData.playback,
      members: getActiveMembers(),
      driftSec: lastDriftSec
    };
  }

  window.addEventListener("pagehide", () => {
    if (roomCode) {
      fbRequest(roomUrl(roomCode, `/members/${clientId}`), "DELETE", null, true).catch(() => {});
    }
  });

  if (chrome && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(["jammerSession", "jammerAutoSync"], (res) => {
      if (res && typeof res.jammerAutoSync === "boolean") {
        autoSyncEnabled = res.jammerAutoSync;
      }
      const sess = res && res.jammerSession;
      if (sess && sess.roomCode) {
        joinRoom(sess.roomCode, sess.nickname, sess.clientId).catch(() => {
          chrome.storage.local.set({ jammerSession: null });
        });
      }
    });
  }

  return {
    createRoom,
    joinRoom,
    leaveRoom,
    setMode,
    setAutoSync,
    controlTogglePlay,
    controlNext,
    controlPrev,
    controlSeek,
    controlNudge,
    forceResync,
    pickAlternative,
    getPublicState,
    onUpdate
  };
})();
