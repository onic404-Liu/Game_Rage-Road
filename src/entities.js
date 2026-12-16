// src/entities.js — Living function pods, Hertz Nail-Choir AI, twin Leviathan bosses, and SPOOF_EMP consumer

import { state, clamp, lerp, rand, randInt, pushEvent, allocId } from './state.js';

const MODULE_SPECS = {
  cryo: { lx: 3.5 * 0.78, ly: 2.15 * 0.78, lz: 1.75 * 0.78, mass: 6.5, hp: 140, temp: -0.2 },
  turbine: { lx: 3.4 * 0.78, ly: 2.1 * 0.78, lz: 1.55 * 0.78, mass: 5.0, hp: 130, temp: 0.55 },
  coil: { lx: 3.5 * 0.78, ly: 2.15 * 0.78, lz: 1.85 * 0.78, mass: 5.5, hp: 135, temp: 0.3 },
};

const ENEMY_SPECS = {
  cutter: { lx: 2.35, ly: 1.45, lz: 1.0, mass: 2.6, hp: 42, speed: 23.0, temp: 0.25 },
  anchor: { lx: 2.85, ly: 1.72, lz: 1.25, mass: 4.0, hp: 66, speed: 18.0, temp: 0.3 },
  kettle: { lx: 2.55, ly: 1.58, lz: 1.18, mass: 3.4, hp: 38, speed: 25.0, temp: 0.75 },
  mirage: { lx: 2.5, ly: 1.5, lz: 1.05, mass: 0.5, hp: 14, speed: 26.5, temp: 0.1 },
  bastion: { lx: 3.3, ly: 2.0, lz: 1.55, mass: 5.8, hp: 105, speed: 19.5, temp: 0.4 },
};

const MODULE_KINDS = ['turbine', 'cryo', 'coil'];

// Internal wave/boss tracking; automatically resets whenever state.time resets
let lastSeenTime = 0;
let moduleSpawnTimer = 4.5;
let enemySpawnTimer = 2.0;
let pendulumSpawned = false;
let pendulumDefeated = false;
let queenSpawned = false;
let queenLeadHistory = [];

function resetInternalTrackers() {
  moduleSpawnTimer = 4.5;
  enemySpawnTimer = 2.0;
  pendulumSpawned = false;
  pendulumDefeated = false;
  queenSpawned = false;
  queenLeadHistory = [];
}

function getHead() {
  return state.spine[0] || { x: 6, y: 0, z: 1.1, vx: 0, vy: 0, lx: 4.5, ly: 2.35, lz: 1.85, temp: 0.5 };
}

function getTail() {
  return state.spine[state.spine.length - 1] || getHead();
}

function emitParticles(kind, x, y, z, count, opts = {}) {
  for (let i = 0; i < count; i++) {
    state.particles.push({
      kind,
      x: x + rand(-0.4, 0.4),
      y: y + rand(-0.4, 0.4),
      z: z + rand(-0.2, 0.4),
      vx: (opts.vx ?? 0) + rand(-6, 6),
      vy: (opts.vy ?? 0) + rand(-6, 6),
      vz: (opts.vz ?? 4) + rand(0, 7),
      size: rand(opts.minSize ?? 0.25, opts.maxSize ?? 0.65),
      color: opts.color || (kind === 'spark' ? '#ffd43b' : kind === 'fire' ? '#ff922b' : '#868e96'),
      life: 0,
      maxLife: rand(0.25, 0.65),
    });
  }
}

function emitShockwave(x, y, maxRadius, color = '#ff922b') {
  state.shockwaves.push({
    x,
    y,
    z: 0.15,
    radius: 0.5,
    maxRadius,
    color,
    life: 0,
    maxLife: 0.45,
  });
}

function pickModuleKind() {
  const head = getHead();
  if (head.temp < 0.05 && Math.random() < 0.55) return 'turbine';
  if (state.act === 3 && Math.random() < 0.42) return 'cryo';
  return MODULE_KINDS[randInt(0, MODULE_KINDS.length - 1)];
}

export function spawnLiveModule(kind, x, y, vx = 0, vy = 0, vz = 0) {
  const k = MODULE_SPECS[kind] ? kind : pickModuleKind();
  const spec = MODULE_SPECS[k];
  const mod = {
    id: allocId(),
    kind: k,
    x,
    y: clamp(y, -13.5, 13.5),
    z: spec.lz * 0.45 + 0.15 + (vz > 0 ? 0.5 : 0),
    vx,
    vy,
    vz,
    yaw: rand(-0.22, 0.22),
    roll: 0,
    pitch: 0,
    lx: spec.lx,
    ly: spec.ly,
    lz: spec.lz,
    mass: spec.mass,
    temp: spec.temp,
    brittle: 0,
    charge: 0,
    hp: spec.hp,
    maxHp: spec.hp,
    pulsePhase: rand(0, Math.PI * 2),
  };
  state.liveModules.push(mod);
  return mod;
}

function createEnemyObj(kind, x, y, pairId = 0) {
  const spec = ENEMY_SPECS[kind] || ENEMY_SPECS.cutter;
  const actHpScale = state.act === 3 ? 1.25 : state.act === 2 ? 1.1 : 1.0;
  const maxHp = Math.round(spec.hp * actHpScale);
  return {
    id: allocId(),
    kind,
    x,
    y: clamp(y, -14.2, 14.2),
    z: spec.lz * 0.5 + 0.16,
    vx: spec.speed * 0.9,
    vy: 0,
    vz: 0,
    yaw: 0,
    roll: 0,
    pitch: 0,
    lx: spec.lx,
    ly: spec.ly,
    lz: spec.lz,
    mass: spec.mass,
    hp: maxHp,
    maxHp,
    temp: spec.temp,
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
    fireCd: kind === 'anchor' ? rand(1.4, 2.6) : kind === 'bastion' ? rand(1.8, 2.8) : rand(0.8, 1.8),
    pairId,
    flankSide: y >= 0 ? 1 : -1,
    state: 'stalk',
    stateTimer: rand(1.8, 3.6),
    isMirage: kind === 'mirage',
    alpha: kind === 'mirage' ? 0.45 : 1.0,
    pulsePhase: rand(0, Math.PI * 2),
  };
}

function spawnEnemyWave(maxEnemies) {
  const offX = Math.max(state.view.offscreenX, 110);
  const spawnBase = state.cam.x - offX - 15;
  const freeSlots = maxEnemies - state.enemies.length;
  if (freeSlots <= 0) return;

  // Decide enemy archetype based on Act and remaining slots
  const roll = Math.random();
  const hasAnchors = state.enemies.some((e) => e.kind === 'anchor');
  const hasBastion = state.enemies.some((e) => e.kind === 'bastion');

  if (!hasAnchors && freeSlots >= 2 && (state.time > 25 || state.act >= 2) && roll < 0.42) {
    // Spawn Twin-Hive Anchor pair (always in pairs with matching pairId!)
    const pid = allocId();
    const laneOffset = rand(5.2, 9.8);
    state.enemies.push(
      createEnemyObj('anchor', spawnBase - rand(2, 10), -laneOffset, pid),
      createEnemyObj('anchor', spawnBase - rand(6, 15), laneOffset, pid)
    );
    return;
  }

  let kind = 'cutter';
  if (!hasBastion && (state.time > 32 || state.act >= 2) && roll < 0.24) {
    kind = 'bastion';
  } else if (state.act === 2 && roll < 0.38) {
    kind = 'mirage';
  } else if ((state.time > 18 || state.act >= 2) && roll > 0.66) {
    kind = 'kettle';
  } else if (state.act >= 2 && roll > 0.48 && freeSlots >= 2) {
    const pid = allocId();
    const laneOffset = rand(5.5, 9.5);
    state.enemies.push(
      createEnemyObj('anchor', spawnBase - rand(2, 9), -laneOffset, pid),
      createEnemyObj('anchor', spawnBase - rand(6, 14), laneOffset, pid)
    );
    return;
  }

  const side = Math.random() < 0.5 ? 1 : -1;
  const x = spawnBase - rand(2, 18);
  const y = side * rand(2.5, 11.2);
  state.enemies.push(createEnemyObj(kind, x, y, 0));
}

function removeEnemyHarpoons(enemy) {
  for (let i = state.harpoons.length - 1; i >= 0; i--) {
    if (state.harpoons[i].src === enemy) {
      state.harpoons.splice(i, 1);
    }
  }
}

function evaporateMirage(e) {
  const idx = state.enemies.indexOf(e);
  if (idx !== -1) state.enemies.splice(idx, 1);
  removeEnemyHarpoons(e);
  state.stats.kills += 1;
  if (state.stats) {
    state.stats.combo = (state.stats.combo || 0) + 1;
    state.stats.maxCombo = Math.max(state.stats.maxCombo || 0, state.stats.combo);
    state.stats.comboTimer = 4.2;
    state.stats.score = (state.stats.score || 0) + 60;
  }
  emitParticles('spark', e.x, e.y, e.z, 14, { color: '#b197fc', minSize: 0.2, maxSize: 0.5 });
  pushEvent('RAZOR_CUT', e.x, e.y, { mirage: true });
}

