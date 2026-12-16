// src/state.js — Shared GameState contract, constants, math helpers, and entity factories

export const COS30 = Math.cos(Math.PI / 6);
export const SIN30 = 0.5;
export const BASE_ROAD_SPEED = 48;
export const GRAVITY = 38;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function rand(lo, hi) {
  return lo + Math.random() * (hi - lo);
}

export function randInt(lo, hi) {
  return Math.floor(rand(lo, hi + 1));
}

export function normalize3(x, y, z) {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

export const SUN = normalize3(0.28, -0.46, 0.84);

export function pointToSegmentDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-8) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
  const cx = ax + dx * t;
  const cy = ay + dy * t;
  return Math.hypot(px - cx, py - cy);
}

export function whipMult(k) {
  return 1.0 + 0.32 * Math.pow(k, 1.25);
}

let nextEntityId = 1;
export function allocId() {
  return nextEntityId++;
}

const SPINE_SPECS = {
  head: { lx: 4.5, ly: 2.35, lz: 1.85, mass: 16.0, hp: 250, temp: 0.48 },
  cryo: { lx: 3.5, ly: 2.15, lz: 1.75, mass: 6.5, hp: 140, temp: -0.2 },
  turbine: { lx: 3.4, ly: 2.1, lz: 1.55, mass: 5.0, hp: 130, temp: 0.55 },
  coil: { lx: 3.5, ly: 2.15, lz: 1.85, mass: 5.5, hp: 135, temp: 0.3 },
};

export function createSpineSegment(kind = 'turbine', x = 0, y = 0) {
  const spec = SPINE_SPECS[kind] || SPINE_SPECS.turbine;
  return {
    id: allocId(),
    kind,
    x,
    y,
    z: spec.lz * 0.5 + 0.2,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    roll: 0,
    pitch: 0,
    lx: spec.lx,
    ly: spec.ly,
    lz: spec.lz,
    mass: spec.mass,
    temp: spec.temp,
    brittle: 0,
    charge: 0,
    meltTimer: 0,
    hitFlash: 0,
    bouncePhase: rand(0, Math.PI * 2),
    dustTimer: rand(0, 0.06),
    hp: spec.hp,
    maxHp: spec.hp,
  };
}

export const state = {
  time: 0,
  act: 1,
  hitStopTimer: 0,
  roadSpeed: BASE_ROAD_SPEED,
  speedRatio: 0.5,
  overdriveTimer: 0,
  overdriveCd: 0,
  qBombCd: 0,
  backfireTimer: 0,
  damageFlash: 0,
  headFireCd: 0,
  tutorialTimer: 8.5,
  muted: false,
  gameOver: false,
  victory: false,
  started: true,

  cam: { x: -5.5, y: 0, shake: 0 },
  view: { W: 1280, H: 720, DPR: 1, scale: 9, offscreenX: 140 },
  input: {
    keys: {},
    mouseX: 0,
    mouseY: 0,
    worldMouseX: 0,
    worldMouseY: 0,
    mouseDown: false,
    manualFireCd: 0,
    hoverTarget: null,
    hoverKind: null,
  },
  beat: {
    bpm: 120,
    phase: 0,
    pulseStrips: [],
    activeEnemyFreq: 0,
    isHarmonicLocked: false,
    earplugMode: 0,
    vacuumSilence: 0,
    beatWindow: false,
  },

  spine: [],
  tethers: [],
  liveModules: [],
  enemies: [],
  boss: null,
  wrecks: [],
  bullets: [],
  particles: [],
  shockwaves: [],
  debris: [],
  muzzleFlashes: [],
  harpoons: [],
  saltPillars: [],
  events: [],
  popups: [],

  scenery: {
    roadPatches: [],
    props: [],
    windLines: [],
    roadScroll: 0,
  },

  stats: {
    kills: 0,
    grafts: 0,
    thermalShocks: 0,
    spoofs: 0,
    maxSpine: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    comboTimer: 0,
  },
};

export function pushEvent(type, x = 0, y = 0, extra = {}) {
  state.events.push({ type, x, y, ...extra });
}

export function pushPopup(text, x, y, z = 1.6, color = '#fff3bf') {
  if (!Array.isArray(state.popups)) state.popups = [];
  if (state.popups.length >= 24) state.popups.shift();
  state.popups.push({ text, x, y, z, color, life: 0, maxLife: 0.95 });
}

