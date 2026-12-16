// src/audio.js — Zero-Asset Procedural Web Audio Synthesizer & Speed-Driven Beat Clock
import { state, clamp, lerp } from './state.js';

let ctx = null;
let graphReady = false;
let unlocked = false;

// Master Signal Chain Nodes
let masterGain = null;
let musicBus = null;
let sidechainGain = null;
let earplugLowpass = null;
let masterShelf = null;
let masterCap = null;
let silenceGain = null;
let compressor = null;
let soloChannel = null;

// Continuous Synthesis Nodes
let engineOscA = null;
let engineOscB = null;
let engineSubOsc = null;
let engineShaper = null;
let engineFilter = null;
let engineGain = null;

let tinnitusOsc = null;
let tinnitusGain = null;

let queenToneOsc = null;
let queenToneGain = null;

let tetherOsc = null;
let tetherSubOsc = null;
let tetherFilter = null;
let tetherGain = null;

// Shared Buffers
let noiseBuffer = null;

// Sequencer & State Tracking
let totalBeats = 0;
let lastScheduledStep = -1;
let prevGameTime = 0;
let wasHarmonicLocked = false;
let morseTimer = 0;
let morseStep = 0;
let geigerTimer = 0;
let activeVoices = 0;
const MAX_ACTIVE_VOICES = 28;
const eventLastTime = Object.create(null);

const EVENT_COOLDOWNS = {
  GRAZE: 0.065,
  EXPLOSION: 0.045,
  RAZOR_CUT: 0.055,
  GRAFT: 0.06,
  THERMAL_SHOCK: 0.09,
  SPOOF_EMP: 0.1,
  SPINE_DECOUPLE: 0.09,
  BACKFIRE: 0.12,
  BELL_SHATTER: 0.15,
  BOSS_BEAM: 0.12,
  SHIELD_RICOCHET: 0.09,
  SYNERGY_ON: 0.35,
};

// Crystal & Acid Pitch Tables (Warm A minor / E Phrygian electronic rock)
const CRYO_ARP_NOTES = [220, 261.63, 329.63, 392, 440, 523.25];
const COIL_ACID_NOTES = [55, 55, 65.41, 73.42, 82.41, 55, 98.0, 61.74];

function getAudioContextClass() {
  const g = typeof globalThis !== 'undefined' ? globalThis : null;
  if (!g) return null;
  return g.AudioContext || g.webkitAudioContext || (g.window && (g.window.AudioContext || g.window.webkitAudioContext)) || null;
}

function safeParamSet(param, value, time) {
  if (!param) return;
  try {
    if (typeof param.setValueAtTime === 'function') {
      param.setValueAtTime(value, time);
    } else {
      param.value = value;
    }
  } catch (_) {}
}

function safeParamTarget(param, value, time, tc) {
  if (!param) return;
  try {
    if (typeof param.setTargetAtTime === 'function') {
      param.setTargetAtTime(value, time, Math.max(0.001, tc));
    } else if (typeof param.setValueAtTime === 'function') {
      param.setValueAtTime(value, time);
    } else {
      param.value = value;
    }
  } catch (_) {}
}

function safeParamLinear(param, value, time) {
  if (!param) return;
  try {
    if (typeof param.linearRampToValueAtTime === 'function') {
      param.linearRampToValueAtTime(value, time);
    } else {
      safeParamSet(param, value, time);
    }
  } catch (_) {}
}

function safeParamExp(param, value, time) {
  if (!param) return;
  const v = Math.max(0.0001, value);
  try {
    if (typeof param.exponentialRampToValueAtTime === 'function') {
      param.exponentialRampToValueAtTime(v, time);
    } else {
      safeParamLinear(param, v, time);
    }
  } catch (_) {}
}

function safeConnect(src, dst) {
  if (!src || !dst) return;
  try {
    if (typeof src.connect === 'function') src.connect(dst);
  } catch (_) {}
}

function safeDisconnect(nodes) {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n) continue;
    try {
      if (typeof n.disconnect === 'function') n.disconnect();
    } catch (_) {}
  }
}

function createStereoPanNode(panValue) {
  if (!ctx) return null;
  try {
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      safeParamSet(p.pan, clamp(panValue, -0.95, 0.95), ctx.currentTime || 0);
      return p;
    }
  } catch (_) {}
  return null;
}

function worldPan(x, y) {
  const dx = (x ?? state.cam.x) - state.cam.x;
  const dy = (y ?? state.cam.y) - state.cam.y;
  // Screen X increases with (dx - dy) in 30-deg isometric projection
  return clamp((dx - dy) / 36, -0.92, 0.92);
}

function makeDistortionCurve(drive = 45) {
  const samples = 1024;
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((3 + drive) * x * 20 * (Math.PI / 180)) / (Math.PI + drive * Math.abs(x));
  }
  return curve;
}

function buildNoiseBuffer(audioCtx) {
  try {
    const sr = audioCtx.sampleRate || 44100;
    const len = Math.floor(sr * 1.5);
    const buf = audioCtx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  } catch (_) {
    return null;
  }
}

function registerVoiceCleanup(sourceNode, nodesToDisconnect, stopTime) {
  activeVoices++;
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    activeVoices = Math.max(0, activeVoices - 1);
    safeDisconnect(nodesToDisconnect);
  };
  try {
    if (sourceNode && 'onended' in sourceNode) {
      sourceNode.onended = cleanup;
    } else {
      const delayMs = Math.max(20, ((stopTime - (ctx?.currentTime || 0)) + 0.05) * 1000);
      setTimeout(cleanup, delayMs);
    }
  } catch (_) {
    cleanup();
  }
}

function canSpawnVoice(priority = false) {
  if (!ctx || !graphReady) return false;
  if (priority) return activeVoices < MAX_ACTIVE_VOICES + 8;
  return activeVoices < MAX_ACTIVE_VOICES;
}