function killEnemy(e, { forceExplode = false, dropPodChance = 0.38 } = {}) {
  const idx = state.enemies.indexOf(e);
  if (idx === -1) return;
  state.enemies.splice(idx, 1);
  removeEnemyHarpoons(e);
  state.stats.kills += 1;
  if (state.stats) {
    state.stats.combo = (state.stats.combo || 0) + 1;
    state.stats.maxCombo = Math.max(state.stats.maxCombo || 0, state.stats.combo);
    state.stats.comboTimer = 4.2;
    const basePts = e.kind === 'bastion' ? 220 : e.kind === 'anchor' ? 140 : 100;
    const mult = 1 + Math.min(2.0, (state.stats.combo || 0) * 0.08);
    state.stats.score = (state.stats.score || 0) + Math.round(basePts * mult);
  }

  if (e.isMirage || e.kind === 'mirage') {
    emitParticles('spark', e.x, e.y, e.z, 14, { color: '#b197fc' });
    return;
  }

  const flipDir = e.y >= 0 ? 1 : -1;
  const explodeNow = forceExplode || e.kind === 'kettle' || Math.random() < 0.5;

  if (explodeNow) {
    emitParticles('fire', e.x, e.y, e.z, 12, { color: '#ff922b' });
    emitParticles('spark', e.x, e.y, e.z, 8, { color: '#ffd43b' });
    emitShockwave(e.x, e.y, e.kind === 'kettle' ? 11 : 6.5, e.kind === 'kettle' ? '#ff6b6b' : '#ffa94d');
    pushEvent('EXPLOSION', e.x, e.y, { power: e.kind === 'kettle' ? 1.5 : 1.0 });

    state.wrecks.push({
      id: allocId(),
      x: e.x,
      y: e.y,
      z: e.lz * 0.45,
      vx: -state.roadSpeed * 0.28,
      vy: flipDir * rand(1.2, 3.5),
      vz: rand(4.5, 7.5),
      lx: e.lx,
      ly: e.ly,
      lz: e.lz * 0.88,
      mass: e.mass * 1.15,
      roll: flipDir * rand(0.2, 0.7),
      pitch: rand(-0.2, 0.2),
      yaw: e.yaw + rand(-0.5, 0.5),
      vroll: flipDir * rand(2.5, 5.5),
      vpitch: rand(-2.5, 2.5),
      vyaw: rand(-3.5, 3.5),
      color: '#2d2622',
      temp: e.temp,
      brittle: e.brittle,
      bounces: 1,
      exploded: true,
      life: 0,
      trailTimer: 0,
    });
  } else {
    // Tire blowout barrel-roll wreck!
    emitParticles('spark', e.x, e.y, e.z, 10, { color: '#ffd43b' });
    state.wrecks.push({
      id: allocId(),
      x: e.x,
      y: e.y,
      z: e.z + 0.3,
      vx: rand(-7, 2),
      vy: flipDir * rand(4.5, 8.5),
      vz: rand(9, 13.5),
      lx: e.lx,
      ly: e.ly,
      lz: e.lz,
      mass: e.mass,
      roll: 0,
      pitch: 0,
      yaw: e.yaw,
      vroll: flipDir * rand(10, 15),
      vpitch: rand(-4, 4),
      vyaw: rand(-5, 5),
      color: '#495057',
      temp: e.temp,
      brittle: e.brittle,
      bounces: 0,
      exploded: false,
      life: 0,
      trailTimer: 0,
    });
  }

  // Drop living function pod if player needs graft targets
  const effectiveChance = state.liveModules.length < 2 ? Math.max(dropPodChance, 0.58) : dropPodChance;
  if (Math.random() < effectiveChance && state.liveModules.length < 7) {
    spawnLiveModule(
      pickModuleKind(),
      e.x + rand(-1.5, 1.5),
      e.y + rand(-1.8, 1.8),
      -state.roadSpeed * 0.16,
      flipDir * rand(1.5, 3.5),
      rand(4.5, 7.5)
    );
  }
}

function detonateKettle(e, blastRadius = 14) {
  const kx = e.x;
  const ky = e.y;
  killEnemy(e, { forceExplode: true, dropPodChance: 0.45 });
  emitShockwave(kx, ky, blastRadius, '#ff4d6d');

  const candidates = state.enemies.slice();
  for (let i = 0; i < candidates.length; i++) {
    const other = candidates[i];
    if (!state.enemies.includes(other)) continue;
    const d = Math.hypot(other.x - kx, other.y - ky);
    if (d <= blastRadius) {
      if (other.isMirage) {
        evaporateMirage(other);
        continue;
      }
      const falloff = 1 - (d / blastRadius) * 0.45;
      other.hp -= 75 * falloff;
      other.hitFlash = 0.2;
      other.stunTimer = Math.max(other.stunTimer, 1.0);
      const ang = Math.atan2(other.y - ky, other.x - kx);
      other.vx += Math.cos(ang) * 14;
      other.vy += Math.sin(ang) * 14;
      if (other.hp <= 0) {
        killEnemy(other, { forceExplode: true, dropPodChance: 0.3 });
      }
    }
  }
}

function linkTwinAnchorsIntoBolas(anchorA) {
  removeEnemyHarpoons(anchorA);
  anchorA.telegraphTimer = 0;
  anchorA.hookedTimer = 0;
  anchorA.freq = 0;
  anchorA.hitFlash = 0.22;

  // Find twin partner (or nearest other anchor)
  let partner = null;
  let bestD = Infinity;
  for (let i = 0; i < state.enemies.length; i++) {
    const other = state.enemies[i];
    if (other === anchorA || other.kind !== 'anchor') continue;
    if (anchorA.pairId && other.pairId === anchorA.pairId) {
      partner = other;
      break;
    }
    const d = Math.hypot(other.x - anchorA.x, other.y - anchorA.y);
    if (d < bestD) {
      bestD = d;
      partner = other;
    }
  }

  if (partner) {
    removeEnemyHarpoons(partner);
    partner.telegraphTimer = 0;
    partner.hookedTimer = 0;
    partner.freq = 0;
    partner.hitFlash = 0.22;
    partner.stunTimer = Math.max(partner.stunTimer, 1.5);
    anchorA.stunTimer = Math.max(anchorA.stunTimer, 1.5);

    const alreadyLinked = state.tethers.some(
      (t) => t.mode === 'bolas' && ((t.a === anchorA && t.b === partner) || (t.a === partner && t.b === anchorA))
    );
    if (!alreadyLinked) {
      state.tethers.push({
        id: allocId(),
        a: anchorA,
        b: partner,
        mode: 'bolas',
        restLen: 1.2,
        maxLen: 18,
        tension: 1.0,
        life: 0,
        maxLife: 1.8,
      });
    }

    // Immediate strong mutually-attracting impulse so twin anchors visibly slam together and flip
    const mx = (anchorA.x + partner.x) * 0.5;
    const my = (anchorA.y + partner.y) * 0.5;
    const d = Math.hypot(partner.x - anchorA.x, partner.y - anchorA.y) || 1;
    const nx = (partner.x - anchorA.x) / d;
    const ny = (partner.y - anchorA.y) / d;
    anchorA.vx += nx * 24;
    anchorA.vy += ny * 24;
    partner.vx -= nx * 24;
    partner.vy -= ny * 24;
    anchorA.hp -= 12;
    partner.hp -= 12;
    emitParticles('spark', mx, my, 1.2, 12, { color: '#f06595' });
    if (anchorA.hp <= 0) killEnemy(anchorA, { forceExplode: false });
    if (partner.hp <= 0) killEnemy(partner, { forceExplode: false });
  } else {
    // Lone anchor short-circuits
    anchorA.stunTimer = Math.max(anchorA.stunTimer, 2.0);
    anchorA.hp -= 48;
    emitParticles('spark', anchorA.x, anchorA.y, anchorA.z + 0.8, 10, { color: '#f06595' });
    if (anchorA.hp <= 0) killEnemy(anchorA, { forceExplode: false });
  }
}

function updateLiveModules(dt) {
  const head = getHead();
  const tail = getTail();
  const offX = Math.max(state.view.offscreenX, 110);

  // Periodic derelict module spawning (every ~7.5s, faster if starved)
  moduleSpawnTimer -= dt;
  if (moduleSpawnTimer <= 0) {
    const empty = state.liveModules.length === 0;
    moduleSpawnTimer = empty ? 3.5 : rand(6.8, 9.8);
    if (state.liveModules.length < 6) {
      const fromAhead = Math.random() < 0.72;
      const x = fromAhead
        ? state.cam.x + offX * 0.72 + rand(6, 20)
        : state.cam.x - offX * 0.7 - rand(6, 16);
      const y = (Math.random() < 0.5 ? 1 : -1) * rand(3.5, 11.2);
      const vx = fromAhead ? -state.roadSpeed * 0.34 : rand(16, 22);
      spawnLiveModule(pickModuleKind(), x, y, vx, rand(-1.0, 1.0), 0);
    }
  }

  // Count coil modules on player's spine for Lorentz magnetic pull
  let coilCount = 0;
  for (let i = 1; i < state.spine.length; i++) {
    if (state.spine[i].kind === 'coil') coilCount++;
  }
  const magRadius = 11 * coilCount;

  const minX = state.cam.x - offX - 30;
  const maxX = state.cam.x + offX + 45;

  for (let i = state.liveModules.length - 1; i >= 0; i--) {
    const m = state.liveModules[i];
    m.pulsePhase = (m.pulsePhase || 0) + dt * 5.2;

    if (m.x < minX || m.x > maxX || m.hp <= 0) {
      state.liveModules.splice(i, 1);
      continue;
    }

    const isTethered = state.tethers.some((t) => t.b === m || t.a === m);

    if (!isTethered) {
      // Smoothly coast relative to convoy: slow down while near player so predation feels responsive
      const nearConvoy = m.x > head.x - 24 && m.x < head.x + 22;
      const targetVx = nearConvoy ? -4.8 : -state.roadSpeed * 0.3;
      m.vx = lerp(m.vx, targetVx, clamp(dt * 1.8, 0, 1));
      m.vy = lerp(m.vy, 0, clamp(dt * 1.4, 0, 1));

      // Lorentz magnetic field pull from coil spine segments!
      if (coilCount > 0) {
        const dx = tail.x - m.x;
        const dy = tail.y - m.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.25 && dist <= magRadius) {
          const strength = (1 - dist / magRadius) * 28 + 14;
          m.vx += (dx / dist) * strength * dt * 2.2;
          m.vy += (dy / dist) * strength * dt * 2.2;
          m.x += (dx / dist) * strength * 0.35 * dt;
          m.y += (dy / dist) * strength * 0.35 * dt;
        }
      }

      m.x += m.vx * dt;
      m.y = clamp(m.y + m.vy * dt, -14.0, 14.0);
    }

    // Vertical gravity bounce if dropped from wreckage
    const groundZ = m.lz * 0.5 + 0.14;
    if (m.z > groundZ || m.vz > 0) {
      m.vz -= 38 * dt;
      m.z += m.vz * dt;
      if (m.z <= groundZ) {
        m.z = groundZ;
        m.vz = Math.abs(m.vz) > 3 ? -m.vz * 0.35 : 0;
      }
    } else {
      m.z = groundZ + Math.sin(m.pulsePhase) * 0.04;
    }

    m.yaw = clamp(m.vy * 0.04, -0.35, 0.35);
    m.roll = clamp(-m.vy * 0.03, -0.2, 0.2);
  }
}

