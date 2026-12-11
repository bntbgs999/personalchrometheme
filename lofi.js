// ============================================================
// lofi.js — 24/7 Live Lo-Fi & Ambient Internet Radio Player
// Uses native HTML5 <audio> direct MP3 streams (works in Chrome, Firefox,
// Edge, Safari, and Manifest V3 extensions without external libraries/CSP issues),
// with optional HLS support for MUGEN Radio.
// Preserves Pomodoro AudioContext integrations (primeAudio / playBeep).
// ============================================================
(() => {
  "use strict";

  const STATIONS = [
    {
      id: "fluxfm-chillhop",
      name: "FluxFM · Chillhop",
      shortName: "FluxFM Chillhop",
      url: "https://streams.fluxfm.de/Chillhop/mp3-128/streams.fluxfm.de/",
      site: "https://www.fluxfm.de/",
      type: "mp3",
    },
    {
      id: "lautfm-lofi",
      name: "Laut.fm · Lo-Fi",
      shortName: "Laut.fm Lo-Fi",
      url: "https://stream.laut.fm/lofi",
      site: "https://laut.fm/lofi",
      type: "mp3",
    },
    {
      id: "lofi-girl",
      name: "Lofi Girl (Zeno.fm)",
      shortName: "Lofi Girl",
      url: "https://stream.zeno.fm/f3wvbbqmdg8uv",
      site: "https://lofigirl.com/",
      type: "mp3",
    },
    {
      id: "rp-mellow",
      name: "Radio Paradise · Mellow",
      shortName: "RP Mellow",
      url: "https://stream.radioparadise.com/mellow-320",
      site: "https://radioparadise.com/",
      type: "mp3",
    },
    {
      id: "somafm-groovesalad",
      name: "SomaFM · Groove Salad",
      shortName: "SomaFM Groove",
      url: "https://ice1.somafm.com/groovesalad-128-mp3",
      site: "https://somafm.com/groovesalad/",
      type: "mp3",
    },
    {
      id: "nightride-chillsynth",
      name: "Nightride.fm · ChillSynth",
      shortName: "ChillSynth",
      url: "https://stream.nightride.fm/chillsynth.mp3",
      site: "https://nightride.fm/",
      type: "mp3",
    },
  ];

  const MAX_RETRIES = 3;

  // ---------- Shared AudioContext for Pomodoro Beeps ----------
  let ctx = null;
  function getCtx() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => { });
    return ctx;
  }

  ["pointerdown", "keydown"].forEach((ev) =>
    document.addEventListener(ev, () => { try { getCtx(); } catch (_) { } }, { passive: true })
  );
  window.primeAudio = () => { try { getCtx(); } catch (_) { } };

  window.playBeep = function playBeep() {
    try {
      const c = getCtx();
      const t0 = c.currentTime + 0.05;
      [0, 0.22, 0.44].forEach((off, i) => {
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = "sine";
        o.frequency.value = i === 2 ? 1175 : 880;
        g.gain.setValueAtTime(0.0001, t0 + off);
        g.gain.exponentialRampToValueAtTime(0.35, t0 + off + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.15);
        o.connect(g);
        g.connect(c.destination);
        o.onended = () => {
          try { o.disconnect(); g.disconnect(); } catch (_) { }
        };
        o.start(t0 + off);
        o.stop(t0 + off + 0.2);
      });
    } catch (_) { }
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // ---------- Live Radio State ----------
  let audioEl = null;
  let hls = null;
  let retryTimer = null;
  let retryCount = 0;

  let stationIdx = 0;
  let playing = false;
  let muted = false;
  let volume = 60;
  let connState = "idle"; // "idle" | "connecting" | "live" | "paused" | "reconnecting" | "error"
  let statusMessage = "Ready";

  function currentStation() {
    return STATIONS[stationIdx] || STATIONS[0];
  }

  function ensureAudioElement() {
    if (audioEl) return audioEl;
    const el = document.createElement("audio");
    el.preload = "none";
    el.playsInline = true;
    el.style.display = "none";
    el.volume = clamp(volume / 100, 0, 1);
    el.muted = muted;

    if (document.body) document.body.appendChild(el);
    else if (card) card.appendChild(el);

    el.addEventListener("playing", () => {
      retryCount = 0;
      playing = true;
      setStatus("live", "Live");
    });

    el.addEventListener("waiting", () => {
      if (playing && connState === "live") setStatus("connecting", "Buffering...");
    });

    el.addEventListener("pause", () => {
      if (playing && connState === "live") {
        playing = false;
        setStatus("paused", "Paused");
      }
    });

    el.addEventListener("error", () => {
      if (!hls && playing) {
        handleStreamFailure("Stream unavailable — try Reconnect or another station");
      }
    });

    audioEl = el;
    return audioEl;
  }

  function clearRetryTimer() {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function destroyHls() {
    clearRetryTimer();
    if (hls) {
      try { hls.destroy(); } catch (_) { }
      hls = null;
    }
  }

  function handleStreamFailure(reason) {
    if (retryCount < MAX_RETRIES) {
      retryCount++;
      const delayMs = 1500 * retryCount;
      setStatus("reconnecting", `Reconnecting (${retryCount}/${MAX_RETRIES})...`);
      clearRetryTimer();
      retryTimer = setTimeout(() => {
        if (!playing) return;
        startStream(true);
      }, delayMs);
      return;
    }

    playing = false;
    destroyHls();
    if (audioEl) {
      try { audioEl.pause(); audioEl.removeAttribute("src"); audioEl.load(); } catch (_) { }
    }
    setStatus("error", reason || "Stream unavailable");
  }

  function startStream(isRetry = false) {
    const el = ensureAudioElement();
    const st = currentStation();
    if (!isRetry) retryCount = 0;

    destroyHls();
    setStatus("connecting", isRetry ? `Reconnecting (${retryCount}/${MAX_RETRIES})...` : "Connecting...");

    if (st.type === "mp3") {
      // Direct MP3 stream: synchronous play() inside user gesture, zero external deps
      if (el.src !== st.url) {
        el.src = st.url;
      }
      const p = el.play();
      if (p && typeof p.catch === "function") {
        p.catch((err) => {
          console.warn("[lofi.js] Playback error:", err);
          if (err && err.name === "NotAllowedError") {
            playing = false;
            setStatus("paused", "Click Play to start stream");
          } else {
            handleStreamFailure("Stream blocked or unavailable — try another station");
          }
        });
      }
      return;
    }

    // Optional HLS station (MUGEN Radio)
    const HlsCtor = window.Hls;
    const canNativeHls = Boolean(
      el.canPlayType &&
      (el.canPlayType("application/vnd.apple.mpegurl") || el.canPlayType("application/x-mpegURL"))
    );

    if (HlsCtor && typeof HlsCtor.isSupported === "function" && HlsCtor.isSupported()) {
      hls = new HlsCtor({ enableWorker: false, lowLatencyMode: true, backBufferLength: 30 });
      hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
        if (!playing) return;
        el.play().catch(() => {
          playing = false;
          setStatus("paused", "Click Play to start stream");
        });
      });
      hls.on(HlsCtor.Events.FRAG_LOADED, () => { retryCount = 0; });
      hls.on(HlsCtor.Events.ERROR, (_e, data) => {
        if (data && data.fatal) handleStreamFailure("HLS stream unavailable");
      });
      hls.loadSource(st.url);
      hls.attachMedia(el);
      return;
    }

    if (canNativeHls) {
      el.src = st.url;
      el.play().catch(() => {
        playing = false;
        setStatus("paused", "Click Play to start stream");
      });
      return;
    }

    playing = false;
    setStatus("error", "HLS requires Safari or local hls.js — choose an MP3 station");
  }

  function play() {
    if (playing) return;
    playing = true;
    startStream(false);
    updateUI();
  }

  function pause() {
    playing = false;
    clearRetryTimer();
    if (audioEl) {
      try { audioEl.pause(); } catch (_) { }
    }
    setStatus("paused", "Paused");
  }

  function toggle() {
    if (playing) pause();
    else play();
  }

  function reconnect() {
    destroyHls();
    if (audioEl) {
      try { audioEl.pause(); audioEl.removeAttribute("src"); audioEl.load(); } catch (_) { }
    }
    retryCount = 0;
    playing = true;
    startStream(false);
    updateUI();
  }

  function selectStation(idx) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= STATIONS.length) return;
    stationIdx = idx;
    saveSettings();
    if (playing) {
      reconnect();
    } else {
      destroyHls();
      if (audioEl) {
        try { audioEl.pause(); audioEl.removeAttribute("src"); audioEl.load(); } catch (_) { }
      }
      setStatus("idle", "Ready");
    }
  }

  function setVolume(v) {
    const safeV = clamp(Number(v) || 0, 0, 100);
    volume = safeV;
    if (volEl) volEl.style.setProperty("--p", safeV + "%");
    if (audioEl) audioEl.volume = clamp(safeV / 100, 0, 1);
    saveSettings();
    updateUI();
  }

  function setMute(on) {
    muted = Boolean(on);
    if (audioEl) audioEl.muted = muted;
    saveSettings();
    updateUI();
  }

  function toggleMute() {
    setMute(!muted);
  }

  function destroy() {
    playing = false;
    destroyHls();
    if (audioEl) {
      try {
        audioEl.pause();
        audioEl.removeAttribute("src");
        audioEl.load();
      } catch (_) { }
      audioEl = null;
    }
    setStatus("idle", "Ready");
  }

  function setStatus(stateName, msg) {
    connState = stateName;
    statusMessage = msg;
    updateUI();
  }

  window.lofiPlayer = {
    getStations: () => STATIONS.map((s) => ({ ...s })),
    selectStation,
    play,
    pause,
    toggle,
    reconnect,
    setVolume,
    setMute,
    toggleMute,
    destroy,
    getStatus: () => ({
      playing,
      muted,
      volume,
      state: connState,
      message: statusMessage,
      station: currentStation(),
    }),
  };

  // ---------- UI ----------
  const $ = (id) => document.getElementById(id);

  const card = $("lofiCard");
  const playBtn = $("lofiPlay");
  const nameEl = $("lofiTrackName");
  const volEl = $("lofiVolume");

  // Hide legacy playlist / track-navigation / seek controls if present in DOM
  ["lofiPrev", "lofiNext", "lofiList", "lofiListBtn", "lofiSeek"].forEach((id) => {
    const el = $(id);
    if (el) {
      el.style.display = "none";
      if ("disabled" in el) el.disabled = true;
    }
  });

  let liveBadgeEl = null;
  let statusEl = null;
  let muteBtnEl = null;
  let reconnectBtnEl = null;
  let stationBtns = [];
  let attrLinkEl = null;

  function ensureRadioMetaUI() {
    if (!card || liveBadgeEl) return;

    const meta = document.createElement("div");
    meta.className = "lofi-radio-meta";
    meta.style.cssText = "display:flex;flex-direction:column;gap:6px;margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.08);font-size:11px;";

    const topRow = document.createElement("div");
    topRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;";

    const left = document.createElement("div");
    left.style.cssText = "display:flex;align-items:center;gap:6px;";

    liveBadgeEl = document.createElement("span");
    liveBadgeEl.textContent = "● LIVE";
    liveBadgeEl.style.cssText = "font-size:10px;font-weight:700;letter-spacing:0.04em;padding:2px 6px;border-radius:999px;background:rgba(255,255,255,0.10);opacity:0.65;";

    statusEl = document.createElement("span");
    statusEl.textContent = statusMessage;
    statusEl.style.cssText = "opacity:0.85;";

    left.append(liveBadgeEl, statusEl);

    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;align-items:center;gap:4px;";

    muteBtnEl = document.createElement("button");
    muteBtnEl.type = "button";
    muteBtnEl.textContent = muted ? "Unmute" : "Mute";
    muteBtnEl.title = "Mute or unmute live stream";
    muteBtnEl.style.cssText = "font-size:10px;padding:3px 7px;border-radius:6px;border:1px solid rgba(255,255,255,0.16);background:transparent;color:inherit;cursor:pointer;";
    muteBtnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleMute();
    });

    reconnectBtnEl = document.createElement("button");
    reconnectBtnEl.type = "button";
    reconnectBtnEl.textContent = "Reconnect";
    reconnectBtnEl.title = "Reconnect to live stream";
    reconnectBtnEl.style.cssText = "font-size:10px;padding:3px 7px;border-radius:6px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.10);color:inherit;cursor:pointer;";
    reconnectBtnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      reconnect();
    });

    actions.append(muteBtnEl, reconnectBtnEl);
    topRow.append(left, actions);

    // 1-click dark-themed station pills (avoids native OS dropdown contrast bugs)
    const pills = document.createElement("div");
    pills.className = "lofi-station-pills";
    pills.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;";
    stationBtns = STATIONS.map((st, idx) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = st.shortName || st.name;
      b.title = st.name;
      b.style.cssText = "font-size:10px;padding:3px 7px;border-radius:6px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);color:#e4e4e7;cursor:pointer;line-height:1.2;";
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        selectStation(idx);
      });
      pills.appendChild(b);
      return b;
    });

    const attrRow = document.createElement("div");
    attrRow.style.cssText = "font-size:10px;opacity:0.75;";
    const prefix = document.createTextNode("Stream: ");
    attrLinkEl = document.createElement("a");
    attrLinkEl.href = currentStation().site;
    attrLinkEl.target = "_blank";
    attrLinkEl.rel = "noopener noreferrer";
    attrLinkEl.textContent = currentStation().name;
    attrLinkEl.style.cssText = "color:inherit;text-decoration:underline;";
    attrRow.append(prefix, attrLinkEl);

    meta.append(topRow, pills, attrRow);
    card.appendChild(meta);
  }

  function updateUI() {
    if (!card) return;
    ensureRadioMetaUI();

    const st = currentStation();
    card.classList.toggle("playing", playing && connState === "live");
    if (playBtn) playBtn.textContent = playing ? "⏸" : "▶";
    if (nameEl) {
      nameEl.textContent = connState === "live"
        ? `${st.name} · Live 24/7`
        : `${st.name} · ${statusMessage}`;
    }

    const elEl = $("lofiElapsed");
    const totEl = $("lofiTotal");
    if (elEl) elEl.textContent = connState === "live" ? "LIVE" : "--:--";
    if (totEl) totEl.textContent = "24/7";

    if (liveBadgeEl) {
      const isLive = playing && connState === "live";
      liveBadgeEl.style.opacity = isLive ? "1" : "0.55";
      liveBadgeEl.style.background = isLive ? "rgba(229, 57, 53, 0.28)" : "rgba(255,255,255,0.10)";
      liveBadgeEl.style.color = isLive ? "#ff8a80" : "inherit";
    }

    if (statusEl) {
      statusEl.textContent = statusMessage;
      statusEl.style.color = connState === "error" ? "#ff8a80" : "inherit";
    }

    if (muteBtnEl) {
      muteBtnEl.textContent = muted ? "Unmute" : "Mute";
      muteBtnEl.style.opacity = muted ? "1" : "0.8";
    }

    if (reconnectBtnEl) {
      reconnectBtnEl.style.display = (connState === "error" || connState === "reconnecting") ? "inline-block" : "none";
    }

    stationBtns.forEach((b, idx) => {
      const active = idx === stationIdx;
      b.style.background = active ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.06)";
      b.style.borderColor = active ? "rgba(255,255,255,0.45)" : "rgba(255,255,255,0.14)";
      b.style.color = active ? "#ffffff" : "#d4d4d8";
      b.style.fontWeight = active ? "600" : "400";
    });

    if (attrLinkEl) {
      attrLinkEl.href = st.site;
      attrLinkEl.textContent = `${st.name} — ${st.site}`;
    }
  }

  // ---------- Persistence ----------
  let saveT = null;
  function saveSettings() {
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      const s = { volume, muted, stationId: currentStation().id };
      try { chrome.storage.local.set({ lofi_settings: s }); } catch (_) { }
      try { localStorage.setItem("lofi_settings_backup", JSON.stringify(s)); } catch (_) { }
    }, 300);
  }

  function applySettings(s) {
    if (s) {
      if (typeof s.volume === "number") volume = clamp(s.volume, 0, 100);
      if (typeof s.muted === "boolean") muted = s.muted;
      if (typeof s.stationId === "string") {
        const found = STATIONS.findIndex((st) => st.id === s.stationId);
        if (found !== -1) stationIdx = found;
      }
    }
    if (volEl) {
      volEl.value = volume;
      volEl.style.setProperty("--p", volume + "%");
    }
    if (audioEl) {
      audioEl.volume = clamp(volume / 100, 0, 1);
      audioEl.muted = muted;
    }
  }

  // ---------- Page Lifecycle ----------
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && playing && audioEl && audioEl.paused && connState === "live") {
      audioEl.play().catch(() => { });
    }
  });

  window.addEventListener("pagehide", () => {
    destroy();
  });

  // ---------- Initialize ----------
  if (card) {
    if (playBtn) playBtn.addEventListener("click", toggle);

    if (volEl) {
      volEl.addEventListener("input", () => {
        setVolume(parseInt(volEl.value, 10));
      });
    }

    let loaded = false;
    const finish = (s) => {
      if (loaded) return;
      loaded = true;
      applySettings(s);
      updateUI();
    };

    try {
      chrome.storage.local.get("lofi_settings", (r) => {
        let s = r && r.lofi_settings;
        if (!s) {
          try { s = JSON.parse(localStorage.getItem("lofi_settings_backup")); } catch (_) { }
        }
        finish(s);
      });
    } catch (_) {
      finish(null);
    }

    updateUI();
  }
})();