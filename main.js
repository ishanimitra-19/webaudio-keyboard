document.addEventListener("DOMContentLoaded", () => {
  const startBtn = document.getElementById("startBtn");
  const waveformSelect = document.getElementById("waveform");
  const attackSlider = document.getElementById("attack");
  const decaySlider = document.getElementById("decay");
  const sustainSlider = document.getElementById("sustain");
  const releaseSlider = document.getElementById("release");
  const status = document.getElementById("status");
  const piano = document.getElementById("piano");

  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function isBlackPc(pc) {
    return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
  }

  function hslGlowForIndex(i, total) {
    const hue = Math.round((i / Math.max(1, total - 1)) * 300);
    return `hsla(${hue} 85% 55% / 0.95)`;
  }

  // This builds 26 WHITE keys starting at C4, which maps cleanly to A–Z.
  function buildWhiteMidiRun(startMidi, count) {
    const whiteSteps = [2, 2, 1, 2, 2, 2, 1];
    const out = [startMidi];
    let m = startMidi;
    let stepIndex = 0;

    while (out.length < count) {
      m += whiteSteps[stepIndex % whiteSteps.length];
      out.push(m);
      stepIndex += 1;
    }
    return out;
  }

  const startWhiteMidi = 60; // C4
  const whiteMidis = buildWhiteMidiRun(startWhiteMidi, 26);

  // Map A–Z to white keys.
  const letterToMidi = {};
  letters.forEach((L, i) => {
    letterToMidi[L] = whiteMidis[i];
  });

  // Build a keyboardFrequencyMap explicitly, which matches the assignment spirit.
  // Keys are event.which codes as strings, like the handout expects.
  const keyboardFrequencyMap = {};
  letters.forEach((L) => {
    const keyCode = String(L.charCodeAt(0)); // "65" for A, etc.
    keyboardFrequencyMap[keyCode] = midiToFreq(letterToMidi[L]);
  });

  // This tells us whether a black key exists between two white keys.
  function blackMidiBetween(w1, w2) {
    const diff = w2 - w1;
    if (diff === 2) return w1 + 1;
    return null;
  }

  // Build UI.
  const root = document.createElement("div");
  root.className = "piano-inner";
  piano.innerHTML = "";
  piano.appendChild(root);

  const whiteRow = document.createElement("div");
  whiteRow.className = "white-row";
  root.appendChild(whiteRow);

  // Store DOM elements for highlighting.
  const elByMidi = new Map();

  // Render white keys with letter labels.
  letters.forEach((L, i) => {
    const midi = letterToMidi[L];

    const el = document.createElement("div");
    el.className = "pkey white";
    el.dataset.letter = L;
    el.dataset.midi = String(midi);
    el.style.setProperty("--glow", hslGlowForIndex(i, letters.length));

    const lbl = document.createElement("div");
    lbl.className = "lbl";
    lbl.textContent = L;
    el.appendChild(lbl);

    whiteRow.appendChild(el);
    elByMidi.set(midi, el);
  });

  // Render black keys above, and also make them clickable.
  requestAnimationFrame(() => {
    const whites = Array.from(whiteRow.children);

    for (let i = 0; i < whites.length - 1; i += 1) {
      const leftWhiteEl = whites[i];
      const rightWhiteEl = whites[i + 1];

      const w1 = parseInt(leftWhiteEl.dataset.midi, 10);
      const w2 = parseInt(rightWhiteEl.dataset.midi, 10);
      const blackMidi = blackMidiBetween(w1, w2);

      if (blackMidi === null) continue;

      const blackEl = document.createElement("div");
      blackEl.className = "pkey black";
      blackEl.dataset.midi = String(blackMidi);

      // Use a stable color for each black key too.
      blackEl.style.setProperty("--glow", hslGlowForIndex(i + 0.5, letters.length));

      // Center the black key between its adjacent white keys.
      const left = leftWhiteEl.offsetLeft;
      const w = leftWhiteEl.offsetWidth;
      const blackWidth = Math.round(w * 0.62);
      const x = left + w - Math.floor(blackWidth / 2);

      blackEl.style.left = `${x}px`;
      blackEl.style.width = `${blackWidth}px`;

      root.appendChild(blackEl);
      elByMidi.set(blackMidi, blackEl);
    }
  });

  // Audio state.
  let audioCtx = null;
  let globalGain = null;

  // Active voices by id, which supports polyphony cleanly.
  const activeVoices = {};

  function ensureAudio() {
    if (audioCtx) return;

    audioCtx = new (window.AudioContext || window.webkitAudioContext)();

    globalGain = audioCtx.createGain();
    globalGain.gain.setValueAtTime(0.8, audioCtx.currentTime);
    globalGain.connect(audioCtx.destination);

    status.textContent = "Audio started. Use A–Z, and click black keys too.";
  }

  startBtn.addEventListener("click", async () => {
    ensureAudio();
    if (audioCtx.state !== "running") await audioCtx.resume();
  });

  function computePerVoicePeak(voiceCount) {
    const safe = 0.9;
    const scaled = safe / Math.max(1, Math.sqrt(voiceCount));
    return Math.min(0.35, scaled);
  }

  function getADSR() {
    return {
      attack: parseFloat(attackSlider.value),
      decay: parseFloat(decaySlider.value),
      sustain: parseFloat(sustainSlider.value),
      release: parseFloat(releaseSlider.value)
    };
  }

  function setActiveMidi(midi, on) {
    const el = elByMidi.get(midi);
    if (!el) return;

    if (on) el.classList.add("active");
    if (!on) el.classList.remove("active");
  }

  function startVoice(voiceId, midi) {
    ensureAudio();
    if (activeVoices[voiceId]) return;

    const freq = midiToFreq(midi);
    const { attack, decay, sustain } = getADSR();

    const osc = audioCtx.createOscillator();
    osc.type = waveformSelect.value;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);

    const gainNode = audioCtx.createGain();
    gainNode.gain.setValueAtTime(0.0001, audioCtx.currentTime);

    osc.connect(gainNode);
    gainNode.connect(globalGain);

    const now = audioCtx.currentTime;
    const voiceCount = Object.keys(activeVoices).length + 1;
    const peak = computePerVoicePeak(voiceCount);
    const sustainLevel = Math.max(0.0001, peak * sustain);

    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setValueAtTime(0.0001, now);
    gainNode.gain.exponentialRampToValueAtTime(peak, now + attack);
    gainNode.gain.exponentialRampToValueAtTime(sustainLevel, now + attack + decay);

    osc.start(now);

    activeVoices[voiceId] = { osc, gainNode, midi };
    setActiveMidi(midi, true);
  }

  function stopVoice(voiceId) {
    if (!audioCtx) return;

    const voice = activeVoices[voiceId];
    if (!voice) return;

    const { release } = getADSR();
    const now = audioCtx.currentTime;

    voice.gainNode.gain.cancelScheduledValues(now);
    voice.gainNode.gain.setValueAtTime(Math.max(0.0001, voice.gainNode.gain.value), now);
    voice.gainNode.gain.exponentialRampToValueAtTime(0.0001, now + release);

    voice.osc.stop(now + release + 0.02);

    const midi = voice.midi;
    delete activeVoices[voiceId];

    // If no remaining voices hold the same midi, turn the highlight off.
    const stillHeld = Object.values(activeVoices).some(v => v.midi === midi);
    if (!stillHeld) setActiveMidi(midi, false);
  }

  // Keyboard input uses the explicit keyboardFrequencyMap keys like the handout.
  function onKeyDown(event) {
    const key = String(event.which || event.keyCode || 0);
    if (!keyboardFrequencyMap[key]) return;

    const letter = String.fromCharCode(parseInt(key, 10)).toUpperCase();
    const midi = letterToMidi[letter];
    if (midi === undefined) return;

    const voiceId = `kbd-${letter}`;
    startVoice(voiceId, midi);
  }

  function onKeyUp(event) {
    const key = String(event.which || event.keyCode || 0);
    if (!keyboardFrequencyMap[key]) return;

    const letter = String.fromCharCode(parseInt(key, 10)).toUpperCase();
    const voiceId = `kbd-${letter}`;
    stopVoice(voiceId);
  }

  window.addEventListener("keydown", onKeyDown, false);
  window.addEventListener("keyup", onKeyUp, false);

  // Mouse input only for black keys, exactly as you requested.
  function findBlackKeyTarget(e) {
    const target = e.target.closest(".pkey.black");
    if (!target) return null;
    const midi = parseInt(target.dataset.midi, 10);
    if (Number.isNaN(midi)) return null;
    return midi;
  }

  function onMouseDown(e) {
    const midi = findBlackKeyTarget(e);
    if (midi === null) return;
    const voiceId = `mouse-${midi}`;
    startVoice(voiceId, midi);
  }

  function onMouseUp() {
    Object.keys(activeVoices)
      .filter(id => id.startsWith("mouse-"))
      .forEach(id => stopVoice(id));
  }

  piano.addEventListener("mousedown", onMouseDown, false);
  window.addEventListener("mouseup", onMouseUp, false);

  status.textContent = "Click Start Audio once, then play using A–Z.";
});
