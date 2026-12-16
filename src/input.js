// src/input.js — 0% Whiff Controls, 6.2u Snap-Cone, Manual Pulse Fire & Overdrive Pulse

import { state, clamp, pointToSegmentDist, pushEvent, allocId, resetState } from './state.js';
import { unproject } from './renderer.js';
import { unlockAudio } from './audio.js';

const SNAP_RADIUS = 6.2;

let boundCanvas = null;
let listenersAttached = false;
let ignoreNextMouseDown = false;
let virtualSteerDir = 0;
const physicalKeys = {};

function safeUnlockAudio() {
  try {
    unlockAudio();
  } catch {
    // Ignore if audio context is unavailable in headless environments
  }
}

function syncVirtualSteerKeys() {
  if (!state.input.keys || typeof state.input.keys !== 'object') {
    state.input.keys = {};
  }
  const left = virtualSteerDir > 0;
  const right = virtualSteerDir < 0;
  state.input.keys.virtualLeft = left;
  state.input.keys.virtualRight = right;
  state.input.keys.ArrowLeft = Boolean(physicalKeys.ArrowLeft || left);
  state.input.keys.ArrowRight = Boolean(physicalKeys.ArrowRight || right);
}

export function setVirtualSteer(dir) {
  if (dir > 0) {
    safeUnlockAudio();
    virtualSteerDir = 1;
  } else if (dir < 0) {
    safeUnlockAudio();
    virtualSteerDir = -1;
  } else {
    virtualSteerDir = 0;
  }
  syncVirtualSteerKeys();
}

function setKeyState(e, down) {
  if (!e || typeof e.key !== 'string') return;
  if (!state.input.keys || typeof state.input.keys !== 'object') {
    state.input.keys = {};
  }
  const k = e.key;
  const kl = k.toLowerCase();
  physicalKeys[k] = down;
  physicalKeys[kl] = down;
  state.input.keys[k] = down;
  state.input.keys[kl] = down;
  if (kl.length === 1) {
    const ku = kl.toUpperCase();
    physicalKeys[ku] = down;
    state.input.keys[ku] = down;
  }
  if (e.code) {
    physicalKeys[e.code] = down;
    state.input.keys[e.code] = down;
  }
  syncVirtualSteerKeys();
}

function getBossPartCoords(boss, part) {
  const px = typeof part.x === 'number' ? part.x : boss.x + (part.ox || 0);
  const py = typeof part.y === 'number' ? part.y : boss.y + (part.oy || 0);
  return [px, py];
}

function isEntityAlive(entity, kind) {
  if (!entity) return false;
  if (kind === 'liveModule') {
    return state.liveModules.includes(entity);
  }
  if (kind === 'enemy') {
    return state.enemies.includes(entity) && (entity.hp === undefined || entity.hp > 0) && !entity.dead;
  }
  if (kind === 'wreck') {
    return state.wrecks.includes(entity) && !(entity.maxLife && entity.life >= entity.maxLife);
  }
  if (kind === 'bossPart') {
    return (
      state.boss &&
      !state.boss.defeated &&
      Array.isArray(state.boss.parts) &&
      state.boss.parts.includes(entity) &&
      !entity.ripped &&
      !entity.destroyed &&
      (entity.hp === undefined || entity.hp > 0)
    );
  }
  if (kind === 'boss') {
    return state.boss === entity && !entity.defeated && (entity.hp === undefined || entity.hp > 0);
  }
  return true;
}

