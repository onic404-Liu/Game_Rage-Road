// src/physics.js — Dynamic Spine Constraints, Bellows Cascade, Hooke Tethers,
// 4-Float Emergent Physics, Thermal Shock, Rigid-Body Collisions & Particle Simulation

import {
  state,
  COS30,
  SIN30,
  BASE_ROAD_SPEED,
  GRAVITY,
  clamp,
  lerp,
  rand,
  randInt,
  pointToSegmentDist,
  pushEvent,
  pushPopup,
  createSpineSegment,
} from './state.js';

const MAX_SPINE_GRAFTS = 6; // spine[0] is head, up to 6 armed grafted segments (length <= 7)
const MODULE_KINDS = ['turbine', 'cryo', 'coil'];

// --- Particle & FX Helpers ---

function spawnParticle(opts) {
  if (state.particles.length > 360) return;
  state.particles.push({
    x: opts.x,
    y: opts.y,
    z: opts.z,
    vx: opts.vx || 0,
    vy: opts.vy || 0,
    vz: opts.vz || 0,
    size: opts.size || 0.45,
    grow: opts.grow || 0,
    color: opts.color || '#d8b282',
    alpha: opts.alpha !== undefined ? opts.alpha : 0.5,
    life: 0,
    maxLife: opts.maxLife || 0.5,
    gravity: opts.gravity || 0,
    drag: opts.drag !== undefined ? opts.drag : 1,
    stroke: !!opts.stroke,
  });
}

function spawnDust(x, y, z, size = 0.48, alpha = 0.32) {
  const actColor =
    state.act === 1 ? '#ced4da' : state.act === 2 ? '#7950f2' : '#d99b52';
  spawnParticle({
    x,
    y,
    z: Math.max(0.14, z),
    vx: -state.roadSpeed * rand(0.75, 1.0) + rand(-1.5, 1.5),
    vy: rand(-1.6, 1.6),
    vz: rand(0.6, 2.2),
    size,
    grow: rand(0.7, 1.2),
    color: actColor,
    alpha,
    maxLife: rand(0.28, 0.52),
    drag: 0.94,
  });
}

function spawnSmoke(x, y, z, dark = true, size = 0.5) {
  spawnParticle({
    x,
    y,
    z,
    vx: -state.roadSpeed * rand(0.55, 0.85) + rand(-1.5, 1.5),
    vy: rand(-1.2, 1.2),
    vz: rand(2.0, 4.4),
    size,
    grow: rand(0.55, 0.95),
    color: dark ? '#2b2623' : '#adb5bd',
    alpha: dark ? 0.32 : 0.24,
    maxLife: rand(0.36, 0.68),
    drag: 0.95,
  });
}

function spawnSparks(x, y, z, count = 6, color = '#ffd43b') {
  for (let i = 0; i < count; i++) {
    const ang = rand(0, Math.PI * 2);
    const spd = rand(5, 16);
    spawnParticle({
      x,
      y,
      z,
      vx: Math.cos(ang) * spd - state.roadSpeed * 0.22,
      vy: Math.sin(ang) * spd,
      vz: rand(3.5, 10.5),
      size: rand(0.16, 0.32),
      grow: -0.25,
      color: Math.random() < 0.35 ? '#ffffff' : color,
      alpha: 0.95,
      maxLife: rand(0.16, 0.36),
      gravity: 24,
    });
  }
}

function spawnFire(x, y, z, vx, vy, vz, size = 0.52, maxLife = 0.3) {
  spawnParticle({
    x,
    y,
    z,
    vx,
    vy,
    vz,
    size,
    grow: rand(0.5, 1.1),
    color: Math.random() < 0.5 ? '#ff922b' : '#ff5252',
    alpha: 0.85,
    maxLife,
    drag: 0.92,
  });
}

function spawnFrostMist(x, y, z, count = 10) {
  for (let i = 0; i < count; i++) {
    const ang = rand(0, Math.PI * 2);
    const spd = rand(3, 11);
    spawnParticle({
      x,
      y,
      z: Math.max(0.25, z),
      vx: Math.cos(ang) * spd - state.roadSpeed * 0.28,
      vy: Math.sin(ang) * spd,
      vz: rand(1.2, 5.2),
      size: rand(0.38, 0.78),
      grow: rand(0.6, 1.2),
      color: Math.random() < 0.5 ? '#a5f3fc' : '#e0f2fe',
      alpha: 0.78,
      maxLife: rand(0.28, 0.55),
      drag: 0.9,
    });
  }
}

function spawnShockwave(x, y, maxRadius, color = '255, 224, 102', maxLife = 0.45) {
  state.shockwaves.push({
    x,
    y,
    radius: 0.7,
    maxRadius,
    life: 0,
    maxLife,
    color,
  });
}

function spawnShatterDebris(x, y, z, count = 12, iceThemed = true) {
  for (let i = 0; i < count; i++) {
    const ang = rand(0, Math.PI * 2);
    const spd = rand(8, 24);
    const color = iceThemed
      ? Math.random() < 0.58
        ? '#74c0fc'
        : Math.random() < 0.5
        ? '#e7f5ff'
        : '#343a40'
      : Math.random() < 0.5
      ? '#5c3d2e'
      : '#862e2e';
    state.debris.push({
      x,
      y,
      z: Math.max(0.45, z + 0.35),
      vx: Math.cos(ang) * spd - state.roadSpeed * 0.25,
      vy: Math.sin(ang) * spd,
      vz: rand(8, 20),
      lx: rand(0.3, 0.75),
      ly: rand(0.25, 0.55),
      lz: rand(0.18, 0.45),
      roll: rand(0, 6.28),
      pitch: rand(0, 6.28),
      yaw: rand(0, 6.28),
      vroll: rand(-16, 16),
      vpitch: rand(-16, 16),
      vyaw: rand(-12, 12),
      color,
      life: 0,
      maxLife: rand(1.1, 2.0),
      bounces: 0,
    });
  }
}

function spawnExplosion(x, y, z = 0.8, power = 1.0) {
  spawnShockwave(x, y, 7.5 * power, '255, 224, 102', 0.4 + 0.08 * power);

  for (let i = 0; i < Math.round(4 * power); i++) {
    spawnParticle({
      x: x + rand(-0.4, 0.4) * power,
      y: y + rand(-0.4, 0.4) * power,
      z: z + rand(0.2, 0.9) * power,
      vx: -state.roadSpeed * 0.2 + rand(-2, 2),
      vy: rand(-2, 2),
      vz: rand(1, 4),
      size: rand(0.9, 1.4) * power,
      grow: 2.0 * power,
      color: '#fff9db',
      alpha: 0.92,
      maxLife: rand(0.12, 0.2),
    });
  }

  for (let i = 0; i < Math.round(10 * power); i++) {
    const ang = rand(0, Math.PI * 2);
    const spd = rand(3, 10) * power;
    spawnParticle({
      x: x + rand(-0.5, 0.5) * power,
      y: y + rand(-0.5, 0.5) * power,
      z: z + rand(0.2, 0.8) * power,
      vx: Math.cos(ang) * spd - state.roadSpeed * 0.35,
      vy: Math.sin(ang) * spd,
      vz: rand(2.5, 9.5) * power,
      size: rand(0.6, 1.15) * power,
      grow: rand(0.5, 1.1) * power,
      color: Math.random() < 0.5 ? '#ff922b' : '#ff3b3b',
      alpha: 0.85,
      maxLife: rand(0.24, 0.46),
      drag: 0.9,
    });
  }

  for (let i = 0; i < Math.round(5 * power); i++) {
    spawnParticle({
      x: x + rand(-0.6, 0.6) * power,
      y: y + rand(-0.6, 0.6) * power,
      z: z + rand(0.4, 1.2) * power,
      vx: -state.roadSpeed * rand(0.65, 0.95) + rand(-2, 2),
      vy: rand(-2, 2),
      vz: rand(3, 7) * power,
      size: rand(0.55, 0.95) * power,
      grow: rand(0.6, 1.1) * power,
      color: '#342f2c',
      alpha: 0.28,
      maxLife: rand(0.38, 0.65),
      drag: 0.95,
    });
  }

  const count = Math.round(7 * power);
  for (let i = 0; i < count; i++) {
    const isTire = i < 2;
    const ang = rand(0, Math.PI * 2);
    const spd = rand(7, 19) * power;
    state.debris.push({
      x,
      y,
      z: Math.max(0.5, z + 0.4),
      vx: Math.cos(ang) * spd - state.roadSpeed * 0.3,
      vy: Math.sin(ang) * spd,
      vz: rand(9, 19) * power,
      lx: isTire ? 0.55 : rand(0.35, 0.85),
      ly: isTire ? 0.34 : rand(0.28, 0.6),
      lz: isTire ? 0.55 : rand(0.2, 0.48),
      roll: rand(0, 6.28),
      pitch: rand(0, 6.28),
      yaw: rand(0, 6.28),
      vroll: rand(-14, 14),
      vpitch: rand(-14, 14),
      vyaw: rand(-10, 10),
      color: isTire ? '#212529' : Math.random() < 0.5 ? '#5c3d2e' : '#862e2e',
      life: 0,
      maxLife: rand(1.1, 1.9),
      bounces: 0,
    });
  }
}

// --- Scenery Update ---

export function updateScenery(dt) {
  const safeDt = clamp(dt, 0, 0.05);
  state.scenery.roadScroll = (state.scenery.roadScroll + state.roadSpeed * safeDt) % 10;

  const span = Math.max(state.view.offscreenX || 140, 120);
  const minX = state.cam.x - span - 18;
  const maxX = state.cam.x + span + 18;

  const roadPatches = state.scenery.roadPatches;
  for (let i = 0; i < roadPatches.length; i++) {
    const p = roadPatches[i];
    p.x -= state.roadSpeed * safeDt;
    if (p.x < minX) {
      p.x = maxX + rand(0, 22);
      p.y = rand(-7.6, 7.6);
    }
  }

  const props = state.scenery.props;
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    p.x -= state.roadSpeed * safeDt;
    if (p.x < minX) {
      p.x = maxX + rand(0, 26);
      if (p.kind === 'post') {
        p.y = (p.y >= 0 ? 1 : -1) * rand(9.8, 11.6);
      } else if (p.kind === 'rock') {
        p.y = (Math.random() < 0.5 ? 1 : -1) * rand(12.0, 50);
      } else if (p.kind === 'wreck') {
        p.y = (Math.random() < 0.5 ? 1 : -1) * rand(13.0, 34);
        p.yaw = rand(-0.6, 0.6);
      } else if (p.kind === 'pebble') {
        const onRoad = Math.random() < 0.2;
        p.y = onRoad ? rand(-8.6, 8.6) : (Math.random() < 0.5 ? 1 : -1) * rand(9.4, 52);
      }
    }
  }

  const windScale = 0.65 + state.speedRatio * 0.85;
  const windLines = state.scenery.windLines;
  for (let i = 0; i < windLines.length; i++) {
    const w = windLines[i];
    w.x -= w.speed * safeDt * 0.9 * windScale * COS30;
    w.y += w.speed * safeDt * 0.9 * windScale * SIN30;
    if (w.x < -0.2 || w.y > 1.2) {
      if (Math.random() < 0.5) {
        w.x = rand(0.2, 1.2);
        w.y = -0.1;
      } else {
        w.x = 1.15;
        w.y = rand(-0.1, 0.8);
      }
    }
  }
}