function updateHarpoons(dt) {
  const head = state.spine[0];
  for (let i = state.harpoons.length - 1; i >= 0; i--) {
    const h = state.harpoons[i];
    h.life += dt;
    const srcAlive = h.src && state.enemies.includes(h.src) && h.src.hp > 0 && h.src.stunTimer <= 0;
    if (h.life >= h.maxLife || !srcAlive) {
      state.harpoons.splice(i, 1);
      continue;
    }
    // Enemy iron chains drag the player's convoy speed down, drain HP, and chill Kiln-Head!
    if (!h.friendly) {
      state.roadSpeed = Math.max(20, state.roadSpeed - 7.0 * dt);
      if (head && state.overdriveTimer <= 0 && !state.gameOver && !state.victory) {
        head.hp = Math.max(0, head.hp - 5.5 * dt);
        head.temp = clamp((head.temp ?? 0) - 0.16 * dt, -1.0, 1.0);
        if ('damageFlash' in state) {
          state.damageFlash = Math.max(state.damageFlash || 0, 0.14);
        }
        if (head.hp <= 0) {
          state.gameOver = true;
        }
      }
    }
  }
}

function updateSaltPillars(dt) {
  const minX = state.cam.x - Math.max(state.view.offscreenX, 110) - 25;
  for (let i = state.saltPillars.length - 1; i >= 0; i--) {
    const p = state.saltPillars[i];
    p.life += dt;
    p.x -= state.roadSpeed * dt;
    if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);
    if (p.x < minX || p.hp <= 0 || p.life >= p.maxLife) {
      if (p.hp <= 0) {
        emitParticles('spark', p.x, p.y, 1.5, 10, { color: '#dee2e6' });
      }
      state.saltPillars.splice(i, 1);
    }
  }
}

function isSweptByHighTensionWire(e) {
  for (let i = 0; i < state.tethers.length; i++) {
    const t = state.tethers[i];
    if ((t.tension || 0) < 0.75 || !t.a || !t.b) continue;
    const dx = t.b.x - t.a.x;
    const dy = t.b.y - t.a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-6) continue;
    const proj = clamp(((e.x - t.a.x) * dx + (e.y - t.a.y) * dy) / lenSq, 0, 1);
    const cx = t.a.x + dx * proj;
    const cy = t.a.y + dy * proj;
    if (Math.hypot(e.x - cx, e.y - cy) < e.ly * 0.8 + 0.55) {
      return true;
    }
  }
  return false;
}

function updateEnemies(dt) {
  const maxEnemies = state.boss
    ? state.act >= 3
      ? 3
      : 2
    : state.act === 3
      ? 6
      : state.act === 2
        ? 5
        : state.time < 30
          ? 3
          : 4;

  enemySpawnTimer -= dt;
  if (state.enemies.length < maxEnemies && enemySpawnTimer <= 0) {
    spawnEnemyWave(maxEnemies);
    enemySpawnTimer = state.enemies.length < 2 ? 1.2 : rand(2.2, 3.8);
  }

  const head = getHead();
  const tail = getTail();
  const offX = Math.max(state.view.offscreenX, 110);
  const minX = state.cam.x - offX - 38;

  for (let i = state.enemies.length - 1; i >= 0; i--) {
    const e = state.enemies[i];
    if (!e) {
      state.enemies.splice(i, 1);
      continue;
    }

    if (e.hp <= 0) {
      killEnemy(e);
      continue;
    }

    const spec = ENEMY_SPECS[e.kind] || ENEMY_SPECS.cutter;
    e.vx = Number.isFinite(e.vx) ? e.vx : 0;
    e.vy = Number.isFinite(e.vy) ? e.vy : 0;
    e.x = Number.isFinite(e.x) ? e.x : state.cam.x - offX - 15;
    e.y = Number.isFinite(e.y) ? e.y : 0;
    e.lx = e.lx || spec.lx;
    e.ly = e.ly || spec.ly;
    e.lz = e.lz || spec.lz;
    e.flankSide = e.flankSide ?? (e.y >= 0 ? 1 : -1);
    e.state = e.state || 'stalk';
    e.stateTimer = Number.isFinite(e.stateTimer) ? e.stateTimer : 2.0;
    e.hookedTimer = e.hookedTimer || 0;
    e.telegraphTimer = e.telegraphTimer || 0;
    e.fireCd = Number.isFinite(e.fireCd) ? e.fireCd : 1.2;
    e.bouncePhase = Number.isFinite(e.bouncePhase) ? e.bouncePhase : 0;
    e.pairId = e.pairId || 0;

    if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
    if (e.slowTimer > 0) e.slowTimer = Math.max(0, e.slowTimer - dt);
    if (e.stunTimer > 0) e.stunTimer = Math.max(0, e.stunTimer - dt);
    if (e.hookedTimer > 0) e.hookedTimer = Math.max(0, e.hookedTimer - dt);
    if (e.brittle > 0) e.brittle = Math.max(0, e.brittle - dt / 4.5);

    if (e.x < minX) {
      removeEnemyHarpoons(e);
      state.enemies.splice(i, 1);
      continue;
    }

    // Mirage evaporation check (high-tension razor wire or coil electric arc)
    if (e.isMirage || e.kind === 'mirage') {
      e.pulsePhase = (e.pulsePhase || 0) + dt * 14;
      e.alpha = 0.28 + 0.34 * Math.abs(Math.sin(e.pulsePhase));
      if (isSweptByHighTensionWire(e)) {
        evaporateMirage(e);
        continue;
      }
      let nearCoilArc = false;
      for (let s = 1; s < state.spine.length; s++) {
        const seg = state.spine[s];
        if (seg.kind === 'coil' && Math.hypot(seg.x - e.x, seg.y - e.y) < 9.5) {
          nearCoilArc = true;
          break;
        }
      }
      if (nearCoilArc) {
        evaporateMirage(e);
        continue;
      }
    }

    // Stunned enemy coasts backward and cannot steer/attack
    if (e.stunTimer > 0) {
      e.vx = lerp(e.vx, -state.roadSpeed * 0.25, clamp(dt * 2.5, 0, 1));
      e.x += e.vx * dt;
      e.y = clamp(e.y + e.vy * dt, -14.5, 14.5);
      e.yaw = clamp(e.vy * 0.05, -0.5, 0.5);
      continue;
    }

    // State switching
    e.stateTimer = (e.stateTimer ?? 2.0) - dt;
    if (e.stateTimer <= 0) {
      e.state = e.state === 'stalk' ? 'surge' : 'stalk';
      e.stateTimer = e.state === 'surge' ? rand(2.4, 4.2) : rand(1.8, 3.2);
      if (e.kind !== 'anchor') {
        e.flankSide = Math.random() < 0.5 ? 1 : -1;
      }
    }

    const slowMult = e.slowTimer > 0 ? 0.45 : 1.0;
    const effSpeed = spec.speed * slowMult;
    const flank = e.flankSide ?? (e.y >= 0 ? 1 : -1);

    let tx = head.x - 8;
    let ty = head.y + flank * 6.5;

    if (e.kind === 'cutter') {
      if (e.state === 'surge') {
        // High-speed cut-in toward tail or mid-spine flank
        tx = tail.x + rand(-1.5, 2.5);
        ty = tail.y + flank * 0.9;
      } else {
        tx = tail.x - 7.5 - (i % 3) * 2.8;
        ty = tail.y + flank * (5.2 + (i % 2) * 2.2);
      }

      // Fire visible bright-red enemy tracer toward Kiln-Head or spine when closing in
      if (!state.gameOver && !state.victory && state.spine.length > 0 && Array.isArray(state.bullets)) {
        e.fireCd -= dt;
        if (e.fireCd <= 0) {
          const targetIdx = Math.random() < 0.65 || state.spine.length === 1 ? 0 : randInt(1, state.spine.length - 1);
          const targetSeg = state.spine[targetIdx] || head;
          const dTarget = Math.hypot(targetSeg.x - e.x, targetSeg.y - e.y);
          if (dTarget <= 42 && e.x > state.cam.x - offX * 0.85 && state.bullets.length < 200) {
            e.fireCd = rand(1.4, 2.2);
            const mz = (e.z || 0.66) + 0.35;
            const tz = (targetSeg.z || 1.0) + 0.15;
            const bdx = targetSeg.x - e.x;
            const bdy = targetSeg.y - e.y;
            const bdz = tz - mz;
            const bDist = Math.hypot(bdx, bdy, bdz) || 1;
            const bSpd = 54;
            const mx = e.x + (bdx / bDist) * 1.1;
            const my = e.y + (bdy / bDist) * 1.1;
            state.bullets.push({
              x: mx,
              y: my,
              z: mz,
              vx: (bdx / bDist) * bSpd,
              vy: (bdy / bDist) * bSpd,
              vz: (bdz / bDist) * bSpd,
              friendly: false,
              damage: 8,
              color: '#ff4d4d',
              life: 0,
              maxLife: 1.0,
            });
            if (Array.isArray(state.muzzleFlashes)) {
              state.muzzleFlashes.push({
                x: mx,
                y: my,
                z: mz,
                size: 0.45,
                color: '#ff4d4d',
                life: 0,
                maxLife: 0.08,
              });
            }
          } else {
            e.fireCd = 0.25;
          }
        }
      }
    } else if (e.kind === 'anchor') {
      // Twin-Hive Anchor holds medium tether range on left/right flanks
      tx = head.x - 7.0 - ((e.pairId || 0) % 3) * 2.5;
      ty = head.y + flank * 7.8;

      // Telegraph & harpoon firing logic
      if (e.telegraphTimer > 0) {
        e.telegraphTimer -= dt;
        e.freq = 880;
        if (e.telegraphTimer <= 0) {
          e.telegraphTimer = 0;
          e.freq = 0;
          e.fireCd = rand(3.5, 5.2);
          const targetSeg = state.spine[randInt(0, state.spine.length - 1)] || head;
          if (Math.hypot(targetSeg.x - e.x, targetSeg.y - e.y) < 26 && state.harpoons.length < 8) {
            state.harpoons.push({
              src: e,
              dst: targetSeg,
              friendly: false,
              life: 0,
              maxLife: 3.0,
            });
            e.hookedTimer = 3.0;
            emitParticles('spark', targetSeg.x, targetSeg.y, targetSeg.z + 0.6, 6, { color: '#f06595' });
          }
        }
      } else if (e.hookedTimer <= 0 && e.x > state.cam.x - 45 && e.x < 24) {
        e.fireCd -= dt;
        if (e.fireCd <= 0) {
          e.telegraphTimer = 2.6;
          e.freq = 880;
          // Synchronize twin anchor if nearby and ready
          for (let j = 0; j < state.enemies.length; j++) {
            const partner = state.enemies[j];
            if (partner !== e && partner.kind === 'anchor' && partner.pairId === e.pairId && partner.telegraphTimer <= 0 && partner.stunTimer <= 0) {
              partner.telegraphTimer = 2.6;
              partner.freq = 880;
            }
          }
        }
      }
    } else if (e.kind === 'kettle') {
      e.pulsePhase = (e.pulsePhase || 0) + dt * 16;
      // Straight kamikaze charge toward player head
      tx = head.x;
      ty = head.y;
      const dHead = Math.hypot(head.x - e.x, head.y - e.y);
      if (dHead < 24 && e.x > state.cam.x - 45) {
        e.telegraphTimer = 0.5;
        e.freq = 660;
      } else {
        e.telegraphTimer = 0;
        e.freq = 0;
      }
      // Self-destruct on close contact with any spine segment
      let hitSeg = null;
      for (let s = 0; s < state.spine.length; s++) {
        const seg = state.spine[s];
        if (Math.hypot(seg.x - e.x, seg.y - e.y) < 2.6) {
          hitSeg = seg;
          break;
        }
      }
      if (hitSeg) {
        const playerHead = state.spine[0];
        if (state.overdriveTimer <= 0 && !state.gameOver && !state.victory) {
          hitSeg.hitFlash = 0.22;
          if (playerHead && hitSeg !== playerHead) {
            hitSeg.hp = Math.max(15, hitSeg.hp - 24);
          }
          if (playerHead) {
            playerHead.hp = Math.max(0, playerHead.hp - 28);
            playerHead.hitFlash = 0.22;
            if (playerHead.hp <= 0) {
              state.gameOver = true;
            }
          }
          if ('damageFlash' in state) {
            state.damageFlash = Math.max(state.damageFlash || 0, 0.45);
          }
          state.roadSpeed = Math.max(24, state.roadSpeed - 6);
          state.cam.shake = Math.max(state.cam.shake, 0.55);
        }
        killEnemy(e, { forceExplode: true, dropPodChance: 0.35 });
        continue;
      }
    } else if (e.kind === 'mirage') {
      // Optical decoy weaving erratically ahead/beside player
      tx = head.x + 2.5 + Math.sin(state.time * 2.2 + (e.id || 0)) * 6;
      ty = head.y + Math.sin(state.time * 3.8 + (e.id || 0)) * 8.5;
    } else if (e.kind === 'bastion') {
      // Heavy front-armored salt-cannon rig: cruises on flank and fires heavy mortar shells
      tx = head.x - 4.5;
      ty = head.y + flank * 6.8;
      if (!state.gameOver && !state.victory && Array.isArray(state.bullets)) {
        e.fireCd -= dt;
        if (e.fireCd <= 0 && e.x > state.cam.x - offX * 0.85 && state.bullets.length < 200) {
          e.fireCd = rand(2.2, 3.2);
          const bdx = head.x - e.x;
          const bdy = head.y - e.y;
          const bDist = Math.hypot(bdx, bdy) || 1;
          const bSpd = 46;
          state.bullets.push({
            x: e.x + (bdx / bDist) * 1.4,
            y: e.y + (bdy / bDist) * 1.4,
            z: (e.z || 0.9) + 0.5,
            vx: (bdx / bDist) * bSpd,
            vy: (bdy / bDist) * bSpd,
            vz: 0,
            friendly: false,
            damage: 14,
            color: '#ffd43b',
            life: 0,
            maxLife: 1.25,
          });
        }
      }
    }

    const dx = tx - e.x;
    const dy = ty - e.y;
    const desiredVx = clamp(dx * 2.1, -effSpeed * 1.1, effSpeed);
    const desiredVy = clamp(dy * 2.4, -effSpeed * 0.9, effSpeed * 0.9);

    e.vx = lerp(e.vx, desiredVx, clamp(dt * (e.slowTimer > 0 ? 2.0 : 3.5), 0, 1));
    e.vy = lerp(e.vy, desiredVy, clamp(dt * 3.8, 0, 1));

    e.x += e.vx * dt;
    e.y = clamp(e.y + e.vy * dt, -14.5, 14.5);

    e.yaw = clamp(e.vy * 0.044, -0.38, 0.38);
    e.roll = clamp(-e.vy * 0.044, -0.24, 0.24);
    e.bouncePhase += dt * 18;
    e.z = e.lz * 0.5 + 0.16 + Math.sin(e.bouncePhase) * 0.05;
  }
}