export function updateSnapCone() {
  const worldPos = unproject(state.input.mouseX, state.input.mouseY, 0.7);
  if (Array.isArray(worldPos)) {
    if (Number.isFinite(worldPos[0])) state.input.worldMouseX = worldPos[0];
    if (Number.isFinite(worldPos[1])) state.input.worldMouseY = worldPos[1];
  } else if (worldPos && typeof worldPos === 'object') {
    if (Number.isFinite(worldPos.x)) state.input.worldMouseX = worldPos.x;
    if (Number.isFinite(worldPos.y)) state.input.worldMouseY = worldPos.y;
  }

  const wx = state.input.worldMouseX;
  const wy = state.input.worldMouseY;
  const trailerCount = Math.max(0, state.spine.length - 1);
  const isFalconMode = trailerCount <= 2;

  // Priority 1: liveModule
  let bestTarget = null;
  let bestDist = SNAP_RADIUS;
  for (let i = 0; i < state.liveModules.length; i++) {
    const m = state.liveModules[i];
    if (!m) continue;
    const d = Math.hypot(wx - m.x, wy - m.y);
    if (d <= bestDist) {
      bestDist = d;
      bestTarget = m;
    }
  }
  if (bestTarget) {
    state.input.hoverTarget = bestTarget;
    state.input.hoverKind = 'liveModule';
    return;
  }

  // Priority 2: Tearable bossPart in Falcon mode (N <= 2)
  const boss = state.boss;
  if (isFalconMode && boss && !boss.defeated && Array.isArray(boss.parts)) {
    bestDist = SNAP_RADIUS;
    for (let i = 0; i < boss.parts.length; i++) {
      const part = boss.parts[i];
      if (!part || part.ripped || part.destroyed || part.tearable === false) continue;
      if (typeof part.hp === 'number' && part.hp <= 0) continue;
      const [px, py] = getBossPartCoords(boss, part);
      const d = Math.hypot(wx - px, wy - py);
      if (d <= bestDist) {
        bestDist = d;
        bestTarget = part;
      }
    }
    if (bestTarget) {
      state.input.hoverTarget = bestTarget;
      state.input.hoverKind = 'bossPart';
      return;
    }
  }

  // Priority 3: enemy
  bestDist = SNAP_RADIUS;
  const minVisibleX = state.cam.x - state.view.offscreenX - 10;
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (!e || e.dead || (typeof e.hp === 'number' && e.hp <= 0)) continue;
    if (e.x < minVisibleX) continue;
    const d = Math.hypot(wx - e.x, wy - e.y);
    if (d <= bestDist) {
      bestDist = d;
      bestTarget = e;
    }
  }
  if (bestTarget) {
    state.input.hoverTarget = bestTarget;
    state.input.hoverKind = 'enemy';
    return;
  }

  // Priority 4: wreck
  bestDist = SNAP_RADIUS;
  for (let i = 0; i < state.wrecks.length; i++) {
    const w = state.wrecks[i];
    if (!w || (w.maxLife && w.life >= w.maxLife)) continue;
    if (w.x < minVisibleX) continue;
    const d = Math.hypot(wx - w.x, wy - w.y);
    if (d <= bestDist) {
      bestDist = d;
      bestTarget = w;
    }
  }
  if (bestTarget) {
    state.input.hoverTarget = bestTarget;
    state.input.hoverKind = 'wreck';
    return;
  }

  // Priority 5: boss (hull or segments)
  if (boss && !boss.defeated && (boss.hp === undefined || boss.hp > 0)) {
    let minBossDist = Math.hypot(wx - boss.x, wy - boss.y);
    if (Array.isArray(boss.segments)) {
      for (let i = 0; i < boss.segments.length; i++) {
        const seg = boss.segments[i];
        if (!seg || seg.destroyed || (typeof seg.hp === 'number' && seg.hp <= 0)) continue;
        const sd = Math.hypot(wx - seg.x, wy - seg.y);
        if (sd < minBossDist) minBossDist = sd;
      }
    }
    if (minBossDist <= SNAP_RADIUS) {
      state.input.hoverTarget = boss;
      state.input.hoverKind = 'boss';
      return;
    }
  }

  state.input.hoverTarget = null;
  state.input.hoverKind = null;
}

function getRangeBonus() {
  let coilCount = 0;
  for (let i = 1; i < state.spine.length; i++) {
    if (state.spine[i].kind === 'coil') coilCount++;
  }
  return coilCount * 2.5;
}