// --- Entity Helpers & Enemy Destruction ---

function getPos(ent) {
  if (!ent) return { x: 0, y: 0, z: 0.7 };
  if (typeof ent.x === 'number' && typeof ent.y === 'number') {
    return { x: ent.x, y: ent.y, z: ent.z || 0.7 };
  }
  if (state.boss) {
    return {
      x: state.boss.x + (ent.ox || 0),
      y: state.boss.y + (ent.oy || 0),
      z: (state.boss.z || 1.0) + (ent.oz || 0.5),
    };
  }
  return { x: 0, y: 0, z: 0.7 };
}

function isBossPart(ent) {
  if (!ent || !state.boss) return false;
  if (ent.isBossPart || ent.kind === 'bossPart') return true;
  return Array.isArray(state.boss.parts) && state.boss.parts.includes(ent);
}

function isEntityAlive(ent) {
  if (!ent) return false;
  if (state.spine.includes(ent)) return true;
  if (state.enemies.includes(ent)) return ent.hp > 0;
  if (state.liveModules.includes(ent)) return true;
  if (state.wrecks.includes(ent)) return true;
  if (state.saltPillars.includes(ent)) return true;
  if (state.boss) {
    if (ent === state.boss) return state.boss.hp > 0;
    if (Array.isArray(state.boss.segments) && state.boss.segments.includes(ent)) {
      return !ent.destroyed && (ent.hp === undefined || ent.hp > 0);
    }
    if (Array.isArray(state.boss.parts) && state.boss.parts.includes(ent)) {
      return !ent.ripped && !ent.detached && (ent.hp === undefined || ent.hp > 0);
    }
  }
  return false;
}

function getModuleDropKind(ent) {
  if (ent.moduleKind && MODULE_KINDS.includes(ent.moduleKind)) return ent.moduleKind;
  if (ent.kind && MODULE_KINDS.includes(ent.kind)) return ent.kind;
  if (ent.kind === 'anchor') return 'coil';
  if (ent.kind === 'kettle') return 'turbine';
  if (ent.kind === 'cutter') return Math.random() < 0.5 ? 'turbine' : 'cryo';
  return MODULE_KINDS[randInt(0, MODULE_KINDS.length - 1)];
}

function maybeSpawnLiveModule(x, y, kind) {
  if (state.liveModules.length >= 6) return;
  const k = MODULE_KINDS.includes(kind) ? kind : MODULE_KINDS[randInt(0, 2)];
  state.liveModules.push({
    id: Math.floor(Math.random() * 1e9),
    kind: k,
    x,
    y: clamp(y, -9.5, 9.5),
    z: 0.9,
    vx: -state.roadSpeed * 0.15,
    vy: rand(-2, 2),
    vz: 0,
    yaw: rand(-0.2, 0.2),
    roll: 0,
    pitch: 0,
    lx: 2.7,
    ly: 1.65,
    lz: 1.35,
    mass: k === 'cryo' ? 6.5 : k === 'coil' ? 5.5 : 5.0,
    temp: k === 'turbine' ? 0.55 : k === 'cryo' ? -0.2 : 0.3,
    brittle: 0,
    charge: 0,
    hp: 130,
    maxHp: 130,
    pulsePhase: rand(0, Math.PI * 2),
  });
}

function awardScore(basePoints, addCombo = true) {
  if (!state.stats) return;
  if (addCombo) {
    state.stats.combo = (state.stats.combo || 0) + 1;
    state.stats.maxCombo = Math.max(state.stats.maxCombo || 0, state.stats.combo);
    state.stats.comboTimer = 4.2;
  }
  const mult = 1 + Math.min(2.0, (state.stats.combo || 0) * 0.08);
  state.stats.score = (state.stats.score || 0) + Math.round(basePoints * mult);
}

function removeEnemyHarpoons(enemy) {
  if (!Array.isArray(state.harpoons)) return;
  for (let i = state.harpoons.length - 1; i >= 0; i--) {
    if (state.harpoons[i].src === enemy) {
      state.harpoons.splice(i, 1);
    }
  }
}

function evaporateMirage(e) {
  const idx = state.enemies.indexOf(e);
  if (idx === -1) return;
  state.enemies.splice(idx, 1);
  removeEnemyHarpoons(e);
  state.stats.kills++;
  awardScore(60);
  spawnSparks(e.x, e.y, e.z + 0.5, 12, '#b197fc');
  spawnShockwave(e.x, e.y, 4.2, '177, 151, 252', 0.28);
}

function shatterEnemy(e) {
  const idx = state.enemies.indexOf(e);
  if (idx === -1) return;
  state.enemies.splice(idx, 1);
  removeEnemyHarpoons(e);
  state.stats.kills++;
  awardScore(140);
  spawnFrostMist(e.x, e.y, e.z + 0.5, 12);
  spawnShockwave(e.x, e.y, 6.0, '116, 192, 252', 0.36);
  spawnShatterDebris(e.x, e.y, e.z + 0.4, 12, true);
  pushEvent('EXPLOSION', e.x, e.y, { power: 0.95, shatter: true });
  if (Math.random() < 0.38) {
    maybeSpawnLiveModule(e.x, e.y, getModuleDropKind(e));
  }
}

function killEnemy(e, opts = {}) {
  if (e.kind === 'mirage') {
    evaporateMirage(e);
    return;
  }
  const idx = state.enemies.indexOf(e);
  if (idx === -1) return;
  state.enemies.splice(idx, 1);
  removeEnemyHarpoons(e);
  state.stats.kills++;
  awardScore(e.kind === 'bastion' ? 220 : e.kind === 'anchor' ? 140 : 100);

  const flipDir = e.y >= 0 ? 1 : -1;
  const isCut = !!opts.razorCut;
  const instantExplode = !isCut && Math.random() < 0.48;

  if (instantExplode) {
    spawnExplosion(e.x, e.y, e.z, e.boss ? 1.45 : 1.0);
    pushEvent('EXPLOSION', e.x, e.y, { power: 1.0 });
    state.wrecks.push({
      x: e.x,
      y: e.y,
      z: (e.lz || 1.0) * 0.45,
      vx: -state.roadSpeed * 0.28,
      vy: flipDir * rand(1.4, 3.8),
      vz: rand(4.5, 8.0),
      lx: e.lx || 2.5,
      ly: e.ly || 1.5,
      lz: (e.lz || 1.0) * 0.88,
      mass: (e.mass || 3.0) * 1.15,
      roll: flipDir * rand(0.2, 0.7),
      pitch: rand(-0.2, 0.2),
      yaw: (e.yaw || 0) + rand(-0.5, 0.5),
      vroll: flipDir * rand(2.5, 5.5),
      vpitch: rand(-2.5, 2.5),
      vyaw: rand(-3.5, 3.5),
      color: '#2d2622',
      temp: 0.8,
      brittle: e.brittle || 0,
      bounces: 1,
      exploded: true,
      phaseTriggered: true,
      life: 0,
      trailTimer: 0,
    });
  } else {
    spawnSparks(e.x, e.y, e.z + 0.4, isCut ? 14 : 10, isCut ? '#ff922b' : '#ffd43b');
    state.wrecks.push({
      x: e.x,
      y: e.y,
      z: (e.z || 0.7) + 0.3,
      vx: isCut ? rand(-10, -2) : rand(-7, 2),
      vy: flipDir * rand(4.5, 9.0),
      vz: isCut ? rand(10.0, 14.5) : rand(11.0, 15.5),
      lx: e.lx || 2.5,
      ly: e.ly || 1.5,
      lz: e.lz || 1.0,
      mass: (e.mass || 3.0) * 1.1,
      roll: e.roll || 0,
      pitch: e.pitch || 0,
      yaw: e.yaw || 0,
      vroll: isCut ? flipDir * 13.5 : flipDir * rand(9.0, 14.5),
      vpitch: rand(-8.0, 8.0),
      vyaw: rand(-4.0, 4.0),
      color: e.color || '#c92a2a',
      temp: isCut ? 0.85 : e.temp || 0.3,
      brittle: e.brittle || 0,
      bounces: 0,
      exploded: false,
      phaseTriggered: true,
      life: 0,
      trailTimer: 0,
    });
  }

  if (Math.random() < 0.38) {
    maybeSpawnLiveModule(e.x, e.y, getModuleDropKind(e));
  }
}

function damageEnemy(e, dmg, hitX, hitY, hitZ, opts = {}) {
  if (!e || e.hp <= 0) return;
  if (e.kind === 'mirage') {
    evaporateMirage(e);
    return;
  }
  e.hp -= dmg;
  e.hitFlash = 0.09;
  if (hitX !== undefined) {
    spawnSparks(hitX, hitY, hitZ || 0.7, 4);
  }
  if (e.hp <= 0) {
    killEnemy(e, opts);
  }
}

function graftModuleOntoSpine(kind, x, y) {
  if (state.spine.length === 0) return false;
  const head = state.spine[0];
  if (state.spine.length - 1 < MAX_SPINE_GRAFTS) {
    const tail = state.spine[state.spine.length - 1];
    const seg = createSpineSegment(kind, tail.x - tail.lx * 0.9, tail.y);
    seg.yaw = tail.yaw;
    state.spine.push(seg);
    state.stats.grafts++;
    state.stats.maxSpine = Math.max(state.stats.maxSpine, state.spine.length - 1);
    awardScore(90);
    // Heal head & trailers slightly on every successful graft
    if (head) head.hp = Math.min(head.maxHp, head.hp + 20);
    for (let i = 1; i < state.spine.length; i++) {
      state.spine[i].hp = Math.min(state.spine[i].maxHp, state.spine[i].hp + 10);
    }
    pushEvent('GRAFT', x, y, { kind });
    pushPopup('🔧 嫁接 +20HP', x, y, 1.9, '#74c0fc');
    spawnSparks(x, y, 0.9, 12, '#74c0fc');
    spawnShockwave(x, y, 3.8, '102, 217, 232', 0.25);
    return true;
  }
  // At max 6 grafted segments: repair & overcharge existing spine
  for (let i = 0; i < state.spine.length; i++) {
    state.spine[i].hp = Math.min(state.spine[i].maxHp, state.spine[i].hp + 40);
  }
  head.charge = clamp(head.charge + 0.3, 0, 1);
  awardScore(110);
  spawnSparks(x, y, 0.9, 10, '#ffd43b');
  return false;
}