function ensureAudioGraph() {
  if (graphReady && ctx) return true;
  const AudioCtx = getAudioContextClass();
  if (!AudioCtx) return false;

  try {
    if (!ctx) {
      ctx = new AudioCtx();
    }
    const now = ctx.currentTime || 0;

    // Master Signal Chain:
    // masterGain -> earplugLowpass -> masterShelf -> masterCap -> silenceGain -> compressor -> ctx.destination
    // Bypass: soloChannel -> ctx.destination
    masterGain = ctx.createGain();
    safeParamSet(masterGain.gain, state.muted ? 0 : 0.72, now);

    musicBus = ctx.createGain();
    safeParamSet(musicBus.gain, 0.85, now);

    sidechainGain = ctx.createGain();
    safeParamSet(sidechainGain.gain, 1.0, now);

    earplugLowpass = ctx.createBiquadFilter();
    earplugLowpass.type = 'lowpass';
    safeParamSet(earplugLowpass.frequency, 18000, now);
    safeParamSet(earplugLowpass.Q, 1.0, now);

    // Master Warmth: gentle high-shelf cut + ear-safe 4.8kHz rolloff
    masterShelf = ctx.createBiquadFilter();
    masterShelf.type = 'highshelf';
    safeParamSet(masterShelf.frequency, 2600, now);
    safeParamSet(masterShelf.gain, -7.5, now);

    masterCap = ctx.createBiquadFilter();
    masterCap.type = 'lowpass';
    safeParamSet(masterCap.frequency, 4800, now);
    safeParamSet(masterCap.Q, 0.7, now);

    silenceGain = ctx.createGain();
    safeParamSet(silenceGain.gain, 1.0, now);

    if (typeof ctx.createDynamicsCompressor === 'function') {
      compressor = ctx.createDynamicsCompressor();
      safeParamSet(compressor.threshold, -14, now);
      safeParamSet(compressor.knee, 16, now);
      safeParamSet(compressor.ratio, 6, now);
      safeParamSet(compressor.attack, 0.004, now);
      safeParamSet(compressor.release, 0.14, now);
    } else {
      compressor = ctx.createGain();
      safeParamSet(compressor.gain, 0.9, now);
    }

    soloChannel = ctx.createGain();
    safeParamSet(soloChannel.gain, state.muted ? 0 : 0.9, now);

    safeConnect(musicBus, sidechainGain);
    safeConnect(sidechainGain, masterGain);
    safeConnect(masterGain, earplugLowpass);
    safeConnect(earplugLowpass, masterShelf);
    safeConnect(masterShelf, masterCap);
    safeConnect(masterCap, silenceGain);
    safeConnect(silenceGain, compressor);
    safeConnect(compressor, ctx.destination);
    safeConnect(soloChannel, ctx.destination);

    noiseBuffer = buildNoiseBuffer(ctx);

    // 1. Continuous Warm V8 Engine Rumble
    engineOscA = ctx.createOscillator();
    engineOscB = ctx.createOscillator();
    engineSubOsc = ctx.createOscillator();
    engineOscA.type = 'sawtooth';
    engineOscB.type = 'triangle';
    engineSubOsc.type = 'triangle';
    safeParamSet(engineOscA.frequency, 48, now);
    safeParamSet(engineOscB.frequency, 48.35, now);
    safeParamSet(engineSubOsc.frequency, 24, now);

    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    safeParamSet(engineFilter.frequency, 240, now);
    safeParamSet(engineFilter.Q, 1.2, now);

    engineGain = ctx.createGain();
    safeParamSet(engineGain.gain, 0.075, now);

    if (typeof ctx.createWaveShaper === 'function') {
      engineShaper = ctx.createWaveShaper();
      engineShaper.curve = makeDistortionCurve(18);
      engineShaper.oversample = '2x';
      safeConnect(engineOscA, engineShaper);
      safeConnect(engineOscB, engineShaper);
      safeConnect(engineShaper, engineFilter);
    } else {
      safeConnect(engineOscA, engineFilter);
      safeConnect(engineOscB, engineFilter);
    }
    safeConnect(engineSubOsc, engineFilter);
    safeConnect(engineFilter, engineGain);
    safeConnect(engineGain, musicBus);

    engineOscA.start(now);
    engineOscB.start(now);
    engineSubOsc.start(now);

    // 2. Act II Deep Sub-Pressure Hum (150Hz warm abyssal rumble, replacing harsh 6200Hz ring)
    tinnitusOsc = ctx.createOscillator();
    tinnitusOsc.type = 'sine';
    safeParamSet(tinnitusOsc.frequency, 150, now);
    tinnitusGain = ctx.createGain();
    safeParamSet(tinnitusGain.gain, 0.0, now);
    safeConnect(tinnitusOsc, tinnitusGain);
    safeConnect(tinnitusGain, silenceGain);
    tinnitusOsc.start(now);

    // 3. Act III Queen 440Hz Vacuum Warm Pure Tone (routed on soloChannel bypassing silenceGain)
    queenToneOsc = ctx.createOscillator();
    queenToneOsc.type = 'sine';
    safeParamSet(queenToneOsc.frequency, 440, now);
    queenToneGain = ctx.createGain();
    safeParamSet(queenToneGain.gain, 0.0, now);
    safeConnect(queenToneOsc, queenToneGain);
    safeConnect(queenToneGain, soloChannel);
    queenToneOsc.start(now);

    // 4. Player Tether String Antenna Oscillator (warm triangle + octave sine via lowpass)
    tetherOsc = ctx.createOscillator();
    tetherSubOsc = ctx.createOscillator();
    tetherOsc.type = 'triangle';
    tetherSubOsc.type = 'sine';
    safeParamSet(tetherOsc.frequency, 95, now);
    safeParamSet(tetherSubOsc.frequency, 190, now);

    tetherFilter = ctx.createBiquadFilter();
    tetherFilter.type = 'lowpass';
    safeParamSet(tetherFilter.frequency, 420, now);
    safeParamSet(tetherFilter.Q, 0.8, now);

    tetherGain = ctx.createGain();
    safeParamSet(tetherGain.gain, 0.0, now);

    safeConnect(tetherOsc, tetherFilter);
    safeConnect(tetherSubOsc, tetherFilter);
    safeConnect(tetherFilter, tetherGain);
    safeConnect(tetherGain, soloChannel);

    tetherOsc.start(now);
    tetherSubOsc.start(now);

    graphReady = true;
    return true;
  } catch (_) {
    graphReady = false;
    return false;
  }
}

export function initAudio() {
  totalBeats = 0;
  lastScheduledStep = -1;
  prevGameTime = state.time || 0;
  wasHarmonicLocked = false;
  morseTimer = 0;
  morseStep = 0;
  geigerTimer = 0;
  for (const key in eventLastTime) {
    delete eventLastTime[key];
  }
  // In non-browser test environments with a mocked AudioContext, allow immediate graph setup
  if (typeof window === 'undefined' && getAudioContextClass()) {
    ensureAudioGraph();
  }
}

export function unlockAudio() {
  unlocked = true;
  if (!ensureAudioGraph()) return;
  try {
    if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      Promise.resolve(ctx.resume()).catch(() => {});
    }
  } catch (_) {}
}

// --- Beat & Stem Synthesizers ---

function triggerSidechainPump(t) {
  if (!sidechainGain) return;
  safeParamSet(sidechainGain.gain, 0.44, t);
  safeParamTarget(sidechainGain.gain, 1.0, t + 0.015, 0.075);
}

function playEngineAccent(t, overdrive) {
  if (!canSpawnVoice()) return;
  try {
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'triangle';
    const baseF = overdrive ? 73.42 : 55;
    safeParamSet(osc.frequency, baseF * 2, t);
    safeParamExp(osc.frequency, baseF, t + 0.09);

    lp.type = 'lowpass';
    safeParamSet(lp.frequency, 280, t);
    safeParamSet(lp.Q, 0.9, t);

    safeParamSet(g.gain, 0.001, t);
    safeParamLinear(g.gain, overdrive ? 0.06 : 0.052, t + 0.01);
    safeParamExp(g.gain, 0.0001, t + 0.16);

    safeConnect(osc, lp);
    safeConnect(lp, g);
    safeConnect(g, masterGain);
    osc.start(t);
    osc.stop(t + 0.17);
    registerVoiceCleanup(osc, [osc, lp, g], t + 0.17);
  } catch (_) {}
}