function fireManualPulseBolts(head) {
  const wx = Number.isFinite(state.input.worldMouseX) ? state.input.worldMouseX : head.x + 20;
  const wy = Number.isFinite(state.input.worldMouseY) ? state.input.worldMouseY : head.y;
  const dx = wx - head.x;
  const dy = wy - head.y;
  const len = Math.hypot(dx, dy);
  const ux = len > 0.25 ? dx / len : 1;
  const uy = len > 0.25 ? dy / len : 0;
  const px = -uy;
  const py = ux;

  const muzzleX = head.x + ux * ((head.lx || 4.5) * 0.52);
  const muzzleY = head.y + uy * ((head.ly || 2.35) * 0.45);
  const muzzleZ = (Number.isFinite(head.z) ? head.z : 1.1) + 0.14;
  const speed = 94;

  if (Array.isArray(state.bullets) && state.bullets.length < 220) {
    for (const side of [-1, 1]) {
      const spread = side * 0.032;
      const c = Math.cos(spread);
      const s = Math.sin(spread);
      const dirX = ux * c - uy * s;
      const dirY = ux * s + uy * c;
      state.bullets.push({
        x: muzzleX + px * side * 0.45,
        y: muzzleY + py * side * 0.45,
        z: muzzleZ,
        vx: dirX * speed,
        vy: dirY * speed,
        vz: 0,
        friendly: true,
        damage: 9,
        color: '#66d9e8',
        life: 0,
        maxLife: 0.78,
      });
    }
  }

  if (Array.isArray(state.muzzleFlashes)) {
    state.muzzleFlashes.push({
      x: muzzleX,
      y: muzzleY,
      z: muzzleZ + 0.08,
      size: 0.75,
      color: '#66d9e8',
      life: 0,
      maxLife: 0.09,
    });
  }

  if (Array.isArray(state.particles) && state.particles.length <= 360) {
    for (let i = 0; i < 3; i++) {
      state.particles.push({
        x: muzzleX + px * ((i - 1) * 0.28),
        y: muzzleY + py * ((i - 1) * 0.28),
        z: muzzleZ,
        vx: ux * 18 + (Math.random() - 0.5) * 4,
        vy: uy * 18 + (Math.random() - 0.5) * 4,
        vz: 1.2 + Math.random() * 1.8,
        size: 0.28,
        grow: -0.4,
        color: '#99e9f2',
        alpha: 0.88,
        life: 0,
        maxLife: 0.16,
        gravity: 0,
        drag: 0.9,
      });
    }
  }
}