// --- Rigid-Body Box Collision & 4-Float Reactions ---

function resolveBoxCollision(a, b, restitution = 0.48) {
  const alx = a.lx || 2.5;
  const aly = a.ly || 1.5;
  const blx = b.lx || 2.5;
  const bly = b.ly || 1.5;

  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const ox = (alx + blx) * 0.48 - Math.abs(dx);
  const oy = (aly + bly) * 0.48 - Math.abs(dy);
  if (ox <= 0 || oy <= 0) return null;

  let nx = 0;
  let ny = 0;
  let pen = 0;
  if (ox < oy) {
    nx = dx >= 0 ? 1 : -1;
    pen = ox;
  } else {
    ny = dy >= 0 ? 1 : -1;
    pen = oy;
  }

  const invA = a.immovable ? 0 : 1 / (a.mass || 3);
  const invB = b.immovable ? 0 : 1 / (b.mass || 3);
  const invSum = invA + invB;
  if (invSum <= 0) return null;

  a.x += nx * pen * (invA / invSum);
  a.y += ny * pen * (invA / invSum);
  b.x -= nx * pen * (invB / invSum);
  b.y -= ny * pen * (invB / invSum);

  const rvx = (a.vx || 0) - (b.vx || 0);
  const rvy = (a.vy || 0) - (b.vy || 0);
  const velAlongNormal = rvx * nx + rvy * ny;
  let impactSpeed = 0;
  let impulse = 0;

  if (velAlongNormal < 0) {
    impactSpeed = -velAlongNormal;
    impulse = (-(1 + restitution) * velAlongNormal) / invSum;
    if (!a.immovable) {
      a.vx = (a.vx || 0) + impulse * invA * nx;
      a.vy = (a.vy || 0) + impulse * invA * ny;
    }
    if (!b.immovable) {
      b.vx = (b.vx || 0) - impulse * invB * nx;
      b.vy = (b.vy || 0) - impulse * invB * ny;
    }
  }

  return {
    nx,
    ny,
    impactSpeed,
    impulse,
    cx: (a.x + b.x) * 0.5,
    cy: (a.y + b.y) * 0.5,
  };
}

function getBossCollisionTargets() {
  const targets = [];
  const boss = state.boss;
  if (!boss || boss.hp <= 0) return targets;
  if (Array.isArray(boss.segments) && boss.segments.length > 0) {
    for (let i = 0; i < boss.segments.length; i++) {
      const seg = boss.segments[i];
      if (!seg.destroyed && (seg.hp === undefined || seg.hp > 0)) {
        targets.push({ obj: seg, segIndex: i });
      }
    }
  } else {
    targets.push({ obj: boss, segIndex: -1 });
  }
  return targets;
}

function triggerThermalShock(cx, cy, a, b, bossSegIdx = -1) {
  if ((a._shockCd || 0) > 0 && (b._shockCd || 0) > 0) return false;
  a._shockCd = 0.16;
  b._shockCd = 0.16;

  state.hitStopTimer = Math.max(state.hitStopTimer, 0.045);
  state.cam.shake = Math.max(state.cam.shake, 0.9);
  state.stats.thermalShocks++;

  pushEvent('THERMAL_SHOCK', cx, cy, { power: 1.5, segIndex: bossSegIdx });
  pushPopup('❄️🔥 熱震碎甲!', cx, cy, 2.1, '#ffe066');

  // Double-layer shockwave & crystalline ice-iron shrapnel
  spawnShockwave(cx, cy, 14.0, '116, 192, 252', 0.48);
  spawnShockwave(cx, cy, 10.5, '255, 190, 11', 0.36);
  spawnFrostMist(cx, cy, 0.9, 12);
  spawnShatterDebris(cx, cy, 0.9, 14, true);

  // AoE shatter & blast on nearby enemies
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    const e = state.enemies[i];
    const d = Math.hypot(e.x - cx, e.y - cy);
    if (d < 14.0) {
      const falloff = 1 - d / 14.0;
      const ang = Math.atan2(e.y - cy, e.x - cx);
      e.vx += Math.cos(ang) * 16 * falloff;
      e.vy += Math.sin(ang) * 16 * falloff;
      if (e.brittle >= 0.5) {
        shatterEnemy(e);
      } else {
        damageEnemy(e, 55 * (0.4 + 0.6 * falloff), e.x, e.y, e.z + 0.5);
      }
    }
  }

  // Boss armor-break stagger if boss is involved or within shockwave radius
  const boss = state.boss;
  if (boss && boss.hp > 0) {
    const targets = getBossCollisionTargets();
    let bossHit = false;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i].obj;
      if (t === a || t === b || Math.hypot(t.x - cx, t.y - cy) < 12.0) {
        bossHit = true;
        t.armorBroken = true;
        t.brittle = 0;
        t.hitFlash = 0.25;
        if (t.hp !== undefined) t.hp = Math.max(0, t.hp - 110);
      }
    }
    if (bossHit) {
      boss.armorBroken = true;
      boss.stunTimer = Math.max(boss.stunTimer || 0, 2.5);
      boss.hitFlash = 0.25;
      boss.hp = Math.max(0, boss.hp - 120);
      if (boss.kind === 'pendulum' && (boss.punishTimer > 0 || boss.state === 'punish' || boss.vulnerable)) {
        pushEvent('BELL_SHATTER', cx, cy, { power: 1.8 });
      }
    }
  }

  return true;
}

function checkThermalShockPair(a, b, cx, cy, bossSegIdx = -1) {
  const ta = a.temp || 0;
  const tb = b.temp || 0;
  const ba = a.brittle || 0;
  const bb = b.brittle || 0;
  if (ta * bb >= 0.5 || tb * ba >= 0.5) {
    return triggerThermalShock(cx, cy, a, b, bossSegIdx);
  }
  return false;
}

// --- Spine Dynamics & Bellows Cascade ---