// --- Twin Leviathan Bosses ---

function spawnPendulumBoss() {
  pendulumSpawned = true;
  const offX = Math.max(state.view.offscreenX, 110);
  const bx = state.cam.x + offX + 18;
  state.boss = {
    id: allocId(),
    kind: 'pendulum',
    x: bx,
    y: 0,
    z: 1.7,
    vx: -14,
    vy: 0,
    yaw: 0,
    roll: 0,
    pitch: 0,
    lx: 5.4,
    ly: 6.6,
    lz: 3.4,
    mass: 24,
    hp: 420,
    maxHp: 420,
    prevHp: 420,
    temp: 0.2,
    brittle: 0,
    charge: 0,
    hitFlash: 0,
    state: 'approach',
    stateTimer: 1.8,
    bellAngle: 0,
    bellX: bx,
    bellY: 0,
    bellZ: 2.8,
    slamX: 8,
    slamY: 0,
    slamRadius: 9.5,
    chainRed: false,
    trackBroken: false,
    parts: [
      {
        id: allocId(),
        kind: 'cryo',
        ox: -0.5,
        oy: -3.4,
        oz: 1.4,
        x: bx - 0.5,
        y: -3.4,
        z: 3.1,
        lx: 2.4,
        ly: 1.6,
        lz: 1.4,
        hp: 80,
        maxHp: 80,
        ripped: false,
        tearProgress: 0,
      },
      {
        id: allocId(),
        kind: 'turbine',
        ox: -0.5,
        oy: 3.4,
        oz: 1.4,
        x: bx - 0.5,
        y: 3.4,
        z: 3.1,
        lx: 2.4,
        ly: 1.6,
        lz: 1.4,
        hp: 80,
        maxHp: 80,
        ripped: false,
        tearProgress: 0,
      },
    ],
  };
}

function triggerBellShatter(boss) {
  boss.chainRed = false;
  boss.trackBroken = true;
  boss.state = 'recover';
  boss.stateTimer = 2.8;
  boss.hp -= 155;
  boss.prevHp = boss.hp;
  boss.hitFlash = 0.28;
  boss.bellZ = 1.8;

  state.beat.earplugMode = 0;
  state.hitStopTimer = Math.max(state.hitStopTimer, 0.045);
  state.cam.shake = Math.max(state.cam.shake, 1.1);

  emitShockwave(boss.bellX, boss.bellY, 16, '#ffd43b');
  emitParticles('spark', boss.bellX, boss.bellY, 2.0, 22, { color: '#ffec99', minSize: 0.35, maxSize: 0.85 });
  pushEvent('BELL_SHATTER', boss.bellX, boss.bellY, { power: 1.8 });
}

function updateBossParts(boss) {
  if (!boss.parts) return;
  for (let i = boss.parts.length - 1; i >= 0; i--) {
    const p = boss.parts[i];
    if (p.ripped || p.detached || p.hp <= 0) {
      boss.hp -= 20;
      emitParticles('spark', p.x, p.y, p.z, 10, { color: '#74c0fc' });
      boss.parts.splice(i, 1);
      continue;
    }
    const anchor = p.segIndex !== undefined && boss.segments && boss.segments[p.segIndex]
      ? boss.segments[p.segIndex]
      : boss;
    const cy = Math.cos(anchor.yaw || 0);
    const sy = Math.sin(anchor.yaw || 0);
    p.x = anchor.x + p.ox * cy - p.oy * sy;
    p.y = anchor.y + p.ox * sy + p.oy * cy;
    p.z = anchor.z + p.oz;
  }
}