export function triggerPrimaryAction() {
  const head = state.spine[0];
  if (!head) return false;

  updateSnapCone();
  const target = state.input.hoverTarget;
  const kind = state.input.hoverKind;
  if (!target || !kind) {
    fireManualPulseBolts(head);
    return true;
  }

  const trailerCount = Math.max(0, state.spine.length - 1);
  const rangeBonus = getRangeBonus();

  // Check if head already holds a 'tether' attached to entity A
  let activeTether = null;
  for (let i = 0; i < state.tethers.length; i++) {
    const t = state.tethers[i];
    if (t.a === head && t.mode === 'tether' && t.b) {
      activeTether = t;
      break;
    }
  }

  // State C: 1-Click Arc-Bolas — re-route active tether (head -> A) into bolas (A <-> B)
  if (
    activeTether &&
    (kind === 'enemy' || kind === 'wreck') &&
    target !== activeTether.b &&
    isEntityAlive(activeTether.b, activeTether.bKind || 'enemy')
  ) {
    const entityA = activeTether.b;
    const entityB = target;
    const distAB = Math.hypot(entityA.x - entityB.x, entityA.y - entityB.y);
    activeTether.a = entityA;
    activeTether.b = entityB;
    activeTether.aKind = activeTether.bKind || 'enemy';
    activeTether.bKind = kind;
    activeTether.mode = 'bolas';
    activeTether.restLen = 0.4;
    activeTether.maxLen = Math.max(4.0, distAB);
    activeTether.tension = 1.0;
    activeTether.life = 0;
    activeTether.maxLife = 2.4;
    return true;
  }

  // Prevent duplicate reel/tether onto the exact same target
  for (let i = 0; i < state.tethers.length; i++) {
    const t = state.tethers[i];
    if (t.a === head && t.b === target) {
      return false;
    }
  }

  const dist = Math.hypot((target.x ?? head.x) - head.x, (target.y ?? head.y) - head.y);

  // State A: Auto-Reel Graft / Falcon Boss-Part Ripping
  const isHalfDeadEnemy =
    kind === 'enemy' &&
    typeof target.hp === 'number' &&
    typeof target.maxHp === 'number' &&
    target.maxHp > 0 &&
    target.hp <= target.maxHp * 0.48;
  const isFalconBossPart = kind === 'bossPart' && trailerCount <= 2;

  if (kind === 'liveModule' || isHalfDeadEnemy || isFalconBossPart) {
    let restLen = 2.0;
    let maxLen = Math.max(14.0, dist + 4.5) + rangeBonus;
    let initialTension = 0.35;

    if (isFalconBossPart) {
      target.isBossPart = true;
      restLen = clamp(dist * 0.65, 3.5, 6.5);
      maxLen = restLen + 6.5 + rangeBonus * 0.5;
      initialTension = clamp((dist - restLen) / Math.max(1, maxLen - restLen), 0, 1.2);
    }

    state.tethers.push({
      id: allocId(),
      a: head,
      b: target,
      aKind: 'head',
      bKind: kind,
      mode: 'reel',
      restLen,
      maxLen,
      tension: initialTension,
      ripTimer: 0,
      life: 0,
      maxLife: isFalconBossPart ? 8.0 : 6.0,
    });
    return true;
  }

  // State B: White-Hot Razor Wire / Slingshot Tether
  if (kind === 'enemy' || kind === 'boss' || kind === 'wreck') {
    const restLen = clamp(dist * 0.72, 4.0, 9.5);
    const maxLen = restLen + 8.5 + rangeBonus;
    const initialTension = clamp((dist - restLen) / Math.max(1, maxLen - restLen), 0, 1.2);

    state.tethers.push({
      id: allocId(),
      a: head,
      b: target,
      aKind: 'head',
      bKind: kind,
      mode: 'tether',
      restLen,
      maxLen,
      tension: initialTension,
      life: 0,
      maxLife: 10.0,
    });
    return true;
  }

  return false;
}

export function triggerSnapSling() {
  safeUnlockAudio();
  const head = state.spine[0];
  if (!head) return false;

  const mult = state.beat.beatWindow || state.beat.isHarmonicLocked ? 3.5 : 2.8;
  let severedCount = 0;

  for (let i = state.tethers.length - 1; i >= 0; i--) {
    const t = state.tethers[i];
    if (t.a !== head || (t.mode !== 'tether' && t.mode !== 'reel')) continue;

    const target = t.b;
    state.tethers.splice(i, 1);
    severedCount++;

    if (!target) continue;

    const rx = (target.x ?? head.x + 1) - head.x;
    const ry = (target.y ?? head.y) - head.y;
    const dist = Math.hypot(rx, ry) || 1;
    const ux = rx / dist;
    const uy = ry / dist;

    // Unit tangent perpendicular to radial tether line
    const t1x = -uy;
    const t1y = ux;
    const rvx = (target.vx || 0) - (head.vx || 0);
    const rvy = (target.vy || 0) - (head.vy || 0);
    const dot = rvx * t1x + rvy * t1y;
    const sign = Math.abs(dot) >= 1.5 ? (dot >= 0 ? 1 : -1) : (t1x >= 0 ? 1 : -1);
    const tx = t1x * sign;
    const ty = t1y * sign;

    const isHeavyAnchor = target === state.boss || t.bKind === 'boss' || t.bKind === 'bossPart';
    if (isHeavyAnchor) {
      // Slingshot Vault around heavy boss anchor
      const vaultSpeed = Math.max(24, Math.hypot(head.vx || 0, head.vy || 0) * 1.8);
      head.vx = clamp(-tx * vaultSpeed * 0.55 + (head.vx || 0), -26, 30);
      head.vy = clamp(-ty * vaultSpeed, -34, 34);
      state.overdriveTimer = Math.max(state.overdriveTimer, 0.7);
    } else {
      const curSpeed = Math.hypot(target.vx || 0, target.vy || 0);
      const baseSpeed = Math.max(15, curSpeed, 12 + (t.tension || 0.5) * 10);
      const slingSpeed = Math.min(95, baseSpeed * mult);
      target.vx = tx * slingSpeed;
      target.vy = ty * slingSpeed;
      target.slung = true;
      target.temp = Math.max(target.temp || 0, 0.85);
      target.hitFlash = 0.12;
      if (t.bKind === 'enemy' || state.enemies.includes(target)) {
        target.stunTimer = Math.max(target.stunTimer || 0, 0.9);
      }
      if (t.bKind === 'wreck' || state.wrecks.includes(target)) {
        target.vz = Math.max(target.vz || 0, 4.5);
      }
    }
  }

  if (severedCount > 0) {
    pushEvent('RAZOR_CUT', head.x, head.y, { count: severedCount });
  }

  if (state.beat.isHarmonicLocked || head.charge >= 0.65) {
    const radius = 14 + 16 * clamp(head.charge || 0, 0, 1);
    pushEvent('SPOOF_EMP', head.x, head.y, { radius });
    head.charge = 0;
    state.beat.isHarmonicLocked = false;
    return true;
  }

  return severedCount > 0;
}