function updateSpine(dt) {
  if (state.spine.length === 0) {
    state.gameOver = true;
    return;
  }

  const head = state.spine[0];
  if (head.hp <= 0) {
    head.hp = 0;
    state.gameOver = true;
  }
  const N = state.spine.length - 1;
  state.stats.maxSpine = Math.max(state.stats.maxSpine, N);

  let turbineCount = 0;
  let cryoCount = 0;
  let coilCount = 0;
  let totalMass = head.mass || 16.0;

  for (let i = 1; i < state.spine.length; i++) {
    const seg = state.spine[i];
    totalMass += seg.mass || 5.5;
    if (seg.kind === 'turbine') turbineCount++;
    else if (seg.kind === 'cryo') cryoCount++;
    else if (seg.kind === 'coil') coilCount++;
  }

  const synCryo2 = cryoCount >= 2;
  const synTurbine2 = turbineCount >= 2;
  const synCoil2 = coilCount >= 2;
  const synTrinity = cryoCount >= 1 && turbineCount >= 1 && coilCount >= 1;
  const wasTrinity = !!state.synergies?.trinity;
  state.synergies = {
    cryo2: synCryo2,
    turbine2: synTurbine2,
    coil2: synCoil2,
    trinity: synTrinity,
  };
  if (synTrinity && !wasTrinity) {
    pushPopup('✨ 三色和弦 +20%傷!', head.x, head.y, 2.3, '#ffe066');
    pushEvent('SYNERGY_ON', head.x, head.y, { kind: 'trinity' });
  }

  // 2D Convoy Controls: A/D/Left/Right -> lateral lane dodge (+Y/-Y); W/S/Up/Down -> surge forward / brake back
  const keys = state.input.keys || {};
  const isMoveLeft = !!(
    keys.KeyA ||
    keys.ArrowLeft ||
    keys.a ||
    keys.A ||
    keys.arrowleft ||
    keys.virtualLeft
  );
  const isMoveRight = !!(
    keys.KeyD ||
    keys.ArrowRight ||
    keys.d ||
    keys.D ||
    keys.arrowright ||
    keys.virtualRight
  );
  const isSurgeFwd = !!(
    keys.KeyW ||
    keys.ArrowUp ||
    keys.w ||
    keys.W ||
    keys.arrowup
  );
  const isBrakeBack = !!(
    keys.KeyS ||
    keys.ArrowDown ||
    keys.s ||
    keys.S ||
    keys.arrowdown
  );

  const inputY = (isMoveLeft ? 1 : 0) - (isMoveRight ? 1 : 0);
  const inputX = (isSurgeFwd ? 1 : 0) - (isBrakeBack ? 1 : 0);

  // Count enemy harpoon drag if present
  let enemyHarpoonDrag = 0;
  for (let i = 0; i < state.harpoons.length; i++) {
    if (!state.harpoons[i].friendly) enemyHarpoonDrag += 6.0;
  }
  if ((head.slowTimer || 0) > 0) {
    head.slowTimer = Math.max(0, head.slowTimer - dt);
  }

  // Speed & mass-vs-turbine balance (full auto-cruise + W/S surge/brake + Turbine synergy)
  const extraMass = Math.max(0, totalMass - (head.mass || 16.0));
  const falconBoost = N <= 2 ? 1.16 : 1.0;
  const turbineSynergyBoost = synTurbine2 ? 1.14 : 1.0;
  let targetSpeed =
    (BASE_ROAD_SPEED * falconBoost -
      extraMass * 0.42 +
      turbineCount * 10.5 -
      Math.min(18, enemyHarpoonDrag)) *
    turbineSynergyBoost;

  if (inputX > 0) targetSpeed *= 1.15;
  else if (inputX < 0) targetSpeed *= 0.82;

  if ((head.slowTimer || 0) > 0) targetSpeed *= 0.85;
  if (state.overdriveTimer > 0) targetSpeed *= 1.45;
  if (state.backfireTimer > 0) targetSpeed *= 0.75;
  targetSpeed = clamp(targetSpeed, 14, 108);

  state.roadSpeed = lerp(state.roadSpeed, targetSpeed, clamp(dt * 4.2, 0, 1));
  state.speedRatio = clamp((state.roadSpeed - 22) / 60, 0, 1);

  // Kiln-Head 2D steering (A/D lateral + W/S longitudinal surge/brake)
  const agility = (N <= 2 ? 1.85 : clamp(1.25 - N * 0.05, 0.75, 1.25)) * (inputX < 0 ? 1.18 : 1.0);
  const overdriveAgility = state.overdriveTimer > 0 ? 1.25 : 1.0;
  const maxLatSpeed = 21.0 * agility * overdriveAgility;

  const desiredVy = inputY * maxLatSpeed;
  const anchorX = inputX > 0 ? 16.5 : inputX < 0 ? -4.5 : 6.5;
  const desiredVx = (anchorX - head.x) * (inputX !== 0 ? 3.1 : 1.65);

  if (!state.gameOver && !state.victory) {
    head.vx = lerp(head.vx || 0, desiredVx, clamp(dt * 6.8, 0, 1));
    head.vy = lerp(head.vy || 0, desiredVy, clamp(dt * 7.5 * agility, 0, 1));
  } else {
    head.vx = lerp(head.vx || 0, 0, clamp(dt * 3.0, 0, 1));
    head.vy = lerp(head.vy || 0, 0, clamp(dt * 3.0, 0, 1));
  }

  head.x = clamp(head.x + head.vx * dt, -10.5, 22.0);
  head.y = clamp(head.y + head.vy * dt, -11.5, 11.5);
  head.yaw = clamp(head.vy * 0.036, -0.52, 0.52);
  head.roll = clamp(-head.vy * 0.032, -0.32, 0.32);
  head.pitch = clamp(-head.vx * 0.004 - (state.roadSpeed - BASE_ROAD_SPEED) * 0.002, -0.14, 0.14);
  head.bouncePhase += dt * (12 + state.speedRatio * 10);
  head.z = head.lz * 0.5 + 0.2 + Math.sin(head.bouncePhase) * 0.055;

  // Dynamic Thermal Balance (prevents 1s saturation to 1.0 at 0 trailers)
  if (!state.gameOver && !state.victory) {
    const speedFactor = (state.roadSpeed - BASE_ROAD_SPEED) * 0.011;
    const harpoonChill = enemyHarpoonDrag > 0 ? Math.min(0.95, 0.35 + enemyHarpoonDrag * 0.045) : 0;
    const targetTemp = clamp(
      0.38 +
        speedFactor +
        turbineCount * 0.12 -
        cryoCount * 0.05 +
        (inputX > 0 ? 0.1 : inputX < 0 ? -0.1 : 0) +
        (state.overdriveTimer > 0 ? 0.36 : 0) -
        harpoonChill,
      -1.0,
      0.96
    );
    const tempRate = enemyHarpoonDrag > 0 ? 0.42 : 0.52;
    head.temp = clamp(lerp(head.temp, targetTemp, clamp(dt * tempRate, 0, 1)), -1.0, 1.0);
    if (state.overdriveTimer > 0) {
      head.temp = Math.max(head.temp, 0.48);
    }
    if (head.temp <= -0.99) {
      head.temp = -1.0;
      state.gameOver = true;
    }
  }

  // Coil passive charge + decay of temporary flags
  head.charge = clamp((head.charge || 0) + 0.28 * coilCount * dt, 0, 1.0);
  if (head.hitFlash > 0) head.hitFlash = Math.max(0, head.hitFlash - dt);
  if (head.brittle > 0) head.brittle = Math.max(0, head.brittle - dt / 4.5);
  if ((head._shockCd || 0) > 0) head._shockCd = Math.max(0, head._shockCd - dt);

  // Head exhaust / wheel dust / frost / overdrive particles
  head.dustTimer -= dt;
  if (head.dustTimer <= 0) {
    head.dustTimer = state.overdriveTimer > 0 ? 0.03 : 0.055;
    const side = Math.random() < 0.5 ? 1 : -1;
    spawnDust(head.x - head.lx * 0.42, head.y + side * head.ly * 0.48, 0.22, rand(0.45, 0.7), 0.3);

    if (state.overdriveTimer > 0) {
      spawnParticle({
        x: head.x - head.lx * 0.55,
        y: head.y + rand(-0.45, 0.45),
        z: head.z + 0.1,
        vx: -state.roadSpeed * 0.75,
        vy: rand(-1.5, 1.5),
        vz: rand(0.2, 1.8),
        size: rand(0.45, 0.8),
        grow: 0.4,
        color: Math.random() < 0.5 ? '#e7f5ff' : '#3bc9db',
        alpha: 0.9,
        maxLife: 0.22,
      });
    } else if (state.backfireTimer > 0) {
      spawnSmoke(head.x - head.lx * 0.5, head.y, head.z + 0.3, true, rand(0.65, 1.05));
    } else if (head.temp < -0.15) {
      spawnFrostMist(head.x - head.lx * 0.35, head.y + side * head.ly * 0.45, 0.3, 1);
    }
  }

  // Camera tracks convoy smoothly
  state.cam.x = -5.5;
  state.cam.y = lerp(state.cam.y, head.y * 0.35, clamp(dt * 2.5, 0, 1));

  // Position-Based Distance Constraints & Bellows Cascade for spine[1..N]
  const safeDt = Math.max(dt, 0.001);
  for (let i = 1; i < state.spine.length; i++) {
    const front = state.spine[i - 1];
    const seg = state.spine[i];
    const prevX = seg.x;
    const prevY = seg.y;

    const spacing = (front.lx + seg.lx) * 0.5 + 0.75;

    // Road flow pulls segment backward, slight lateral inertia whips the tail
    seg.x -= state.roadSpeed * dt * 0.55;
    seg.y += (seg.vy || 0) * dt * 0.22;

    let dx = seg.x - front.x;
    let dy = seg.y - front.y;
    if (dx > -spacing * 0.2) dx = -spacing * 0.2;
    const dist = Math.hypot(dx, dy) || 1;
    seg.x = front.x + (dx / dist) * spacing;
    seg.y = clamp(front.y + (dy / dist) * spacing, -15.5, 15.5);

    seg.vx = (seg.x - prevX) / safeDt;
    seg.vy = (seg.y - prevY) / safeDt;
    seg.yaw = Math.atan2(front.y - seg.y, front.x - seg.x);
    seg.roll = clamp(-seg.vy * 0.038, -0.36, 0.36);
    seg.pitch = clamp(-seg.vx * 0.004, -0.14, 0.14);
    seg.bouncePhase += dt * (12 + state.speedRatio * 10);
    seg.z = seg.lz * 0.5 + 0.2 + Math.sin(seg.bouncePhase) * 0.05;

    if (seg.hitFlash > 0) seg.hitFlash = Math.max(0, seg.hitFlash - dt);
    if (seg.brittle > 0) seg.brittle = Math.max(0, seg.brittle - dt / 4.5);
    if ((seg._shockCd || 0) > 0) seg._shockCd = Math.max(0, seg._shockCd - dt);

    // Bellows Cascade temperature target
    let targetTemp = 0.22 * i + 0.25 * turbineCount - 0.08 * cryoCount;
    if (N <= 2) {
      targetTemp = Math.min(targetTemp, 0.42);
    } else if (N >= 6) {
      targetTemp += 0.16;
    }
    targetTemp = clamp(targetTemp, -0.5, 1.0);
    seg.temp = lerp(seg.temp, targetTemp, clamp(dt * 0.65, 0, 1));

    // Segment dust / turbine jet / melt warning
    seg.dustTimer -= dt;
    if (seg.dustTimer <= 0) {
      seg.dustTimer = 0.075;
      const side = Math.random() < 0.5 ? 1 : -1;
      spawnDust(seg.x - seg.lx * 0.35, seg.y + side * seg.ly * 0.45, 0.2, rand(0.38, 0.6), 0.25);
      if (seg.kind === 'turbine') {
        spawnFire(
          seg.x - seg.lx * 0.48,
          seg.y,
          seg.z + 0.1,
          -state.roadSpeed * 0.6,
          rand(-1, 1),
          rand(0.5, 2.0),
          0.36,
          0.16
        );
      }
    }

    seg.meltTimer = 0;
  }
}

// --- Hooke Electromagnetic Tethers ---