function updatePendulumBoss(boss, dt, events) {
  const head = getHead();
  if (boss.hitFlash > 0) boss.hitFlash = Math.max(0, boss.hitFlash - dt);
  if (boss.brittle > 0) boss.brittle = Math.max(0, boss.brittle - dt / 5.0);

  const hpDelta = (boss.prevHp ?? boss.hp) - boss.hp;
  boss.prevHp = boss.hp;

  // Check defeat
  if (boss.hp <= 0) {
    state.beat.earplugMode = 0;
    emitShockwave(boss.x, boss.y, 20, '#ffa94d');
    emitParticles('fire', boss.x, boss.y, 2.0, 24, { color: '#ff922b' });
    pushEvent('EXPLOSION', boss.x, boss.y, { power: 2.2 });

    // Drop 3 living function pods!
    spawnLiveModule('cryo', boss.x - 2, boss.y - 4.5, -6, -3, 6);
    spawnLiveModule('turbine', boss.x + 1, boss.y, -6, 0, 7);
    spawnLiveModule('coil', boss.x - 2, boss.y + 4.5, -6, 3, 6);

    state.wrecks.push({
      id: allocId(),
      x: boss.x,
      y: boss.y,
      z: 1.6,
      vx: -state.roadSpeed * 0.35,
      vy: rand(-2, 2),
      vz: 6.5,
      lx: boss.lx,
      ly: boss.ly * 0.6,
      lz: boss.lz * 0.7,
      mass: 14,
      roll: 0.3,
      pitch: 0,
      yaw: boss.yaw,
      vroll: 3.2,
      vpitch: 1.2,
      vyaw: -2.0,
      color: '#2b2421',
      temp: 0.7,
      brittle: 0,
      bounces: 1,
      exploded: true,
      life: 0,
      trailTimer: 0,
    });

    state.stats.kills += 1;
    state.stats.score = (state.stats.score || 0) + 800;
    state.boss = null;
    pendulumDefeated = true;
    return;
  }

  // Movement: cruise ahead of convoy
  const targetX = boss.state === 'punish' ? 14.5 : 18.5;
  const targetY = clamp(head.y * 0.65, -7.5, 7.5);
  boss.vx = lerp(boss.vx, (targetX - boss.x) * 1.8, clamp(dt * 2.5, 0, 1));
  boss.vy = lerp(boss.vy, (targetY - boss.y) * (boss.trackBroken ? 1.1 : 1.9), clamp(dt * 2.5, 0, 1));
  boss.x += boss.vx * dt;
  boss.y = clamp(boss.y + boss.vy * dt, -9.5, 9.5);
  boss.yaw = clamp(boss.vy * 0.03, -0.25, 0.25);

  boss.stateTimer -= dt;

  if (boss.state === 'approach' || boss.state === 'stalk') {
    boss.chainRed = false;
    state.beat.earplugMode = Math.max(0, state.beat.earplugMode - dt * 0.35);
    boss.bellAngle = Math.sin(state.time * 4.2) * 0.45;
    boss.bellX = boss.x + Math.sin(boss.bellAngle) * 1.4;
    boss.bellY = boss.y;
    boss.bellZ = 2.8;
    if (boss.stateTimer <= 0) {
      boss.state = 'windup';
      boss.stateTimer = 1.4;
      boss.slamX = clamp(head.x + 2.5, -2, 16);
      boss.slamY = clamp(head.y, -9.5, 9.5);
    }
  } else if (boss.state === 'windup') {
    // 1.4s swinging windup with fan-shaped ground telegraph
    const p = 1 - clamp(boss.stateTimer / 1.4, 0, 1);
    boss.bellAngle = lerp(0.45, 1.45, p);
    boss.bellX = lerp(boss.x, boss.slamX, p * 0.45);
    boss.bellY = lerp(boss.y, boss.slamY, p * 0.45);
    boss.bellZ = 3.2 + Math.sin(p * Math.PI) * 1.6;

    if (boss.stateTimer <= 0) {
      // Heavy Slam onto the salt crust -> triggers Earplug Mode + Salt Pillars + 2.2s Punish Window!
      boss.state = 'punish';
      boss.stateTimer = 2.2;
      boss.chainRed = true;
      boss.bellAngle = 0;
      boss.bellX = boss.slamX;
      boss.bellY = boss.slamY;
      boss.bellZ = 0.85;

      state.beat.earplugMode = 1.0;
      state.cam.shake = Math.max(state.cam.shake, 0.9);
      emitShockwave(boss.slamX, boss.slamY, boss.slamRadius, '#862e9c');
      emitParticles('spark', boss.slamX, boss.slamY, 0.8, 16, { color: '#e9ecef' });
      pushEvent('BOSS_SLAM', boss.slamX, boss.slamY, { radius: boss.slamRadius });

      const playerHead = state.spine[0];
      if (
        playerHead &&
        state.overdriveTimer <= 0 &&
        !state.gameOver &&
        !state.victory &&
        Math.hypot(playerHead.x - boss.slamX, playerHead.y - boss.slamY) <= (boss.slamRadius || 9.5)
      ) {
        playerHead.hp = Math.max(0, playerHead.hp - 26);
        playerHead.hitFlash = 0.25;
        if ('damageFlash' in state) {
          state.damageFlash = Math.max(state.damageFlash || 0, 0.45);
        }
        if (playerHead.hp <= 0) {
          state.gameOver = true;
        }
      }

      // Spawn 3 Salt-Thorn Pillars on the road ahead of the player
      const count = 3;
      for (let k = 0; k < count; k++) {
        state.saltPillars.push({
          id: allocId(),
          x: boss.slamX + 10 + k * 5.5,
          y: clamp(boss.slamY + (k - 1) * 5.2 + rand(-1.2, 1.2), -11.5, 11.5),
          z: 2.1,
          lx: 1.6,
          ly: 1.6,
          lz: 4.2,
          mass: 100,
          immovable: true,
          hp: 65,
          maxHp: 65,
          hitFlash: 0,
          life: 0,
          maxLife: 11.0,
        });
      }
    }
  } else if (boss.state === 'punish') {
    // 2.2s red-chain bell-pull punish window!
    boss.chainRed = true;
    boss.bellX = lerp(boss.bellX, boss.x - 1.2, dt * 1.2);
    boss.bellY = lerp(boss.bellY, boss.y, dt * 1.2);
    boss.bellZ = 0.85;

    let shattered = false;
    // Trigger 1: High-speed decoupled spine / wreck slams the bell
    for (let w = 0; w < state.wrecks.length; w++) {
      const wr = state.wrecks[w];
      const spd = Math.hypot(wr.vx, wr.vy);
      if (spd > 20 && Math.hypot(wr.x - boss.bellX, wr.y - boss.bellY) < 6.8) {
        shattered = true;
        break;
      }
    }
    // Trigger 2: Decouple / Thermal Shock / Bell Shatter event
    if (!shattered) {
      for (let evIdx = 0; evIdx < events.length; evIdx++) {
        const ev = events[evIdx];
        if (
          ev.type === 'BELL_SHATTER' ||
          (ev.type === 'SPINE_DECOUPLE' && (ev.power || 0) >= 1.2) ||
          ev.type === 'THERMAL_SHOCK'
        ) {
          shattered = true;
          break;
        }
      }
    }
    // Trigger 3: Direct heavy impact / damage chunk on boss during punish window
    if (!shattered && hpDelta >= 20) {
      shattered = true;
    }

    if (shattered) {
      triggerBellShatter(boss);
      return;
    }

    if (boss.stateTimer <= 0) {
      boss.chainRed = false;
      boss.state = 'stalk';
      boss.stateTimer = 3.0;
    }
  } else if (boss.state === 'recover') {
    boss.chainRed = false;
    state.beat.earplugMode = Math.max(0, state.beat.earplugMode - dt * 1.2);
    boss.bellZ = lerp(boss.bellZ, 2.8, dt * 2);
    if (boss.stateTimer <= 0) {
      boss.state = 'stalk';
      boss.stateTimer = 3.2;
    }
  }

  updateBossParts(boss);
}

function spawnQueenBoss() {
  queenSpawned = true;
  queenLeadHistory = [];
  const offX = Math.max(state.view.offscreenX, 110);
  const startX = state.cam.x + offX + 16;

  const segments = [];
  for (let i = 0; i < 9; i++) {
    const isHead = i === 0;
    segments.push({
      id: allocId(),
      index: i,
      x: startX - i * 3.4,
      y: 0,
      z: isHead ? 1.5 : 1.2,
      vx: -12,
      vy: 0,
      vz: 0,
      yaw: 0,
      roll: 0,
      pitch: 0,
      lx: isHead ? 4.0 : 3.0,
      ly: isHead ? 2.6 : 2.2,
      lz: isHead ? 2.4 : 1.75,
      mass: isHead ? 16 : 9,
      hp: isHead ? 220 : 95,
      maxHp: isHead ? 220 : 95,
      prevHp: isHead ? 220 : 95,
      temp: 0.25,
      brittle: 0,
      charge: 0,
      hitFlash: 0,
      wingOpen: false,
      severed: false,
    });
  }

  state.boss = {
    id: allocId(),
    kind: 'queen',
    phase: 1,
    x: segments[0].x,
    y: segments[0].y,
    z: segments[0].z,
    vx: -12,
    vy: 0,
    yaw: 0,
    roll: 0,
    pitch: 0,
    lx: 4.0,
    ly: 2.6,
    lz: 2.4,
    mass: 24,
    hp: 720,
    maxHp: 720,
    prevHp: 720,
    temp: 0.25,
    brittle: 0,
    charge: 0,
    hitFlash: 0,
    state: 'weave', // P1: 'weave'|'beam_charge'|'beam_fire', P2: 'hunt'|'silence_charge'|'paralyzed'
    stateTimer: 3.2,
    beamTargets: [],
    radarExposed: false,
    radarBroken: false,
    radarFreq: 880,
    radarRingRadius: 12,
    segments,
    parts: [
      {
        id: allocId(),
        kind: 'cryo',
        segIndex: 7,
        ox: 0,
        oy: -1.4,
        oz: 0.8,
        x: segments[7].x,
        y: segments[7].y - 1.4,
        z: 2.0,
        lx: 2.1,
        ly: 1.4,
        lz: 1.3,
        hp: 70,
        maxHp: 70,
        ripped: false,
        tearProgress: 0,
      },
      {
        id: allocId(),
        kind: 'coil',
        segIndex: 8,
        ox: 0,
        oy: 1.4,
        oz: 0.8,
        x: segments[8].x,
        y: segments[8].y + 1.4,
        z: 2.0,
        lx: 2.1,
        ly: 1.4,
        lz: 1.3,
        hp: 70,
        maxHp: 70,
        ripped: false,
        tearProgress: 0,
      },
    ],
  };
}