function playKick(t, doubleHeavy) {
  if (!canSpawnVoice()) return;
  try {
    const osc = ctx.createOscillator();
    const click = ctx.createOscillator();
    const g = ctx.createGain();
    const clickG = ctx.createGain();

    osc.type = 'sine';
    safeParamSet(osc.frequency, doubleHeavy ? 142 : 128, t);
    safeParamExp(osc.frequency, 40, t + 0.095);

    safeParamSet(g.gain, 0.001, t);
    safeParamLinear(g.gain, doubleHeavy ? 0.40 : 0.34, t + 0.005);
    safeParamExp(g.gain, 0.0001, t + 0.22);

    click.type = 'triangle';
    safeParamSet(click.frequency, 520, t);
    safeParamExp(click.frequency, 105, t + 0.022);
    safeParamSet(clickG.gain, 0.085, t);
    safeParamExp(clickG.gain, 0.0001, t + 0.025);

    safeConnect(osc, g);
    safeConnect(click, clickG);
    safeConnect(clickG, g);
    safeConnect(g, masterGain);

    osc.start(t);
    click.start(t);
    osc.stop(t + 0.23);
    click.stop(t + 0.03);
    registerVoiceCleanup(osc, [osc, click, clickG, g], t + 0.23);
    triggerSidechainPump(t);
  } catch (_) {}
}

function playSnare(t, ghost = false) {
  if (!canSpawnVoice()) return;
  try {
    const amp = ghost ? 0.065 : 0.16;
    const nodes = [];

    if (noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      safeParamSet(bp.frequency, 1350, t);
      safeParamSet(bp.Q, 1.0, t);
      const ng = ctx.createGain();
      safeParamSet(ng.gain, amp, t);
      safeParamExp(ng.gain, 0.0001, t + (ghost ? 0.08 : 0.15));

      safeConnect(src, bp);
      safeConnect(bp, ng);
      safeConnect(ng, masterGain);
      src.start(t, Math.random() * 0.4, 0.17);
      src.stop(t + 0.17);
      nodes.push(src, bp, ng);
      registerVoiceCleanup(src, nodes, t + 0.17);
    }

    const body = ctx.createOscillator();
    const bg = ctx.createGain();
    body.type = 'triangle';
    safeParamSet(body.frequency, 185, t);
    safeParamExp(body.frequency, 95, t + 0.075);
    safeParamSet(bg.gain, amp * 0.85, t);
    safeParamExp(bg.gain, 0.0001, t + 0.105);
    safeConnect(body, bg);
    safeConnect(bg, masterGain);
    body.start(t);
    body.stop(t + 0.11);
    registerVoiceCleanup(body, [body, bg], t + 0.11);
  } catch (_) {}
}

function playCrystalArp(t, stepIndex, cryoCount) {
  if (!canSpawnVoice()) return;
  try {
    const note = CRYO_ARP_NOTES[(stepIndex + cryoCount) % CRYO_ARP_NOTES.length];
    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const g = ctx.createGain();
    const og = ctx.createGain();
    const pan = createStereoPanNode(((stepIndex % 4) - 1.5) * 0.36);

    // Warm sine marimba fundamental + gentle octave sine harmonic (no harsh 2.998x partial)
    osc.type = 'sine';
    overtone.type = 'sine';
    safeParamSet(osc.frequency, note, t);
    safeParamSet(overtone.frequency, note * 2, t);

    safeParamSet(g.gain, 0.001, t);
    safeParamLinear(g.gain, 0.055, t + 0.012);
    safeParamExp(g.gain, 0.0001, t + 0.28);

    safeParamSet(og.gain, 0.001, t);
    safeParamLinear(og.gain, 0.012, t + 0.012);
    safeParamExp(og.gain, 0.0001, t + 0.12);

    safeConnect(osc, g);
    safeConnect(overtone, og);
    safeConnect(og, g);
    if (pan) {
      safeConnect(g, pan);
      safeConnect(pan, musicBus);
    } else {
      safeConnect(g, musicBus);
    }

    osc.start(t);
    overtone.start(t);
    osc.stop(t + 0.29);
    overtone.stop(t + 0.13);
    registerVoiceCleanup(osc, [osc, overtone, g, og, pan], t + 0.29);
  } catch (_) {}
}

function playCoilAcid(t, stepIndex, coilCount) {
  if (!canSpawnVoice()) return;
  try {
    const baseFreq = COIL_ACID_NOTES[(stepIndex + coilCount) % COIL_ACID_NOTES.length];
    const isZap = stepIndex % 4 === 3 && coilCount >= 1;
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();

    // Warm electronic bassline: sine FM + smooth 220Hz -> 920Hz lowpass (Q=2.0)
    carrier.type = 'sawtooth';
    mod.type = 'sine';
    safeParamSet(carrier.frequency, isZap ? baseFreq * 2 : baseFreq * 1.5, t);
    if (isZap) {
      safeParamExp(carrier.frequency, baseFreq, t + 0.12);
    }
    safeParamSet(mod.frequency, baseFreq * 2, t);
    safeParamSet(modGain.gain, isZap ? 75 : 35, t);
    safeParamExp(modGain.gain, 4, t + 0.12);

    filter.type = 'lowpass';
    safeParamSet(filter.frequency, 220, t);
    safeParamLinear(filter.frequency, isZap ? 920 : 680, t + 0.016);
    safeParamExp(filter.frequency, 220, t + 0.15);
    safeParamSet(filter.Q, 2.0, t);

    safeParamSet(g.gain, 0.001, t);
    safeParamLinear(g.gain, 0.06, t + 0.01);
    safeParamExp(g.gain, 0.0001, t + 0.16);

    safeConnect(mod, modGain);
    safeConnect(modGain, carrier.frequency);
    safeConnect(carrier, filter);
    safeConnect(filter, g);
    safeConnect(g, musicBus);

    carrier.start(t);
    mod.start(t);
    carrier.stop(t + 0.17);
    mod.stop(t + 0.17);
    registerVoiceCleanup(carrier, [carrier, mod, modGain, filter, g], t + 0.17);
  } catch (_) {}
}