function updateTethers(dt) {
  const head = state.spine[0];
  if (!head) return;

  for (let i = state.tethers.length - 1; i >= 0; i--) {
    const t = state.tethers[i];
    t.life = (t.life || 0) + dt;
    if (t.cutCd > 0) t.cutCd = Math.max(0, t.cutCd - dt);

    if ((t.maxLife && t.life >= t.maxLife) || !isEntityAlive(t.a) || !isEntityAlive(t.b)) {
      state.tethers.splice(i, 1);
      continue;
    }

    if (t.mode === 'reel') {
      const target = t.b;
      if (isBossPart(target)) {
        const bPos = getPos(target);
        const dx = bPos.x - head.x;
        const dy = bPos.y - head.y;
        const L = Math.hypot(dx, dy) || 0.001;
        const restLen = t.restLen || 6.5;
        const maxLen = t.maxLen || 15.5;
        t.tension = clamp((L - restLen) / Math.max(1, maxLen - restLen), 0, 1.2);

        // Mild spring resistance on head so orbital pulling feels physical
        if (L > restLen && state.boss) {
          const force = 12.0 * (L - restLen);
          const invHead = 1 / (head.mass || 16);
          head.vx += (dx / L) * force * invHead * dt;
          head.vy += (dy / L) * force * invHead * dt;
        }

        if (t.tension >= 0.9) {
          t.ripTimer = (t.ripTimer || 0) + dt;
          if (Math.random() < 0.45) {
            spawnSparks(bPos.x, bPos.y, bPos.z + 0.4, 2, '#ff922b');
          }
        } else {
          t.ripTimer = Math.max(0, (t.ripTimer || 0) - dt * 0.5);
        }

        if (t.ripTimer >= 0.6) {
          // Tear boss part off and magnet-weld onto spine!
          target.ripped = true;
          target.detached = true;
          target.hp = 0;
          if (state.boss) {
            state.boss.hitFlash = 0.16;
            state.boss.hp = Math.max(0, state.boss.hp - 45);
          }
          const graftKind = getModuleDropKind(target);
          spawnExplosion(bPos.x, bPos.y, bPos.z, 0.85);
          const tail = state.spine[state.spine.length - 1];
          graftModuleOntoSpine(graftKind, tail.x, tail.y);
          state.tethers.splice(i, 1);
          continue;
        }
      } else {
        // Reel liveModule / crippled enemy / wreck toward rear arc-jaw
        const tail = state.spine[state.spine.length - 1];
        const jawX = tail.x - tail.lx * 0.45;
        const jawY = tail.y;
        const dx = jawX - target.x;
        const dy = jawY - target.y;
        const dist = Math.hypot(dx, dy) || 0.001;

        t.tension = clamp(dist / 16.0, 0.25, 0.9);
        const pullSpeed = 38.0;
        target.vx = lerp(target.vx || 0, (dx / dist) * pullSpeed, clamp(dt * 10, 0, 1));
        target.vy = lerp(target.vy || 0, (dy / dist) * pullSpeed, clamp(dt * 10, 0, 1));
        target.x += target.vx * dt;
        target.y += target.vy * dt;

        if (dist < 2.65) {
          const graftKind = getModuleDropKind(target);
          let idx = state.liveModules.indexOf(target);
          if (idx !== -1) state.liveModules.splice(idx, 1);
          idx = state.enemies.indexOf(target);
          if (idx !== -1) {
            state.enemies.splice(idx, 1);
            state.stats.kills++;
          }
          idx = state.wrecks.indexOf(target);
          if (idx !== -1) state.wrecks.splice(idx, 1);

          graftModuleOntoSpine(graftKind, jawX, jawY);
          state.tethers.splice(i, 1);
          continue;
        }
      }
    } else if (t.mode === 'tether') {
      const a = t.a;
      const b = t.b;
      const aPos = getPos(a);
      const bPos = getPos(b);
      const dx = bPos.x - aPos.x;
      const dy = bPos.y - aPos.y;
      const L = Math.hypot(dx, dy) || 0.001;
      const restLen = t.restLen || 7.5;
      const maxLen = t.maxLen || 21.0;

      t.tension = clamp((L - restLen) / Math.max(1, maxLen - restLen), 0, 1.2);

      // Bidirectional Hooke spring force (supports orbital slingshot & enemy yanking)
      if (L > restLen) {
        const nx = dx / L;
        const ny = dy / L;
        const ks = 20.0;
        const force = ks * (L - restLen);
        const invMa = a.immovable || state.saltPillars.includes(a) ? 0 : 1 / (a.mass || 16);
        const invMb = b.immovable || state.saltPillars.includes(b) ? 0 : 1 / (b.mass || 4);

        if (invMa > 0) {
          a.vx = (a.vx || 0) + nx * force * invMa * dt;
          a.vy = (a.vy || 0) + ny * force * invMa * dt;
        }
        if (invMb > 0) {
          b.vx = (b.vx || 0) - nx * force * invMb * dt;
          b.vy = (b.vy || 0) - ny * force * invMb * dt;
          if (b.vyaw !== undefined) b.vyaw += rand(-3, 3) * dt;
        }
      }

      // Razor Wire Cutting when tension >= 0.75
      if (t.tension >= 0.75) {
        for (let j = state.enemies.length - 1; j >= 0; j--) {
          const e = state.enemies[j];
          if (e === a || e === b) continue;
          const d = pointToSegmentDist(e.x, e.y, aPos.x, aPos.y, bPos.x, bPos.y);
          if (d < (e.ly || 1.5) * 0.65 + 0.3) {
            if (e.kind === 'mirage') {
              evaporateMirage(e);
            } else if (!e.boss && (e.mass || 3.0) <= 6.5) {
              pushEvent('RAZOR_CUT', e.x, e.y, { power: 1.0 });
              state.hitStopTimer = Math.max(state.hitStopTimer, 0.02);
              damageEnemy(e, e.maxHp + 20, e.x, e.y, (e.z || 0.7) + 0.5, { razorCut: true });
            } else if (!t.cutCd) {
              t.cutCd = 0.25;
              pushEvent('RAZOR_CUT', e.x, e.y, { power: 0.8 });
              damageEnemy(e, 28, e.x, e.y, (e.z || 0.7) + 0.5);
            }
          }
        }
      }
    } else if (t.mode === 'bolas') {
      const a = t.a;
      const b = t.b;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const L = Math.hypot(dx, dy) || 0.001;
      const nx = dx / L;
      const ny = dy / L;

      t.tension = clamp(L / 16.0, 0.45, 1.2);

      // Strong contraction spring slamming A and B head-on within ~0.4s
      const pullAccel = 90.0;
      const invMa = a.immovable ? 0 : 1 / (a.mass || 3);
      const invMb = b.immovable ? 0 : 1 / (b.mass || 3);
      const normW = invMa + invMb || 1;
      a.vx = (a.vx || 0) + nx * pullAccel * (invMa / normW) * dt * 2.0;
      a.vy = (a.vy || 0) + ny * pullAccel * (invMa / normW) * dt * 2.0;
      b.vx = (b.vx || 0) - nx * pullAccel * (invMb / normW) * dt * 2.0;
      b.vy = (b.vy || 0) - ny * pullAccel * (invMb / normW) * dt * 2.0;
      if (a.stunTimer !== undefined) a.stunTimer = Math.max(a.stunTimer, 0.2);
      if (b.stunTimer !== undefined) b.stunTimer = Math.max(b.stunTimer, 0.2);
      const closeRate = 28.0;
      a.x += nx * closeRate * (invMa / normW) * dt;
      a.y += ny * closeRate * (invMa / normW) * dt;
      b.x -= nx * closeRate * (invMb / normW) * dt;
      b.y -= ny * closeRate * (invMb / normW) * dt;

      const hitDist = ((a.lx || 2.5) + (b.lx || 2.5)) * 0.36 + 0.9;
      if (L <= hitDist) {
        const cx = (a.x + b.x) * 0.5;
        const cy = (a.y + b.y) * 0.5;
        spawnExplosion(cx, cy, 0.9, 1.45);
        pushEvent('EXPLOSION', cx, cy, { power: 1.45, bolas: true });
        state.cam.shake = Math.max(state.cam.shake, 0.55);

        if (state.enemies.includes(a)) damageEnemy(a, 110, cx, cy, 0.9);
        if (state.enemies.includes(b)) damageEnemy(b, 110, cx, cy, 0.9);
        state.tethers.splice(i, 1);
      }
    }
  }
}

// --- Rigid-Body Vehicle & Boss Collisions + Spark-Graze ---

