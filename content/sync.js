window.JAMMER_SYNC = (() => {
  const cfg = window.JAMMER_CONFIG;
  const adapter = window.JAMMER_ADAPTER;
  const matcher = window.JAMMER_MATCHER;

  let clientId = "u_" + Math.random().toString(36).slice(2, 10);
  let clockOffset = 0; // serverTime - localTime (ms)
  let roomCode = null;
  let role = null; // "host" | "guest"
  let nickname = "Listener";
  let roomData = null;
  let sse = null;
  let pollTimer = null;
  let syncCheckTimer = null;
  let anchorTimer = null;
  let heartbeatTimer = null;
  let lastLocalSnapshot = null;
  let lastSyncedTrackKey = "";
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

  async function fbRequest(url, method = "GET", body = null) {
    const opts = { method, headers: { "Content-Type": "application/json" } };
    if (body !== null) opts.body = JSON.stringify(body);
    const res = await fetch(url, opts);
    if (!res.ok) throw new Error(`Firebase ${method} failed (${res.status})`);
    return res.json();
  }

  // Calibrate local PC clock against Firebase server time (fixes cross-PC clock skew)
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
        jammerSession: roomCode ? { roomCode, role, nickname, clientId } : null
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
    lastSyncedTrackKey = local ? `${local.title}::${local.artist}` : "";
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
    lastSyncedTrackKey = "";
    lastAppliedSeq = 0;
    lastDriftSec = 0;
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
    sse.addEventListener("put", (e) => handleSseEvent(e));
    sse.addEventListener("patch", (e) => handleSseEvent(e));
    sse.onerror = () => {
      emit("status", "Reconnecting...");
    };

    // Fast local player polling (detects song start, pause, play, seek immediately)
    pollTimer = setInterval(checkLocalChanges, cfg.POLL_INTERVAL_MS);

    // Continuous drift-correction & playback state enforcement
    syncCheckTimer = setInterval(enforceDriftLock, cfg.SYNC_CHECK_MS);

    // Periodic host anchor broadcast while playing to keep clocks tightly aligned
    anchorTimer = setInterval(broadcastHostAnchor, cfg.HOST_ANCHOR_MS);

    // Presence heartbeat
    heartbeatTimer = setInterval(() => {
      if (!roomCode) return;
      fbRequest(roomUrl(roomCode, `/members/${clientId}/lastSeen`), "PUT", serverNow()).catch(() => {});
    }, cfg.HEARTBEAT_MS);
  }

  function stopRealtime() {
    if (sse) { sse.close(); sse = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (syncCheckTimer) { clearInterval(syncCheckTimer); syncCheckTimer = null; }
    if (anchorTimer) { clearInterval(anchorTimer); anchorTimer = null; }
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    pendingSyncToken++;
  }

  function applyPathPatch(target, path, data) {
    if (path === "/") return data;
    const keys = path.split("/").filter(Boolean);
    const root = target ? JSON.parse(JSON.stringify(target)) : {};
    let cur = root;
    for (let i = 0; i < keys.length - 1; i++) {
      if (!cur[keys[i]] || typeof cur[keys[i]] !== "object") cur[keys[i]] = {};
      cur = cur[keys[i]];
    }
    const lastKey = keys[keys.length - 1];
    if (data === null) delete cur[lastKey];
    else cur[lastKey] = data;
    return root;
  }

  function handleSseEvent(e) {
    try {
      const msg = JSON.parse(e.data);
      if (msg.path === "/" && msg.data === null) {
        leaveRoom();
        return;
      }
      roomData = applyPathPatch(roomData, msg.path, msg.data);
      emit("state", getPublicState());

      // Ignore member-heartbeat-only patches
      if (msg.path && msg.path.startsWith("/members")) return;

      const incomingSeq = roomData?.seq || 0;
      if (roomData && roomData.updatedBy !== clientId && incomingSeq >= lastAppliedSeq) {
        lastAppliedSeq = incomingSeq;
        applyRemoteState(roomData, false);
      }
    } catch (_) {}
  }

  async function broadcastState(cur) {
    const now = serverNow();
    const nextSeq = (roomData?.seq || 0) + 1;
    lastAppliedSeq = nextSeq;
    lastSyncedTrackKey = `${cur.title}::${cur.artist}`;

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

    try {
      await fbRequest(roomUrl(roomCode), "PATCH", payload);
      emit("status", cur.isPlaying ? "Broadcasting: Playing" : "Broadcasting: Paused");
    } catch (_) {}
  }

  async function checkLocalChanges() {
    if (!roomCode || !canControl()) return;
    if (Date.now() < suppressBroadcastUntil) return;

    const cur = adapter.getState();
    if (!cur) return;

    // FIX 1: If no song was playing before and one just started, broadcast immediately!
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

    const seeked = Math.abs(cur.position - expectedLocalPos) > 2.4;

    // Also catch if room doesn't know playback started yet
    const roomDesyncedStart =
      cur.isPlaying &&
      (!roomData?.track?.title || !roomData?.playback?.isPlaying) &&
      roomData?.updatedBy === clientId;

    lastLocalSnapshot = { ...cur };

    if (trackChanged || playToggled || seeked || roomDesyncedStart) {
      await broadcastState(cur);
    }
  }

  async function broadcastHostAnchor() {
    if (!roomCode || role !== "host") return;
    if (Date.now() < suppressBroadcastUntil) return;
    const cur = adapter.getState();
    if (!cur || !cur.isPlaying) return;

    const now = serverNow();
    try {
      await fbRequest(roomUrl(roomCode, "/playback"), "PUT", {
        isPlaying: true,
        position: cur.position,
        timestamp: now
      });
    } catch (_) {}
  }

  // Wait until target player actually loads track, then lock position & play/pause
  function waitForPlayerAndSync(pb) {
    const token = ++pendingSyncToken;
    let attempts = 0;

    const tryLock = () => {
      if (token !== pendingSyncToken || !roomCode) return;
      attempts++;
      const local = adapter.getState();
      if (local && local.isReady) {
        suppressBroadcastUntil = Date.now() + 2500;
        const targetPos = computeExpectedPos(pb);
        adapter.seekTo(targetPos);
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

  // Continuous drift & play-state enforcement (prevents async/time drift!)
  function enforceDriftLock() {
    if (!roomCode || !roomData || !roomData.track || !roomData.playback) return;
    // Skip if I'm the one who last updated the room
    if (roomData.updatedBy === clientId) {
      lastDriftSec = 0;
      emit("syncMeta", { drift: 0, isPlaying: Boolean(roomData.playback.isPlaying) });
      return;
    }

    const local = adapter.getState();
    if (!local || !local.isReady) return;

    const remoteTrack = roomData.track;
    const sameTrack =
      (remoteTrack.sourcePlatform === adapter.platform && remoteTrack.sourceId && local.id === remoteTrack.sourceId) ||
      matcher.scoreCandidate(remoteTrack, local) >= 72;

    if (!sameTrack) return;

    const pb = roomData.playback;
    const expectedPos = computeExpectedPos(pb);
    const drift = local.position - expectedPos;
    lastDriftSec = drift;
    emit("syncMeta", { drift, isPlaying: Boolean(pb.isPlaying) });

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

  async function applyRemoteState(data, isInitialJoin) {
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
        matcher.scoreCandidate(remoteTrack, local) >= 72
      );

    if (!sameTrackLocally && (isInitialJoin || lastSyncedTrackKey !== trackKey)) {
      lastSyncedTrackKey = trackKey;
      emit("unavailable", null);

      if (remoteTrack.sourcePlatform === adapter.platform && remoteTrack.sourceId) {
        emit("status", `Loading "${remoteTrack.title}"...`);
        await adapter.playTrack({
          id: remoteTrack.sourceId,
          uri: adapter.platform === "spotify" ? `spotify:track:${remoteTrack.sourceId}` : undefined,
          url: adapter.platform === "spotify"
            ? `https://open.spotify.com/track/${remoteTrack.sourceId}`
            : `https://music.youtube.com/watch?v=${remoteTrack.sourceId}`
        });
        waitForPlayerAndSync(remotePlayback);
        return;
      }

      emit("status", `Matching "${remoteTrack.title}"...`);
      const candidates = await adapter.searchTrack(remoteTrack.title, remoteTrack.artist);
      const ranked = matcher.rankCandidates(remoteTrack, candidates);

      if (ranked.isConfident && ranked.best) {
        emit("status", `Matched (${ranked.best.score}%)`);
        await adapter.playTrack(ranked.best);
        waitForPlayerAndSync(remotePlayback);
      } else {
        adapter.pause();
        emit("unavailable", {
          target: remoteTrack,
          platform: adapter.platform === "spotify" ? "Spotify" : "YouTube Music",
          top3: ranked.top3
        });
      }
      return;
    }

    // Same track locally: immediately lock play/pause + timestamp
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
      waitForPlayerAndSync(remotePlayback);
    }
  }

  async function pickAlternative(candidate) {
    emit("unavailable", null);
    suppressBroadcastUntil = Date.now() + 3000;
    await adapter.playTrack(candidate);
    if (roomData && roomData.playback) {
      waitForPlayerAndSync(roomData.playback);
    }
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
      track: roomData && roomData.track,
      playback: roomData && roomData.playback,
      members: (roomData && roomData.members) || {},
      driftSec: lastDriftSec
    };
  }

  // Auto-rejoin previous room with SAME clientId after page navigation
  if (chrome && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(["jammerSession"], (res) => {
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
    pickAlternative,
    getPublicState,
    onUpdate
  };
})();