function scheduleBeatStep(stepIndex, t, stems, overdrive) {
  const stepInBar = stepIndex % 16;
  const stepInBeat = stepIndex % 4;

  // Base warm V8 downbeat pulse
  if (stepInBeat === 0) {
    playEngineAccent(t, overdrive);
  }

  // Stem 1: Turbine -> Heavy Double-Kick + Snare
  if (stems.turbine > 0) {
    const isKick =
      stepInBar === 0 ||
      stepInBar === 8 ||
      stepInBar === 14 ||
      (stems.turbine >= 2 && (stepInBar === 6 || stepInBar === 10)) ||
      (overdrive && stepInBar === 2);
    if (isKick) {
      playKick(t, stems.turbine >= 2);
    }
    if (stepInBar === 4 || stepInBar === 12) {
      playSnare(t, false);
    } else if (stems.turbine >= 2 && stepInBar === 15) {
      playSnare(t, true);
    }
  }

  // Stem 2: Cryo -> Warm Marimba Crystal Syncopated Arp
  if (stems.cryo > 0) {
    const isArp =
      stepInBar === 2 ||
      stepInBar === 6 ||
      stepInBar === 11 ||
      stepInBar === 14 ||
      (stems.cryo >= 2 && (stepInBar === 3 || stepInBar === 7 || stepInBar === 15));
    if (isArp) {
      playCrystalArp(t, stepIndex, stems.cryo);
    }
  }

  // Stem 3: Coil -> Warm Filtered Synth Bassline
  if (stems.coil > 0) {
    const isAcid =
      stepInBar === 0 ||
      stepInBar === 3 ||
      stepInBar === 5 ||
      stepInBar === 8 ||
      stepInBar === 10 ||
      stepInBar === 13 ||
      stepInBar === 15 ||
      (stems.coil >= 2 && (stepInBar === 2 || stepInBar === 12));
    if (isAcid) {
      playCoilAcid(t, stepIndex, stems.coil);
    }
  }
}

// --- Tether Antenna, Resonance Chord & Enemy Morse ---

function playHarmonicLockChord(baseFreq) {
  if (!canSpawnVoice(true)) return;
  try {
    const t = ctx.currentTime || 0;
    const f0 = clamp(baseFreq, 140, 330);
    const ratios = [1, 1.5, 2.0]; // Warm pure fifth harmonic chord
    for (let i = 0; i < ratios.length; i++) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      safeParamSet(osc.frequency, f0 * ratios[i], t);
      safeParamSet(g.gain, 0.001, t);
      safeParamLinear(g.gain, 0.052 / (1 + i * 0.3), t + 0.015);
      safeParamExp(g.gain, 0.0001, t + 0.45);
      safeConnect(osc, g);
      safeConnect(g, soloChannel);
      osc.start(t);
      osc.stop(t + 0.46);
      registerVoiceCleanup(osc, [osc, g], t + 0.46);
    }
  } catch (_) {}
}

function playMorsePip(freq, panValue, isLong) {
  if (!canSpawnVoice()) return;
  try {
    const t = ctx.currentTime || 0;
    const dur = isLong ? 0.24 : 0.095;
    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const g = ctx.createGain();
    const pan = createStereoPanNode(panValue);

    oscA.type = 'sine';
    oscB.type = 'sine';
    // Shift high enemy telegraph (e.g. 880Hz) down to a gentle 440Hz tone
    const scaled = freq > 520 ? freq * 0.5 : freq;
    const f = clamp(scaled, 260, 520);
    safeParamSet(oscA.frequency, f, t);
    safeParamSet(oscB.frequency, f + 3.0, t); // Gentle heterodyne pulse

    safeParamSet(g.gain, 0.001, t);
    safeParamLinear(g.gain, 0.032, t + 0.012);
    safeParamExp(g.gain, 0.0001, t + dur);

    safeConnect(oscA, g);
    safeConnect(oscB, g);
    if (pan) {
      safeConnect(g, pan);
      safeConnect(pan, masterGain);
    } else {
      safeConnect(g, masterGain);
    }

    oscA.start(t);
    oscB.start(t);
    oscA.stop(t + dur + 0.01);
    oscB.stop(t + dur + 0.01);
    registerVoiceCleanup(oscA, [oscA, oscB, g, pan], t + dur + 0.01);
  } catch (_) {}
}

function playGeigerClick(panValue) {
  if (!canSpawnVoice() || !noiseBuffer) return;
  try {
    const t = ctx.currentTime || 0;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    safeParamSet(bp.frequency, 1800, t);
    safeParamSet(bp.Q, 2.2, t);
    const g = ctx.createGain();
    const pan = createStereoPanNode(panValue);
    safeParamSet(g.gain, 0.03, t);
    safeParamExp(g.gain, 0.0001, t + 0.025);

    safeConnect(src, bp);
    safeConnect(bp, g);
    if (pan) {
      safeConnect(g, pan);
      safeConnect(pan, masterGain);
    } else {
      safeConnect(g, masterGain);
    }
    src.start(t, Math.random() * 0.5, 0.03);
    src.stop(t + 0.03);
    registerVoiceCleanup(src, [src, bp, g, pan], t + 0.03);
  } catch (_) {}
}

// --- Event Sound Effects ---

function sfxGraft(panVal) {
  if (!canSpawnVoice(true)) return;
  const t = ctx.currentTime || 0;
  try {
    const pan = createStereoPanNode(panVal);
    const dst = pan || masterGain;
    if (pan) safeConnect(pan, masterGain);

    // Metallic clank + warm FM weld snap
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modG = ctx.createGain();
    const g = ctx.createGain();
    carrier.type = 'triangle';
    mod.type = 'sine';
    safeParamSet(carrier.frequency, 185, t);
    safeParamExp(carrier.frequency, 82, t + 0.16);
    safeParamSet(mod.frequency, 360, t);
    safeParamSet(modG.gain, 160, t);
    safeParamExp(modG.gain, 8, t + 0.14);
    safeParamSet(g.gain, 0.24, t);
    safeParamExp(g.gain, 0.0001, t + 0.22);

    safeConnect(mod, modG);
    safeConnect(modG, carrier.frequency);
    safeConnect(carrier, g);
    safeConnect(g, dst);
    carrier.start(t);
    mod.start(t);
    carrier.stop(t + 0.23);
    mod.stop(t + 0.23);
    registerVoiceCleanup(carrier, [carrier, mod, modG, g, pan], t + 0.23);

    if (noiseBuffer) {
      const arc = ctx.createBufferSource();
      arc.buffer = noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      safeParamSet(bp.frequency, 1600, t);
      safeParamSet(bp.Q, 1.4, t);
      const ag = ctx.createGain();
      safeParamSet(ag.gain, 0.09, t);
      safeParamExp(ag.gain, 0.0001, t + 0.14);
      safeConnect(arc, bp);
      safeConnect(bp, ag);
      safeConnect(ag, dst);
      arc.start(t, Math.random() * 0.3, 0.15);
      arc.stop(t + 0.15);
      registerVoiceCleanup(arc, [arc, bp, ag], t + 0.15);
    }
  } catch (_) {}
}