function runCollisions(dt) {
  const head = state.spine[0];
  const bossTargets = getBossCollisionTargets();

  // Decay enemy/boss brittle & shock cooldowns
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (e.brittle > 0) e.brittle = Math.max(0, e.brittle - dt / 4.5);
    if ((e._shockCd || 0) > 0) e._shockCd = Math.max(0, e._shockCd - dt);
  }
  for (let i = 0; i < bossTargets.length; i++) {
    const bt = bossTargets[i].obj;
    if (bt.brittle > 0) bt.brittle = Math.max(0, bt.brittle - dt / 4.5);
    if ((bt._shockCd || 0) > 0) bt._shockCd = Math.max(0, bt._shockCd - dt);
  }

  // 1. Enemies vs Enemies
  for (let i = 0; i < state.enemies.length; i++) {
    for (let j = i + 1; j < state.enemies.length; j++) {
      const a = state.enemies[i];
      const b = state.enemies[j];
      if (!a || !b || a.hp <= 0 || b.hp <= 0) continue;
      if (a.kind === 'mirage' || b.kind === 'mirage') continue;

      const hit = resolveBoxCollision(a, b, 0.55);
      if (!hit) continue;

      if (hit.impactSpeed > 4.5) {
        spawnSparks(hit.cx, hit.cy, 0.8, 4);
        a.slowTimer = Math.max(a.slowTimer || 0, 0.35);
        b.slowTimer = Math.max(b.slowTimer || 0, 0.35);
      }
      if (checkThermalShockPair(a, b, hit.cx, hit.cy)) continue;
      if (a.brittle >= 0.6 && hit.impulse > 18) shatterEnemy(a);
      if (b.brittle >= 0.6 && hit.impulse > 18 && state.enemies.includes(b)) shatterEnemy(b);
    }
  }

  // 2. Enemies vs Wrecks (Rear pileups & high-temp/cryo wreck reactions!)
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    const e = state.enemies[i];
    if (!e || e.hp <= 0 || e.kind === 'mirage') continue;

    for (let w = 0; w < state.wrecks.length; w++) {
      const wr = state.wrecks[w];
      if ((wr.z || 0) > 2.4) continue;
      const hit = resolveBoxCollision(e, wr, 0.45);
      if (!hit) continue;

      e.vx = Math.min(e.vx || 0, (wr.vx || 0) - 4);
      e.slowTimer = Math.max(e.slowTimer || 0, 1.8);
      if (wr.vyaw !== undefined) wr.vyaw += rand(-4, 4);

      spawnSparks(hit.cx, hit.cy, 0.85, 6);
      spawnDust(hit.cx, hit.cy, 0.25, 0.65, 0.4);

      if (wr.kind === 'cryo') {
        e.brittle = 1.0;
        e.slowTimer = Math.max(e.slowTimer || 0, 3.0);
        spawnFrostMist(hit.cx, hit.cy, 0.7, 6);
      }

      if (checkThermalShockPair(e, wr, hit.cx, hit.cy)) break;
      if (e.brittle >= 0.6 && hit.impulse > 18) {
        shatterEnemy(e);
        break;
      }

      const dmg = clamp(hit.impactSpeed * 1.15 * (wr.whipMult || 1), 8, 55);
      damageEnemy(e, dmg, hit.cx, hit.cy, 0.8);
      if (e.hp <= 0) break;
    }
  }

  // 3. Enemies vs Salt Pillars
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    const e = state.enemies[i];
    if (!e || e.hp <= 0 || e.kind === 'mirage') continue;
    for (let p = 0; p < state.saltPillars.length; p++) {
      const pil = state.saltPillars[p];
      pil.immovable = true;
      const hit = resolveBoxCollision(e, pil, 0.55);
      if (!hit) continue;
      spawnSparks(hit.cx, hit.cy, 0.9, 6, '#e7f5ff');
      if (e.brittle >= 0.6 && hit.impulse > 18) {
        shatterEnemy(e);
        break;
      }
      if (hit.impactSpeed > 4) {
        damageEnemy(e, clamp(hit.impactSpeed * 1.1, 8, 30), hit.cx, hit.cy, 0.9);
        if (e.hp <= 0) break;
      }
    }
  }

  // 4. Spine vs Enemies
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    const e = state.enemies[i];
    if (!e || e.hp <= 0) continue;

    for (let c = 0; c < state.spine.length; c++) {
      const seg = state.spine[c];
      const hit = resolveBoxCollision(e, seg, 0.58);
      if (!hit) continue;

      if (e.kind === 'mirage') {
        if (seg.kind === 'coil' || state.overdriveTimer > 0) {
          evaporateMirage(e);
        }
        break;
      }

      spawnSparks(hit.cx, hit.cy, 0.95, 8);

      // Cryo spine passive defense sprays freezing mist on side-rammers
      if (seg.kind === 'cryo') {
        e.brittle = 1.0;
        e.slowTimer = Math.max(e.slowTimer || 0, 2.5);
        spawnFrostMist(hit.cx, hit.cy, 0.85, 8);
      } else if (seg.kind === 'turbine') {
        e.temp = 1.0;
        spawnFire(hit.cx, hit.cy, 0.85, -state.roadSpeed * 0.25, rand(-2, 2), rand(2, 5), 0.55, 0.28);
      }

      if (checkThermalShockPair(e, seg, hit.cx, hit.cy)) break;
      if (e.brittle >= 0.6 && hit.impulse > 18) {
        shatterEnemy(e);
        break;
      }

      const whipScale = c === 0 ? 1.0 : 1.0 + 0.22 * c;
      const overdriveRam = c === 0 && state.overdriveTimer > 0 ? 75 : 0;
      const ramDmg = overdriveRam || clamp(hit.impactSpeed * 1.1 * whipScale, 10, 48);

      e.vx = (e.vx || 0) - 6;
      e.vy = (e.vy || 0) + (e.y >= seg.y ? 1 : -1) * 7;
      e.slowTimer = Math.max(e.slowTimer || 0, 0.7);
      seg.hitFlash = 0.08;

      if (c === 0) {
        if (state.overdriveTimer <= 0) {
          state.roadSpeed = Math.max(18, state.roadSpeed - 2.2);
          seg.temp = clamp(seg.temp - 0.03, -0.98, 1.0);
          seg.hp = Math.max(0, seg.hp - 12);
          state.damageFlash = Math.max(state.damageFlash || 0, 0.25);
          state.cam.shake = Math.max(state.cam.shake, 0.28);
          if (seg.hp <= 0) {
            state.gameOver = true;
          }
        }
      } else {
        seg.hp -= 8;
        if (seg.hp <= 0 && state.spine.length > 1) {
          // Damaged grafted module breaks off into a wreck
          const idx = state.spine.indexOf(seg);
          if (idx > 0) {
            state.spine.splice(idx, 1);
            state.wrecks.push({
              ...seg,
              vz: 6,
              vroll: rand(-10, 10),
              vpitch: rand(-6, 6),
              vyaw: rand(-4, 4),
              bounces: 0,
              exploded: false,
              phaseTriggered: false,
              life: 0,
              trailTimer: 0,
            });
          }
        }
      }

      damageEnemy(e, ramDmg, hit.cx, hit.cy, 0.9);
      break;
    }
  }

  // 5. Spine vs Salt Pillars
  for (let p = state.saltPillars.length - 1; p >= 0; p--) {
    const pil = state.saltPillars[p];
    pil.immovable = true;
    for (let c = 0; c < state.spine.length; c++) {
      const seg = state.spine[c];
      const hit = resolveBoxCollision(seg, pil, 0.5);
      if (!hit) continue;
      if (c === 0 && state.overdriveTimer > 0) {
        // Overdrive ice-breaker plow shatters salt pillars!
        spawnExplosion(pil.x, pil.y, 1.0, 0.9);
        spawnShatterDebris(pil.x, pil.y, 1.0, 10, true);
        state.saltPillars.splice(p, 1);
        break;
      }
      spawnSparks(hit.cx, hit.cy, 0.85, 5, '#e7f5ff');
      if (c === 0) {
        state.roadSpeed = Math.max(16, state.roadSpeed - 4.0);
        seg.hitFlash = 0.08;
        if (state.overdriveTimer <= 0) {
          seg.temp = clamp(seg.temp - 0.04, -0.98, 1.0);
          seg.hp = Math.max(0, seg.hp - 12);
          state.damageFlash = Math.max(state.damageFlash || 0, 0.25);
          state.cam.shake = Math.max(state.cam.shake, 0.32);
          if (seg.hp <= 0) {
            state.gameOver = true;
          }
        }
      }
    }
  }

  // 6. Spine vs Wrecks (light shove, ignore freshly decoupled grace wrecks)
  for (let w = 0; w < state.wrecks.length; w++) {
    const wr = state.wrecks[w];
    if ((wr.z || 0) > 2.2 || (wr.fromSpineGrace || 0) > 0) continue;
    for (let c = 0; c < state.spine.length; c++) {
      const seg = state.spine[c];
      const hit = resolveBoxCollision(seg, wr, 0.4);
      if (hit && hit.impactSpeed > 4) {
        spawnSparks(hit.cx, hit.cy, 0.7, 3);
      }
    }
  }

  // 7. Wrecks vs Boss
  if (state.boss && state.boss.hp > 0) {
    for (let w = 0; w < state.wrecks.length; w++) {
      const wr = state.wrecks[w];
      if ((wr.z || 0) > 2.8) continue;
      for (let b = 0; b < bossTargets.length; b++) {
        const bt = bossTargets[b].obj;
        const segIdx = bossTargets[b].segIndex;
        const prevImmov = bt.immovable;
        if (bt.immovable === undefined) bt.immovable = true;
        const hit = resolveBoxCollision(wr, bt, 0.45);
        bt.immovable = prevImmov;
        if (!hit) continue;

        spawnSparks(hit.cx, hit.cy, 1.1, 10, '#ffd43b');
        if (wr.kind === 'cryo') {
          bt.brittle = 1.0;
          spawnFrostMist(hit.cx, hit.cy, 1.0, 10);
        }

        const shocked = checkThermalShockPair(wr, bt, hit.cx, hit.cy, segIdx);
        const dmg = clamp(hit.impactSpeed * 1.4 * (wr.whipMult || 1), 16, 130);
        if (bt.hp !== undefined && bt !== state.boss) bt.hp = Math.max(0, bt.hp - dmg);
        state.boss.hp = Math.max(0, state.boss.hp - dmg);
        state.boss.hitFlash = 0.14;
        bt.hitFlash = 0.14;

        if (
          state.boss.kind === 'pendulum' &&
          (state.boss.punishTimer > 0 || state.boss.state === 'punish' || state.boss.vulnerable) &&
          (hit.impulse > 16 || wr.fromSpine || shocked)
        ) {
          pushEvent('BELL_SHATTER', hit.cx, hit.cy, { power: 1.8 });
        }
        break;
      }
    }

    // 8. Spine vs Boss
    for (let c = 0; c < state.spine.length; c++) {
      const seg = state.spine[c];
      for (let b = 0; b < bossTargets.length; b++) {
        const bt = bossTargets[b].obj;
        const segIdx = bossTargets[b].segIndex;
        const prevImmov = bt.immovable;
        if (bt.immovable === undefined) bt.immovable = true;
        const hit = resolveBoxCollision(seg, bt, 0.55);
        bt.immovable = prevImmov;
        if (!hit) continue;

        spawnSparks(hit.cx, hit.cy, 1.05, 8);
        if (seg.kind === 'cryo') {
          bt.brittle = 1.0;
          spawnFrostMist(hit.cx, hit.cy, 1.0, 8);
        }

        const shocked = checkThermalShockPair(seg, bt, hit.cx, hit.cy, segIdx);
        if (c === 0 && state.overdriveTimer > 0) {
          const ramDmg = 85;
          if (bt.hp !== undefined && bt !== state.boss) bt.hp = Math.max(0, bt.hp - ramDmg);
          state.boss.hp = Math.max(0, state.boss.hp - ramDmg);
          bt.hitFlash = 0.16;
          state.boss.hitFlash = 0.16;
          pushEvent('BOSS_HIT', hit.cx, hit.cy, { overdrive: true, segIndex: segIdx });
        } else if (c > 0 && (hit.impactSpeed > 6 || shocked)) {
          const dmg = clamp(hit.impactSpeed * 1.1 * (1 + c * 0.15), 12, 65);
          if (bt.hp !== undefined && bt !== state.boss) bt.hp = Math.max(0, bt.hp - dmg);
          state.boss.hp = Math.max(0, state.boss.hp - dmg);
          bt.hitFlash = 0.12;
          state.boss.hitFlash = 0.12;
        }
        if (
          state.boss.kind === 'pendulum' &&
          (state.boss.punishTimer > 0 || state.boss.state === 'punish' || state.boss.vulnerable) &&
          (c >= 3 || state.overdriveTimer > 0 || shocked)
        ) {
          pushEvent('BELL_SHATTER', hit.cx, hit.cy, { power: 1.8 });
        }
      }
    }
  }

  // 9. Extreme Spark-Graze (< 3.2 units from Kiln-Head without lethal ramming)
  if (head && !state.gameOver && !state.victory) {
    let grazing = false;
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (e.kind === 'mirage') continue;
      if (Math.hypot(e.x - head.x, e.y - head.y) < 3.2) {
        grazing = true;
        if (Math.random() < 0.35) {
          spawnSparks((head.x + e.x) * 0.5, (head.y + e.y) * 0.5, 0.85, 2, '#ffd43b');
        }
      }
    }
    if (!grazing && state.boss && state.boss.hp > 0) {
      for (let b = 0; b < bossTargets.length; b++) {
        const bt = bossTargets[b].obj;
        if (Math.hypot(bt.x - head.x, bt.y - head.y) < 3.2) {
          grazing = true;
          if (Math.random() < 0.35) {
            spawnSparks((head.x + bt.x) * 0.5, (head.y + bt.y) * 0.5, 0.95, 2, '#ffd43b');
          }
          break;
        }
      }
    }
    if (grazing) {
      head.charge = clamp((head.charge || 0) + 0.45 * dt, 0, 1.0);
    }
  }
}

// --- Wrecks Phase Explosions & Particle/Debris Simulation ---

function triggerWreckPhase(w) {
  if (w.phaseTriggered) return;
  w.phaseTriggered = true;

  if (w.kind === 'cryo') {
    // Radius 11 Cryo Freeze Ring -> brittle = 1.0
    spawnShockwave(w.x, w.y, 11.0, '116, 192, 252', 0.45);
    spawnFrostMist(w.x, w.y, Math.max(0.4, w.z), 18);
    for (let i = state.enemies.length - 1; i >= 0; i--) {
      const e = state.enemies[i];
      if (Math.hypot(e.x - w.x, e.y - w.y) <= 11.0) {
        e.brittle = 1.0;
        e.slowTimer = Math.max(e.slowTimer || 0, 3.2);
        e.hitFlash = 0.14;
      }
    }
    const bossTargets = getBossCollisionTargets();
    for (let b = 0; b < bossTargets.length; b++) {
      const bt = bossTargets[b].obj;
      if (Math.hypot(bt.x - w.x, bt.y - w.y) <= 11.0) {
        bt.brittle = 1.0;
        bt.hitFlash = 0.14;
        if ((bt.temp || 0) >= 0.5) {
          triggerThermalShock(bt.x, bt.y, w, bt, bossTargets[b].segIndex);
        }
      }
    }
    w.exploded = true;
  } else if (w.kind === 'turbine') {
    // High-temp pyro burst -> ignite pursuers & trigger Thermal Shock on brittle foes
    w.temp = 1.0;
    spawnShockwave(w.x, w.y, 9.0, '255, 146, 43', 0.4);
    spawnExplosion(w.x, w.y, Math.max(0.5, w.z), 1.15);
    for (let i = state.enemies.length - 1; i >= 0; i--) {
      const e = state.enemies[i];
      if (Math.hypot(e.x - w.x, e.y - w.y) <= 9.0) {
        e.temp = 1.0;
        if (e.brittle >= 0.5) {
          triggerThermalShock(e.x, e.y, w, e);
        } else {
          damageEnemy(e, 38, e.x, e.y, e.z + 0.5);
        }
      }
    }
    const bossTargets = getBossCollisionTargets();
    for (let b = 0; b < bossTargets.length; b++) {
      const bt = bossTargets[b].obj;
      if (Math.hypot(bt.x - w.x, bt.y - w.y) <= 9.0 && (bt.brittle || 0) >= 0.5) {
        triggerThermalShock(bt.x, bt.y, w, bt, bossTargets[b].segIndex);
      }
    }
    w.exploded = true;
  } else if (w.kind === 'coil') {
    // Radius 22 wide-area broadcast EMP
    spawnShockwave(w.x, w.y, 22.0, '240, 101, 149', 0.55);
    spawnSparks(w.x, w.y, Math.max(0.5, w.z), 16, '#f06595');
    state.stats.spoofs++;
    pushEvent('SPOOF_EMP', w.x, w.y, { radius: 22.0, fromCoil: true, _physHandled: true });
    for (let i = state.enemies.length - 1; i >= 0; i--) {
      const e = state.enemies[i];
      if (Math.hypot(e.x - w.x, e.y - w.y) <= 22.0) {
        e.stunTimer = Math.max(e.stunTimer || 0, 1.5);
        e.slowTimer = Math.max(e.slowTimer || 0, 1.8);
        e.hitFlash = 0.14;
        if (e.kind === 'mirage') evaporateMirage(e);
        else if (e.kind === 'kettle') damageEnemy(e, e.maxHp + 10, e.x, e.y, e.z + 0.5);
        else if (e.kind === 'anchor') e.spoofed = true;
      }
    }
    w.exploded = true;
  }
}

