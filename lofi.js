// ============================================================
// lofi.js — Lofi radio generated live with the Web Audio API.
// No audio files, no network: every "song" is composed on the fly
// (jazzy 7th chords, e-piano, soft drums, vinyl crackle).
// Also exposes window.playBeep() (used by the Pomodoro timer)
// and window.primeAudio() (unlocks audio on a user gesture).
// ============================================================
(() => {
  "use strict";

  // ---------- Shared AudioContext ----------
  let ctx = null;
  function getCtx() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => { });
    return ctx;
  }
  // Browsers only allow sound after a user gesture; unlock early so the
  // Pomodoro beep can still fire later while you are away from the keyboard.
  ["pointerdown", "keydown"].forEach((ev) =>
    document.addEventListener(ev, () => { try { getCtx(); } catch (_) { } }, { passive: true })
  );
  window.primeAudio = () => { try { getCtx(); } catch (_) { } };

  // ---------- Beep (Pomodoro finished) ----------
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
        o.start(t0 + off);
        o.stop(t0 + off + 0.2);
      });
    } catch (_) { }
  };

  // ---------- Music theory ----------
  const CHORDS = {
    maj7: [0, 4, 7, 11],
    maj9: [0, 4, 7, 11, 14],
    min7: [0, 3, 7, 10],
    m9: [0, 3, 7, 10, 14],
    dom7: [0, 4, 7, 10],
  };
  // [semitones from key root, chord quality]
  const PROGS = {
    jazz: [[2, "min7"], [7, "dom7"], [0, "maj9"], [9, "min7"]],
    soft: [[0, "maj7"], [9, "min7"], [2, "min7"], [7, "dom7"]],
    melancholy: [[9, "min7"], [5, "maj7"], [0, "maj9"], [7, "dom7"]],
    dusk: [[5, "maj7"], [4, "min7"], [9, "min7"], [2, "m9"]],
    drift: [[0, "maj9"], [5, "maj7"], [4, "min7"], [9, "min7"]],
    dream: [[5, "maj9"], [7, "dom7"], [4, "min7"], [9, "min7"]],
  };
  const SCALE = [0, 2, 4, 7, 9]; // major pentatonic for the melody

  const NAMES = [
    "Rainy Window", "Midnight Study", "Coffee Steam", "Late Bus Home", "Paper Lanterns", "Slow Sunday",
    "Neon Puddles", "Quiet Library", "Pocket Moon", "Cassette Dust", "Window Seat", "Warm Blanket",
    "Orange Streetlight", "Sleepy Train", "Foggy Morning", "Tiny Kitchen", "Velvet Hours", "Snowed In",
    "Rooftop Static", "Lazy River", "Moth Light", "Old Radio", "Soft Static", "Harbor Lights",
    "Dandelion", "Blue Hour", "Night Market", "Gentle Rain", "Afterglow", "Starlit Desk",
  ];
  const KICKS = [[0, 10], [0, 7, 10], [0, 9], [0, 6, 10], [0, 11], [0, 7]];
  const BASSES = [[0, 6, 10], [0, 8], [0, 3, 10], [0, 7], [0, 6], [0, 10], [0, 4, 10], [0, 6, 12]];
  const COMPS = [[0, 7, 10], [2, 7, 11], [0, 6, 10, 14], [3, 10], [0, 5, 8, 12], [0, 10], [3, 6, 11], [0, 8], [2, 6, 12]];
  const TONES = [4200, 5500, 6500, 3600];
  const PROG_KEYS = Object.keys(PROGS);

  // Each track differs in tempo, key, chord progression, instrument
  // (0 e-piano, 1 guitar pluck, 2 music box, 3 warm synth), drum style
  // (0 classic, 1 rim-click, 2 shaker only), brightness and length.

  const TRACKS = NAMES.map((name, i) => ({
    name,
    bpm: 56 + ((i * 5) % 17),
    key: (i * 5 + 3) % 12,
    prog: PROG_KEYS[(i + 1) % PROG_KEYS.length],

    // Minimal swing agar musik terasa stabil.
    swing: 0.00 + ((i * 2) % 3) * 0.02,

    // Drum dibuat sangat jarang.
    kick: [[0], [0, 8], [0], [0, 12]][i % 4],

    bass: BASSES[(i * 3) % BASSES.length],
    comp: COMPS[(i * 2 + 1) % COMPS.length],

    // Melodi lebih jarang muncul.
    mel: 0.07 + ((i * 3) % 4) * 0.025,

    // Ghost percussion sangat minimal.
    ghost: 0.02 + ((i * 2) % 3) * 0.02,

    inst: i % 4,
    drum: 2,
    tone: TONES[(i * 3) % TONES.length],

    // Lagu lebih panjang dan tidak cepat berganti.
    dur: 190 + ((i * 29) % 90),
  }));


  TRACKS.forEach((tr) => {
    tr.barDur = 240 / tr.bpm;
    tr.bars = Math.max(8, Math.round(tr.dur / tr.barDur / 4) * 4);
    tr.total = tr.bars * tr.barDur; // seconds
    tr.chords = PROGS[tr.prog].map(([off, q]) => {
      const pc = (tr.key + off) % 12;
      return {
        bass: 36 + pc,
        notes: CHORDS[q].map((i) => 60 + pc + (i >= 12 ? i - 12 : i)),
      };
    });
  });

  const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  // ---------- Audio graph ----------
  let g = null; // { mix, fade, vol, fxIn, delay, noise, crackle }
  let crackleSrc = null;
  let volume = 60;
  let enabled = TRACKS.map(() => true);
  const state = { idx: 0, step: 0, bar: 0, nextTime: 0, deg: 4 };
  let playing = false;
  let timer = null;

  const volGain = (v) => Math.pow(v / 100, 1.6) * 0.9;

  function buildGraph(c) {
    const mix = c.createGain();
    const tone = c.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 6500;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    const fade = c.createGain();
    fade.gain.value = 0;
    const vol = c.createGain();
    vol.gain.value = volGain(volume);
    mix.connect(tone); tone.connect(comp); comp.connect(fade); fade.connect(vol); vol.connect(c.destination);

    // soft echo for the e-piano
    const fxIn = c.createGain();
    const delay = c.createDelay(2);
    const fb = c.createGain(); fb.gain.value = 0.32;
    const dlp = c.createBiquadFilter(); dlp.type = "lowpass"; dlp.frequency.value = 1800;
    const wet = c.createGain();
    wet.gain.value = 0.38;
    fxIn.connect(delay); delay.connect(dlp); dlp.connect(fb); fb.connect(delay); dlp.connect(wet); wet.connect(mix);

    // white-noise buffer (drums)
    const noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    // vinyl crackle buffer: faint hiss + random pops
    const len = c.sampleRate * 4;
    const crackle = c.createBuffer(1, len, c.sampleRate);
    const cd = crackle.getChannelData(0);
    for (let i = 0; i < len; i++) cd[i] = (Math.random() * 2 - 1) * 0.004;
    for (let k = 0; k < 60; k++) {
      const pos = Math.floor(Math.random() * (len - 60));
      const amp = (0.15 + Math.random() * 0.45) * (Math.random() < 0.5 ? -1 : 1);
      for (let j = 0; j < 40; j++) cd[pos + j] += amp * Math.exp(-j / 6);
    }

    g = { mix, tone, fade, vol, fxIn, delay, noise, crackle };
  }

  function startCrackle(c) {
    stopCrackle();
    const src = c.createBufferSource();
    src.buffer = g.crackle;
    src.loop = true;
    const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 800;
    const gain = c.createGain();
    gain.gain.value = 0.035;
    src.connect(hp); hp.connect(gain); gain.connect(g.mix);
    src.start();
    crackleSrc = src;
  }
  function stopCrackle() {
    if (crackleSrc) { try { crackleSrc.stop(); } catch (_) { } crackleSrc = null; }
  }

  // ---------- Voices ----------
  // Every track plays through its own bus, so switching songs instantly
  // fades the old one out and the new one in (no overlap / stuck sound).
  let bus = null; // { dry, fx }
  function newBus() {
    const c = ctx;
    if (bus) {
      const old = bus;
      old.dry.gain.cancelScheduledValues(c.currentTime);
      old.dry.gain.setTargetAtTime(0, c.currentTime, 0.04);
      old.fx.gain.cancelScheduledValues(c.currentTime);
      old.fx.gain.setTargetAtTime(0, c.currentTime, 0.04);
      setTimeout(() => { try { old.dry.disconnect(); old.fx.disconnect(); } catch (_) { } }, 900);
    }
    const dry = c.createGain(); dry.gain.value = 0; dry.connect(g.mix);
    const fx = c.createGain(); fx.gain.value = 0; fx.connect(g.fxIn);
    dry.gain.setTargetAtTime(1, c.currentTime + 0.02, 0.05);
    fx.gain.setTargetAtTime(1, c.currentTime + 0.02, 0.05);
    bus = { dry, fx };
  }

  function route(node, send) {
    node.connect(bus.dry);
    if (send > 0) { const s = ctx.createGain(); s.gain.value = send; node.connect(s); s.connect(bus.fx); }
  }

  // e-piano (Rhodes-ish)
  function rhodes(midi, t, dur, vel, send) {
    const c = ctx, f = midiHz(midi);
    const out = c.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(vel, t + 0.008);
    out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(3200, t);
    lp.frequency.exponentialRampToValueAtTime(900, t + dur);
    const o1 = c.createOscillator(); o1.type = "sine"; o1.frequency.value = f;
    const o2 = c.createOscillator(); o2.type = "triangle"; o2.frequency.value = f * 2; o2.detune.value = 4;
    const g2 = c.createGain(); g2.gain.value = 0.25;
    o1.connect(out); o2.connect(g2); g2.connect(out); out.connect(lp);
    route(lp, send);
    o1.start(t); o2.start(t); o1.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }

  // plucked guitar-like
  function pluck(midi, t, dur, vel, send) {
    const c = ctx, f = midiHz(midi);
    const d = Math.min(dur, 1.1);
    const out = c.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(vel * 0.9, t + 0.004);
    out.gain.exponentialRampToValueAtTime(0.0001, t + d);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(2600, t);
    lp.frequency.exponentialRampToValueAtTime(380, t + d);
    const o1 = c.createOscillator(); o1.type = "sawtooth"; o1.frequency.value = f;
    const o2 = c.createOscillator(); o2.type = "triangle"; o2.frequency.value = f; o2.detune.value = -6;
    o1.connect(out); o2.connect(out); out.connect(lp);
    route(lp, send);
    o1.start(t); o2.start(t); o1.stop(t + d + 0.05); o2.stop(t + d + 0.05);
  }

  // music-box / bell
  function bell(midi, t, dur, vel, send) {
    const c = ctx, f = midiHz(midi + 12);
    const d = Math.min(dur * 1.3, 1.8);
    const out = c.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(vel * 0.9, t + 0.003);
    out.gain.exponentialRampToValueAtTime(0.0001, t + d);
    const o1 = c.createOscillator(); o1.type = "sine"; o1.frequency.value = f;
    const o2 = c.createOscillator(); o2.type = "sine"; o2.frequency.value = f * 2.76;
    const g2 = c.createGain(); g2.gain.value = 0.12;
    o1.connect(out); o2.connect(g2); g2.connect(out);
    route(out, send * 1.3);
    o1.start(t); o2.start(t); o1.stop(t + d + 0.05); o2.stop(t + d + 0.05);
  }

  // warm detuned synth
  function synth(midi, t, dur, vel, send) {
    const c = ctx, f = midiHz(midi);
    const out = c.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(vel * 0.5, t + 0.05);
    out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1100;
    [-9, 9].forEach((d) => {
      const o = c.createOscillator(); o.type = "sawtooth"; o.frequency.value = f; o.detune.value = d;
      o.connect(out); o.start(t); o.stop(t + dur + 0.05);
    });
    out.connect(lp);
    route(lp, send);
  }

  const INSTRUMENTS = [rhodes, pluck, bell, synth];
  function ePiano(midi, t, dur, vel, send) {
    INSTRUMENTS[TRACKS[state.idx].inst](midi, t, dur, vel, send);
  }

  function pad(midi, t, dur, peak) {
    const c = ctx, f = midiHz(midi);
    const out = c.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(peak, t + 0.6);
    out.gain.setValueAtTime(peak, t + Math.max(0.7, dur - 0.7));
    out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 650;
    [-7, 7].forEach((d) => {
      const o = c.createOscillator();
      o.type = "triangle"; o.frequency.value = f; o.detune.value = d;
      o.connect(out); o.start(t); o.stop(t + dur + 0.05);
    });
    out.connect(lp); lp.connect(bus.dry);
  }


  function bass(midi, t, dur) {
    const c = ctx;

    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.value = midiHz(midi);

    const out = c.createGain();

    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.14, t + 0.08);
    out.gain.setTargetAtTime(0.0001, t + dur * 0.7, 0.12);

    o.connect(out);
    out.connect(bus.dry);

    o.start(t);
    o.stop(t + dur + 0.2);
  }


  function noiseHit(t, dur, type, freq, q, peak) {
    const c = ctx;
    const s = c.createBufferSource(); s.buffer = g.noise;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const out = c.createGain();
    out.gain.setValueAtTime(peak, t);
    out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(out); out.connect(bus.dry);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }


  function kick(t) {
    const c = ctx;
    const o = c.createOscillator();
    o.type = "sine";

    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.2);

    const out = c.createGain();

    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.16, t + 0.025);
    out.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);

    o.connect(out);
    out.connect(bus.dry);

    o.start(t);
    o.stop(t + 0.4);
  }

  function snare(t, soft) {
    noiseHit(t, 0.16, "bandpass", 1800, 0.7, soft ? 0.12 : 0.24);
    const c = ctx;
    const o = c.createOscillator(); o.type = "sine"; o.frequency.value = 190;
    const out = c.createGain();
    out.gain.setValueAtTime(soft ? 0.05 : 0.12, t);
    out.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o.connect(out); out.connect(bus.dry); o.start(t); o.stop(t + 0.1);
  }
  function rim(t) { noiseHit(t, 0.035, "bandpass", 3400, 3, 0.16); }
  function hat(t, vel) { noiseHit(t, 0.045, "highpass", 7000, 0.7, 0.05 * vel); }

  // ---------- Sequencer ----------

  function scheduleStep() {
    const tr = TRACKS[state.idx];
    const step = state.step;

    const beat = 60 / tr.bpm;
    const stepDur = beat / 4;
    const barDur = beat * 4;

    // Tidak ada random timing yang membuat ritme terasa goyang.
    const swing = step % 2 === 1 ? tr.swing * stepDur : 0;
    const t = state.nextTime + swing;

    const chord = tr.chords[state.bar % tr.chords.length];

    // Long sustained chord.
    if (step === 0) {
      chord.notes.forEach((n) => {
        pad(n, t, barDur * 0.99, 0.018);
      });
    }

    // Soft chord progression.
    if (tr.comp.includes(step) && step % 4 === 0) {
      chord.notes.forEach((n, i) => {
        ePiano(
          n,
          t + i * 0.025,
          beat * 2.5,
          0.045,
          0.45
        );
      });
    }

    // Soft bass, only on selected beats.
    if (step === 0 || (step === 8 && state.bar % 2 === 0)) {
      bass(chord.bass, t, stepDur * 6);
    }

    // Very subtle kick.
    if (tr.kick.includes(step) && state.bar % 2 === 0) {
      kick(t);
    }

    // No snare or rim-click.
    // These transients can make the music feel restless.

    // Extremely subtle hi-hat, only occasionally.
    if (step === 8 && state.bar % 4 === 3 && Math.random() < 0.25) {
      hat(t, 0.12);
    }

    // Sparse pentatonic melody.
    if (step === 0 && Math.random() < tr.mel) {
      state.deg = Math.max(
        0,
        Math.min(
          9,
          state.deg + pick([-1, 0, 0, 1])
        )
      );

      const m =
        60 +
        tr.key +
        SCALE[state.deg % 5] +
        12 * Math.floor(state.deg / 5);

      ePiano(
        m,
        t,
        beat * pick([2, 3, 4]),
        0.035,
        0.7
      );
    }
  }

  function advance() {
    const tr = TRACKS[state.idx];
    state.nextTime += 60 / tr.bpm / 4;
    state.step++;
    if (state.step >= 16) {
      state.step = 0;
      state.bar++;
      if (state.bar >= tr.bars) gotoTrack(nextEnabled(state.idx, 1));
    }
  }

  function tick() {
    if (!ctx) return;
    const horizon = ctx.currentTime + 0.45;
    let guard = 0;
    while (state.nextTime < horizon && guard++ < 64) {
      scheduleStep();
      advance();
    }
  }

  function setDelayTime() {
    if (g && ctx) {
      const tr = TRACKS[state.idx];
      g.delay.delayTime.setTargetAtTime((60 / tr.bpm) * 0.75, ctx.currentTime, 0.05);
      g.tone.frequency.setTargetAtTime(tr.tone, ctx.currentTime, 0.1);
    }
  }

  function nextEnabled(from, dir) {
    const n = TRACKS.length;
    for (let k = 1; k <= n; k++) {
      const i = (from + dir * k + n * n) % n;
      if (enabled[i]) return i;
    }
    return from;
  }

  function gotoTrack(i) {
    state.idx = i;
    state.bar = 0;
    state.step = 0;
    state.deg = 4;
    if (playing && g) newBus();
    setDelayTime();
    updateUI();
    saveSettings();
  }

  // position inside the current song, in seconds
  function position() {
    const tr = TRACKS[state.idx];
    let pos = (state.bar * 16 + state.step) * (tr.barDur / 16);
    if (playing && ctx) pos -= Math.max(0, state.nextTime - ctx.currentTime);
    return Math.max(0, Math.min(tr.total, pos));
  }

  function seek(frac) {
    const tr = TRACKS[state.idx];
    state.bar = Math.max(0, Math.min(tr.bars - 1, Math.floor(frac * tr.bars)));
    state.step = 0;
    if (playing && ctx) { newBus(); state.nextTime = ctx.currentTime + 0.05; }
    updateProgress();
  }

  // ---------- Transport ----------
  function start() {
    const c = getCtx();
    if (!g) buildGraph(c);
    startCrackle(c);
    if (!bus) newBus();
    playing = true;
    state.nextTime = c.currentTime + 0.12;
    state.step = 0;
    setDelayTime();
    g.fade.gain.cancelScheduledValues(c.currentTime);
    g.fade.gain.setTargetAtTime(1, c.currentTime, 0.15);
    clearInterval(timer);
    timer = setInterval(tick, 80);
    tick();
    updateUI();
  }

  function stop() {
    playing = false;
    if (g && ctx) {
      g.fade.gain.cancelScheduledValues(ctx.currentTime);
      g.fade.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
    }
    setTimeout(() => {
      if (!playing) { clearInterval(timer); timer = null; stopCrackle(); }
    }, 450);
    updateUI();
  }

  const toggle = () => (playing ? stop() : start());

  function skip(dir) {
    gotoTrack(nextEnabled(state.idx, dir));
    if (!playing) start();
    else state.nextTime = ctx.currentTime + 0.05;
  }

  function playTrack(i) {
    if (!enabled[i]) enabled[i] = true;
    gotoTrack(i);
    if (!playing) start();
    else state.nextTime = ctx.currentTime + 0.05;
    renderList();
  }

  function setEnabled(i, on) {
    if (!on && enabled.filter(Boolean).length <= 1) return; // keep at least one track on
    enabled[i] = on;
    if (!on && i === state.idx) gotoTrack(nextEnabled(i, 1));
    renderList();
    saveSettings();
  }

  function setVolume(v) {
    if (volEl) volEl.style.setProperty("--p", v + "%");
    volume = v;
    if (g && ctx) g.vol.gain.setTargetAtTime(volGain(v), ctx.currentTime, 0.03);
    saveSettings();
  }

  // ---------- UI ----------
  const $ = (id) => document.getElementById(id);
  const card = $("lofiCard");
  const playBtn = $("lofiPlay");
  const nameEl = $("lofiTrackName");
  const listEl = $("lofiList");
  const listBtn = $("lofiListBtn");
  const volEl = $("lofiVolume");

  const fmtTime = (sec) => {
    sec = Math.max(0, Math.floor(sec));
    return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
  };
  const seekEl = $("lofiSeek");
  let seeking = false;
  function updateProgress() {
    if (!seekEl) return;
    const tr = TRACKS[state.idx];
    const pos = seeking ? (seekEl.value / 1000) * tr.total : position();
    $("lofiElapsed").textContent = fmtTime(pos);
    $("lofiTotal").textContent = fmtTime(tr.total);
    if (!seeking) seekEl.value = Math.round((pos / tr.total) * 1000);
    seekEl.style.setProperty("--p", (pos / tr.total) * 100 + "%");
  }

  function updateUI() {
    if (!card) return;
    const tr = TRACKS[state.idx];
    card.classList.toggle("playing", playing);
    playBtn.textContent = playing ? "⏸" : "▶";
    nameEl.textContent = `${tr.name} · ${tr.bpm} bpm`;
    updateProgress();
    renderList();
  }

  function renderList() {
    if (!listEl) return;
    const frag = document.createDocumentFragment();
    TRACKS.forEach((tr, i) => {
      const row = document.createElement("div");
      row.className = "lofi-track-row" + (i === state.idx ? " current" : "") + (enabled[i] ? "" : " off");
      row.title = "Play this track";

      const sw = document.createElement("button");
      sw.type = "button";
      sw.className = "switch";
      sw.setAttribute("role", "switch");
      sw.setAttribute("aria-checked", String(enabled[i]));
      sw.title = enabled[i] ? "On — click to remove from rotation" : "Off — click to add to rotation";
      sw.addEventListener("click", (e) => { e.stopPropagation(); setEnabled(i, !enabled[i]); });

      const nm = document.createElement("span");
      nm.className = "t-name";
      nm.textContent = (i === state.idx && playing ? "♪ " : "") + tr.name;
      const bpm = document.createElement("span");
      bpm.className = "t-bpm";
      bpm.textContent = fmtTime(tr.total);

      row.append(sw, nm, bpm);
      row.addEventListener("click", () => playTrack(i));
      frag.appendChild(row);
    });
    listEl.innerHTML = "";
    listEl.appendChild(frag);
  }

  // ---------- Persistence ----------
  let saveT = null;
  function saveSettings() {
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      const s = { volume, enabled, idx: state.idx };
      try { chrome.storage.local.set({ lofi_settings: s }); } catch (_) { }
      try { localStorage.setItem("lofi_settings_backup", JSON.stringify(s)); } catch (_) { }
    }, 300);
  }

  function applySettings(s) {
    if (s) {
      if (typeof s.volume === "number") volume = Math.max(0, Math.min(100, s.volume));
      if (Array.isArray(s.enabled) && s.enabled.length === TRACKS.length && s.enabled.some(Boolean)) enabled = s.enabled.map(Boolean);
      if (typeof s.idx === "number" && TRACKS[s.idx] && enabled[s.idx]) state.idx = s.idx;
      else state.idx = enabled.indexOf(true);
    }
    // Sync the slider AFTER the saved volume is known
    volEl.value = volume;
    volEl.style.setProperty("--p", volume + "%");
  }

  if (card) {
    playBtn.addEventListener("click", toggle);
    $("lofiPrev").addEventListener("click", () => skip(-1));
    $("lofiNext").addEventListener("click", () => skip(1));
    listBtn.addEventListener("click", () => {
      const hidden = listEl.classList.toggle("hidden");
      listBtn.classList.toggle("active", !hidden);
    });
    seekEl.addEventListener("pointerdown", () => { seeking = true; });
    seekEl.addEventListener("input", () => { seeking = true; updateProgress(); });
    seekEl.addEventListener("change", () => { seeking = false; seek(seekEl.value / 1000); });
    setInterval(updateProgress, 250);
    volEl.addEventListener("input", () => setVolume(parseInt(volEl.value, 10)));

    let loaded = false;
    const finish = (s) => { if (loaded) return; loaded = true; applySettings(s); updateUI(); };
    try {
      chrome.storage.local.get("lofi_settings", (r) => {
        let s = r && r.lofi_settings;
        if (!s) { try { s = JSON.parse(localStorage.getItem("lofi_settings_backup")); } catch (_) { } }
        finish(s);
      });
    } catch (_) { finish(null); }
    updateUI();
  }
})();