function sfxRazorCut(panVal) {
  if (!canSpawnVoice()) return;
  const t = ctx.currentTime || 0;
  try {
    const pan = createStereoPanNode(panVal);
    const dst = pan || masterGain;
    if (pan) safeConnect(pan, masterGain);

    // Lowpass-swept plasma hum (replacing raw 1950Hz sawtooth)
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'triangle';
    safeParamSet(osc.frequency, 480, t);
    safeParamExp(osc.frequency, 130, t + 0.15);
    lp.type = 'lowpass';
    safeParamSet(lp.frequency, 1100, t);
    safeParamExp(lp.frequency, 240, t + 0.15);
    safeParamSet(lp.Q, 1.5, t);
    safeParamSet(g.gain, 0.001, t);
    safeParamLinear(g.gain, 0.11, t + 0.008);
    safeParamExp(g.gain, 0.0001, t + 0.16);
    safeConnect(osc, lp);
    safeConnect(lp, g);
    safeConnect(g, dst);
    osc.start(t);
    osc.stop(t + 0.17);
    registerVoiceCleanup(osc, [osc, lp, g, pan], t + 0.17);

    if (noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      safeParamSet(bp.frequency, 1600, t);
      safeParamExp(bp.frequency, 480, t + 0.14);
      safeParamSet(bp.Q, 1.6, t);
      const ng = ctx.createGain();
      safeParamSet(ng.gain, 0.09, t);
      safeParamExp(ng.gain, 0.0001, t + 0.15);
      safeConnect(src, bp);
      safeConnect(bp, ng);
      safeConnect(ng, dst);
      src.start(t, Math.random() * 0.4, 0.16);
      src.stop(t + 0.16);
      registerVoiceCleanup(src, [src, bp, ng], t + 0.16);
    }
  } catch (_) {}
}

function sfxThermalShock(panVal, power = 1) {
  if (!canSpawnVoice(true)) return;
  const t = ctx.currentTime || 0;
  const pwr = clamp(power, 0.7, 2.2);
  try {
    const pan = createStereoPanNode(panVal);
    const dst = pan || masterGain;
    if (pan) safeConnect(pan, masterGain);

    // Sub-bass impact
    const sub = ctx.createOscillator();
    const subG = ctx.createGain();
    sub.type = 'sine';
    safeParamSet(sub.frequency, 115, t);
    safeParamExp(sub.frequency, 26, t + 0.36);
    safeParamSet(subG.gain, 0.34 * clamp(pwr, 0.8, 1.3), t);
    safeParamExp(subG.gain, 0.0001, t + 0.4);
    safeConnect(sub, subG);
    safeConnect(subG, dst);
    registerVoiceCleanup(sub, [sub, subG], t + 0.42);
    sub.start(t);
    sub.stop(t + 0.42);

    // Soft wind-chime crystal cluster (900-2400Hz pure sines)
    const glassFreqs = [920, 1180, 1460, 1780, 2080, 2360];
    for (let i = 0; i < glassFreqs.length; i++) {
      const start = t + i * 0.016;
      const dur = 0.28 + (i % 3) * 0.1;
      const gOsc = ctx.createOscillator();
      const gGain = ctx.createGain();
      gOsc.type = 'sine';
      const jitter = 1 + (Math.random() - 0.5) * 0.03;
      safeParamSet(gOsc.frequency, glassFreqs[i] * jitter, start);
      safeParamExp(gOsc.frequency, glassFreqs[i] * jitter * 0.96, start + dur);
      safeParamSet(gGain.gain, 0.001, start);
      safeParamLinear(gGain.gain, 0.045, start + 0.012);
      safeParamExp(gGain.gain, 0.0001, start + dur);
      safeConnect(gOsc, gGain);
      safeConnect(gGain, dst);
      const isLast = i === glassFreqs.length - 1;
      registerVoiceCleanup(gOsc, isLast ? [gOsc, gGain, pan] : [gOsc, gGain], start + dur + 0.01);
      gOsc.start(start);
      gOsc.stop(start + dur + 0.01);
    }

    if (noiseBuffer) {
      const shard = ctx.createBufferSource();
      shard.buffer = noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      safeParamSet(bp.frequency, 1500, t);
      safeParamSet(bp.Q, 1.2, t);
      const sg = ctx.createGain();
      safeParamSet(sg.gain, 0.08, t);
      safeParamExp(sg.gain, 0.0001, t + 0.25);
      safeConnect(shard, bp);
      safeConnect(bp, sg);
      safeConnect(sg, dst);
      registerVoiceCleanup(shard, [shard, bp, sg], t + 0.26);
      shard.start(t, Math.random() * 0.4, 0.26);
      shard.stop(t + 0.26);
    }
  } catch (_) {}
}

function sfxSpoofEmp(panVal) {
  if (!canSpawnVoice(true)) return;
  const t = ctx.currentTime || 0;
  try {
    // Route through soloChannel as well if vacuumSilence is active so Act III finale drop shatters silence
    const outBus = (state.beat.vacuumSilence || 0) > 0.25 ? soloChannel : masterGain;
    const pan = createStereoPanNode(panVal);
    const dst = pan || outBus;
    if (pan) safeConnect(pan, outBus);

    // Deep Sub-Drop Pulse
    const sub = ctx.createOscillator();
    const subG = ctx.createGain();
    sub.type = 'sine';
    safeParamSet(sub.frequency, 155, t);
    safeParamExp(sub.frequency, 26, t + 0.58);
    safeParamSet(subG.gain, 0.38, t);
    safeParamExp(subG.gain, 0.0001, t + 0.64);
    safeConnect(sub, subG);
    safeConnect(subG, dst);
    sub.start(t);
    sub.stop(t + 0.65);
    registerVoiceCleanup(sub, [sub, subG, pan], t + 0.65);

    // Warm filtered radio interference sweep (tamed mids)
    const carrier = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoG = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    const cg = ctx.createGain();
    carrier.type = 'triangle';
    lfo.type = 'sine';
    safeParamSet(carrier.frequency, 640, t);
    safeParamExp(carrier.frequency, 135, t + 0.42);
    safeParamSet(lfo.frequency, 24, t);
    safeParamSet(lfoG.gain, 120, t);
    lp.type = 'lowpass';
    safeParamSet(lp.frequency, 1200, t);
    safeParamExp(lp.frequency, 200, t + 0.42);
    safeParamSet(lp.Q, 1.2, t);
    safeParamSet(cg.gain, 0.001, t);
    safeParamLinear(cg.gain, 0.085, t + 0.012);
    safeParamExp(cg.gain, 0.0001, t + 0.45);
    safeConnect(lfo, lfoG);
    safeConnect(lfoG, carrier.frequency);
    safeConnect(carrier, lp);
    safeConnect(lp, cg);
    safeConnect(cg, dst);
    carrier.start(t);
    lfo.start(t);
    carrier.stop(t + 0.46);
    lfo.stop(t + 0.46);
    registerVoiceCleanup(carrier, [carrier, lfo, lfoG, lp, cg], t + 0.46);
  } catch (_) {}
}