function updateWrecksAndEffects(dt) {
  const span = Math.max(state.view.offscreenX || 140, 120);
  const minX = state.cam.x - span - 20;
  const vac = clamp(state.beat.vacuumSilence || 0, 0, 1);
  const gravScale = lerp(1.0, 0.04, vac);

  // Wrecks
  for (let i = state.wrecks.length - 1; i >= 0; i--) {
    const w = state.wrecks[i];
    w.life = (w.life || 0) + dt;
    if (w.fromSpineGrace > 0) w.fromSpineGrace = Math.max(0, w.fromSpineGrace - dt);

    if (w.x < minX || w.life > 5.5) {
      state.wrecks.splice(i, 1);
      continue;
    }

    w.vz = (w.vz || 0) - GRAVITY * gravScale * dt;
    w.x += (w.vx || 0) * dt;
    w.y += (w.vy || 0) * dt;
    w.z = (w.z || 0.7) + w.vz * dt;
    w.roll = (w.roll || 0) + (w.vroll || 0) * dt;
    w.pitch = (w.pitch || 0) + (w.vpitch || 0) * dt;
    w.yaw = (w.yaw || 0) + (w.vyaw || 0) * dt;

    // Trigger decoupled spine module phase detonation after brief flight or on ground bounce
    if (!w.phaseTriggered && w.kind && MODULE_KINDS.includes(w.kind) && w.life >= 0.35) {
      triggerWreckPhase(w);
    }

    w.trailTimer = (w.trailTimer || 0) - dt;
    if (w.trailTimer <= 0) {
      w.trailTimer = 0.08;
      spawnSmoke(w.x, w.y, Math.max(0.3, w.z), true, rand(0.35, 0.55));
      if (!w.exploded || w.life < 1.8) {
        spawnFire(
          w.x,
          w.y,
          Math.max(0.3, w.z),
          -state.roadSpeed * 0.35,
          rand(-1, 1),
          rand(1.8, 4),
          0.45,
          0.22
        );
      }
    }

    const groundZ = Math.min(w.ly || 1.5, w.lz || 1.0) * 0.45;
    if (w.z <= groundZ) {
      w.z = groundZ;
      if (Math.abs(w.vz) > 2.5) {
        w.bounces = (w.bounces || 0) + 1;
        for (let k = 0; k < 3; k++) {
          spawnDust(w.x + rand(-0.6, 0.6), w.y + rand(-0.6, 0.6), 0.22, rand(0.55, 0.9), 0.35);
        }
        spawnSparks(w.x, w.y, 0.4, 5);

        if (!w.phaseTriggered && w.kind && MODULE_KINDS.includes(w.kind)) {
          triggerWreckPhase(w);
        }

        if (w.bounces === 2 && !w.exploded) {
          w.exploded = true;
          w.color = '#2b2421';
          spawnExplosion(w.x, w.y, 0.8, w.boss ? 1.45 : 1.0);
          w.vz = Math.abs(w.vz) * 0.36;
          w.vx = -state.roadSpeed * 0.38;
          w.vroll = (w.vroll || 0) * 0.45;
          w.vpitch = (w.vpitch || 0) * 0.45;
        } else {
          w.vz = -w.vz * 0.5;
          w.vx = (w.vx || 0) - state.roadSpeed * 0.22;
          w.vy = (w.vy || 0) * 0.76;
          w.vroll = (w.vroll || 0) * 0.8;
          w.vpitch = (w.vpitch || 0) * 0.8;
        }
      } else {
        w.vz = 0;
        w.vx = lerp(w.vx || 0, -state.roadSpeed * 0.58, clamp(dt * 1.8, 0, 1));
        w.vy = (w.vy || 0) * 0.9;
        w.vroll = (w.vroll || 0) * 0.85;
        w.vpitch = (w.vpitch || 0) * 0.85;
        w.vyaw = (w.vyaw || 0) * 0.9;
      }
    }
  }

  // Particles
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.life += dt;
    if (p.life >= p.maxLife) {
      state.particles.splice(i, 1);
      continue;
    }
    p.vz -= (p.gravity || 0) * gravScale * dt;
    const dragPow = Math.pow(p.drag !== undefined ? p.drag : 1, dt * 60);
    p.vx *= dragPow;
    p.vy *= dragPow;
    p.x += p.vx * dt * (1 - vac * 0.55);
    p.y += p.vy * dt * (1 - vac * 0.55);
    p.z = Math.max(0.08, p.z + p.vz * dt + vac * 0.25 * dt);
    p.size = Math.max(0.06, p.size + (p.grow || 0) * dt);
  }

  // Shockwaves
  for (let i = state.shockwaves.length - 1; i >= 0; i--) {
    const s = state.shockwaves[i];
    s.life += dt;
    s.x -= state.roadSpeed * dt * 0.55;
    if (s.life >= s.maxLife) {
      state.shockwaves.splice(i, 1);
    } else {
      const t = s.life / s.maxLife;
      s.radius = lerp(0.7, s.maxRadius, 1 - Math.pow(1 - t, 2));
    }
  }

  // Debris (gravity reduced to near zero during Act III vacuumSilence for floating rock/shrapnel)
  for (let i = state.debris.length - 1; i >= 0; i--) {
    const d = state.debris[i];
    d.life += dt;
    if (d.life >= d.maxLife || d.x < minX) {
      state.debris.splice(i, 1);
      continue;
    }
    if (vac > 0.2) {
      // Zero-gravity floating suspension in Act III vacuum silence
      d.vz = lerp(d.vz, 0.35, clamp(dt * 4.5, 0, 1));
      d.vx = lerp(d.vx, -state.roadSpeed * 0.08, clamp(dt * 3.0, 0, 1));
      d.vy = lerp(d.vy, 0, clamp(dt * 3.0, 0, 1));
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.roll += d.vroll * dt * 0.22;
      d.pitch += d.vpitch * dt * 0.22;
      d.yaw += d.vyaw * dt * 0.22;
    } else {
      d.vz -= GRAVITY * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.roll += d.vroll * dt;
      d.pitch += d.vpitch * dt;
      d.yaw += d.vyaw * dt;

      if (d.z <= (d.lz || 0.3) * 0.5) {
        d.z = (d.lz || 0.3) * 0.5;
        if (Math.abs(d.vz) > 3.5 && (d.bounces || 0) < 3) {
          d.vz = -d.vz * 0.5;
          d.vx = d.vx * 0.7 - state.roadSpeed * 0.25;
          d.vy *= 0.72;
          d.bounces = (d.bounces || 0) + 1;
          spawnDust(d.x, d.y, 0.2, 0.4, 0.3);
        } else {
          d.vz = 0;
          d.vx = lerp(d.vx, -state.roadSpeed, dt * 6);
          d.vy *= 0.85;
          d.vroll *= 0.8;
          d.vpitch *= 0.8;
        }
      }
    }
  }

  // Muzzle Flashes
  for (let i = state.muzzleFlashes.length - 1; i >= 0; i--) {
    state.muzzleFlashes[i].life += dt;
    if (state.muzzleFlashes[i].life >= state.muzzleFlashes[i].maxLife) {
      state.muzzleFlashes.splice(i, 1);
    }
  }
}

// --- Event Bus Physical Consumption ---

function consumePhysicsEvents() {
  for (let i = 0; i < state.events.length; i++) {
    const ev = state.events[i];
    if (ev._physHandled) continue;
    ev._physHandled = true;

    switch (ev.type) {
      case 'SPOOF_EMP': {
        // Handled & counted once by entities.js consumeSpoofEmpEvents
        spawnSparks(ev.x, ev.y, 0.9, 10, '#f06595');
        break;
      }
      case 'SPINE_DECOUPLE': {
        const pwr = ev.power || 1.2;
        spawnShockwave(ev.x, ev.y, 9.5 * pwr, '255, 190, 11', 0.45);
        spawnSparks(ev.x, ev.y, 0.9, Math.round(14 * pwr), '#ff922b');
        state.cam.shake = Math.max(state.cam.shake, 0.45 * pwr);
        break;
      }
      case 'BACKFIRE': {
        for (let k = 0; k < 8; k++) {
          spawnSmoke(ev.x + rand(-0.6, 0.6), ev.y + rand(-0.6, 0.6), 0.7, true, rand(0.6, 1.0));
        }
        spawnSparks(ev.x, ev.y, 0.7, 6, '#868e96');
        state.cam.shake = Math.max(state.cam.shake, 0.3);
        break;
      }
      case 'BELL_SHATTER': {
        spawnShockwave(ev.x, ev.y, 22.0, '255, 212, 59', 0.6);
        spawnShatterDebris(ev.x, ev.y, 1.6, 12, false);
        state.hitStopTimer = Math.max(state.hitStopTimer, 0.05);
        state.cam.shake = Math.max(state.cam.shake, 0.95);
        break;
      }
      case 'EXPLOSION': {
        if (!ev.shatter && !ev.bolas && !ev.selfMelt) {
          spawnExplosion(ev.x, ev.y, 0.8, ev.power || 1.0);
        }
        break;
      }
      case 'GRAFT': {
        spawnSparks(ev.x, ev.y, 0.9, 8, '#74c0fc');
        break;
      }
      case 'RAZOR_CUT': {
        spawnSparks(ev.x, ev.y, 0.8, 10, '#ff922b');
        break;
      }
      default:
        break;
    }
  }
}