export function triggerTailBomb() {
  safeUnlockAudio();
  const head = state.spine[0];
  if (!head || state.spine.length <= 1) return false;
  if ((state.qBombCd || 0) > 0) return false;

  const tail = state.spine.pop();
  if (!tail) return false;

  const coilCount = state.spine.filter((s, idx) => idx > 0 && s.kind === 'coil').length;
  state.qBombCd = coilCount >= 2 ? 3.4 : 4.5;

  const wx = Number.isFinite(state.input.worldMouseX) ? state.input.worldMouseX : head.x + 18;
  const wy = Number.isFinite(state.input.worldMouseY) ? state.input.worldMouseY : head.y;
  const dx = wx - tail.x;
  const dy = wy - tail.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  const launchSpd = 52;

  state.wrecks.push({
    id: allocId(),
    kind: tail.kind || 'turbine',
    x: tail.x,
    y: tail.y,
    z: (tail.z || 1.0) + 0.35,
    vx: ux * launchSpd,
    vy: uy * launchSpd,
    vz: 6.0,
    lx: tail.lx || 3.4,
    ly: tail.ly || 2.1,
    lz: tail.lz || 1.6,
    mass: (tail.mass || 5.5) * 1.4,
    roll: 0,
    pitch: 0,
    yaw: Math.atan2(uy, ux),
    vroll: 12,
    vpitch: 6,
    vyaw: 8,
    color: tail.kind === 'cryo' ? '#74c0fc' : tail.kind === 'coil' ? '#b197fc' : '#ff922b',
    temp: tail.kind === 'cryo' ? -0.9 : 1.0,
    brittle: tail.kind === 'cryo' ? 1.0 : 0,
    bounces: 0,
    exploded: false,
    phaseTriggered: false,
    tailBomb: true,
    slung: true,
    life: 0,
    trailTimer: 0,
  });

  pushEvent('SPINE_DECOUPLE', tail.x, tail.y, { power: 0.75, kind: tail.kind });
  return true;
}