function sfxSpineDecouple(power = 1.2) {
  if (!canSpawnVoice(true)) return;
  const t = ctx.currentTime || 0;
  const big = power >= 1.8;
  try {
    // Heavy iron pin ejection clunk
    const pin = ctx.createOscillator();
    const pinG = ctx.createGain();
    pin.type = 'triangle';
    safeParamSet(pin.frequency, 240, t);
    safeParamExp(pin.frequency, 52, t + 0.14);
    safeParamSet(pinG.gain, 0.30, t);
    safeParamExp(pinG.gain, 0.0001, t + 0.18);
    safeConnect(pin, pinG);
    safeConnect(pinG, masterGain);
    pin.start(t);
    pin.stop(t + 0.19);
    registerVoiceCleanup(pin, [pin, pinG], t + 0.19);

    // Warm turbine ion overdrive whoosh
    const jet = ctx.createOscillator();
    const jetF = ctx.createBiquadFilter();
    const jetG = ctx.createGain();
    jet.type = 'sawtooth';
    safeParamSet(jet.frequency, 140, t);
    safeParamExp(jet.frequency, big ? 580 : 440, t + 0.42);
    jetF.type = 'lowpass';
    safeParamSet(jetF.frequency, 420, t);
    safeParamExp(jetF.frequency, 1400, t + 0.42);
    safeParamSet(jetF.Q, 1.2, t);
    safeParamSet(jetG.gain, 0.001, t);
    safeParamLinear(jetG.gain, big ? 0.12 : 0.095, t + 0.04);
    safeParamExp(jetG.gain, 0.0001, t + 0.52);

    safeConnect(jet, jetF);
    safeConnect(jetF, jetG);
    safeConnect(jetG, masterGain);
    jet.start(t);
    jet.stop(t + 0.54);
    registerVoiceCleanup(jet, [jet, jetF, jetG], t + 0.54);
  } catch (_) {}
}

function sfxBackfire() {
  if (!canSpawnVoice(true)) return;
  const t = ctx.currentTime || 0;
  try {
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    safeParamSet(osc.frequency, 118, t);
    safeParamExp(osc.frequency, 34, t + 0.45);
    lp.type = 'lowpass';
    safeParamSet(lp.frequency, 320, t);
    safeParamExp(lp.frequency, 110, t + 0.45);

    // Sputtering choke envelope
    safeParamSet(g.gain, 0.24, t);
    safeParamLinear(g.gain, 0.04, t + 0.1);
    safeParamLinear(g.gain, 0.18, t + 0.18);
    safeParamLinear(g.gain, 0.03, t + 0.28);
    safeParamLinear(g.gain, 0.14, t + 0.34);
    safeParamExp(g.gain, 0.0001, t + 0.48);

    safeConnect(osc, lp);
    safeConnect(lp, g);
    safeConnect(g, masterGain);
    osc.start(t);
    osc.stop(t + 0.5);
    registerVoiceCleanup(osc, [osc, lp, g], t + 0.5);
  } catch (_) {}
}

function sfxBellShatter(panVal) {
  if (!canSpawnVoice(true)) return;
  const t = ctx.currentTime || 0;
  try {
    const pan = createStereoPanNode(panVal);
    const dst = pan || masterGain;
    if (pan) safeConnect(pan, masterGain);

    // Warm Reverse FM Bronze Bell Resonance + Shatter
    const partials = [220, 330, 440, 594, 858, 1188];
    for (let i = 0; i < partials.length; i++) {
      const carrier = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const modG = ctx.createGain();
      const g = ctx.createGain();
      carrier.type = 'sine';
      mod.type = 'sine';
      safeParamSet(carrier.frequency, partials[i], t);
      safeParamSet(mod.frequency, partials[i] * 1.414, t);
      safeParamSet(modG.gain, 180, t);
      safeParamExp(modG.gain, 15, t + 0.95);

      // Reverse swell then ring out
      safeParamSet(g.gain, 0.001, t);
      safeParamLinear(g.gain, 0.085 / (1 + i * 0.2), t + 0.09);
      safeParamExp(g.gain, 0.0001, t + 1.1);

      safeConnect(mod, modG);
      safeConnect(modG, carrier.frequency);
      safeConnect(carrier, g);
      safeConnect(g, dst);
      carrier.start(t);
      mod.start(t);
      carrier.stop(t + 1.12);
      mod.stop(t + 1.12);
      registerVoiceCleanup(carrier, [carrier, mod, modG, g, i === 0 ? pan : null], t + 1.12);
    }

    if (noiseBuffer) {
      const burst = ctx.createBufferSource();
      burst.buffer = noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      safeParamSet(bp.frequency, 1200, t + 0.06);
      safeParamSet(bp.Q, 1.0, t + 0.06);
      const bg = ctx.createGain();
      safeParamSet(bg.gain, 0.001, t);
      safeParamLinear(bg.gain, 0.14, t + 0.09);
      safeParamExp(bg.gain, 0.0001, t + 0.55);
      safeConnect(burst, bp);
      safeConnect(bp, bg);
      safeConnect(bg, dst);
      burst.start(t, 0, 0.56);
      burst.stop(t + 0.56);
      registerVoiceCleanup(burst, [burst, bp, bg], t + 0.56);
    }
  } catch (_) {}
}

function sfxBossBeam(panVal) {
  if (!canSpawnVoice()) return;
  const t = ctx.currentTime || 0;
  try {
    const pan = createStereoPanNode(panVal);
    const dst = pan || masterGain;
    if (pan) safeConnect(pan, masterGain);

    // Lowpass-filtered warm beam sweep (tamed harsh mids)
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc2.type = 'triangle';
    safeParamSet(osc.frequency, 520, t);
    safeParamExp(osc.frequency, 130, t + 0.42);
    safeParamSet(osc2.frequency, 260, t);
    safeParamExp(osc2.frequency, 85, t + 0.42);
    lp.type = 'lowpass';
    safeParamSet(lp.frequency, 1300, t);
    safeParamExp(lp.frequency, 240, t + 0.42);
    safeParamSet(lp.Q, 1.4, t);
    safeParamSet(g.gain, 0.001, t);
    safeParamLinear(g.gain, 0.11, t + 0.012);
    safeParamExp(g.gain, 0.0001, t + 0.45);
    safeConnect(osc, lp);
    safeConnect(osc2, lp);
    safeConnect(lp, g);
    safeConnect(g, dst);
    osc.start(t);
    osc2.start(t);
    osc.stop(t + 0.46);
    osc2.stop(t + 0.46);
    registerVoiceCleanup(osc, [osc, osc2, lp, g, pan], t + 0.46);
  } catch (_) {}
}

function sfxExplosion(panVal, power = 1) {
  if (!canSpawnVoice()) return;
  const t = ctx.currentTime || 0;
  const pwr = clamp(power, 0.5, 1.8);
  try {
    const pan = createStereoPanNode(panVal);
    const dst = pan || masterGain;
    if (pan) safeConnect(pan, masterGain);

    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sine';
    safeParamSet(sub.frequency, 115, t);
    safeParamExp(sub.frequency, 28, t + 0.25);
    safeParamSet(sg.gain, 0.32 * pwr, t);
    safeParamExp(sg.gain, 0.0001, t + 0.28);
    safeConnect(sub, sg);
    safeConnect(sg, dst);
    registerVoiceCleanup(sub, noiseBuffer ? [sub, sg] : [sub, sg, pan], t + 0.3);
    sub.start(t);
    sub.stop(t + 0.3);

    if (noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      safeParamSet(lp.frequency, 950, t);
      safeParamExp(lp.frequency, 140, t + 0.32);
      const ng = ctx.createGain();
      safeParamSet(ng.gain, 0.22 * pwr, t);
      safeParamExp(ng.gain, 0.0001, t + 0.34);
      safeConnect(noise, lp);
      safeConnect(lp, ng);
      safeConnect(ng, dst);
      registerVoiceCleanup(noise, [noise, lp, ng, pan], t + 0.35);
      noise.start(t, Math.random() * 0.5, 0.35);
      noise.stop(t + 0.35);
    }
  } catch (_) {}
}