// --- Projectile / Bullet Ballistics & Hit Detection ---

function updateBullets(dt) {
  if (!Array.isArray(state.bullets) || state.bullets.length === 0) return;

  const span = Math.max(state.view.offscreenX || 140, 120);
  const minX = state.cam.x - span - 25;
  const maxX = state.cam.x + span + 25;
  const head = state.spine[0];
  const boss = state.boss;
  const bossTargets = boss && boss.hp > 0 ? getBossCollisionTargets() : [];

  for (let i = state.bullets.length - 1; i >= 0; i--) {
    const b = state.bullets[i];
    if (!b) {
      state.bullets.splice(i, 1);
      continue;
    }

    b.life = (b.life || 0) + dt;
    b.x += (b.vx || 0) * dt;
    b.y += (b.vy || 0) * dt;
    b.z = (b.z !== undefined ? b.z : 0.85) + (b.vz || 0) * dt;

    const maxLife = b.maxLife || 1.2;
    if (b.life >= maxLife || b.z <= 0.05 || b.x < minX || b.x > maxX || Math.abs(b.y) > 28) {
      if (b.z <= 0.05 || b.life >= maxLife) {
        spawnDust(b.x, b.y, Math.max(0.1, b.z), 0.26, 0.22);
      }
      state.bullets.splice(i, 1);
      continue;
    }

    if (b.friendly) {
      let hit = false;

      // Hit non-mirage enemies
      for (let j = state.enemies.length - 1; j >= 0; j--) {
        const e = state.enemies[j];
        if (!e || e.hp <= 0 || e.kind === 'mirage' || e.isMirage) continue;
        const rx = (e.lx || 2.5) * 0.58 + 0.55;
        const ry = (e.ly || 1.5) * 0.58 + 0.55;
        if (Math.abs(b.x - e.x) <= rx && Math.abs(b.y - e.y) <= ry) {
          let dmg = b.damage !== undefined ? b.damage : 9;
          if (state.synergies?.trinity) dmg *= 1.2;
          const isCryo = !!(b.cryo || b.kind === 'cryo');
          if (isCryo) {
            e.slowTimer = Math.max(e.slowTimer || 0, 2.8);
            const brittleGain = (b.brittle || 0.65) * (state.synergies?.cryo2 ? 1.35 : 1.0);
            e.brittle = clamp((e.brittle || 0) + brittleGain, 0, 1.0);
            spawnFrostMist(b.x, b.y, b.z, 5);
          } else if ((e.brittle || 0) >= 0.6) {
            dmg *= 1.45;
          }
          if (e.kind === 'bastion') {
            const hitFromFront = (b.vx || 0) > 0 && Math.abs(b.vy || 0) < Math.abs(b.vx || 1) * 0.7;
            if (hitFromFront && (e.brittle || 0) < 0.6 && !state.synergies?.trinity) {
              dmg *= 0.35;
              spawnSparks(b.x, b.y, b.z, 3, '#ced4da');
              pushEvent('SHIELD_RICOCHET', b.x, b.y, { power: 0.7 });
              if ((e._shieldPopCd || 0) <= 0) {
                e._shieldPopCd = 0.75;
                pushPopup('🛡️ 護盾減傷', e.x, e.y, (e.z || 1.0) + 1.4, '#ced4da');
              }
            } else {
              dmg *= 1.35;
              if ((e._shieldPopCd || 0) <= 0) {
                e._shieldPopCd = 0.75;
                pushPopup('💥 破甲!', e.x, e.y, (e.z || 1.0) + 1.4, '#ffd43b');
              }
            }
          }
          damageEnemy(e, dmg, b.x, b.y, b.z);
          hit = true;
          break;
        }
      }
      if (hit) {
        state.bullets.splice(i, 1);
        continue;
      }

      // Hit Boss or Boss segments
      if (boss && boss.hp > 0 && bossTargets.length > 0) {
        for (let j = 0; j < bossTargets.length; j++) {
          const bt = bossTargets[j].obj;
          const rx = (bt.lx || 4.0) * 0.55 + 0.6;
          const ry = (bt.ly || 2.5) * 0.55 + 0.6;
          if (Math.abs(b.x - bt.x) <= rx && Math.abs(b.y - bt.y) <= ry) {
            let dmg = b.damage !== undefined ? b.damage : 9;
            if (state.synergies?.trinity) dmg *= 1.2;
            if (b.cryo || b.kind === 'cryo') {
              const brittleGain = (b.brittle || 0.45) * (state.synergies?.cryo2 ? 1.35 : 1.0);
              bt.brittle = clamp((bt.brittle || 0) + brittleGain, 0, 1.0);
              spawnFrostMist(b.x, b.y, b.z, 5);
            }
            if (bt.hp !== undefined && bt !== boss) {
              bt.hp = Math.max(0, bt.hp - dmg);
            }
            boss.hp = Math.max(0, boss.hp - dmg);
            bt.hitFlash = 0.1;
            boss.hitFlash = 0.1;
            spawnSparks(b.x, b.y, b.z, 4, b.color || '#66d9e8');
            hit = true;
            break;
          }
        }
        if (hit) {
          state.bullets.splice(i, 1);
          continue;
        }
      }
    } else if (head && state.spine.length > 0) {
      // Enemy bullets hitting player spine[0..N]
      let hitSpine = false;
      for (let c = 0; c < state.spine.length; c++) {
        const seg = state.spine[c];
        const rx = (seg.lx || 3.4) * 0.52 + 0.35;
        const ry = (seg.ly || 2.1) * 0.52 + 0.35;
        if (Math.abs(b.x - seg.x) <= rx && Math.abs(b.y - seg.y) <= ry) {
          hitSpine = true;
          if (state.overdriveTimer <= 0) {
            const dmg = b.damage !== undefined ? b.damage : 8;
            seg.hitFlash = 0.12;
            if (c === 0) {
              head.hp = Math.max(0, head.hp - dmg);
            } else {
              seg.hp = Math.max(0, seg.hp - dmg);
              head.hp = Math.max(0, head.hp - dmg * 0.12);
              head.hitFlash = Math.max(head.hitFlash || 0, 0.08);
              if (seg.hp <= 0 && state.spine.length > 1) {
                const idx = state.spine.indexOf(seg);
                if (idx > 0) {
                  state.spine.splice(idx, 1);
                  state.wrecks.push({
                    ...seg,
                    vz: 6,
                    vroll: rand(-10, 10),
                    vpitch: rand(-6, 6),
                    vyaw: rand(-4, 4),
                    bounces: 0,
                    exploded: false,
                    phaseTriggered: false,
                    life: 0,
                    trailTimer: 0,
                  });
                }
              }
            }
            state.damageFlash = Math.max(state.damageFlash || 0, 0.28);
            state.cam.shake = Math.max(state.cam.shake, 0.24);
            spawnSparks(b.x, b.y, b.z, 5, b.color || '#ff4d4d');
            if (head.hp <= 0) {
              head.hp = 0;
              state.gameOver = true;
            }
          } else {
            spawnSparks(b.x, b.y, b.z, 4, '#3bc9db');
          }
          break;
        }
      }
      if (hitSpine) {
        state.bullets.splice(i, 1);
        continue;
      }
    }
  }
}

function updateLiveModulesAutoWeld(dt) {
  if (!Array.isArray(state.liveModules) || state.spine.length === 0) return;
  const tail = state.spine[state.spine.length - 1];
  const magnetRadius = state.synergies?.coil2 ? 7.0 : 4.6;

  for (let i = state.liveModules.length - 1; i >= 0; i--) {
    const m = state.liveModules[i];
    if (!m) continue;

    let minDist = Infinity;
    for (let s = 0; s < state.spine.length; s++) {
      const seg = state.spine[s];
      const d = Math.hypot(m.x - seg.x, m.y - seg.y);
      if (d < minDist) minDist = d;
    }

    if (minDist <= magnetRadius) {
      const jawX = tail.x - tail.lx * 0.45;
      const jawY = tail.y;
      const dx = jawX - m.x;
      const dy = jawY - m.y;
      const dTail = Math.hypot(dx, dy) || 0.001;
      const pullSpd = 34.0;
      m.vx = lerp(m.vx || 0, (dx / dTail) * pullSpd, clamp(dt * 12, 0, 1));
      m.vy = lerp(m.vy || 0, (dy / dTail) * pullSpd, clamp(dt * 12, 0, 1));
      m.x += m.vx * dt;
      m.y += m.vy * dt;

      if (dTail < 2.85 || minDist < 2.2) {
        state.liveModules.splice(i, 1);
        graftModuleOntoSpine(m.kind || 'turbine', m.x, m.y);
      }
    }
  }
}

// --- Main Physics Entry Point ---

export function updatePhysics(dt) {
  const safeDt = clamp(dt, 0, 0.05);

  if (state.overdriveTimer > 0) state.overdriveTimer = Math.max(0, state.overdriveTimer - safeDt);
  if (state.backfireTimer > 0) state.backfireTimer = Math.max(0, state.backfireTimer - safeDt);
  if (state.cam.shake > 0) state.cam.shake = Math.max(0, state.cam.shake - safeDt * 2.5);
  if (state.stats && (state.stats.comboTimer || 0) > 0) {
    state.stats.comboTimer = Math.max(0, state.stats.comboTimer - safeDt);
    if (state.stats.comboTimer <= 0) {
      state.stats.combo = 0;
    }
  }

  updateSpine(safeDt);
  updateTethers(safeDt);
  updateLiveModulesAutoWeld(safeDt);
  runCollisions(safeDt);
  updateBullets(safeDt);
  consumePhysicsEvents();
  updateWrecksAndEffects(safeDt);

  if (Array.isArray(state.enemies)) {
    for (let i = 0; i < state.enemies.length; i++) {
      if ((state.enemies[i]._shieldPopCd || 0) > 0) {
        state.enemies[i]._shieldPopCd = Math.max(0, state.enemies[i]._shieldPopCd - safeDt);
      }
    }
  }

  if (Array.isArray(state.popups)) {
    for (let i = state.popups.length - 1; i >= 0; i--) {
      const p = state.popups[i];
      p.life += safeDt;
      p.z += safeDt * 1.8;
      if (p.life >= (p.maxLife || 0.95)) {
        state.popups.splice(i, 1);
      }
    }
  }

  if (state.spine.length === 0 || (state.spine[0] && state.spine[0].hp <= 0)) {
    if (state.spine[0]) state.spine[0].hp = 0;
    state.gameOver = true;
  }
}