function initSceneryData() {
  const span = Math.max(state.view.offscreenX + 35, 185);
  const roadPatches = [];
  const props = [];
  const windLines = [];

  for (let i = 0; i < 48; i++) {
    roadPatches.push({
      x: rand(-span, span),
      y: rand(-7.6, 7.6),
      lx: rand(2.2, 6.5),
      ly: rand(1.1, 3.0),
      shade: rand(0.84, 0.96),
    });
  }

  for (let i = 0; i < 44; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    props.push({
      kind: 'post',
      x: rand(-span, span),
      y: side * rand(9.8, 11.6),
      lx: 0.45,
      ly: 0.45,
      lz: rand(1.6, 2.5),
      color: '#495057',
    });
  }

  for (let i = 0; i < 64; i++) {
    const side = Math.random() < 0.5 ? 1 : -1;
    const lx = rand(1.4, 4.0);
    const ly = rand(1.4, 3.6);
    const lz = rand(1.0, 2.8);
    props.push({
      kind: 'rock',
      x: rand(-span, span),
      y: side * rand(12.0, 50),
      lx,
      ly,
      lz,
      topBlock: Math.random() < 0.58,
      color: Math.random() < 0.5 ? '#5c677d' : '#4a5568',
    });
  }

  for (let i = 0; i < 16; i++) {
    const side = Math.random() < 0.5 ? 1 : -1;
    props.push({
      kind: 'wreck',
      x: rand(-span, span),
      y: side * rand(13.0, 34),
      lx: rand(2.4, 3.4),
      ly: rand(1.4, 1.8),
      lz: rand(0.9, 1.25),
      yaw: rand(-0.6, 0.6),
      roll: rand(-0.25, 0.25),
      color: Math.random() < 0.5 ? '#3b4252' : '#2e3440',
    });
  }

  for (let i = 0; i < 140; i++) {
    const onRoad = Math.random() < 0.2;
    const side = Math.random() < 0.5 ? 1 : -1;
    props.push({
      kind: 'pebble',
      x: rand(-span, span),
      y: onRoad ? rand(-8.6, 8.6) : side * rand(9.4, 52),
      lx: rand(0.28, 0.72),
      ly: rand(0.28, 0.72),
      lz: rand(0.16, 0.36),
      color: Math.random() < 0.5 ? '#718096' : '#4a5568',
    });
  }

  for (let i = 0; i < 22; i++) {
    windLines.push({
      x: rand(0, 1),
      y: rand(0, 1),
      len: rand(70, 180),
      speed: rand(0.65, 1.3),
      alpha: rand(0.06, 0.14),
    });
  }

  state.scenery.roadPatches = roadPatches;
  state.scenery.props = props;
  state.scenery.windLines = windLines;
  state.scenery.roadScroll = 0;
}

function createInitialLiveModule(kind, x, y) {
  const spec = SPINE_SPECS[kind] || SPINE_SPECS.turbine;
  return {
    id: allocId(),
    kind,
    x,
    y,
    z: spec.lz * 0.45 + 0.15,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: rand(-0.2, 0.2),
    roll: 0,
    pitch: 0,
    lx: spec.lx * 0.78,
    ly: spec.ly * 0.78,
    lz: spec.lz * 0.78,
    mass: spec.mass,
    temp: spec.temp,
    brittle: 0,
    charge: 0,
    hp: spec.hp,
    maxHp: spec.hp,
    pulsePhase: rand(0, Math.PI * 2),
  };
}

function createInitialEnemy(kind, x, y) {
  return {
    id: allocId(),
    kind,
    x,
    y,
    z: 0.72,
    vx: 14,
    vy: 0,
    vz: 0,
    yaw: 0,
    roll: 0,
    pitch: 0,
    lx: 2.5,
    ly: 1.5,
    lz: 1.05,
    mass: 3.0,
    hp: 45,
    maxHp: 45,
    temp: 0.2,
    brittle: 0,
    charge: 0,
    slowTimer: 0,
    stunTimer: 0,
    hitFlash: 0,
    bouncePhase: rand(0, Math.PI * 2),
    dustTimer: rand(0, 0.08),
    telegraphTimer: 0,
    hookedTimer: 0,
    freq: 0,
    fireCd: rand(0.6, 1.4),
    pairId: 0,
    flankSide: y >= 0 ? 1 : -1,
    state: 'stalk',
    stateTimer: rand(1.8, 3.6),
    isMirage: kind === 'mirage',
    alpha: kind === 'mirage' ? 0.45 : 1.0,
    pulsePhase: rand(0, Math.PI * 2),
  };
}

export function resetState() {
  state.time = 0;
  state.act = 1;
  state.hitStopTimer = 0;
  state.roadSpeed = BASE_ROAD_SPEED;
  state.speedRatio = 0.5;
  state.overdriveTimer = 0;
  state.overdriveCd = 0;
  state.qBombCd = 0;
  state.backfireTimer = 0;
  state.damageFlash = 0;
  state.headFireCd = 0;
  state.tutorialTimer = 8.5;
  state.gameOver = false;
  state.victory = false;
  state.started = true;

  state.cam.x = -5.5;
  state.cam.y = 0;
  state.cam.shake = 0;

  state.input.keys = {};
  state.input.mouseDown = false;
  state.input.manualFireCd = 0;
  state.input.hoverTarget = null;
  state.input.hoverKind = null;

  state.beat.bpm = 120;
  state.beat.phase = 0;
  state.beat.pulseStrips = [];
  state.beat.activeEnemyFreq = 0;
  state.beat.isHarmonicLocked = false;
  state.beat.earplugMode = 0;
  state.beat.vacuumSilence = 0;
  state.beat.beatWindow = false;

  state.spine = [createSpineSegment('head', 6, 0)];
  state.tethers = [];
  state.liveModules = [];
  state.enemies = [];
  state.boss = null;
  state.wrecks = [];
  state.bullets = [];
  state.particles = [];
  state.shockwaves = [];
  state.debris = [];
  state.muzzleFlashes = [];
  state.harpoons = [];
  state.saltPillars = [];
  state.events = [];
  state.popups = [];

  state.stats.kills = 0;
  state.stats.grafts = 0;
  state.stats.thermalShocks = 0;
  state.stats.spoofs = 0;
  state.stats.maxSpine = 0;
  state.stats.score = 0;
  state.stats.combo = 0;
  state.stats.maxCombo = 0;
  state.stats.comboTimer = 0;

  initSceneryData();

  // Seed opening wave just outside viewport edges for immediate action
  const edgeOffset = Math.max(state.view.offscreenX, 120);
  state.liveModules.push(
    createInitialLiveModule('turbine', state.cam.x + edgeOffset * 0.72, -5.2),
    createInitialLiveModule('cryo', state.cam.x + edgeOffset * 0.96, 5.4)
  );
  state.enemies.push(
    createInitialEnemy('cutter', state.cam.x - edgeOffset * 0.65, -4.8),
    createInitialEnemy('cutter', state.cam.x - edgeOffset * 0.78, 4.8)
  );
}

resetState();