function sfxGraze(panVal) {
  if (!canSpawnVoice()) return;
  const t = ctx.currentTime || 0;
  try {
    const pan = createStereoPanNode(panVal);
    const dst = pan || masterGain;
    if (pan) safeConnect(pan, masterGain);

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    safeParamSet(osc.frequency, 900 + Math.random() * 300, t);
    safeParamExp(osc.frequency, 1650, t + 0.045);
    safeParamSet(g.gain, 0.05, t);
    safeParamExp(g.gain, 0.0001, t + 0.055);
    safeConnect(osc, g);
    safeConnect(g, dst);
    osc.start(t);
    osc.stop(t + 0.06);
    registerVoiceCleanup(osc, [osc, g, pan], t + 0.06);

    if (noiseBuffer) {
      const n = ctx.createBufferSource();
      n.buffer = noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      safeParamSet(bp.frequency, 2100, t);
      safeParamSet(bp.Q, 1.8, t);
      const ng = ctx.createGain();
      safeParamSet(ng.gain, 0.05, t);
      safeParamExp(ng.gain, 0.0001, t + 0.055);
      safeConnect(n, bp);
      safeConnect(bp, ng);
      safeConnect(ng, dst);
      n.start(t, Math.random() * 0.5, 0.06);
      n.stop(t + 0.06);
      registerVoiceCleanup(n, [n, bp, ng], t + 0.06);
    }
  } catch (_) {}
}

function sfxShieldRicochet(panVal) {
  if (!canSpawnVoice(false)) return;
  const t = ctx.currentTime || 0;
  try {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const pan = createStereoPanNode(panVal);
    osc.type = 'triangle';
    safeParamSet(osc.frequency, 1520 + Math.random() * 280, t);
    safeParamExp(osc.frequency, 640, t + 0.07);
    safeParamSet(g.gain, 0.11, t);
    safeParamExp(g.gain, 0.0001, t + 0.08);
    safeConnect(osc, g);
    if (pan) {
      safeConnect(g, pan);
      safeConnect(pan, masterGain);
    } else {
      safeConnect(g, masterGain);
    }
    osc.start(t);
    osc.stop(t + 0.09);
    registerVoiceCleanup(osc, [osc, g, pan], t + 0.09);
  } catch (_) {}
}

function sfxSynergyOn() {
  if (!canSpawnVoice(true)) return;
  const t = ctx.currentTime || 0;
  const notes = [440, 523.25, 659.25, 880];
  for (let i = 0; i < notes.length; i++) {
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const st = t + i * 0.055;
      osc.type = 'sine';
      safeParamSet(osc.frequency, notes[i], st);
      safeParamSet(g.gain, 0.0001, st);
      safeParamLinear(g.gain, 0.12, st + 0.02);
      safeParamExp(g.gain, 0.0001, st + 0.28);
      safeConnect(osc, g);
      safeConnect(g, masterGain);
      osc.start(st);
      osc.stop(st + 0.3);
      registerVoiceCleanup(osc, [osc, g], st + 0.3);
    } catch (_) {}
  }
}

function consumeEvents(now) {
  const events = state.events;
  if (!events || events.length === 0) return;

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (!ev || !ev.type) continue;

    if (!ctx || !graphReady) continue;

    const cooldown = EVENT_COOLDOWNS[ev.type] ?? 0.05;
    const last = eventLastTime[ev.type] ?? -999;
    if (now - last < cooldown) continue;
    eventLastTime[ev.type] = now;

    const panVal = worldPan(ev.x, ev.y);
    const power = ev.power ?? 1;

    switch (ev.type) {
      case 'GRAFT':
        sfxGraft(panVal);
        break;
      case 'RAZOR_CUT':
        sfxRazorCut(panVal);
        break;
      case 'THERMAL_SHOCK':
        sfxThermalShock(panVal, power);
        break;
      case 'SPOOF_EMP':
        sfxSpoofEmp(panVal);
        break;
      case 'SPINE_DECOUPLE':
        sfxSpineDecouple(power);
        break;
      case 'BACKFIRE':
        sfxBackfire();
        break;
      case 'BELL_SHATTER':
        sfxBellShatter(panVal);
        break;
      case 'BOSS_BEAM':
        sfxBossBeam(panVal);
        break;
      case 'EXPLOSION':
        sfxExplosion(panVal, power);
        break;
      case 'GRAZE':
        sfxGraze(panVal);
        break;
      case 'SHIELD_RICOCHET':
        sfxShieldRicochet(panVal);
        break;
      case 'SYNERGY_ON':
        sfxSynergyOn();
        break;
      default:
        break;
    }
  }
}