function severQueenMidBody(boss) {
  if (boss.phase >= 2) return;
  boss.phase = 2;
  boss.state = 'hunt';
  boss.stateTimer = 2.6;
  boss.beamTargets = [];

  const severed = boss.segments.splice(5);
  for (let i = 0; i < severed.length; i++) {
    const seg = severed[i];
    seg.severed = true;
    seg.wingOpen = false;
    emitParticles('fire', seg.x, seg.y, seg.z, 10, { color: '#ff922b' });
    emitParticles('spark', seg.x, seg.y, seg.z, 8, { color: '#ffd43b' });
    state.wrecks.push({
      id: allocId(),
      x: seg.x,
      y: seg.y,
      z: seg.z + 0.4,
      vx: -state.roadSpeed * 0.35 + rand(-5, 3),
      vy: (i % 2 === 0 ? 1 : -1) * rand(5, 11),
      vz: rand(7, 13),
      lx: seg.lx,
      ly: seg.ly,
      lz: seg.lz,
      mass: seg.mass,
      roll: 0,
      pitch: 0,
      yaw: seg.yaw,
      vroll: rand(-10, 10),
      vpitch: rand(-4, 4),
      vyaw: rand(-6, 6),
      color: '#495057',
      temp: 0.9,
      brittle: 1.0,
      bounces: 0,
      exploded: false,
      life: 0,
      trailTimer: 0,
    });
  }

  // Remove parts attached to severed segments 5..8 and drop 2 live pods
  if (boss.parts) {
    boss.parts = boss.parts.filter((p) => (p.segIndex ?? 0) < 5);
  }
  const pivot = boss.segments[4] || boss.segments[0];
  spawnLiveModule('cryo', pivot.x - 2, pivot.y - 3.5, -5, -3, 6);
  spawnLiveModule('coil', pivot.x - 2, pivot.y + 3.5, -5, 3, 6);

  boss.hp = Math.min(boss.hp, 260);
  boss.prevHp = boss.hp;
  state.hitStopTimer = Math.max(state.hitStopTimer, 0.048);
  state.cam.shake = Math.max(state.cam.shake, 1.25);
  emitShockwave(pivot.x, pivot.y, 18, '#74c0fc');
  pushEvent('THERMAL_SHOCK', pivot.x, pivot.y, { power: 2.0, queenSever: true });
}

function implodeQueenRadar(boss) {
  const qHead = boss.segments[0];
  state.beat.vacuumSilence = 0;
  state.beat.activeEnemyFreq = 0;
  boss.radarExposed = false;
  boss.radarBroken = true;
  boss.state = 'paralyzed';
  boss.stateTimer = 4.5;
  boss.hp -= 120;
  boss.prevHp = boss.hp;
  qHead.brittle = 1.0;
  qHead.hitFlash = 0.35;

  state.hitStopTimer = Math.max(state.hitStopTimer, 0.05);
  state.cam.shake = Math.max(state.cam.shake, 1.3);
  emitShockwave(qHead.x, qHead.y, 20, '#f06595');
  emitParticles('spark', qHead.x, qHead.y, qHead.z + 1.0, 24, { color: '#ff8787' });
  pushEvent('SPOOF_EMP', qHead.x, qHead.y, { radius: 26, power: 2.2, bossImplosion: true });
}

function killQueenBoss(boss) {
  state.beat.vacuumSilence = 0;
  state.beat.activeEnemyFreq = 0;
  const qHead = boss.segments[0] || boss;

  for (let i = 0; i < boss.segments.length; i++) {
    const seg = boss.segments[i];
    emitParticles('fire', seg.x, seg.y, seg.z, 12, { color: '#ffd43b' });
    emitParticles('spark', seg.x, seg.y, seg.z, 10, { color: '#fff3bf' });
    state.wrecks.push({
      id: allocId(),
      x: seg.x,
      y: seg.y,
      z: seg.z + 0.3,
      vx: -state.roadSpeed * 0.3,
      vy: (i % 2 === 0 ? 1 : -1) * rand(4, 10),
      vz: rand(6, 12),
      lx: seg.lx,
      ly: seg.ly,
      lz: seg.lz,
      mass: seg.mass,
      roll: 0,
      pitch: 0,
      yaw: seg.yaw,
      vroll: rand(-9, 9),
      vpitch: rand(-4, 4),
      vyaw: rand(-5, 5),
      color: '#2b2421',
      temp: 1.0,
      brittle: 0,
      bounces: 1,
      exploded: true,
      life: 0,
      trailTimer: 0,
    });
  }

  emitShockwave(qHead.x, qHead.y, 26, '#ffe066');
  pushEvent('EXPLOSION', qHead.x, qHead.y, { power: 2.8 });
  state.stats.kills += 1;
  state.stats.score = (state.stats.score || 0) + 1500;
  state.boss = null;
  state.victory = true;
}

function sampleQueenLeadY(delay) {
  const targetT = state.time - delay;
  for (let i = queenLeadHistory.length - 1; i >= 0; i--) {
    if (queenLeadHistory[i].t <= targetT) return queenLeadHistory[i].y;
  }
  return queenLeadHistory.length ? queenLeadHistory[0].y : 0;
}