export function triggerSpineDecouple() {
  safeUnlockAudio();
  const head = state.spine[0];
  if (!head) return false;

  if ((state.overdriveCd || 0) > 0) return false;

  const N = Math.max(0, state.spine.length - 1);
  state.overdriveCd = 8.0;
  state.overdriveTimer = Math.max(state.overdriveTimer || 0, 2.6);

  // Restore head & trailer temperatures while keeping all collected trailers intact
  head.temp = Math.max(head.temp || 0, 0.78);
  head.brittle = 0;

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < state.spine.length; i++) {
    const seg = state.spine[i];
    sumX += seg.x;
    sumY += seg.y;
    if (i > 0) {
      seg.temp = Math.max(seg.temp || 0, seg.kind === 'cryo' ? 0.15 : 0.65);
      seg.brittle = 0;
    }
  }
  const cx = sumX / state.spine.length;
  const cy = sumY / state.spine.length;
  const radius = 14 + N * 3;
  const power = 1.25 + N * 0.25;

  // Knock back nearby pursuers and amplify brittle-shatter / N-scaled pulse damage
  // (Leaving hp >= 1 so consumeSpoofEmpEvents in entities.js cleanly triggers killEnemy)
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (!e || e.dead) continue;
    const dx = e.x - cx;
    const dy = e.y - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > radius) continue;

    const nx = dist > 0.1 ? dx / dist : 1;
    const ny = dist > 0.1 ? dy / dist : 0;
    const knock = 14 + N * 3.0;
    e.vx = (e.vx || 0) + nx * knock;
    e.vy = (e.vy || 0) + ny * knock;
    e.stunTimer = Math.max(e.stunTimer || 0, 1.5 + N * 0.2);
    e.hitFlash = 0.2;

    if (!e.isMirage && typeof e.hp === 'number' && e.hp > 1) {
      const extraDmg = N * 6 + ((e.brittle || 0) >= 0.45 ? 26 : 0);
      if (extraDmg > 0) {
        e.hp = Math.max(1, e.hp - extraDmg);
      }
    }
  }

  // Clear acoustic jamming / ear-ringing & trigger full-field EMP + Overdrive shockwave
  head.charge = 0;
  state.beat.isHarmonicLocked = false;
  state.beat.earplugMode = 0;
  state.beat.vacuumSilence = 0;

  pushEvent('SPOOF_EMP', cx, cy, { radius, power, count: N, overdrivePulse: true });
  pushEvent('SPINE_DECOUPLE', cx, cy, { power: 1.2 + N * 0.22, count: N, overdrivePulse: true });

  if (Array.isArray(state.particles) && state.particles.length <= 360) {
    for (let i = 0; i < state.spine.length; i++) {
      const seg = state.spine[i];
      for (let k = 0; k < 3; k++) {
        state.particles.push({
          x: seg.x + (Math.random() - 0.5) * 1.4,
          y: seg.y + (Math.random() - 0.5) * 1.4,
          z: (seg.z || 1.0) + 0.3,
          vx: (Math.random() - 0.5) * 12,
          vy: (Math.random() - 0.5) * 12,
          vz: 3 + Math.random() * 5,
          size: 0.42,
          grow: -0.2,
          color: k % 2 === 0 ? '#74c0fc' : '#e7f5ff',
          alpha: 0.9,
          life: 0,
          maxLife: 0.32,
          gravity: 0,
          drag: 0.92,
        });
      }
    }
  }

  return true;
}

function updateMousePosFromEvent(e) {
  if (!e) return;
  const rect =
    boundCanvas && typeof boundCanvas.getBoundingClientRect === 'function'
      ? boundCanvas.getBoundingClientRect()
      : { left: 0, top: 0 };
  if (typeof e.clientX === 'number') state.input.mouseX = e.clientX - rect.left;
  if (typeof e.clientY === 'number') state.input.mouseY = e.clientY - rect.top;
}