export function updateAudio(dt) {
  const safeDt = clamp(dt || 0, 0, 0.1);

  // Detect resetState()
  if (state.time < prevGameTime) {
    totalBeats = 0;
    lastScheduledStep = -1;
    wasHarmonicLocked = false;
    morseTimer = 0;
    morseStep = 0;
    geigerTimer = 0;
    for (const key in eventLastTime) {
      delete eventLastTime[key];
    }
  }
  prevGameTime = state.time;

  // 1. Speed-Driven BPM & Beat Phase (always runs even without AudioContext)
  const sr = clamp(state.speedRatio ?? 0.5, 0, 1);
  state.beat.bpm = lerp(112, 158, sr);

  const beatsPerSec = state.beat.bpm / 60;
  totalBeats += beatsPerSec * safeDt;
  const phase = totalBeats % 1;
  state.beat.phase = phase < 0 ? phase + 1 : phase;
  state.beat.beatWindow = state.beat.phase < 0.18 || state.beat.phase > 0.82;

  // 2. Scan Spine for Dynamic Stems
  let turbineCount = 0;
  let cryoCount = 0;
  let coilCount = 0;
  for (let i = 1; i < state.spine.length; i++) {
    const k = state.spine[i].kind;
    if (k === 'turbine') turbineCount++;
    else if (k === 'cryo') cryoCount++;
    else if (k === 'coil') coilCount++;
  }

  // 3. Scan Tethers for Max Tension & Harmonic Lock
  let maxTension = 0;
  const hasTethers = state.tethers && state.tethers.length > 0;
  if (hasTethers) {
    for (let i = 0; i < state.tethers.length; i++) {
      const tVal = state.tethers[i]?.tension ?? 0;
      if (tVal > maxTension) maxTension = tVal;
    }
  }
  const lockedNow = hasTethers && maxTension >= 0.72;
  state.beat.isHarmonicLocked = lockedNow;
  const justLocked = lockedNow && !wasHarmonicLocked;
  wasHarmonicLocked = lockedNow;

  // If Web Audio isn't active yet, skip synthesis gracefully
  if (!ctx || !graphReady) return;
  if (unlocked && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
    try {
      Promise.resolve(ctx.resume()).catch(() => {});
    } catch (_) {}
  }

  const now = ctx.currentTime || 0;

  // Mute switch support: smoothly ramp gains to 0 and skip triggering new one-shots
  if (state.muted) {
    safeParamTarget(masterGain.gain, 0, now, 0.03);
    safeParamTarget(soloChannel.gain, 0, now, 0.03);
    safeParamTarget(tinnitusGain.gain, 0, now, 0.03);
    safeParamTarget(queenToneGain.gain, 0, now, 0.03);
    safeParamTarget(tetherGain.gain, 0, now, 0.03);
    lastScheduledStep = Math.floor((totalBeats + 0.055 * beatsPerSec) * 4);
    return;
  }

  // Smoothly restore master & solo channel gains when unmuted
  safeParamTarget(masterGain.gain, 0.72, now, 0.04);
  safeParamTarget(soloChannel.gain, 0.9, now, 0.04);

  const earplug = clamp(state.beat.earplugMode ?? 0, 0, 1);
  const vacuum = clamp(state.beat.vacuumSilence ?? 0, 0, 1);
  const overdrive = (state.overdriveTimer ?? 0) > 0;
  const backfire = (state.backfireTimer ?? 0) > 0;
  const isDead = !!state.gameOver;

  // 4. Master Chain Modulation (Earplug 18kHz->180Hz + 150Hz Sub Hum + Vacuum Silence 0.001)
  const lpFreq = 18000 * Math.pow(180 / 18000, earplug);
  safeParamTarget(earplugLowpass.frequency, lpFreq, now, 0.05);
  safeParamTarget(earplugLowpass.Q, 1.0 + 0.8 * earplug, now, 0.05);
  safeParamTarget(tinnitusGain.gain, isDead ? 0 : 0.012 * earplug, now, 0.05);

  const silenceTarget = isDead ? 0.15 : lerp(1.0, 0.001, vacuum);
  safeParamTarget(silenceGain.gain, silenceTarget, now, 0.012);

  // Queen 440Hz Vacuum Warm Pure Tone on soloChannel
  const queenGainTarget = !isDead && vacuum > 0.04 ? 0.045 * vacuum : 0.0;
  safeParamTarget(queenToneGain.gain, queenGainTarget, now, 0.02);

  // 5. Continuous Warm V8 Engine Rumble
  const roadSpeed = clamp(state.roadSpeed ?? 48, 0, 140);
  let engFreq = lerp(38, 70, clamp(roadSpeed / 90, 0, 1));
  if (overdrive) engFreq += 20;
  if (backfire) engFreq = Math.max(26, engFreq - 14 + Math.sin(state.time * 28) * 6);
  safeParamTarget(engineOscA.frequency, engFreq, now, 0.04);
  safeParamTarget(engineOscB.frequency, engFreq * 1.008, now, 0.04);
  safeParamTarget(engineSubOsc.frequency, engFreq * 0.5, now, 0.04);

  let engCutoff = clamp(lerp(160, 420, sr) + (overdrive ? 60 : 0) + (state.beat.beatWindow ? 35 : 0), 160, 480);
  if (backfire) engCutoff = Math.max(120, engCutoff * 0.55);
  safeParamTarget(engineFilter.frequency, engCutoff, now, 0.04);
  safeParamTarget(engineGain.gain, isDead ? 0.02 : overdrive ? 0.08 : 0.075, now, 0.05);

  // 6. Tether String Antenna Pitch Glide on soloChannel (95Hz-680Hz, warm lowpass)
  const tetherFreq = clamp(95 * Math.pow(2, 1.85 * clamp(maxTension, 0, 1.0)), 95, 340);
  if (hasTethers && !isDead) {
    safeParamTarget(tetherOsc.frequency, tetherFreq, now, 0.02);
    safeParamTarget(tetherSubOsc.frequency, tetherFreq * 2, now, 0.02);
    safeParamTarget(tetherFilter.frequency, clamp(tetherFreq * 2.1, 220, 680), now, 0.025);
    const tGain = clamp(0.025 + 0.025 * clamp(maxTension, 0, 1.0) + (lockedNow ? 0.005 : 0), 0.025, 0.055);
    safeParamTarget(tetherGain.gain, tGain, now, 0.02);
  } else {
    safeParamTarget(tetherGain.gain, 0.0, now, 0.025);
  }

  if (justLocked && !isDead) {
    playHarmonicLockChord(tetherFreq);
  }

  // 7. Lookahead 16th-Note Sequencer (Dynamic Stems)
  if (!isDead) {
    const lookaheadBeats = 0.055 * beatsPerSec;
    const stems = { turbine: turbineCount, cryo: cryoCount, coil: coilCount };
    while ((lastScheduledStep + 1) * 0.25 <= totalBeats + lookaheadBeats) {
      lastScheduledStep++;
      const stepBeats = lastScheduledStep * 0.25;
      const offsetSec = Math.max(0, (stepBeats - totalBeats) / Math.max(0.1, beatsPerSec));
      scheduleBeatStep(lastScheduledStep, now + offsetSec, stems, overdrive);
    }
  }

  // 8. Enemy Shortwave Morse Telegraph (Stereo-Panned, gentle 440Hz & wider spacing)
  const enemyFreq = state.beat.activeEnemyFreq || 0;
  if (enemyFreq > 0 && !isDead) {
    morseTimer -= safeDt;
    if (morseTimer <= 0) {
      let panVal = 0;
      if (state.enemies && state.enemies.length > 0) {
        let target = null;
        for (let i = 0; i < state.enemies.length; i++) {
          const e = state.enemies[i];
          if (e && ((e.telegraphTimer || 0) > 0 || (e.freq || 0) > 0)) {
            target = e;
            break;
          }
        }
        if (target) panVal = worldPan(target.x, target.y);
      }
      const isLong = morseStep % 4 === 3;
      playMorsePip(enemyFreq, panVal, isLong);
      morseStep++;
      morseTimer = isLong ? 0.42 : 0.24;
    }
  } else {
    morseTimer = 0;
    morseStep = 0;
  }

  // Act II Offscreen Enemy Stereo Geiger Warning
  if (state.act === 2 && !isDead && state.enemies && state.enemies.length > 0) {
    geigerTimer -= safeDt;
    if (geigerTimer <= 0) {
      for (let i = 0; i < state.enemies.length; i++) {
        const e = state.enemies[i];
        if (!e || e.kind === 'mirage') continue;
        if (Math.abs(e.x - state.cam.x) > 36) {
          playGeigerClick(worldPan(e.x, e.y));
          geigerTimer = 0.38;
          break;
        }
      }
    }
  }

  // 9. Consume State Events with Micro-Throttling
  consumeEvents(now);
}