function updateQueenBoss(boss, dt, events) {
  const playerHead = getHead();
  const qHead = boss.segments[0];
  if (!qHead) {
    state.boss = null;
    return;
  }

  // Sync damage between boss.hp and segments[i].hp
  let segDamageSum = 0;
  for (let i = 0; i < boss.segments.length; i++) {
    const seg = boss.segments[i];
    if (seg.hitFlash > 0) seg.hitFlash = Math.max(0, seg.hitFlash - dt);
    if (seg.brittle > 0) seg.brittle = Math.max(0, seg.brittle - dt / 4.8);
    if (seg.hp < seg.prevHp) {
      segDamageSum += seg.prevHp - seg.hp;
      seg.prevHp = seg.hp;
    }
  }
  if (segDamageSum > 0) {
    boss.hp -= segDamageSum * 0.75;
    boss.prevHp = boss.hp;
  } else if (boss.hp < boss.prevHp) {
    const diff = boss.prevHp - boss.hp;
    qHead.hp -= diff * 0.5;
    qHead.prevHp = qHead.hp;
    boss.prevHp = boss.hp;
  }

  if (boss.hitFlash > 0) boss.hitFlash = Math.max(0, boss.hitFlash - dt);

  // Snake-following movement (parallel high-speed S-curve dueling ahead/beside player)
  const isParalyzed = boss.state === 'paralyzed';
  const speedMult = boss.phase === 2 ? 1.28 : 1.0;
  const desiredHeadX = isParalyzed
    ? 8.0
    : 16.5 + Math.sin(state.time * 0.7 * speedMult) * 5.0;
  const desiredHeadY = isParalyzed
    ? qHead.y
    : clamp(Math.sin(state.time * 1.15 * speedMult) * 8.8, -10.5, 10.5);

  const prevY = qHead.y;
  qHead.x = lerp(qHead.x, desiredHeadX, clamp(dt * 2.2, 0, 1));
  qHead.y = lerp(qHead.y, desiredHeadY, clamp(dt * (isParalyzed ? 0.5 : 2.6), 0, 1));
  qHead.vy = (qHead.y - prevY) / Math.max(dt, 0.001);
  qHead.yaw = clamp(qHead.vy * 0.042, -0.35, 0.35);
  qHead.roll = clamp(-qHead.vy * 0.036, -0.22, 0.22);
  qHead.z = qHead.lz * 0.5 + 0.25 + Math.sin(state.time * 12) * 0.05;

  queenLeadHistory.push({ t: state.time, y: qHead.y });
  while (queenLeadHistory.length > 200) queenLeadHistory.shift();

  for (let i = 1; i < boss.segments.length; i++) {
    const seg = boss.segments[i];
    const front = boss.segments[i - 1];
    const sy = seg.y;
    const delayY = sampleQueenLeadY(i * 0.14);
    seg.x = front.x - 3.35;
    seg.y = lerp(seg.y, delayY, clamp(dt * 4.8, 0, 1));
    seg.vy = (seg.y - sy) / Math.max(dt, 0.001);
    const aimYaw = Math.atan2(front.y - seg.y, front.x - seg.x);
    seg.yaw = lerp(seg.yaw, clamp(aimYaw * 1.1, -0.36, 0.36), clamp(dt * 8, 0, 1));
    seg.roll = clamp(-seg.vy * 0.04, -0.22, 0.22);
    seg.z = seg.lz * 0.5 + 0.22 + Math.sin(state.time * 12 + i * 0.6) * 0.05;
  }

  // Mirror top-level boss transform to segments[0]
  boss.x = qHead.x;
  boss.y = qHead.y;
  boss.z = qHead.z;
  boss.vx = qHead.vx;
  boss.vy = qHead.vy;
  boss.yaw = qHead.yaw;

  boss.stateTimer -= dt;

  if (boss.phase === 1) {
    if (boss.state === 'weave') {
      for (let i = 0; i < boss.segments.length; i++) {
        boss.segments[i].wingOpen = false;
        boss.segments[i].temp = lerp(boss.segments[i].temp, 0.25, dt * 1.5);
      }
      if (boss.stateTimer <= 0) {
        boss.state = 'beam_charge';
        boss.stateTimer = 1.8;
        boss.beamTargets = [
          clamp(playerHead.y - 5.2, -11, 11),
          clamp(playerHead.y, -11, 11),
          clamp(playerHead.y + 5.2, -11, 11),
        ];
        for (let i = 3; i <= 7 && i < boss.segments.length; i++) {
          boss.segments[i].wingOpen = true;
          boss.segments[i].temp = 1.0;
        }
      }
    } else if (boss.state === 'beam_charge') {
      // Segments 3..7 open mirror wings and become white-hot (temp = 1.0)!
      for (let i = 3; i <= 7 && i < boss.segments.length; i++) {
        boss.segments[i].wingOpen = true;
        boss.segments[i].temp = 1.0;
      }
      if (boss.stateTimer <= 0) {
        boss.state = 'beam_fire';
        boss.stateTimer = 1.2;
        pushEvent('BOSS_BEAM', qHead.x, qHead.y, { targets: boss.beamTargets });
        // Check if player head is caught in any rainbow focus lane
        const pHead = state.spine[0];
        if (pHead && state.overdriveTimer <= 0 && !state.gameOver && !state.victory) {
          for (let b = 0; b < boss.beamTargets.length; b++) {
            if (Math.abs(pHead.y - boss.beamTargets[b]) < 1.8) {
              pHead.hp = Math.max(0, pHead.hp - 24);
              pHead.hitFlash = 0.22;
              if ('damageFlash' in state) {
                state.damageFlash = Math.max(state.damageFlash || 0, 0.4);
              }
              state.roadSpeed = Math.max(24, state.roadSpeed - 7);
              state.cam.shake = Math.max(state.cam.shake, 0.6);
              if (pHead.hp <= 0) {
                state.gameOver = true;
              }
              break;
            }
          }
        }
      }
    } else if (boss.state === 'beam_fire') {
      // Mirror wings remain hot during beam_fire punish window
      if (boss.stateTimer <= 0) {
        boss.state = 'weave';
        boss.stateTimer = 3.4;
        boss.beamTargets = [];
      }
    }

    // Check Phase 1 -> Phase 2 mid-body severing conditions!
    let shouldSever = boss.hp <= boss.maxHp * 0.55;
    if (!shouldSever) {
      for (let evIdx = 0; evIdx < events.length; evIdx++) {
        if (events[evIdx].type === 'THERMAL_SHOCK') {
          shouldSever = true;
          break;
        }
      }
    }
    if (!shouldSever) {
      for (let i = 3; i <= 6 && i < boss.segments.length; i++) {
        const seg = boss.segments[i];
        if (seg.hp <= 0 || (seg.temp * seg.brittle >= 0.5)) {
          shouldSever = true;
          break;
        }
      }
    }
    // Also detect slung high-temp/cryo wreck hitting mid-segments 3..7
    if (!shouldSever) {
      for (let w = 0; w < state.wrecks.length; w++) {
        const wr = state.wrecks[w];
        if (Math.hypot(wr.vx, wr.vy) < 18) continue;
        for (let i = 3; i <= 7 && i < boss.segments.length; i++) {
          const seg = boss.segments[i];
          if (Math.hypot(wr.x - seg.x, wr.y - seg.y) < 4.5 && (wr.temp >= 0.7 || seg.temp * (wr.brittle || 0) >= 0.45)) {
            shouldSever = true;
            break;
          }
        }
        if (shouldSever) break;
      }
    }

    if (shouldSever) {
      severQueenMidBody(boss);
      return;
    }
  } else {
    // Phase 2: 5-segment Altar + 1.8s Absolute Vacuum Silence
    if (boss.state === 'hunt') {
      state.beat.vacuumSilence = Math.max(0, state.beat.vacuumSilence - dt * 4);
      boss.radarExposed = false;
      if (boss.stateTimer <= 0) {
        boss.state = 'silence_charge';
        boss.stateTimer = 1.8;
        boss.radarExposed = true;
        boss.radarFreq = 880;
        boss.radarRingRadius = 12.0;
        state.beat.vacuumSilence = 1.0;
      }
    } else if (boss.state === 'silence_charge') {
      state.beat.vacuumSilence = 1.0;
      boss.radarExposed = true;
      boss.radarFreq = 880;
      const p = clamp(boss.stateTimer / 1.8, 0, 1);
      boss.radarRingRadius = lerp(1.5, 12.0, p);

      // Check if player implodes the radar via SPOOF_EMP, SPINE_DECOUPLE, or high-speed wreck hit on head
      let imploded = false;
      for (let evIdx = 0; evIdx < events.length; evIdx++) {
        const ev = events[evIdx];
        if (ev.type === 'SPOOF_EMP' || (ev.type === 'SPINE_DECOUPLE' && (ev.power || 0) >= 1.2)) {
          imploded = true;
          break;
        }
      }
      if (!imploded) {
        for (let w = 0; w < state.wrecks.length; w++) {
          const wr = state.wrecks[w];
          if (Math.hypot(wr.vx, wr.vy) > 20 && Math.hypot(wr.x - qHead.x, wr.y - qHead.y) < 6.0) {
            imploded = true;
            break;
          }
        }
      }

      if (imploded) {
        implodeQueenRadar(boss);
        return;
      }

      if (boss.stateTimer <= 0) {
        // Silence ends with heavy shock pulse
        state.beat.vacuumSilence = 0;
        boss.radarExposed = false;
        boss.state = 'hunt';
        boss.stateTimer = 3.0;
        if (state.overdriveTimer <= 0) {
          playerHead.temp = Math.max(-0.9, playerHead.temp - 0.32);
          state.roadSpeed = Math.max(22, state.roadSpeed - 8);
        }
        emitShockwave(qHead.x, qHead.y, 18, '#e03131');
      }
    } else if (boss.state === 'paralyzed') {
      state.beat.vacuumSilence = 0;
      boss.radarExposed = false;
      // Final piercing blow check: player head rams through the paralyzed head or depletes hp!
      const headDist = Math.hypot(playerHead.x - qHead.x, playerHead.y - qHead.y);
      if (headDist < 5.6 && (state.overdriveTimer > 0 || state.roadSpeed > 44 || Math.hypot(playerHead.vx, playerHead.vy) > 10)) {
        boss.hp = 0;
      }
      if (boss.stateTimer <= 0) {
        boss.radarBroken = false;
        boss.state = 'hunt';
        boss.stateTimer = 2.8;
      }
    }

    if (boss.hp <= 0 || qHead.hp <= 0) {
      killQueenBoss(boss);
      return;
    }
  }

  updateBossParts(boss);
}

function consumeSpoofEmpEvents(events) {
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.type !== 'SPOOF_EMP') continue;

    const radius = ev.radius || 24;
    state.stats.spoofs += 1;
    emitShockwave(ev.x, ev.y, radius, '#f06595');

    // Affect enemies in radius (reverse-hijack!)
    const targets = state.enemies.slice();
    for (let j = 0; j < targets.length; j++) {
      const e = targets[j];
      if (!state.enemies.includes(e)) continue;
      const dist = Math.hypot(e.x - ev.x, e.y - ev.y);
      if (dist > radius && radius < 32) continue;

      if (e.kind === 'anchor') {
        const alreadyBolas = state.tethers.some((t) => t.mode === 'bolas' && (t.a === e || t.b === e));
        if (!alreadyBolas && (e.telegraphTimer > 0 || e.hookedTimer > 0 || state.harpoons.some((h) => h.src === e) || dist <= radius)) {
          linkTwinAnchorsIntoBolas(e);
        }
      } else if (e.kind === 'kettle') {
        detonateKettle(e, 14);
      } else if (e.kind === 'mirage' || e.isMirage) {
        evaporateMirage(e);
      } else {
        e.stunTimer = Math.max(e.stunTimer, 1.8);
        e.hitFlash = 0.16;
        e.hp -= 16;
        if (e.hp <= 0) killEnemy(e);
      }
    }

    // Affect active Boss
    if (state.boss) {
      if (state.boss.kind === 'queen' && (state.boss.state === 'silence_charge' || state.boss.radarExposed)) {
        implodeQueenRadar(state.boss);
      } else if (state.boss.kind === 'pendulum' && state.boss.state === 'punish') {
        triggerBellShatter(state.boss);
      }
    }
  }
}

function findNearestHostile(ox, oy, maxRange) {
  let bestTarget = null;
  let bestDist = maxRange;
  let isBoss = false;

  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (!e || e.hp <= 0 || e.isMirage || e.kind === 'mirage') continue;
    const d = Math.hypot(e.x - ox, e.y - oy);
    if (d <= bestDist) {
      bestDist = d;
      bestTarget = e;
      isBoss = false;
    }
  }

  if (state.boss && state.boss.hp > 0) {
    if (Array.isArray(state.boss.segments) && state.boss.segments.length > 0) {
      for (let i = 0; i < state.boss.segments.length; i++) {
        const seg = state.boss.segments[i];
        if (!seg || seg.destroyed || (seg.hp !== undefined && seg.hp <= 0)) continue;
        const d = Math.hypot(seg.x - ox, seg.y - oy);
        if (d <= bestDist) {
          bestDist = d;
          bestTarget = seg;
          isBoss = true;
        }
      }
    } else {
      const d = Math.hypot(state.boss.x - ox, state.boss.y - oy);
      if (d <= bestDist) {
        bestDist = d;
        bestTarget = state.boss;
        isBoss = true;
      }
    }
  }

  return bestTarget ? { target: bestTarget, isBoss, dist: bestDist } : null;
}