export function initInput(canvas) {
  boundCanvas = canvas || null;
  if (listenersAttached) return;
  listenersAttached = true;

  if (boundCanvas && typeof boundCanvas.addEventListener === 'function') {
    boundCanvas.addEventListener('mousemove', (e) => {
      updateMousePosFromEvent(e);
    });

    boundCanvas.addEventListener('pointermove', (e) => {
      updateMousePosFromEvent(e);
    });

    boundCanvas.addEventListener('pointerdown', (e) => {
      safeUnlockAudio();
      updateMousePosFromEvent(e);
      if (state.gameOver || state.victory) {
        ignoreNextMouseDown = true;
        resetState();
        return;
      }
      if (e.pointerType === 'touch') {
        ignoreNextMouseDown = true;
        triggerPrimaryAction();
      } else {
        ignoreNextMouseDown = false;
      }
    });

    boundCanvas.addEventListener('mousedown', (e) => {
      safeUnlockAudio();
      updateMousePosFromEvent(e);

      if (ignoreNextMouseDown) {
        ignoreNextMouseDown = false;
        return;
      }

      if (state.gameOver || state.victory) {
        resetState();
        return;
      }

      if (e.button === 0) {
        state.input.mouseDown = true;
        state.input.manualFireCd = 0.16;
        triggerPrimaryAction();
      } else if (e.button === 2) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        triggerSnapSling();
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        state.input.mouseDown = false;
      }
    });

    boundCanvas.addEventListener('contextmenu', (e) => {
      if (typeof e.preventDefault === 'function') e.preventDefault();
    });
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('keydown', (e) => {
      safeUnlockAudio();
      setKeyState(e, true);

      if (e.key === ' ' || e.code === 'Space' || (typeof e.key === 'string' && e.key.startsWith('Arrow'))) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
      }

      if (e.repeat) return;

      if (e.key === 'm' || e.key === 'M' || e.code === 'KeyM') {
        state.muted = !state.muted;
        return;
      }

      if (state.gameOver || state.victory) {
        if (e.key === 'r' || e.key === 'R' || e.code === 'KeyR') {
          resetState();
        }
        return;
      }

      if (e.key === ' ' || e.code === 'Space') {
        triggerSpineDecouple();
      } else if (e.key === 'q' || e.key === 'Q' || e.code === 'KeyQ') {
        triggerTailBomb();
      }
    });

    window.addEventListener('keyup', (e) => {
      setKeyState(e, false);
    });

    window.addEventListener('blur', () => {
      virtualSteerDir = 0;
      state.input.mouseDown = false;
      for (const key of Object.keys(physicalKeys)) {
        delete physicalKeys[key];
      }
      state.input.keys = {
        virtualLeft: false,
        virtualRight: false,
      };
    });
  }
}

export function updateInput(dt) {
  syncVirtualSteerKeys();
  // Guard tether references against dead/despawned entities
  for (let i = state.tethers.length - 1; i >= 0; i--) {
    const t = state.tethers[i];
    if (!t || !t.a || !t.b) {
      state.tethers.splice(i, 1);
      continue;
    }
    if (t.bKind && !isEntityAlive(t.b, t.bKind)) {
      state.tethers.splice(i, 1);
      continue;
    }
    if (t.aKind && t.aKind !== 'head' && !isEntityAlive(t.a, t.aKind)) {
      state.tethers.splice(i, 1);
    }
  }

  updateSnapCone();

  // Hold LMB for continuous manual rapid-fire
  if ((state.input.manualFireCd || 0) > 0) {
    state.input.manualFireCd = Math.max(0, state.input.manualFireCd - dt);
  }
  const head = state.spine[0];
  if (
    head &&
    state.input.mouseDown &&
    !state.gameOver &&
    !state.victory &&
    (state.input.manualFireCd || 0) <= 0
  ) {
    const turbineCount = state.spine.filter((s, idx) => idx > 0 && s.kind === 'turbine').length;
    const fireInterval = turbineCount >= 2 ? 0.12 : 0.16;
    state.input.manualFireCd = fireInterval;
    if (!state.input.hoverTarget) {
      fireManualPulseBolts(head);
    }
  }

  // Keep pointToSegmentDist referenced if needed for hover/wire checks; also prevents unused-import lint
  if (state.input.hoverTarget && state.spine[0]) {
    const h = state.spine[0];
    const target = state.input.hoverTarget;
    if (typeof target.x === 'number' && typeof target.y === 'number') {
      void pointToSegmentDist(
        state.input.worldMouseX,
        state.input.worldMouseY,
        h.x,
        h.y,
        target.x,
        target.y
      );
    }
  }
}