function updateHeadAutoWeapon(dt) {
  if (state.gameOver || state.victory || !state.spine || state.spine.length === 0) return;
  const head = state.spine[0];

  if (typeof state.headFireCd !== 'number') state.headFireCd = 0;
  if (state.headFireCd > 0) {
    state.headFireCd = Math.max(0, state.headFireCd - dt);
  }
  if (state.headFireCd > 0) return;
  if (!Array.isArray(state.bullets)) return;

  const found = findNearestHostile(head.x, head.y, 38);
  if (!found) return;

  state.headFireCd = 0.26;
  if (state.bullets.length >= 200) return;

  const target = found.target;
  head._barrelSide = (head._barrelSide || 1) * -1;
  const cy = Math.cos(head.yaw || 0);
  const sy = Math.sin(head.yaw || 0);
  const localX = (head.lx || 4.5) * 0.36;
  const localY = head._barrelSide * 0.62;
  const mx = head.x + localX * cy - localY * sy;
  const my = head.y + localX * sy + localY * cy;
  const mz = (head.z || 1.12) + 0.55;

  const tz = (target.z !== undefined ? target.z : 0.85) + 0.15;
  const dx = target.x - mx;
  const dy = target.y - my;
  const dz = tz - mz;
  const dist = Math.hypot(dx, dy, dz) || 1;
  const bulletSpeed = 74;

  state.bullets.push({
    x: mx,
    y: my,
    z: mz,
    vx: (dx / dist) * bulletSpeed,
    vy: (dy / dist) * bulletSpeed,
    vz: (dz / dist) * bulletSpeed,
    friendly: true,
    damage: 9,
    color: '#66d9e8',
    life: 0,
    maxLife: 0.9,
  });

  if (Array.isArray(state.muzzleFlashes)) {
    state.muzzleFlashes.push({
      x: mx,
      y: my,
      z: mz,
      size: 0.48,
      color: '#66d9e8',
      life: 0,
      maxLife: 0.08,
    });
  }
}

function updateSpineArmedModules(dt) {
  if (state.gameOver || state.victory || !state.spine || state.spine.length <= 1) return;
  const head = state.spine[0];

  for (let i = 1; i < state.spine.length; i++) {
    const seg = state.spine[i];
    if (!seg) continue;

    if (seg.kind === 'coil') {
      if (typeof state.overdriveCd === 'number' && state.overdriveCd > 0) {
        state.overdriveCd = Math.max(0, state.overdriveCd - 0.35 * dt);
      }
      if (head) {
        head.charge = clamp((head.charge || 0) + 0.06 * dt, 0, 1);
      }
    }

    seg._armCd = (seg._armCd ?? rand(0.15, 0.55)) - dt;
    if (seg._armCd > 0) continue;

    if (seg.kind === 'cryo') {
      seg._armCd = 1.35;
      if (!Array.isArray(state.bullets) || state.bullets.length >= 200) continue;
      const found = findNearestHostile(seg.x, seg.y, 28);
      if (!found) {
        seg._armCd = 0.25;
        continue;
      }
      const target = found.target;
      const mz = (seg.z || 1.0) + 0.55;
      const tz = (target.z !== undefined ? target.z : 0.85) + 0.15;
      const dx = target.x - seg.x;
      const dy = target.y - seg.y;
      const dz = tz - mz;
      const dist = Math.hypot(dx, dy, dz) || 1;
      const spd = 62;
      state.bullets.push({
        x: seg.x,
        y: seg.y,
        z: mz,
        vx: (dx / dist) * spd,
        vy: (dy / dist) * spd,
        vz: (dz / dist) * spd,
        friendly: true,
        cryo: true,
        damage: 5,
        color: '#74c0fc',
        life: 0,
        maxLife: 0.78,
      });
      if (Array.isArray(state.muzzleFlashes)) {
        state.muzzleFlashes.push({
          x: seg.x,
          y: seg.y,
          z: mz,
          size: 0.42,
          color: '#a5f3fc',
          life: 0,
          maxLife: 0.08,
        });
      }
    } else if (seg.kind === 'turbine') {
      seg._armCd = 0.42;
      let scorchedAny = false;
      for (let k = state.enemies.length - 1; k >= 0; k--) {
        const e = state.enemies[k];
        if (!e || e.hp <= 0 || e.isMirage || e.kind === 'mirage') continue;
        if (Math.hypot(e.x - seg.x, e.y - seg.y) <= 9.5) {
          scorchedAny = true;
          e.temp = clamp((e.temp || 0) + 0.35, -1, 1);
          const dmg = (e.brittle || 0) >= 0.5 ? 24 : 8;
          e.hp -= dmg;
          e.hitFlash = 0.08;
          emitParticles('fire', (seg.x + e.x) * 0.5, (seg.y + e.y) * 0.5, (seg.z || 1.0) + 0.2, 3, {
            color: '#ff922b',
            vx: (e.x - seg.x) * 2.2,
            vy: (e.y - seg.y) * 2.2,
          });
          if (e.hp <= 0) {
            killEnemy(e);
          }
        }
      }
      if (state.boss && state.boss.hp > 0) {
        const targets = Array.isArray(state.boss.segments) && state.boss.segments.length > 0
          ? state.boss.segments
          : [state.boss];
        for (let b = 0; b < targets.length; b++) {
          const bt = targets[b];
          if (!bt || bt.destroyed || (bt.hp !== undefined && bt.hp <= 0)) continue;
          if (Math.hypot(bt.x - seg.x, bt.y - seg.y) <= 10.5) {
            scorchedAny = true;
            bt.temp = clamp((bt.temp || 0) + 0.25, -1, 1);
            const dmg = (bt.brittle || 0) >= 0.5 ? 20 : 7;
            if (bt !== state.boss && bt.hp !== undefined) bt.hp = Math.max(0, bt.hp - dmg);
            state.boss.hp = Math.max(0, state.boss.hp - dmg);
            bt.hitFlash = 0.08;
            state.boss.hitFlash = 0.08;
            emitParticles('fire', (seg.x + bt.x) * 0.5, (seg.y + bt.y) * 0.5, (seg.z || 1.0) + 0.2, 3, { color: '#ff922b' });
            break;
          }
        }
      }
      if (!scorchedAny) seg._armCd = 0.2;
    } else if (seg.kind === 'coil') {
      seg._armCd = 1.1;
      const found = findNearestHostile(seg.x, seg.y, 14);
      if (!found) {
        seg._armCd = 0.25;
        continue;
      }
      const target = found.target;
      if (found.isBoss) {
        if (target !== state.boss && target.hp !== undefined) target.hp = Math.max(0, target.hp - 7);
        state.boss.hp = Math.max(0, state.boss.hp - 7);
        target.hitFlash = 0.09;
        state.boss.hitFlash = 0.09;
      } else {
        target.hp -= 7;
        target.slowTimer = Math.max(target.slowTimer || 0, 0.7);
        target.hitFlash = 0.09;
        if (target.hp <= 0) {
          killEnemy(target);
        }
      }
      emitParticles('spark', target.x, target.y, (target.z || 0.8) + 0.4, 6, { color: '#b197fc' });
      if (Array.isArray(state.muzzleFlashes)) {
        state.muzzleFlashes.push({
          x: seg.x,
          y: seg.y,
          z: (seg.z || 1.0) + 0.6,
          size: 0.45,
          color: '#f06595',
          life: 0,
          maxLife: 0.08,
        });
      }
    }
  }
}

export function updateEntities(dt) {
  // Reset internal trackers cleanly if resetState() was called
  if (state.time < lastSeenTime) {
    resetInternalTrackers();
  }
  lastSeenTime = state.time;

  // Snapshot events before processing
  const eventsSnapshot = state.events.slice();

  // Boss spawning timeline (Act II Pendulum at 75s or Act 2; Act III Queen at 165s or Act 3)
  if (state.act >= 3 || state.time >= 165) {
    if (!queenSpawned && !state.victory) {
      // If a test jumped straight to Act 3 while Pendulum was present, replace cleanly
      if (state.boss && state.boss.kind === 'pendulum' && state.time < 165) {
        state.beat.earplugMode = 0;
        state.boss = null;
      }
      if (!state.boss) {
        spawnQueenBoss();
      }
    }
  } else if (state.act === 2 || state.time >= 75) {
    if (!pendulumSpawned && !pendulumDefeated && !state.boss) {
      spawnPendulumBoss();
    }
  }

  consumeSpoofEmpEvents(eventsSnapshot);
  updateLiveModules(dt);
  updateHarpoons(dt);
  updateSaltPillars(dt);
  updateEnemies(dt);
  updateHeadAutoWeapon(dt);
  updateSpineArmedModules(dt);

  if (state.boss) {
    if (state.boss.kind === 'pendulum') {
      updatePendulumBoss(state.boss, dt, eventsSnapshot);
    } else if (state.boss.kind === 'queen') {
      updateQueenBoss(state.boss, dt, eventsSnapshot);
    }
  } else {
    // Ensure audio silence/earplug smoothly clears when no boss is active
    if (state.beat.earplugMode > 0) {
      state.beat.earplugMode = Math.max(0, state.beat.earplugMode - dt * 0.8);
    }
    if (state.beat.vacuumSilence > 0) {
      state.beat.vacuumSilence = Math.max(0, state.beat.vacuumSilence - dt * 2.0);
    }
  }

  // Synchronize activeEnemyFreq for audio.js & renderer.js harmonic lock feedback
  let activeFreq = 0;
  if (state.boss && state.boss.kind === 'queen' && state.boss.radarExposed) {
    activeFreq = state.boss.radarFreq || 880;
  } else {
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (e.telegraphTimer > 0 && e.freq > 0) {
        activeFreq = e.freq;
        if (e.freq === 880) break; // Prioritize twin-anchor 880Hz telegraph
      }
    }
  }
  state.beat.activeEnemyFreq = activeFreq;
}
